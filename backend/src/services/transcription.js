const { HttpError } = require('../utils/errors');

const languageCodes = { en: 'en', english: 'en', te: 'te', telugu: 'te', hi: 'hi', hindi: 'hi' };

function transcriptionConfig() {
  return {
    apiKey: process.env.OPENAI_API_KEY,
    model: process.env.OPENAI_TRANSCRIPTION_MODEL || 'gpt-transcribe',
    timeoutMs: Math.min(Math.max(Number(process.env.OPENAI_TRANSCRIPTION_TIMEOUT_MS) || 60000, 1000), 120000),
  };
}

function audioLanguage(language) {
  if (language == null || String(language).trim() === '' || String(language).toLowerCase() === 'auto') return null;
  const code = languageCodes[String(language).trim().toLowerCase()];
  if (!code) throw new HttpError(400, 'Language must be auto, English, Telugu, or Hindi');
  return code;
}

async function transcribeAudio(file, language = 'auto', fetchImpl = fetch) {
  const { apiKey, model, timeoutMs } = transcriptionConfig();
  if (!apiKey) throw new HttpError(503, 'Speech-to-text is not configured. Set OPENAI_API_KEY on the backend.', 'TRANSCRIPTION_NOT_CONFIGURED');
  if (!file?.buffer?.length) throw new HttpError(400, 'Audio file is empty or missing', 'TRANSCRIPTION_EMPTY_AUDIO');

  const form = new FormData();
  const fileBlob = new Blob([file.buffer], { type: file.mimetype });
  form.append('file', fileBlob, file.originalname);
  form.append('model', model);
  const code = audioLanguage(language);
  if (code) form.append('languages[]', code);

  let response;
  try {
    response = await fetchImpl('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw new HttpError(504, 'Speech-to-text provider timed out. Please try again.', 'TRANSCRIPTION_TIMEOUT');
    throw new HttpError(503, 'Speech-to-text provider is temporarily unavailable. Please try again.', 'TRANSCRIPTION_UPSTREAM_UNAVAILABLE');
  }

  if (!response.ok) {
    let providerError = {};
    try { providerError = (await response.json())?.error || {}; } catch { /* ignore non-JSON upstream body */ }
    const safeValue = value => typeof value === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(value) ? value : undefined;
    const diagnostic = { status: response.status, ...(safeValue(providerError.code) ? { code: safeValue(providerError.code) } : {}), ...(safeValue(providerError.type) ? { type: safeValue(providerError.type) } : {}) };
    console.warn('Speech transcription provider rejected request', diagnostic);

    if (response.status === 400) throw new HttpError(400, 'The provider rejected this audio format or transcription request.', 'TRANSCRIPTION_PROVIDER_BAD_REQUEST');
    if (response.status === 401) throw new HttpError(502, 'Invalid speech-to-text API configuration. Check the backend API key.', 'TRANSCRIPTION_INVALID_API_KEY');
    if (response.status === 403) throw new HttpError(502, 'The speech-to-text API key lacks access to this model or project.', 'TRANSCRIPTION_ACCESS_DENIED');
    if (response.status === 408) throw new HttpError(504, 'Speech-to-text request timed out. Please try again.', 'TRANSCRIPTION_TIMEOUT');
    if (response.status === 429) {
      const providerCode = `${providerError.code || ''} ${providerError.type || ''}`.toLowerCase();
      if (/insufficient_quota|billing|spend_limit/.test(providerCode)) throw new HttpError(429, 'Speech-to-text API usage or billing limit reached.', 'TRANSCRIPTION_BILLING_LIMIT');
      throw new HttpError(429, 'Speech-to-text rate limit reached. Please try again shortly.', 'TRANSCRIPTION_RATE_LIMIT');
    }
    if (response.status >= 500) throw new HttpError(503, 'Speech-to-text provider is temporarily unavailable. Please try again.', 'TRANSCRIPTION_UPSTREAM_UNAVAILABLE');
    throw new HttpError(502, 'Speech-to-text provider rejected the request.', 'TRANSCRIPTION_PROVIDER_REJECTED');
  }

  let result;
  try { result = await response.json(); } catch { throw new HttpError(502, 'Speech-to-text provider returned an invalid response.'); }
  if (typeof result?.text !== 'string' || !result.text.trim()) throw new HttpError(502, 'Speech-to-text provider returned no transcript.');
  return {
    transcription: result.text,
    detected_language: Array.isArray(result.languages) ? result.languages[0]?.code || null : null,
  };
}

module.exports = { transcribeAudio, audioLanguage, transcriptionConfig };

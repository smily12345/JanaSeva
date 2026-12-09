const test = require('node:test');
const assert = require('node:assert/strict');
const { transcribeAudio, audioLanguage } = require('../src/services/transcription');

const originalKey = process.env.OPENAI_API_KEY;

test.after(() => {
  if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalKey;
});

test('maps supported spoken languages to provider language hints and auto mode omits hints', () => {
  assert.equal(audioLanguage('English'), 'en');
  assert.equal(audioLanguage('te'), 'te');
  assert.equal(audioLanguage('Hindi'), 'hi');
  assert.equal(audioLanguage('auto'), null);
  assert.throws(() => audioLanguage('Telugu-English'), error => error.status === 400);
});

test('sends actual multipart audio to mocked provider and preserves Telugu transcript Unicode', async () => {
  process.env.OPENAI_API_KEY = 'test-key-not-a-credential';
  process.env.OPENAI_TRANSCRIPTION_MODEL = 'gpt-transcribe';
  const bytes = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]);
  let captured;
  const result = await transcribeAudio({ buffer: bytes, mimetype: 'audio/webm', originalname: 'recording.webm' }, 'te', async (url, options) => {
    captured = { url, options };
    return { ok: true, json: async () => ({ text: 'నీటి సమస్యను పరిష్కరించండి', languages: [{ code: 'te' }] }) };
  });
  assert.equal(captured.url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(captured.options.method, 'POST');
  assert.equal(captured.options.body.get('model'), 'gpt-transcribe');
  assert.equal(captured.options.body.get('languages[]'), 'te');
  assert.equal(captured.options.body.get('language'), null);
  assert.equal(captured.options.headers['Content-Type'], undefined); // fetch supplies the multipart boundary
  const uploaded = captured.options.body.get('file');
  assert.equal(uploaded.name, 'recording.webm');
  assert.deepEqual(Buffer.from(await uploaded.arrayBuffer()), bytes);
  assert.deepEqual(result, { transcription: 'నీటి సమస్యను పరిష్కరించండి', detected_language: 'te' });
});

test('automatic detection sends no forced language and preserves Hindi and English Unicode/text', async () => {
  process.env.OPENAI_API_KEY = 'test-key-not-a-credential';
  let form;
  const result = await transcribeAudio({ buffer: Buffer.from('audio'), mimetype: 'audio/webm', originalname: 'recording.webm' }, 'auto', async (_url, options) => {
    form = options.body;
    return { ok: true, json: async () => ({ text: 'सड़क पर पानी भर गया है — please repair it.', languages: [{ code: 'hi' }] }) };
  });
  assert.equal(form.get('languages[]'), null);
  assert.equal(result.transcription, 'सड़क पर पानी भर गया है — please repair it.');
  assert.equal(result.detected_language, 'hi');
});

test('missing provider credentials fail clearly without contacting provider', async () => {
  delete process.env.OPENAI_API_KEY;
  let called = false;
  await assert.rejects(
    transcribeAudio({ buffer: Buffer.from('audio'), mimetype: 'audio/webm', originalname: 'recording.webm' }, 'auto', async () => { called = true; }),
    error => error.status === 503 && error.message.includes('OPENAI_API_KEY'),
  );
  assert.equal(called, false);
});

test('empty audio, provider failures, and empty provider responses are rejected safely', async () => {
  process.env.OPENAI_API_KEY = 'test-key-not-a-credential';
  await assert.rejects(transcribeAudio({ buffer: Buffer.alloc(0), mimetype: 'audio/webm', originalname: 'empty.webm' }), error => error.status === 400);
  await assert.rejects(transcribeAudio({ buffer: Buffer.from('audio'), mimetype: 'audio/webm', originalname: 'recording.webm' }, 'auto', async () => ({ ok: false, status: 500, json: async () => ({ error: {} }) })), error => error.status === 503 && !error.message.includes('API key'));
  await assert.rejects(transcribeAudio({ buffer: Buffer.from('audio'), mimetype: 'audio/webm', originalname: 'recording.webm' }, 'auto', async () => ({ ok: true, json: async () => ({ text: '   ' }) })), error => error.status === 502);
  await assert.rejects(transcribeAudio({ buffer: Buffer.from('audio'), mimetype: 'audio/webm', originalname: 'recording.webm' }, 'auto', async () => { throw new Error('sensitive provider detail'); }), error => error.status === 503 && !error.message.includes('sensitive'));
  await assert.rejects(transcribeAudio({ buffer: Buffer.from('audio'), mimetype: 'audio/webm', originalname: 'recording.webm' }, 'auto', async () => { throw Object.assign(new Error('timeout'), { name: 'TimeoutError' }); }), error => error.status === 504 && error.errorCode === 'TRANSCRIPTION_TIMEOUT');
});

test('provider HTTP statuses map distinctly and diagnostics omit provider messages, API keys, and transcripts', async () => {
  process.env.OPENAI_API_KEY = 'test-key-not-a-credential';
  const cases = [
    [400, { code: 'invalid_value', type: 'invalid_request_error' }, 400, 'TRANSCRIPTION_PROVIDER_BAD_REQUEST'],
    [401, { code: 'invalid_api_key', type: 'authentication_error' }, 502, 'TRANSCRIPTION_INVALID_API_KEY'],
    [403, { code: 'permission_denied', type: 'permission_error' }, 502, 'TRANSCRIPTION_ACCESS_DENIED'],
    [429, { code: 'insufficient_quota', type: 'insufficient_quota' }, 429, 'TRANSCRIPTION_BILLING_LIMIT'],
    [429, { code: 'rate_limit_exceeded', type: 'rate_limit_error' }, 429, 'TRANSCRIPTION_RATE_LIMIT'],
    [500, { code: 'internal_error', type: 'server_error' }, 503, 'TRANSCRIPTION_UPSTREAM_UNAVAILABLE'],
    [503, { code: 'service_unavailable', type: 'server_error' }, 503, 'TRANSCRIPTION_UPSTREAM_UNAVAILABLE'],
    [408, { code: 'request_timeout', type: 'timeout_error' }, 504, 'TRANSCRIPTION_TIMEOUT'],
  ];
  const diagnostics = [];
  const originalWarn = console.warn;
  console.warn = (_message, detail) => diagnostics.push(detail);
  try {
    for (const [providerStatus, providerError, expectedStatus, expectedCode] of cases) {
      await assert.rejects(transcribeAudio(
        { buffer: Buffer.from('audio'), mimetype: 'audio/webm', originalname: 'recording.webm' }, 'auto',
        async () => ({ ok: false, status: providerStatus, json: async () => ({ error: { ...providerError, message: 'private transcript or credential detail' } }) }),
      ), error => error.status === expectedStatus && error.errorCode === expectedCode);
    }
  } finally {
    console.warn = originalWarn;
  }
  const diagnosticText = JSON.stringify(diagnostics);
  assert.match(diagnosticText, /"status":401/);
  assert.match(diagnosticText, /"code":"insufficient_quota"/);
  assert.doesNotMatch(diagnosticText, /private transcript|test-key-not-a-credential/);
});

test('provider response text is preserved byte-for-byte for Telugu, Hindi, and English', async () => {
  process.env.OPENAI_API_KEY = 'test-key-not-a-credential';
  const samples = [
    ['te', '\\u0c28\\u0c40\\u0c1f\\u0c3f \\u0c38\\u0c2e\\u0c38\\u0c4d\\u0c2f\\u0c28\\u0c41'],
    ['hi', '\\u0938\\u0921\\u093c\\u0915 \\u092a\\u0930 \\u092a\\u093e\\u0928\\u0940'],
    ['en', 'Water supply needs urgent repair.'],
  ];
  for (const [language, transcript] of samples) {
    const result = await transcribeAudio(
      { buffer: Buffer.from('audio'), mimetype: 'audio/webm', originalname: 'recording.webm' },
      language,
      async () => ({ ok: true, json: async () => ({ text: transcript, languages: [{ code: language }] }) }),
    );
    assert.equal(result.transcription, transcript);
  }
});

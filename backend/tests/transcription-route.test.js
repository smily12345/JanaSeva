const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const jwt = require('jsonwebtoken');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

// Keep HTTP tests isolated from every SQLite file. The real authentication
// middleware and signed JWT validation run; only its Prisma user lookup is
// supplied as an in-memory test fixture.
const databaseModule = require.resolve('../src/config/db');
const citizen = { id: 'voice-test-citizen', role: 'CITIZEN', active: true, deletedAt: null, officer: null };
const officer = { id: 'voice-test-officer', role: 'DEPARTMENT_OFFICER', active: true, deletedAt: null, officer: { id: 'officer-1' } };
const prismaFixture = { user: { findFirst: async ({ where }) => where.id === citizen.id ? citizen : where.id === officer.id ? officer : null } };
require.cache[databaseModule] = { id: databaseModule, filename: databaseModule, loaded: true, exports: prismaFixture };
const app = require('../src/app');
const tokens = {
  citizen: jwt.sign({ sub: citizen.id, role: citizen.role }, process.env.JWT_SECRET, { expiresIn: '5m' }),
  officer: jwt.sign({ sub: officer.id, role: officer.role }, process.env.JWT_SECRET, { expiresIn: '5m' }),
};
let server;
let base;
const nativeFetch = global.fetch;
const previousKey = process.env.OPENAI_API_KEY;
const audioBytes = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]);

function form(bytes = audioBytes, language = 'auto') {
  const body = new FormData();
  body.append('audio', new Blob([bytes], { type: 'audio/webm' }), 'recording.webm');
  body.append('language', language);
  return body;
}

test.before(async () => {
  server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  global.fetch = nativeFetch;
  if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = previousKey;
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

test('POST /api/transcription requires authentication and the citizen role', async () => {
  const unauthenticated = await nativeFetch(`${base}/api/transcription`, { method: 'POST' });
  assert.equal(unauthenticated.status, 401);
  const wrongRole = await nativeFetch(`${base}/api/transcription`, { method: 'POST', headers: { Authorization: `Bearer ${tokens.officer}` }, body: form() });
  assert.equal(wrongRole.status, 403);
});

test('POST /api/transcription rejects missing, empty, unsupported, and spoofed audio', async () => {
  const headers = { Authorization: `Bearer ${tokens.citizen}` };
  const missing = await nativeFetch(`${base}/api/transcription`, { method: 'POST', headers });
  assert.equal(missing.status, 400);
  const empty = new FormData();
  empty.append('audio', new Blob([], { type: 'audio/webm' }), 'empty.webm');
  assert.equal((await nativeFetch(`${base}/api/transcription`, { method: 'POST', headers, body: empty })).status, 400);
  const unsupported = new FormData();
  unsupported.append('audio', new Blob(['data'], { type: 'application/octet-stream' }), 'audio.bin');
  assert.equal((await nativeFetch(`${base}/api/transcription`, { method: 'POST', headers, body: unsupported })).status, 400);
  assert.equal((await nativeFetch(`${base}/api/transcription`, { method: 'POST', headers, body: form(Buffer.from('not audio')) })).status, 400);
  const wrongExtension = new FormData();
  wrongExtension.append('audio', new Blob([audioBytes], { type: 'audio/webm' }), 'recording.mp4');
  assert.equal((await nativeFetch(`${base}/api/transcription`, { method: 'POST', headers, body: wrongExtension })).status, 400);
});

test('POST /api/transcription returns the mocked provider transcript and preserves Telugu', async () => {
  process.env.OPENAI_API_KEY = 'test-key-not-a-credential';
  let called = false;
  global.fetch = async (url, options) => {
    if (url !== 'https://api.openai.com/v1/audio/transcriptions') return nativeFetch(url, options);
    called = true;
    assert.equal(options.body.get('model'), 'gpt-transcribe');
    assert.equal(options.body.get('languages[]'), 'te');
    assert.deepEqual(Buffer.from(await options.body.get('file').arrayBuffer()), audioBytes);
    return new Response(JSON.stringify({ text: 'గ్రామ రహదారి మరమ్మతు చేయండి', languages: [{ code: 'te' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const response = await nativeFetch(`${base}/api/transcription`, { method: 'POST', headers: { Authorization: `Bearer ${tokens.citizen}` }, body: form(audioBytes, 'te') });
  assert.equal(response.status, 200);
  assert.equal(called, true);
  assert.deepEqual((await response.json()).data, { transcription: 'గ్రామ రహదారి మరమ్మతు చేయండి', detected_language: 'te' });
});

test('POST /api/transcription returns a clear configuration error when the provider key is absent', async () => {
  delete process.env.OPENAI_API_KEY;
  const response = await nativeFetch(`${base}/api/transcription`, { method: 'POST', headers: { Authorization: `Bearer ${tokens.citizen}` }, body: form() });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error.message, /OPENAI_API_KEY/);
});

test('POST /api/transcription does not expose provider diagnostics on failure', async () => {
  process.env.OPENAI_API_KEY = 'test-key-not-a-credential';
  global.fetch = async (url, options) => url === 'https://api.openai.com/v1/audio/transcriptions'
    ? new Response(JSON.stringify({ error: { message: 'private provider diagnostics' } }), { status: 500 })
    : nativeFetch(url, options);
  const response = await nativeFetch(`${base}/api/transcription`, { method: 'POST', headers: { Authorization: `Bearer ${tokens.citizen}` }, body: form() });
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.error.message, 'Speech-to-text provider is temporarily unavailable. Please try again.');
  assert.equal(body.error.code, 'TRANSCRIPTION_UPSTREAM_UNAVAILABLE');
  assert.doesNotMatch(JSON.stringify(body), /private provider diagnostics/);
});

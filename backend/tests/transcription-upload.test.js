const test = require('node:test');
const assert = require('node:assert/strict');
const { validateAudioFile } = require('../src/routes/transcription');

test('backend audio validation rejects missing, empty, and MIME-spoofed files', () => {
  assert.throws(() => validateAudioFile(null), error => error.status === 400);
  assert.throws(() => validateAudioFile({ size: 0, buffer: Buffer.alloc(0), mimetype: 'audio/webm' }), error => error.status === 400);
  assert.throws(() => validateAudioFile({ size: 5, buffer: Buffer.from('hello'), mimetype: 'audio/webm' }), error => error.status === 400);
});

test('backend audio validation accepts recorder WebM and Ogg signatures', () => {
  const webm = { size: 5, buffer: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x00]), mimetype: 'audio/webm', originalname: 'recording.webm' };
  const ogg = { size: 4, buffer: Buffer.from('OggS'), mimetype: 'audio/ogg', originalname: 'recording.ogg' };
  assert.equal(validateAudioFile(webm), webm);
  assert.equal(validateAudioFile(ogg), ogg);
});

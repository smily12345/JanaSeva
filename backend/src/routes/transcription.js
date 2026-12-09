const router = require('express').Router();
const multer = require('multer');
const { auth, allow } = require('../middleware/auth');
const { asyncHandler, HttpError } = require('../utils/errors');
const { transcribeAudio } = require('../services/transcription');

const MAX_BYTES = Math.min(Math.max(Number(process.env.MAX_TRANSCRIPTION_BYTES) || 20 * 1024 * 1024, 1024), 25 * 1000 * 1000);
const supported = new Set(['audio/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/flac', 'audio/x-flac']);
const mimeAliases = { 'audio/x-wav':'audio/wav', 'audio/mp3':'audio/mpeg', 'audio/x-m4a':'audio/mp4', 'audio/x-flac':'audio/flac' };
const extensionsByMime = {
  'audio/webm':['.webm'], 'audio/ogg':['.ogg'], 'audio/wav':['.wav'],
  'audio/mpeg':['.mp3','.mpeg','.mpga'], 'audio/mp4':['.mp4','.m4a'], 'audio/flac':['.flac'],
};
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 1 },
  fileFilter(_req, file, callback) {
    const declaredMime = String(file.mimetype || '').split(';')[0].trim().toLowerCase();
    if (!supported.has(declaredMime)) return callback(new HttpError(400, 'Unsupported audio format. Upload WebM, Ogg, WAV, MP3, MP4/M4A, or FLAC audio.', 'TRANSCRIPTION_UNSUPPORTED_AUDIO'));
    file.mimetype = mimeAliases[declaredMime] || declaredMime;
    callback(null, true);
  },
});

function hasValidSignature(file) {
  const b = file.buffer;
  switch (file.mimetype) {
    case 'audio/webm': return b.length >= 4 && b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    case 'audio/ogg': return b.length >= 4 && b.subarray(0, 4).toString('ascii') === 'OggS';
    case 'audio/wav': case 'audio/x-wav': return b.length >= 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WAVE';
    case 'audio/mp4': case 'audio/x-m4a': return b.length >= 8 && b.subarray(4, 8).toString('ascii') === 'ftyp';
    case 'audio/flac': case 'audio/x-flac': return b.length >= 4 && b.subarray(0, 4).toString('ascii') === 'fLaC';
    case 'audio/mpeg': case 'audio/mp3': return b.length >= 3 && (b.subarray(0, 3).toString('ascii') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0));
    default: return false;
  }
}

function validateAudioFile(file) {
  if (!file || file.size === 0 || !file.buffer?.length) throw new HttpError(400, 'Audio file is empty or missing', 'TRANSCRIPTION_EMPTY_AUDIO');
  const extension = require('path').extname(file.originalname || '').toLowerCase();
  if (!extensionsByMime[file.mimetype]?.includes(extension) || !hasValidSignature(file)) {
    throw new HttpError(400, 'Audio content, MIME type, or filename extension does not match a supported format.', 'TRANSCRIPTION_UNSUPPORTED_AUDIO');
  }
  return file;
}

router.use(auth, allow('CITIZEN'));
router.post('/', (req, res, next) => upload.single('audio')(req, res, error => {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, `Audio exceeds the ${Math.floor(MAX_BYTES / (1024 * 1024))} MB upload limit`, 'TRANSCRIPTION_FILE_TOO_LARGE'));
  next(error);
}), asyncHandler(async (req, res) => {
  const file = validateAudioFile(req.file);
  const language = req.body.language || 'auto';
  const result = await transcribeAudio(file, language);
  res.json({ success: true, data: result });
}));

module.exports = router;
module.exports.validateAudioFile = validateAudioFile;

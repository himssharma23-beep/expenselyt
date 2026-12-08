const path = require('path');

const ALLOWED = {
  image: {
    mimes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'],
    exts: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif'],
  },
  audio: {
    mimes: [
      'audio/mpeg',
      'audio/mp3',
      'audio/wav',
      'audio/x-wav',
      'audio/mp4',
      'audio/x-m4a',
      'audio/aac',
      'audio/ogg',
      'audio/webm',
      'video/webm',
    ],
    exts: ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.webm'],
  },
  pdf: {
    mimes: ['application/pdf'],
    exts: ['.pdf'],
  },
  spreadsheet: {
    mimes: [
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv',
      'application/csv',
      'application/vnd.ms-office',
      'application/octet-stream',
    ],
    exts: ['.xls', '.xlsx', '.csv'],
  },
  tenantDoc: {
    mimes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'],
    exts: ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif'],
  },
  societyAttachment: {
    mimes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'],
    exts: ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif'],
  },
};

function extOf(file) {
  return String(path.extname(file?.originalname || '') || '').trim().toLowerCase();
}

function mimeOf(file) {
  return String(file?.mimetype || '').trim().toLowerCase();
}

function detectRasterImageMime(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return 'image/jpeg';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function validateUploadedFile(file, kind = 'image') {
  const policy = ALLOWED[kind];
  if (!policy) throw new Error(`Unknown upload validation kind: ${kind}`);
  if (!file) throw new Error('No file uploaded');
  const mime = mimeOf(file);
  const ext = extOf(file);
  const okMime = policy.mimes.includes(mime);
  const okExt = policy.exts.includes(ext);
  if (!okMime && !okExt) {
    throw new Error(`Unsupported file type for ${kind} upload.`);
  }
  return true;
}

function multerFileFilterFor(kind = 'image') {
  return (_req, file, cb) => {
    try {
      validateUploadedFile(file, kind);
      cb(null, true);
    } catch (err) {
      cb(err);
    }
  };
}

function inferUploadKindFromRequest(req) {
  const rawPath = String(req.originalUrl || req.path || '').toLowerCase();
  if (rawPath.includes('/voice-prefill') || rawPath.includes('/ai/lookup/voice')) return 'audio';
  if (rawPath.includes('/poster-upload') || rawPath.includes('/profile-photo') || rawPath.includes('/scan-image')) return 'image';
  if (rawPath.includes('/upload') && rawPath.includes('/tenants')) return 'tenantDoc';
  if (rawPath.includes('/societies') && rawPath.includes('/expenses')) return 'societyAttachment';
  if (rawPath.includes('/bill-match')) return 'pdf';
  if (rawPath.includes('/import') || rawPath.includes('/excel') || rawPath.includes('/sheets') || rawPath.includes('/preview')) return 'spreadsheet';
  return 'image';
}

module.exports = {
  detectRasterImageMime,
  inferUploadKindFromRequest,
  multerFileFilterFor,
  validateUploadedFile,
};

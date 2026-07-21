import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

const allowedImages: Record<string, { ext: string; extensions: string[]; signatures: Buffer[] }> = {
  'image/jpeg': { ext: '.jpg', extensions: ['.jpg', '.jpeg'], signatures: [Buffer.from([0xff, 0xd8, 0xff])] },
  'image/png': { ext: '.png', extensions: ['.png'], signatures: [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])] },
  'image/gif': { ext: '.gif', extensions: ['.gif'], signatures: [Buffer.from('GIF87a'), Buffer.from('GIF89a')] },
  'image/webp': { ext: '.webp', extensions: ['.webp'], signatures: [Buffer.from('RIFF')] },
};

const allowedTextMimes = new Set([
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'application/octet-stream',
]);

const uploadDir = path.resolve(__dirname, '../../uploads');

function ensureUploadDir() {
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
  return uploadDir;
}

export function createImageUpload(prefix: string, maxSize: number) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, ensureUploadDir()),
    filename: (_req, file, cb) => {
      const imageType = allowedImages[file.mimetype];
      cb(null, `${prefix}-${uuidv4()}${imageType?.ext || ''}`);
    },
  });

  return multer({
    storage,
    limits: { fileSize: maxSize },
    fileFilter: (_req, file, cb) => {
      const imageType = allowedImages[file.mimetype];
      const ext = path.extname(file.originalname).toLowerCase();

      if (!imageType || !imageType.extensions.includes(ext)) {
        cb(new Error('Only JPEG, PNG, GIF, or WebP images are allowed'));
        return;
      }

      cb(null, true);
    },
  });
}

export function createTextUpload(prefix: string, maxSize: number) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, ensureUploadDir()),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${prefix}-${uuidv4()}${ext}`);
    },
  });

  return multer({
    storage,
    limits: { fileSize: maxSize },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();

      if (!['.txt', '.md'].includes(ext) || !allowedTextMimes.has(file.mimetype)) {
        cb(new Error('Only TXT or Markdown files are allowed'));
        return;
      }

      cb(null, true);
    },
  });
}

export function hasValidImageSignature(file: Express.Multer.File) {
  const imageType = allowedImages[file.mimetype];
  if (!imageType) return false;

  const header = fs.readFileSync(file.path).subarray(0, 16);
  if (file.mimetype === 'image/webp') {
    return header.subarray(0, 4).equals(Buffer.from('RIFF')) && header.subarray(8, 12).equals(Buffer.from('WEBP'));
  }

  return imageType.signatures.some((signature) =>
    header.subarray(0, signature.length).equals(signature)
  );
}

export function removeUploadedFile(file?: Express.Multer.File) {
  if (!file) return;
  fs.unlink(file.path, () => undefined);
}

export function handleUploadError(err: unknown, res: import('express').Response) {
  if (err instanceof multer.MulterError || err instanceof Error) {
    res.status(400).json({ success: false, error: err.message });
    return true;
  }

  return false;
}

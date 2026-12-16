import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { findWorkspaceRoot } from '@siabdi/db';

export function getUploadRootDir(): string {
  const configured = process.env.UPLOAD_DIR || './data/uploads';
  const baseDir = path.isAbsolute(configured) ? process.cwd() : findWorkspaceRoot();
  return path.resolve(/*turbopackIgnore: true*/ baseDir, configured);
}

export function resolveSafeUploadPath(relPath: string): string | null {
  const cleaned = relPath.replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..')) return null;

  const root = getUploadRootDir();
  const resolved = path.resolve(root, cleaned);
  if (!resolved.startsWith(root + path.sep)) {
    return null;
  }
  return resolved;
}

export interface SaveBase64Options {
  maxBytes?: number;
  dateKey?: string;
}

export async function saveBase64Jpeg(
  dataUrl: string,
  subdir: 'faces' | 'attendance',
  optionsOrMaxBytes: number | SaveBase64Options = 1_500_000,
): Promise<string> {
  const maxBytes =
    typeof optionsOrMaxBytes === 'number'
      ? optionsOrMaxBytes
      : (optionsOrMaxBytes.maxBytes ?? 1_500_000);
  const dateKey =
    typeof optionsOrMaxBytes === 'object' ? optionsOrMaxBytes.dateKey : undefined;

  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Format foto tidak valid (harus base64 JPEG/PNG/WebP).');
  }

  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength === 0 || buffer.byteLength > maxBytes) {
    throw new Error('Ukuran foto melebihi batas maksimal 1.5 MB.');
  }

  let relSubdir: string = subdir;
  if (subdir === 'attendance' && dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    const [yyyy, mm, dd] = dateKey.split('-');
    relSubdir = `${subdir}/${yyyy}-${mm}/${dd}`;
  }

  const fileName = `${crypto.randomUUID()}.${ext}`;
  const relPath = `${relSubdir}/${fileName}`;
  const absDir = path.join(/*turbopackIgnore: true*/ getUploadRootDir(), relSubdir);
  await fs.mkdir(absDir, { recursive: true });
  await fs.writeFile(path.join(/*turbopackIgnore: true*/ absDir, fileName), buffer);
  return relPath;
}

export async function deleteUploadFile(
  relPath: string | null | undefined,
): Promise<void> {
  if (!relPath) return;
  const absPath = resolveSafeUploadPath(relPath);
  if (!absPath) return;
  try {
    await fs.unlink(absPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      console.error('[Uploads] Gagal menghapus berkas:', err);
    }
  }
}

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export class AttachmentValidationError extends Error {}

export async function saveUploadedAttachment(
  file: File,
  subdir: 'leaves' | 'external-duties' = 'leaves',
  maxBytes = 5_000_000,
): Promise<string> {
  const ext = ALLOWED_MIME_EXT[file.type];
  if (!Object.hasOwn(ALLOWED_MIME_EXT, file.type)) {
    throw new AttachmentValidationError(
      'Tipe lampiran tidak didukung. Gunakan file JPG, PNG, WebP, atau PDF.',
    );
  }
  if (file.size <= 0 || file.size > maxBytes) {
    throw new AttachmentValidationError('Ukuran lampiran maksimal 5 MB.');
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const fileName = `${crypto.randomUUID()}.${ext}`;
  const relPath = `${subdir}/${fileName}`;
  const absDir = path.join(/*turbopackIgnore: true*/ getUploadRootDir(), subdir);
  await fs.mkdir(absDir, { recursive: true });
  await fs.writeFile(path.join(/*turbopackIgnore: true*/ absDir, fileName), buffer);
  return relPath;
}

export function getMimeTypeFromExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.pdf':
      return 'application/pdf';
    default:
      return 'application/octet-stream';
  }
}

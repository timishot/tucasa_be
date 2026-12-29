/** What an uploaded ID really is, read from its first bytes (the browser's word isn't trusted). */
export function idFileType(data: Buffer): { type: string; ext: string } | null {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { type: 'image/jpeg', ext: 'jpg' };
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { type: 'image/png', ext: 'png' };
  if (data.subarray(0, 5).toString('latin1') === '%PDF-') return { type: 'application/pdf', ext: 'pdf' };
  return null;
}

/** The same for a document a tenant sends, which may be a WebP photo too. */
export function documentFileType(data: Buffer): { type: string; ext: string } | null {
  const webp = data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP';
  return webp ? { type: 'image/webp', ext: 'webp' } : idFileType(data);
}

export const MAX_ID_FILE_BYTES = 10 * 1024 * 1024;

/** The parts of a multer upload we use. */
export interface UploadedDocument {
  originalname: string;
  size: number;
  buffer: Buffer;
}

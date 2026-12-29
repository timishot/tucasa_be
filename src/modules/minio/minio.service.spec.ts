import { BadRequestException } from '@nestjs/common';
import { MinioService, UPLOAD_TYPES } from './minio.service';

const before = { ...process.env };
beforeAll(() => Object.assign(process.env, { MINIO_ACCESS_KEY: 'test', MINIO_SECRET_KEY: 'test' }));
afterAll(() => { process.env = before; });

const settings: Record<string, unknown> = { MINIO_ENDPOINT: 'https://files.example.test', MINIO_REGION: 'us-east-1', MINIO_BUCKET_NAME: 'homes' };
const store = () => new MinioService({ get: (k: string) => settings[k] } as never);

describe('upload links', () => {
  it.each(['text/html', 'image/svg+xml', 'application/xhtml+xml', 'text/xml', 'text/html; charset=utf-8', 'IMAGE/SVG+XML', '', undefined])('refuses %s', async (type) => {
    await expect(store().getPresignedUploadUrl(type as string)).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each(UPLOAD_TYPES)('takes %s, and only that type', async (type) => {
    const { uploadUrl } = await store().getPresignedUploadUrl(type);
    expect(new URL(uploadUrl).searchParams.get('X-Amz-SignedHeaders')?.split(';')).toContain('content-type');
  });

  it('takes one size only, up to the limit', async () => {
    const { uploadUrl } = await store().getPresignedUploadUrl('image/png', 1234);
    expect(new URL(uploadUrl).searchParams.get('X-Amz-SignedHeaders')?.split(';')).toContain('content-length');
    for (const bytes of [0, -1, NaN, 16 * 1024 * 1024]) await expect(store().getPresignedUploadUrl('image/png', bytes)).rejects.toBeInstanceOf(BadRequestException);
  });
});

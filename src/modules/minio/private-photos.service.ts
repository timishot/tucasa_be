import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { idFileType, type UploadedDocument } from '@/common/utils/file-type';
import { MinioService } from './minio.service';

export interface PrivatePhoto {
  key: string;
  type: string;
}

/** Photos of people's homes. Only a short-lived link opens one. */
@Injectable()
export class PrivatePhotosService {
  constructor(private readonly files: MinioService) {}

  /** Keeps all of them or none. `folder` is like "repairs/<home>". */
  async keep(folder: string, files: UploadedDocument[]): Promise<PrivatePhoto[]> {
    const kinds = files.map((f) => idFileType(f.buffer));
    if (kinds.some((k) => !k || k.ext === 'pdf')) throw new BadRequestException('Use JPG or PNG photos');
    const kept = files.map((f, i) => ({ body: f.buffer, key: `${folder}/${randomUUID()}.${kinds[i]!.ext}`, type: kinds[i]!.type }));
    const done = await Promise.allSettled(kept.map((p) => this.files.putPrivate(p.key, p.body, p.type)));
    const failed = done.find((d): d is PromiseRejectedResult => d.status === 'rejected');
    const photos = kept.map(({ key, type }) => ({ key, type }));
    if (failed) {
      await this.remove(photos.filter((_, i) => done[i].status === 'fulfilled'));
      throw failed.reason;
    }
    return photos;
  }

  links(photos: PrivatePhoto[] | null | undefined): Promise<string[]> {
    return Promise.all((photos ?? []).map((p) => this.files.privateLink(p.key, p.type)));
  }

  async remove(photos: PrivatePhoto[]): Promise<void> {
    if (photos.length) await this.files.removePrivate(photos.map((p) => p.key));
  }
}

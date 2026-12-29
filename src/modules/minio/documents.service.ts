import { BadRequestException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { documentFileType, type UploadedDocument } from '@/common/utils/file-type';
import { RequestCounts } from '@/lib/request-counts';
import { MinioService, PRIVATE_FILE } from './minio.service';

const HOUR = 60 * 60 * 1000;
/** Far more than anyone needs for a request, even choosing again a few times. */
export const MOST_AN_HOUR = 40;
const NAME = /^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;

const folderOf = (userId: string) => `documents/${userId}/`;

/**
 * IDs, proof of income and other papers people send with a request or an application. They live in the
 * private store under the person who sent them, and only a link that soon stops working opens one.
 */
@Injectable()
export class DocumentsService {
  private readonly sent = new RequestCounts();

  constructor(private readonly store: MinioService) {}

  /** Keeps a file and gives back what to send with the request: not an address anyone can open. */
  async keep(userId: string, file?: UploadedDocument): Promise<{ url: string }> {
    if (!file?.buffer?.length) throw new BadRequestException('Choose a file');
    const kind = documentFileType(file.buffer);
    if (!kind) throw new BadRequestException({ code: 'DOCUMENT_KIND', message: 'Use a JPG or PNG photo, or a PDF' });
    await this.countOne(userId);
    const key = `${folderOf(userId)}${randomUUID()}.${kind.ext}`;
    await this.store.putPrivate(key, file.buffer, kind.type);
    return { url: `${PRIVATE_FILE}${key}` };
  }

  private async countOne(userId: string): Promise<void> {
    const now = Date.now();
    const had = await this.sent.get(userId);
    const since = had && now - had.lastRequest < HOUR ? had : { key: userId, count: 0, lastRequest: now };
    if (since.count >= MOST_AN_HOUR) throw new HttpException("You've uploaded a lot of files. Try again in an hour.", HttpStatus.TOO_MANY_REQUESTS);
    await this.sent.set(userId, { ...since, count: since.count + 1 });
  }

  /** What was sent, if this person uploaded it themself and it's still there. */
  async theirs(url: string, userId: string): Promise<{ type: string; bytes: number } | null> {
    const folder = `${PRIVATE_FILE}${folderOf(userId)}`;
    if (!url.startsWith(folder) || !NAME.test(url.slice(folder.length))) return null;
    return this.store.privateFile(url.slice(PRIVATE_FILE.length));
  }

  /** Where to open one, for five minutes. The caller has checked that this person may see it. */
  async open(url: string | null | undefined): Promise<string> {
    if (url?.startsWith(PRIVATE_FILE)) return this.store.privateLink(url.slice(PRIVATE_FILE.length));
    // Sent before documents were private, and not moved yet.
    if (url && /^https?:\/\//.test(url)) return url;
    throw new NotFoundException('Document not found');
  }

  /** Deletes what someone uploaded, apart from the ones to keep. */
  async forget(userId: string, keep: string[] = []): Promise<void> {
    const kept = new Set(keep);
    const keys = await this.store.privateKeys(folderOf(userId));
    await this.store.removePrivate(keys.filter((key) => !kept.has(`${PRIVATE_FILE}${key}`)));
  }
}

import {
  S3Client,
  HeadObjectCommand,
  PutObjectCommand,
  GetObjectCommand,
  PutBucketPolicyCommand,
  HeadBucketCommand,
  CreateBucketCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { BadRequestException, Injectable, Logger, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * What the website uploads. Anyone can open these files at our own address, so nothing a browser
 * would run as a page (HTML, SVG, XML) may be added.
 */
export const UPLOAD_TYPES = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/webm', 'video/ogg', 'video/quicktime',
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
];

const MB = 1024 * 1024;
/** The biggest the website sends: 15 MB photos of homes, 100 MB videos and 10 MB files. */
export const mostBytes = (type: string) => (type.startsWith('image/') ? 15 : type.startsWith('video/') ? 100 : 10) * MB;

/** Marks a stored address as a key in the private store rather than a web address. */
export const PRIVATE_FILE = 'private:';

@Injectable()
export class MinioService implements OnModuleInit {
  private readonly logger = new Logger(MinioService.name);
  /** Signs upload/download links: uses the public address browsers reach. */
  private readonly s3Client: S3Client;
  /**
   * Calls MinIO from the server. Inside Docker the public address points
   * back at the API container, so MINIO_INTERNAL_ENDPOINT (e.g.
   * http://minio:9000) is used when set.
   */
  private readonly internalClient: S3Client;
  private readonly bucketName: string;
  /** IDs go here. It has no access policy, so only short-lived signed links can read it. */
  private readonly privateBucket: string;

  constructor(private readonly configService: ConfigService) {
    this.s3Client = this.createClient(
      this.configService.get<string>('MINIO_ENDPOINT'),
    );
    const internal = this.configService.get<string>('MINIO_INTERNAL_ENDPOINT');
    this.internalClient = internal
      ? this.createClient(internal)
      : this.s3Client;
    this.bucketName = this.configService.get<string>('MINIO_BUCKET_NAME') || '';
    this.privateBucket =
      this.configService.get<string>('MINIO_PRIVATE_BUCKET_NAME') || `${this.bucketName}-private`;
    if (this.privateBucket === this.bucketName)
      throw new Error('MINIO_PRIVATE_BUCKET_NAME must not be the public bucket');
  }

  private createClient(endpoint?: string) {
    return new S3Client({
      region: this.configService.get<string>('MINIO_REGION'),
      endpoint,
      credentials: {
        accessKeyId: (() => {
          if (!process.env.MINIO_ACCESS_KEY)
            throw new Error(
              'MINIO_ACCESS_KEY environment variable is not defined',
            );
          return process.env.MINIO_ACCESS_KEY;
        })(),
        secretAccessKey: (() => {
          if (!process.env.MINIO_SECRET_KEY)
            throw new Error(
              'MINIO_SECRET_KEY environment variable is not defined',
            );
          return process.env.MINIO_SECRET_KEY;
        })(),
      },
      forcePathStyle: true, // MinIO serves buckets as paths, not subdomains
    });
  }

  /**
   * Listing media is served straight from the bucket, so anonymous users may
   * read an object whose (random UUID) key they already have — but they must
   * not be able to LIST the bucket and enumerate every upload. This replaces
   * any broader policy (e.g. a hand-set "public" one that allowed listing).
   */
  async onModuleInit() {
    if (!this.bucketName) return;
    await this.ensurePrivateBucket();
    const policy = {
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'PublicReadObjectsOnly',
          Effect: 'Allow',
          Principal: { AWS: ['*'] },
          Action: ['s3:GetObject'],
          Resource: [`arn:aws:s3:::${this.bucketName}/*`],
        },
      ],
    };
    try {
      await this.internalClient.send(
        new PutBucketPolicyCommand({
          Bucket: this.bucketName,
          Policy: JSON.stringify(policy),
        }),
      );
      this.logger.log(
        `Bucket "${this.bucketName}" policy set: anonymous read, no listing`,
      );
    } catch (err) {
      this.logger.error(
        `Could not set policy on bucket "${this.bucketName}" (is it still listable?): ${err.message}`,
      );
    }
  }

  private async ensurePrivateBucket() {
    const Bucket = this.privateBucket;
    try {
      await this.internalClient.send(new HeadBucketCommand({ Bucket }));
    } catch {
      try {
        await this.internalClient.send(new CreateBucketCommand({ Bucket }));
        this.logger.log(`Private bucket "${Bucket}" created`);
      } catch (err) {
        this.logger.error(`No private bucket "${Bucket}", so IDs can't be uploaded: ${err.message}`);
      }
    }
  }

  /** Keeps a file nobody can open without a link from `privateLink`. */
  async putPrivate(key: string, body: Buffer, contentType: string): Promise<void> {
    try {
      await this.internalClient.send(
        new PutObjectCommand({ Bucket: this.privateBucket, Key: key, Body: body, ContentType: contentType }),
      );
    } catch (err) {
      this.logger.error(`Private upload failed: ${err.message}`);
      throw new ServiceUnavailableException("Your photo didn't upload. Try again in a moment.");
    }
  }

  /** A link to a private file that stops working after five minutes. */
  privateLink(key: string, contentType?: string): Promise<string> {
    return getSignedUrl(
      this.s3Client,
      new GetObjectCommand({
        Bucket: this.privateBucket,
        Key: key,
        ResponseContentDisposition: 'inline',
        ResponseCacheControl: 'no-store',
        ...(contentType ? { ResponseContentType: contentType } : {}),
      }),
      { expiresIn: 300 },
    );
  }

  /** Deletes private files. A file that can't be deleted is logged, and never stops the caller. */
  async removePrivate(keys: string[]): Promise<void> {
    for (const Key of keys) {
      try {
        await this.internalClient.send(new DeleteObjectCommand({ Bucket: this.privateBucket, Key }));
      } catch (err) {
        this.logger.error(`Private file ${Key} not deleted: ${err.message}`);
      }
    }
  }

  /** The link takes one file of this type and exactly this size. */
  async getPresignedUploadUrl(contentType: string, bytes?: number) {
    if (!UPLOAD_TYPES.includes(contentType)) throw new BadRequestException("We can't take this type of file");
    // A website from before this doesn't say the size. Only a development copy may still run one.
    if (bytes === undefined && process.env.NODE_ENV === 'production') throw new BadRequestException('Reload the page and add your file again');
    if (bytes !== undefined && !(Number.isInteger(bytes) && bytes > 0)) throw new BadRequestException('This file is empty. Choose another one.');
    if (bytes && bytes > mostBytes(contentType)) throw new BadRequestException(`This file is over ${mostBytes(contentType) / MB} MB. Choose a smaller one.`);
    const filename = crypto.randomUUID();
    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: filename,
      ContentType: contentType,
      ContentLength: bytes,
    });

    const url = await getSignedUrl(this.s3Client, command, {
      expiresIn: this.configService.get<number>('MINIO_EXPIRATION_TIME'),
      // Signed, so the link only takes the type and size it was asked for.
      signableHeaders: new Set(['content-type', 'content-length']),
    });
    const fileUrl = `${this.configService.get<string>('MINIO_ENDPOINT')}/${this.bucketName}/${filename}`;

    return { uploadUrl: url, fileUrl };
  }

  /** An address in our own public store. */
  isOurs(url: string): boolean {
    return !!this.bucketName && url.startsWith(`${this.configService.get<string>('MINIO_ENDPOINT')}/${this.bucketName}/`);
  }

  /** The private files whose names start like this. Empty, and logged, when the store doesn't answer. */
  async privateKeys(start: string): Promise<string[]> {
    const keys: string[] = [];
    let ContinuationToken: string | undefined;
    try {
      do {
        const page = await this.internalClient.send(new ListObjectsV2Command({ Bucket: this.privateBucket, Prefix: start, ContinuationToken }));
        keys.push(...(page.Contents ?? []).flatMap((it) => it.Key ?? []));
        ContinuationToken = page.NextContinuationToken;
      } while (ContinuationToken);
    } catch (err) {
      this.logger.error(`Private files not listed: ${err.message}`);
    }
    return keys;
  }

  /** What a private file is; null if it isn't there. */
  async privateFile(key: string): Promise<{ type: string; bytes: number } | null> {
    try {
      const it = await this.internalClient.send(new HeadObjectCommand({ Bucket: this.privateBucket, Key: key }));
      return { type: it.ContentType ?? '', bytes: it.ContentLength ?? 0 };
    } catch (err) {
      if (err?.$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async getPresignedDownloadUrl(fileName: string): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: fileName,
    });

    return getSignedUrl(this.s3Client, command, {
      expiresIn: this.configService.get<number>('MINIO_EXPIRATION_TIME'),
    });
  }
}

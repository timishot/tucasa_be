import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  PutBucketPolicyCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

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

  constructor(private readonly configService: ConfigService) {
    this.s3Client = this.createClient(
      this.configService.get<string>('MINIO_ENDPOINT'),
    );
    const internal = this.configService.get<string>('MINIO_INTERNAL_ENDPOINT');
    this.internalClient = internal
      ? this.createClient(internal)
      : this.s3Client;
    this.bucketName = this.configService.get<string>('MINIO_BUCKET_NAME') || '';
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

  async getPresignedUploadUrl(contentType: string) {
    const filename = crypto.randomUUID();
    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: filename,
      ContentType: contentType,
    });

    const url = await getSignedUrl(this.s3Client, command, {
      expiresIn: this.configService.get<number>('MINIO_EXPIRATION_TIME'),
    });
    const fileUrl = `${this.configService.get<string>('MINIO_ENDPOINT')}/${this.bucketName}/${filename}`;

    return { uploadUrl: url, fileUrl };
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

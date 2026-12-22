import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface PresignedUploadResult {
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
}

export interface MediaStorage {
  createPresignedUploadUrl(
    objectKey: string,
    contentType: string,
    expiresInSeconds?: number,
  ): Promise<PresignedUploadResult>;
  createPresignedDownloadUrl(objectKey: string, expiresInSeconds?: number): Promise<string>;
  deleteObject(objectKey: string): Promise<void>;
  objectExists(objectKey: string): Promise<boolean>;
}

export interface R2MediaStorageConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}

export class R2MediaStorage implements MediaStorage {
  private readonly client: S3Client;
  private readonly bucketName: string;

  constructor(config: R2MediaStorageConfig) {
    this.bucketName = config.bucketName;
    this.client = new S3Client({
      region: 'auto',
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  async createPresignedUploadUrl(
    objectKey: string,
    contentType: string,
    expiresInSeconds = 900,
  ): Promise<PresignedUploadResult> {
    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: objectKey,
      ContentType: contentType,
    });
    const uploadUrl = await getSignedUrl(this.client, command, {
      expiresIn: expiresInSeconds,
    });
    return {
      uploadUrl,
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
      },
    };
  }

  async createPresignedDownloadUrl(objectKey: string, expiresInSeconds = 3600): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: objectKey,
    });
    return getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
  }

  async deleteObject(objectKey: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucketName,
        Key: objectKey,
      }),
    );
  }

  async objectExists(objectKey: string): Promise<boolean> {
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: objectKey,
        }),
      );
      return true;
    } catch {
      return false;
    }
  }
}

export class InMemoryMediaStorage implements MediaStorage {
  private readonly objects = new Map<string, { data: Buffer; contentType: string }>();

  putObject(objectKey: string, data: Buffer, contentType: string): void {
    this.objects.set(objectKey, { data, contentType });
  }

  getObject(objectKey: string): { data: Buffer; contentType: string } | undefined {
    return this.objects.get(objectKey);
  }

  async createPresignedUploadUrl(
    objectKey: string,
    contentType: string,
  ): Promise<PresignedUploadResult> {
    return {
      uploadUrl: `https://r2.test/presigned-put/${encodeURIComponent(objectKey)}`,
      method: 'PUT',
      headers: { 'Content-Type': contentType },
    };
  }

  async createPresignedDownloadUrl(objectKey: string): Promise<string> {
    return `https://r2.test/presigned-get/${encodeURIComponent(objectKey)}`;
  }

  async deleteObject(objectKey: string): Promise<void> {
    this.objects.delete(objectKey);
  }

  async objectExists(objectKey: string): Promise<boolean> {
    return this.objects.has(objectKey);
  }
}

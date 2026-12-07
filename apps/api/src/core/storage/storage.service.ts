import { Inject, Injectable } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { ENV } from '../config/config.module';
import type { Env } from '../config/env';

export interface StoredObject {
  body: Buffer;
  contentType: string;
}

/**
 * Dateien im Objektspeicher (Unterschriften, später Verträge als PDF und Fotos).
 * Schlüssel beginnen immer mit `schools/<schoolId>/`, damit klar ist, wem eine
 * Datei gehört. Zugriff nur über die API, nie direkt aus dem Browser.
 */
@Injectable()
export class StorageService {
  private readonly client: S3Client | null;
  private readonly memory = new Map<string, StoredObject>();

  constructor(@Inject(ENV) private readonly env: Env) {
    this.client =
      env.STORAGE_DRIVER === 's3'
        ? new S3Client({
            endpoint: env.S3_ENDPOINT,
            region: env.S3_REGION,
            forcePathStyle: true,
            credentials: {
              accessKeyId: env.S3_ACCESS_KEY_ID,
              secretAccessKey: env.S3_SECRET_ACCESS_KEY,
            },
          })
        : null;
  }

  static key(schoolId: string, ...parts: string[]): string {
    return ['schools', schoolId, ...parts].join('/');
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    if (!this.client) {
      this.memory.set(key, { body, contentType });
      return;
    }
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.env.S3_BUCKET,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  /** Dateien löschen (Löschfristen). Fehlende Dateien sind kein Fehler. */
  async delete(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      if (!this.client) {
        this.memory.delete(key);
        continue;
      }
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.env.S3_BUCKET, Key: key }),
      );
    }
  }

  async get(key: string): Promise<StoredObject | null> {
    if (!this.client) return this.memory.get(key) ?? null;
    try {
      const res = await this.client.send(
        new GetObjectCommand({ Bucket: this.env.S3_BUCKET, Key: key }),
      );
      const bytes = await res.Body?.transformToByteArray();
      if (!bytes) return null;
      return {
        body: Buffer.from(bytes),
        contentType: res.ContentType ?? 'application/octet-stream',
      };
    } catch (error) {
      if ((error as { name?: string }).name === 'NoSuchKey') return null;
      throw error;
    }
  }
}

import { v2 as cloudinary } from 'cloudinary';
import { Readable } from 'node:stream';
import { ErrorCode, ServiceUnavailableError, ValidationError } from '../../../shared/errors.js';
import type {
  DeleteFileRef,
  SignedUrlResult,
  StorageProvider,
  StoredFileResult,
  StoreFileInput,
} from './storageProvider.js';

export interface CloudinaryClientLike {
  config(options: {
    cloud_name: string;
    api_key: string;
    api_secret: string;
    secure: boolean;
  }): unknown;
  uploader: {
    upload_stream(
      options: Record<string, unknown>,
      callback: (error: unknown, result?: Record<string, unknown>) => void,
    ): NodeJS.WritableStream;
    destroy(
      publicId: string,
      options?: Record<string, unknown>,
    ): Promise<unknown>;
  };
  utils: {
    private_download_url(
      publicId: string,
      format: string,
      options?: Record<string, unknown>,
    ): string;
  };
}

export interface CloudinaryStorageConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  folder?: string;
  maxRetries?: number;
  client?: CloudinaryClientLike;
}

const DEFAULT_SIGNED_URL_TTL_SECONDS = 300;
const PRIVATE_FOLDER = 'bfms_pacs_private';

export function createCloudinaryStorageProvider(
  cfg: CloudinaryStorageConfig,
): StorageProvider {
  if (!cfg.cloudName || !cfg.apiKey || !cfg.apiSecret) {
    throw new Error(
      'Cloudinary storage configuration incomplete: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are required',
    );
  }

  const client: CloudinaryClientLike =
    cfg.client ?? (cloudinary as unknown as CloudinaryClientLike);
  client.config({
    cloud_name: cfg.cloudName,
    api_key: cfg.apiKey,
    api_secret: cfg.apiSecret,
    secure: true,
  });

  const folder = cfg.folder ?? PRIVATE_FOLDER;
  const maxRetries = cfg.maxRetries ?? 2;

  function uploadOnce(publicId: string, format: string, buffer: Buffer): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const stream = client.uploader.upload_stream(
        {
          public_id: publicId,
          folder,
          resource_type: 'raw',
          type: 'authenticated',
          overwrite: false,
          unique_filename: false,
          use_filename: false,
          format,
        },
        (err, result) => {
          if (err || !result) {
            reject(err ?? new Error('Cloudinary returned an empty upload result'));
            return;
          }
          resolve(result);
        },
      );
      Readable.from(buffer).pipe(stream);
    });
  }

  return {
    name: 'cloudinary',

    async store(input: StoreFileInput): Promise<StoredFileResult> {
      const format = input.extension.replace(/^\./, '').toLowerCase();
      if (!format) {
        throw new ValidationError('File format extension is required for Cloudinary storage');
      }
      // Always use UUID-based storageKey without path traversal as the Cloudinary public_id base
      const baseId = input.storageKey.replace(/\.[^.]+$/, '');
      if (!/^[a-f0-9-]{36}$/i.test(baseId)) {
        throw new ValidationError('Invalid UUID storage key for Cloudinary upload');
      }

      let lastErr: unknown;
      for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        try {
          const res = await uploadOnce(baseId, format, input.buffer);
          const publicId = typeof res['public_id'] === 'string' ? res['public_id'] : `${folder}/${baseId}`;
          const assetId = typeof res['asset_id'] === 'string' ? res['asset_id'] : null;
          const resourceType =
            typeof res['resource_type'] === 'string' ? res['resource_type'] : 'raw';
          const returnedFormat = typeof res['format'] === 'string' ? res['format'] : format;

          return {
            storageProvider: 'cloudinary',
            storageKey: input.storageKey,
            cloudinaryAssetId: assetId,
            cloudinaryPublicId: publicId,
            resourceType,
            format: returnedFormat,
          };
        } catch (err) {
          lastErr = err;
          if (attempt < maxRetries) {
            await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
          }
        }
      }

      const safeMessage =
        lastErr instanceof Error && lastErr.message.trim().length > 0
          ? 'Cloudinary private storage upload failed after retries'
          : 'Cloudinary private storage upload failed';
      throw new ServiceUnavailableError(safeMessage, ErrorCode.EXTERNAL_API_UNAVAILABLE);
    },

    async delete(ref: DeleteFileRef): Promise<void> {
      if (!ref.cloudinaryPublicId) {
        return;
      }
      await client.uploader
        .destroy(ref.cloudinaryPublicId, {
          resource_type: ref.resourceType ?? 'raw',
          type: 'authenticated',
          invalidate: true,
        })
        .catch(() => undefined);
    },

    async deletePermanent(ref: DeleteFileRef): Promise<{ removed: boolean }> {
      if (!ref.cloudinaryPublicId) {
        return { removed: false };
      }
      try {
        const res = (await client.uploader.destroy(ref.cloudinaryPublicId, {
          resource_type: ref.resourceType ?? 'raw',
          type: 'authenticated',
          invalidate: true,
        })) as { result?: string } | undefined;
        const resultStr = String(res?.result ?? '').toLowerCase();
        if (resultStr === 'ok') {
          return { removed: true };
        }
        if (resultStr === 'not found') {
          return { removed: false };
        }
        throw new ServiceUnavailableError(
          `Cloudinary permanent deletion returned unexpected result: ${resultStr || 'empty'}`,
          ErrorCode.EXTERNAL_API_UNAVAILABLE,
        );
      } catch (err) {
        if (err instanceof ServiceUnavailableError) throw err;
        throw new ServiceUnavailableError(
          'Cloudinary permanent asset deletion failed; database record preserved for safe retry',
          ErrorCode.EXTERNAL_API_UNAVAILABLE,
        );
      }
    },

    async getSignedDownloadUrl(
      ref: DeleteFileRef,
      expiresInSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS,
    ): Promise<SignedUrlResult> {
      if (!ref.cloudinaryPublicId) {
        throw new ValidationError('Missing Cloudinary public ID for signed download URL');
      }
      const ttl = Math.max(30, Math.min(900, Math.round(expiresInSeconds)));
      const expiresAt = Math.floor(Date.now() / 1000) + ttl;
      const ext = ref.storageKey.split('.').pop()?.toLowerCase() ?? 'raw';
      const url = client.utils.private_download_url(ref.cloudinaryPublicId, ext, {
        resource_type: ref.resourceType ?? 'raw',
        type: 'authenticated',
        attachment: true,
        expires_at: expiresAt,
      });
      return { url, expiresInSeconds: ttl };
    },
  };
}

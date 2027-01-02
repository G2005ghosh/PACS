import path from 'node:path';
import type { EnvConfig } from '../../../types/env.js';
import { createCloudinaryStorageProvider } from './cloudinaryStorageProvider.js';
import { createLocalStorageProvider } from './localStorageProvider.js';
import type { StorageProvider } from './storageProvider.js';

export type {
  DeleteFileRef,
  SignedUrlResult,
  StorageProvider,
  StorageProviderName,
  StoredFileResult,
  StoreFileInput,
} from './storageProvider.js';
export { createLocalStorageProvider } from './localStorageProvider.js';
export {
  createCloudinaryStorageProvider,
  type CloudinaryClientLike,
  type CloudinaryStorageConfig,
} from './cloudinaryStorageProvider.js';

export function createStorageProviderFromEnv(env?: Partial<EnvConfig>): StorageProvider {
  const provider = env?.UPLOAD_STORAGE_PROVIDER ?? 'local';
  if (provider === 'cloudinary') {
    if (
      !env?.CLOUDINARY_CLOUD_NAME ||
      !env?.CLOUDINARY_API_KEY ||
      !env?.CLOUDINARY_API_SECRET
    ) {
      throw new Error(
        'UPLOAD_STORAGE_PROVIDER=cloudinary requires CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in backend/.env',
      );
    }
    return createCloudinaryStorageProvider({
      cloudName: env.CLOUDINARY_CLOUD_NAME,
      apiKey: env.CLOUDINARY_API_KEY,
      apiSecret: env.CLOUDINARY_API_SECRET,
    });
  }
  const storageDir =
    process.env['UPLOAD_STORAGE_DIR'] || path.resolve(process.cwd(), '.uploads');
  return createLocalStorageProvider(storageDir);
}

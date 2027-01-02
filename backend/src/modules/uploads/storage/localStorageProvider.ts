import fs from 'node:fs/promises';
import path from 'node:path';
import { ValidationError } from '../../../shared/errors.js';
import type {
  DeleteFileRef,
  StorageProvider,
  StoredFileResult,
  StoreFileInput,
} from './storageProvider.js';

export function createLocalStorageProvider(storageDir: string): StorageProvider {
  const resolvedRoot = path.resolve(storageDir);

  function resolveSafePath(storageKey: string): string {
    const safeName = path.basename(storageKey);
    if (!safeName || safeName !== storageKey || safeName.includes('..')) {
      throw new ValidationError('Invalid attachment storage path');
    }
    const targetPath = path.resolve(resolvedRoot, safeName);
    if (!targetPath.startsWith(resolvedRoot + path.sep)) {
      throw new ValidationError('Invalid attachment storage path');
    }
    return targetPath;
  }

  return {
    name: 'local',

    async store(input: StoreFileInput): Promise<StoredFileResult> {
      const targetPath = resolveSafePath(input.storageKey);
      await fs.mkdir(resolvedRoot, { recursive: true, mode: 0o700 });
      await fs.writeFile(targetPath, input.buffer, { mode: 0o600 });
      return {
        storageProvider: 'local',
        storageKey: input.storageKey,
        cloudinaryAssetId: null,
        cloudinaryPublicId: null,
        resourceType: null,
        format: input.extension.replace(/^\./, '').toLowerCase() || null,
      };
    },

    async delete(ref: DeleteFileRef): Promise<void> {
      const targetPath = resolveSafePath(ref.storageKey);
      await fs.unlink(targetPath).catch(() => undefined);
    },

    async deletePermanent(ref: DeleteFileRef): Promise<{ removed: boolean }> {
      const targetPath = resolveSafePath(ref.storageKey);
      try {
        await fs.unlink(targetPath);
        return { removed: true };
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
          return { removed: false };
        }
        throw err;
      }
    },

    async readBuffer(ref: DeleteFileRef): Promise<Buffer> {
      const targetPath = resolveSafePath(ref.storageKey);
      return fs.readFile(targetPath);
    },
  };
}

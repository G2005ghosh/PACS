export type StorageProviderName = 'local' | 'cloudinary';

export interface StoreFileInput {
  storageKey: string;
  extension: string;
  mimeType: string;
  buffer: Buffer;
}

export interface StoredFileResult {
  storageProvider: StorageProviderName;
  storageKey: string;
  cloudinaryAssetId: string | null;
  cloudinaryPublicId: string | null;
  resourceType: string | null;
  format: string | null;
}

export interface DeleteFileRef {
  storageKey: string;
  cloudinaryPublicId?: string | null;
  resourceType?: string | null;
}

export interface SignedUrlResult {
  url: string;
  expiresInSeconds: number;
}

export interface StorageProvider {
  readonly name: StorageProviderName;
  store(input: StoreFileInput): Promise<StoredFileResult>;
  delete(ref: DeleteFileRef): Promise<void>;
  deletePermanent?(ref: DeleteFileRef): Promise<{ removed: boolean }>;
  readBuffer?(ref: DeleteFileRef): Promise<Buffer>;
  getSignedDownloadUrl?(ref: DeleteFileRef, expiresInSeconds?: number): Promise<SignedUrlResult>;
}

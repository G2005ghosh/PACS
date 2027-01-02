export type NodeEnv = 'development' | 'test' | 'production';

export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export type JwtAlgorithm = 'RS256' | 'EdDSA';

export type UploadStorageProvider = 'local' | 'cloudinary';

export interface EnvConfig {
  NODE_ENV: NodeEnv;
  PORT: number;
  MONGODB_URI: string;
  MONGODB_DATABASE_NAME: string | undefined;
  MONGODB_EXPECTED_HOST: string | undefined;
  MONGODB_AUTO_INDEX: boolean | undefined;
  REDIS_QUEUE_URL: string;
  REDIS_SECURITY_URL: string;
  REDIS_TLS_ENABLED: boolean;
  REDIS_KEY_PREFIX: string;
  CORS_ALLOWED_ORIGINS: readonly string[];
  LOG_LEVEL: LogLevel;
  LOG_PRETTY: boolean;
  TRUST_PROXY: string;
  REQUEST_BODY_LIMIT: string;
  SHUTDOWN_TIMEOUT_MS: number;
  AUTH_PEPPER_CURRENT_VERSION: number;
  AUTH_PEPPER_ACTIVE: string | undefined;
  AUTH_PEPPERS: Readonly<Record<number, string>>;
  AUTH_ARGON2_SALT_LENGTH: number;
  JWT_ACTIVE_KID: string;
  JWT_PRIVATE_KEY_CURRENT: string | undefined;
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
  JWT_ACCESS_TTL: string;
  JWT_ALGORITHM: JwtAlgorithm;
  JWT_CLOCK_SKEW_SECONDS: number;
  JWT_PUBLIC_KEYS: Readonly<Record<string, string>> | undefined;
  SESSION_ABSOLUTE_TTL: string;
  SESSION_INACTIVITY_TIMEOUT_MINUTES: number;
  PASSWORD_RESET_TTL_MINUTES: number;
  COOKIE_SIGNING_SECRET: string | undefined;
  COOKIE_SECURE: boolean;
  BANK_DEK_KEY_V1: string | undefined;
  BANK_HMAC_PEPPER_V1: string | undefined;
  UPLOAD_STORAGE_PROVIDER: UploadStorageProvider;
  CLOUDINARY_CLOUD_NAME: string | undefined;
  CLOUDINARY_API_KEY: string | undefined;
  CLOUDINARY_API_SECRET: string | undefined;
  CLAMAV_ENABLED: boolean;
  CLAMAV_HOST: string;
  CLAMAV_PORT: number;
  CLAMAV_TIMEOUT_MS: number;
}

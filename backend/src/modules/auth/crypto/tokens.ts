import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function generateOpaqueToken(byteLength = 32): string {
  if (!Number.isSafeInteger(byteLength) || byteLength < 16) {
    throw new Error('Opaque token byteLength must be an integer >= 16');
  }
  return randomBytes(byteLength).toString('base64url');
}

export function hashOpaqueToken(rawToken: string): string {
  if (typeof rawToken !== 'string' || rawToken.length === 0) {
    throw new Error('Opaque token must be a non-empty string');
  }
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  const maxLen = Math.max(bufA.length, bufB.length, 1);
  const paddedA = Buffer.alloc(maxLen);
  const paddedB = Buffer.alloc(maxLen);
  bufA.copy(paddedA);
  bufB.copy(paddedB);

  const bytesEqual = timingSafeEqual(paddedA, paddedB);
  return bytesEqual && bufA.length === bufB.length;
}

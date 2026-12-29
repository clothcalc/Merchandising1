import { createHash, randomBytes } from 'node:crypto';

// Opaque tokens (sessions, email verification, invitations) are random bytes
// stored as SHA-256 hashes. Password hashing lives in `passwords.ts` and uses
// Web Crypto PBKDF2-HMAC-SHA256.

export function generateOpaqueToken(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url');
}

export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

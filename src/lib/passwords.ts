// Password hashing for the Cloudflare-only (SQLite/D1) backend.
//
// On PostgreSQL hashing ran inside the database (pgcrypto bcrypt) because the
// Workers Free plan allows 10 ms of CPU per request and a pure-JavaScript
// password hash exceeded it. SQLite/D1 has no pgcrypto, so hashing now runs in
// the Worker using the native Web Crypto PBKDF2 implementation, which is
// several times cheaper than pure-JS bcrypt/Argon2id.
//
// Format:  pbkdf2-sha256$<iterations>$<salt hex>$<derived key hex>
//
// The iteration count is tuned to stay inside the free-plan CPU budget; see
// PBKDF2_ITERATIONS. Every hash carries its own iteration count, so stored
// hashes can be raised later and are upgraded on the next successful sign-in.
//
// Hashes written before the D1 port (bcrypt $2a$12$..., legacy Argon2id PHC
// strings) are rejected here: they cannot be verified inside the Worker CPU
// budget. Those accounts use the normal "forgot password" flow once to set a
// new password.

import { hashOpaqueToken } from './crypto';

/** PBKDF2-HMAC-SHA256 iterations tuned for the Cloudflare Workers free plan (10 ms CPU). */
export const PBKDF2_ITERATIONS = 30000;

const PBKDF2_ALGORITHM = 'pbkdf2-sha256';
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const MAX_ITERATIONS = 1000000;

/** A valid hash at the current iteration count, used to keep unknown-email logins uniform. */
const DUMMY_HASH =
  'pbkdf2-sha256$30000$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000';

type ParsedHash = {
  iterations: number;
  salt: Uint8Array;
  hash: Uint8Array;
};

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

function fromHex(value: string): Uint8Array | null {
  if (value.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function subtle(): SubtleCrypto {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) throw new Error('Web Crypto is not available in this runtime.');
  return cryptoApi.subtle;
}

function parseHash(encoded: string): ParsedHash | null {
  const parts = encoded.split('$');
  if (parts.length !== 4 || parts[0] !== PBKDF2_ALGORITHM) return null;
  if (!/^\d+$/.test(parts[1])) return null;
  const iterations = Number(parts[1]);
  if (iterations < 1 || iterations > MAX_ITERATIONS) return null;
  const salt = fromHex(parts[2]);
  const hash = fromHex(parts[3]);
  if (!salt || salt.length !== SALT_BYTES || !hash || hash.length !== KEY_BYTES) return null;
  return { iterations, salt, hash };
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const cryptoApi = subtle();
  const key = await cryptoApi.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await cryptoApi.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    key,
    KEY_BYTES * 8
  );
  return new Uint8Array(bits);
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function isPbkdf2Hash(hash: string): boolean {
  return parseHash(hash) !== null;
}

/** True when the stored hash should be replaced on the next successful sign-in. */
export function passwordNeedsRehash(hash: string): boolean {
  const parsed = parseHash(hash);
  return !parsed || parsed.iterations !== PBKDF2_ITERATIONS;
}

/**
 * Hashes a password with PBKDF2-HMAC-SHA256. The optional second argument is
 * accepted for backwards compatibility with callers that used to pass a
 * database client; hashing no longer needs one.
 */
export async function hashPassword(password: string, _db?: unknown): Promise<string> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const derived = await derive(password, salt, PBKDF2_ITERATIONS);
  return `${PBKDF2_ALGORITHM}$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(derived)}`;
}

/**
 * Verifies a password against a stored PBKDF2 hash. Legacy bcrypt and Argon2id
 * hashes are rejected on the D1 backend; those accounts reset their password.
 */
export async function verifyPassword(storedHash: string, password: string, _db?: unknown): Promise<boolean> {
  const parsed = parseHash(storedHash);
  if (!parsed) return false;
  try {
    const derived = await derive(password, parsed.salt, parsed.iterations);
    return constantTimeEqual(derived, parsed.hash);
  } catch {
    return false;
  }
}

/** Hash used when the email does not exist, so the response time stays uniform. */
export function dummyPasswordHash(): string {
  return DUMMY_HASH;
}

export { hashOpaqueToken };

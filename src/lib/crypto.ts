import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { argon2idAsync } from '@noble/hashes/argon2.js';

// Opaque tokens (sessions, email verification, invitations) are random bytes
// stored as SHA-256 hashes. Password hashing lives in `passwords.ts` and runs
// inside PostgreSQL; this module keeps only the legacy Argon2id verifier so
// accounts created before that change can still sign in once and be upgraded.

// Bounds applied when reading an encoded hash before re-computing it.
const MAX_MEMORY_KIB = 262144;
const MAX_ITERATIONS = 10;
const MAX_PARALLELISM = 4;

type ParsedHash = {
  memory: number;
  iterations: number;
  parallelism: number;
  salt: Uint8Array;
  hash: Uint8Array;
};

function decodeBase64(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]+$/.test(value)) return null;
  return new Uint8Array(Buffer.from(value, 'base64'));
}

function parseArgon2idHash(encoded: string): ParsedHash | null {
  const parts = encoded.split('$');
  // ['', 'argon2id', 'v=19', 'm=...,t=...,p=...', salt, hash]
  if (parts.length !== 6 || parts[0] !== '' || parts[1] !== 'argon2id') return null;
  if (parts[2] !== 'v=19') return null;
  const params = new Map<string, number>();
  for (const pair of parts[3].split(',')) {
    const [key, raw] = pair.split('=');
    if (!key || raw === undefined || !/^\d+$/.test(raw)) return null;
    params.set(key, Number(raw));
  }
  const memory = params.get('m');
  const iterations = params.get('t');
  const parallelism = params.get('p');
  if (!memory || !iterations || !parallelism) return null;
  if (memory > MAX_MEMORY_KIB || iterations > MAX_ITERATIONS || parallelism > MAX_PARALLELISM) return null;
  if (memory < 8 * parallelism) return null;
  const salt = decodeBase64(parts[4]);
  const hash = decodeBase64(parts[5]);
  if (!salt || salt.length < 8 || !hash || hash.length < 16) return null;
  return { memory, iterations, parallelism, salt, hash };
}

export function generateOpaqueToken(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url');
}

export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** True for the Argon2id PHC strings written before PostgreSQL bcrypt. */
export function isLegacyArgon2Hash(encoded: string): boolean {
  return encoded.startsWith('$argon2id$');
}

/**
 * Verifies an Argon2id PHC hash produced by the previous implementation.
 * Retained only for the one-time upgrade path; new hashes are bcrypt.
 */
export async function verifyLegacyArgon2Password(encoded: string, password: string): Promise<boolean> {
  try {
    const parsed = parseArgon2idHash(encoded);
    if (!parsed) return false;
    const derived = await argon2idAsync(password, parsed.salt, {
      t: parsed.iterations,
      m: parsed.memory,
      p: parsed.parallelism,
      dkLen: parsed.hash.length
    });
    const actual = new Uint8Array(derived);
    if (actual.length !== parsed.hash.length) return false;
    return timingSafeEqual(Buffer.from(actual), Buffer.from(parsed.hash));
  } catch {
    return false;
  }
}

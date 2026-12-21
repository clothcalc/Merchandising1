import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { argon2idAsync } from '@noble/hashes/argon2.js';

// Argon2id parameters follow the OWASP Password Storage Cheat Sheet
// recommendation (19 MiB memory, 2 iterations, 1 degree of parallelism).
// The implementation is pure JavaScript (@noble/hashes) so the same code runs
// on Node.js and on the Cloudflare Workers runtime, where native addons and
// dynamically compiled WebAssembly are not available.
// Hashes use the standard PHC string format and stay compatible with hashes
// produced earlier by @node-rs/argon2 ($argon2id$v=19$m=19456,t=2,p=1$...).
const ARGON2_MEMORY_KIB = 19456;
const ARGON2_ITERATIONS = 2;
const ARGON2_PARALLELISM = 1;
const ARGON2_HASH_LENGTH = 32;
const ARGON2_SALT_LENGTH = 16;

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

function encodeBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64').replace(/=+$/, '');
}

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

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(ARGON2_SALT_LENGTH);
  const derived = await argon2idAsync(password, salt, {
    t: ARGON2_ITERATIONS,
    m: ARGON2_MEMORY_KIB,
    p: ARGON2_PARALLELISM,
    dkLen: ARGON2_HASH_LENGTH
  });
  return (
    '$argon2id$v=19$m=' +
    ARGON2_MEMORY_KIB +
    ',t=' +
    ARGON2_ITERATIONS +
    ',p=' +
    ARGON2_PARALLELISM +
    '$' +
    encodeBase64(salt) +
    '$' +
    encodeBase64(derived)
  );
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    const parsed = parseArgon2idHash(passwordHash);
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

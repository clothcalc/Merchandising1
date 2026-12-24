import { getSystemPrisma, type DbClient } from './prisma';
import { hashOpaqueToken, isLegacyArgon2Hash, verifyLegacyArgon2Password } from './crypto';

// Password hashing runs inside PostgreSQL (see
// prisma/migrations/20261224000000_phase9_password_hashing). The Cloudflare
// Workers free plan allows 10 ms of CPU per request, while one pure-JavaScript
// Argon2id verification costs about 115-150 ms, so every sign-in terminated
// with "Worker exceeded resource limits" (error 1102). bcrypt executed by the
// database keeps strong, salted, adaptive hashing without spending Worker CPU.
//
// Stored hashes are standard bcrypt strings ($2a$...). Accounts created before
// this change hold Argon2id hashes; those are verified by the Node.js runtime
// and replaced with a bcrypt hash on their next successful sign-in.

/** A syntactically valid bcrypt hash used to keep unknown-email logins uniform. */
const DUMMY_HASH = '$2a$12$8K9v31JYQNROwE1rpzVV.eTClYIFCeRPwPB4e/ny6B0.Ka8EpvBeO';

const BCRYPT_PREFIX = '$2';

export function isBcryptHash(hash: string): boolean {
  return hash.startsWith(BCRYPT_PREFIX);
}

/** True when the stored hash should be replaced on the next successful sign-in. */
export function passwordNeedsRehash(hash: string): boolean {
  return !isBcryptHash(hash);
}

export async function hashPassword(password: string, db: DbClient = getSystemPrisma()): Promise<string> {
  const rows = await db.$queryRaw<Array<{ hash: string }>>`SELECT public.app_hash_password(${password}) AS hash`;
  const hash = rows[0]?.hash;
  if (!hash) throw new Error('Password hashing failed.');
  return hash;
}

export async function verifyPassword(
  storedHash: string,
  password: string,
  db: DbClient = getSystemPrisma()
): Promise<boolean> {
  if (isBcryptHash(storedHash)) {
    const rows = await db.$queryRaw<Array<{ valid: boolean }>>`
      SELECT public.app_verify_password(${storedHash}, ${password}) AS valid
    `;
    return rows[0]?.valid === true;
  }
  // Legacy Argon2id hashes predate the PostgreSQL hashing path. Verifying one
  // still works on Node.js and is upgraded to bcrypt immediately afterwards.
  if (isLegacyArgon2Hash(storedHash)) {
    return verifyLegacyArgon2Password(storedHash, password);
  }
  return false;
}

/** Hash used when the email does not exist, so the response time stays uniform. */
export function dummyPasswordHash(): string {
  return DUMMY_HASH;
}

export { hashOpaqueToken };

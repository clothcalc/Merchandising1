// Resets a user's password using the same PBKDF2-HMAC-SHA256 format as the app.
//
// Usage:
//   npm run admin:reset-password -- --remote --email admin@gmms.clothcalc.workers.dev
//   npm run admin:reset-password -- --remote --email admin@gmms.clothcalc.workers.dev --password "YourNewPassword123"
//   npm run admin:reset-password -- --db .local/tmp/gmms-sqlite.db --email admin@gmms.local
//
// With no --password, a strong temporary password is generated and printed once.
// The target account's sessions are revoked and its recent failed-login attempts
// are cleared so the new password works immediately.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PBKDF2_ITERATIONS = 30000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 200;
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function usage() {
  console.log(
    [
      'Reset a GMMS account password (same PBKDF2 format the app verifies).',
      '',
      'Usage:',
      '  npm run admin:reset-password -- --remote [--email <email>] [--password <password>]',
      '  npm run admin:reset-password -- --db <sqlite-file> [--email <email>] [--password <password>]',
      '',
      'Options:',
      '  --remote           Target the live Cloudflare D1 database "gmms" (uses Wrangler).',
      '  --db <file>        Target a local SQLite file instead (for example .local/tmp/gmms-sqlite.db).',
      '  --email <email>    Account to reset. Defaults to admin@gmms.clothcalc.workers.dev.',
      '  --password <text>  Use this password. Omit to generate a strong temporary password.',
      '  --help             Show this help.',
      '',
      'The account must already exist. All sessions for the account are revoked and',
      'failed-login attempts for that email are cleared.'
    ].join('\n')
  );
}

function parseArgs(argv) {
  const options = { remote: false, db: null, email: 'admin@gmms.clothcalc.workers.dev', password: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--remote') {
      options.remote = true;
    } else if (arg === '--db') {
      options.db = argv[++index];
      if (!options.db) throw new Error('--db needs a SQLite file path.');
    } else if (arg === '--email') {
      options.email = argv[++index];
      if (!options.email) throw new Error('--email needs an email address.');
    } else if (arg === '--password') {
      options.password = argv[++index];
      if (!options.password) throw new Error('--password needs a value.');
    } else {
      throw new Error('Unknown argument: ' + arg);
    }
  }
  return options;
}

function normalizeEmail(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase();
}

function validateEmail(email) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Enter a valid email address.');
  }
}

function validatePassword(password) {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error('Password must be at least ' + MIN_PASSWORD_LENGTH + ' characters.');
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new Error('Password must be at most ' + MAX_PASSWORD_LENGTH + ' characters.');
  }
}

function generatePassword() {
  const randomInt = (max) => crypto.randomInt(0, max);
  const pick = (alphabet, count) => {
    let out = '';
    for (let i = 0; i < count; i += 1) out += alphabet[randomInt(alphabet.length)];
    return out;
  };
  const letters = pick(PASSWORD_ALPHABET, 20);
  // Guarantee every class the app's composition guidance expects: upper, lower, digit, symbol.
  return letters + pick('ABCDEFGHJKLMNPQRSTUVWXYZ', 1) + pick('abcdefghijkmnopqrstuvwxyz', 1) + pick('23456789', 2) + '!';
}

function hashPassword(password) {
  const salt = crypto.randomBytes(SALT_BYTES);
  const derived = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, KEY_BYTES, 'sha256');
  return 'pbkdf2-sha256$' + PBKDF2_ITERATIONS + '$' + salt.toString('hex') + '$' + derived.toString('hex');
}

function sqlString(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function runRemoteD1(sql) {
  const wranglerBin = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  if (!fs.existsSync(wranglerBin)) {
    throw new Error('Wrangler is not installed. Run npm install, then try again.');
  }
  const result = spawnSync(
    process.execPath,
    [wranglerBin, 'd1', 'execute', 'gmms', '--remote', '--json', '--command', sql],
    { cwd: root, encoding: 'utf8', shell: false }
  );
  if (result.error) throw result.error;
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  if (result.status !== 0) {
    throw new Error('Wrangler D1 command failed:\n' + (stderr || stdout).trim());
  }
  const start = stdout.indexOf('[');
  if (start < 0) throw new Error('Unexpected Wrangler output: ' + stdout.trim());
  let parsed;
  try {
    parsed = JSON.parse(stdout.slice(start));
  } catch {
    throw new Error('Could not parse Wrangler JSON output: ' + stdout.trim());
  }
  const outcome = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!outcome || outcome.success === false) {
    throw new Error('D1 rejected the statement: ' + JSON.stringify(outcome?.error ?? outcome));
  }
  return outcome;
}

async function resetRemote(email, hash) {
  const now = new Date().toISOString();
  const lookup = runRemoteD1(
    'SELECT id, email, is_active FROM users WHERE email = ' + sqlString(email) + ' LIMIT 1;'
  );
  const user = lookup.results?.[0];
  if (!user) {
    throw new Error('No account found with email ' + email + ' in the live D1 database.');
  }
  const update = runRemoteD1(
    'UPDATE users SET password_hash = ' +
      sqlString(hash) +
      ', updated_at = ' +
      sqlString(now) +
      ' WHERE id = ' +
      sqlString(user.id) +
      ';'
  );
  if (Number(update.meta?.changes ?? 0) < 1) {
    throw new Error('The password update did not change any row.');
  }
  const revoked = runRemoteD1(
    'UPDATE sessions SET revoked_at = ' +
      sqlString(now) +
      ' WHERE user_id = ' +
      sqlString(user.id) +
      ' AND revoked_at IS NULL;'
  );
  const cleared = runRemoteD1(
    'DELETE FROM login_attempts WHERE email_normalized = ' + sqlString(email) + ';'
  );
  return {
    userId: user.id,
    isActive: Boolean(user.is_active),
    sessionsRevoked: Number(revoked.meta?.changes ?? 0),
    loginAttemptsCleared: Number(cleared.meta?.changes ?? 0)
  };
}

async function resetLocal(dbFile, email, hash) {
  const { default: Database } = await import('better-sqlite3');
  const filePath = path.resolve(root, dbFile.replace(/^file:/, ''));
  const db = new Database(filePath);
  try {
    const user = db.prepare('SELECT id, email, is_active FROM users WHERE email = ? LIMIT 1').get(email);
    if (!user) {
      throw new Error('No account found with email ' + email + ' in ' + filePath + '.');
    }
    const now = new Date().toISOString();
    const update = db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(hash, now, user.id);
    if (Number(update.changes) < 1) {
      throw new Error('The password update did not change any row.');
    }
    const revoked = db
      .prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
      .run(now, user.id);
    const cleared = db.prepare('DELETE FROM login_attempts WHERE email_normalized = ?').run(email);
    return {
      userId: user.id,
      isActive: Boolean(user.is_active),
      sessionsRevoked: Number(revoked.changes),
      loginAttemptsCleared: Number(cleared.changes)
    };
  } finally {
    db.close();
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    usage();
    return;
  }
  if (options.remote && options.db) {
    throw new Error('Choose either --remote or --db, not both.');
  }
  if (!options.remote && !options.db) {
    usage();
    throw new Error('Specify --remote for the live D1 database or --db <file> for a local SQLite database.');
  }
  const email = normalizeEmail(options.email);
  validateEmail(email);
  const generated = options.password === null;
  const password = generated ? generatePassword() : options.password;
  validatePassword(password);
  const hash = hashPassword(password);

  const outcome = options.remote ? await resetRemote(email, hash) : await resetLocal(options.db, email, hash);

  console.log('');
  console.log('Password reset for ' + email + ' (' + (options.remote ? 'live D1 database gmms' : options.db) + ').');
  console.log('Sessions revoked: ' + outcome.sessionsRevoked + ' · failed-login attempts cleared: ' + outcome.loginAttemptsCleared);
  if (!outcome.isActive) {
    console.log('WARNING: this account is marked inactive (is_active = 0); reactivate it before signing in.');
  }
  if (generated) {
    console.log('');
    console.log('Temporary password (shown once - store it safely):');
    console.log('  ' + password);
  } else {
    console.log('The password you supplied has been set.');
  }
  console.log('');
  console.log(
    'Sign in at ' +
      (options.remote ? 'https://gmms.clothcalc.workers.dev/login' : 'http://localhost:3000/login') +
      ' and change the password under Account.'
  );
}

main().catch((error) => {
  console.error('');
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

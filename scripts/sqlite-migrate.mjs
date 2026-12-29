// Applies prisma/sqlite-migrations/*/migration.sql to a local SQLite file.
//
// Usage:
//   node scripts/sqlite-migrate.mjs --target file:./.local/tmp/gmms-sqlite.db [--reset]
//
// D1 deployments use the same migration files through `wrangler d1 migrations
// apply` (migrations_dir points at prisma/sqlite-migrations). This script is
// the local equivalent for tests, `next dev` and the data importer: it records
// applied migrations in `_gmms_sqlite_migrations` so re-runs are idempotent.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = path.join(root, 'prisma', 'sqlite-migrations');

function parseArgs(argv) {
  let target = process.env.SQLITE_DATABASE_URL ?? 'file:./.local/tmp/gmms-sqlite.db';
  let reset = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--target') target = argv[++i];
    else if (arg === '--reset') reset = true;
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/sqlite-migrate.mjs [--target file:<path>] [--reset]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!target.startsWith('file:')) target = `file:${target}`;
  return { target, reset };
}

const { target, reset } = parseArgs(process.argv.slice(2));
const dbPath = target.replace(/^file:/, '');

if (reset) {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    fs.rmSync(dbPath + suffix, { force: true });
  }
}
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const directories = fs
  .readdirSync(migrationsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const flatFiles = fs
  .readdirSync(migrationsDir, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
  .map((entry) => entry.name)
  .sort();
if (flatFiles.length > 0) {
  throw new Error(`Expected migration folders under prisma/sqlite-migrations, found: ${flatFiles.join(', ')}`);
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');
db.exec(`CREATE TABLE IF NOT EXISTS "_gmms_sqlite_migrations" (
  "name" TEXT NOT NULL PRIMARY KEY,
  "applied_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
)`);

const applied = new Set(
  db
    .prepare('SELECT name FROM "_gmms_sqlite_migrations"')
    .all()
    .map((row) => row.name)
);

let count = 0;
for (const directory of directories) {
  if (applied.has(directory)) continue;
  const file = path.join(migrationsDir, directory, 'migration.sql');
  if (!fs.existsSync(file)) {
    throw new Error(`Missing migration.sql in ${directory}`);
  }
  const sql = fs.readFileSync(file, 'utf8');
  db.exec('BEGIN');
  try {
    db.exec(sql);
    db.prepare('INSERT INTO "_gmms_sqlite_migrations" (name) VALUES (?)').run(directory);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  console.log(`applied ${directory}`);
  count += 1;
}

const tableCount = db
  .prepare("SELECT count(*) AS c FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '_gmms_sqlite_migrations'")
  .get().c;
const triggerCount = db.prepare("SELECT count(*) AS c FROM sqlite_master WHERE type = 'trigger'").get().c;
console.log(`${dbPath}: ${count} migration(s) applied, ${tableCount} tables, ${triggerCount} triggers`);
db.close();

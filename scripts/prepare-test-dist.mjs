// The generated SQLite Prisma client is a standalone package under
// node_modules/gmms-prisma-sqlite, so compiled tests in .test-dist resolve it
// through normal Node package resolution. This script only verifies that the
// client has been generated before tests run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const client = path.join(root, 'node_modules', 'gmms-prisma-sqlite', 'index.js');

if (!fs.existsSync(client)) {
  console.error('Generated SQLite Prisma client not found at ' + client + '. Run `npm run db:sqlite:generate`.');
  process.exit(1);
}

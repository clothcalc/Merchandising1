// Copies all application data from PostgreSQL into the SQLite/D1 database.
//
// Usage:
//   npx tsx --tsconfig tsconfig.json scripts/pg-to-sqlite-import.ts \
//     --source "postgresql://postgres:gmms_local_dev@127.0.0.1:55432/gmms?uselibpqcompat=true" \
//     --target "file:./.local/tmp/gmms-sqlite.db" \
//     --rehash "admin@gmms.local=ChangeMe!12345"
//
// What it translates:
//   - scalar lists (dependsOnCodes, countries, currencies) -> JSON strings,
//     matching the SQLite schema where they are plain String columns
//   - Decimal -> decimal string
//   - BigInt / DateTime / Boolean / Json / enum pass through the Prisma clients
//   - row order respects foreign keys (parents first); the target is emptied
//     in reverse order first
//   - accounts whose password is supplied are re-hashed with PBKDF2, because
//     pre-D1 bcrypt/Argon2id hashes are no longer accepted
//
// The target schema must already exist (prisma db push with
// prisma/schema.sqlite.prisma).

import { Prisma, PrismaClient as PgPrismaClient } from '@prisma/client';
import { PrismaBetterSQLite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient as SqlitePrismaClient } from 'gmms-prisma-sqlite';
import { hashPassword } from '../src/lib/passwords';

type Args = {
  source: string;
  target: string;
  rehash: Map<string, string>;
};

function parseArgs(argv: string[]): Args {
  let source = process.env.PG_SOURCE_URL ?? '';
  let target = process.env.SQLITE_DATABASE_URL ?? 'file:./.local/tmp/gmms-sqlite.db';
  const rehash = new Map<string, string>();

  const addRehash = (pair: string) => {
    const index = pair.indexOf('=');
    if (index <= 0) throw new Error(`Invalid --rehash pair: ${pair}`);
    rehash.set(pair.slice(0, index).trim().toLowerCase(), pair.slice(index + 1));
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--source') source = argv[++i];
    else if (arg === '--target') target = argv[++i];
    else if (arg === '--rehash') addRehash(argv[++i]);
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: pg-to-sqlite-import.ts --source <postgres-url> [--target file:<path>] [--rehash email=password]...');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (process.env.REHASH_ACCOUNTS) {
    for (const pair of process.env.REHASH_ACCOUNTS.split(',')) {
      if (pair.trim()) addRehash(pair);
    }
  }

  if (!source) throw new Error('Missing --source <postgres-url> (or PG_SOURCE_URL).');
  if (!target.startsWith('file:')) target = `file:${target}`;
  return { source, target, rehash };
}

function delegateName(modelName: string): string {
  return modelName[0].toLowerCase() + modelName.slice(1);
}

/** Parents before children, based on foreign keys declared in the Prisma schema. */
function orderModels(): Array<(typeof Prisma.dmmf.datamodel.models)[number]> {
  const models = [...Prisma.dmmf.datamodel.models];
  const byName = new Map(models.map((model) => [model.name, model]));

  const parents = new Map<string, Set<string>>();
  const children = new Map<string, Set<string>>();
  for (const model of models) {
    parents.set(model.name, new Set());
    children.set(model.name, new Set());
  }

  for (const model of models) {
    for (const field of model.fields) {
      const relation = field as unknown as { relationFromFields?: readonly string[] };
      if (field.kind !== 'object' || !relation.relationFromFields?.length) continue;
      if (field.type === model.name || !byName.has(field.type)) continue;
      parents.get(model.name)!.add(field.type);
      children.get(field.type)!.add(model.name);
    }
  }

  const ready = models
    .filter((model) => parents.get(model.name)!.size === 0)
    .map((model) => model.name)
    .sort();
  const ordered: string[] = [];

  while (ready.length > 0) {
    const name = ready.shift()!;
    ordered.push(name);
    for (const child of [...(children.get(name) ?? [])].sort()) {
      const remaining = parents.get(child)!;
      remaining.delete(name);
      if (remaining.size === 0) {
        ready.push(child);
        ready.sort();
      }
    }
  }

  // Cycles (if any) are appended in deterministic order.
  for (const model of models) {
    if (!ordered.includes(model.name)) ordered.push(model.name);
  }

  return ordered.map((name) => byName.get(name)!);
}

function convertRow(model: (typeof Prisma.dmmf.datamodel.models)[number], row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of model.fields) {
    if (field.kind !== 'scalar' && field.kind !== 'enum') continue;
    if (!(field.name in row)) continue;
    const value = row[field.name];
    if (value === null || value === undefined) {
      out[field.name] = null;
      continue;
    }

    if (field.kind === 'scalar' && field.isList) {
      // String[] columns became String holding JSON in the SQLite schema.
      out[field.name] = JSON.stringify(value);
    } else if (field.type === 'Decimal') {
      out[field.name] = String(value);
    } else if (field.type === 'BigInt') {
      out[field.name] = typeof value === 'bigint' ? value : BigInt(String(value));
    } else {
      out[field.name] = value;
    }
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  const pg = new PgPrismaClient({ datasources: { db: { url: args.source } } });
  const sqlite = new SqlitePrismaClient({ adapter: new PrismaBetterSQLite3({ url: args.target }) });

  const ordered = orderModels();
  console.log(`models: ${ordered.length} | target: ${args.target}`);

  // Empty the target, children before parents.
  for (const model of [...ordered].reverse()) {
    const delegate = (sqlite as unknown as Record<string, { deleteMany: (input: object) => Promise<unknown> }>)[delegateName(model.name)];
    if (delegate?.deleteMany) await delegate.deleteMany({ where: {} });
  }

  let totalRows = 0;
  let nonEmptyModels = 0;

  for (const model of ordered) {
    const delegate = delegateName(model.name);
    const pgDelegate = (pg as unknown as Record<string, { findMany: () => Promise<Array<Record<string, unknown>>> }>)[delegate];
    const sqliteDelegate = (
      sqlite as unknown as Record<
        string,
        { createMany: (input: { data: Array<Record<string, unknown>> }) => Promise<{ count: number }> }
      >
    )[delegate];
    if (!pgDelegate || !sqliteDelegate) continue;

    const rows = await pgDelegate.findMany();
    if (rows.length === 0) continue;

    const converted = rows.map((row) => convertRow(model, row));
    const columns = Math.max(1, model.fields.filter((f) => f.kind === 'scalar' || f.kind === 'enum').length);
    // Keep each INSERT well under SQLite's bound-variable limit.
    const chunkSize = Math.max(1, Math.min(200, Math.floor(800 / columns)));
    for (let i = 0; i < converted.length; i += chunkSize) {
      await sqliteDelegate.createMany({ data: converted.slice(i, i + chunkSize) });
    }
    totalRows += rows.length;
    nonEmptyModels += 1;
    console.log(`  ${model.name}: ${rows.length}`);
  }

  console.log(`imported ${totalRows} rows across ${nonEmptyModels} models`);

  // Re-hash known-password accounts with the new PBKDF2 format.
  for (const [email, password] of args.rehash) {
    const user = await sqlite.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) {
      console.log(`rehash skipped (no such user): ${email}`);
      continue;
    }
    const passwordHash = await hashPassword(password);
    await sqlite.user.update({ where: { id: user.id }, data: { passwordHash } });
    console.log(`rehashed password for ${email}`);
  }

  // Verify row counts match the source for every model.
  let mismatches = 0;
  for (const model of ordered) {
    const delegate = delegateName(model.name);
    const pgDelegate = (pg as unknown as Record<string, { count: () => Promise<number> }>)[delegate];
    const sqliteDelegate = (sqlite as unknown as Record<string, { count: () => Promise<number> }>)[delegate];
    if (!pgDelegate || !sqliteDelegate) continue;
    const [pgCount, sqliteCount] = [await pgDelegate.count(), await sqliteDelegate.count()];
    if (pgCount !== sqliteCount) {
      mismatches += 1;
      console.log(`  COUNT MISMATCH ${model.name}: pg=${pgCount} sqlite=${sqliteCount}`);
    }
  }
  console.log(mismatches === 0 ? 'row counts match for every model' : `row count mismatches: ${mismatches}`);

  try {
    const violations = await sqlite.$queryRawUnsafe<Array<Record<string, unknown>>>('PRAGMA foreign_key_check');
    console.log(`foreign key violations: ${violations.length}`);
  } catch (error) {
    console.log(`foreign key check skipped: ${(error as Error).message.split('\n')[0]}`);
  }

  await pg.$disconnect();
  await sqlite.$disconnect();
  if (mismatches > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

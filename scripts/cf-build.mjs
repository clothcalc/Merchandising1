// Builds the OpenNext Cloudflare worker without inlining local .env files.
//
// OpenNext copies the contents of .env, .env.production, .env.development and
// .env.test into the generated worker bundle (`.open-next/cloudflare/next-env.mjs`).
// Local env files must never end up inside a deployed worker, so they are
// temporarily moved aside for the build and restored afterwards. Runtime values
// come from `.dev.vars` (local preview), Worker vars, or Worker secrets.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'node_modules', '@opennextjs', 'cloudflare', 'dist', 'cli', 'index.js');

if (!fs.existsSync(cli)) {
  console.error('OpenNext Cloudflare CLI was not found. Run `npm install` first.');
  process.exit(1);
}

const holdDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gmms-cf-env-'));
const heldFiles = [];
const envFilePattern = /^\.env(\..+)?$/;

function moveFile(source, destination) {
  try {
    fs.renameSync(source, destination);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    fs.copyFileSync(source, destination);
    fs.unlinkSync(source);
  }
}

for (const name of fs.readdirSync(root)) {
  if (!envFilePattern.test(name) || name.endsWith('.example')) continue;
  const source = path.join(root, name);
  if (!fs.statSync(source).isFile()) continue;
  moveFile(source, path.join(holdDir, name));
  heldFiles.push(name);
}

let exitCode = 1;
try {
  if (heldFiles.length > 0) {
    console.log('[cf-build] Temporarily holding local env files out of the worker bundle: ' + heldFiles.join(', '));
  }
  const env = {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: process.env.NEXT_TELEMETRY_DISABLED ?? '1'
  };
  // Next.js evaluates src/lib/env.ts while collecting page data. This
  // placeholder is only used during the build and is never deployed.
  env.APP_URL ||= 'http://localhost:8787';

  const result = spawnSync(process.execPath, [cli, 'build'], { cwd: root, env, stdio: 'inherit' });
  exitCode = result.status ?? 1;
} finally {
  for (const name of heldFiles) {
    try {
      moveFile(path.join(holdDir, name), path.join(root, name));
    } catch (error) {
      console.error('[cf-build] Could not restore ' + name + ' from ' + holdDir + ': ' + error.message);
      exitCode = 1;
    }
  }
  try {
    fs.rmSync(holdDir, { recursive: true, force: true });
  } catch {
    // Leave the temporary directory for manual cleanup if it is locked.
  }
}

if (heldFiles.length > 0) {
  console.log('[cf-build] Local env files restored.');
}
process.exit(exitCode);

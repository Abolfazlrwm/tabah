#!/usr/bin/env node
/**
 * TABAH! — release ZIP packager.
 * Zips the CONTENTS of dist/ (manifest at zip root — required by Chrome's
 * "Load unpacked" / Web Store upload) into release/tabah-v<version>.zip.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const releaseDir = join(root, 'release');

if (!existsSync(join(dist, 'manifest.json'))) {
  console.error('dist/manifest.json missing — run `npm run build` first.');
  process.exit(1);
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const zipName = process.env.ZIP_NAME ?? `tabah-v${version}.zip`;
const zipPath = join(releaseDir, zipName);

mkdirSync(releaseDir, { recursive: true });
if (existsSync(zipPath)) rmSync(zipPath);

// zip with manifest.json at the archive root: run from inside dist, glob '*'
execFileSync('zip', ['-r', '-X', zipPath, '.'], { cwd: dist, stdio: 'inherit' });

console.log(`\n✓ Packaged ${zipPath}`);

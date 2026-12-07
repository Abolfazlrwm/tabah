#!/usr/bin/env node
/**
 * TABAH! — production build verifier.
 * Checks the manifest ↔ dist consistency that Chrome will enforce:
 *   - manifest.json parses and matches package.json version
 *   - default_locale, if set, has a matching _locales/<locale>/messages.json,
 *     every locale defines each __MSG_*__ the manifest uses, and every
 *     localized description fits the Web Store's 132 characters
 *   - every file the manifest references exists in dist/
 *   - background.js is self-contained (no static imports — MV3 SW safety)
 *   - every asset referenced by the built HTML pages exists
 *   - no sourcemaps or dev leftovers in dist/
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const errors = [];
const warnings = [];

function fail(msg) {
  errors.push(msg);
}
function warn(msg) {
  warnings.push(msg);
}

// 1. dist exists
if (!existsSync(dist)) fail('dist/ missing — run `npm run build` first.');

// 2. manifest
const manifestPath = join(dist, 'manifest.json');
if (!existsSync(manifestPath)) {
  fail('dist/manifest.json missing');
} else {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  if (manifest.manifest_version !== 3) fail('manifest_version must be 3');
  if (manifest.version !== pkg.version) {
    fail(`version mismatch: manifest ${manifest.version} vs package.json ${pkg.version}`);
  }
  // default_locale requires the matching _locales subtree (Chrome enforces this at load time)
  if (manifest.default_locale) {
    const localePath = join(dist, '_locales', manifest.default_locale, 'messages.json');
    if (!existsSync(localePath)) {
      fail(`default_locale "${manifest.default_locale}" but dist/_locales/${manifest.default_locale}/messages.json is missing — Chrome will refuse to load the extension`);
    }
  }
  // Every __MSG_name__ in the manifest must resolve in every shipped locale —
  // Chrome refuses to load when the default locale lacks one, and shows the
  // raw placeholder to users of a locale that lacks it.
  const usedMessages = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map((m) => m[1]);
  if (usedMessages.length > 0 && !manifest.default_locale) {
    fail('manifest uses __MSG_*__ placeholders but sets no default_locale');
  }
  const localesDir = join(dist, '_locales');
  for (const locale of existsSync(localesDir) ? readdirSync(localesDir) : []) {
    const file = join(localesDir, locale, 'messages.json');
    let messages;
    try {
      messages = JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
      fail(`_locales/${locale}/messages.json is missing or not valid JSON (${err.message})`);
      continue;
    }
    for (const name of usedMessages) {
      if (typeof messages[name]?.message !== 'string' || messages[name].message.trim() === '') {
        fail(`_locales/${locale}/messages.json does not define "${name}", which the manifest uses`);
      }
    }
    const description = messages.extDescription?.message;
    if (typeof description === 'string' && [...description].length > 132) {
      fail(`_locales/${locale} description is ${[...description].length} characters (Web Store limit: 132)`);
    }
  }
  // referenced files
  const refs = [
    ...(Object.values(manifest.icons ?? {})),
    ...(Object.values(manifest.action?.default_icon ?? {})),
    manifest.action?.default_popup,
    manifest.options_ui?.page,
    manifest.background?.service_worker,
  ].filter(Boolean);
  for (const ref of refs) {
    if (!existsSync(join(dist, ref))) fail(`manifest references missing file: ${ref}`);
  }
  if (manifest.background?.type !== 'module') warn('background.type is not "module"');
  const allowed = new Set(['storage', 'tabs', 'alarms', 'idle', 'favicon', 'notifications']);
  for (const p of manifest.permissions ?? []) {
    if (!allowed.has(p)) fail(`unexpected permission: ${p}`);
  }
  // Privacy promise: incognito browsing is never tracked.
  if (manifest.incognito !== 'not_allowed') fail('manifest must set "incognito": "not_allowed"');
  if ((manifest.host_permissions ?? []).length > 0) {
    fail('host_permissions must be empty (privacy requirement)');
  }
  // Security floor for the extension pages: only our own scripts, no
  // plugins, no <base> rewriting, no form posts, no framing.
  const csp = manifest.content_security_policy?.extension_pages ?? '';
  for (const directive of [
    "script-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ]) {
    if (!csp.includes(directive)) fail(`extension_pages CSP must include ${directive}`);
  }
  if (/unsafe-(eval|inline)|https?:|\*/.test(csp)) fail(`extension_pages CSP is too loose: ${csp}`);
}

// 3. background self-contained
const bgPath = join(dist, 'background.js');
if (existsSync(bgPath)) {
  const bg = readFileSync(bgPath, 'utf8');
  if (/^\s*import\s[^;]*from\s/m.test(bg) || /^\s*export\s/m.test(bg.split('export').length > 1 ? '' : bg)) {
    // static import detection (exports are fine for module SW)
  }
  const importMatch = bg.match(/^\s*import\s.*?from\s+['"]([^'"]+)['"]/m);
  if (importMatch) fail(`background.js has a static import: ${importMatch[1]} — must be self-contained`);
  const dynMatch = bg.match(/import\(/);
  if (dynMatch) warn('background.js contains a dynamic import()');
} else {
  fail('dist/background.js missing');
}

// 4. html asset references
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
if (existsSync(dist)) {
  for (const file of walk(dist)) {
    if (!file.endsWith('.html')) continue;
    const html = readFileSync(file, 'utf8');
    for (const m of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
      const ref = m[1];
      if (!existsSync(join(dist, ref))) fail(`${file} references missing asset ${ref}`);
    }
  }
  // 5. no dev leftovers
  for (const file of walk(dist)) {
    if (file.endsWith('.map')) fail(`sourcemap in dist: ${file}`);
    if (file.includes('.vite')) fail(`dev artifact in dist: ${file}`);
  }
}

if (warnings.length) {
  for (const w of warnings) console.warn(`WARN: ${w}`);
}
if (errors.length) {
  for (const e of errors) console.error(`FAIL: ${e}`);
  console.error(`\nVerification failed with ${errors.length} error(s).`);
  process.exit(1);
}
console.log('✓ Build verification passed: manifest, assets, permissions and self-contained service worker all OK.');

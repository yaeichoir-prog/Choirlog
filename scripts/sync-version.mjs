#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readText(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function writeText(rel, content) {
  fs.writeFileSync(path.join(ROOT, rel), content, 'utf8');
}

const corePath = 'js/core.js';
const coreText = readText(corePath);
const argVer = String(process.argv[2] || '').trim().replace(/^v/i, '');
const currentMatch = coreText.match(/const\s+CHOIR_APP_VERSION\s*=\s*'([^']+)'/);
const version = argVer || (currentMatch ? currentMatch[1] : '');

if (!/^\d+\.\d+(?:\.\d+)?$/.test(version)) {
  console.error(`[sync-version] Invalid version: "${version}". Usage: node scripts/sync-version.mjs 20.136`);
  process.exit(1);
}

const semver = version.split('.').length === 2 ? `${version}.0` : version;

// 1. package.json
{
  const pkg = JSON.parse(readText('package.json'));
  pkg.version = semver;
  writeText('package.json', JSON.stringify(pkg, null, 2) + '\n');
}

// 2. js/core.js
{
  const next = coreText.replace(
    /const\s+CHOIR_APP_VERSION\s*=\s*'[^']+';/,
    `const CHOIR_APP_VERSION = '${version}';`
  );
  if (next === coreText && !coreText.includes(`const CHOIR_APP_VERSION = '${version}';`)) {
    console.warn('[sync-version] Could not find CHOIR_APP_VERSION in js/core.js');
  }
  writeText(corePath, next);
}

// 3. js/app.js
{
  const appText = readText('js/app.js');
  const next = appText.replace(
    /(const\s+CHOIR_SCRIPT_VERSION\s*=\s*\([^)]+\)\s*\?\s*CHOIR_APP_VERSION\s*:\s*')[^']+(';)/,
    `$1${version}$2`
  );
  writeText('js/app.js', next);
}

// 4. sw.js
{
  let swText = readText('sw.js');
  swText = swText.replace(
    /^(\/\/ ChoirLog Service Worker v)[\d.]+/m,
    `$1${version}`
  );
  swText = swText.replace(
    /const\s+ASSET_VERSION\s*=\s*'[^']+';/,
    `const ASSET_VERSION = '${version}';`
  );
  writeText('sw.js', swText);
}

// 5. index.html (never add ?v= to sw.js registration)
{
  let html = readText('index.html');
  html = html.replace(
    /<!--\s*ChoirLog Web Application v[\d.]+\s*-->/,
    `<!-- ChoirLog Web Application v${version} -->`
  );
  html = html.replace(
    /((?:href|src)="(?:css\/tailwind\.css|js\/[^"?]+\.js))\?v=[^"]+"/g,
    `$1?v=${version}"`
  );
  html = html.replace(
    /navigator\.serviceWorker\.register\('sw\.js(?:\?v=[^']*)?'/,
    `navigator.serviceWorker.register('sw.js'`
  );
  writeText('index.html', html);
}

console.log(`[sync-version] Synced version to ${version} (package.json: ${semver})`);

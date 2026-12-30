#!/usr/bin/env node
/**
 * Repository hygiene and release integrity checks shared by CI and local development.
 * Usage: node .github/scripts/verify_ci.mjs <tracked-files|versions|tag-match|all>
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const FORBIDDEN_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-ssr',
  'target',
  '.venv',
  'venv',
  '__pycache__',
  'vaults_data',
]);

const FORBIDDEN_EXTENSIONS = [
  '.exe',
  '.msi',
  '.dmg',
  '.appimage',
  '.deb',
  '.rpm',
  '.zip',
  '.pem',
  '.p12',
  '.pfx',
  '.key',
  '.log',
];

const FORBIDDEN_FILENAMES = new Set([
  'agents.md',
  'project_profile.md',
  'ai_translation.json',
  'storage.json',
  'meta_vault.json',
  '.ds_store',
  'thumbs.db',
]);

function isForbiddenTrackedFile(posixRelPath) {
  const parts = posixRelPath.split('/').filter(Boolean);
  const lowerParts = parts.map((part) => part.toLowerCase());
  const fileName = lowerParts[lowerParts.length - 1] || '';

  if (lowerParts.some((part) => FORBIDDEN_DIRS.has(part))) {
    return true;
  }

  const isEnvFile = fileName === '.env' || fileName.startsWith('.env.') || fileName.endsWith('.env');
  const isEnvTemplate = fileName === '.env.example' || fileName === '.env.sample' || fileName === '.env.template';
  if (isEnvFile && !isEnvTemplate) {
    return true;
  }

  if (FORBIDDEN_FILENAMES.has(fileName)) {
    return true;
  }

  if (fileName.startsWith('agents.') && fileName.endsWith('.md')) {
    return true;
  }

  if (FORBIDDEN_EXTENSIONS.some((ext) => fileName.endsWith(ext))) {
    return true;
  }

  return false;
}

function checkTrackedFiles() {
  const raw = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
  const files = raw.split('\0').filter(Boolean);
  const forbidden = files.filter((file) => isForbiddenTrackedFile(file));
  if (forbidden.length > 0) {
    throw new Error(`Forbidden local, secret, or build files tracked in Git: ${forbidden.join(', ')}`);
  }

  for (const required of ['LICENSE', 'README.md', 'PRIVACY.md', 'SECURITY.md', 'THIRD_PARTY_NOTICES.md']) {
    if (!existsSync(path.join(ROOT, required))) {
      throw new Error(`Required governance file is missing: ${required}`);
    }
  }

  console.log(`Tracked-file hygiene passed (${files.length} files checked).`);
}

function readPackageVersions() {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const tauriConf = JSON.parse(readFileSync(path.join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8'));
  const cargoToml = readFileSync(path.join(ROOT, 'src-tauri/Cargo.toml'), 'utf8');
  const cargoMatch = cargoToml.match(/^\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m);
  if (!cargoMatch) {
    throw new Error('Could not parse [package] version in src-tauri/Cargo.toml');
  }
  return {
    packageJson: pkg.version,
    tauriConf: tauriConf.version,
    cargoToml: cargoMatch[1],
  };
}

function checkVersions() {
  const versions = readPackageVersions();
  const semverRe = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
  for (const [source, version] of Object.entries(versions)) {
    if (typeof version !== 'string' || !semverRe.test(version)) {
      throw new Error(`Invalid semver in ${source}: ${JSON.stringify(version)}`);
    }
  }
  if (versions.packageJson !== versions.tauriConf || versions.packageJson !== versions.cargoToml) {
    throw new Error(
      `Version mismatch across manifests: package.json=${versions.packageJson}, ` +
        `tauri.conf.json=${versions.tauriConf}, Cargo.toml=${versions.cargoToml}`,
    );
  }

  const tauriConf = JSON.parse(readFileSync(path.join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8'));
  const csp = tauriConf?.app?.security?.csp || '';
  if (!csp.includes("default-src 'self'") || !csp.includes("object-src 'none'")) {
    throw new Error('src-tauri/tauri.conf.json CSP is missing required baseline directives.');
  }

  console.log(`Version parity & manifest checks passed (v${versions.packageJson}).`);
  return versions.packageJson;
}

function checkTagMatch() {
  const version = checkVersions();
  const refType = process.env.GITHUB_REF_TYPE || '';
  const refName = process.env.GITHUB_REF_NAME || '';
  if (refType === 'tag') {
    const expected = `v${version}`;
    if (refName !== expected) {
      throw new Error(`Git tag ${refName} does not match manifest version ${expected}.`);
    }
    console.log(`Release tag ${refName} matches manifest version.`);
  } else {
    console.log(`Not running on a tag ref (refType=${refType || 'local'}); tag match skipped.`);
  }
}

const command = process.argv[2] || 'all';
try {
  if (command === 'tracked-files') {
    checkTrackedFiles();
  } else if (command === 'versions') {
    checkVersions();
  } else if (command === 'tag-match') {
    checkTagMatch();
  } else if (command === 'all') {
    checkTrackedFiles();
    checkVersions();
  } else {
    throw new Error(`Unknown check "${command}". Expected: tracked-files | versions | tag-match | all`);
  }
} catch (error) {
  console.error(`verify_ci failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

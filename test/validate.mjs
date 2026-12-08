#!/usr/bin/env node
/**
 * SurveyCTO field plug-in static validator.
 * Usage:
 *   node validate.mjs source/           # validate a directory
 *   node validate.mjs plugin.fieldplugin.zip  # validate a zip
 */

import { readFileSync, existsSync, statSync, readdirSync } from 'fs';
import { resolve, extname, basename } from 'path';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { mkdtempSync, rmSync } from 'fs';

const REQUIRED_FILES = ['manifest.json', 'template.html', 'style.css', 'script.js'];
const REQUIRED_MANIFEST_KEYS = ['name', 'author', 'version', 'supportedFieldTypes'];
const ALLOWED_FIELD_TYPES = ['text', 'integer', 'decimal', 'select_one', 'select_multiple'];

let errors = 0;
let warnings = 0;

function error(msg) {
  console.error(`  ERROR: ${msg}`);
  errors++;
}

function warn(msg) {
  console.warn(`  WARN:  ${msg}`);
  warnings++;
}

function info(msg) {
  console.log(`  OK:    ${msg}`);
}

function validateDirectory(dir) {
  console.log(`\nValidating directory: ${dir}\n`);

  // Check all required files are present
  for (const f of REQUIRED_FILES) {
    const p = resolve(dir, f);
    if (!existsSync(p)) {
      error(`Missing required file: ${f}`);
    } else {
      info(`Found ${f}`);
    }
  }

  // Validate manifest.json
  const manifestPath = resolve(dir, 'manifest.json');
  if (existsSync(manifestPath)) {
    let manifest;
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch (e) {
      error(`manifest.json is not valid JSON: ${e.message}`);
      return;
    }

    for (const key of REQUIRED_MANIFEST_KEYS) {
      if (!(key in manifest)) {
        error(`manifest missing required key: "${key}"`);
      } else {
        info(`manifest has "${key}": ${JSON.stringify(manifest[key])}`);
      }
    }

    if (manifest.supportedFieldTypes) {
      for (const t of manifest.supportedFieldTypes) {
        if (!ALLOWED_FIELD_TYPES.includes(t)) {
          error(`unsupported field type in manifest: "${t}"`);
        }
      }
    }

    if (manifest.externalCss) {
      warn('manifest has externalCss — plug-in will require internet access');
    }
    if (manifest.externalJs) {
      warn('manifest has externalJs — plug-in will require internet access');
    }
  }

  // Validate script.js
  const scriptPath = resolve(dir, 'script.js');
  if (existsSync(scriptPath)) {
    const src = readFileSync(scriptPath, 'utf8');

    if (!/function\s+clearAnswer\s*\(/.test(src) && !/clearAnswer\s*=\s*function/.test(src)) {
      error('clearAnswer not found — define function clearAnswer() { … } as a global in script.js');
    } else {
      info('clearAnswer is defined');
    }

    if (!src.includes('setAnswer')) {
      error('setAnswer not called — call setAnswer(value) somewhere in script.js');
    } else {
      info('setAnswer is referenced');
    }
  }

  // Check template.html for required IDs
  const templatePath = resolve(dir, 'template.html');
  if (existsSync(templatePath)) {
    const html = readFileSync(templatePath, 'utf8');
    for (const id of ['btn-capture', 'status-msg', 'results-card']) {
      if (!html.includes(`id="${id}"`)) {
        warn(`template.html missing id="${id}" — script.js expects this element`);
      } else {
        info(`template.html has id="${id}"`);
      }
    }
    if (!html.includes('{{{LABEL}}}')) {
      warn('template.html: LABEL uses double braces — use {{{LABEL}}} for HTML pass-through');
    }
    if (!html.includes('{{{HINT}}}')) {
      warn('template.html: HINT uses double braces — use {{{HINT}}} for HTML pass-through');
    }
  }

  // Check for external URL references in CSS
  const cssPath = resolve(dir, 'style.css');
  if (existsSync(cssPath)) {
    const css = readFileSync(cssPath, 'utf8');
    const urlMatches = css.match(/url\s*\(\s*['"]?https?:\/\//g);
    if (urlMatches) {
      warn('style.css references external URLs — plug-in may not work offline');
    }
  }
}

function validateZip(zipPath) {
  console.log(`\nValidating zip: ${zipPath}\n`);

  // Check zip exists
  if (!existsSync(zipPath)) {
    error(`File not found: ${zipPath}`);
    return;
  }

  // List and extract zip contents — try unzip first, fall back to Python
  let entries;
  const absZip = resolve(zipPath);

  function listWithPython() {
    const out = execSync(
      `python -c "import zipfile,sys; [print(n) for n in zipfile.ZipFile(sys.argv[1]).namelist()]" "${absZip}"`,
      { encoding: 'utf8' }
    );
    return out.trim().split('\n').map(l => l.trim()).filter(Boolean);
  }

  function extractWithPython(destDir) {
    execSync(
      `python -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "${absZip}" "${destDir}"`,
      { encoding: 'utf8' }
    );
  }

  let usePython = false;
  try {
    const out = execSync(`unzip -Z1 "${absZip}"`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    entries = out.trim().split('\n').filter(Boolean);
  } catch (e) {
    try {
      const out = execSync(`unzip -l "${absZip}"`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      entries = out.split('\n')
        .filter(l => /^\s+\d+\s+\d{4}-\d{2}-\d{2}/.test(l))
        .map(l => l.trim().split(/\s+/).slice(3).join(' '));
    } catch (e2) {
      try {
        entries = listWithPython();
        usePython = true;
      } catch (e3) {
        error(`Cannot read zip file. Install unzip or Python. ${e3.message}`);
        return;
      }
    }
  }

  info(`Zip contains ${entries.length} file(s)`);

  // Check for subdirectories
  const dirs = entries.filter(e => e.includes('/'));
  if (dirs.length > 0) {
    error(`subdirectory in zip: ${dirs.join(', ')} — use zip -j / Compress-Archive to flatten`);
  }

  // Check all required files are at root
  for (const f of REQUIRED_FILES) {
    if (!entries.includes(f)) {
      error(`Missing required file in zip: ${f}`);
    } else {
      info(`Found ${f} in zip`);
    }
  }

  // Extract and do full directory validation
  const tmpDir = mkdtempSync(resolve(tmpdir(), 'scto-validate-'));
  try {
    if (usePython) {
      extractWithPython(tmpDir);
    } else {
      execSync(`unzip -q "${absZip}" -d "${tmpDir}"`, { encoding: 'utf8' });
    }
    validateDirectory(tmpDir);
  } catch (e) {
    error(`Failed to extract zip: ${e.message}`);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const target = process.argv[2];

if (!target) {
  console.error('Usage: node validate.mjs <source-dir|plugin.fieldplugin.zip>');
  process.exit(1);
}

const resolved = resolve(target);

if (!existsSync(resolved)) {
  console.error(`Not found: ${resolved}`);
  process.exit(1);
}

const isZip = resolved.endsWith('.zip') || resolved.endsWith('.fieldplugin.zip');

if (isZip) {
  validateZip(resolved);
} else if (statSync(resolved).isDirectory()) {
  validateDirectory(resolved);
} else {
  console.error('Target must be a directory or a .zip file');
  process.exit(1);
}

// ─── Summary ─────────────────────────────────────────────────────────────────

console.log('');
if (errors > 0) {
  console.error(`Validation FAILED — ${errors} error(s), ${warnings} warning(s)`);
  process.exit(1);
} else {
  console.log(`Validation PASSED — 0 errors, ${warnings} warning(s)`);
  process.exit(0);
}

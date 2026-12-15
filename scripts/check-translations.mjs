#!/usr/bin/env node
// Fails when en/hi/kn dictionaries have different keys or an empty value.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(join(root, 'src/i18n/translations.ts'), 'utf8');

const langs = ['en', 'hi', 'kn'];
const sections = {};
for (let i = 0; i < langs.length; i++) {
  const start = src.indexOf(`  ${langs[i]}: {`);
  const end = i + 1 < langs.length ? src.indexOf(`  ${langs[i + 1]}: {`) : src.length;
  if (start === -1) {
    console.error(`check-translations: missing section for ${langs[i]}`);
    process.exit(1);
  }
  sections[langs[i]] = src.slice(start, end);
}

function parse(body) {
  const entries = new Map();
  const re = /^\s*(\w+):\s*"((?:[^"\\]|\\.)*)",?\s*$/gm;
  let m;
  while ((m = re.exec(body)) !== null) {
    entries.set(m[1], m[2]);
  }
  return entries;
}

const parsed = Object.fromEntries(langs.map((l) => [l, parse(sections[l])]));
const enKeys = [...parsed.en.keys()].filter((k) => k !== 'en');
let failed = false;

for (const lang of langs) {
  for (const [key, value] of parsed[lang]) {
    if (key === lang) continue;
    if (!value || !value.trim()) {
      console.error(`check-translations: ${lang}.${key} is empty`);
      failed = true;
    }
  }
}

for (const lang of ['hi', 'kn']) {
  const keys = new Set([...parsed[lang].keys()].filter((k) => k !== lang));
  const missing = enKeys.filter((k) => !keys.has(k));
  const extra = [...keys].filter((k) => !parsed.en.has(k));
  if (missing.length) {
    console.error(`check-translations: ${lang} missing keys: ${missing.join(', ')}`);
    failed = true;
  }
  if (extra.length) {
    console.error(`check-translations: ${lang} extra keys: ${extra.join(', ')}`);
    failed = true;
  }
}

if (failed) process.exit(1);
console.log(`check-translations: OK (${enKeys.length} keys per language)`);

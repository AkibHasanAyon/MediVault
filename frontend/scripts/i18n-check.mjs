// Checks the Bangla dictionaries (src/i18n/bn/*.json) against the strings the code translates.
//
//   npm run i18n:check                  report; fails only on broken entries (placeholders, duplicates)
//   npm run i18n:check -- --strict      also fails when any string has no Bangla entry
//   npm run i18n:check -- --missing     print the missing strings per dictionary as JSON
//
// A string is "translated" when the code passes a literal to t('...') or msg('...'). Template
// placeholders {0}, {1}... must appear in the Bangla text exactly as often as in the English.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const require = createRequire(path.join(ROOT, 'package.json'));
const ts = require('typescript');
const args = new Set(process.argv.slice(2));

/** Which dictionary a source file's strings belong in. */
function areaOf(rel) {
  if (/(^|\/)(pages|components)\/patient\//.test(rel)) return 'patient';
  if (/(^|\/)(pages|components)\/doctor\//.test(rel)) return 'doctor';
  if (/(^|\/)(pages|components)\/(assistant|display)\//.test(rel)) return 'assistant';
  if (/(^|\/)(pages|components)\/auth\//.test(rel)) return 'auth';
  return 'common';
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx?|ts)$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

const used = new Map(); // text -> { areas:Set, where:[] }
for (const file of walk(SRC)) {
  const rel = path.relative(SRC, file).replace(/\\/g, '/');
  if (rel.startsWith('i18n/')) continue;
  const text = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && (node.expression.text === 't' || node.expression.text === 'msg')) {
      const a = node.arguments[0];
      if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))) {
        const entry = used.get(a.text) || { areas: new Set(), where: [] };
        entry.areas.add(areaOf(rel));
        entry.where.push(`${rel}:${sf.getLineAndCharacterOfPosition(a.getStart(sf)).line + 1}`);
        used.set(a.text, entry);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

const dictDir = path.join(SRC, 'i18n', 'bn');
const dicts = {};
const problems = [];
const seen = new Map();
for (const f of fs.readdirSync(dictDir).filter((f) => f.endsWith('.json'))) {
  const area = f.replace(/\.json$/, '');
  dicts[area] = JSON.parse(fs.readFileSync(path.join(dictDir, f), 'utf8'));
  for (const [en, bn] of Object.entries(dicts[area])) {
    if (seen.has(en)) problems.push(`"${en}" is in both ${seen.get(en)}.json and ${area}.json`);
    seen.set(en, area);
    if (typeof bn !== 'string' || !bn.trim()) problems.push(`${area}.json: empty translation for "${en}"`);
    const ph = (s) => (s.match(/\{\d+\}/g) || []).sort().join(',');
    if (typeof bn === 'string' && ph(en) !== ph(bn)) problems.push(`${area}.json: placeholders differ for "${en}" → "${bn}"`);
  }
}

const missing = {};
for (const [en, { areas }] of used) {
  if (seen.has(en)) continue;
  // Strings used in several areas belong in common.json.
  const area = areas.size > 1 ? 'common' : [...areas][0];
  (missing[area] ||= []).push(en);
}
const unused = [...seen.keys()].filter((en) => !used.has(en));

// Bangla letters with a nukta (ড় ঢ় য়) have two Unicode spellings; a key typed one way never matches
// code written the other way, so the entry would silently not apply.
const usedByForm = new Map([...used.keys()].map((s) => [s.normalize('NFD'), s]));
for (const en of unused) {
  const src = usedByForm.get(en.normalize('NFD'));
  if (src) problems.push(`${seen.get(en)}.json: key ${JSON.stringify(en)} differs from the code only in Unicode form; copy the key from the code`);
}

const total = used.size;
const done = total - Object.values(missing).reduce((n, l) => n + l.length, 0);
console.log(`Bangla: ${done} of ${total} strings translated (${Math.round((done / Math.max(total, 1)) * 100)}%).`);
for (const [area, list] of Object.entries(missing).sort()) console.log(`  missing in ${area}.json: ${list.length}`);
if (unused.length) console.log(`  ${unused.length} dictionary entries are no longer used (safe to delete):\n    ` + unused.slice(0, 20).join('\n    '));
if (args.has('--missing')) console.log(JSON.stringify(missing, null, 2));
if (problems.length) {
  console.error('\nProblems:\n  ' + problems.join('\n  '));
  process.exit(1);
}
if (args.has('--strict') && done < total) {
  console.error('\n--strict: every translated string needs a Bangla entry.');
  process.exit(1);
}

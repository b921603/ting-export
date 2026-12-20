'use strict';
/* Single-source-of-truth Web builder: injects core libs + 6 embedded locales
 * into web-src/template.html -> docs/index.html, and copies locales/*.json -> docs/locales/.
 * Usage: node scripts/build-web.cjs */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const template = fs.readFileSync(path.join(root, 'web-src', 'template.html'), 'utf8');
const signerSrc = fs.readFileSync(path.join(root, 'lib', 'signer.cjs'), 'utf8')
  .replace(/^'use strict';\s*/, '')
  .replace(/module\.exports\s*=\s*\{[^}]*\};?\s*$/, 'return { g, head, pwd, selfOk };');

function compactJs(src) {
  return src
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('//') && !(line.startsWith('/*') && line.endsWith('*/') && !line.includes('__INJECT_') && !line.includes('__LOCALE_BASE__')))
    .join('\n');
}

function readLib(name) {
  return compactJs(fs.readFileSync(path.join(root, 'lib', name), 'utf8').replace(/^'use strict';\s*/, ''));
}

const umdShimStart = `((module, require) => {\n`;
const umdShimEnd = `\n})(undefined, undefined);`;
const wrapUmd = (name) => `${umdShimStart}${readLib(name)}${umdShimEnd}`;

// Embed 6 core UI locales using lossless columnar packing (keys stored once)
const CORE_CODES = ['en', 'zh-Hant', 'zh-Hans', 'es', 'fr', 'de'];
const parsedCore = {};
for (const code of CORE_CODES) {
  const p = path.join(root, 'locales', code + '.json');
  parsedCore[code] = JSON.parse(fs.readFileSync(p, 'utf8'));
}
const keys = Object.keys(parsedCore.en);
const packedVals = {};
for (const code of CORE_CODES) {
  packedVals[code] = keys.map((k) => parsedCore[code][k]);
}
const safeKeys = JSON.stringify(keys).replace(/<\/script/gi, '<\\/script');
const safeVals = JSON.stringify(packedVals).replace(/<\/script/gi, '<\\/script');
const coreLocalesBundle = `globalThis.__TING_CORE_LOCALES__=(()=>{const k=${safeKeys},v=${safeVals},o={};for(const c of Object.keys(v)){const d={};for(let i=0;i<k.length;i++)d[k[i]]=v[c][i];o[c]=d;}return o;})();`;

const signerBundle = `const _E = (() => {\n${compactJs(signerSrc)}\n})();`;

const replacements = [
  ['/* __INJECT_SIGNER__ */', signerBundle],
  ['/* __INJECT_PRODUCTS__ */', wrapUmd('products.cjs')],
  ['/* __INJECT_LANGUAGES__ */', wrapUmd('languages.cjs')],
  ['/* __INJECT_CORE_LOCALES__ */', coreLocalesBundle],
  ['/* __INJECT_I18N__ */', wrapUmd('i18n.cjs')],
  ['/* __INJECT_PROTOCOL__ */', wrapUmd('protocol.cjs')],
  ['/* __INJECT_AI_HELPER__ */', wrapUmd('ai-helper.cjs')],
  ['/* __INJECT_RECONCILE__ */', wrapUmd('reconcile.cjs')],
  ['/* __INJECT_TRANSLATE__ */', wrapUmd('translate.cjs')],
  ['/* __INJECT_PLANNER__ */', wrapUmd('planner.cjs')],
];

function compactHtml(html) {
  return html
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !(line.startsWith('<!--') && line.endsWith('-->') && !line.includes('site v')))
    .join('\n');
}

const styleRe = /<style>([\s\S]*?)<\/style>/;
const scriptRe = /<script>([\s\S]*?)<\/script>/;
let out = template
  .replace(styleRe, (_, css) => '<style>\n' + compactJs(css) + '\n</style>')
  .replace(scriptRe, (_, js) => '<script>\n' + compactJs(js) + '\n</script>');
// Compact HTML portion before <script>
const scriptStart = out.indexOf('<script>');
out = compactHtml(out.slice(0, scriptStart)) + '\n' + out.slice(scriptStart);
for (const [marker, code] of replacements) {
  if (!out.includes(marker)) throw new Error('missing ' + marker + ' marker');
  out = out.replace(marker, () => code);
}

const scriptMatch = out.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) throw new Error('generated docs/index.html missing <script>');

const dest = path.join(root, 'docs', 'index.html');
fs.writeFileSync(dest, out, 'utf8');

// Copy all locales/*.json (excluding dotfiles) into docs/locales/ for lazy loading
const srcLocalesDir = path.join(root, 'locales');
const dstLocalesDir = path.join(root, 'docs', 'locales');
fs.mkdirSync(dstLocalesDir, { recursive: true });
for (const oldFile of fs.readdirSync(dstLocalesDir)) {
  if (oldFile.endsWith('.json')) fs.unlinkSync(path.join(dstLocalesDir, oldFile));
}
const copiedLocales = [];
for (const file of fs.readdirSync(srcLocalesDir)) {
  if (!file.endsWith('.json') || file.startsWith('.')) continue;
  fs.copyFileSync(path.join(srcLocalesDir, file), path.join(dstLocalesDir, file));
  copiedLocales.push(file);
}

const kb = Buffer.byteLength(out, 'utf8') / 1024;
if (kb >= 350) {
  throw new Error(`docs/index.html exceeded 350 KB budget: ${kb.toFixed(1)} KB`);
}
console.log('docs/index.html 建置完成：', kb.toFixed(1), 'KB（同步', copiedLocales.length, '個語系檔至 docs/locales/）');

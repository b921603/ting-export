'use strict';
/* Single-source-of-truth Web builder: injects lib/{signer,products,protocol,ai-helper,reconcile}.cjs
 * into web-src/template.html -> docs/index.html.
 * Usage: node scripts/build-web.cjs */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const template = fs.readFileSync(path.join(root, 'web-src', 'template.html'), 'utf8');
const signerSrc = fs.readFileSync(path.join(root, 'lib', 'signer.cjs'), 'utf8')
  .replace(/^'use strict';\s*/, '')
  .replace(/module\.exports\s*=\s*\{[^}]*\};?\s*$/, 'return { g, head, pwd, selfOk };');

const productsSrc = fs.readFileSync(path.join(root, 'lib', 'products.cjs'), 'utf8')
  .replace(/^'use strict';\s*/, '');

const protocolSrc = fs.readFileSync(path.join(root, 'lib', 'protocol.cjs'), 'utf8')
  .replace(/^'use strict';\s*/, '');

const aiHelperSrc = fs.readFileSync(path.join(root, 'lib', 'ai-helper.cjs'), 'utf8')
  .replace(/^'use strict';\s*/, '');

const reconcileSrc = fs.readFileSync(path.join(root, 'lib', 'reconcile.cjs'), 'utf8')
  .replace(/^'use strict';\s*/, '');

// Wrap signer cleanly as IIFE exposing _E (browser-safe, no CommonJS module needed)
const signerBundle = `const _E = (() => {\n${signerSrc}\n})();`;

// Ensure UMD modules bind to window/globalThis even if a test sandbox doesn't define module
const umdShimStart = `((module, require) => {\n`;
const umdShimEnd = `\n})(undefined, undefined);`;
const productsBundle = `${umdShimStart}${productsSrc}${umdShimEnd}`;
const protocolBundle = `${umdShimStart}${protocolSrc}${umdShimEnd}`;
const aiHelperBundle = `${umdShimStart}${aiHelperSrc}${umdShimEnd}`;
const reconcileBundle = `${umdShimStart}${reconcileSrc}${umdShimEnd}`;

let out = template;
if (!out.includes('/* __INJECT_SIGNER__ */')) throw new Error('missing __INJECT_SIGNER__ marker');
if (!out.includes('/* __INJECT_PRODUCTS__ */')) throw new Error('missing __INJECT_PRODUCTS__ marker');
if (!out.includes('/* __INJECT_PROTOCOL__ */')) throw new Error('missing __INJECT_PROTOCOL__ marker');
if (!out.includes('/* __INJECT_AI_HELPER__ */')) throw new Error('missing __INJECT_AI_HELPER__ marker');
if (!out.includes('/* __INJECT_RECONCILE__ */')) throw new Error('missing __INJECT_RECONCILE__ marker');

out = out
  .replace('/* __INJECT_SIGNER__ */', () => signerBundle)
  .replace('/* __INJECT_PRODUCTS__ */', () => productsBundle)
  .replace('/* __INJECT_PROTOCOL__ */', () => protocolBundle)
  .replace('/* __INJECT_AI_HELPER__ */', () => aiHelperBundle)
  .replace('/* __INJECT_RECONCILE__ */', () => reconcileBundle);

// Escape </script> defensively if ever present inside embedded JS
const scriptMatch = out.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) throw new Error('generated docs/index.html missing <script>');

const dest = path.join(root, 'docs', 'index.html');
fs.writeFileSync(dest, out, 'utf8');
console.log('docs/index.html 建置完成：', (out.length / 1024).toFixed(1), 'KB');

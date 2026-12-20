'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const guard = require('../lib/relay-guard.cjs');
const relayCli = require('../relay-cli.cjs');
const selfHost = require('../server.cjs');

const B = (s) => Buffer.from(s, 'base64').toString('utf8');
const HOST_A = B('YXBpLmZyZGljLmNvbQ==');
const HOST_B = B('YXBpLmVzZGljdC5jbg==');
const HDR_AUTH = B('QXV0aG9yaXphdGlvbg==');
const HDR_TZ = B('RXVkaWNUaW1lem9uZQ==');
const HDR_UA = B('RXVkaWNVc2VyQWdlbnQ=');

const SSRF_ATTACKS = [
  `https://${HOST_A}@evil.example/api/v5/ting/subscribes`,
  `https://user:pass@${HOST_A}/api/v5/ting/subscribes`,
  `https://${HOST_A}\\@evil.example/api/v5/ting/subscribes`,
  `http://${HOST_A}/api/v5/ting/subscribes`,
  `https://${HOST_A}:8443/api/v5/ting/subscribes`,
  `https://${HOST_A}.evil.example/api/v5/ting/subscribes`,
  `https://evil-${HOST_A}/api/v5/ting/subscribes`,
  'http://169.254.169.254/latest/meta-data/',
  'https://127.0.0.1/api/v5/ting/subscribes',
  'file:///etc/passwd',
  'javascript:alert(1)',
  'https%3A%2F%2F%ZZ',
  `https://${HOST_A}/not-api/secret`,
  `https://${HOST_A}/api/../secret`,
  `https://${HOST_A}/api/%2e%2e/secret`,
  '//evil.example/api/v5/ting/subscribes',
  `https://${HOST_A}/api/v5/ting/subscribes\r\nX-Inject: 1`,
  '',
];

const VALID_TARGETS = [
  `https://${HOST_A}/api/v5/ting/subscribecollections`,
  `https://${HOST_B}/api/v5/ting/subscribecollections`,
  '/api/v5/ting/subscribes',
  encodeURIComponent(`https://${HOST_A}/api/v4/ting/subscribesorder`),
  `https:%2F%2F${HOST_A}%2Fapi%2Fv5%2Fting%2Fsubscribes`,
  `https://${HOST_A}/api/v3/user/checkin?timezone=8`,
];

test('Node relay-guard blocks all SSRF bypass vectors and accepts dual-portal API URLs', () => {
  for (const bad of SSRF_ATTACKS) {
    assert.equal(guard.validateRelayTarget(bad), null, `Expected blocked: ${bad}`);
  }
  for (const ok of VALID_TARGETS) {
    const res = guard.validateRelayTarget(ok);
    assert.ok(res && res.startsWith('https://'), `Expected allowed: ${ok}`);
  }
});

test('Built worker/relay.js validateTarget blocks all SSRF vectors identically & rewrites favicon.ico', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'worker', 'relay.js'), 'utf8');
  assert.ok(!src.includes('href="favicon.ico"'), 'worker/relay.js must rewrite favicon.ico to absolute URL');
  assert.ok(src.includes('b921603.github.io/ting-export/favicon.ico'));
  assert.ok(src.includes('b921603.github.io/ting-export/locales'), 'worker/relay.js must inject GitHub Pages LOCALE_BASE');

  const fnMatch = src.match(/function validateTarget\(rawQuery\) \{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'validateTarget missing in worker/relay.js');
  const validateTarget = new Function(
    'DEFAULT_HOST', 'ALLOWED_HOSTS',
    `${fnMatch[0]}\nreturn validateTarget;`
  )(HOST_A, new Set([HOST_A, HOST_B]));

  for (const bad of SSRF_ATTACKS) {
    assert.equal(validateTarget(bad), null, `Worker expected blocked: ${bad}`);
  }
  for (const ok of VALID_TARGETS) {
    assert.ok(validateTarget(ok), `Worker expected allowed: ${ok}`);
  }
});

function httpReq(port, method, reqPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, method, path: reqPath }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('relay-cli.cjs live HTTP server enforces CORS methods/headers and rejects SSRF', async () => {
  const srv = relayCli.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  try {
    const opt = await httpReq(port, 'OPTIONS', '/relay?/api/v5/ting/subscribes');
    assert.equal(opt.status, 204);
    assert.equal(opt.headers['access-control-allow-methods'], 'GET, POST, PUT, DELETE, OPTIONS');
    assert.equal(opt.headers['access-control-allow-headers'], `Content-Type, ${HDR_AUTH}, ${HDR_TZ}, ${HDR_UA}`);

    const health = await httpReq(port, 'GET', '/health?t=123');
    assert.equal(health.status, 200);
    const hj = JSON.parse(health.body);
    assert.equal(hj.ok, true);
    assert.equal(hj.mode, 'local');
    assert.equal(hj.version, '2.3.0');
    assert.deepEqual(hj.methods, ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']);
    assert.equal(hj.hosts_count, 2);

    const postHealth = await httpReq(port, 'POST', '/health');
    assert.equal(postHealth.status, 404);

    const ssrf = await httpReq(port, 'GET', `/relay?https://${HOST_A}@evil.example/api/v5/ting/subscribes`);
    assert.equal(ssrf.status, 403);

    const badMethod = await httpReq(port, 'PATCH', '/relay?/api/v5/ting/subscribes');
    assert.equal(badMethod.status, 405);
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

test('server.cjs serves docs/index.html + favicon.ico + SSRF-safe /relay', async () => {
  const srv = selfHost.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  try {
    const idx = await httpReq(port, 'GET', '/?v=1');
    assert.equal(idx.status, 200);
    assert.ok(idx.body.includes('site v8'));

    const fav = await httpReq(port, 'GET', '/favicon.ico?v=1');
    assert.equal(fav.status, 200);

    const locEn = await httpReq(port, 'GET', '/locales/en.json');
    assert.equal(locEn.status, 200);
    assert.ok(JSON.parse(locEn.body)['tabs.export']);

    const locZh = await httpReq(port, 'GET', '/locales/zh-Hant.json');
    assert.equal(locZh.status, 200);
    assert.ok(JSON.parse(locZh.body)['tabs.export']);

    const loc404 = await httpReq(port, 'GET', '/locales/zz.json');
    assert.equal(loc404.status, 404);

    for (const trav of ['/locales/../package.json', '/locales/%2e%2e/package.json', '/locales/en%2f..%2fpackage.json', '/locales/bad$code.json']) {
      const r = await httpReq(port, 'GET', trav);
      assert.ok(r.status === 403 || r.status === 404, `expected 403/404 for ${trav}, got ${r.status}`);
    }

    const health = await httpReq(port, 'GET', '/health');
    assert.equal(health.status, 200);
    const hj = JSON.parse(health.body);
    assert.equal(hj.ok, true);
    assert.equal(hj.mode, 'server');
    assert.equal(hj.version, '2.3.0');
    assert.deepEqual(hj.methods, ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']);
    assert.equal(hj.hosts_count, 2);

    const ssrf = await httpReq(port, 'POST', `/relay?https://${HOST_A}@evil.example/api/v5/ting/subscribes`);
    assert.equal(ssrf.status, 403);
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

test('bin.cjs relay and ting-export.cjs relay actually start the local relay server', async () => {
  const { spawn } = require('child_process');
  for (const script of ['bin.cjs', 'ting-export.cjs']) {
    const child = spawn(process.execPath, [path.join(__dirname, '..', script), 'relay'], {
      env: Object.assign({}, process.env, { PORT: '0', HOST: '127.0.0.1' }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
      const boundPort = await new Promise((resolve, reject) => {
        let out = '';
        const timer = setTimeout(() => reject(new Error(`${script} relay failed to start: ${out}`)), 5000);
        child.stdout.on('data', (d) => {
          out += d.toString();
          const m = out.match(/http:\/\/127\.0\.0\.1:(\d+)/);
          if (m) { clearTimeout(timer); resolve(Number(m[1])); }
        });
        child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`${script} relay exited early (${code}): ${out}`)); });
      });
      const health = await httpReq(boundPort, 'GET', '/health');
      assert.equal(health.status, 200);
      const hj = JSON.parse(health.body);
      assert.equal(hj.ok, true);
      assert.equal(hj.version, '2.3.0');
    } finally {
      child.kill();
    }
  }
});

test('3-way relay parity: relay-guard.cjs, worker/relay.js, and localrelay/relay.go enforce identical hosts, methods & v2.3.0 health', () => {
  const workerSrc = fs.readFileSync(path.join(__dirname, '..', 'worker', 'relay.js'), 'utf8');
  const goSrc = fs.readFileSync(path.join(__dirname, '..', 'localrelay', 'relay.go'), 'utf8');

  const expectedHosts = Array.from(guard.ALLOWED_HOSTS).sort();
  const expectedMethods = Array.from(guard.ALLOWED_METHODS);

  // Extract Worker hosts & methods
  const wDefault = workerSrc.match(/DEFAULT_HOST\s*=\s*_D\('([^']+)'\)/);
  const wAlt = workerSrc.match(/ALT_HOST\s*=\s*_D\('([^']+)'\)/);
  const wMethods = workerSrc.match(/ALLOW_METHODS\s*=\s*'([^']+)'/);
  const wVersion = workerSrc.match(/RELAY_VERSION\s*=\s*'([^']+)'/);
  assert.ok(wDefault && wAlt && wMethods && wVersion, 'worker/relay.js missing host/method/version constants');
  assert.deepEqual([B(wDefault[1]), B(wAlt[1])].sort(), expectedHosts);
  assert.deepEqual(wMethods[1].split(/,\s*/), expectedMethods);
  assert.equal(wVersion[1], '2.3.0');
  assert.ok(workerSrc.includes('hosts_count: ALLOWED_HOSTS.size'));

  // Extract Go relay hosts, methods & version
  const gDefault = goSrc.match(/defaultHost\s*=\s*b64\("([^"]+)"\)/);
  const gAlt = goSrc.match(/altHost\s*=\s*b64\("([^"]+)"\)/);
  const gMethods = goSrc.match(/allowMeths\s*=\s*"([^"]+)"/);
  const gVersion = goSrc.match(/relayVersion\s*=\s*"([^"]+)"/);
  assert.ok(gDefault && gAlt && gMethods && gVersion, 'localrelay/relay.go missing host/method/version constants');
  assert.deepEqual([B(gDefault[1]), B(gAlt[1])].sort(), expectedHosts);
  assert.deepEqual(gMethods[1].split(/,\s*/), expectedMethods);
  assert.equal(gVersion[1], '2.3.0');
  assert.ok(goSrc.includes('"hosts_count":2'));

  // Verify redirect-blocking SSRF defense parity across all 3 relay implementations
  const relayCliSrc = fs.readFileSync(path.join(__dirname, '..', 'relay-cli.cjs'), 'utf8');
  const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'server.cjs'), 'utf8');
  assert.ok(workerSrc.includes("redirect: 'manual'"), 'worker/relay.js must disable redirects');
  assert.ok(relayCliSrc.includes("redirect: 'manual'"), 'relay-cli.cjs must disable redirects');
  assert.ok(serverSrc.includes("redirect: 'manual'"), 'server.cjs must disable redirects');
  assert.ok(goSrc.includes('http.ErrUseLastResponse'), 'localrelay/relay.go must disable redirects');
});

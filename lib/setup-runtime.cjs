'use strict';
/* 準備本工具執行所需的本地元件。
 * 元件取自官方公開發布的桌面版安裝包（僅在首次執行時下載一次，之後使用快取），
 * 本 repo 不含任何官方二進位。已備妥者可用環境變數 TING_RUNTIME 指定路徑。 */
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const PKG_URL = 'https://static.frdic.com/pkg/ting_en/ting_en.AppImage?v=26.11.1';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function cacheDir() {
  return process.env.TING_RUNTIME_DIR || path.join(os.homedir(), '.ting-export');
}
function runtimePath() {
  return path.join(cacheDir(), 'runtime.node');
}

function tryLoad(p) {
  try {
    const m = { exports: {} };
    process.dlopen(m, path.resolve(p));
    return typeof m.exports.g === 'function' && typeof m.exports.pwd === 'function';
  } catch (_) { return false; }
}

function isElfX64(p) {
  try {
    const fd = fs.openSync(p, 'r');
    const b = Buffer.alloc(20);
    fs.readSync(fd, b, 0, 20, 0);
    fs.closeSync(fd);
    return b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46 && b[4] === 2;
  } catch (_) { return false; }
}

function download(url, dest, log = () => {}) {
  return new Promise((resolve, reject) => {
    const get = (u) => https.get(u, {
      headers: { 'User-Agent': UA, 'Referer': 'https://dict.eudic.net/ting' },
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return get(res.headers.location);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`下載失敗 HTTP ${res.statusCode}（可手動下載官方安裝包後解包，取其中的原生模組檔）`));
      }
      const total = Number(res.headers['content-length'] || 0);
      let done = 0, lastPct = -10;
      const out = fs.createWriteStream(dest);
      res.on('data', (c) => {
        done += c.length;
        const pct = total ? Math.floor((done / total) * 100) : 0;
        if (pct >= lastPct + 10) { lastPct = pct; log(`  下載中 ${pct}%`); }
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve(dest)));
      out.on('error', reject);
    });
    get(url).on('error', reject);
  });
}

/* 回傳可用元件路徑；失敗 throw */
async function ensureRuntime(log = () => {}) {
  if (process.env.TING_RUNTIME || process.env.TING_ADDON) {
    const p = process.env.TING_RUNTIME || process.env.TING_ADDON;
    if (tryLoad(p)) return p;
    throw new Error(`指定路徑無法載入：${p}`);
  }
  const cached = runtimePath();
  if (fs.existsSync(cached) && tryLoad(cached)) {
    log(`使用快取元件：${cached}`);
    return cached;
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tingsetup-'));
  try {
    const img = path.join(work, 'pkg.bin');
    log('首次執行：取得執行元件（約 300MB，只需一次）');
    await download(PKG_URL, img, log);
    fs.chmodSync(img, 0o755);
    const ex = spawnSync(img, ['--appimage-extract'], { cwd: work, timeout: 300000 });
    const root = path.join(work, 'squashfs-root');
    if (!fs.existsSync(root)) {
      throw new Error('安裝包解包失敗——請手動解包後，用 TING_RUNTIME 指定其中的原生模組檔');
    }
    const found = [];
    const walk = (d) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const fp = path.join(d, f.name);
        if (f.isDirectory()) walk(fp);
        else if (f.name.endsWith('.node')) {
          try { if (fs.statSync(fp).size > 100000 && isElfX64(fp)) found.push(fp); } catch (_) {}
        }
      }
    };
    walk(root);
    for (const cand of found) {
      if (tryLoad(cand)) {
        fs.mkdirSync(cacheDir(), { recursive: true });
        fs.copyFileSync(cand, cached);
        log(`元件已就位：${cached}`);
        return cached;
      }
    }
    throw new Error('安裝包中未找到相容元件——版本可能已更新，請回報 issue');
  } finally {
    try { fs.rmSync(work, { recursive: true, force: true }); } catch (_) {}
  }
}

module.exports = { ensureRuntime, runtimePath, cacheDir, tryLoad };

if (require.main === module) {
  ensureRuntime((m) => console.log(m)).then(
    (p) => { console.log('OK:', p); process.exit(0); },
    (e) => { console.error('FAIL:', e.message); process.exit(1); });
}

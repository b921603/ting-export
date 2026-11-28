/* 極簡轉發層（Cloudflare Workers）：只轉發三個必要標頭到官方 API，回應加 CORS 標頭。
 * 不儲存任何資料。部署：README 的「一鍵部署到 Cloudflare」按鈕。 */
export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': '*',
        },
      });
    }
    const u = new URL(req.url);
    if (u.pathname !== '/relay') return new Response('not found', { status: 404 });
    const target = u.search.slice(1).startsWith('/')
      ? 'https://api.frdic.com' + u.search.slice(1)
      : u.search.slice(1);
    if (!/^https:\/\/api\.frdic\.com\//.test(decodeURIComponent(target))) {
      return new Response('forbidden', { status: 403 });
    }
    const h = new Headers();
    for (const k of ['authorization', 'eudictimezone', 'eudicuseragent']) {
      if (req.headers.get(k)) h.set(k, req.headers.get(k));
    }
    if (req.method === 'POST') h.set('Content-Type', 'application/json');
    const r = await fetch(target, {
      method: req.method, headers: h, body: req.method === 'POST' ? req.body : undefined,
    });
    const o = new Headers(r.headers);
    o.set('Access-Control-Allow-Origin', '*');
    return new Response(r.body, { status: r.status, headers: o });
  },
};

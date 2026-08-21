// 妈妈的菜谱 Service Worker：静态资源缓存 + 视频全量本地缓存（支持 Range 断点播放）
const STATIC_CACHE = 'static-v1';
const VIDEO_CACHE = 'videos-v1';
const IMG_CACHE = 'imgs-v1';

self.addEventListener('install', e => { self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });

function isVideo(url) { return url.pathname.endsWith('.mp4'); }
function isImg(url) { return url.pathname.endsWith('.webp'); }
function isStatic(url) { return /\.(html|js)$/.test(url.pathname) || url.pathname.endsWith('/'); }

// 用缓存的完整视频响应 Range 请求（视频拖进度条需要 206 分段响应）
async function serveRange(req, cached) {
  const range = req.headers.get('range');
  if (!range) return cached.clone();
  const buf = await cached.clone().arrayBuffer();
  const total = buf.byteLength;
  const m = /bytes=(\d+)-(\d*)/.exec(range);
  const start = m ? parseInt(m[1]) : 0;
  const end = (m && m[2]) ? Math.min(parseInt(m[2]), total - 1) : total - 1;
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(end - start + 1)
    }
  });
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;

  if (isVideo(url)) {
    e.respondWith((async () => {
      const cache = await caches.open(VIDEO_CACHE);
      const cached = await cache.match(url.pathname);
      if (cached) return serveRange(e.request, cached);
      // 没缓存：直接走网络（预缓存队列稍后会补上）
      return fetch(e.request);
    })());
    return;
  }

  if (isImg(url)) {
    e.respondWith((async () => {
      const cache = await caches.open(IMG_CACHE);
      const cached = await cache.match(e.request);
      if (cached) return cached;
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    })());
    return;
  }

  if (isStatic(url)) {
    // 页面和数据：先网络（保证更新），失败退回缓存（离线也能开）
    e.respondWith((async () => {
      const cache = await caches.open(STATIC_CACHE);
      try {
        // no-cache：强制向服务器验证，保证页面更新马上生效
        const res = await fetch(e.request, {cache: 'no-cache'});
        if (res.ok) cache.put(e.request, res.clone());
        return res;
      } catch (err) {
        const cached = await cache.match(e.request);
        if (cached) return cached;
        throw err;
      }
    })());
  }
});

// 页面发来视频清单 → 逐条下载进缓存，实时汇报进度
let precacheRunning = false;

self.addEventListener('message', e => {
  if (!e.data || e.data.type !== 'PRECACHE_VIDEOS') return;
  if (precacheRunning) return; // 避免多页面重复触发
  const list = e.data.urls || [];
  precacheRunning = true;
  e.waitUntil((async () => {
    try {
      const cache = await caches.open(VIDEO_CACHE);
      const report = async (type, done) => {
        const cs = await self.clients.matchAll();
        cs.forEach(c => c.postMessage({type, done, total: list.length}));
      };
      // 先数已有的，进度从真实位置开始
      let done = 0;
      for (const u of list) { if (await cache.match(u)) done++; }
      await report('PRECACHE_PROGRESS', done);
      for (const u of list) {
        if (await cache.match(u)) continue;
        try {
          const res = await fetch(u, {cache: 'no-store'});
          if (res.ok) { await cache.put(u, res); done++; await report('PRECACHE_PROGRESS', done); }
        } catch (err) { /* 单条失败不阻塞，下次续传 */ }
      }
      await report('PRECACHE_DONE', done);
    } finally {
      precacheRunning = false;
    }
  })());
});

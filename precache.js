// 视频预缓存：任何页面打开都会接着上次继续下载（浏览器会终止后台任务，所以要不断续跑）
(function () {
  if (!('serviceWorker' in navigator)) return;

  const statusEl = () => document.getElementById('cacheStatus');
  function show(txt) { const el = statusEl(); if (el) el.textContent = txt; }

  navigator.serviceWorker.register('sw.js').then(async reg => {
    try { await navigator.storage?.persist?.(); } catch (e) {}

    navigator.serviceWorker.addEventListener('message', ev => {
      const d = ev.data || {};
      if (d.type === 'PRECACHE_PROGRESS') show(`📥 视频缓存中 ${d.done}/${d.total}（缓存好后不用网络也能看）`);
      if (d.type === 'PRECACHE_DONE') {
        show(d.done >= d.total
          ? `✅ 全部 ${d.total} 条视频已存到本机，随时秒开`
          : `📥 已缓存 ${d.done}/${d.total} 条视频`);
      }
    });

    function kick() {
      if (typeof DATA === 'undefined') return;
      const urls = DATA.filter(r => r.media !== 'images').map(r => 'video/' + r.id + '.mp4');
      const target = reg.active || navigator.serviceWorker.controller;
      if (target) target.postMessage({type: 'PRECACHE_VIDEOS', urls});
    }

    // 首次 + 每 40 秒续跑一次（SW 被系统杀掉后自动接上）
    setTimeout(kick, 2000);
    setInterval(kick, 40000);
    navigator.serviceWorker.addEventListener('controllerchange', () => setTimeout(kick, 1500));
  }).catch(() => {});
})();

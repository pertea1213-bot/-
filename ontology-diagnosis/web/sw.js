'use strict';
// 정적 자산을 캐시해 오프라인에서도 열리게 한다. 계산기는 전부 브라우저 안에서 돌아 서버 통신이 없다.
const V = 'diag-web-v7', FILES = ['./', 'index.html', 'app.html', 'onto.html', 'tools.html', 'theme.css', 'engine.js', 'data/bok-2025.csv', 'data/finance-causes.json', 'data/assessment.json', 'data/onto-model.json', 'data/recovery-sample.json', 'data/onto-patterns.json', 'data/kb-quality-assess.json', 'data/kb-production-assess.json', 'data/kb-finance-assess.json', 'data/kb-hr-assess.json', 'data/kb-marketing-assess.json', 'manifest.webmanifest', 'icon.svg'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok && new URL(e.request.url).origin === location.origin) { const c = r.clone(); caches.open(V).then((x) => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request).then((m) => m || caches.match('index.html'))));
});

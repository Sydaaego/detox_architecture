const version = 'hiling-public-m0-1';
const publicFiles = ['/offline.html','/onest.woff2','/icon-192.png','/icon-512.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(publicFiles)));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for(const key of await caches.keys()) {
      if(key.startsWith('hiling-public-') && key!==version) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event => {
  const request = event.request;
  const url = new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/')) return;
  if(request.mode==='navigate') {
    event.respondWith(fetch(request).catch(async ()=> (await caches.open(version)).match('/offline.html')));
  } else if(!url.search && publicFiles.includes(url.pathname)) {
    event.respondWith(caches.open(version).then(async cache => (await cache.match(request)) || fetch(request)));
  }
});

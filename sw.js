/* Service worker: يخلّي البرنامج يفتح بدون نت. ملفات البرنامج نفسها network-first بمهلة (لو الشبكة بطيئة بنفتح من الكاش)،
   ومكتبات CDN والخطوط cache-first. طلبات Firebase/الداتا مبتتعدّاش من هنا (Firestore بيتولاها بتخزينه المحلي). */
const VER = 'dorosi-shell-v3';
const NET_TIMEOUT = 3500;
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'payment-rejected.mp3'];
const CDN = ['www.gstatic.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e=>{
  e.waitUntil(caches.open(VER).then(c=>Promise.all(SHELL.map(u=>c.add(u).catch(()=>{})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate', e=>{
  e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VER).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

function cachedFallback(req){
  return caches.match(req, {ignoreSearch:true}).then(r=> r || (req.mode==='navigate' ? caches.match('index.html') : undefined));
}
// شبكة أولًا، لكن لو اتأخرت أكتر من NET_TIMEOUT نرجع للكاش فورًا (من غير ما نلغي الطلب فيتحدّث الكاش)
function networkFirst(req){
  return new Promise(resolve=>{
    let settled = false;
    const done = r=>{ if(!settled){ settled = true; resolve(r); } };
    const timer = setTimeout(()=>{ cachedFallback(req).then(r=>{ if(r) done(r); }); }, NET_TIMEOUT);
    fetch(req).then(res=>{
      clearTimeout(timer);
      if(res && res.ok){ const copy = res.clone(); caches.open(VER).then(c=>c.put(req, copy)); }
      done(res);
    }).catch(()=>{
      clearTimeout(timer);
      cachedFallback(req).then(r=> done(r || Response.error()));
    });
  });
}

self.addEventListener('fetch', e=>{
  const req = e.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  if(url.origin === location.origin){
    e.respondWith(networkFirst(req));
  }else if(CDN.includes(url.hostname)){
    e.respondWith(
      caches.match(req).then(hit=> hit || fetch(req).then(res=>{
        if(res && (res.ok || res.type==='opaque')){ const copy = res.clone(); caches.open(VER).then(c=>c.put(req, copy)); }
        return res;
      }))
    );
  }
});

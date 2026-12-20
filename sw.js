/* Service worker: يخلّي البرنامج يفتح بدون نت. ملفات البرنامج نفسها network-first بمهلة (لو الشبكة بطيئة بنفتح من الكاش)،
   ومكتبات CDN والخطوط cache-first. طلبات Firebase/الداتا مبتتعدّاش من هنا (Firestore بيتولاها بتخزينه المحلي). */
const VER = 'dorosi-shell-v4';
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
      if(res && res.status===200){ const copy = res.clone(); caches.open(VER).then(c=>c.put(req, copy)); }
      done(res);
    }).catch(()=>{
      clearTimeout(timer);
      cachedFallback(req).then(r=> done(r || Response.error()));
    });
  });
}

/* ملفات الصوت: من الكاش على طول (عشان صوت التنبيه يطلع فورًا ومن غير نت)، وبنحدّث الكاش في الخلفية.
   المتصفحات (خصوصًا سفاري) بتطلب الصوت بـ Range، فلازم نرد بـ 206 والجزء المطلوب بس. */
const MEDIA_RE = /\.(mp3|m4a|ogg|wav)$/i;
const MEDIA_REFRESHED = new Set();   // تحديث الكاش من النت مرة واحدة بس في كل تشغيل للـ SW
function fetchAndCacheMedia(url){
  return fetch(url, {cache:'no-cache'}).then(res=>{
    if(res && res.status===200){ const copy = res.clone(); caches.open(VER).then(c=>c.put(url, copy)); }
    return res;
  });
}
function rangeResponse(req, res){
  const range = req.headers.get('range');
  if(!range || !res || res.status!==200) return res;
  const type = res.headers.get('Content-Type') || 'audio/mpeg';
  return res.arrayBuffer().then(buf=>{
    const total = buf.byteLength;
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = 0, end = total - 1;
    if(m){
      if(m[1]===''){ if(m[2]!=='') start = Math.max(0, total - Number(m[2])); }
      else{ start = Number(m[1]); if(m[2]!=='') end = Math.min(Number(m[2]), total - 1); }
    }
    if(start >= total || start > end) return new Response(null, {status:416, headers:{'Content-Range':`bytes */${total}`}});
    return new Response(buf.slice(start, end + 1), {status:206, statusText:'Partial Content', headers:{
      'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes'
    }});
  });
}
function mediaFirst(req){
  const url = new URL(req.url); url.search = ''; url.hash = '';
  const key = url.href;
  return caches.match(key).then(hit=>{
    if(hit){
      if(!MEDIA_REFRESHED.has(key)){ MEDIA_REFRESHED.add(key); fetchAndCacheMedia(key).catch(()=>{ MEDIA_REFRESHED.delete(key); }); }
      return hit;
    }
    return fetchAndCacheMedia(key);
  }).then(res=> rangeResponse(req, res)).catch(()=> Response.error());
}

self.addEventListener('fetch', e=>{
  const req = e.request;
  if(req.method !== 'GET') return;
  const url = new URL(req.url);
  if(url.origin === location.origin && MEDIA_RE.test(url.pathname)){
    e.respondWith(mediaFirst(req));
  }else if(url.origin === location.origin){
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

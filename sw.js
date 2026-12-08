const V='wird-v30';
const CORE=['./','index.html','manifest.json','icon-180.png','icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V&&k!=='wird-push').map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url);
  if(r.mode==='navigate'){
    e.respondWith(fetch(r,{cache:'no-cache'}).then(res=>{const cp=res.clone();caches.open(V).then(c=>c.put('index.html',cp));return res}).catch(()=>caches.match('index.html')));
    return;
  }
  if(u.origin===location.origin||u.host==='api.alquran.cloud'||u.host==='fonts.googleapis.com'||u.host==='fonts.gstatic.com'){
    e.respondWith(caches.match(r).then(hit=>{
      const net=fetch(r).then(res=>{if(res&&(res.ok||res.type==='opaque')){const cp=res.clone();caches.open(V).then(c=>c.put(r,cp))}return res}).catch(()=>hit);
      return hit||net;
    }));
  }
});
self.addEventListener('push',e=>{e.waitUntil((async()=>{let m={t:'وِرد اليوم',b:'حان وقت وردك'};
try{if(e.data){const d=e.data.json();if(d&&d.t)m=d}else{const c=await caches.open('wird-push'),r=await c.match('cfg');if(r){const g=await r.json();const x=await fetch(g.url+'/last?id='+encodeURIComponent(g.id),{cache:'no-store'});if(x.ok)m=await x.json()}}}catch(_){}
await self.registration.showNotification(m.t,{body:m.b,icon:'icon-180.png',badge:'icon-180.png',tag:'wird',lang:'ar',dir:'rtl'})})())});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{for(const c of cs){if('focus' in c){c.navigate&&c.navigate('./#today').catch(()=>{});return c.focus()}}return self.clients.openWindow('./#today')}))});

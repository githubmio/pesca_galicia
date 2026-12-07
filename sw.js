const V='lqhp-v5';
const SHELL=['./','./index.html','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);
  const mine=u.origin===location.origin, font=u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com';
  if(!mine&&!font)return; // Google Drive / login siempre por red
  // La página: primero la red (con cobertura siempre la última versión), si no hay red, la copia guardada
  if(e.request.mode==='navigate'||(mine&&/\/(index\.html)?$/.test(u.pathname))){
    e.respondWith(caches.open(V).then(async c=>{
      try{const r=await fetch(e.request,{cache:'no-store'});if(r.ok)c.put('./index.html',r.clone());return r}
      catch(x){return (await c.match('./index.html'))||(await c.match(e.request,{ignoreSearch:true}))}
    }));return;
  }
  e.respondWith(caches.open(V).then(async c=>{
    const hit=await c.match(e.request,{ignoreSearch:mine});
    const net=fetch(e.request).then(r=>{if(r.ok||r.type==='opaque')c.put(e.request,r.clone());return r}).catch(()=>hit);
    return hit||net;
  }));
});

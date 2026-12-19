/* طاحون الجرافي — Service Worker: يخزّن كل ملفات الواجهة ليعمل التطبيق بالكامل بدون إنترنت */
const CACHE='tahoon-v15-lic';
const FILES=['./index.html','./assets.js','./core.js','./reports.js','./extras.js','./store.js','./license.js','./app.js','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./icon-maskable-512.png'];
const CDN='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js';
/* لا نقبل في الكاش إلا ردّاً سليماً من موقعنا نفسه (ولصفحة التطبيق علامة مميزة) كي لا تحلّ صفحة غريبة محل التطبيق */
const good=async(r,nav)=>{if(!r||!r.ok||r.type!=='basic'||r.redirected)return false;if(nav){try{return(await r.clone().text()).includes('<!--tahoon-app-->');}catch{return false;}}return true;};
self.addEventListener('install',e=>{
 self.skipWaiting();
 e.waitUntil(caches.open(CACHE).then(async c=>{
  await Promise.all(FILES.map(async f=>{try{const r=await fetch(new Request(f,{cache:'reload'}));if(await good(r,f==='./index.html'))await c.put(f,r);}catch{}}));
  try{const r=await fetch(CDN);if(r&&r.ok)await c.put(CDN,r);}catch{}   // مكتبة Supabase (تُخزَّن أيضاً عند أول تحميل)
 }));
});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(a=>Promise.all(a.filter(x=>x!==CACHE).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const q=e.request,u=new URL(q.url);
 if(q.method!=='GET')return;
 if(q.url===CDN){
  e.respondWith((async()=>{const c=await caches.open(CACHE),hit=await c.match(CDN);
   const net=fetch(CDN).then(r=>{if(r&&r.ok)c.put(CDN,r.clone());return r;}).catch(()=>null);
   if(hit){e.waitUntil(net);return hit;}
   return (await net)||Response.error();})());
  return;
 }
 if(u.origin!==location.origin||u.pathname.startsWith('/api/'))return;
 const nav=q.mode==='navigate',key=nav?'./index.html':q;
 e.respondWith((async()=>{
  const c=await caches.open(CACHE),hit=await c.match(key,{ignoreSearch:true});
  const upd=fetch(nav?'./index.html':q,{cache:'no-cache'}).then(async r=>{if(await good(r,nav))await c.put(key,r.clone());return r;}).catch(()=>null);
  if(hit){e.waitUntil(upd);return hit;}
  const r=await upd;if(r&&await good(r.clone(),nav))return r;
  return nav?new Response('<meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body dir=rtl style=font-family:sans-serif;padding:30px>التطبيق غير متاح الآن. افتحه مرة واحدة بوجود الإنترنت.',{headers:{'Content-Type':'text/html;charset=utf-8'}}):Response.error();
 })());
});

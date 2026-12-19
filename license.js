'use strict';
/* =====================================================================
   نظام التراخيص وقفل الجهاز — طاحون الجرافي
   - تسجيل الدخول عبر Supabase Auth (بريد + كلمة مرور، بلا إنشاء حساب).
   - فحص الصف في public.licenses (is_active / expires_at / device_id).
   - حفظ الترخيص مشفّراً (AES-GCM) محلياً للعمل بدون إنترنت حتى expires_at.
   - حماية من إرجاع ساعة الجهاز للخلف، وتحقق صامت كلما توفر الإنترنت.
   ===================================================================== */
const License=(()=>{
 const SB_URL='https://jihshpskgwbhfpofqjhf.supabase.co';
 const SB_KEY='sb_publishable_Ohvz7MsLdJsucJLu6O47hg_1jVgDOLv';
 const TABLE='licenses';
 const LS_REC='tahoon_lic_v1',LS_DEV='tahoon_device_id',LS_MAIL='tahoon_lic_email',CK_DEV='tahoon_dev';
 const WARN_DAYS=5,TICK_MS=30000,REVAL_MS=6*3600*1000,SALT='tahoon-aljrafi|license|v1';
 const DEV_WA='https://wa.me/967775908061';
 const enc=new TextEncoder(),dec=new TextDecoder();
 let DEV='',rec=null,_key=null,client=null,gateResolve=null,locked=false,lastPersist=0,revalBusy=false,bannerHidden=false,started=false;

 /* ---------- أدوات ---------- */
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const $=id=>document.getElementById(id);
 const p2=n=>String(n).padStart(2,'0');
 const fmtDate=ms=>{const d=new Date(ms);return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate());};
 const fmtDT=ms=>ms?fmtDate(ms)+' '+p2(new Date(ms).getHours())+':'+p2(new Date(ms).getMinutes()):'—';
 const b64=u8=>{let s='';for(let i=0;i<u8.length;i+=0x8000)s+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));return btoa(s);};
 const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 const lsGet=k=>{try{return localStorage.getItem(k);}catch{return null;}};
 const lsSet=(k,v)=>{try{localStorage.setItem(k,v);return true;}catch{return false;}};
 const lsDel=k=>{try{localStorage.removeItem(k);}catch{}};

 /* ---------- معرّف الجهاز (ثابت، يُحفظ في 3 أماكن) ---------- */
 const validId=s=>typeof s==='string'&&/^[A-Za-z0-9-]{16,64}$/.test(s);
 const genId=()=>{try{if(crypto.randomUUID)return crypto.randomUUID();}catch{}const a=new Uint8Array(16);(crypto.getRandomValues?crypto.getRandomValues(a):a.forEach((_,i)=>a[i]=Math.random()*256));const h=[...a].map(x=>p2(x.toString(16))).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);};
 const getCookie=()=>{const m=document.cookie.match(new RegExp('(?:^|; )'+CK_DEV+'=([^;]+)'));return m?decodeURIComponent(m[1]):null;};
 const setCookie=id=>{try{document.cookie=CK_DEV+'='+encodeURIComponent(id)+'; max-age=315360000; path=/; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'');}catch{}};
 async function ensureDeviceId(){
  let id=lsGet(LS_DEV);if(!validId(id))id=getCookie();if(!validId(id))id=await Store.kvGet('device');
  if(!validId(id))id=genId();
  lsSet(LS_DEV,id);setCookie(id);await Store.kvPut('device',id);
  DEV=id;return id;
 }

 /* ---------- التشفير المحلي ---------- */
 const hasCrypto=()=>typeof crypto!=='undefined'&&crypto.subtle&&window.isSecureContext;
 async function getKey(){
  if(_key)return _key;
  const base=await crypto.subtle.importKey('raw',enc.encode(DEV+'|'+SALT),'PBKDF2',false,['deriveKey']);
  _key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:enc.encode(SALT),iterations:60000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  return _key;
 }
 async function seal(o){
  const txt=JSON.stringify(o);
  if(!hasCrypto())return 'v0.'+btoa(unescape(encodeURIComponent(txt)));
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},await getKey(),enc.encode(txt)));
  return 'v1.'+b64(iv)+'.'+b64(ct);
 }
 async function unseal(s){
  try{
   if(!s)return null;
   if(s.startsWith('v0.'))return JSON.parse(decodeURIComponent(escape(atob(s.slice(3)))));
   if(!s.startsWith('v1.')||!hasCrypto())return null;
   const [,iv,ct]=s.split('.');
   const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv)},await getKey(),unb64(ct));
   return JSON.parse(dec.decode(pt));
  }catch{return null;}
 }
 async function readStored(){
  let r=await unseal(lsGet(LS_REC));
  if(!r){r=await unseal(await Store.kvGet('lic'));}
  return r&&r.v===1&&r.uid?r:null;
 }
 async function writeStored(r){
  const s=await seal(r);lsSet(LS_REC,s);await Store.kvPut('lic',s);
 }
 async function clearStored(){lsDel(LS_REC);await Store.kvDel('lic');}

 /* ---------- منطق الصلاحية ---------- */
 function expMs(e){
  if(e===null||e===undefined||e==='')return Infinity;           // بلا تاريخ = ترخيص دائم
  const s=String(e).trim();
  let m=s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(m)return new Date(+m[1],+m[2]-1,+m[3],23,59,59,999).getTime(); // تاريخ فقط: صالح حتى نهاية ذلك اليوم
  const t=Date.parse(s);return isNaN(t)?0:t;
 }
 function evaluate(r,now=Date.now()){
  if(!r)return 'none';
  if(r.is_active!==true)return 'inactive';
  if(r.device_id&&r.device_id!==DEV)return 'device';
  if(r.maxSeen&&now<r.maxSeen-10*60*1000)return 'clock';
  if(now>expMs(r.expires_at))return 'expired';
  return 'ok';
 }
 const dayStart=ms=>{const d=new Date(ms);return new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();};
 const daysLeft=(r,now=Date.now())=>{const e=expMs(r.expires_at);return e===Infinity?Infinity:Math.round((dayStart(e)-dayStart(now))/86400000);};
 const pickRow=rows=>{
  if(!Array.isArray(rows)||!rows.length)return null;
  const act=rows.filter(x=>x.is_active===true);const pool=act.length?act:rows;
  return pool.slice().sort((a,b)=>{const ea=expMs(a.expires_at),eb=expMs(b.expires_at);return (eb===ea)?0:(eb>ea?1:-1);})[0];
 };

 /* ---------- الاتصال بـ Supabase (المكتبة أولاً، وREST احتياطاً) ---------- */
 function getClient(){
  if(client)return client;
  try{if(window.supabase&&typeof window.supabase.createClient==='function')client=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});}catch{client=null;}
  return client;
 }
 async function rest(path,o={}){
  const ctl=new AbortController(),t=setTimeout(()=>ctl.abort(),o.timeout||15000);
  try{
   const r=await fetch(SB_URL+path,{method:o.method||'GET',signal:ctl.signal,headers:{apikey:SB_KEY,'Content-Type':'application/json',...(o.token?{Authorization:'Bearer '+o.token}:{}),...(o.headers||{})},body:o.body?JSON.stringify(o.body):undefined});
   let j=null;try{j=await r.json();}catch{}
   return{status:r.status,ok:r.ok,json:j,date:r.headers.get('date')};
  }catch(e){return{status:0,ok:false,json:null,net:true};}
  finally{clearTimeout(t);}
 }
 const isNetErr=e=>/fetch|network|load failed|timeout|abort/i.test((e&&e.message)||'')||(e&&e.name==='AuthRetryableFetchError');
 function classify(status,j,e){
  const msg=(j&&(j.msg||j.message||j.error_description||j.error))||(e&&e.message)||'';
  const code=(j&&(j.error_code||j.code))||(e&&e.code)||'';
  if((!status&&!code)||isNetErr(e))return{kind:'net',msg};
  if(code==='invalid_credentials'||/invalid login credentials/i.test(msg))return{kind:'creds',msg};
  if(code==='email_not_confirmed'||/not confirmed/i.test(msg))return{kind:'unconfirmed',msg};
  if(status===429||code==='over_request_rate_limit'||/rate limit/i.test(msg))return{kind:'rate',msg};
  return{kind:'other',msg,status,code};
 }
 /* تسجيل الدخول → {ok,session:{uid,email,access,refresh}} أو {ok:false,err} */
 async function signIn(email,password){
  const c=getClient();
  if(c){
   try{
    const{data,error}=await c.auth.signInWithPassword({email,password});
    if(!error&&data&&data.session&&data.user)return{ok:true,session:{uid:data.user.id,email:data.user.email||email,access:data.session.access_token,refresh:data.session.refresh_token}};
    if(error){
     const k=classify(error.status||0,null,error);
     const retry=k.kind==='net'||(k.kind==='other'&&((error.status||0)>=500||/api ?key|jwt/i.test(error.message||'')));
     if(!retry)return{ok:false,err:k};
    }
   }catch{}
  }
  const r=await rest('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});
  if(r.ok&&r.json&&r.json.access_token&&r.json.user)return{ok:true,session:{uid:r.json.user.id,email:r.json.user.email||email,access:r.json.access_token,refresh:r.json.refresh_token}};
  return{ok:false,err:classify(r.status,r.json)};
 }
 async function fetchRows(s){
  const c=getClient();
  if(c){
   try{
    const{data,error}=await c.from(TABLE).select('*').eq('user_id',s.uid);
    if(!error)return{ok:true,rows:data||[]};
    if(error.code||error.status)return{ok:false,err:{kind:'db',msg:error.message,code:error.code}};
   }catch{}
  }
  const r=await rest('/rest/v1/'+TABLE+'?select=*&user_id=eq.'+encodeURIComponent(s.uid),{token:s.access});
  if(r.net)return{ok:false,err:{kind:'net'}};
  if(!r.ok)return{ok:false,err:{kind:'db',msg:r.json&&r.json.message,code:r.json&&r.json.code}};
  return{ok:true,rows:Array.isArray(r.json)?r.json:[]};
 }
 async function claimDevice(s){
  const c=getClient();
  if(c){
   try{const{error}=await c.from(TABLE).update({device_id:DEV}).eq('user_id',s.uid).is('device_id',null).select();if(!error)return true;if(error.code||error.status)return false;}catch{}
  }
  const r=await rest('/rest/v1/'+TABLE+'?user_id=eq.'+encodeURIComponent(s.uid)+'&device_id=is.null',{method:'PATCH',token:s.access,headers:{Prefer:'return=representation'},body:{device_id:DEV}});
  return r.ok;
 }
 async function remoteSignOut(){try{const c=getClient();if(c)await c.auth.signOut({scope:'local'});}catch{}}
 /* وقت الخادم: دالة server_time() (انظر ملف SQL) ثم ترويسة Date كاحتياط؛ null إن تعذّر */
 async function serverNow(){
  const r=await rest('/rest/v1/rpc/server_time',{method:'POST',body:{},timeout:6000});
  if(r.ok&&r.json){const t=Date.parse(typeof r.json==='string'?r.json:(r.json.server_time||''));if(!isNaN(t))return t;}
  const h=r.date||(await rest('/auth/v1/settings',{timeout:6000})).date;
  if(h){const t=Date.parse(h);if(!isNaN(t))return t;}
  return null;
 }

 /* ---------- عملية الدخول الكاملة ---------- */
 async function attempt(email,password){
  email=String(email||'').trim().toLowerCase();
  if(!email||!password)return{ok:false,msg:'أدخل البريد الإلكتروني وكلمة المرور.'};
  const srvMs=await serverNow();
  if(srvMs!==null&&Math.abs(Date.now()-srvMs)>86400000)return{ok:false,msg:'تاريخ ووقت جهازك غير صحيحين. صحّحهما من إعدادات الجهاز ثم أعد المحاولة.'};
  const si=await signIn(email,password);
  if(!si.ok){
   const k=si.err||{};
   return{ok:false,msg:({
    creds:'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    net:'تعذّر الاتصال بالخادم. تأكد من اتصالك بالإنترنت ثم أعد المحاولة (الإنترنت مطلوب عند تسجيل الدخول فقط).',
    rate:'محاولات كثيرة متتالية. انتظر دقيقة ثم أعد المحاولة.',
    unconfirmed:'لم يتم تأكيد البريد الإلكتروني لهذا الحساب. تواصل مع المطوّر.'
   })[k.kind]||('تعذّر تسجيل الدخول'+(k.msg?' ('+k.msg+')':'')+'.')};
  }
  const s=si.session;
  const fail=async msg=>{await remoteSignOut();return{ok:false,msg};};
  const q=await fetchRows(s);
  if(!q.ok)return fail(q.err.kind==='net'?'انقطع الاتصال أثناء التحقق من الترخيص. أعد المحاولة.':'تعذّر قراءة بيانات الترخيص'+(q.err.code?' ('+q.err.code+')':'')+'. تواصل مع المطوّر.');
  let row=pickRow(q.rows);
  if(!row)return fail('لا يوجد ترخيص مرتبط بهذا الحساب. تواصل مع المطوّر لتفعيل اشتراكك.');
  if(row.is_active!==true)return fail('تم إيقاف ترخيص هذا الحساب. تواصل مع المطوّر.');
  const e=expMs(row.expires_at);
  if((srvMs??Date.now())>e)return fail('انتهى اشتراكك بتاريخ '+fmtDate(e)+'. جدّد الاشتراك ثم سجّل الدخول من جديد.');
  if(!row.device_id){
   await claimDevice(s);
   const q2=await fetchRows(s);
   row=q2.ok?(pickRow(q2.rows)||row):row;
   if(!row.device_id)return fail('تعذّر ربط الحساب بهذا الجهاز. تواصل مع المطوّر.');
  }
  if(row.device_id!==DEV)return fail('هذا الحساب مرتبط بجهاز آخر');
  const now=Date.now();
  rec={v:1,uid:s.uid,email:s.email,is_active:true,expires_at:row.expires_at??null,device_id:row.device_id,refresh:s.refresh||'',verifiedAt:now,maxSeen:now};
  await writeStored(rec);lsSet(LS_MAIL,s.email);
  return{ok:true};
 }

 /* ---------- التحقق الصامت عند توفر الإنترنت ---------- */
 async function revalidate(manual){
  if(revalBusy)return{ok:false,reason:'busy'};
  revalBusy=true;
  try{
   const stored=await readStored()||rec;
   if(!stored||!stored.refresh)return{ok:false,reason:'nosession'};
   if(!manual&&navigator.onLine===false)return{ok:false,reason:'net'};
   const t=await rest('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:stored.refresh}});
   if(t.net)return{ok:false,reason:'net'};
   if(!t.ok||!t.json||!t.json.access_token)return{ok:false,reason:'auth'};
   const next=Object.assign({},stored,{refresh:t.json.refresh_token||stored.refresh});
   const q=await rest('/rest/v1/'+TABLE+'?select=*&user_id=eq.'+encodeURIComponent(stored.uid),{token:t.json.access_token});
   if(!q.ok||!Array.isArray(q.json)){rec=next;await writeStored(rec);return{ok:false,reason:'db'};}
   const row=pickRow(q.json);
   if(row){
    next.is_active=row.is_active===true;
    next.expires_at=row.expires_at??null;
    if(row.device_id)next.device_id=row.device_id;
   }
   next.verifiedAt=Date.now();next.maxSeen=Math.max(next.maxSeen||0,Date.now());
   rec=next;await writeStored(rec);
   tick();
   return{ok:true,reason:row?'updated':'norow'};
  }finally{revalBusy=false;}
 }

 /* ---------- الواجهة ---------- */
 const CSS=`
 body.locked .app,body.locked .footer,body.locked #modal,body.locked #printArea,body.locked #licBanner{display:none!important}
 #licGate{position:fixed;inset:0;z-index:300;overflow:auto;background:radial-gradient(1200px 600px at 80% -10%,#2a4a73 0,transparent 60%),radial-gradient(900px 500px at 0% 110%,#3a3320 0,transparent 55%),#0f1f33;display:flex;align-items:flex-start;justify-content:center;padding:max(16px,env(safe-area-inset-top)) 16px 28px;font-family:Tahoma,Arial,sans-serif;direction:rtl}
 #licGate *{box-sizing:border-box}
 .lg-wrap{width:min(430px,100%);margin:auto 0;padding:18px 0}
 .lg-card{background:#fff;color:#1e293b;border-radius:20px;padding:28px 24px 22px;box-shadow:0 24px 60px #0007;position:relative;overflow:hidden}
 .lg-card:before{content:"";position:absolute;inset:0 0 auto 0;height:5px;background:linear-gradient(90deg,#c6a15b,#e8cf93,#c6a15b)}
 .lg-logo{display:block;width:104px;height:104px;object-fit:contain;margin:6px auto 10px;border-radius:22px}
 .lg-card h1{margin:0 0 6px;font-size:21px;line-height:1.5;text-align:center;color:#14263d}
 .lg-sub{margin:0 0 16px;text-align:center;color:#64748b;font-size:13.5px;line-height:1.7}
 .lg-alert{padding:11px 13px;border-radius:11px;font-size:13.5px;line-height:1.75;margin:0 0 14px;background:#fdecec;color:#8f2525;border:1px solid #f4c3c3}
 .lg-alert.warn{background:#fff7e6;color:#744d0c;border-color:#f1d9a3}
 .lg-alert.info{background:#eaf3fc;color:#1d4a78;border-color:#bcd6f0}
 .lg-card label{display:block;font-size:13px;color:#475569;margin:12px 0 6px;font-weight:700}
 .lg-card input{width:100%;padding:13px 14px;border:1.5px solid #d5dce6;border-radius:11px;font-size:16px;background:#fff;color:#1e293b;direction:ltr;text-align:left;font-family:inherit}
 .lg-card input:focus{outline:none;border-color:#c6a15b;box-shadow:0 0 0 3px #c6a15b33}
 .lg-pw{position:relative}.lg-pw input{padding-left:64px}
 .lg-pw button{position:absolute;left:6px;top:50%;transform:translateY(-50%);background:#eef2f7;color:#14263d;border:0;border-radius:8px;padding:7px 10px;font-size:12px;cursor:pointer}
 .lg-btn{width:100%;margin-top:18px;padding:14px;border:0;border-radius:12px;background:linear-gradient(135deg,#14263d,#254669);color:#fff;font-size:16px;font-weight:700;cursor:pointer;font-family:inherit;box-shadow:0 8px 18px #14263d44}
 .lg-btn:disabled{opacity:.65;cursor:wait}
 .lg-net{margin-top:12px;text-align:center;font-size:12.5px;color:#64748b}
 .lg-net b.off{color:#b45309}.lg-net b.on{color:#15803d}
 .lg-foot{margin-top:16px;padding-top:14px;border-top:1px solid #e5e9ef;text-align:center;font-size:12.5px;color:#64748b;line-height:1.9}
 .lg-foot a{color:#0f7a4a;font-weight:700;text-decoration:none}
 #licBanner{display:flex;align-items:center;justify-content:center;gap:12px;padding:9px 16px;background:linear-gradient(90deg,#fff3d6,#ffe8b0);color:#6b4a07;font-size:13.5px;border-bottom:1px solid #ecd28b;line-height:1.6}
 #licBanner.hidden{display:none!important}
 #licBanner.urgent{background:linear-gradient(90deg,#fde4e1,#f9cfca);color:#7d1f17;border-color:#eeb0a9}
 #licBanner button{background:#0002;color:inherit;padding:2px 9px;border-radius:7px;font-size:14px;line-height:1.4}
 html[data-theme="dark"] #licBanner{background:#4a3c1b;color:#f4d99b;border-color:#6b5a2a}
 html[data-theme="dark"] #licBanner.urgent{background:#5a2420;color:#ffc7c1;border-color:#7d3a35}
 .lic-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:10px 0 14px}
 .lic-grid div{background:var(--surface-soft,#f7f9fc);border:1px solid var(--line,#e5e9ef);border-radius:12px;padding:11px 13px}
 .lic-grid small{display:block;color:var(--muted,#718096);margin-bottom:5px}
 .lic-grid b{word-break:break-all}
 @media(max-width:560px){.lic-grid{grid-template-columns:1fr}}
 `;
 function injectCss(){if($('licCss'))return;const s=document.createElement('style');s.id='licCss';s.textContent=CSS;document.head.appendChild(s);}
 function logoSrc(){try{return ASSET.icon;}catch{return 'icon-192.png';}}
 function showScreen(mode,msg){
  injectCss();document.body.classList.add('locked');
  let g=$('licGate');if(!g){g=document.createElement('div');g.id='licGate';document.body.appendChild(g);}
  const mail=(rec&&rec.email)||lsGet(LS_MAIL)||'';
  const sub={first:'سجّل الدخول لتفعيل النظام على هذا الجهاز',expired:'انتهت مدة الاشتراك',clock:'تعذّر التحقق من الوقت',inactive:'الترخيص غير مفعّل',device:'الجهاز غير مطابق'}[mode]||'سجّل الدخول للمتابعة';
  let alert=msg||'';let cls='';
  if(!alert){
   if(mode==='expired'){alert='انتهت مدة اشتراكك'+(rec?' بتاريخ '+fmtDate(expMs(rec.expires_at)):'')+'. اتصل بالإنترنت وسجّل الدخول للتحقق من تجديد الاشتراك. بياناتك محفوظة بأمان على هذا الجهاز ولن تُحذف.';cls='warn';}
   else if(mode==='clock'){alert='تاريخ الجهاز أقدم من آخر استخدام للنظام. صحّح التاريخ والوقت، ثم اتصل بالإنترنت وسجّل الدخول للتحقق.';cls='warn';}
   else if(mode==='inactive'){alert='تم إيقاف ترخيص هذا الحساب. تواصل مع المطوّر.';}
   else if(mode==='device'){alert='هذا الحساب مرتبط بجهاز آخر';}
  }else cls=(mode==='expired'||mode==='clock')?'warn':'';
  g.innerHTML=`<div class="lg-wrap"><form class="lg-card" id="lgForm" autocomplete="on" novalidate>
   <img class="lg-logo" src="${esc(logoSrc())}" alt="شعار طاحون الجرافي">
   <h1>نظام طاحون الجرافي المحاسبي</h1>
   <p class="lg-sub">${esc(sub)}</p>
   <div class="lg-alert ${cls}" id="lgMsg" role="alert" ${alert?'':'hidden'}>${esc(alert)}</div>
   <label for="lgEmail">البريد الإلكتروني</label>
   <input id="lgEmail" name="email" type="email" inputmode="email" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="name@example.com" value="${esc(mail)}">
   <label for="lgPw">كلمة المرور</label>
   <div class="lg-pw"><input id="lgPw" name="password" type="password" autocomplete="current-password" placeholder="••••••••"><button type="button" id="lgEye" aria-label="إظهار كلمة المرور">إظهار</button></div>
   <button class="lg-btn" id="lgGo" type="submit">تسجيل الدخول</button>
   <div class="lg-net" id="lgNet"></div>
   <div class="lg-foot">للحصول على حساب أو تجديد الاشتراك تواصل مع المطوّر<br><a href="${DEV_WA}" target="_blank" rel="noopener">واتساب: <span dir="ltr">775908061</span></a></div>
  </form></div>`;
  const net=()=>{const el=$('lgNet');if(el)el.innerHTML=navigator.onLine===false?'<b class="off">● غير متصل بالإنترنت</b> — يلزم الاتصال لتسجيل الدخول':'<b class="on">● متصل بالإنترنت</b>';};
  net();window.addEventListener('online',net);window.addEventListener('offline',net);
  $('lgEye').onclick=()=>{const p=$('lgPw'),h=p.type==='password';p.type=h?'text':'password';$('lgEye').textContent=h?'إخفاء':'إظهار';};
  $('lgForm').onsubmit=async ev=>{
   ev.preventDefault();const btn=$('lgGo'),box=$('lgMsg');if(btn.disabled)return;
   btn.disabled=true;btn.textContent='جارٍ التحقق…';box.hidden=true;
   let r;try{r=await attempt($('lgEmail').value,$('lgPw').value);}catch(e){r={ok:false,msg:'حدث خطأ غير متوقع. أعد المحاولة.'};}
   if(r.ok){unlock();return;}
   btn.disabled=false;btn.textContent='تسجيل الدخول';box.className='lg-alert';box.textContent=r.msg;box.hidden=false;
   if(r.msg==='هذا الحساب مرتبط بجهاز آخر')box.className='lg-alert';
   $('lgPw').value='';$('lgPw').focus();
  };
  setTimeout(()=>{try{(mail?$('lgPw'):$('lgEmail')).focus();}catch{}},60);
 }
 function unlock(){
  locked=false;document.body.classList.remove('locked');
  const g=$('licGate');if(g)g.remove();
  renderBanner();
  if(gateResolve){const f=gateResolve;gateResolve=null;f();}
  else if(typeof render==='function'&&typeof db!=='undefined'&&db)try{render();}catch{}
  startWatch();
  setTimeout(()=>revalidate(false),4000);
 }
 function lock(mode){
  if(locked)return;locked=true;
  try{if(typeof Store!=='undefined'&&typeof db!=='undefined'&&db)Store.save(JSON.stringify(db));}catch{}
  showScreen(mode);
 }

 /* ---------- شريط التنبيه قبل الانتهاء ---------- */
 function renderBanner(){
  const el=$('licBanner');if(!el)return;injectCss();
  if(!rec||locked||bannerHidden){el.classList.add('hidden');return;}
  const d=daysLeft(rec);
  if(d===Infinity||d>WARN_DAYS){el.classList.add('hidden');return;}
  const when=d<=0?'اليوم':d===1?'غداً':d===2?'بعد يومين':'خلال '+d+' أيام';
  el.className=d<=1?'urgent':'';
  el.innerHTML=`<span>⏰ ينتهي اشتراكك ${when} (${esc(fmtDate(expMs(rec.expires_at)))}). جدّد الاشتراك مع المطوّر، ثم اتصل بالإنترنت لتحديث الترخيص.</span><button type="button" aria-label="إغلاق" title="إغلاق">✕</button>`;
  el.querySelector('button').onclick=()=>{bannerHidden=true;el.classList.add('hidden');};
 }

 /* ---------- المراقبة الدورية ---------- */
 async function tick(){
  if(!rec||locked)return;
  const now=Date.now(),st=evaluate(rec,now);
  if(st!=='ok'){lock(st);return;}
  if(now>(rec.maxSeen||0)){
   rec.maxSeen=now;
   if(now-lastPersist>120000){lastPersist=now;
    const fresh=await readStored();                       // لا نكتب فوق رمز تحديث أحدث من نافذة أخرى
    if(fresh){fresh.maxSeen=Math.max(fresh.maxSeen||0,now);rec.refresh=fresh.refresh||rec.refresh;rec.expires_at=fresh.expires_at;rec.is_active=fresh.is_active;rec.device_id=fresh.device_id;rec.verifiedAt=fresh.verifiedAt;}
    await writeStored(rec);
   }
  }
  renderBanner();
 }
 function startWatch(){
  if(started)return;started=true;
  setInterval(tick,TICK_MS);
  setInterval(()=>{if(navigator.onLine!==false)revalidate(false);},REVAL_MS);
  window.addEventListener('online',()=>setTimeout(()=>revalidate(false),2500));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick();});
 }

 /* ---------- واجهة برمجية للتطبيق ---------- */
 async function gate(){
  injectCss();document.body.classList.add('locked');
  await ensureDeviceId();Store.persist();
  rec=await readStored();
  const st=evaluate(rec);
  if(st==='ok'){
   document.body.classList.remove('locked');locked=false;
   await tick();
   if(!locked){renderBanner();startWatch();setTimeout(()=>revalidate(false),4000);return;}
  }else{
   locked=true;showScreen(rec?st:'first');
  }
  await new Promise(res=>{gateResolve=res;});
 }
 function info(){
  if(!rec)return null;
  const e=expMs(rec.expires_at),d=daysLeft(rec);
  return{email:rec.email,expiresAt:e===Infinity?null:fmtDate(e),daysLeft:d,deviceId:DEV,verifiedAt:rec.verifiedAt,status:evaluate(rec)};
 }
 function settingsHtml(){
  const i=info();if(!i)return '<div class="notice">لا توجد بيانات ترخيص.</div>';
  const d=i.daysLeft,dtxt=d===Infinity?'ترخيص دائم (بلا تاريخ انتهاء)':(d<=0?'ينتهي اليوم':d+' يوم');
  return `<h3>الترخيص والاشتراك</h3>
  <div class="lic-grid">
   <div><small>الحساب</small><b dir="ltr">${esc(i.email)}</b></div>
   <div><small>الحالة</small><b>${i.status==='ok'?'<span class="pill">مفعّل ✓</span>':esc(i.status)}</b></div>
   <div><small>تاريخ انتهاء الاشتراك</small><b>${esc(i.expiresAt||'—')}</b></div>
   <div><small>المتبقي</small><b>${esc(dtxt)}</b></div>
   <div><small>معرّف هذا الجهاز</small><b dir="ltr">${esc(i.deviceId)}</b></div>
   <div><small>آخر تحقق عبر الإنترنت</small><b>${esc(fmtDT(i.verifiedAt))}</b></div>
  </div>
  <div class="actions"><button onclick="License.verifyNow(this)">🔄 التحقق من الاشتراك الآن</button><button class="danger" onclick="License.logout()">تسجيل الخروج من الترخيص</button></div>
  <p class="muted">يعمل النظام بدون إنترنت طالما الاشتراك ساري، ويتحقق تلقائياً من التجديد كلما اتصل بالإنترنت. تسجيل الخروج لا يحذف بياناتك، لكنه يتطلب إنترنت لتسجيل الدخول مرة أخرى.</p>`;
 }
 async function verifyNow(btn){
  if(btn){btn.disabled=true;btn.textContent='جارٍ التحقق…';}
  const r=await revalidate(true);
  const msg={true:'تم التحقق من الاشتراك ✓'}[r.ok]||({net:'لا يوجد اتصال بالإنترنت حالياً.',nosession:'يلزم تسجيل الخروج ثم الدخول مرة أخرى لتفعيل التحقق التلقائي.',auth:'انتهت جلسة التحقق. سجّل الخروج ثم ادخل من جديد.',db:'تعذّر قراءة بيانات الترخيص.',busy:'جارٍ التحقق بالفعل.'}[r.reason]||'تعذّر التحقق.');
  if(typeof toast==='function')toast(msg);else alert(msg);
  if(typeof render==='function')render();
 }
 async function logout(){
  if(!confirm('سيُغلق النظام ويتطلب تسجيل الدخول بالإنترنت للعودة. بياناتك لن تُحذف. متابعة؟'))return;
  try{await Store.flush();}catch{}
  await clearStored();location.reload();
 }
 return{gate,info,settingsHtml,verifyNow,logout,revalidate,
  /* للاختبار فقط */_t:{evaluate,expMs,pickRow,daysLeft,seal,unseal,ensureDeviceId,attempt,setRec:r=>{rec=r;},getRec:()=>rec,setDev:d=>{DEV=d;_key=null;},rest}};
})();
window.License=License;

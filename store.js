'use strict';
/* طبقة التخزين المحلي: IndexedDB هي المخزن الأساسي الدائم، و localStorage نسخة متزامنة سريعة
   (تُكتب كلما كان الحجم يسمح) كي لا تضيع آخر عملية إذا أُغلقت الصفحة فجأة.
   عند الفتح تُختار الأحدث بينهما. */
const Store=(()=>{
 const KEY='tahoon_aljrafi_v2',DBN='tahoon_data',OS='state';
 let _db=null,pending=null,busy=false,lastErr=null;
 function open(){
  if(_db)return Promise.resolve(_db);
  return new Promise((res,rej)=>{
   if(typeof indexedDB==='undefined')return rej(new Error('no-idb'));
   const r=indexedDB.open(DBN,1);
   r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(OS))r.result.createObjectStore(OS);};
   r.onsuccess=()=>{_db=r.result;_db.onversionchange=()=>{_db.close();_db=null;};res(_db);};
   r.onerror=()=>rej(r.error||new Error('idb-open'));
   r.onblocked=()=>rej(new Error('idb-blocked'));
  });
 }
 const wrap=req=>new Promise((res,rej)=>{req.onsuccess=()=>res(req.result);req.onerror=()=>rej(req.error);});
 async function kvGet(k){try{const d=await open();return await wrap(d.transaction(OS).objectStore(OS).get(k));}catch(e){lastErr=e;return undefined;}}
 async function kvPut(k,v){try{const d=await open();const t=d.transaction(OS,'readwrite');t.objectStore(OS).put(v,k);await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error);});return true;}catch(e){lastErr=e;return false;}}
 async function kvDel(k){try{const d=await open();const t=d.transaction(OS,'readwrite');t.objectStore(OS).delete(k);await new Promise((res,rej)=>{t.oncomplete=res;t.onerror=()=>rej(t.error);});return true;}catch(e){lastErr=e;return false;}}
 async function pump(){
  if(busy)return;busy=true;
  try{while(pending){const p=pending;pending=null;await kvPut('db',p);}}finally{busy=false;}
 }
 return{
  KEY,
  kvGet,kvPut,kvDel,
  /** يعيد نص JSON الأحدث أو null */
  async load(){
   let ls=null,lsTs=0;
   try{ls=localStorage.getItem(KEY);lsTs=+localStorage.getItem(KEY+'_ts')||0;}catch{}
   const rec=await kvGet('db');
   if(rec&&typeof rec.data==='string'&&(!ls||rec.ts>=lsTs))return rec.data;
   return ls||null;
  },
  /** حفظ فوري في localStorage (إن اتسع) وحفظ غير متزامن في IndexedDB */
  save(json){
   const ts=Date.now();
   try{localStorage.setItem(KEY,json);localStorage.setItem(KEY+'_ts',String(ts));}
   catch{try{localStorage.removeItem(KEY);localStorage.removeItem(KEY+'_ts');}catch{}}
   pending={ts,data:json};pump();
  },
  /** انتظار انتهاء الكتابة المعلّقة (يُستخدم قبل إعادة التحميل) */
  async flush(){for(let i=0;i<50&&(pending||busy);i++)await new Promise(r=>setTimeout(r,40));},
  async clearData(){pending=null;try{localStorage.removeItem(KEY);localStorage.removeItem(KEY+'_ts');}catch{}await kvDel('db');},
  async estimate(){try{const e=await navigator.storage.estimate();return e;}catch{return null;}},
  persist(){try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist();}catch{}},
  get lastError(){return lastErr;}
 };
})();
if(typeof window!=='undefined'){
 window.addEventListener('pagehide',()=>{try{if(typeof db!=='undefined'&&db&&typeof Core!=='undefined')Store.save(JSON.stringify(db));}catch{}});
}
if(typeof module!=='undefined')module.exports=Store;

(function(g){'use strict';
const r2=n=>Math.round((+n||0)*100)/100,uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const ACC=[['1010','الصندوق','A'],['1020','تحويلات بنكية أخرى','A'],['1021','حوالة شبكات','A'],['1022','محفظة جيب','A'],['1023','محفظة جوالي','A'],['1100','العملاء (ذمم مدينة)','A'],['1200','المخزون','A'],['2100','الموردون (ذمم دائنة)','L'],['3100','رأس المال والأرصدة الافتتاحية','E'],['4100','المبيعات','R'],['4110','إيرادات الخدمات (الطحن والتصنيع)','R'],['4200','مردودات المبيعات','R'],['4300','خصومات المبيعات','R'],['5100','تكلفة البضاعة المباعة','X'],['5200','فروقات وتسويات المخزون','X'],['6100','المصروفات','X']];
const WAL={'شبكات':'1021','جيب':'1022','جوالي':'1023'},CASHA=['1010','1020','1021','1022','1023'],macc=m=>WAL[m]||(m==='تحويل'?'1020':'1010');
const ROLES={admin:['*'],accountant:['sale','purchase','products','parties','vouchers','expenses','journal','reports','edit'],cashier:['sale','vouchers','parties'],viewer:['reports']};
const can=(role,p)=>p!=='never'&&((ROLES[role]||[]).includes('*')||(ROLES[role]||[]).includes(p));
const DT={sale:{t:'فاتورة بيع',pt:'c',pre:'S'},purchase:{t:'فاتورة شراء',pt:'s',pre:'P'},sret:{t:'مرتجع مبيعات',pt:'c',pre:'SR'},pret:{t:'مرتجع مشتريات',pt:'s',pre:'PR'}};
function blank(){return{ver:3,settings:{name:'طاحون الجرافي للتجارة',phone:'',address:'ذيبان – شوابة – عمران',currency:'ريال يمني'},products:[],customers:[],suppliers:[],invoices:[],vouchers:[],expenses:[],journal:[],adj:[],warehouses:[{id:'main',name:'المخزن الرئيسي',upd:1}],transfers:[],accounts:ACC.map(a=>({id:a[0],name:a[1],type:a[2]})),audit:[]};}
const COLS=['products','customers','suppliers','invoices','vouchers','expenses','journal','adj','accounts','warehouses','transfers'];
const extrasTotal=x=>r2((x.extras||[]).reduce((s,e)=>s+(+e.amt>0?+e.amt:0),0)),gross=x=>r2((x.items||[]).reduce((s,i)=>s+(+i.qty||0)*(+i.price||0),0)),itemsTotal=x=>r2(gross(x)-(+x.disc||0));
function nextNo(db,pre){let m=0;for(const c of ['invoices','vouchers','expenses','journal','adj','transfers'])for(const x of db[c]||[]){const k=String(x.no||'').split('-');if(k[0]===pre)m=Math.max(m,+k[1]||0);}return pre+'-'+String(m+1).padStart(5,'0');}
function rebuild(db){
 const E=[],err=[],S={},C={},P={},LC={},EA={},W={},DW='main';
 const wadd=(pid,w,q)=>{const o=W[pid]||(W[pid]={});o[w]=(o[w]||0)+q;},wq=(pid,w)=>(W[pid]&&W[pid][w])||0,wnm=w=>((db.warehouses||[]).find(z=>z.id===w)||{name:w}).name,wspread=(pid,q)=>{let rem=q;for(const k of [DW,...Object.keys(W[pid]||{}).filter(k=>k!==DW)]){const t=Math.min(rem,Math.max(wq(pid,k),0));if(t>0){wadd(pid,k,-t);rem-=t;}}if(rem>1e-9)wadd(pid,DW,-rem);};
 const L=(a,d,c,p)=>({a,d:r2(d),c:r2(c),p});
 db.products.forEach(p=>{P[p.id]=p;S[p.id]={qty:+p.qty0||0,cost:+p.cost0||0};if(p.wh0&&typeof p.wh0==='object')Object.entries(p.wh0).forEach(([k,q])=>wadd(p.id,k,+q||0));else wadd(p.id,DW,+p.qty0||0);});
 const push=(o,lines)=>{lines=lines.filter(l=>l.d||l.c);if(lines.length)E.push({...o,lines});};
 db.products.forEach(p=>{const v=r2((+p.qty0||0)*(+p.cost0||0));if(v)push({id:'o'+p.id,no:'افتتاحي',date:'0000-00-00',time:'',desc:'رصيد افتتاحي للصنف: '+p.name,src:'open'},[L('1200',v,0),L('3100',0,v)]);});
 [['customers','c','1100',1],['suppliers','s','2100',-1]].forEach(([col,t,acc,sg])=>db[col].forEach(x=>{const a=r2((+x.open||0)*sg);if(a)push({id:'o'+x.id,no:'افتتاحي',date:'0000-00-00',time:'',desc:'رصيد افتتاحي: '+x.name,src:'open'},[L(acc,a>0?a:0,a<0?-a:0,{t,id:x.id}),L('3100',a<0?-a:0,a>0?a:0)]);}));
 const evs=[...db.invoices.filter(x=>!x.void).map(x=>({k:'i',x})),...db.adj.filter(x=>!x.void).map(x=>({k:'a',x})),...(db.transfers||[]).filter(x=>!x.void).map(x=>({k:'t',x}))].sort((a,b)=>(a.x.date+'|'+(a.x.time||'')+'|'+a.x.id).localeCompare(b.x.date+'|'+(b.x.time||'')+'|'+b.x.id));
 for(const ev of evs){const x=ev.x;
  if(ev.k==='t'){const q=+x.qty||0,pr=P[x.pid];if(!pr||pr.kind==='service')continue;if(x.from===x.to||!(q>0)){err.push(`تحويل مخزني غير صحيح ${x.no}`);continue;}wadd(x.pid,x.from,-q);wadd(x.pid,x.to,q);if(!db.settings.negStock&&wq(x.pid,x.from)<-1e-6)err.push(`مخزون «${pr.name}» في مخزن «${wnm(x.from)}» لا يكفي للتحويل ${x.no}`);continue;}
  if(ev.k==='a'){const s=S[x.pid];if(!s)continue;const d=+x.delta||0;if(!db.settings.negStock&&s.qty+d<-1e-6)err.push(`تسوية الجرد تجعل مخزون «${P[x.pid].name}» سالباً`);const v=r2(Math.abs(d)*s.cost);s.qty+=d;if(x.wid){wadd(x.pid,x.wid,d);if(!db.settings.negStock&&s.qty>=-1e-6&&wq(x.pid,x.wid)<-1e-6)err.push(`تسوية الجرد تجعل مخزون «${P[x.pid].name}» في مخزن «${wnm(x.wid)}» سالباً`);}else if(d>=0)wadd(x.pid,DW,d);else wspread(x.pid,-d);push({id:x.id,no:x.no,date:x.date,time:x.time,desc:'تسوية جرد: '+P[x.pid].name,src:'adj'},d>=0?[L('1200',v,0),L('5200',0,v)]:[L('5200',v,0),L('1200',0,v)]);continue;}
  let cost=0,svc=0;const gr=gross(x),disc=r2(x.disc),tot=itemsTotal(x),paid=r2(x.paid),rem=r2(tot-paid),pt=DT[x.type].pt,p=x.pid?{t:pt,id:x.pid}:undefined,wa=WAL[x.payment],cp=wa?Math.min(Math.max(r2(x.cashPart),0),paid):paid,cash=wa?'1010':macc(x.payment),k=gr>0?tot/gr:1,lc=[],mx=Math.max;
  const cs=dr=>wa?[L('1010',dr?cp:0,dr?0:cp),L(wa,dr?r2(paid-cp):0,dr?0:r2(paid-cp))]:[L(cash,dr?paid:0,dr?0:paid)];
  if(disc<0||disc>gr+0.005)err.push(`خصم غير صحيح في ${x.no}`);
  const ex=x.type==='purchase'?(x.extras||[]).filter(e=>+e.amt>0):[],exT=r2(ex.reduce((s,e)=>s+(+e.amt),0)),ea=x.items.map(()=>0);
  for(const e of ex){const el=x.items.map((it,i)=>i).filter(i=>P[x.items[i].pid]&&P[x.items[i].pid].kind!=='service'&&(!e.pid||x.items[i].pid===e.pid));if(!el.length){err.push(`التكلفة الإضافية «${e.n||''}» في ${x.no}: لا يوجد صنف مناسب لتوزيعها عليه`);continue;}const bv=el.reduce((s,i)=>s+x.items[i].qty*x.items[i].price,0);el.forEach(i=>{ea[i]+=(+e.amt)*(bv>0?x.items[i].qty*x.items[i].price/bv:1/el.length);});}
  EA[x.id]=ea.map(r2);
  for(const [ix,it] of x.items.entries()){const s=S[it.pid],pr=P[it.pid];if(!s){err.push(`صنف محذوف في ${x.no}`);lc.push(0);continue;}const b=(+it.qty||0)*(+it.uf||1);
   if(pr.kind==='service'){svc+=it.qty*it.price;lc.push(0);continue;}let c0=0;
   if(x.type==='sale'||x.type==='pret'){if(!db.settings.negStock&&s.qty<b-1e-6)err.push(`مخزون «${pr.name}» لا يكفي في ${x.no} (المتاح ${r2(s.qty)})`);c0=b*s.cost;s.qty-=b;const wd=x.wid||DW;wadd(it.pid,wd,-b);if(!db.settings.negStock&&s.qty>=-1e-6&&wq(it.pid,wd)<-1e-6)err.push(`مخزون «${pr.name}» في مخزن «${wnm(wd)}» لا يكفي في ${x.no}`);}
   else if(x.type==='purchase'){const q=s.qty+b,u=it.price*k,lv=it.qty*u+ea[ix];s.cost=q>0?(s.qty*s.cost+lv)/q:lv/(b||1);s.qty=q;wadd(it.pid,x.wid||DW,b);}
   else{c0=b*s.cost;s.qty+=b;wadd(it.pid,x.wid||DW,b);}
   cost+=c0;lc.push(r2(c0));}
  cost=r2(cost);C[x.id]=cost;LC[x.id]=lc;
  if(Math.abs(rem)>0.005&&!p)err.push(`${rem>0?'المتبقي على الحساب':'المدفوع أكبر من الإجمالي'} في ${x.no}: اختر ${pt==='c'?'العميل':'المورد'} ليُسجَّل الفرق على حسابه، أو عدّل المبلغ المدفوع`);
  if(p&&!(db[pt==='c'?'customers':'suppliers']).some(z=>z.id===x.pid))err.push(`الطرف غير موجود في ${x.no}`);
  const o={id:x.id,no:x.no,date:x.date,time:x.time,src:x.type,desc:DT[x.type].t+(x.partyName?' – '+x.partyName:'')+(exT?' (+ تكاليف إضافية '+exT+')':'')};let l;
  if(x.type==='sale')l=[...cs(1),L('1100',mx(rem,0),mx(-rem,0),p),L('4300',disc,0),L('4100',0,gr-svc),L('4110',0,svc),L('5100',cost,0),L('1200',0,cost)];
  else if(x.type==='purchase')l=[L('1200',tot+exT,0),...cs(0),L('2100',mx(-rem,0),mx(rem,0),p),...ex.map(e=>L(macc(e.m),0,+e.amt))];
  else if(x.type==='sret')l=[L('4200',gr,0),L('4300',0,disc),...cs(0),L('1100',mx(-rem,0),mx(rem,0),p),L('1200',cost,0),L('5100',0,cost)];
  else l=[...cs(1),L('2100',mx(rem,0),mx(-rem,0),p),L('1200',0,cost),L('5200',mx(0,cost-tot),mx(0,tot-cost))];
  push(o,l);}
 for(const v of db.vouchers.filter(v=>!v.void)){const a=r2(v.amount),acc=v.pt==='c'?'1100':'2100',cash=macc(v.method),p={t:v.pt,id:v.pid},o={id:v.id,no:v.no,date:v.date,time:v.time,src:'voucher',desc:(v.loan?'دين نقدي (سلفة)':v.kind==='in'?'سند قبض':'سند صرف')+' – '+(v.partyName||'')+(v.note?' – '+v.note:''),vk:v.kind,loan:!!v.loan,due:v.due||''};
  if(a<=0)err.push('مبلغ سند غير صحيح '+v.no);push(o,v.kind==='in'?[L(cash,a,0),L(acc,0,a,p)]:[L(acc,a,0,p),L(cash,0,a)]);}
 for(const e of db.expenses.filter(e=>!e.void)){const a=r2(e.amount);push({id:e.id,no:e.no,date:e.date,time:e.time,src:'expense',desc:'نفقة تشغيلية'+(e.cat?' ('+e.cat+')':'')+': '+e.name},[L('6100',a,0),L(macc(e.method),0,a)]);}
 for(const j of db.journal.filter(j=>!j.void)){const d=r2(j.lines.reduce((s,l)=>s+(+l.d||0),0)),c=r2(j.lines.reduce((s,l)=>s+(+l.c||0),0));if(Math.abs(d-c)>0.005)err.push(`قيد غير متوازن ${j.no}`);push({id:j.id,no:j.no,date:j.date,time:j.time,desc:j.desc,src:'manual'},j.lines.map(l=>L(l.a,l.d,l.c,l.p)));}
 E.sort((a,b)=>(a.date+'|'+(a.time||'')+'|'+a.id).localeCompare(b.date+'|'+(b.time||'')+'|'+b.id));
 return{entries:E,stock:S,wstock:W,cogs:C,lc:LC,ea:EA,errors:err};}
function balances(R,filter){const B={};for(const e of R.entries){if(filter&&!filter(e))continue;for(const l of e.lines){const b=B[l.a]||(B[l.a]={d:0,c:0});b.d+=l.d;b.c+=l.c;}}for(const k in B){B[k].d=r2(B[k].d);B[k].c=r2(B[k].c);}return B;}
const net=(B,a)=>r2((B[a]?.d||0)-(B[a]?.c||0));
function ledger(R,acc,type){const sg=type==='A'||type==='X'?1:-1;let bal=0;return R.entries.flatMap(e=>e.lines.filter(l=>l.a===acc).map(l=>({e,d:l.d,c:l.c,bal:bal=r2(bal+sg*(l.d-l.c))})));}
function statement(R,t,id){const acc=t==='c'?'1100':'2100',sg=t==='c'?1:-1;let bal=0;return R.entries.flatMap(e=>e.lines.filter(l=>l.a===acc&&l.p&&l.p.t===t&&l.p.id===id).map(l=>({e,d:l.d,c:l.c,bal:bal=r2(bal+sg*(l.d-l.c))})));}
const partyBal=(R,t,id)=>{const s=statement(R,t,id);return s.length?s[s.length-1].bal:0;};
function stamp(o,n){for(const c of COLS){const m=new Map((o[c]||[]).map(x=>[x.id,JSON.stringify(x)]));for(const x of n[c]||[]){const old=m.get(x.id);if(old===undefined||old!==JSON.stringify(x))x.upd=Date.now();}}}
const PC={products:'products',adj:'products',warehouses:'products',transfers:'products',customers:'parties',suppliers:'parties',vouchers:'vouchers',expenses:'expenses',journal:'journal',accounts:'journal'};
function needPerms(o,n){const need=new Set();for(const c of [...Object.keys(PC),'invoices']){const a=new Map((o[c]||[]).map(x=>[x.id,JSON.stringify(x)])),b=n[c]||[];for(const x of b){const p=c==='invoices'?(x.type==='sale'||x.type==='sret'?'sale':'purchase'):PC[c];if(!a.has(x.id))need.add(p);else if(a.get(x.id)!==JSON.stringify(x)){need.add(p);need.add('edit');}}const ids=new Set(b.map(x=>x.id));if([...a.keys()].some(k=>!ids.has(k)))need.add('never');}
 if(JSON.stringify(o.settings)!==JSON.stringify(n.settings))need.add('settings');return need;}
function merge(srv,mine){const out=JSON.parse(JSON.stringify(srv));for(const c of COLS){const m=new Map((out[c]||[]).map(x=>[x.id,x]));for(const x of mine[c]||[]){const y=m.get(x.id);if(!y||(x.upd||0)>(y.upd||0))m.set(x.id,x);}out[c]=[...m.values()];}
 for(const c of ['invoices','vouchers','expenses','journal']){const seen=new Map();out[c].sort((a,b)=>(a.upd||0)-(b.upd||0));for(const x of out[c]){if(seen.has(x.no)){x.no=nextNo(out,String(x.no).split('-')[0]);x.upd=Date.now();}seen.set(x.no,1);}}
 const k=new Set(out.audit.map(a=>a.date+a.action+a.ref));out.audit=[...out.audit,...(mine.audit||[]).filter(a=>!k.has(a.date+a.action+a.ref))].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,500);
 if((mine.settings.upd||0)>(out.settings.upd||0))out.settings=mine.settings;return out;}
function migrate(o){if(!o)return blank();if(o.ver>=3){for(const c of COLS)o[c]=o[c]||[];o.audit=o.audit||[];if(!o.warehouses.some(w=>w.id==='main'))o.warehouses.unshift({id:'main',name:'المخزن الرئيسي',upd:1});for(const a of ACC)if(!o.accounts.some(x=>x.id===a[0]))o.accounts.push({id:a[0],name:a[1],type:a[2]});o.accounts.sort((x,y)=>x.id.localeCompare(y.id));return o;}
 const d=blank();d.settings={...d.settings,...o.settings};d.audit=(o.audit||[]).map(a=>({user:'قديم',...a}));
 const cm=new Map(),sm=new Map(),mv={},pid=x=>String(x),ids=(map,arr,name,need)=>{if(!name)return'';const gen=name==='عميل نقدي'||name==='مورد غير محدد';if(gen&&!need)return'';if(!map.has(name)){const id=uid()+map.size;map.set(name,id);arr.push({id,name,phone:'',open:0,upd:1});}return map.get(name);};
 const invs=(o.invoices||[]).slice().reverse();
 d.invoices=invs.map((x,i)=>{const t=x.type==='sale'?'sale':'purchase',need=(+x.remain||0)>0.005,isS=t==='sale',pidv=ids(isS?cm:sm,isS?d.customers:d.suppliers,x.party,need);
  const items=(x.items||[]).map(it=>({pid:pid(it.id),name:it.name,unit:it.unit,uf:1,qty:+it.qty,price:+it.price}));items.forEach(it=>{mv[it.pid]=(mv[it.pid]||0)+(isS?-1:1)*it.qty;});
  const tot=itemsTotal({items});return{id:pid(x.id)+'_'+i,no:x.no,type:t,date:x.date,time:'',pid:pidv,partyName:x.party,items,paid:Math.min(+x.paid||0,tot),payment:x.payment||'نقداً',note:'',upd:1};});
 d.products=(o.products||[]).map(p=>{let q0=(+p.qty||0)-(mv[pid(p.id)]||0);if(q0<0)q0=0;return{id:pid(p.id),name:p.name,unit:p.unit,units:[],cost0:+p.cost||0,qty0:q0,price:+p.price||0,min:+p.min||0,upd:1};});
 d.expenses=(o.expenses||[]).map((e,i)=>({id:pid(e.id)+'_'+i,no:'EX-'+String(i+1).padStart(5,'0'),name:e.name,amount:+e.amount,date:e.date,time:'',method:'نقداً',note:e.note||'',upd:1}));return d;}
function lockViolation(o,n,lock){if(!lock)return false;for(const c of ['invoices','vouchers','expenses','journal','adj']){const a=new Map((o[c]||[]).map(x=>[x.id,x]));for(const x of n[c]||[]){const y=a.get(x.id);if(!y||JSON.stringify({...y,upd:0})!==JSON.stringify({...x,upd:0})){if(String(x.date)<=lock||(y&&String(y.date)<=lock))return true;}}}return false;}
function aging(R,t,id,asOf){const st=statement(R,t,id),inc=[];let dec=0;for(const r of st){const a=t==='c'?r.d:r.c,b=t==='c'?r.c:r.d;if(a>0)inc.push({date:r.e.date,amt:a});dec+=b;}
 const B={b0:0,b30:0,b60:0,b90:0,credit:0};let last='';for(const i of inc){const take=Math.min(i.amt,dec);dec-=take;const left=r2(i.amt-take);if(left<=0)continue;const days=i.date==='0000-00-00'?9999:Math.floor((Date.parse(asOf)-Date.parse(i.date))/864e5);B[days<=30?'b0':days<=60?'b30':days<=90?'b60':'b90']+=left;}
 B.credit=r2(dec);for(const r of st)last=r.e.date>last?r.e.date:last;return{...B,total:partyBal(R,t,id),last:last==='0000-00-00'?'':last};}
g.Core={extrasTotal,WAL,CASHA,macc,gross,lockViolation,aging,r2,uid,ACC,ROLES,can,DT,blank,rebuild,balances,net,ledger,statement,partyBal,stamp,needPerms,merge,migrate,nextNo,itemsTotal};
if(typeof module!=='undefined')module.exports=g.Core;
})(typeof window!=='undefined'?window:globalThis);

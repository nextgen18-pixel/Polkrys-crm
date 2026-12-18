/* ---------- dane z CRM-ów: wszystko z /api/data panelu ---------- */
AWT.inne='Nieobecność';
ICON.poczta='<path d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="m3 7 9 6 9-6"/>';
ICON.pliki='<path d="M4 5a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/>';
let PREFS={},PRIVL={pk:'full',rtm:'full'},LIM=false,RKO={pk:0,rtm:0};
let IDEAS=[],MYCRM=[],D=null,ME={name:'',login:''},HUB={pk:0,rtm:0},COK={pk:false,rtm:false},OFFERS=false;
let CRMPROJ=[],VIDON=false,MEETS={};let REPS=[],OTH=[],PEOPLE=new Map(),FEED=[],BOARD=[],PRIV=[],CRMBOARD={pk:[],rtm:[]},REKL=[],CLIENTS={pk:[],rtm:[]},CLALL={pk:[],rtm:[]},TASKS=[],NOTIF=[],MYCL=[],PROJ=[],ROUTES=[],GOALS=[],MY=[],REQ=[],CHAT={},UNREAD={},AWAY=[],CHATG=[],STATUSES=[];
let EVS=new Map(),EVBYID=new Map(),DSTAT=new Map(),LATE=new Map(),STC=new Map(),ONLINE=new Map();
const RTM_OFF=100000;
const rid=(co,id)=>id==null?null:co==='rtm'?RTM_OFF+Number(id):Number(id);
const loc=r=>(r=Number(r))>=RTM_OFF?{co:'rtm',id:r-RTM_OFF}:{co:'pk',id:r};
const PAL={pk:['#1f4fbf','#3a6fd8','#24418f','#5b86d6','#0d327f','#4a7fe0','#2c5bb0','#6b95e6','#183c8c','#7aa3ea'],rtm:['#00895a','#0a6b4a','#2a9d6f','#00654a','#33a37a','#007a55','#4cb38a','#0f5c40','#1c8f66','#5fc49a']};
const revive=v=>JSON.parse(JSON.stringify(v??[]),(k,x)=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(x)?new Date(x):x);
const ser=x=>JSON.parse(JSON.stringify(x));
const tmOf=ms=>{const d=new Date(ms);return d.getHours()*60+d.getMinutes()};
const d0=ms=>{const d=new Date(ms);d.setHours(0,0,0,0);return d};
const offOf=ms=>Math.round((d0(ms)-T0)/864e5);
const hmOf=ms=>ms?hm(tmOf(ms)):'';
const shortN=n=>{const p=String(n).split(' ');return p[1]?p[0]+' '+p[1][0]+'.':p[0]};
const ackT=ms=>{const d=d0(ms);const t=hmOf(ms);return same(d,T0)?'dziś '+t:same(d,day(-1))?'wczoraj '+t:dm(d)+' '+t};
const KMAP={joint:'client',meeting:'office',other:'client'};
const RSTAT={new:'new',progress:'prog',closed:'closed'};
// wszystkie osoby z widocznych CRM-ów poza prezesem (bez kont technicznych panelu i kont czekających na zatwierdzenie)
const staff=()=>[...REPS,...OTH.filter(u=>!u.me&&!u.pending&&!u.blocked&&u.id&&u.rk!=='boss'&&!/prezes/i.test(u.role||''))].filter(r=>typeof vis!=='function'||vis(r.co));
const repById=id=>PEOPLE.get(+id)||{id:+id,co:loc(id).co,name:'(konto usunięte)',c:'#8a8f98',reg:'',on:0};
const isRep=r=>!!r&&REPS.includes(r);
const addEv=e=>{const k=e.rep.id+'|'+iso(e.d);if(!EVS.has(k))EVS.set(k,[]);EVS.get(k).push(e);EVBYID.set(e.id,e);if(e.late)LATE.set(e.rep.id,(LATE.get(e.rep.id)||0)+1)};
function extraFor(rep,d){const o=[];
  for(const q of REQ){if(q.rep!==rep.id)continue;
    if(q.status==='accepted'&&q.fin&&same(q.fin.d,d))o.push({id:'R'+q.id,rep,type:'boss',d,t:q.fin.t,client:q.client||KIND[q.kind]});
    else if(q.status==='pending'&&q.mode==='day'&&same(q.d1,d))o.push({id:'R'+q.id,rep,type:'boss',pend:1,d,t:q.t??600,client:q.client||KIND[q.kind]});}
  for(const m of MY)if(m.tag.includes(rep.id)&&same(m.d,d))o.push({id:'M'+m.id,rep,type:'boss',d,t:m.t,client:m.title+(m.client?' · '+m.client:'')});
  return o}
const eventsFor=(r,d)=>awayOn(r,d)?[]:[...(EVS.get(r.id+'|'+iso(d))||[]),...extraFor(r,d)].sort((a,b)=>a.t-b.t);
function findEv(id){return EVBYID.get(id)}

function applyData(J){
  D=J;ME=J.me||ME;T0=new Date();T0.setHours(0,0,0,0);
  REPS=[];OTH=[];PEOPLE=new Map();EVS=new Map();EVBYID=new Map();DSTAT=new Map();LATE=new Map();STC=new Map();
  FEED=[];CRMBOARD={pk:[],rtm:[]};REKL=[];CLIENTS={pk:[],rtm:[]};CLALL={pk:[],rtm:[]};ROUTES=[];REQ=[];AWAY=[];
  const S={};const nowMs=J.now;OFFERS=!!J.cos.pk.snap?.offers;
  const st0=new Set();
  MYCRM=[];IDEAS=[];CRMPROJ=[];MEETS={};VIDON=!!J.video;
  for(const co of ['pk','rtm']){const c=J.cos[co];COK[co]=!!c.ok;if(!c.ok)continue;const s=S[co]=c.snap;HUB[co]=(J.hub&&J.hub[co])||s.hubUserId;
    for(const p of s.sharedProjects||[])if(!HUB[co]||(p.hubIds||[]).includes(HUB[co]))CRMPROJ.push({...p,co,key:co+'|'+p.id});
    for(const i of s.ideas||[])IDEAS.push({...i,co,at:new Date(i.createdAt),pid:/^hp\d+$/.test(i.ref)?+i.ref.slice(2):null,gen:i.ref==='g',rep:rid(co,i.authorId)});
    for(const e of s.events)if(e.type==='meeting'&&!MEETS[co+'|'+e.id])MEETS[co+'|'+e.id]=e;
    for(const e of s.events)if(HUB[co]&&e.userId===HUB[co])MYCRM.push({co,id:e.id,video:!!e.video,room:e.room||'',type:e.type,title:e.title||'',at:new Date(e.at),end:e.end||null,client:e.clientName||'',owner:e.ownerId&&e.ownerId!==HUB[co]?(s.users.find(u=>u.id===e.ownerId)?.name||''):'',mine:e.ownerId===HUB[co],pending:!!e.pending});const HUBS=new Set(s.users.filter(u=>u.hub).map(u=>u.id));HUBS.add(s.hubUserId);
    (s.statuses||[]).forEach(x=>st0.add(x));
    const reg={};s.clients.forEach(x=>{if(x.region){const m=reg[x.ownerId]=reg[x.ownerId]||{};m[x.region]=(m[x.region]||0)+1}});
    let k=0;
    // administrator, który też sprzedaje (ma swoich klientów albo spotkania) i nie jest ukryty w Zespole, liczy się jak handlowiec
    PRIVL[co]=s.privacy||'full';RKO[co]=s.complaintsOpen??s.complaints.filter(k=>k.status!=='closed').length;
    const sells=new Set([...(s.owners||[]),...s.clients.map(x=>x.ownerId),...s.events.filter(e=>e.type==='meeting').map(e=>e.ownerId)]);
    const isSeller=u=>u.role==='sales'||(u.role==='admin'&&!u.hideTeam&&sells.has(u.id));
    for(const u of s.users){if(u.hub)continue;
      const id=rid(co,u.id);const on=ONLINE.has(id)?ONLINE.get(id):(u.lastSeen&&nowMs-u.lastSeen<5*60e3?1:0);
      if(isSeller(u)&&u.status!=='pending'&&u.status!=='blocked'){const rg=reg[u.id]?Object.entries(reg[u.id]).sort((a,b)=>b[1]-a[1])[0][0]:'';
        const r={id,lid:u.id,co,name:u.name,reg:rg,on,seen:u.lastSeen,c:PAL[co][k++%PAL[co].length]};REPS.push(r);PEOPLE.set(id,r)}
      else{const o={id,lid:u.id,co,name:u.name,role:u.roleName,rk:u.role,on,seen:u.lastSeen,pending:u.status==='pending',blocked:u.status==='blocked',c:'#7a828e',reg:''};OTH.push(o);PEOPLE.set(id,o)}}
    OTH.push({co,name:(ME.name||'Dyrektor')+' (konto panelu)',role:'Dyrektor',on:1,me:1});
    s.absences.forEach(a=>AWAY.push({id:a.id,co,rep:rid(co,a.userId),type:AWT[a.type]?a.type:'inne',from:pd(a.from),to:pd(a.to),sub:null,note:a.note||''}));
    s.requests.filter(q=>q.status!=='cancelled').forEach(q=>REQ.push({id:rid(co,q.id),co,lid:q.id,rep:rid(co,q.userId),kind:KIND[q.kind]?q.kind:(KMAP[q.kind]||'client'),mode:q.mode,d1:pd(q.d1),d2:q.d2?pd(q.d2):null,t:q.time?pt(q.time):null,client:q.client||'',note:q.note||'',status:q.status,fin:q.finDay?{d:pd(q.finDay),t:q.finTime?pt(q.finTime):600}:null,msg:q.msg||'',sent:new Date(q.createdAt),meetingId:q.meetingId}));
    const reqMeet=new Set(s.requests.map(q=>q.meetingId).filter(Boolean));
    for(const e of s.events){const r=PEOPLE.get(rid(co,e.userId));if(!isRep(r))continue;
      if(e.type==='meeting'&&(HUBS.has(e.ownerId)||reqMeet.has(e.id)))continue;
      const past=e.at<nowMs;
      addEv({id:`${co}-${e.type}-${e.id}-${r.id}`,rep:r,type:e.type==='meeting'&&e.withHub?'boss':e.type,d:d0(e.at),t:tmOf(e.at),at:e.at,lid:e.clientId,
        client:e.type==='meeting'?(e.clientName||e.title||'Spotkanie')+(e.city?', '+e.city:''):(e.title||'')+(e.clientName?' · '+e.clientName:''),
        title:e.title,note:e.type==='meeting'?(e.note||(e.hasNote?'(spotkanie ma odhaczone punkty)':'')):'',done:e.type==='meeting'&&past,late:!!e.overdue,pend:!!e.pending})}
    for(const rt of s.routes){const r=PEOPLE.get(rid(co,rt.userId));if(!isRep(r))continue;const at=pd(rt.day);
      ROUTES.push({id:rid(co,rt.id),co,rep:r.id,d:at,dep:rt.depart||'',start:rt.start||'',title:rt.title||'Trasa',status:rt.status,shared:!!rt.shared,
        stops:rt.stops.map(x=>[(x.isNew?'🆕 ':'')+x.name+(x.city?', '+x.city:''),x.visitMin||30,x.status==='done'?'dn':x.status==='here'?'here':'',x.status==='here'?hmOf(x.arrivedAt):x.status==='done'?hmOf(x.arrivedAt||x.doneAt):'',!!x.isNew])});
      addEv({id:`${co}-route-${rt.id}`,rep:r,type:'route',d:at,t:pt(rt.depart||'08:00'),client:rt.title||'Trasa',title:rt.title,note:'',done:rt.status==='done',late:false,pend:false,route:rid(co,rt.id)})}
    s.stats.forEach(x=>DSTAT.set(rid(co,x.userId)+'|'+x.day,x));
    const nm=id=>id?PEOPLE.get(rid(co,id)):null;
    CLALL[co]=s.clients.map(x=>{const o=nm(x.ownerId);const ref=x.lastNote||x.createdAt;
      return{anon:!!x.anon,lat:x.lat??null,lng:x.lng??null,created:x.createdAt||0,id:co+x.id,cid:x.id,co,full:x.name+(x.city?', '+x.city:''),name:x.name,city:x.city||'',owner:o||{id:0,co,name:'–',c:'#888',reg:''},bok:nm(x.bokId)?.name||'',stage:x.stage==='lead'?'lead':'client',status:x.status||'',last:ref?Math.max(0,Math.floor((nowMs-ref)/864e5)):999,notes:x.notes||0,region:x.region||'',phone:x.phone||''}}).sort((a,b)=>a.name.localeCompare(b.name,'pl'));CLIENTS[co]=CLALL[co].filter(c=>!c.anon);
    const hAg=ms=>Math.max(0,Math.round((nowMs-ms)/36e5));
    s.feed.forEach(f=>{const r=nm(f.userId);if(!r)return;FEED.push({rep:r.id,at:f.at,h:hAg(f.at),kind:f.kind==='bok'?'Notatka BOK':'Notatka',client:f.clientName+(f.city?', '+f.city:''),cid:f.clientId,co,txt:f.text})});
    s.clients.filter(x=>x.createdAt>nowMs-30*864e5).forEach(x=>{const r=nm(x.ownerId);if(r)FEED.push({rep:r.id,at:x.createdAt,h:hAg(x.createdAt),kind:'Nowy klient',client:x.name+(x.city?', '+x.city:''),cid:x.id,co,txt:x.stage==='lead'?'Dodany jako potencjalny klient.':'Dodany do bazy klientów.'})});
    s.events.filter(e=>PRIVL[co]==='full'&&e.type==='meeting'&&e.userId===e.ownerId&&!HUBS.has(e.ownerId)&&e.at<nowMs&&e.at>nowMs-14*864e5).forEach(e=>{const r=nm(e.ownerId);if(!isRep(r))return;
      FEED.push({rep:r.id,at:e.at,h:hAg(e.at),kind:'Spotkanie',client:(e.clientName||e.title)+(e.city?', '+e.city:''),cid:e.clientId,co,txt:e.note?e.note:e.hasNote?'Odbyte, punkty spotkania odhaczone.':'Bez notatki po spotkaniu.',warn:!e.hasNote})});
    s.complaints.forEach(k=>{const own=nm(k.ownerId);REKL.push({co,id:co+':'+k.id,lid:k.id,num:k.number||('#'+k.id),cid:k.clientId,client:k.clientName||'',d:offOf(k.createdAt),at:k.createdAt,st:RSTAT[k.status]||'new',who:k.assignee||(own?own.name:'–'),own:own?own.id:null,txt:k.description})});
    s.board.filter(n=>!HUBS.has(n.authorId)&&!n.done).slice(0,60).forEach(n=>CRMBOARD[co].push({id:n.id,co,author:n.author||'?',title:n.title||'',body:n.body||'',style:n.style||'sticky',color:n.color||'yellow',pinned:n.pinned,due:n.dueAt?new Date(n.dueAt):null,created:n.createdAt?new Date(n.createdAt):null,assignee:n.assigneeId?(PEOPLE.get(rid(co,n.assigneeId))?.name||''):''}));
  }
  FEED.sort((a,b)=>b.at-a.at);REKL.sort((a,b)=>b.at-a.at);
  STATUSES=[...st0];
  const sto=J.store||{};
  PRIV=revive(sto.priv);MYCL=revive(sto.mycl);PROJ=revive(sto.proj);GOALS=revive(sto.goals);CHATG=sto.chatg||[];PREFS=sto.prefs&&typeof sto.prefs==='object'&&!Array.isArray(sto.prefs)?sto.prefs:{};
  MY=(sto.my||[]).map(v=>({kind:(v.tag||[]).length?'meet':'event',...v,d:pd(v.day),t:v.allDay?null:pt(v.time)}));
  const ht={};for(const co of ['pk','rtm'])if(S[co])S[co].tasks.forEach(t=>ht[co+t.id]=t);
  TASKS=(sto.tasks||[]).map(t=>{const prog={},rep={};for(const w of t.who){const L=loc(w);const h=ht[L.co+(t.map||{})[w]];prog[w]={};if(h){h.items.forEach((it,i)=>{if(it.doneAt)prog[w][i]=new Date(it.doneAt)});if(!h.items.length&&h.doneAt&&h.outcome!=='wont')prog[w][0]=new Date(h.doneAt);rep[w]={o:h.outcome||'',notes:h.notes||[]}}}
    return{...t,items:t.items||[],due:t.due?pd(t.due):null,created:new Date(t.created),prog,rep}});
  const hb={};for(const co of ['pk','rtm'])if(S[co])S[co].board.forEach(n=>hb[co+n.id]=n);
  BOARD=(sto.board||[]).map(n=>{let ack=null;if(n.ack){ack=[];for(const [co,cid] of Object.entries(n.ids||{})){const x=hb[co+cid];if(x)x.acks.forEach(a=>{const r=rid(co,a.userId);if(!ack.some(y=>y[0]===r))ack.push([r,ackT(a.at)])})}}
    return{...n,due:n.due?pd(n.due):null,done:n.done||0,ack}});
  NOTIF=(J.notif||[]).map(n=>{const vr=/\[\[wideo:([a-z0-9-]{10,64})\]\]/.exec(n.txt||'')?.[1]||'';return {id:n.id,at:new Date(n.at),co:n.co,task:n.task,rep:n.rep,txt:vr?n.txt.replace(/\s*\[\[wideo:[a-z0-9-]+\]\]/,''):n.txt,read:n.read,kind:n.kind,room:vr}});
  for(const p of PROJ)for(const g of p.stages)for(const x of g.tasks){const t0=x[3]&&TASKS.find(q=>q.id===x[3]);const r0=t0&&t0.rep[x[1]];x.o=r0?r0.o:'';x.n=r0?r0.notes:[];if(x.o==='wont'&&x[2])x[2]=null}
  for(const p of PROJ)for(const g of p.stages)for(const x of g.tasks)if(x[3]&&!x[2]&&x.o!=='wont'){const t=TASKS.find(q=>q.id===x[3]);if(t&&tDone(t)){const ds=Object.values(t.prog).flatMap(o=>Object.values(o));x[2]=ds.length?new Date(Math.max(...ds)):new Date()}}
  CHAT=Object.fromEntries(Object.entries(CHAT).filter(([k])=>/^\d+$/.test(k)));
  for(const [g,me,t,at] of CHATG)(CHAT[g]=CHAT[g]||[]).push([me,t,ackT(new Date(at).getTime())]);
  if(!st.chat||(typeof st.chat==='number'&&!PEOPLE.has(st.chat)))st.chat=REPS[0]?REPS[0].id:'g_all';
}
function stats(r,from,to){const k=r.id+'|'+from+'|'+to;if(STC.has(k))return STC.get(k);
  let m=0,mp=0,nn=0,noteless=0,notes=0,nc=0,off=0;
  for(const i of range(from,to)){const d=day(i);const ds=DSTAT.get(r.id+'|'+iso(d));if(ds&&i<=0){notes+=ds.notes;nc+=ds.clients+ds.leads;off+=ds.offers}
    for(const e of eventsFor(r,d))if(e.at&&(e.type==='meeting'||e.type==='boss')){if(e.done){m++;if(e.note)nn++;else noteless++}else mp++}}
  const o={m,mp,notes,late:LATE.get(r.id)||0,noteless,nc,off:r.co==='pk'&&OFFERS?off:null,rk:REKL.filter(x=>x.own===r.id&&x.d>=from&&x.d<=to).length};
  STC.set(k,o);return o}

/* poziom udostępniania CRM-ów (ustawia administrator każdego CRM-u): LIM = żaden widoczny CRM nie udostępnia szczegółów */
function limNow(){const cs=['pk','rtm'].filter(c=>COK[c]&&(typeof vis!=='function'||vis(c)));LIM=cs.length>0&&cs.every(c=>PRIVL[c]!=='full');return LIM}
const hiddenViews=()=>{limNow();const cs=['pk','rtm'].filter(c=>COK[c]);const h=LIM?['aktywnosc','raporty']:[];if(cs.length&&cs.every(c=>PRIVL[c]==='general'))h.push('reklamacje');return h};

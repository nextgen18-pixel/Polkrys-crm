/* ---------- panel: komunikacja z serwerem, zapis, logowanie ---------- */
async function api(m,u,b){const o={method:m,headers:{},credentials:'same-origin'};if(b instanceof FormData)o.body=b;else if(b!==undefined){o.headers['Content-Type']='application/json';o.body=JSON.stringify(b)}
  const r=await fetch(u,o);let j={};try{j=await r.json()}catch(e){}
  if(r.status===401&&!/\/api\/(login|setup)/.test(u)){showLogin();throw new Error('Sesja wygasła, zaloguj się ponownie')}
  if(!r.ok)throw new Error(j.error||'Błąd '+r.status);return j}
const save=k=>{const v={priv:PRIV,mycl:MYCL,proj:PROJ,goals:GOALS,chatg:CHATG}[k];return api('PUT','/api/store/'+k,{value:ser(v)}).catch(e=>toast('Nie zapisano: '+e.message))};
let loading=null;
async function reload(fresh){const j=await api('GET','/api/data'+(fresh?'?fresh=1':''));applyData(j);safeRender();return j}
const busyEl=new Set();
const safeRender=()=>{const a=document.activeElement;if(a&&$('#main').contains(a)&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.value)return;render()};
const updAgo=()=>{const t=Math.min(...['pk','rtm'].map(c=>D.cos[c].at||Date.now()));const m=Math.round((Date.now()-t)/6e4);return m<1?'przed chwilą':m+' min temu'};
const crmBanner=()=>['pk','rtm'].filter(c=>!COK[c]).map(c=>`<div class="alert" style="border:1px solid var(--bad);border-radius:10px;padding:10px 12px;margin-bottom:12px">${tag(c)}<span><b>${CO[c]} CRM nie odpowiada.</b> ${esc(D.cos[c].err||'')}. Dane tej firmy są niedostępne do czasu połączenia.</span><button class="btn" data-refresh>Spróbuj ponownie</button></div>`).join('');
const crmUrl=(co,cid)=>{const p=D?.cos?.[co]?.pub;return p?p+(cid?'/?client='+cid:''):''};
const openCrm=(co,cid)=>{const u=crmUrl(co,cid);if(!u)return toast(`Brak adresu ${CO[co]} CRM (${co==='pk'?'POLKRYS':'RTM'}_PUBLIC w .env panelu)`);window.open(u,'_blank','noopener')};
async function loadChatMeta(){const u={};for(const co of ['pk','rtm'])if(COK[co]){try{const l=await api('GET',`/api/crm/${co}/chat/contacts`);l.forEach(c=>{if(c.as)return;const id=rid(co,c.id);ONLINE.set(id,c.online?1:0);const p=PEOPLE.get(id);if(p)p.on=c.online?1:0;if(c.unread)u[id]=c.unread})}catch(e){}}UNREAD=u}
const chatT=ms=>ackT(ms);
async function loadChat(id){const L=loc(id);CHAT[id]=CHAT[id]||[];const j=await api('GET',`/api/crm/${L.co}/chat/${L.id}`);const hub=HUB[L.co];
  CHAT[id]=j.messages.map(m=>[m.from===hub?1:0,m.deleted?'(wiadomość usunięta)':(m.body||(m.file?'📎 '+(m.file.name||'plik'):'')),chatT(m.at)]);
  if(UNREAD[id]){delete UNREAD[id];api('POST',`/api/crm/${L.co}/chat/${L.id}/read`,{}).catch(()=>{})}}
async function chatOpen(id){st.chat=id;if(typeof id==='number'){try{await loadChat(id)}catch(e){toast(e.message)}}render()}

/* ---------- pliki ---------- */
const FILES={panel:null,pk:null,rtm:null};
async function loadFiles(k){try{FILES[k]=k==='panel'?await api('GET','/api/files'):await api('GET',`/api/crm/${k}/files`)}catch(e){FILES[k]={err:e.message}}}
const fsz=b=>b>1048576?(b/1048576).toFixed(1).replace('.',',')+' MB':Math.max(1,Math.round((b||0)/1024))+' kB';
const fIcon=f=>{const x=(f.mime||'')+' '+f.filename.toLowerCase();return /pdf/.test(x)?'📄':/image/.test(x)?'🖼️':/sheet|excel|\.csv|\.xls/.test(x)?'📊':/word|\.docx?/.test(x)?'📝':/zip|rar|7z/.test(x)?'🗜️':'📎'};
const fUrl=(k,id,dl)=>k==='panel'?`/api/files/${id}${dl?'':'?inline=1'}`:`/api/crm/${k}/files/${id}${dl?'?download=1':''}`;
const VISN={all:'wszyscy',me:'tylko administratorzy',custom:'wybrane osoby / role'};
V.pliki=()=>{const k=st.fTab||'panel';const L=FILES[k];
  if(L===null){FILES[k]=[];loadFiles(k).then(()=>{if(location.hash==='#pliki')render()})}
  const tabs=`<div class="ctabs">${[['panel','Moje pliki (panel)','var(--acc)'],['pk','Polkrys CRM','var(--pk)'],['rtm','RTM CRM','var(--rtm)']].map(([x,l,c])=>`<button data-ftab="${x}" class="${k===x?'on':''}"><i style="background:${c}"></i>${l}${Array.isArray(FILES[x])&&FILES[x].length?` <small class="mut">${FILES[x].length}</small>`:''}</button>`).join('')}</div>`;
  const list=Array.isArray(L)?L.filter(f=>!st.q||[f.filename,f.description,f.folder,f.clientName,f.uploadedBy].join(' ').toLowerCase().includes(st.q)):[];
  const folders=k==='panel'?[...new Set(list.map(f=>f.folder||''))].sort((a,b)=>a.localeCompare(b,'pl')):[''];
  const row=f=>`<tr><td><button class="lnk" data-fprev="${k}|${f.id}" style="all:unset;cursor:pointer;display:flex;gap:8px;align-items:center"><span style="font-size:20px">${fIcon(f)}</span><span><b>${esc(f.filename)}</b>${f.description?`<br><small class="mut">${esc(f.description)}</small>`:''}</span></button></td>
    ${k==='panel'?'':`<td>${esc(f.uploadedBy||'')}${f.clientName?`<br><small class="mut">klient: ${esc(f.clientName)}</small>`:''}</td><td><small>${VISN[f.visibility]||''}</small></td>`}
    <td class="r">${fsz(f.size)}</td><td class="r">${new Date(f.createdAt).toLocaleDateString('pl-PL')}</td>
    <td class="r" style="white-space:nowrap"><button class="btn" data-fprev="${k}|${f.id}">Podgląd</button> <a class="btn" href="${fUrl(k,f.id,1)}" download>Pobierz</a> ${k==='panel'||f.uploadedById===HUB[k]?`<button class="btn" data-fdel="${k}|${f.id}" style="color:var(--bad)" aria-label="Usuń">×</button>`:''}</td></tr>`;
  const head=`<tr><th>Plik</th>${k==='panel'?'':'<th>Dodał(a)</th><th>Kto widzi</th>'}<th class="r">Rozmiar</th><th class="r">Dodano</th><th></th></tr>`;
  const up=`<form class="card form" id="fUp" data-k="${k}" style="margin-bottom:16px"><div class="two"><label>Pliki (PDF, Excel, Word, zdjęcia…)<input type="file" id="fIn" multiple required></label>
    ${k==='panel'?`<label>Folder (opcjonalnie)<input id="fFolder" list="fFolders" placeholder="np. Cenniki, Umowy"><datalist id="fFolders">${folders.filter(Boolean).map(x=>`<option value="${esc(x)}">`).join('')}</datalist></label>`
      :`<label>Kto widzi w ${CO[k]} CRM<select id="fVis"><option value="all">Wszyscy użytkownicy ${CO[k]}</option><option value="me">Tylko administratorzy i ja</option></select></label>`}</div>
    <label>Opis (opcjonalnie)<input id="fDesc" placeholder="np. Cennik kartonów 2027"></label><button class="btn pri" style="justify-self:start">Wyślij ${k==='panel'?'do panelu':'do '+CO[k]+' CRM'}</button></form>`;
  const body=L&&L.err?`<p class="mut">Nie udało się wczytać plików: ${esc(L.err)}</p>`:!list.length?`<p class="mut">${L===null||(Array.isArray(L)&&!L.length&&FILES[k]===L&&!L._ok)?'Brak plików.':'Brak plików.'}</p>`
    :k==='panel'?folders.map(fo=>{const l=list.filter(f=>(f.folder||'')===fo);return `${folders.length>1||fo?`<h3 style="margin:16px 0 8px">📁 ${esc(fo||'Bez folderu')} <small class="mut">${l.length}</small></h3>`:''}<div class="tw"><table><thead>${head}</thead><tbody>${l.map(row).join('')}</tbody></table></div>`}).join('')
    :`<div class="tw"><table><thead>${head}</thead><tbody>${list.map(row).join('')}</tbody></table></div>`;
  return `<div class="head"><div><h1>Pliki</h1><p>${k==='panel'?'Twoje pliki w panelu: cenniki, umowy, prezentacje, raporty. Widzisz je tylko Ty.':`Biblioteka plików ${CO[k]} CRM. Widzisz wszystkie pliki (konto panelu ma uprawnienia administratora). Plik wysłany stąd pojawia się w zakładce Pliki w CRM-ie.`}</p></div><button class="btn" data-frefresh="${k}">Odśwież</button></div>${tabs}${up}${body}`};
async function fPrev(k,id){const L=FILES[k]||[];const f=Array.isArray(L)?L.find(x=>x.id===+id):null;
  openDr(`<h2 style="margin-top:6px">${esc(f?f.filename:'Plik')}</h2><p class="mut">Wczytywanie podglądu…</p>`);
  try{const p=await api('GET',k==='panel'?`/api/files/${id}/preview`:`/api/crm/${k}/files/${id}/preview`);
    const src=k==='panel'?`/api/files/${id}?inline=1`:`/api/crm/${k}/files/${id}`;
    const inner=p.kind==='img'?`<img src="${src}" alt="" style="max-width:100%;border-radius:8px;border:1px solid var(--line)">`
      :p.kind==='pdf'?`<iframe src="${src}" title="Podgląd PDF" style="width:100%;height:72vh;border:1px solid var(--line);border-radius:8px;background:#fff"></iframe>`
      :p.kind==='html'?`<iframe sandbox srcdoc="${esc(p.html)}" title="Podgląd" style="width:100%;height:72vh;border:1px solid var(--line);border-radius:8px;background:#fff"></iframe>`
      :`<p class="mut">${esc(p.reason||'Brak podglądu dla tego typu pliku.')}</p>`;
    openDr(`<h2 style="margin-top:6px">${esc(p.name||f?.filename||'Plik')}</h2>${f?.description?`<p class="mut">${esc(f.description)}</p>`:''}<div style="margin:12px 0">${inner}</div><a class="btn pri" href="${fUrl(k,id,1)}" download>Pobierz</a>`);
    $('#dr').classList.add('wide')}
  catch(e){openDr(`<h2 style="margin-top:6px">Podgląd niedostępny</h2><p class="mut">${esc(e.message)}</p><a class="btn" href="${fUrl(k,id,1)}" download>Pobierz plik</a>`)}}

/* ---------- konto ---------- */
function drAcct(){openDr(`<h2 style="margin-top:6px">Moje konto</h2><p class="mut">Login: <b>${esc(ME.login)}</b>. To konto panelu jest niezależne od kont w CRM-ach.</p>
  <form class="form" id="acName"><label>Imię i nazwisko (tak podpisujesz zadania, prośby i ogłoszenia w CRM-ach)<input id="acN" required value="${esc(ME.name)}"></label><button class="btn pri" style="justify-self:start">Zapisz</button></form>
  <h3 style="margin-top:18px">Zmiana hasła</h3><form class="form" id="acPw"><label>Obecne hasło<input type="password" id="acP0" required autocomplete="current-password"></label><label>Nowe hasło (min. 8 znaków)<input type="password" id="acP1" required minlength="8" autocomplete="new-password"></label><button class="btn" style="justify-self:start">Zmień hasło</button></form>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px"><button class="btn" data-thm>Motyw kolorystyczny</button><button class="btn" data-refresh>Odśwież dane z CRM-ów</button><button class="btn" data-logout style="color:var(--bad)">Wyloguj</button></div>`)}

/* ---------- eksport raportu ---------- */
function exportCsv(){const [a,b,lbl]=st.per==='week'?[-6,0,'7dni']:st.per==='month'?[-29,0,'30dni']:[-89,0,'90dni'];
  const rows=[['Firma','Handlowiec','Spotkania odbyte','Umówione (+7 dni)','Bez notatki','Notatki','Nowi klienci','Nowe oferty','Reklamacje','Zaległe']];
  for(const r of reps()){const s=stats(r,a,b);rows.push([CO[r.co],r.name,s.m,s.m+stats(r,1,7).mp,s.noteless,s.notes,s.nc,s.off??'',s.rk,s.late])}
  const csv='﻿'+rows.map(x=>x.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(';')).join('\r\n');
  const a2=document.createElement('a');a2.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a2.download=`raport-sprzedazy-${lbl}-${iso(T0)}.csv`;a2.click();setTimeout(()=>URL.revokeObjectURL(a2.href),2000)}

/* ---------- akcje zapisujące (przechwytują kliknięcia makiety) ---------- */
const busy=async(btn,fn)=>{if(btn){if(btn.disabled)return;btn.disabled=true}try{return await fn()}catch(e){toast(e.message)}finally{if(btn)btn.disabled=false}};
document.addEventListener('click',e=>{
  const t=e.target.closest(MOCKSEL+',[data-ftab],[data-fprev],[data-fdel],[data-frefresh],[data-acct],[data-logout],[data-refresh]');if(!t)return;const d=t.dataset;
  const take=()=>{e.preventDefault();e.stopImmediatePropagation()};
  if(t.tagName==='FORM'){e.stopImmediatePropagation();return}
  if(d.ftab){take();st.fTab=d.ftab;return render()}
  if(d.fprev){take();const [k,id]=d.fprev.split('|');return fPrev(k,id)}
  if(d.frefresh){take();FILES[d.frefresh]=null;return render()}
  if(d.fdel){take();const [k,id]=d.fdel.split('|');if(!confirm('Usunąć ten plik?'))return;return busy(t,async()=>{await api('DELETE',k==='panel'?`/api/files/${id}`:`/api/crm/${k}/files/${id}`);await loadFiles(k);render();toast('Plik usunięty')})}
  if('acct' in d){take();return drAcct()}
  if('logout' in d){take();return api('POST','/api/logout',{}).finally(()=>location.reload())}
  if('refresh' in d){take();return busy(t,async()=>{await reload(true);await loadChatMeta();render();toast('Dane odświeżone')})}
  if(d.task!==undefined&&!d.newtask){take();const x=TASKS.find(q=>q.id===+d.task);if(x)return drTask(x);return toast('Tego zadania nie ma już na liście')}
  if(d.gdel){take();GOALS=GOALS.filter(x=>x.id!==+d.gdel);save('goals');closeDr();render();return toast('Cel usunięty, zniknie też z CRM-u')}
  if(d.myclDel){take();if(!confirm('Usunąć tego klienta z Twojej listy?'))return;MYCL=MYCL.filter(x=>x.id!==+d.myclDel);save('mycl');closeDr();render();return toast('Klient usunięty')}
  if(d.pdel){take();if(!confirm('Usunąć projekt? Zadania już wysłane zostają w CRM-ach.'))return;PROJ=PROJ.filter(x=>x.id!==+d.pdel);st.proj=0;save('proj');render();return toast('Projekt usunięty')}
  if(d.pgoal){take();const [a,b]=d.pgoal.split('|').map(Number);const g=PROJ.find(x=>x.id===a).goals[b];g[1]=g[1]?0:1;save('proj');return render()}
  if(d.ptick){take();const [a,b,k]=d.ptick.split('|').map(Number);const p=PROJ.find(x=>x.id===a);const g=p.stages[b];const x=g.tasks[k];x[2]=x[2]?null:new Date();save('proj');render();
    return toast(x[2]?(sFull(g)?`Etap „${g.name}” zakończony`:'Odhaczone ręcznie'):'Przywrócone')}
  if(d.tdel){take();if(!confirm('Usunąć zadanie? Zniknie z list handlowców w CRM-ach.'))return;return busy(t,async()=>{await api('DELETE','/api/tasks/'+d.tdel);closeDr();await reload(true);toast('Zadanie usunięte z list handlowców')})}
  if(d.remind){take();const [tid,r]=d.remind.split('|').map(Number);const x=TASKS.find(q=>q.id===tid);const L=loc(r);
    return busy(t,async()=>{await api('POST',`/api/crm/${L.co}/chat/${L.id}`,{body:`⏰ Przypominam o zadaniu „${x?.title||''}”${x?.due?' (termin '+dm(x.due)+')':''}. Odhacz punkty na Pulpicie, w karcie „Zadania od ${ME.name}”.`});toast(`Wysłano przypomnienie na czacie do: ${repById(r).name}`)})}
  if(d.takecnt){take();const q=REQ.find(x=>x.id===+d.takecnt);return busy(t,async()=>{await api('POST',`/api/crm/${q.co}/hub/requests/${q.lid}`,{action:'agree'});closeDr();await reload(true);toast(`Termin ustalony: ${fd(q.fin.d)}, ${hm(q.fin.t)}. ${repById(q.rep).name.split(' ')[0]} dostaje potwierdzenie.`)})}
  if(d.cancel){take();const q=REQ.find(x=>x.id===+d.cancel);if(!confirm('Anulować prośbę o termin?'))return;return busy(t,async()=>{await api('POST',`/api/crm/${q.co}/hub/requests/${q.lid}`,{action:'cancel'});closeDr();await reload(true);toast('Prośba anulowana, handlowiec dostaje informację')})}
  if(d.delvisit){take();if(!confirm('Usunąć wizytę? Zniknie też z kalendarzy oznaczonych handlowców.'))return;return busy(t,async()=>{await api('DELETE','/api/visits/'+d.delvisit);closeDr();await reload(true);toast('Wizyta usunięta')})}
  if(d.x){take();if(d.x==='xlsx')return exportCsv();return window.print()}
  if(d.ackrem){take();return busy(t,async()=>{const j=await api('POST',`/api/board/${d.ackrem}/remind`,{});toast(j.sent?`Wysłano przypomnienie push do ${j.sent} ${j.sent===1?'osoby':'osób'}`:'Nikt nie ma włączonych powiadomień push albo wszyscy już potwierdzili')})}
  if(d.tomain){take();const n=PRIV.find(x=>x.id===+d.tomain);PRIV=PRIV.filter(x=>x!==n);save('priv');closeDr();drNote({...n,id:0,tag:'both',who:'Wszyscy',ack:null},0);$('#noteForm').dataset.id='';return toast('Wybierz, gdzie wywiesić, i kliknij „Przypnij”')}
  if(d.done){take();const pv=d.done[0]==='p';
    if(pv){const n=PRIV.find(x=>x.id===+d.done.slice(1));n.done=n.done?0:1;save('priv');closeDr();render();return toast(n.done?'Oznaczono jako zrobione':'Przywrócono')}
    const n=BOARD.find(x=>x.id===+d.done);return busy(t,async()=>{await api('POST',`/api/board/${n.id}/done`,{done:!n.done});closeDr();await reload(true);toast(!n.done?'Oznaczono jako zrobione, znika z tablic w CRM-ach':'Przywrócono')})}
  if(d.del){take();if(!confirm('Usunąć karteczkę?'))return;if(d.del[0]==='p'){PRIV=PRIV.filter(x=>x.id!==+d.del.slice(1));save('priv');closeDr();render();return toast('Karteczka usunięta')}
    return busy(t,async()=>{await api('DELETE','/api/board/'+d.del);closeDr();await reload(true);toast('Karteczka zdjęta z tablic')})}
  if(d.chat){take();const id=/^\d+$/.test(d.chat)?+d.chat:d.chat;return chatOpen(id)}
  if(d.chatTo){take();closeDr();location.hash='czat';return chatOpen(+d.chatTo)}
  if(d.crmGo){take();return openCrm(d.crmGo)}
  if(d.crm){take();const [co,cid]=d.crm.split('|');return openCrm(co,cid)}
  if('bell' in d){take();NOTIF.forEach(n=>n.read=1);api('POST','/api/notif/read',{}).catch(()=>{});return drNotif()}
},true);

document.addEventListener('submit',e=>{
  const f=e.target;const id=f.id;const cls=f.classList;
  const mine=['cin','mcForm','mcNoteF','mcMove','pForm','sForm','gForm','gUpd','tForm','rqForm','vForm','rpForm','noteForm','fUp','acName','acPw','loginF'].includes(id)||cls.contains('ptadd')||cls.contains('pgadd');
  if(!mine)return;e.preventDefault();e.stopImmediatePropagation();const btn=f.querySelector('button:not([type=button])');
  return busy(btn,async()=>{
  if(id==='loginF')return doLogin(f);
  if(id==='cin'){const i=$('#cmsg');const v=i.value.trim();if(!v)return;const c=st.chat;i.value='';
    if(typeof c==='number'){const L=loc(c);(CHAT[c]=CHAT[c]||[]).push([1,v,'teraz']);render();await api('POST',`/api/crm/${L.co}/chat/${L.id}`,{body:v});await loadChat(c);return render()}
    const g=GROUPS.find(x=>x[0]===c);const to=REPS.filter(r=>g[2]==='both'||r.co===g[2]);let ok=0;
    for(const r of to){try{await api('POST',`/api/crm/${r.co}/chat/${r.lid}`,{body:v});ok++}catch(err){}}
    CHATG.push([c,1,v,new Date().toISOString()]);CHATG=CHATG.slice(-300);await save('chatg');(CHAT[c]=CHAT[c]||[]).push([1,v,'teraz']);render();
    return toast(`Wysłano do ${ok} z ${to.length} osób (każdy dostaje wiadomość na swoim czacie w CRM-ie)`)}
  if(cls.contains('ptadd')){const p=PROJ.find(x=>x.id===+f.dataset.p);const g=p.stages[+f.dataset.s];const v=f.querySelector('input').value.trim();if(!v)return;const w=+f.querySelector('select').value;
    const tid=await projTask(p,g,v,w);g.tasks.push([v,w,null,tid]);if(!g.who.includes(w))g.who.push(w);await save('proj');await reload(true);
    return toast(`Zadanie wysłane do ${repById(w).name}: jest w CRM-ie w karcie „Zadania od ${ME.name}”`)}
  if(cls.contains('pgadd')){const p=PROJ.find(x=>x.id===+f.dataset.p);const v=f.querySelector('input').value.trim();if(v){p.goals.push([v,0]);save('proj');render()}return}
  if(id==='mcForm'){const cid=+f.dataset.id;const nx=$('#mcNext').value;const o={name:$('#mcName').value.trim(),city:$('#mcCity').value.trim(),co:$('#mcCo').value,person:$('#mcPerson').value.trim(),phone:$('#mcPhone').value.trim(),email:$('#mcEmail').value.trim(),next:nx?pd(nx):null};
    if(cid){Object.assign(MYCL.find(x=>x.id===cid),o);drMyCl(MYCL.find(x=>x.id===cid))}else{const n=$('#mcNote').value.trim();MYCL.unshift({id:Math.max(0,...MYCL.map(x=>x.id))+1,...o,notes:n?[[new Date(),n]]:[]});closeDr()}
    st.clTab='my';await save('mycl');render();return toast(cid?'Zapisano':'Klient dodany. Widzisz go tylko Ty.')}
  if(id==='mcNoteF'){const c=MYCL.find(x=>x.id===+f.dataset.id);const v=$('#mcN').value.trim();if(!v)return;c.notes.unshift([new Date(),v]);await save('mycl');drMyCl(c);render();return}
  if(id==='mcMove'){const c=MYCL.find(x=>x.id===+f.dataset.id);const r=repById(+$('#mcTo').value);
    await api('POST',`/api/mycl/${c.id}/move`,{rep:r.id});closeDr();await reload(true);
    return toast(`${c.name} jest teraz w ${CO[r.co]} CRM jako potencjalny klient. Opiekun: ${r.name}.`)}
  if(id==='pForm'){const pid=Math.max(0,...PROJ.map(x=>x.id))+1;const ln=x=>$(x).value.split('\n').map(y=>y.trim()).filter(Boolean);const end=pd($('#pEnd').value);const n=ln('#pStages');
    PROJ.unshift({id:pid,name:$('#pName').value.trim(),goal:$('#pGoal').value.trim(),co:$('#pCo').value,end,goals:ln('#pGoals').map(x=>[x,0]),note:$('#pNote').value.trim(),stages:n.map((x,i)=>({name:x,who:[],due:new Date(T0.getTime()+(end-T0)*(i+1)/n.length),tasks:[]}))});
    st.proj=pid;await save('proj');closeDr();if(location.hash!=='#projekty')location.hash='projekty';else render();return toast('Projekt utworzony. Teraz przypisz ludzi i zadania do etapów.')}
  if(id==='sForm'){const p=PROJ.find(x=>x.id===+f.dataset.p);const who=[...document.querySelectorAll('input[name=sWho]:checked')].map(x=>+x.value);if(!who.length)return toast('Zaznacz przynajmniej jedną osobę');
    const g={name:$('#sName').value.trim(),desc:$('#sDesc').value.trim(),who,due:pd($('#sDue').value),tasks:[]};p.stages.push(g);
    for(const x of $('#sTasks').value.split('\n').map(x=>x.trim()).filter(Boolean)){const tid=await projTask(p,g,x,who[0]).catch(err=>{toast(err.message);return null});g.tasks.push([x,who[0],null,tid])}
    await save('proj');closeDr();await reload(true);return toast(g.tasks.length?'Etap dodany, zadania wysłane do CRM-u':'Etap dodany')}
  if(id==='gForm'){const w=$('#gWho').value;const met=$('#gMet').value;const co=w.startsWith('u:')?repById(+w.slice(2)).co:w;if(met==='off'&&(co==='rtm'||!OFFERS))return toast('RTM CRM nie ma modułu ofert. Wybierz inny miernik.');
    const dv=$('#gDue').value;GOALS.push({id:Math.max(0,...GOALS.map(x=>x.id))+1,scope:w.startsWith('u:')?'user':w,rep:w.startsWith('u:')?+w.slice(2):null,title:$('#gTitle').value.trim(),metric:met,target:+$('#gT').value,cur:0,per:$('#gPer').value,due:dv?pd(dv):null});
    await save('goals');closeDr();if(location.hash!=='#cele')location.hash='cele';else render();return toast(w.startsWith('u:')?`Cel wysłany: ${repById(+w.slice(2)).name} widzi go na Pulpicie w CRM-ie.`:`Cel zespołu ${CO[w]} widoczny u wszystkich handlowców ${CO[w]}.`)}
  if(id==='gUpd'){const g=GOALS.find(x=>x.id===+f.dataset.id);g.cur=+$('#gCur').value;await save('goals');closeDr();render();return toast('Postęp zapisany')}
  if(id==='tForm'){const who=[...document.querySelectorAll('input[name=tWho]:checked')].map(x=>+x.value);if(!who.length)return toast('Zaznacz przynajmniej jedną osobę');
    if($('#tNew').value.trim())TI.push($('#tNew').value.trim());const dv=$('#tDue').value;
    const j=await api('POST','/api/tasks',{title:$('#tTitle').value.trim(),body:$('#tBody').value.trim(),who,due:dv||null,client:$('#tCl').value.trim(),hi:$('#tHi').checked,items:[...TI],not:$('#tNot').value});
    closeDr();st.tf='open';await reload(true);if(location.hash!=='#zadania')location.hash='zadania';
    if(j.errors&&j.errors.length)return toast(`Wysłano do ${j.task.who.length} z ${who.length} osób. Błąd: ${j.errors[0]}`);
    return toast(`Wysłano do ${who.length===1?repById(who[0]).name:who.length+' osób'}: ${TI.length?'lista '+TI.length+' punktów':'zadanie'} jest w ich CRM-ie + powiadomienie push.`)}
  if(id==='rqForm'){const r=repById(+$('#rqRep').value);const range=document.querySelector('input[name=rqMode]:checked').value==='range';
    const d1=$('#rqD1').value,d2=range?$('#rqD2').value:null;if(range&&d2<d1)return toast('Data „Do” jest wcześniejsza niż „Od”');
    if(!range&&awayOn(r,pd(d1)))return toast(`${r.name.split(' ')[0]} jest niedostępny(a): ${awLbl(awayOn(r,pd(d1)))}. Wybierz inny dzień.`);
    const sel=$('#rqCl');const manual=sel.value==='_';const client=manual?$('#rqClM').value.trim():sel.value?sel.selectedOptions[0].textContent:'';
    await api('POST',`/api/crm/${r.co}/hub/requests`,{userId:r.lid,kind:$('#rqKind').value,mode:range?'range':'day',d1,d2,time:range?null:$('#rqT').value,client,clientId:!manual&&sel.value?+sel.value:null,note:$('#rqNote').value.trim()});
    closeDr();await reload(true);return toast(`Wysłano do: ${r.name}. Dostaje powiadomienie push i kartę „Do akceptacji” na Pulpicie w ${CO[r.co]} CRM.`)}
  if(id==='vForm'){const tags=[...document.querySelectorAll('input[name=vTag]:checked')].map(x=>+x.value);
    await api('POST','/api/visits',{day:$('#vD').value,time:$('#vT').value,title:$('#vTitle').value.trim(),client:$('#vCl').value.trim(),tag:tags,note:$('#vNote').value.trim()});
    closeDr();await reload(true);return toast(tags.length?`Zapisano. ${tags.length} ${tags.length===1?'handlowiec dostaje':'handlowców dostaje'} zaproszenie w swoim CRM-ie.`:'Zapisano w Twoim kalendarzu')}
  if(id==='rpForm'){closeDr();return toast('Handlowiec odpowiada w swoim CRM-ie, na Pulpicie w karcie „Do akceptacji”.')}
  if(id==='noteForm'&&f.dataset.pv){const nid=+f.dataset.id;const dv=$('#nDue').value;const o={title:$('#nTitle').value.trim(),body:$('#nBody').value.trim(),color:$('#nColor').value,due:dv?new Date(dv+'T12:00'):null};
    if(nid)Object.assign(PRIV.find(x=>x.id===nid),o);else PRIV.unshift({id:Math.max(900,...PRIV.map(x=>x.id))+1,done:0,...o});await save('priv');closeDr();render();return toast('Przyklejone na Twojej tablicy prywatnej')}
  if(id==='noteForm'){const nid=+f.dataset.id;const o={id:nid||undefined,tag:$('#nTag').value,title:$('#nTitle').value.trim(),body:$('#nBody').value.trim(),who:$('#nWho').value,color:$('#nColor').value,due:$('#nDue').value||null,ack:$('#nAck').checked};
    const j=await api('POST','/api/board',o);closeDr();await reload(true);
    if(o.ack&&!nid)return toast(`Ogłoszenie wysłane do ${ackAud({...j.note,ack:[]}).length} osób. Każdy musi potwierdzić przeczytanie.`);
    return toast(o.tag==='both'?'Przypięto w panelu oraz w Polkrys i RTM':'Przypięto w panelu oraz w '+CO[o.tag]+' CRM')}
  if(id==='fUp'){const k=f.dataset.k;const fl=$('#fIn').files;if(!fl.length)return;const fd2=new FormData();for(const x of fl)fd2.append('files',x);fd2.append('description',$('#fDesc').value.trim());
    if(k==='panel')fd2.append('folder',$('#fFolder').value.trim());else fd2.append('visibility',$('#fVis').value);
    toast('Wysyłanie…');await api('POST',k==='panel'?'/api/files':`/api/crm/${k}/files`,fd2);await loadFiles(k);render();return toast(`Wysłano ${fl.length} ${fl.length===1?'plik':'plików'}`)}
  if(id==='acName'){const n=$('#acN').value.trim();await api('PATCH','/api/me',{name:n});ME.name=n;D.me.name=n;closeDr();render();return toast('Zapisano. Nowe podpisy pojawią się w CRM-ach.')}
  if(id==='acPw'){await api('POST','/api/me/password',{current:$('#acP0').value,password:$('#acP1').value});closeDr();return toast('Hasło zmienione')}
  });
},true);
async function projTask(p,g,text,w){const j=await api('POST','/api/tasks',{title:`Projekt: ${p.name} · ${text}`,body:`Etap: ${g.name}${g.desc?'\n'+g.desc:''}`,who:[w],due:g.due?iso(g.due):null,items:[],not:'end'});return j.task.id}
let pnT=null;document.addEventListener('input',e=>{if(e.target.dataset.pnote){clearTimeout(pnT);pnT=setTimeout(()=>save('proj'),800)}});

/* ---------- logowanie ---------- */
function showLogin(setup){D=null;document.body.classList.add('onstart');
  $('#start').innerHTML=`<div class="sw" style="max-width:420px"><div class="sl">${lg('pk',isDark())}<i></i>${lg('rtm',isDark())}</div>
  <h1>${setup?'Pierwsze uruchomienie':'Panel centralny'}</h1><p class="mut" style="margin:0 0 14px">${setup?'Załóż konto dyrektora. To jedyne konto panelu.':'Zaloguj się do panelu dyrektora sprzedaży.'}</p>
  <form class="form card" id="loginF" data-setup="${setup?1:''}">${setup?'<label>Imię i nazwisko<input id="lgName" required autocomplete="name"></label>':''}
  <label>Login<input id="lgLogin" required autocomplete="username" autocapitalize="off"></label><label>Hasło${setup?' (min. 8 znaków)':''}<input type="password" id="lgPass" required ${setup?'minlength="8" autocomplete="new-password"':'autocomplete="current-password"'}></label>
  <button class="btn pri">${setup?'Załóż konto i wejdź':'Zaloguj'}</button></form></div>`;$('#lgLogin')?.focus()}
async function doLogin(f){const b={login:$('#lgLogin').value.trim(),password:$('#lgPass').value};
  if(f.dataset.setup)await api('POST','/api/setup',{...b,name:$('#lgName').value.trim()});else await api('POST','/api/login',b);
  await boot()}
async function boot(){const s=await api('GET','/api/status');
  if(!s.user)return showLogin(s.setup);
  $('#start').innerHTML='<div class="sw"><p class="mut">Wczytywanie danych z Polkrys CRM i RTM CRM…</p></div>';document.body.classList.add('onstart');
  await reload();loadChatMeta().then(()=>safeRender());
  if(!location.hash)location.hash='start';render()}
boot().catch(e=>{$('#start').innerHTML=`<div class="sw"><h1>Nie udało się uruchomić panelu</h1><p class="mut">${esc(e.message)}</p><button class="btn" onclick="location.reload()">Spróbuj ponownie</button></div>`;document.body.classList.add('onstart')});
setInterval(()=>{if(D&&!document.hidden)reload().then(()=>loadChatMeta()).then(()=>safeRender()).catch(()=>{})},60e3);
setInterval(()=>{if(D&&!document.hidden&&location.hash==='#czat'&&typeof st.chat==='number')loadChat(st.chat).then(()=>safeRender()).catch(()=>{})},8e3);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&D)reload().catch(()=>{})});
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});

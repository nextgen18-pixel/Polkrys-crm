/* ---------- panel: komunikacja z serwerem, zapis, logowanie ---------- */
async function api(m,u,b){const o={method:m,headers:{},credentials:'same-origin'};if(b instanceof FormData)o.body=b;else if(b!==undefined){o.headers['Content-Type']='application/json';o.body=JSON.stringify(b)}
  const r=await fetch(u,o);let j={};try{j=await r.json()}catch(e){}
  if(r.status===401&&!/\/api\/(login|setup)/.test(u)){showLogin();throw new Error('Sesja wygasła, zaloguj się ponownie')}
  if(!r.ok)throw new Error(j.error||'Błąd '+r.status);return j}
const save=k=>{const v={priv:PRIV,mycl:MYCL,proj:PROJ,goals:GOALS,chatg:CHATG,prefs:PREFS}[k];return api('PUT','/api/store/'+k,{value:ser(v)}).catch(e=>toast('Nie zapisano: '+e.message))};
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
  CHAT[id]=j.messages.map(m=>{const vr=!m.deleted&&/\[\[wideo:([a-z0-9-]{10,64})\]\]/.exec(m.body||'')?.[1];return [m.from===hub?1:0,m.deleted?'(wiadomość usunięta)':vr?'📹 Wideorozmowa':(m.body||(m.file?'📎 '+(m.file.name||'plik'):'')),chatT(m.at),vr||'']});
  if(UNREAD[id]){delete UNREAD[id];api('POST',`/api/crm/${L.co}/chat/${L.id}/read`,{}).catch(()=>{})}}
async function chatOpen(id){st.chat=id;if(typeof id==='number'){try{await loadChat(id)}catch(e){toast(e.message)}}render()}

/* ---------- pliki ---------- */
// Moje pliki (prywatne) · Udostępnione mi (od osób z panelu i z obu CRM-ów, „NOWY” do otwarcia) · Wspólne (pliki etapów projektów) · Polkrys CRM · RTM CRM
const FILES={panel:null,pk:null,rtm:null};let FNEW=0,FPPL=null;
async function loadFiles(k){try{FILES[k]=k==='panel'?await api('GET','/api/files'):await api('GET',`/api/crm/${k}/files`)}catch(e){FILES[k]={err:e.message}}}
async function fNewRefresh(){try{const j=await api('GET','/api/files/unseen');if(j.count!==FNEW){FNEW=j.count;if(typeof render==='function'&&location.hash!=='#pliki')render()}}catch(e){}}
setTimeout(fNewRefresh,4000);setInterval(fNewRefresh,60000);
const fsz=b=>b>1048576?(b/1048576).toFixed(1).replace('.',',')+' MB':Math.max(1,Math.round((b||0)/1024))+' kB';
const fIcon=f=>{const x=(f.mime||'')+' '+f.filename.toLowerCase();return /pdf/.test(x)?'📄':/image/.test(x)?'🖼️':/sheet|excel|\.csv|\.xls/.test(x)?'📊':/word|\.docx?/.test(x)?'📝':/zip|rar|7z/.test(x)?'🗜️':'📎'};
const fUrl=(k,id,dl)=>k==='panel'?`/api/files/${id}${dl?'':'?inline=1'}`:`/api/crm/${k}/files/${id}${dl?'?download=1':''}`;
const VISN={all:'wszyscy w firmie',me:'tylko autor',custom:'wybrane osoby'};
const fShared=()=>[...(Array.isArray(FILES.panel)?FILES.panel.filter(f=>!f.mine&&f.sharedBy).map(f=>({...f,k:'panel'})):[]),
  ...['pk','rtm'].flatMap(co=>Array.isArray(FILES[co])?FILES[co].filter(f=>!f.mine&&f.sharedBy&&f.visibility!=='all').map(f=>({...f,k:co})):[])]
  .sort((a,b)=>(b.isNew-a.isNew)||((b.sharedAt||b.createdAt)-(a.sharedAt||a.createdAt)));
V.pliki=()=>{const k=st.fTab||'panel';
  const need=k==='shared'?['panel','pk','rtm']:k==='common'?['panel']:[k];
  need.forEach(x=>{if(FILES[x]===null){FILES[x]=[];loadFiles(x).then(()=>{if(location.hash==='#pliki')render()})}});
  const sh=fShared();const nNew=sh.filter(f=>f.isNew).length;
  if(Array.isArray(FILES.pk)&&Array.isArray(FILES.rtm)&&Array.isArray(FILES.panel))FNEW=nNew;
  const P=Array.isArray(FILES.panel)?FILES.panel:[];
  const cnt={panel:P.filter(f=>f.mine).length,shared:nNew||sh.length,common:P.filter(f=>f.common).length,pk:Array.isArray(FILES.pk)?FILES.pk.length:0,rtm:Array.isArray(FILES.rtm)?FILES.rtm.length:0};
  const tabs=`<div class="ctabs">${[['panel','📁 Moje pliki','var(--acc)'],['shared','📨 Udostępnione mi','#e8590c'],['common','🗂 Wspólne (projekty)','var(--mut,#8a8f98)'],['pk','Polkrys CRM','var(--pk)'],['rtm','RTM CRM','var(--rtm)']].map(([x,l,c])=>`<button data-ftab="${x}" class="${k===x?'on':''}"><i style="background:${c}"></i>${l}${cnt[x]?` <small class="${x==='shared'&&nNew?'fbadge':'mut'}">${cnt[x]}</small>`:''}</button>`).join('')}</div>`;
  const src=k==='shared'?sh:k==='panel'?P.filter(f=>f.mine).map(f=>({...f,k:'panel'})):k==='common'?P.filter(f=>f.common).map(f=>({...f,k:'panel'})):Array.isArray(FILES[k])?FILES[k].map(f=>({...f,k})):[];
  const err=['panel','pk','rtm'].filter(x=>need.includes(x)&&FILES[x]&&FILES[x].err).map(x=>`<p class="mut">${x==='panel'?'Panel':CO[x]+' CRM'}: nie udało się wczytać plików (${esc(FILES[x].err)})</p>`).join('');
  const list=src.filter(f=>!st.q||[f.filename,f.description,f.folder,f.clientName,f.uploadedBy,f.sharedBy,f.origin].join(' ').toLowerCase().includes(st.q));
  const who=f=>f.k!=='panel'?`<span class="tg ${f.k}">${CO[f.k]}</span>`:'';
  const acts=f=>{const key=`${f.k}|${f.id}`;const base=`<button class="btn" data-fprev="${key}">Podgląd</button> <a class="btn" href="${fUrl(f.k,f.id,1)}" download data-fopen="${key}">Pobierz</a>`;
    if(k==='shared')return `${base} <button class="btn pri" data-fcopy="${key}">📥 Zapisz u siebie</button> <button class="btn" data-fhide="${key}">Ukryj</button>`;
    if(f.k==='panel'&&f.mine)return `${base} <button class="btn" data-fshare="${f.id}">👥 Udostępnij</button> <button class="btn" data-fdel="${key}" style="color:var(--bad)" aria-label="Usuń">×</button>`;
    if(f.k==='panel')return `${base} <button class="btn" data-fdel="${key}" style="color:var(--bad)" aria-label="Usuń">×</button>`;
    return `${base}${f.mine||f.uploadedById===HUB[f.k]?` <button class="btn" data-fdel="${key}" style="color:var(--bad)" aria-label="Usuń">×</button>`:''}`};
  const row=f=>`<tr class="${f.isNew?'fnewr':''}"><td><button class="lnk" data-fprev="${f.k}|${f.id}" style="all:unset;cursor:pointer;display:flex;gap:8px;align-items:center"><span style="font-size:17.5px">${fIcon(f)}</span><span>${f.isNew?'<em class="fnewb">NOWY</em> ':''}<b>${esc(f.filename)}</b>${f.description?`<br><small class="mut">${esc(f.description)}</small>`:''}${f.origin?`<br><small class="fsh">↪ ${esc(f.origin)}</small>`:''}${f.sharedWith&&f.sharedWith.length?`<br><small class="mut">👥 udostępniono: ${esc(f.sharedWith.join(', '))}</small>`:''}</span></button></td>
    ${k==='shared'?`<td><span class="fsh">📨 od <b>${esc(f.sharedBy)}</b></span> ${who(f)}${f.sharedAt?`<br><small class="mut">${new Date(f.sharedAt).toLocaleString('pl-PL',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'})}</small>`:''}</td>`:k==='pk'||k==='rtm'?`<td>${f.mine?'Ty':esc(f.uploadedBy||'')}${f.clientName?`<br><small class="mut">klient: ${esc(f.clientName)}</small>`:''}</td><td><small>${VISN[f.visibility]||''}</small></td>`:''}
    <td class="r">${fsz(f.size)}</td><td class="r">${new Date(f.createdAt).toLocaleDateString('pl-PL')}</td>
    <td class="r" style="white-space:nowrap">${acts(f)}</td></tr>`;
  const head=`<tr><th>Plik</th>${k==='shared'?'<th>Od kogo</th>':k==='pk'||k==='rtm'?'<th>Dodał(a)</th><th>Kto widzi</th>':''}<th class="r">Rozmiar</th><th class="r">Dodano</th><th></th></tr>`;
  const folders=k==='panel'?[...new Set(list.map(f=>f.folder||''))].sort((a,b)=>a.localeCompare(b,'pl')):[''];
  const up=k==='shared'||k==='common'?'':`<form class="card form" id="fUp" data-k="${k}" style="margin-bottom:16px"><div class="two"><label>Pliki (PDF, Excel, Word, zdjęcia…)<input type="file" id="fIn" multiple required></label>
    ${k==='panel'?`<label>Folder (opcjonalnie)<input id="fFolder" list="fFolders" placeholder="np. Cenniki, Umowy"><datalist id="fFolders">${folders.filter(Boolean).map(x=>`<option value="${esc(x)}">`).join('')}</datalist></label>`
      :`<label>Kto widzi w ${CO[k]} CRM<select id="fVis"><option value="all">Wszyscy użytkownicy ${CO[k]}</option><option value="me">Tylko ja</option></select></label>`}</div>
    <label>Opis (opcjonalnie)<input id="fDesc" placeholder="np. Cennik kartonów 2027"></label><button class="btn pri" style="justify-self:start">${k==='panel'?'Dodaj do moich plików':'Wyślij do '+CO[k]+' CRM'}</button></form>`;
  const tbl=l=>`<div class="tw"><table><thead>${head}</thead><tbody>${l.map(row).join('')}</tbody></table></div>`;
  const body=!list.length?`<p class="mut">${{panel:'Nie masz jeszcze własnych plików.',shared:'Nikt Ci jeszcze nic nie udostępnił.',common:'Brak wspólnych plików.'}[k]||'Brak plików.'}</p>`
    :k==='panel'?folders.map(fo=>{const l=list.filter(f=>(f.folder||'')===fo);return `${folders.length>1||fo?`<h3 style="margin:16px 0 8px">📁 ${esc(fo||'Bez folderu')} <small class="mut">${l.length}</small></h3>`:''}${tbl(l)}`}).join(''):tbl(list);
  const desc={panel:'Twoje pliki: cenniki, umowy, prezentacje. Widzisz je tylko Ty. „👥 Udostępnij” wysyła plik osobom z panelu, z Polkrys i z RTM. Trafia do ich zakładki „Udostępnione mi” jako NOWY.',
    shared:'Pliki, które ktoś Ci udostępnił: osoby z panelu i z obu CRM-ów. „NOWY” znika po otwarciu. „📥 Zapisz u siebie” przenosi kopię do Twoich plików.',
    common:'Pliki etapów projektów, wspólne dla wszystkich osób panelu.'}[k]||`Pliki ${CO[k]} CRM, które możesz zobaczyć: dla wszystkich, Twoje i udostępnione Tobie. Prywatnych plików handlowców nie widać. Plik wysłany stąd pojawia się w zakładce Pliki w CRM-ie.`;
  return `<div class="head"><div><h1>Pliki</h1><p>${desc}</p></div><button class="btn" data-frefresh="${k}">Odśwież</button></div>${tabs}${err}${up}${body}`};
async function fPrev(k,id){const L=FILES[k]||[];const f=Array.isArray(L)?L.find(x=>x.id===+id):null;fMarkSeen(k,id);
  openDr(`<h2 style="margin-top:6px">${esc(f?f.filename:'Plik')}</h2><p class="mut">Wczytywanie podglądu…</p>`);
  try{const p=await api('GET',k==='panel'?`/api/files/${id}/preview`:`/api/crm/${k}/files/${id}/preview`);
    const src=k==='panel'?`/api/files/${id}?inline=1`:`/api/crm/${k}/files/${id}`;
    const inner=p.kind==='img'?`<img src="${src}" alt="" style="max-width:100%;border-radius:8px;border:1px solid var(--line)">`
      :p.kind==='pdf'?`<iframe src="${src}" title="Podgląd PDF" style="width:100%;height:72vh;border:1px solid var(--line);border-radius:8px;background:#fff"></iframe>`
      :p.kind==='html'?`<iframe sandbox srcdoc="${esc(p.html)}" title="Podgląd" style="width:100%;height:72vh;border:1px solid var(--line);border-radius:8px;background:#fff"></iframe>`
      :`<p class="mut">${esc(p.reason||'Brak podglądu dla tego typu pliku.')}</p>`;
    openDr(`<h2 style="margin-top:6px">${esc(p.name||f?.filename||'Plik')}</h2>${f?.sharedBy&&!f.mine?`<p class="fsh">📨 Udostępnione od <b>${esc(f.sharedBy)}</b></p>`:''}${f?.description?`<p class="mut">${esc(f.description)}</p>`:''}<div style="margin:12px 0">${inner}</div><a class="btn pri" href="${fUrl(k,id,1)}" download>Pobierz</a>`);
    $('#dr').classList.add('wide')}
  catch(e){openDr(`<h2 style="margin-top:6px">Podgląd niedostępny</h2><p class="mut">${esc(e.message)}</p><a class="btn" href="${fUrl(k,id,1)}" download>Pobierz plik</a>`)}}
function fMarkSeen(k,id){const f=Array.isArray(FILES[k])?FILES[k].find(x=>x.id===+id):null;if(!f||!f.isNew)return;f.isNew=false;FNEW=Math.max(0,FNEW-1);
  api('POST',k==='panel'?`/api/files/${id}/seen`:`/api/crm/${k}/files/${id}/seen`,{}).catch(()=>{});setTimeout(()=>{if(location.hash==='#pliki')render()},50)}
async function fShareDr(id){const f=(FILES.panel||[]).find(x=>x.id===+id);if(!f)return;
  if(!FPPL){try{FPPL=await api('GET','/api/files/people')}catch(e){FPPL=[]}}
  const grp=(key,label,ppl)=>ppl.length?`<div class="vgrp"><div class="vgh">${label}</div><div class="checks">${ppl.map(x=>`<label data-vq="${esc(x.name.toLowerCase())}"><input type="checkbox" name="fsP" value="${x.id}" data-co="${key}"> ${esc(x.name)}<small class="mut">${esc(x.role||x.title||'')}</small></label>`).join('')}</div></div>`:'';
  openDr(`<h2 style="margin-top:6px">👥 Udostępnij plik</h2><p class="mut" style="font-size:13px"><b>${esc(f.filename)}</b><br>Wybrane osoby zobaczą plik w „Pliki → Udostępnione mi” jako NOWY, z informacją, że jest od Ciebie. Osoby z CRM-ów dostaną też powiadomienie.</p>
  <form class="form" id="fShareF" data-id="${f.id}"><input id="fsQ" placeholder="Szukaj osoby…">
  ${grp('panel','<span class="tg">Panel</span>',FPPL)}${['pk','rtm'].filter(co=>COK[co]).map(co=>grp(co,tag(co),vPpl(co))).join('')}
  <button class="btn pri" style="justify-self:start">Udostępnij</button></form>`)}
document.addEventListener('input',e=>{if(e.target.id==='fsQ'){const q=e.target.value.toLowerCase();document.querySelectorAll('#fShareF [data-vq]').forEach(l=>{l.style.display=!q||l.dataset.vq.includes(q)?'':'none'})}});
document.addEventListener('submit',e=>{if(e.target.id!=='fShareF')return;e.preventDefault();e.stopImmediatePropagation();const fm=e.target;
  const b={panel:[],pk:[],rtm:[]};fm.querySelectorAll('input[name=fsP]:checked').forEach(c=>{const co=c.dataset.co;b[co].push(co==='panel'?+c.value:loc(+c.value).id)});
  if(!b.panel.length&&!b.pk.length&&!b.rtm.length)return toast('Zaznacz osoby');
  busy(fm.querySelector('button.pri'),async()=>{const j=await api('POST',`/api/files/${fm.dataset.id}/share`,b);closeDr();FILES.panel=null;render();toast(`Udostępniono: ${j.count} ${j.count===1?'osobie':'osobom'}${j.errors&&j.errors.length?' · '+j.errors.join('; '):''}`)})},true);
document.addEventListener('click',e=>{const t=e.target.closest('[data-fshare],[data-fcopy],[data-fhide],[data-fopen]');if(!t)return;const d=t.dataset;
  if(d.fopen){const [k,id]=d.fopen.split('|');return fMarkSeen(k,id)}
  e.preventDefault();e.stopImmediatePropagation();
  if(d.fshare)return fShareDr(d.fshare);
  if(d.fcopy){const [k,id]=d.fcopy.split('|');return busy(t,async()=>{if(k==='panel')await api('POST',`/api/files/${id}/copy`,{});else await api('POST','/api/files/import',{co:k,id:+id});
    FILES.panel=null;FILES[k]=null;st.fTab='panel';render();toast('Zapisano w Twoich plikach')})}
  if(d.fhide){const [k,id]=d.fhide.split('|');return busy(t,async()=>{await api('POST',k==='panel'?`/api/files/${id}/hide`:`/api/crm/${k}/files/${id}/hide`,{});FILES[k]=null;render();toast('Usunięto z „Udostępnione mi”')})}
},true);
(()=>{const s=document.createElement('style');s.textContent=`.fnewb{display:inline-block;background:#e8590c;color:#fff;font-style:normal;font-size:10.5px;font-weight:700;letter-spacing:.4px;padding:3px 6px;border-radius:5px;vertical-align:1px}
tr.fnewr td{background:color-mix(in srgb,#e8590c 7%,transparent)}.fsh{color:var(--acc)}.fbadge{background:#e8590c;color:#fff!important;border-radius:9px;padding:1px 7px;font-weight:700}
#fShareF #fsQ{margin-bottom:6px}`;document.head.appendChild(s)})();

/* ---------- konto ---------- */
const KINDN={dyrektor:'Dyrektor sprzedaży',prezes:'Prezes',zarzad:'Członek zarządu',inne:'Inne'};
const ROLEN={admin:'Administrator panelu',full:'Pełny dostęp',view:'Tylko podgląd'};
const ROLED={admin:'pełny dostęp i zakładanie kont',full:'wysyła zadania, ogłoszenia, prośby o termin, pisze na czacie',view:'widzi wszystko, niczego nie wysyła'};
let USERS=null;
async function loadUsers(){try{USERS=await api('GET','/api/users')}catch(e){USERS={err:e.message}}}
function usersHtml(){if(!ME.admin)return '';if(USERS===null){loadUsers().then(()=>{if($('#acUsersL'))drAcct()});return '<h3 style="margin-top:22px" id="acUsersL">Konta panelu</h3><p class="mut">Wczytywanie…</p>'}
  if(USERS.err)return `<h3 style="margin-top:22px">Konta panelu</h3><p class="mut">${esc(USERS.err)}</p>`;
  const opt=(r)=>Object.entries(ROLEN).map(([k,l])=>`<option value="${k}" ${k===r?'selected':''}>${l}</option>`).join('');
  return `<h3 style="margin-top:22px" id="acUsers">Konta panelu (${USERS.length})</h3><p class="mut" style="margin-top:0">Np. dla prezesa albo członka zarządu. Każda osoba ma własny login, swoje prywatne notatki i „Moich klientów”. Zadania, ogłoszenia i prośby wysłane z jej konta handlowcy widzą podpisane jej imieniem i nazwiskiem.</p>
  <div style="display:grid;gap:8px">${USERS.map(u=>`<div class="card" style="padding:10px 12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap" data-uid="${u.id}"><span style="flex:1;min-width:160px"><b>${esc(u.name)}</b>${u.title?` · ${esc(u.title)}`:''}<br><small class="mut">login: ${esc(u.login)}${u.main?' · konto główne':''}</small></span>
    <select data-ukind title="Rodzaj konta" style="border:1px solid var(--line);border-radius:9px;padding:7px;background:var(--bg);color:var(--ink)">${Object.entries(KINDN).map(([k,l])=>`<option value="${k}" ${k===u.kind?'selected':''}>${l}</option>`).join('')}</select>
    <select data-urole ${u.main||u.id===ME.id?'disabled':''} style="border:1px solid var(--line);border-radius:9px;padding:7px;background:var(--bg);color:var(--ink)">${opt(u.role)}</select>
    <button class="btn" data-upw="${u.id}">Nowe hasło</button>${u.main||u.id===ME.id?'':`<button class="btn" data-udel="${u.id}" style="color:var(--bad)">Usuń</button>`}</div>`).join('')}</div>
  <details style="margin-top:12px"><summary class="btn pri" style="display:inline-flex;align-items:center;list-style:none;cursor:pointer">＋ Nowe konto</summary>
  <form class="form" id="acNew"><div class="two"><label>Imię i nazwisko<input id="nuN" required maxlength="100"></label><label>Stanowisko (opcjonalnie)<input id="nuT" maxlength="80" placeholder="np. Wiceprezes ds. handlowych"></label></div>
  <div class="two"><label>Login<input id="nuL" required minlength="3" maxlength="60" autocomplete="off" placeholder="np. prezes"></label><label>Hasło (min. 8 znaków)<input id="nuP" type="password" required minlength="8" autocomplete="new-password"></label></div>
  <label>Rodzaj konta<select id="nuK">${Object.entries(KINDN).map(([k,l])=>`<option value="${k}" ${k==='prezes'?'selected':''}>${l}</option>`).join('')}</select></label>
  <label>Uprawnienia<select id="nuR">${Object.entries(ROLEN).map(([k,l])=>`<option value="${k}" ${k==='full'?'selected':''}>${l} – ${ROLED[k]}</option>`).join('')}</select></label>
  <button class="btn pri" style="justify-self:start">Załóż konto</button></form></details>`}
let BK=null;
function backupHtml(){if(!ME.admin)return '';if(BK===null){api('GET','/api/admin/backup').then(j=>{BK=j}).catch(()=>{BK={}}).then(()=>{if($('#bkInfo'))$('#bkInfo').textContent=bkTxt()})}
  return `<h3 style="margin-top:22px">Kopia zapasowa panelu</h3><p class="mut" style="margin-top:0"><span id="bkInfo">${bkTxt()}</span> Pobieraj też kopię na swój komputer, np. raz w tygodniu. Plik zawiera wszystkie dane panelu – trzymaj go w bezpiecznym miejscu.</p>
  <form class="form" id="acBk"><label>Twoje hasło do panelu<input type="password" id="bkP" required autocomplete="current-password"></label><label style="display:flex;gap:8px;align-items:center;flex-direction:row"><input type="checkbox" id="bkF" checked style="width:auto">Razem z plikami (zakładka Pliki, załączniki Krisa)</label><button class="btn pri" style="justify-self:start">Pobierz kopię</button></form>`}
const bkTxt=()=>!BK?'Sprawdzam…':BK.last?`Ostatnia codzienna kopia bazy na serwerze: ${BK.last.day.split('-').reverse().join('.')} (przechowywane: ${BK.count}).`:'Na serwerze nie ma jeszcze codziennej kopii bazy.';
function drAcct(){openDr(`<h2 style="margin-top:6px">Moje konto</h2><p class="mut">Login: <b>${esc(ME.login)}</b> · ${esc(ME.kindName||'')} · ${esc(ME.roleName||'')}. To konto panelu jest niezależne od kont w CRM-ach.</p>
  <form class="form" id="acName"><label>Imię i nazwisko (tak podpisujesz zadania, prośby i ogłoszenia w CRM-ach)<input id="acN" required value="${esc(ME.name)}"></label><label>Stanowisko (opcjonalnie)<input id="acT" maxlength="80" value="${esc(ME.title||'')}" placeholder="np. Dyrektor sprzedaży"></label><button class="btn pri" style="justify-self:start">Zapisz</button></form>
  <h3 style="margin-top:18px">Zmiana hasła</h3><form class="form" id="acPw"><label>Obecne hasło<input type="password" id="acP0" required autocomplete="current-password"></label><label>Nowe hasło (min. 8 znaków)<input type="password" id="acP1" required minlength="8" autocomplete="new-password"></label><button class="btn" style="justify-self:start">Zmień hasło</button></form>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px"><button class="btn" data-thm>Motyw kolorystyczny</button><button class="btn" data-refresh>Odśwież dane z CRM-ów</button><button class="btn" data-logout style="color:var(--bad)">Wyloguj</button></div>${backupHtml()}${usersHtml()}`)}

/* ---------- eksport raportu ---------- */
function exportCsv(){if(st.per==='custom'&&(RPT.busy||!RPT.data))return toast('Poczekaj, aż raport za ten zakres się policzy');
  const [a,b,lbl]=st.per==='week'?[-6,0,'7dni']:st.per==='month'?[-29,0,'30dni']:st.per==='custom'?[0,0,`${st.rFrom}_${st.rTo}`]:[-89,0,'90dni'];const stats=perStats;
  const rows=[['Firma','Handlowiec','Spotkania odbyte','Umówione (+7 dni)','Bez notatki','Notatki','Nowi klienci','Nowe oferty','Reklamacje','Zaległe']];
  for(const r of reps()){const s=stats(r,a,b);rows.push([CO[r.co],r.name,s.m,s.m+stats(r,1,7).mp,s.noteless,s.notes,s.nc,s.off??'',s.rk,s.late])}
  const csv='﻿'+rows.map(x=>x.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(';')).join('\r\n');
  const a2=document.createElement('a');a2.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a2.download=st.per==='custom'?`raport-sprzedazy-${lbl}.csv`:`raport-sprzedazy-${lbl}-${iso(T0)}.csv`;a2.click();setTimeout(()=>URL.revokeObjectURL(a2.href),2000)}

/* ---------- akcje zapisujące (przechwytują kliknięcia makiety) ---------- */
const busy=async(btn,fn)=>{if(btn){if(btn.disabled)return;btn.disabled=true}try{return await fn()}catch(e){toast(e.message)}finally{if(btn)btn.disabled=false}};
document.addEventListener('click',e=>{
  const t=e.target.closest(MOCKSEL+',[data-ftab],[data-fprev],[data-fdel],[data-frefresh],[data-acct],[data-logout],[data-refresh],[data-upw],[data-udel]');if(!t)return;const d=t.dataset;
  const take=()=>{e.preventDefault();e.stopImmediatePropagation()};
  if(t.tagName==='FORM'){e.stopImmediatePropagation();return}
  if(d.ftab){take();st.fTab=d.ftab;return render()}
  if(d.fprev){take();const [k,id]=d.fprev.split('|');return fPrev(k,id)}
  if(d.frefresh){take();FILES[d.frefresh]=null;return render()}
  if(d.fdel){take();const [k,id]=d.fdel.split('|');if(!confirm('Usunąć ten plik?'))return;return busy(t,async()=>{await api('DELETE',k==='panel'?`/api/files/${id}`:`/api/crm/${k}/files/${id}`);await loadFiles(k);render();toast('Plik usunięty')})}
  if('acct' in d){take();USERS=null;return drAcct()}
  if(d.upw){take();const u=(USERS||[]).find(x=>x.id===+d.upw);const pw=prompt(`Nowe hasło dla: ${u?.name||''} (min. 8 znaków). Osoba zostanie wylogowana na wszystkich urządzeniach.`);if(!pw)return;
    return busy(t,async()=>{await api('PATCH',`/api/users/${d.upw}`,{password:pw});toast('Hasło zmienione')})}
  if(d.udel){take();const u=(USERS||[]).find(x=>x.id===+d.udel);if(!confirm(`Usunąć konto panelu: ${u?.name||''}? Jego prywatne notatki i „Moi klienci” zostaną usunięci. Wysłane zadania i ogłoszenia zostają.`))return;
    return busy(t,async()=>{await api('DELETE',`/api/users/${d.udel}`);await loadUsers();drAcct();toast('Konto usunięte')})}
  if('logout' in d){take();return api('POST','/api/logout',{}).finally(()=>location.reload())}
  if('refresh' in d){take();return busy(t,async()=>{await reload(true);await loadChatMeta();render();toast('Dane odświeżone')})}
  if(d.task!==undefined&&!d.newtask){take();const x=TASKS.find(q=>q.id===+d.task);if(x)return drTask(x);return toast('Tego zadania nie ma już na liście')}
  if(d.gdel){take();GOALS=GOALS.filter(x=>x.id!==+d.gdel);save('goals');closeDr();render();return toast('Cel usunięty, zniknie też z CRM-u')}
  if(d.myclDel){take();if(!confirm('Usunąć tego klienta z Twojej listy?'))return;MYCL=MYCL.filter(x=>x.id!==+d.myclDel);save('mycl');closeDr();render();return toast('Klient usunięty')}
  if(d.stdel){take();const [a,b]=d.stdel.split('|').map(Number);const p=PROJ.find(x=>x.id===a);if(!p||!confirm(`Usunąć etap „${p.stages[b]?.name||''}”? Zadania już wysłane zostają w CRM-ach.`))return;p.stages.splice(b,1);closeDr();save('proj');render();return toast('Etap usunięty')}
  if(d.pdel){take();if(!confirm('Usunąć projekt? Zadania już wysłane zostają w CRM-ach.'))return;PROJ=PROJ.filter(x=>x.id!==+d.pdel);st.proj=0;save('proj');render();return toast('Projekt usunięty')}
  if(d.pgoal){take();const [a,b]=d.pgoal.split('|').map(Number);const g=PROJ.find(x=>x.id===a).goals[b];g[1]=g[1]?0:1;save('proj');return render()}
  if(d.ptick){take();const [a,b,k]=d.ptick.split('|').map(Number);const p=PROJ.find(x=>x.id===a);const g=p.stages[b];const x=g.tasks[k];x[2]=x[2]?null:new Date();save('proj');render();
    return toast(x[2]?(sFull(g)?`Etap „${g.name}” zakończony`:'Odhaczone ręcznie'):'Przywrócone')}
  if(d.tdel){take();if(!confirm('Usunąć zadanie? Zniknie z list handlowców w CRM-ach.'))return;return busy(t,async()=>{await api('DELETE','/api/tasks/'+d.tdel);closeDr();await reload(true);toast('Zadanie usunięte z list handlowców')})}
  if(d.remind){take();const [tid,r]=d.remind.split('|').map(Number);const x=TASKS.find(q=>q.id===tid);const L=loc(r);
    return busy(t,async()=>{await api('POST',`/api/crm/${L.co}/chat/${L.id}`,{body:`⏰ Przypominam o zadaniu „${x?.title||''}”${x?.due?' (termin '+dm(x.due)+')':''}. Odhacz punkty na Pulpicie, w karcie „Zadania od ${ME.name}”.`});toast(`Wysłano przypomnienie na czacie do: ${repById(r).name}`)})}
  if(d.takecnt){take();const q=REQ.find(x=>x.id===+d.takecnt);return busy(t,async()=>{await api('POST',`/api/crm/${q.co}/hub/requests/${q.lid}`,{action:'agree'});closeDr();await reload(true);toast(`Termin ustalony: ${fd(q.fin.d)}, ${hm(q.fin.t)}. ${repById(q.rep).name.split(' ')[0]} dostaje potwierdzenie.`)})}
  if(d.cancel){take();const q=REQ.find(x=>x.id===+d.cancel);if(!confirm('Anulować prośbę o termin?'))return;return busy(t,async()=>{await api('POST',`/api/crm/${q.co}/hub/requests/${q.lid}`,{action:'cancel'});closeDr();await reload(true);toast('Prośba anulowana, handlowiec dostaje informację')})}
  if(d.delvisit){take();if(!confirm('Usunąć wydarzenie? Jeśli zaprosiłeś handlowców, zniknie też z ich kalendarzy.'))return;return busy(t,async()=>{await api('DELETE','/api/visits/'+d.delvisit);closeDr();await reload(true);toast('Wydarzenie usunięte')})}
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
  const mine=['cin','mcForm','mcNoteF','mcMove','pForm','sForm','pEdit','gForm','gUpd','tForm','rqForm','vForm','rpForm','noteForm','fUp','acName','acPw','acBk','acNew','loginF'].includes(id)||cls.contains('ptadd')||cls.contains('pgadd');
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
  if(id==='pEdit'){const p=PROJ.find(x=>x.id===+f.dataset.p);Object.assign(p,{name:$('#peName').value.trim(),goal:$('#peGoal').value.trim(),end:pd($('#peEnd').value),note:$('#peNote').value.trim()});await save('proj');closeDr();render();return toast('Projekt zapisany')}
  if(id==='sForm'&&f.dataset.s!==undefined){const p=PROJ.find(x=>x.id===+f.dataset.p);const g=p.stages[+f.dataset.s];const who=[...document.querySelectorAll('input[name=sWho]:checked')].map(x=>+x.value);if(!who.length)return toast('Zaznacz przynajmniej jedną osobę');
    Object.assign(g,{name:$('#sName').value.trim(),desc:$('#sDesc').value.trim(),who,due:pd($('#sDue').value)});await save('proj');closeDr();render();return toast('Etap zapisany')}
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
  if(id==='vForm'){const tags=[...document.querySelectorAll('input[name=vTag]:checked')].map(x=>+x.value);const k=$('#vKind').value;
    const cl=$('#vCl').value||(k==='meet'?$('#vClT').value.trim():'');const tIn=$('#vTitle').value.trim();
    let title='';let remind=null;let dur=+$('#vDur').value||60;
    if(k==='meet'){title=tIn||('Spotkanie'+(cl?' – '+cl:''));remind=$('#vRem').value===''?null:+$('#vRem').value}
    else if(k==='event'){title=$('#vETitle').value.trim();if(!title)return toast('Wpisz, co dodać do kalendarza');remind=$('#vRem').value===''?null:+$('#vRem').value}
    else if(k==='rem'){title=$('#vRTitle').value.trim()||'Przypomnienie';remind=0;dur=15}
    else {title=$('#vTText').value.trim();if(!title)return toast('Wpisz treść zadania');remind=$('#vTRem').value===''?null:+$('#vTRem').value;dur=15}
    if(remind!=null)remAsk();
    const vb={kind:k,title,client:cl,place:k==='meet'||k==='event'?$('#vPlace').value.trim():'',day:$('#vD').value,time:$('#vT').value||'10:00',duration:dur,remind,note:$('#vNote').value.trim(),allDay:false};
    if(f.dataset.id){await api('PATCH','/api/visits/'+f.dataset.id,vb);closeDr();await reload(true);return toast('Zapisano zmiany')}
    await api('POST','/api/visits',{...vb,tag:k==='meet'||k==='event'?tags:[]});
    closeDr();await reload(true);return toast(tags.length&&(k==='meet'||k==='event')?`Zapisano. Zaproszenia wysłane: ${tags.length}.`:{meet:'Spotkanie zapisane 🤝',event:'Zapisano w kalendarzu 📅',rem:'Przypomnienie zapisane ⏰',task:'Zadanie zapisane ✓'}[k])}
  if(id==='rpForm'){closeDr();return toast('Handlowiec odpowiada w swoim CRM-ie, na Pulpicie w karcie „Do akceptacji”.')}
  if(id==='noteForm'&&f.dataset.pv){const nid=+f.dataset.id;const dv=$('#nDue').value;const o={title:$('#nTitle').value.trim(),body:$('#nBody').value.trim(),color:$('#nColor').value,style:$('#nStyle').value,due:dv?new Date(dv+'T12:00'):null};
    if(nid)Object.assign(PRIV.find(x=>x.id===nid),o);else PRIV.unshift({id:Math.max(900,...PRIV.map(x=>x.id))+1,done:0,...o});await save('priv');closeDr();render();return toast('Przyklejone na Twojej tablicy prywatnej')}
  if(id==='noteForm'){const nid=+f.dataset.id;const o={id:nid||undefined,tag:$('#nTag').value,title:$('#nTitle').value.trim(),body:$('#nBody').value.trim(),who:$('#nWho').value,color:$('#nColor').value,style:$('#nStyle').value,due:$('#nDue').value||null,ack:$('#nAck').checked};
    const j=await api('POST','/api/board',o);closeDr();await reload(true);
    if(o.ack&&!nid)return toast(`Ogłoszenie wysłane do ${ackAud({...j.note,ack:[]}).length} osób. Każdy musi potwierdzić przeczytanie.`);
    return toast(o.tag==='both'?'Przypięto w panelu oraz w Polkrys i RTM':'Przypięto w panelu oraz w '+CO[o.tag]+' CRM')}
  if(id==='fUp'){const k=f.dataset.k;const fl=$('#fIn').files;if(!fl.length)return;const fd2=new FormData();for(const x of fl)fd2.append('files',x);fd2.append('description',$('#fDesc').value.trim());
    if(k==='panel')fd2.append('folder',$('#fFolder').value.trim());else fd2.append('visibility',$('#fVis').value);
    toast('Wysyłanie…');await api('POST',k==='panel'?'/api/files':`/api/crm/${k}/files`,fd2);await loadFiles(k);render();return toast(`Wysłano ${fl.length} ${fl.length===1?'plik':'plików'}`)}
  if(id==='acNew'){await api('POST','/api/users',{name:$('#nuN').value.trim(),title:$('#nuT').value.trim(),login:$('#nuL').value.trim(),password:$('#nuP').value,role:$('#nuR').value,kind:$('#nuK').value});await loadUsers();drAcct();return toast('Konto założone. Przekaż tej osobie login i hasło.')}
  if(id==='acName'){const n=$('#acN').value.trim();const ti=$('#acT').value.trim();await api('PATCH','/api/me',{name:n,title:ti});ME.name=n;ME.title=ti;D.me.name=n;D.me.title=ti;closeDr();render();return toast('Zapisano. Nowe podpisy pojawią się w CRM-ach.')}
  if(id==='acBk'){const r=await api('POST','/api/admin/backup',{password:$('#bkP').value,files:$('#bkF').checked});$('#bkP').value='';const a=document.createElement('a');a.href=r.url;a.download='';document.body.append(a);a.click();a.remove();return toast('Przygotowuję kopię – pobieranie zaraz się zacznie')}
  if(id==='acPw'){await api('POST','/api/me/password',{current:$('#acP0').value,password:$('#acP1').value});closeDr();return toast('Hasło zmienione')}
  });
},true);
async function projTask(p,g,text,w){const j=await api('POST','/api/tasks',{title:`Projekt: ${p.name} · ${text}`,body:`Etap: ${g.name}${g.desc?'\n'+g.desc:''}`,who:[w],due:g.due?iso(g.due):null,items:[],not:'end'});return j.task.id}
let pnT=null;document.addEventListener('input',e=>{if(e.target.dataset.pnote){clearTimeout(pnT);pnT=setTimeout(()=>save('proj'),800)}});

/* ---------- logowanie ---------- */
function showLogin(setup){D=null;document.body.classList.add('onstart');
  $('#start').innerHTML=`<div class="lgw"><div class="sw lgbox"><div class="sl lgl">${lg('pk',isDark())}<i></i>${lg('rtm',isDark())}</div>
  <h1>${setup?'Pierwsze uruchomienie':'Panel centralny'}</h1><p class="mut" style="margin:0 0 18px">${setup?'Załóż konto dyrektora. To jedyne konto panelu.':'Zaloguj się do panelu dyrektora sprzedaży.'}</p>
  <form class="form card" id="loginF" data-setup="${setup?1:''}">${setup?'<label>Imię i nazwisko<input id="lgName" required autocomplete="name"></label>':''}
  <label>Login<input id="lgLogin" required autocomplete="username" autocapitalize="off"></label><label>Hasło${setup?' (min. 8 znaków)':''}<input type="password" id="lgPass" required ${setup?'minlength="8" autocomplete="new-password"':'autocomplete="current-password"'}></label>
  <button class="btn pri">${setup?'Załóż konto i wejdź':'Zaloguj'}</button></form></div></div>`;$('#lgLogin')?.focus()}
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

document.addEventListener('change',e=>{const sel=e.target.closest('[data-urole],[data-ukind]');if(!sel)return;const id=sel.closest('[data-uid]').dataset.uid;const kind='ukind' in sel.dataset;
  api('PATCH',`/api/users/${id}`,kind?{kind:sel.value}:{role:sel.value}).then(()=>{if(kind&&+id===ME.id){ME.kind=sel.value;ME.kindName=KINDN[sel.value]}return 1}).then(()=>{toast(kind?'Zapisano rodzaj konta':'Zapisano uprawnienia');loadUsers()}).catch(er=>{toast(er.message);loadUsers().then(drAcct)})});

/* ---------- tablice: swobodne układanie karteczek myszką (jak w CRM) ----------
 * Pozycje osobno dla każdego konta panelu: PREFS.bpos[main|priv][id] = [x, y, z]. Na dotyku: zwykła siatka. */
const BN_W=220,BN_G=18;
const bnFree=()=>matchMedia('(hover: hover) and (pointer: fine) and (min-width: 700px)').matches;
const bnMap=k=>{PREFS.bpos=PREFS.bpos||{};return PREFS.bpos[k]=PREFS.bpos[k]||{}};
let bnT=0;const bnSave=()=>{clearTimeout(bnT);bnT=setTimeout(()=>save('prefs'),500)};
function corkLayout(g){
  const notes=[...g.querySelectorAll('.note')];
  if(!bnFree()||!notes.length){g.classList.remove('free');g.style.height='';notes.forEach(n=>{n.style.left=n.style.top=n.style.width=n.style.zIndex=''});return}
  g.classList.add('free');const P=bnMap(g.dataset.cork);
  const W=g.clientWidth-28,cols=Math.max(1,Math.floor((W+BN_G)/(BN_W+BN_G))),colH=new Array(cols).fill(14);let bottom=0;
  notes.forEach(n=>{n.style.width=BN_W+'px'});
  notes.forEach(n=>{const p=P[n.dataset.note];let x,y;
    if(p){x=Math.min(Math.max(14,p[0]),Math.max(14,W+14-BN_W));y=Math.max(10,p[1]);n.style.zIndex=p[2]||1}
    else{const c=colH.indexOf(Math.min(...colH));x=14+c*(BN_W+BN_G);y=colH[c];colH[c]=y+n.offsetHeight+BN_G+6;n.style.zIndex=1}
    n.style.left=x+'px';n.style.top=y+'px';bottom=Math.max(bottom,y+n.offsetHeight)});
  g.style.height=Math.max(420,bottom+30)+'px'}
{const ro=new ResizeObserver(es=>es.forEach(e=>{const w=Math.round(e.contentRect.width);if(e.target._w!==w){e.target._w=w;corkLayout(e.target)}}));
 new MutationObserver(()=>document.querySelectorAll('.cork[data-cork]:not([data-fl])').forEach(g=>{g.dataset.fl='1';ro.observe(g);corkLayout(g)})).observe(document.body,{childList:true,subtree:true})}
let bnD=null,bnJust=false;
document.addEventListener('pointerdown',e=>{if(e.button!==0||e.pointerType!=='mouse')return;const n=e.target.closest('.cork.free .note');if(!n||e.target.closest('input,label,a,button,textarea,select'))return;
  bnD={n,g:n.parentElement,sx:e.clientX,sy:e.clientY,x0:n.offsetLeft,y0:n.offsetTop,moved:false}});
document.addEventListener('pointermove',e=>{const d=bnD;if(!d)return;const dx=e.clientX-d.sx,dy=e.clientY-d.sy;
  if(!d.moved){if(Math.abs(dx)+Math.abs(dy)<5)return;d.moved=true;d.n.classList.add('drag');const P=bnMap(d.g.dataset.cork);d.z=Math.max(1,...Object.values(P).map(p=>p[2]||1))+1;d.n.style.zIndex=d.z}
  e.preventDefault();const x=Math.min(Math.max(0,d.x0+dx),Math.max(0,d.g.clientWidth-d.n.offsetWidth)),y=Math.max(0,d.y0+dy);
  d.n.style.left=x+'px';d.n.style.top=y+'px';const need=y+d.n.offsetHeight+30;if(need>d.g.offsetHeight)d.g.style.height=need+'px'});
document.addEventListener('pointerup',()=>{const d=bnD;bnD=null;if(!d||!d.moved)return;d.n.classList.remove('drag');
  bnMap(d.g.dataset.cork)[d.n.dataset.note]=[Math.round(d.n.offsetLeft),Math.round(d.n.offsetTop),d.z];bnSave();bnJust=true;setTimeout(()=>{bnJust=false},0)});
document.addEventListener('click',e=>{if(bnJust&&e.target.closest('.note')){e.stopPropagation();e.preventDefault();bnJust=false;return}
  const b=e.target.closest('[data-barr]');if(!b)return;e.stopPropagation();const k=b.dataset.barr;if(PREFS.bpos)delete PREFS.bpos[k];bnSave();
  const g=document.querySelector(`.cork[data-cork="${k}"]`);if(g)corkLayout(g);toast('Ułożono karteczki automatycznie')},true);

/* ---------- pliki etapów projektu ---------- */
document.addEventListener('change',async e=>{const inp=e.target.closest?.('input[data-sfile]');if(!inp||!inp.files.length)return;
  const [pid,si]=inp.dataset.sfile.split('|').map(Number);const p=PROJ.find(x=>x.id===pid);const g=p?.stages[si];if(!g)return;
  const fd=new FormData();[...inp.files].forEach(f=>fd.append('files',f));fd.append('folder',('Projekty/'+p.name).slice(0,80));fd.append('common','1');fd.append('description',`Projekt „${p.name}”, etap ${si+1}: ${g.name}`);
  try{toast('Wysyłam pliki…');const j=await api('POST','/api/files',fd);const names=[...inp.files].map(f=>f.name);g.files=g.files||[];j.ids.forEach((id,k)=>g.files.push({id,name:names[k],size:inp.files[k]?.size||0}));
    await save('proj');render();toast(j.ids.length>1?`Dodano ${j.ids.length} pliki do etapu`:'Plik dodany do etapu')}catch(er){toast(er.message)}});
document.addEventListener('click',async e=>{const b=e.target.closest?.('[data-sfdel]');if(!b)return;e.preventDefault();e.stopPropagation();
  const [pid,si,k]=b.dataset.sfdel.split('|').map(Number);const g=PROJ.find(x=>x.id===pid)?.stages[si];const f=g?.files?.[k];if(!f)return;
  if(!confirm(`Usunąć plik „${f.name}” z etapu?`))return;g.files.splice(k,1);await save('proj');api('DELETE','/api/files/'+f.id).catch(()=>{});render();toast('Plik usunięty')},true);

/* ---------- 💡 Pomysły od handlowców (przy projektach + ogólne) ---------- */
ICON.pomysly='<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z"/>';
const IST=[['new','Nowe','Pomysły, na które nikt jeszcze nie odpowiedział'],['consider','Rozważamy','Warte przemyślenia'],['doing','Wdrażamy','Przyjęte do realizacji'],['parked','Odłożone','Na razie nie']];
const ISTN=Object.fromEntries(IST.map(x=>[x[0],x[1]]));const IEMO=['👍','❤️','🔥','🤔','💩'];
const ideaWhere=i=>{if(i.gen)return 'pomysł ogólny';const p=PROJ.find(x=>x.id===i.pid);if(!p)return 'projekt (usunięty)';const g=i.stage!=null&&p.stages[i.stage];return `${p.name}${g?' · etap '+(i.stage+1)+': '+g.name:''}`};
const ideaMine=(i,e)=>i.reactions.some(r=>r.hub&&r.emoji===e&&HUB[i.co]&&r.userId===HUB[i.co]);
const ideaCard=(i,drag)=>`<div class="note st-${i.style||'sticky'} nc-${i.color||'yellow'} idc" data-iopen="${i.co}|${i.id}" ${drag?`draggable="true" data-idrag="${i.co}|${i.id}"`:''}>${tag(i.co)}
 <small class="mut idw">${i.gen?'💡 ':'🚩 '}${esc(ideaWhere(i))}</small>${i.title?`<h3>${esc(i.title)}</h3>`:''}${i.body?`<div class="nb">${esc(i.body.length>220?i.body.slice(0,220)+'…':i.body)}</div>`:''}
 <div class="meta"><span class="irs">${IEMO.map(e=>{const n=i.reactions.filter(r=>r.emoji===e).length;return `<button class="ir${ideaMine(i,e)?' on':''}" data-ireact="${i.co}|${i.id}|${e}" title="${esc(i.reactions.filter(r=>r.emoji===e).map(r=>r.name).join(', ')||'Zareaguj')}">${e}${n?' '+n:''}</button>`}).join('')}</span><span>${i.comments.length?'💬 '+i.comments.length+' · ':''}<b>${esc(i.author)}</b></span></div></div>`;
V.pomysly=()=>{const f=st.idF||'all';const L=IDEAS.filter(i=>vis(i.co)&&(f==='all'||(f==='gen'?i.gen:!i.gen)));
  const seg=`<div class="seg">${[['all','Wszystkie'],['proj','Do projektów'],['gen','Ogólne']].map(([k,n])=>`<button data-idf="${k}" class="${f===k?'on':''}">${n} (${IDEAS.filter(i=>vis(i.co)&&(k==='all'||(k==='gen'?i.gen:!i.gen))).length})</button>`).join('')}</div>`;
  return `<div class="head"><div><h1>Pomysły</h1><p>Karteczki z pomysłami od pracowników obu firm: do konkretnych projektów i ogólne. Przeciągnij karteczkę do innej kolumny, kliknij, żeby odpisać albo zrobić z pomysłu zadanie.</p></div>${seg}</div>
  <div class="idk">${IST.map(([k,n,d])=>{const l=L.filter(i=>i.status===k);return `<div class="idcol" data-idrop="${k}"><div class="idh"><b>${n}</b> <span class="mut">${l.length}</span><br><small class="mut">${d}</small></div>${l.map(i=>ideaCard(i,1)).join('')||'<p class="mut" style="font-size:12px;margin:8px 4px">Pusto.</p>'}</div>`}).join('')}</div>`};
function ideaStrip(p){const l=IDEAS.filter(i=>i.pid===p.id);return `<div class="card" style="margin:14px 0"><div class="sec"><h3>💡 Pomysły zespołu do tego projektu</h3><small class="mut">${l.length?l.filter(i=>i.status==='new').length+' nowe · ':''}handlowcy przyklejają je w CRM-ie</small></div>
  ${l.length?`<div class="idg">${l.map(i=>ideaCard(i,0)).join('')}</div>`:'<p class="mut" style="font-size:13px;margin:0">Na razie brak pomysłów. Handlowcy z projektu mogą je dodać w CRM-ie w sekcji Projekty.</p>'}</div>`}
const ideaGet=k=>{const [co,id]=k.split('|');return IDEAS.find(i=>i.co===co&&i.id===+id)};
function drIdea(i){const p=i.pid?PROJ.find(x=>x.id===i.pid):null;
  openDr(`<h2 style="margin-top:6px">💡 ${esc(i.title||'Pomysł')}</h2><p class="mut" style="margin:4px 0 10px">${tag(i.co)} od <b>${esc(i.author)}</b> · ${ago2(i.at)} · ${esc(ideaWhere(i))}</p>
  ${i.body?`<div class="note st-${i.style||'sticky'} nc-${i.color||'yellow'}" style="cursor:default;transform:none;min-height:0"><div class="nb">${esc(i.body)}</div></div>`:''}
  <div class="irs" style="margin:12px 0">${IEMO.map(e=>{const l=i.reactions.filter(r=>r.emoji===e);return `<button class="ir big${ideaMine(i,e)?' on':''}" data-ireact="${i.co}|${i.id}|${e}" title="${esc(l.map(r=>r.name).join(', ')||'Zareaguj')}">${e}${l.length?' '+l.length:''}</button>`}).join('')}${i.reactions.length?`<small class="mut">${esc([...new Set(i.reactions.map(r=>r.name))].join(', '))}</small>`:''}</div>
  <h3 style="margin-top:6px">Stan: ${ISTN[i.status]||i.status}${i.statusNote?` <small class="mut" style="font-weight:400">· ${esc(i.statusNote)}</small>`:''}</h3>
  <div style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0"><input id="iNote" placeholder="Krótki komentarz do stanu (opcjonalnie, zobaczy autor)" style="flex:1 1 100%;border:1px solid var(--line);border-radius:var(--r);padding:8px 10px;background:var(--bg)">${IST.filter(x=>x[0]!==i.status).map(([k,n])=>`<button class="btn" data-ist="${i.co}|${i.id}|${k}">→ ${n}</button>`).join('')}</div>
  ${i.gen?`<button class="btn" data-iproj="${i.co}|${i.id}">🚩 Zrób z tego projekt</button>`:p?`<form class="form" id="iTask" data-k="${i.co}|${i.id}" style="margin-top:6px"><b style="font-size:13px">Zrób z tego zadanie w projekcie</b><div class="two"><label>Etap<select id="iTs">${p.stages.map((g,k)=>`<option value="${k}"${k===i.stage?' selected':''}>${k+1}. ${esc(g.name)}</option>`).join('')}</select></label><label>Dla kogo<select id="iTw">${[repById(i.rep),...REPS.filter(r=>r.id!==i.rep&&(p.co==='both'||r.co===p.co))].filter(r=>r&&r.name!=='(konto usunięte)').map(r=>`<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select></label></div><label>Treść zadania<input id="iTt" value="${esc(i.title||i.body.slice(0,120))}"></label><button class="btn pri" style="justify-self:start">Wyślij zadanie</button></form>`:''}
  <h3 style="margin-top:16px">Rozmowa</h3><div class="rqs">${i.comments.map(c=>`<div class="rq" style="grid-template-columns:minmax(0,1fr)"><span><b>${esc(c.name)}</b> <small class="mut">${ago2(new Date(c.at))}</small><br>${esc(c.body)}</span></div>`).join('')||'<p class="mut" style="font-size:13px">Brak odpowiedzi.</p>'}</div>
  <form class="cin" id="iRe" data-k="${i.co}|${i.id}" style="margin-top:8px"><input id="iReT" placeholder="Odpisz autorowi…" autocomplete="off"><button class="btn pri">Wyślij</button></form>`)}
async function ideaRefresh(k){await reload(true);const i=k&&ideaGet(k);if(i&&$('#dr').classList.contains('show'))drIdea(i)}
document.addEventListener('click',async e=>{const t=e.target.closest?.('[data-ireact],[data-ist],[data-iproj],[data-iopen],[data-idf]');if(!t||!$('#main')?.contains(t)&&!$('#dr')?.contains(t))return;
  e.preventDefault();e.stopPropagation();const d=t.dataset;
  try{
    if(d.idf){st.idF=d.idf;return render()}
    if(d.ireact){const [co,id,emo]=d.ireact.split('|');await api('POST',`/api/crm/${co}/ideas/${id}/react`,{emoji:emo});return ideaRefresh(co+'|'+id)}
    if(d.ist){const [co,id,s]=d.ist.split('|');await api('PATCH',`/api/crm/${co}/ideas/${id}`,{status:s,note:$('#iNote')?.value||''});toast(`Pomysł: ${ISTN[s]}. Autor dostał powiadomienie.`);return ideaRefresh(co+'|'+id)}
    if(d.iproj){const i=ideaGet(d.iproj);const pid=Math.max(0,...PROJ.map(x=>x.id))+1;const end=new Date(T0.getTime()+90*864e5);
      PROJ.unshift({id:pid,name:(i.title||i.body).slice(0,120),goal:(i.title||i.body).slice(0,200),co:i.co,end,goals:[],note:`Z pomysłu: ${i.author}${i.body?'\n'+i.body:''}`,stages:[]});await save('proj');
      await api('PATCH',`/api/crm/${i.co}/ideas/${i.id}`,{status:'doing',note:'Powstał z tego projekt'});closeDr();st.proj=pid;location.hash='projekty';await reload(true);return toast('Projekt utworzony z pomysłu. Dodaj etapy i ludzi.')}
    if(d.iopen){const i=ideaGet(d.iopen);if(i)drIdea(i)}
  }catch(er){toast(er.message)}},true);
document.addEventListener('submit',async e=>{const f=e.target;if(f.id!=='iRe'&&f.id!=='iTask')return;e.preventDefault();e.stopPropagation();const [co,id]=f.dataset.k.split('|');
  try{
    if(f.id==='iRe'){const v=$('#iReT').value.trim();if(!v)return;await api('POST',`/api/crm/${co}/ideas/${id}/comments`,{body:v});toast('Odpowiedź wysłana');return ideaRefresh(co+'|'+id)}
    const i=ideaGet(co+'|'+id);const p=PROJ.find(x=>x.id===i.pid);const g=p.stages[+$('#iTs').value];const w=+$('#iTw').value;const txt=$('#iTt').value.trim();if(!txt)return;
    const tid=await projTask(p,g,txt,w);g.tasks.push([txt,w,null,tid]);if(!g.who.includes(w))g.who.push(w);await save('proj');
    await api('PATCH',`/api/crm/${co}/ideas/${id}`,{status:'doing',note:`Zadanie w etapie „${g.name}” dla: ${repById(w).name}`});toast(`Zadanie wysłane do ${repById(w).name}, pomysł przeniesiony do „Wdrażamy”`);return ideaRefresh(co+'|'+id)
  }catch(er){toast(er.message)}},true);
let idDrag=null;
document.addEventListener('dragstart',e=>{const c=e.target.closest?.('[data-idrag]');if(c){idDrag=c.dataset.idrag;e.dataTransfer.effectAllowed='move';c.classList.add('drag')}});
document.addEventListener('dragover',e=>{if(idDrag&&e.target.closest?.('[data-idrop]')){e.preventDefault();document.querySelectorAll('.idcol.over').forEach(x=>x.classList.remove('over'));e.target.closest('[data-idrop]').classList.add('over')}});
document.addEventListener('drop',async e=>{const col=e.target.closest?.('[data-idrop]');if(!idDrag||!col)return;e.preventDefault();const k=idDrag;idDrag=null;const i=ideaGet(k);const s=col.dataset.idrop;
  if(!i||i.status===s)return render();i.status=s;render();try{await api('PATCH',`/api/crm/${i.co}/ideas/${i.id}`,{status:s,note:''});toast(`Pomysł: ${ISTN[s]}. Autor dostał powiadomienie.`);await reload(true)}catch(er){toast(er.message);reload(true)}});
document.addEventListener('dragend',()=>{idDrag=null;document.querySelectorAll('.idcol.over,.idc.drag').forEach(x=>x.classList.remove('over','drag'))});
/* notatki i stan zadania z projektu – wpisuje handlowiec w CRM-ie */
document.addEventListener('click',e=>{const t=e.target.closest?.('[data-tnotes]');if(!t)return;e.preventDefault();e.stopPropagation();
  const [a,b,k]=t.dataset.tnotes.split('|').map(Number);const p=PROJ.find(x=>x.id===a);const g=p&&p.stages[b];const x=g&&g.tasks[k];if(!x)return;
  const ON={done:'✅ wykonane',half:'🌓 wykonane w połowie',wont:'⛔ nie wykona','':'⬜ jeszcze nie zrobione'};
  openDr(`<h2 style="margin-top:6px">${esc(x[0])}</h2><p class="mut" style="margin:4px 0 12px">${esc(p.name)} · etap ${b+1}: ${esc(g.name)} · ${esc(repById(x[1]).name)}</p>
  <h3>Stan: ${ON[x.o||(x[2]?'done':'')]}</h3>
  <div class="rqs" style="margin-top:10px">${(x.n||[]).map(n=>`<div class="rq" style="grid-template-columns:minmax(0,1fr)"><span><b>${esc(n.name)}</b> <small class="mut">${new Date(n.at).toLocaleString('pl-PL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</small>${n.outcome!==undefined&&n.outcome!==''?` <small>· ${ON[n.outcome]||''}</small>`:''}${n.body?'<br>'+esc(n.body):''}</span></div>`).join('')||'<p class="mut">Brak notatek.</p>'}</div>
  <p class="mut" style="font-size:12px;margin-top:12px">Handlowiec wpisuje to w CRM-ie: Projekty → zadanie → 📝. Odpisać możesz na czacie.</p>`)},true);
/* ---------- Klienci: postęp na handlowca + duża mapa (Polkrys albo RTM) ---------- */
(()=>{const s=document.createElement('style');s.textContent=`
.clmap{height:min(62vh,620px);min-height:380px;border-radius:14px;overflow:hidden;border:1px solid var(--line);margin:0 0 16px;position:relative;background:var(--card)}
.clinfo{margin:0 0 14px;padding:10px 14px;border-radius:12px;background:var(--card);border:1px solid var(--line);color:var(--ink);font-size:13px;line-height:1.5}
.clmap-host{position:absolute;inset:0}
.clmap .leaflet-container{font:inherit}
.clb{display:grid;place-items:center;border-radius:50%;color:#fff;font-weight:800;font-size:12px;box-shadow:0 1px 5px rgba(0,0,0,.35);border:2px solid #fff}
.clb i{display:grid;place-items:center;width:calc(100% - 12px);height:calc(100% - 12px);border-radius:50%;background:rgba(10,25,60,.78);font-style:normal}
.cllg{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}
.cllg button{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:99px;padding:4px 10px;font:inherit;font-size:12.5px;cursor:pointer}
.cllg button.off{opacity:.4}.cllg button.on{border-color:var(--ink);font-weight:700}
.cllg i{width:11px;height:11px;border-radius:50%;display:inline-block}
.clsum td .bar{display:inline-block;width:90px;height:7px;border-radius:9px;background:var(--line);overflow:hidden;vertical-align:middle;margin-right:6px}.clsum td .bar i{display:block;height:100%;background:var(--ok,#1aa260)}
.clsum tr.on td{background:var(--hl,rgba(0,155,225,.08))}
.clpop b{display:block}.clpop small{color:#667}.clpop ul{margin:4px 0 0;padding-left:16px;max-height:220px;overflow:auto}
`;document.head.appendChild(s)})();
const CLM={map:null,host:null,layer:null,key:'',co:'',ld:null};
function loadLeaflet(){if(window.L&&window.L.map)return Promise.resolve();if(CLM.ld)return CLM.ld;
  CLM.ld=new Promise((ok,no)=>{const l=document.createElement('link');l.rel='stylesheet';l.href='/vendor/leaflet/leaflet.css';document.head.appendChild(l);
    const s=document.createElement('script');s.src='/vendor/leaflet/leaflet.js';s.onload=ok;s.onerror=()=>{CLM.ld=null;no(new Error('Nie udało się wczytać mapy'))};document.head.appendChild(s)});return CLM.ld}
const CLPAL=['#e6194b','#1f77b4','#2ca02c','#ff7f0e','#9467bd','#17becf','#e377c2','#8c564b','#bcbd22','#003f8a','#d62728','#7f7f7f'];
const clCol=(co,id)=>{if(!id)return '#9aa3b2';const ids=[...new Set(CLALL[co].map(c=>c.owner.id||0).filter(Boolean))].sort((a,b)=>a-b);return CLPAL[ids.indexOf(id)%CLPAL.length]};
const clAgo=n=>n>=999?'brak':n===0?'dziś':n===1?'wczoraj':n+' dni temu';
const clCo=()=>st.co==='all'?(st.clTab&&st.clTab!=='my'?st.clTab:'pk'):st.co;
// osoby z klientami w danej firmie: handlowcy (kolor) + inni opiekunowie (szary) + „bez opiekuna”
function clOwners(co){const m=new Map();for(const c of CLALL[co]){const o=c.owner;const k=o.id||0;if(!m.has(k))m.set(k,{id:k,name:o.id?o.name:'Bez opiekuna',c:clCol(co,k),l:[]});m.get(k).l.push(c)}
  return [...m.values()].sort((a,b)=>(b.id?1:0)-(a.id?1:0)||b.l.length-a.l.length)}
function clMatch(c){const f=st.clF||'all';return(f==='all'||(f==='lead'?c.stage==='lead':f==='client'?c.stage==='client':f==='new'?c.created>Date.now()-30*864e5:c.last>=30))&&(!st.clRep||st.clRep==='all'||(c.owner.id||0)===+st.clRep)}
V.klienci=()=>{
  if(st.clTab==='my')return myClients();
  const co=clCo();const all=CLALL[co];const gen=PRIVL[co]==='general';const full=PRIVL[co]==='full';const nowMs=Date.now();
  const own=clOwners(co);const flt=st.clF||'all';
  const l=CLIENTS[co].filter(c=>clMatch(c)&&(!st.q||(c.full+c.owner.name).toLowerCase().includes(st.q)));
  const onMap=all.filter(c=>c.lat!=null).length;
  const seg=`<div class="seg" id="clSeg">${['pk','rtm'].filter(vis).map(k=>`<button data-cl="${k}" class="${co===k?'on':''}">${CO[k]} (${CLALL[k].length})</button>`).join('')}<button data-cl="my">🔒 Moi klienci (${MYCL.length})</button></div>`;
  const row=o=>{const x=o.l,n=x.length,cl=x.filter(c=>c.stage==='client').length,ld=n-cl,warm=x.filter(c=>c.last<30).length,cold=n-warm,nw=x.filter(c=>c.created>nowMs-30*864e5).length,mp=x.filter(c=>c.lat!=null).length,p=n?Math.round(warm/n*100):0;
    return `<tr class="click${+st.clRep===o.id&&st.clRep!=='all'?' on':''}" data-clrep="${o.id}"><td><span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:${o.c};margin-right:8px;vertical-align:-1px"></span><b>${esc(o.name)}</b></td><td class="r"><b>${n}</b></td><td class="r">${cl}</td><td class="r">${ld}</td><td class="r">${nw||'–'}</td></tr>`};
  const tot={id:-1,name:'Razem',c:'transparent',l:all};
  return `<div class="head"><div><h1>Klienci</h1><p>${CO[co]}: ${all.length} w bazie, ${onMap} na mapie. Kolory na mapie to opiekunowie. Kliknij osobę, żeby zobaczyć tylko jej klientów.</p></div>${seg}</div>
  ${gen?`<div class="clinfo">🔒 ${CO[co]} CRM udostępnia panelowi poziom <b>Ogólnie</b>: na mapie widać rozmieszczenie klientów i liczby na handlowca, ale bez nazw. Nazwy i listę klientów włącza administrator CRM-u: Administracja → Użytkownicy → „Co widzi Panel centralny” → <b>Średnio</b>.</div>`:''}
  <h2 class="ttl" style="margin:4px 0 10px">Klienci handlowców</h2>
  <div class="tw clsum"><table><thead><tr><th>Opiekun</th><th class="r">Razem</th><th class="r">Klienci</th><th class="r">Potencjalni</th><th class="r">Nowi (30 dni)</th></tr></thead><tbody>
  ${own.map(row).join('')||'<tr><td colspan="5" class="mut">Brak klientów w tym CRM-ie.</td></tr>'}</tbody>${own.length>1?`<tfoot>${row(tot).replace('class="click','class="').replace(/data-clrep="-1"/,'')}</tfoot>`:''}</table></div>
  <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;align-items:center;margin-top:16px"><div class="chips">${[['all','Wszyscy'],['client','Klienci'],['lead','Potencjalni'],['new','Nowi (30 dni)']].map(([k,v])=>`<button class="chip${flt===k?' on':''}" data-clf="${k}">${v}</button>`).join('')}</div></div>
  <div class="cllg"><button data-clrep="all" class="${!st.clRep||st.clRep==='all'?'on':''}">Wszyscy opiekunowie</button>${own.map(o=>`<button data-clrep="${o.id}" class="${+st.clRep===o.id&&st.clRep!=='all'?'on':st.clRep&&st.clRep!=='all'?'off':''}"><i style="background:${o.c}"></i>${esc(o.name)} (${o.l.length})</button>`).join('')}</div>
  <div class="clmap" id="clMapSlot"></div>
  ${gen?'':`<h2 class="ttl" style="margin:0 0 10px;display:flex;gap:10px;align-items:center">${lg(co,isDark())}<span class="mut" style="font:500 13px Inter">${l.length} z ${CLIENTS[co].length}</span></h2>
  <div class="tw"><table><thead><tr><th>Klient</th><th>Miejscowość</th><th>Opiekun</th><th>Opiekun BOK</th><th>Etap</th><th>Status</th><th class="r">Ostatni kontakt</th>${full?'<th class="r">Notatki</th>':''}</tr></thead><tbody>
  ${l.map(c=>`<tr class="click" data-cli="${c.id}"><td><b>${esc(c.name)}</b></td><td>${esc(c.city)}</td><td><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${clCol(co,c.owner.id)};margin-right:6px"></span>${esc(c.owner.name)}</td><td>${esc(c.bok)}</td><td>${c.stage==='lead'?'<span class="st prog">potencjalny</span>':'<span class="st ok">klient</span>'}</td><td>${esc(c.status)}</td><td class="r"${c.last>=30?' style="color:var(--bad)"':''}>${clAgo(c.last)}</td>${full?`<td class="r">${c.notes}</td>`:''}</tr>`).join('')||`<tr><td colspan="${full?8:7}" class="mut">Brak klientów dla tego filtra.</td></tr>`}</tbody></table></div>`}`};
// po każdym narysowaniu widoku Klienci: przenieś (nie twórz od nowa) mapę do nowego miejsca, żeby nie traciła przybliżenia
const _clRender=V.klienci;V.klienci=()=>{const h=_clRender();queueMicrotask(clMapMount);return h};
async function clMapMount(){const slot=$('#clMapSlot');if(!slot)return;
  if(!CLM.host){CLM.host=document.createElement('div');CLM.host.className='clmap-host'}
  slot.appendChild(CLM.host);
  try{await loadLeaflet()}catch(e){slot.innerHTML=`<p class="mut" style="padding:16px">${esc(e.message)}</p>`;return}
  const Lf=window.L;
  if(!CLM.map){CLM.map=Lf.map(CLM.host,{zoomControl:true,preferCanvas:true}).setView([52,19.3],6);
    Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'}).addTo(CLM.map);
    CLM.layer=Lf.layerGroup().addTo(CLM.map);CLM.map.on('zoomend',()=>clDraw(true))}
  CLM.map.invalidateSize();clDraw()}
function clDraw(force){if(!CLM.map||!$('#clMapSlot'))return;const Lf=window.L;const co=clCo();
  const pts=CLALL[co].filter(c=>c.lat!=null&&clMatch(c));
  const key=co+'|'+st.clF+'|'+st.clRep+'|'+pts.length+'|'+pts.map(c=>c.id).join(',').length;
  if(!force&&key===CLM.key)return;const fit=CLM.co!==co||(CLM.key.split('|').slice(1,3).join()!==key.split('|').slice(1,3).join());CLM.key=key;CLM.co=co;
  CLM.layer.clearLayers();if(!pts.length)return;
  if(fit&&!force){const b=Lf.latLngBounds(pts.map(c=>[c.lat,c.lng]));CLM.map.fitBounds(b.pad(0.08),{maxZoom:12,animate:false})}
  // grupowanie: punkty bliżej niż ~38 px łączą się w kółko z liczbą; obwódka pokazuje udział opiekunów
  const z=CLM.map.getZoom();const cells=new Map();
  for(const c of pts){const p=CLM.map.project([c.lat,c.lng],z);const k=Math.round(p.x/38)+':'+Math.round(p.y/38);if(!cells.has(k))cells.set(k,[]);cells.get(k).push(c)}
  const pop=l=>{const gen=l[0].anon;if(gen){const by={};l.forEach(c=>{const n=c.owner.id?c.owner.name:'Bez opiekuna';by[n]=(by[n]||0)+1});return `<div class="clpop"><b>${l.length} ${l.length===1?'klient':'klientów'}</b><small>nazwy ukryte (poziom „Ogólnie”)</small><ul>${Object.entries(by).map(([n,k])=>`<li>${esc(n)}: ${k}</li>`).join('')}</ul></div>`}
    return `<div class="clpop">${l.length>1?`<b>${l.length} klientów</b>`:''}<ul${l.length===1?' style="list-style:none;padding:0"':''}>${l.slice(0,40).map(c=>`<li><a href="#klienci" data-cli="${c.id}"><b style="display:inline">${esc(c.name)}</b></a>${c.city?' · '+esc(c.city):''}<br><small>${esc(c.owner.name)} · ${c.stage==='lead'?'potencjalny':'klient'} · kontakt: ${clAgo(c.last)}</small></li>`).join('')}${l.length>40?`<li>… i ${l.length-40} więcej</li>`:''}</ul></div>`};
  for(const l of cells.values()){const lat=l.reduce((a,c)=>a+c.lat,0)/l.length,lng=l.reduce((a,c)=>a+c.lng,0)/l.length;
    if(l.length===1){const c=l[0];Lf.circleMarker([c.lat,c.lng],{radius:7,color:'#fff',weight:2,fillColor:clCol(co,c.owner.id),fillOpacity:c.last>=30?.55:.95}).bindPopup(pop(l)).addTo(CLM.layer);continue}
    const by=new Map();l.forEach(c=>{const k=clCol(co,c.owner.id);by.set(k,(by.get(k)||0)+1)});let acc=0;const seg=[...by.entries()].map(([col,n])=>{const a=acc;acc+=n/l.length*360;return `${col} ${a}deg ${acc}deg`}).join(',');
    const sz=l.length<10?30:l.length<50?38:l.length<200?46:54;
    const m=Lf.marker([lat,lng],{icon:Lf.divIcon({className:'',html:`<div class="clb" style="width:${sz}px;height:${sz}px;background:conic-gradient(${seg})"><i>${l.length}</i></div>`,iconSize:[sz,sz],iconAnchor:[sz/2,sz/2]})});
    const same=l.every(c=>Math.abs(c.lat-l[0].lat)<1e-4&&Math.abs(c.lng-l[0].lng)<1e-4);
    if(same||z>=17)m.bindPopup(pop(l),{maxWidth:320});else m.on('click',()=>CLM.map.fitBounds(Lf.latLngBounds(l.map(c=>[c.lat,c.lng])).pad(0.3),{maxZoom:z+3}));
    m.addTo(CLM.layer)}}
document.addEventListener('click',e=>{const t=e.target.closest?.('[data-clrep]');if(!t||!$('#main')?.contains(t))return;e.preventDefault();e.stopPropagation();
  const v=t.dataset.clrep;st.clRep=(v==='all'||(st.clRep!=='all'&&+st.clRep===+v&&t.tagName==='TR'))?'all':v;render()},true);
/* ---- Projekty udostępnione z CRM-ów (tylko podgląd) ---- */
(()=>{const css=document.createElement('style');css.textContent=`.cpj{cursor:pointer}.cpj .ppl{margin-top:8px;display:flex;flex-wrap:wrap;gap:4px}.cpst{border:1px solid var(--line,#e3e6ea);border-radius:10px;padding:10px 12px;margin:8px 0}.cpst h3{margin:0 0 4px;font-size:14px}.cptk{display:flex;gap:8px;padding:4px 0;font-size:13px}.cptk .n{color:#7a828e;font-size:12px;margin-left:22px}`;document.head.appendChild(css)})();
const cpPct=p=>{const t=p.stages.flatMap(g=>g.tasks||[]);if(t.length)return Math.round(100*t.filter(x=>x.done).length/t.length);return p.stages.length?Math.round(100*p.stages.filter(g=>g.done).length/p.stages.length):0};
const cpDate=v=>{if(!v)return'';const d=new Date(v);return isNaN(d)?String(v):d.toLocaleDateString('pl-PL')};
function cpSection(){const l=CRMPROJ.filter(p=>vis(p.co));if(!l.length)return'';
  return `<div class="col" style="margin:6px 0 22px"><div class="colh" style="background:var(--acc);color:var(--accT)"><h2>📁 Udostępnione z CRM-ów</h2><span>handlowcy pokazują, nad czym zaczęli pracować · ${l.length}</span></div><div class="colb"><div class="pjl">${l.map(p=>{const pc=cpPct(p);return `<div class="pj cpj" data-crmproj="${p.key}"><div style="display:flex;justify-content:space-between;gap:8px">${tag(p.co)}<small class="mut">${p.end?'do '+cpDate(p.end):''}</small></div><h2>${esc(p.name)}</h2><span class="mut" style="font-size:13px">organizuje: <b>${esc(p.owner||'')}</b>${p.goal?' · Cel: '+esc(p.goal):''}</span>
   <div class="gbar"><i style="width:${pc}%;background:var(--${p.co})"></i></div><small><b>${pc}%</b> · etapów: ${p.stages.length}</small>
   ${p.members.length?`<div class="ppl">${p.members.map(m=>`<span class="tag ${p.co}">${esc(m.name.split(' ')[0])}</span>`).join('')}</div>`:''}</div>`}).join('')}</div></div></div>`}
{const _pj=V.projekty;V.projekty=()=>{const h=_pj();if(st.proj)return h;const sec=cpSection();if(!sec)return h;const k=h.indexOf('class="head"');const j=k<0?-1:h.indexOf('</button></div>',k);return j>0?h.slice(0,j+15)+sec+h.slice(j+15):sec+h}}
function drCrmProj(key){const p=CRMPROJ.find(x=>x.key===key);if(!p)return;
  openDr(`<h2 style="margin-top:6px">📁 ${esc(p.name)}</h2><p class="mut" style="margin:4px 0 8px">${tag(p.co)} organizuje <b>${esc(p.owner||'')}</b>${p.end?' · do '+cpDate(p.end):''} · ${cpPct(p)}%</p>
  ${p.goal?`<p><b>Cel:</b> ${esc(p.goal)}</p>`:''}${p.note?`<p class="mut">${esc(p.note)}</p>`:''}
  <p style="font-size:13px"><b>W projekcie:</b> ${p.members.length?p.members.map(m=>esc(m.name)).join(', '):'tylko organizator'}${p.ideas?` · 💡 pomysłów: ${p.ideas}`:''}</p>
  ${p.stages.length?p.stages.map((g,i)=>`<div class="cpst"><h3>${g.done?'✅':'⬜'} ${i+1}. ${esc(g.name)}</h3>${g.desc?`<div class="mut" style="font-size:13px">${esc(g.desc)}</div>`:''}<small class="mut">${g.due?'termin '+cpDate(g.due):''}${g.who&&g.who.length?' · '+g.who.map(esc).join(', '):''}</small>
   ${(g.tasks||[]).map(t=>`<div class="cptk"><span>${t.done?'✅':t.o==='half'?'🟡':t.o==='wont'?'❌':'⬜'}</span><span>${esc(t.t)}${t.who?` <small class="mut">· ${esc(t.who)}</small>`:''}</span></div>${(t.notes||[]).map(n=>`<div class="cptk n">💬 ${n.name?'<b>'+esc(n.name)+':</b> ':''}${esc(typeof n==='string'?n:(n.body||''))}</div>`).join('')}`).join('')}</div>`).join(''):'<p class="mut">Etapy nie zostały jeszcze rozpisane.</p>'}
  <p class="mut" style="font-size:12px;margin-top:12px">To podgląd – projekt prowadzi organizator w swoim CRM-ie.</p>`)}
document.addEventListener('click',e=>{const t=e.target.closest?.('[data-crmproj]');if(!t)return;e.preventDefault();e.stopPropagation();drCrmProj(t.dataset.crmproj)},true);

/* ---- Wideorozmowy (serwer wideo wspólny z CRM-ami) ---- */
(()=>{const css=document.createElement('style');css.textContent=`.btn.vcall,.btn.vjoin{background:#0b8a4a;border-color:#0b8a4a;color:#fff}
.vmsg{border-left:4px solid #0b8a4a}.vmsg .btn{margin:6px 0 2px;padding:5px 12px}
.vgrp{margin:8px 0}.vgh{display:flex;gap:8px;align-items:center;margin-bottom:4px}.vgrp .checks label small{margin-left:4px}
.vst{display:flex;gap:8px;align-items:center;padding:5px 0;border-bottom:1px solid var(--line)}.vst .s{margin-left:auto;font-size:12px}
.vring{position:fixed;inset:0;z-index:9000;background:rgba(5,20,50,.5);display:flex;align-items:center;justify-content:center}
.vring>div{background:var(--card,#fff);border-radius:18px;padding:24px;width:min(360px,92vw);text-align:center;box-shadow:0 20px 50px #0005}
.vring .avr{width:72px;height:72px;border-radius:50%;margin:0 auto 10px;background:#0a2d6e;color:#fff;font-size:26px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 10px rgba(11,138,74,.15)}
.vring .b{display:flex;gap:10px;margin-top:14px}.vring .b .btn{flex:1;justify-content:center}`;document.head.appendChild(css)})();
const vWin=()=>null;
(()=>{const s=document.createElement('style');s.textContent=`/* Okno wideorozmowy w aplikacji (vDock) */.vdock { position: fixed; z-index: 8000; right: 16px; bottom: 16px; width: min(960px, calc(100vw - 32px)); height: min(620px, calc(100vh - 32px)); display: flex; flex-direction: column; background: #111; border-radius: 14px; overflow: hidden; box-shadow: 0 18px 50px rgba(0,10,40,.45); }.vdock iframe { flex: 1; width: 100%; border: 0; background: #222; }.vdock-bar { display: flex; align-items: center; gap: 6px; padding: 6px 8px 6px 14px; background: var(--acc, #0a2d6e); color: var(--accT, #fff); font-size: 14px; cursor: default; user-select: none; }.vdock-sp { flex: 1; }.vdock-bar button { border: 0; background: color-mix(in srgb, currentColor 16%, transparent); color: inherit; border-radius: 8px; min-width: 32px; height: 30px; padding: 0 10px; font: inherit; font-weight: 600; cursor: pointer; }.vdock-bar button:hover { background: color-mix(in srgb, currentColor 28%, transparent); } .vdock-bar .vdock-end { color: #fff; }.vdock-bar .vdock-end { background: #d93a3a; } .vdock-bar .vdock-end:hover { background: #ef4b4b; }.vdock.min { width: 320px; height: 220px; }.vdock.min .vdock-bar b { font-size: 12px; } .vdock.min [data-vd="full"], .vdock.min [data-vd="tab"] { display: none; }.vdock.min .vdock-bar { cursor: pointer; }.vdock:fullscreen { border-radius: 0; width: 100vw; height: 100vh; }@media (max-width: 700px) { .vdock { inset: calc(env(safe-area-inset-top) + 64px) 8px calc(env(safe-area-inset-bottom) + 8px) 8px; width: auto; height: auto; border-radius: 16px; box-shadow: 0 0 0 100vmax rgba(5,20,50,.35), 0 18px 50px rgba(0,10,40,.45); } .vdock.min { inset: auto 10px calc(80px + env(safe-area-inset-bottom)) auto; width: 140px; height: 190px; border-radius: 14px; box-shadow: 0 10px 30px rgba(0,10,40,.45); } .vdock.min .vdock-bar b { display: none; } .vdock:fullscreen { inset: 0; border-radius: 0; box-shadow: none; } }`;document.head.appendChild(s)})();
function vDock(url){let el=document.querySelector('.vdock');if(el&&!confirm('Trwa inna wideorozmowa. Zakończyć ją i przejść do nowej?'))return;el?.remove();
  el=document.createElement('div');el.className='vdock';
  el.innerHTML=`<div class="vdock-bar"><b>📹 Wideorozmowa</b><span class="vdock-sp"></span><button type="button" data-vd="min" title="Pomniejsz / powiększ">▁</button><button type="button" data-vd="full" title="Pełny ekran">⛶</button><button type="button" data-vd="tab" title="Otwórz w nowej karcie">↗</button><button type="button" data-vd="end" class="vdock-end" title="Zakończ rozmowę">Zakończ</button></div><iframe allow="camera; microphone; display-capture; fullscreen; autoplay; clipboard-write; screen-wake-lock" allowfullscreen></iframe>`;
  el.querySelector('iframe').src=url;document.body.appendChild(el);
  el.querySelector('.vdock-bar').addEventListener('click',e=>{e.stopPropagation();const b=e.target.closest('[data-vd]');if(!b){el.classList.remove('min');return}const a=b.dataset.vd;
    if(a==='min')el.classList.toggle('min');else if(a==='full'){el.classList.remove('min');(document.fullscreenElement?document.exitFullscreen():el.requestFullscreen?.())?.catch?.(()=>{})}
    else if(a==='tab'){window.open(url,'_blank');el.remove()}else if(a==='end'){if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});el.remove();if(PVLAST&&url.includes('/'+PVLAST.room)){api('POST',`/api/crm/${PVLAST.co}/video/ring/${PVLAST.room}/cancel`).catch(()=>{});PVLAST=null}}});}
let PVLAST=null;
const vGo=(w,url)=>vDock(url);
async function pvJoin(room){const w=vWin();try{const r=await api('POST','/api/video/join',{room});vGo(w,r.url)}catch(e){w?.close();toast(e.message)}}
async function pvCall(id){const L=loc(id);const w=vWin();
  try{const {room}=await api('POST','/api/video/room');PVLAST={room,co:L.co};await api('POST',`/api/crm/${L.co}/chat/${L.id}`,{body:`📹 Zaproszenie na wideorozmowę [[wideo:${room}]]`});
    loadChat(id).then(()=>safeRender()).catch(()=>{});const r=await api('POST','/api/video/join',{room});vGo(w,r.url)}catch(e){w?.close();toast(e.message)}}
const vPpl=co=>[...REPS.map(r=>({...r,role:r.role||'Handlowiec'})),...OTH.filter(u=>!u.me&&!u.pending&&!u.blocked&&u.id)].filter(x=>x.co===co).sort((a,b)=>a.name.localeCompare(b.name,'pl'));
function drVideoNew(dIso){
  openDr(`<h2 style="margin-top:6px">📹 Zaplanuj wideorozmowę</h2><p class="mut" style="font-size:13px">Zaproszeni dostają powiadomienie w swoim CRM-ie (Polkrys albo RTM). Po akceptacji rozmowa zapisuje się w ich kalendarzu i przychodzi przypomnienie. O wybranej godzinie każdy klika „📹 Dołącz” i jesteście razem w jednej rozmowie.</p>
  <form class="form" id="vidForm"><label>Temat<input id="vidT" required maxlength="200" value="Wideorozmowa"></label>
  <div class="two"><label>Dzień<input type="date" id="vidD" value="${dIso||iso(T0)}" min="${iso(T0)}" required></label><label>Godzina<input type="time" id="vidH" value="10:00" required></label></div>
  <label>Czas trwania<select id="vidLen"><option value="30">30 min</option><option value="60" selected>1 godz.</option><option value="90">1,5 godz.</option><option value="120">2 godz.</option></select></label>
  <label>Kogo zaprosić<input id="vidQ" placeholder="Szukaj osoby…" autocomplete="off"></label>
  ${['pk','rtm'].filter(co=>COK[co]).map(co=>`<div class="vgrp"><div class="vgh">${tag(co)}<button type="button" class="btn" data-vall="${co}">Zaznacz wszystkich</button></div><div class="checks">${vPpl(co).map(x=>`<label data-vq="${esc(x.name.toLowerCase())}"><input type="checkbox" name="vidP" value="${x.id}" data-co="${co}"> ${esc(x.name)}<small class="mut">${esc(x.role||'')}</small></label>`).join('')}</div></div>`).join('')}
  <button class="btn pri vcall">📹 Wyślij zaproszenia</button></form>`)}
const VST={accepted:['✅','zaakceptował(a)'],invited:['❓','jeszcze nie odpowiedział(a)'],declined:['❌','odrzucił(a)']};
function drVVis(id){const v=MY.find(x=>x.id===+id);if(!v)return;
  const rows=[];for(const [co,mid] of Object.entries(v.meetings||{})){const e=MEETS[co+'|'+mid];(e?.attendees||[]).forEach(a=>rows.push({r:repById(rid(co,a.userId)),st:a.status,co}))}
  const n=k=>rows.filter(x=>x.st===k).length;const start=new Date(v.d);start.setHours(0,v.t,0,0);const soon=Date.now()>start-15*60e3;
  openDr(`<h2 style="margin-top:6px">📹 ${esc(v.title)}</h2><p class="mut">${fdl(v.d)}, ${hm(v.t)} · ${v.duration||60} min · organizujesz Ty</p>
  <p style="font-size:13px">✅ ${n('accepted')} zaakceptowało · ❓ ${n('invited')} czeka · ❌ ${n('declined')} odrzuciło</p>
  <div style="margin:8px 0 14px">${rows.map(x=>`<div class="vst">${av(x.r,26)}<span>${esc(x.r.name)}</span>${tag(x.co)}<span class="s">${VST[x.st]?.[0]||''} ${VST[x.st]?.[1]||''}</span></div>`).join('')||'<p class="mut">Statusy pojawią się po odświeżeniu danych z CRM-ów.</p>'}</div>
  <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ${soon?'pri':''} vjoin" data-pvjoin="${esc(v.room)}">📹 Dołącz${soon?' teraz':''}</button><button class="btn" data-vcancel="${v.id}">Odwołaj wideorozmowę</button></div>`)}
function drCrmVid(key){const [co,id]=key.split('|');const e=MYCRM.find(x=>x.co===co&&String(x.id)===id);if(!e)return;const m=MEETS[key];const me=(m?.attendees||[]).find(a=>a.userId===HUB[co]);
  openDr(`<h2 style="margin-top:6px">📹 ${esc(e.title)}</h2><p class="mut">${fdl(e.at)}, ${hm(e.at.getHours()*60+e.at.getMinutes())} · ${tag(co)} organizuje <b>${esc(e.owner||'')}</b></p>
  <p>${me?.status==='invited'?'<b>Zaproszenie czeka na Twoją odpowiedź.</b> Po akceptacji dostaniesz przypomnienie.':me?.status==='accepted'?'✅ Zaakceptowane.':me?.status==='declined'?'❌ Odrzucone.':''}</p>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0"><button class="btn ${me?.status==='accepted'?'pri':''}" data-vrsvp="${key}|accepted">✅ Akceptuję</button><button class="btn" data-vrsvp="${key}|declined">❌ Odrzucam</button></div>
  <label class="form" style="display:block;margin:10px 0">⏰ Przypomnij mi<select data-vrem="${key}"><option value="">jak u organizatora</option><option value="15">15 min przed</option><option value="60">1 godz. przed</option><option value="1440">1 dzień przed</option></select></label>
  ${e.room&&me?.status!=='declined'?`<button class="btn pri vjoin" data-pvjoin="${esc(e.room)}">📹 Dołącz</button>`:''}`)}
function pvRing(n){if(document.querySelector('.vring'))return;const room=/\[\[wideo:([a-z0-9-]{10,64})\]\]/.exec(n.txt||'')?.[1];if(!room)return;
  const who=(n.txt.match(/📹 (.+?) zaprasza/)||[])[1]||'Rozmówca';const el=document.createElement('div');el.className='vring';
  el.innerHTML=`<div><div class="avr">${esc(who.split(' ').map(x=>x[0]).join('').slice(0,2))}</div><h3 style="margin:6px 0 2px">${esc(who)}</h3><p class="mut">zaprasza Cię na wideorozmowę 📹</p><div class="b"><button class="btn" data-x="no">Odrzuć</button><button class="btn pri vjoin" data-x="yes">📹 Dołącz</button></div></div>`;
  document.body.appendChild(el);api('POST','/api/notif/read',{}).catch(()=>{});
  let k=0;let ac=null;try{ac=new (window.AudioContext||window.webkitAudioContext)();ac.resume?.()}catch{}const beep=()=>{if(!el.isConnected)return;try{const t0=ac.currentTime+.02;[[659,0],[784,.17],[1047,.34],[659,.75],[784,.92],[1047,1.09]].forEach(([f,d])=>{const o=ac.createOscillator(),g=ac.createGain();o.type='sine';o.frequency.value=f;g.gain.setValueAtTime(.0001,t0+d);g.gain.linearRampToValueAtTime(.3,t0+d+.02);g.gain.exponentialRampToValueAtTime(.001,t0+d+.33);o.connect(g).connect(ac.destination);o.start(t0+d);o.stop(t0+d+.36)})}catch{}if(++k<16)setTimeout(beep,2800);else{el.remove();ac?.close?.()}};beep();
  el.addEventListener('click',ev=>{const b=ev.target.closest('[data-x]');if(!b)return;el.remove();ac?.close?.();if(b.dataset.x==='yes')pvJoin(room)})}
const RUNG=new Set();
setInterval(()=>{if(!D||document.hidden||!VIDON||ME.view)return;api('GET','/api/video/incoming').then(l=>{for(const n of l){if(RUNG.has(n.id))continue;RUNG.add(n.id);pvRing(n);break}}).catch(()=>{})},5e3);
document.addEventListener('click',async e=>{
  const t=e.target.closest('[data-pvjoin],[data-pvcall],[data-addvideo],[data-vvis],[data-crmvid],[data-vcancel],[data-vrsvp],[data-vall]');if(!t)return;
  e.preventDefault();e.stopPropagation();const d=t.dataset;
  if(d.pvjoin)return pvJoin(d.pvjoin);
  if(d.pvcall)return pvCall(+d.pvcall);
  if(d.addvideo!==undefined)return drVideoNew(d.addvideo);
  if(d.vvis)return drVVis(d.vvis);
  if(d.crmvid)return drCrmVid(d.crmvid);
  if(d.vall){const bx=[...document.querySelectorAll(`#vidForm input[data-co="${d.vall}"]`)];const on=!bx.every(x=>x.checked);bx.forEach(x=>{if(!x.closest('label').hidden)x.checked=on});return}
  if(d.vcancel){if(!confirm('Odwołać wideorozmowę? Zaproszeni dostaną powiadomienie.'))return;try{await api('DELETE','/api/visits/'+d.vcancel);closeDr();await reload(true);toast('Wideorozmowa odwołana')}catch(er){toast(er.message)}return}
  if(d.vrsvp){const [co,id,s2]=d.vrsvp.split('|');try{await api('POST',`/api/crm/${co}/lists/${id}/rsvp`,{status:s2});await reload(true);drCrmVid(co+'|'+id);toast(s2==='accepted'?'Zaakceptowano – rozmowa jest w Twoim kalendarzu':'Odrzucono zaproszenie')}catch(er){toast(er.message)}}
},true);
document.addEventListener('click',async e=>{const b=e.target.closest('#vForm [data-vk]');if(b){e.preventDefault();e.stopPropagation();vkSet(b.dataset.vk);return}
  const dn=e.target.closest('[data-vdone]');if(dn){e.stopPropagation();const m=MY.find(x=>x.id===+dn.dataset.vdone);try{await api('PATCH','/api/visits/'+dn.dataset.vdone,{done:!m?.done});closeDr();await reload(true);toast(m?.done?'Przywrócono do zrobienia':'Zrobione ✓')}catch(er){toast(er.message)}}},true);
/* Przypomnienia o moich wizytach w panelu: komunikat + powiadomienie systemowe (gdy panel jest otwarty, także w tle) */
function remAsk(){try{if('Notification' in window&&Notification.permission==='default')Notification.requestPermission()}catch{}}
function remCheck(){if(!D||typeof MY==='undefined')return;const now=Date.now();
  for(const v of MY){if(v.remind==null||!v.day||v.done)continue;const vt=v.allDay?'08:00':(v.time||'10:00');const at=new Date(`${v.day}T${vt}:00`).getTime();const k=`rem-${v.id}-${v.day}-${v.time}-${v.remind}`;
    if(now<at-v.remind*60e3||now>at+5*60e3||localStorage.getItem(k))continue;localStorage.setItem(k,'1');
    const txt=`${v.title}${v.client?' · '+v.client:''} – ${v.day===iso(new Date())?'dziś':fdl(pd(v.day))}${v.allDay?' (cały dzień)':' o '+v.time}`;
    toast('⏰ Przypomnienie: '+txt);
    try{if('Notification' in window&&Notification.permission==='granted'){const n=new Notification('⏰ Przypomnienie',{body:txt,tag:k,icon:'/icons/icon-192.png'});n.onclick=()=>{window.focus();location.hash='kalendarz'}}}catch{}}}
setInterval(remCheck,30e3);setTimeout(remCheck,5e3);
document.addEventListener('change',async e=>{const s3=e.target.closest('[data-myrem]');if(!s3)return;const v=s3.value===''?null:+s3.value;if(v)remAsk();
  try{await api('PATCH','/api/visits/'+s3.dataset.myrem,{remind:v});await reload(true);toast(v?'Przypomnienie ustawione ⏰':'Wyłączono przypomnienie')}catch(er){toast(er.message)}},true);
document.addEventListener('change',async e=>{const s2=e.target.closest('[data-vrem]');if(!s2)return;const [co,id]=s2.dataset.vrem.split('|');
  try{await api('POST',`/api/crm/${co}/lists/${id}/my-remind`,{remindBefore:s2.value===''?null:+s2.value});toast('Przypomnienie ustawione ⏰')}catch(er){toast(er.message)}},true);
document.addEventListener('input',e=>{if(e.target.id!=='vidQ')return;const q=e.target.value.trim().toLowerCase();document.querySelectorAll('#vidForm [data-vq]').forEach(l=>{l.style.display=!q||l.dataset.vq.includes(q)||l.querySelector('input').checked?'':'none'})});
document.addEventListener('submit',async e=>{if(e.target.id!=='vidForm')return;e.preventDefault();e.stopImmediatePropagation();
  const ids=[...document.querySelectorAll('#vidForm input[name=vidP]:checked')].map(x=>+x.value);if(!ids.length)return toast('Zaznacz przynajmniej jedną osobę');
  const b=e.target.querySelector('button.pri');if(b)b.disabled=true;
  try{await api('POST','/api/visits',{video:true,day:$('#vidD').value,time:$('#vidH').value,title:$('#vidT').value.trim(),duration:+$('#vidLen').value,tag:ids});closeDr();await reload(true);
    toast(`Wysłano zaproszenia: ${ids.length}. Każdy akceptuje w swoim CRM-ie – statusy zobaczysz po kliknięciu rozmowy w kalendarzu.`)}catch(er){if(b)b.disabled=false;toast(er.message)}},true);

/* ======================= ✉️ Wiadomości (wewnętrzna skrzynka) =======================
   Wątki żyją w CRM-ach (Polkrys / RTM); panel pisze i czyta przez konto techniczne zalogowanej osoby.
   Osoby panelu mają konta w CRM-ach („… (Panel centralny)”), więc wiadomości między nimi też idą przez CRM. */
const PM={box:'inbox',q:'',list:{pk:[],rtm:[]},open:null,thread:null,unread:0,ppl:null,err:{}};
const PM_RI={request:'📅',task:'✓',meeting:'🤝',client:'👤',complaint:'⚠',project:'🚩'};
const pmCos=()=>['pk','rtm'].filter(co=>COK[co]);
async function pmUnread(){let n=0;await Promise.all(pmCos().map(co=>api('GET',`/api/crm/${co}/mail/unread`).then(j=>{n+=j.count||0}).catch(()=>{})));if(n!==PM.unread){PM.unread=n;if(location.hash!=='#poczta')render()}}
setTimeout(pmUnread,5000);setInterval(pmUnread,60000);
async function pmPeople(){if(PM.ppl)return PM.ppl;const out=[];const seen=new Set();
  for(const co of pmCos()){let l=[];try{l=await api('GET',`/api/crm/${co}/mail/people`)}catch(e){}
    l.forEach(p=>{if(p.hub){const k=p.name;if(seen.has(k))return;seen.add(k);out.push({...p,co,grp:'panel'})}else out.push({...p,co,grp:co})})}
  return PM.ppl=out}
async function pmLoad(){PM.err={};await Promise.all(pmCos().map(co=>api('GET',`/api/crm/${co}/mail?box=${PM.box}&q=${encodeURIComponent(PM.q)}`).then(l=>{PM.list[co]=l}).catch(e=>{PM.list[co]=[];PM.err[co]=e.message})))}
const pmRef=(r,co,big)=>r?`<button type="button" class="pmref${big?' big':''}" data-pmref="${co}|${esc(r.type)}|${r.id}"><span style="font-size:20px">${PM_RI[r.type]||'📎'}</span><span style="flex:1;display:grid"><small class="mut">W sprawie: ${esc(r.typeName||'')} · ${CO[co]}</small><b>${esc(r.label||'')}</b></span><span class="pm-go">Otwórz ›</span></button>`:'';
V.poczta=()=>{
  if(!PM.loaded){PM.loaded=1;pmLoad().then(()=>{if(location.hash==='#poczta')render()})}
  const all=pmCos().flatMap(co=>(PM.list[co]||[]).map(t=>({...t,co}))).sort((a,b)=>b.lastAt-a.lastAt);
  const who=t=>{const o=t.members.filter(m=>!m.hub||m.name!==ME.name).filter(m=>m.name!==ME.name).map(m=>m.name.split(' ')[0]);return PM.box==='sent'?'Do: '+o.join(', '):(t.last&&t.last.from===ME.name?'Ty → '+o.join(', '):t.last?.from||'')};
  const ago=ms=>new Date(ms).toLocaleString('pl-PL',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'});
  const list=all.map(t=>`<button class="pm-it${t.unread?' unread':''}${PM.open&&PM.open.co===t.co&&PM.open.id===t.id?' on':''}" data-pmopen="${t.co}|${t.id}">
    <div class="pm-h"><b>${esc(who(t))}</b><small>${ago(t.lastAt)}</small></div>
    <div class="pm-s">${t.unread?'<i class="pm-dot"></i>':''}${esc(t.subject)}${t.count>1?` <span class="mut">(${t.count})</span>`:''}${t.files?' 📎':''} ${tag(t.co)}</div>
    ${t.ref?`<div class="pm-r">${PM_RI[t.ref.type]||''} ${esc(t.ref.label)}</div>`:''}<div class="pm-b mut">${esc(t.last?.body||'')}</div></button>`).join('')||`<p class="mut" style="padding:14px">${PM.loaded===1&&!all.length&&!Object.keys(PM.err).length?'Brak wiadomości.':'Brak wiadomości.'}</p>`;
  const errs=Object.entries(PM.err).map(([co,e])=>`<p class="mut" style="padding:0 14px">${CO[co]}: ${esc(e)}</p>`).join('');
  return `<div class="head"><div><h1>Wiadomości</h1><p>Wewnętrzna skrzynka: wiadomości z tematem i historią do osób z panelu, Polkrys i RTM. Możesz też pisać „w sprawie” prośby o termin – przycisk „✉️ Napisz w tej sprawie” jest w szczegółach prośby.</p></div><button class="btn pri" data-pmnew>✏️ Nowa wiadomość</button></div>
  <div class="pm card${PM.open?' has-open':''}"><div class="pm-side">
    <div class="ctabs" style="margin:10px 12px 8px">${[['inbox','📥 Odebrane'],['sent','📤 Wysłane'],['archive','🗄 Archiwum']].map(([b,l])=>`<button data-pmbox="${b}" class="${PM.box===b?'on':''}">${l}${b==='inbox'&&PM.unread?` <small class="fbadge">${PM.unread}</small>`:''}</button>`).join('')}</div>
    <input class="pm-q" id="pmQ" placeholder="Szukaj…" value="${esc(PM.q)}">${errs}<div class="pm-list">${list}</div></div>
    <div class="pm-main" id="pmMain">${PM.open?'<p class="mut" style="padding:20px">Wczytywanie…</p>':'<div class="pm-empty"><div style="font-size:44px">✉️</div><p>Wybierz wiadomość z listy albo napisz nową.</p></div>'}</div></div>`};
async function pmShow(co,id){PM.open={co,id};const box=$('#pmMain');if(!box)return render();
  document.querySelector('.pm')?.classList.add('has-open');
  let t;try{t=await api('GET',`/api/crm/${co}/mail/${id}`)}catch(e){box.innerHTML=`<p class="mut" style="padding:20px">${esc(e.message)}</p>`;return}
  PM.thread={...t,co};const it=document.querySelector(`[data-pmopen="${co}|${id}"]`);if(it){it.classList.remove('unread');it.querySelector('.pm-dot')?.remove()}
  const l0=(PM.list[co]||[]).find(x=>x.id===id);if(l0&&l0.unread){PM.unread=Math.max(0,PM.unread-1);l0.unread=0}
  const fmt=ms=>new Date(ms).toLocaleString('pl-PL',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'});
  const lastMine=[...t.messages].reverse().find(m=>m.mine);
  box.innerHTML=`<div class="pm-th"><button class="btn pm-back" data-pmback>‹ Wróć</button><h2 style="margin:0">${esc(t.subject)} ${tag(co)}</h2>
    <div class="pm-who">👥 ${t.members.map(m=>`<span class="tg">${esc(m.name===ME.name?'Ty':m.name)}${m.hub&&m.name!==ME.name?' · panel':''}</span>`).join(' ')}</div>${pmRef(t.ref,co,1)}
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-pmarch="${t.archived?0:1}">${t.archived?'↩ Przywróć':'🗄 Do archiwum'}</button><button class="btn" data-pmunr>● Nieprzeczytane</button></div></div>
    <div class="pm-msgs">${t.messages.map(m=>`<div class="pm-msg${m.mine?' mine':''}"><div class="pm-mh"><b>${esc(m.mine?'Ty':m.from)}</b><small class="mut">${fmt(m.at)}</small></div><div>${esc(m.body).replace(/\n/g,'<br>')}</div>
      ${m.files.length?`<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${m.files.map(f=>`<a class="btn" href="/api/crm/${co}/mail-file/${f.id}" target="_blank" rel="noopener">📎 ${esc(f.filename)}</a>`).join('')}</div>`:''}
      ${m===lastMine?`<small class="mut" style="display:block;margin-top:6px">${m.notReadBy.length?'✓ czeka na: '+esc(m.notReadBy.join(', ')):''}${m.readBy.length?(m.notReadBy.length?' · ':'')+'✓✓ przeczytali: '+esc(m.readBy.join(', ')):''}</small>`:''}</div>`).join('')}</div>
    <form class="pm-reply form" id="pmReply"><textarea id="pmRB" rows="3" placeholder="Odpowiedz… (Ctrl+Enter wysyła)"></textarea><div style="display:flex;gap:8px;align-items:center"><label class="btn">📎 Załącz<input type="file" id="pmRF" multiple hidden></label><small class="mut" id="pmRFn"></small><span style="flex:1"></span><button class="btn pri">Wyślij odpowiedź</button></div></form>`;
  const ms=box.querySelector('.pm-msgs');ms.scrollTop=ms.scrollHeight}
async function pmCompose(o={}){const ppl=await pmPeople();const chosen=new Map();(o.to||[]).forEach(p=>chosen.set(p.co+'|'+p.id,p));
  let prev=[];if(o.ref){try{prev=await api('GET',`/api/crm/${o.co}/mail?ref=${o.ref.type}:${o.ref.id}`)}catch(e){}}
  openDr(`<h2 style="margin-top:6px">${o.ref?'✉️ Napisz w tej sprawie':'✏️ Nowa wiadomość'}</h2>${o.ref?pmRef(o.ref,o.co):''}
  ${prev.length?`<div class="mut" style="font-size:12.5px;margin:6px 0">Wcześniejsze wiadomości w tej sprawie:</div>${prev.map(t=>`<button type="button" class="pmref" data-pmjump="${o.co}|${t.id}">✉️ <b>${esc(t.subject)}</b> <small class="mut">· ${t.count} wiad.</small></button>`).join('')}`:''}
  <form class="form" id="pmNew"><label>Do kogo *<input id="pmToQ" placeholder="Wpisz imię lub nazwisko…" autocomplete="off"></label><div id="pmToL" class="pm-tol" hidden></div><div id="pmTo" class="pm-to"></div>
  <label>Temat *<input id="pmS" maxlength="200" value="${esc(o.subject||'')}" required></label><label>Treść<textarea id="pmB" rows="7"></textarea></label>
  <label>Załączniki (opcjonalnie)<input type="file" id="pmF" multiple></label>
  <p class="mut" style="font-size:12.5px">Osoby z Polkrys i z RTM w jednej wiadomości: powstaną dwa wątki – osobno w każdym CRM-ie.</p><button class="btn pri" style="justify-self:start">Wyślij</button></form>`);
  PM.chosen=chosen;PM.composeRef=o.ref?{...o.ref,co:o.co}:null;pmDrawTo()}
function pmDrawTo(){const el=$('#pmTo');if(!el)return;el.innerHTML=[...PM.chosen.values()].map(p=>`<span class="tg ${p.grp==='panel'?'':p.co}" data-pmx="${p.co}|${p.id}" style="cursor:pointer">${esc(p.name)} ✕</span>`).join('')}
function pmDrawList(){const q=($('#pmToQ')?.value||'').trim().toLowerCase();const l=$('#pmToL');if(!l)return;
  const hits=(PM.ppl||[]).filter(p=>!PM.chosen.has(p.co+'|'+p.id)&&(!q||p.name.toLowerCase().includes(q))&&(!PM.composeRef||p.co===PM.composeRef.co)).slice(0,14);
  l.hidden=!hits.length;l.innerHTML=hits.map(p=>`<button type="button" data-pmadd="${p.co}|${p.id}">${esc(p.name)} ${p.grp==='panel'?'<span class="tg">Panel</span>':tag(p.co)}</button>`).join('')}
document.addEventListener('input',e=>{if(e.target.id==='pmToQ')pmDrawList();if(e.target.id==='pmQ'){clearTimeout(PM.qt);PM.qt=setTimeout(async()=>{PM.q=e.target.value.trim();await pmLoad();const pos=e.target.selectionStart;render();const i=$('#pmQ');if(i){i.focus();i.setSelectionRange(pos,pos)}},300)}});
document.addEventListener('focusin',e=>{if(e.target.id==='pmToQ')pmDrawList()});
document.addEventListener('change',e=>{if(e.target.id==='pmRF')$('#pmRFn').textContent=[...e.target.files].map(f=>f.name).join(', ')});
document.addEventListener('keydown',e=>{if(e.target.id==='pmRB'&&e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();$('#pmReply').requestSubmit()}});
function pmOpenRef(co,type,id){id=+id;closeDr();
  if(type==='request'){const q=REQ.find(x=>x.co===co&&x.lid===id);if(q)return drReq(q);return toast('Tej prośby nie ma już w kalendarzu panelu.')}
  if(type==='meeting'){const k=co+'|'+id;if(MEETS[k]&&typeof drCrmVid==='function'&&MEETS[k].video)return drCrmVid(k)}
  toast('Ta rzecz jest w '+CO[co]+' CRM – otwórz ją w CRM-ie.')}
document.addEventListener('click',e=>{const t=e.target.closest('[data-pmnew],[data-pmbox],[data-pmopen],[data-pmback],[data-pmarch],[data-pmunr],[data-pmref],[data-pmadd],[data-pmx],[data-pmjump],[data-pmmail]');
  if(!t){if(!e.target.closest('#pmToL,#pmToQ')&&$('#pmToL'))$('#pmToL').hidden=true;return}
  e.preventDefault();e.stopImmediatePropagation();const d=t.dataset;
  if('pmnew' in d){return pmCompose()}
  if(d.pmbox){PM.box=d.pmbox;PM.open=null;return pmLoad().then(render)}
  if(d.pmopen){const [co,id]=d.pmopen.split('|');document.querySelectorAll('.pm-it').forEach(b=>b.classList.toggle('on',b===t));return pmShow(co,+id)}
  if('pmback' in d){PM.open=null;document.querySelector('.pm')?.classList.remove('has-open');return}
  if(d.pmref){const [co,ty,id]=d.pmref.split('|');return pmOpenRef(co,ty,id)}
  if(d.pmjump){const [co,id]=d.pmjump.split('|');closeDr();PM.open={co,id:+id};location.hash='poczta';return setTimeout(()=>pmShow(co,+id),300)}
  if(d.pmadd){const p=PM.ppl.find(x=>x.co+'|'+x.id===d.pmadd);if(p)PM.chosen.set(d.pmadd,p);$('#pmToQ').value='';pmDrawTo();pmDrawList();return $('#pmToQ').focus()}
  if(d.pmx){PM.chosen.delete(d.pmx);return pmDrawTo()}
  if(d.pmmail){const [co,type,lid,rep,...lab]=d.pmmail.split('|');const label=lab.join('|');
    return pmPeople().then(ppl=>{const r=ppl.find(p=>p.co===co&&p.id===+rep);pmCompose({co,ref:{type,id:+lid,label,typeName:{request:'Prośba o termin',meeting:'Spotkanie'}[type]||''},to:r?[r]:[],subject:('W sprawie: '+label).slice(0,200)})})}
  if(d.pmarch)return busy(t,async()=>{await api('POST',`/api/crm/${PM.open.co}/mail/${PM.open.id}/archive`,{archived:d.pmarch==='1'});PM.open=null;await pmLoad();render();toast(d.pmarch==='1'?'Przeniesiono do archiwum':'Przywrócono')});
  if('pmunr' in d)return busy(t,async()=>{await api('POST',`/api/crm/${PM.open.co}/mail/${PM.open.id}/unread`,{});PM.open=null;await pmLoad();await pmUnread();render()});
},true);
document.addEventListener('submit',e=>{const f=e.target;if(f.id!=='pmNew'&&f.id!=='pmReply')return;e.preventDefault();e.stopImmediatePropagation();
  if(f.id==='pmReply')return busy(f.querySelector('.pri'),async()=>{const b=$('#pmRB').value.trim();const fl=$('#pmRF').files;if(!b&&!fl.length)return;
    const fd=new FormData();fd.append('body',b);[...fl].forEach(x=>fd.append('files',x));await api('POST',`/api/crm/${PM.open.co}/mail/${PM.open.id}/reply`,fd);await pmLoad();await pmShow(PM.open.co,PM.open.id)});
  return busy(f.querySelector('.pri'),async()=>{const by={};[...PM.chosen.values()].forEach(p=>{(by[p.co]=by[p.co]||[]).push(p.id)});
    if(!Object.keys(by).length)return toast('Wybierz, do kogo piszesz');const s=$('#pmS').value.trim();if(!s)return toast('Wpisz temat');
    let last=null;for(const [co,ids] of Object.entries(by)){const fd=new FormData();fd.append('subject',s);fd.append('body',$('#pmB').value);fd.append('to',ids.join(','));
      const r=PM.composeRef;if(r&&r.co===co){fd.append('refType',r.type);fd.append('refId',r.id);fd.append('refLabel',r.label||'')}
      [...$('#pmF').files].forEach(x=>fd.append('files',x));const j=await api('POST',`/api/crm/${co}/mail`,fd);last={co,id:j.id}}
    closeDr();toast(Object.keys(by).length>1?'Wysłano (osobno do Polkrys i RTM)':'Wiadomość wysłana');PM.box='sent';PM.open=last;await pmLoad();if(location.hash!=='#poczta')location.hash='poczta';else render();setTimeout(()=>pmShow(last.co,last.id),200)})},true);
(()=>{const s=document.createElement('style');s.textContent=`.pm{display:grid;grid-template-columns:minmax(280px,380px) 1fr;min-height:calc(100vh - 230px);padding:0;overflow:hidden}
.pm-side{border-right:1px solid var(--line);display:flex;flex-direction:column;min-height:0}.pm-q{margin:0 12px 8px;padding:9px 12px;border:1px solid var(--line);border-radius:10px;font:inherit;background:transparent;color:inherit}
.pm-list{overflow:auto;flex:1}.pm-it{all:unset;box-sizing:border-box;display:block;width:100%;padding:10px 14px;border-top:1px solid var(--line);cursor:pointer}.pm-it:hover{background:color-mix(in srgb,var(--acc) 6%,transparent)}.pm-it.on{background:color-mix(in srgb,var(--acc) 12%,transparent)}
.pm-h{display:flex;justify-content:space-between;gap:8px;font-size:13px}.pm-s{font-size:14px;margin-top:2px}.pm-it.unread .pm-s,.pm-it.unread .pm-h b{font-weight:800}.pm-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#e8590c;margin-right:6px}
.pm-r{font-size:12px;color:var(--acc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pm-b{font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pm-main{display:flex;flex-direction:column;min-height:0}.pm-empty{margin:auto;text-align:center;padding:30px}.pm-th{padding:14px 18px;border-bottom:1px solid var(--line);display:grid;gap:8px}.pm-back{display:none;justify-self:start}
.pm-msgs{flex:1;overflow:auto;padding:14px 18px;display:grid;gap:12px;align-content:start;max-height:52vh}.pm-msg{border:1px solid var(--line);border-radius:12px;padding:10px 14px}.pm-msg.mine{background:color-mix(in srgb,var(--acc) 7%,transparent)}
.pm-mh{display:flex;justify-content:space-between;margin-bottom:6px}.pm-reply{border-top:1px solid var(--line);padding:12px 18px}.pm-reply textarea{width:100%}
.pmref{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:10px;border:1px solid color-mix(in srgb,var(--acc) 35%,transparent);background:color-mix(in srgb,var(--acc) 6%,transparent);cursor:pointer;width:100%;margin:6px 0}.pm-go{font-size:12.5px;color:var(--acc)}
.pm-tol{border:1px solid var(--line);border-radius:10px;max-height:220px;overflow:auto}.pm-tol button{all:unset;display:block;box-sizing:border-box;width:100%;padding:8px 12px;cursor:pointer}.pm-tol button:hover{background:color-mix(in srgb,var(--acc) 8%,transparent)}
.pm-to{display:flex;flex-wrap:wrap;gap:6px}
@media(max-width:820px){.pm{grid-template-columns:1fr}.pm.has-open .pm-side{display:none}.pm:not(.has-open) .pm-main{display:none}.pm-back{display:inline-flex}}`;document.head.appendChild(s)})();

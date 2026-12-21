# Buduje public/index.html z makiety (makieta.html) + adapter.js (dane z API) + boot.js (logika panelu).
# Uruchom z dowolnego miejsca:  python3 src/build.py
import re, sys, os
P = os.path.dirname(os.path.abspath(__file__)) + '/'
SRC = P + 'makieta.html'
OUT = os.path.join(P, '..', 'public', 'index.html')
s = open(SRC, encoding='utf-8').read()

def rep(old, new, count=1):
    global s
    n = s.count(old)
    if n != count:
        raise SystemExit(f'expected {count} got {n}: {old[:90]!r}')
    s = s.replace(old, new)

# 1) sekcja danych przykładowych -> pomocnicze funkcje z makiety + adapter
a = s.index('/* ---------- dane przykładowe ---------- */')
b = s.index('/* ---------- stan ---------- */')
KEEP = ['const T0', 'const day=', 'const monday', 'const fd=', 'const fdl', 'const hm=', 'const AWT', 'const awayOn', 'const awayNext', 'const awLbl', 'const awBadge',
        'const TL=', 'const SL=', 'const MST', 'const sTot', 'const curStage', 'const pPct', 'const pjCo', 'const mth', 'const MET', 'const gVal', 'const gCo', 'const its',
        'const pDone', 'const tCnt', 'const tDone', 'const iso=', 'const pd=', 'const pt=', 'const same', 'const dm=', 'const KIND', 'const RQS', 'const when', 'const rqTitle',
        'const ago2', 'const hAgo', 'const GROUPS']
kept = [ln for ln in s[a:b].split('\n') if any(ln.startswith(k) for k in KEEP)]
missing = [k for k in KEEP if not any(ln.startswith(k) for ln in kept)]
if missing: raise SystemExit(f'missing helpers: {missing}')
helpers = '\n'.join(kept)
helpers = helpers.replace('const T0=new Date();', 'let T0=new Date();')
helpers = re.sub(r"const KIND=\{[^}]*\};", "const KIND={client:'Spotkanie u klienta',trip:'Wspólny wyjazd w teren',office:'Spotkanie ze mną',call:'Rozmowa telefoniczna'};", helpers)
s = s[:a] + '/* ---------- pomocnicze ---------- */\n' + helpers + '\n' + open(P + 'adapter.js', encoding='utf-8').read() + '\n' + s[b:]

# 2) stan
rep("const repById=id=>REPS.find(r=>r.id===id);\n", '')
rep("chat:1,rkTab", "chat:0,rkTab")
a = s.index('function stats(r,from,to){let m=0')
b = s.index('\n', s.index('\n', a) + 1)
s = s[:a] + '/* stats(): w adapterze */' + s[b:]

# 3) widoki
rep("VIEWS=[['start','Ekran startowy']", "VIEWS=[['start','Ekran startowy']")
rep(",['czat','Czat'],['rozwiazanie','Jak to działa']]", ",['czat','Czat'],['poczta','Wiadomości'],['pliki','Pliki']]")
rep("['projekty','Projekty'],", "['projekty','Projekty'],['pomysly','Pomysły'],")
rep("odświeżone 2 min temu", "odświeżone ${updAgo()}")
rep('\n  <p class="sample">Makieta: wszystkie osoby, klienci i liczby są przykładowe.</p>', '')
rep("esc(r.name.split(' ')[0]+' '+r.name.split(' ')[1][0]+'.')", "esc(shortN(r.name))")
rep('${q.status===\'pending\'?`<button class="btn" data-prev="${q.id}">Odpowiedz jako handlowiec (test)</button>`:\'\'}', '')
rep('${q.status===\'pending\'?`<button class="btn pri" data-prev="${q.id}">Odpowiedz jako handlowiec (test)</button>`:\'\'}', '')
rep("'<span class=\"mut\">2 godz. temu</span>'", "'<span class=\"mut\">'+(r.seen?ago2(r.seen):'jeszcze się nie logował(a)')+'</span>'")
rep("'<span class=\"mut\">wczoraj</span>'", "'<span class=\"mut\">'+(u.seen?ago2(u.seen):'–')+'</span>'")
rep("'Start: '+(r.co==='pk'?'Polkrys':'RTM, Ośno')", "'Start: '+(rt.start||CO[r.co])")
rep('title="Test: odhacz za handlowca"', 'title="Odhacz ręcznie"')
rep('<p class="mut" style="font-size:12px">Kliknięcie zadania odhacza je tak, jakby zrobił to handlowiec w CRM-ie (test). Kierownik dostaje powiadomienie.</p>',
    '<p class="mut" style="font-size:12px">Zadanie etapu trafia do CRM-u wybranej osoby (Pulpit → „Zadania od ${esc(ME.name)}”) i odhacza się samo, gdy osoba je wykona. Możesz też odhaczyć je ręcznie.</p>')
rep('Zapisuje się sama. Widzą ją tylko kierownicy.', 'Zapisuje się sama. Widzisz ją tylko Ty.')
rep("if(e.client===c.full)ev.push(e)", "if(e.lid===c.cid&&r.co===c.co)ev.push(e)")
rep("FEED.filter(f=>f.client===c.full)", "FEED.filter(f=>f.co===c.co&&f.cid===c.cid).slice(0,10)")
rep("REKL.filter(k=>k.client===c.full)", "REKL.filter(k=>k.co===c.co&&k.cid===c.cid)")
rep('<p class="mut">Pełna historia notatek jest w CRM-ie (podgląd ostatnich 10 wpisów w wersji docelowej).</p>', '<p class="mut">Brak notatek z ostatnich miesięcy. Pełna historia jest w CRM-ie.</p>')
rep('<dt>Ostatni kontakt</dt><dd>${c.last} dni temu</dd>', '<dt>Ostatnia notatka</dt><dd>${c.last>=999?\'brak\':c.last+\' dni temu\'}</dd>${c.status?`<dt>Status w CRM</dt><dd>${esc(c.status)}</dd>`:\'\'}${c.phone?`<dt>Telefon</dt><dd><a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></dd>`:\'\'}')
rep('<button class="btn" data-crm="${c.co}">Otwórz w CRM</button>', '<button class="btn" data-crm="${c.co}|${c.cid}">Otwórz w CRM</button>')
rep('<button class="btn" data-crm="${k.co}">Otwórz w CRM</button>', '<button class="btn" data-crm="${k.co}|${k.cid||\'\'}">Otwórz w CRM</button>')
rep('<button class="btn" data-crm="${e.rep.co}">Otwórz klienta w CRM</button>', '${e.lid?`<button class="btn" data-crm="${e.rep.co}|${e.lid}">Otwórz klienta w CRM</button>`:\'\'}')
rep('<h2 style="margin-top:6px">Reklamacja ${k.id}</h2>', '<h2 style="margin-top:6px">Reklamacja ${esc(k.num)}</h2>')
rep('<small class="mut">${k.id} · ${fd(day(k.d))} · ${esc(k.who)}</small>', '<small class="mut">${esc(k.num)} · ${fd(day(k.d))} · ${esc(k.who)}</small>')
rep('<b>${k.id}</b> <span class="st ${k.st}">', '<b>${esc(k.num)}</b> <span class="st ${k.st}">')
rep('<button class="btn" data-tprev="${t.id}|${i}">Odhaczaj jako ${esc(r.name.split(\' \')[0])} (test)</button>', '')
rep('data-remind="${i}"', 'data-remind="${t.id}|${i}"')
rep('function drNotif(){NOTIF.forEach(n=>n.read=1);', 'function drNotif(){')
rep('<button type="button" class="btn" data-ackdemo="${n.id}">Symuluj: ktoś kliknął „Przeczytałem”</button>', '')
rep("${r.on?'online':'ostatnio 2 godz. temu'}", "${r.on?'online':r.seen?'ostatnio '+ago2(r.seen):''}")
rep("(Profil → Nieobecność)", "(menu → „🌴 Nieobecność / urlop”)")
rep("function drReqForm(rid,dIso){rid=rid||1;", "function drReqForm(rid,dIso){rid=rid||REPS[0]?.id;if(!rid)return toast('Brak handlowców w CRM-ach');")
rep("const clOpts=rid=>{const r=repById(rid);return `<option value=\"\">Bez klienta</option>${CL[r.co].map(c=>`<option>${esc(c)}</option>`).join('')}",
    "const clOpts=rid=>{const r=repById(rid);return `<option value=\"\">Bez klienta</option>${CLIENTS[r.co].filter(c=>c.owner.id===r.id).map(c=>`<option value=\"${c.cid}\">${esc(c.full)}</option>`).join('')}")
rep("[...MYCL.map(c=>c.name+', '+c.city),...CL.pk,...CL.rtm]", "[...MYCL.map(c=>c.name+(c.city?', '+c.city:'')),...CLIENTS.pk.map(c=>c.full),...CLIENTS.rtm.map(c=>c.full)]")
rep("Co poniedziałek o 7:00 raport tygodniowy przychodzi na e-mail, 1. dnia miesiąca raport miesięczny.", "Przycisk „Excel” pobiera tabelę (CSV otwiera się w Excelu), „PDF” otwiera wydruk, w którym wybierasz „Zapisz jako PDF”.")
# „Moi klienci”: bez pola Etap (decyzja dyrektora)
rep("<div class=\"two\"><label>Etap<select id=\"mcStage\">${MST.map(x=>`<option${c?.stage===x?' selected':''}>${x}</option>`).join('')}</select></label><label>Następny kontakt", "<div class=\"two\"><label>Następny kontakt")
rep("<th>Dotyczy</th><th>Etap</th>", "<th>Dotyczy</th>")
rep("<td>${tag(c.co)}</td><td><span class=\"st prog\">${esc(c.stage)}</span></td>", "<td>${tag(c.co)}</td>")
rep("colspan=\"8\" class=\"mut\">Nie masz jeszcze swoich klientów", "colspan=\"7\" class=\"mut\">Nie masz jeszcze swoich klientów")
rep("<dt>Etap</dt><dd>${esc(c.stage)}</dd>", "")
rep("stage:$('#mcStage').value,", "")

# start: prawdziwe adresy CRM-ów
a = s.index("const DOM='grupa-crm.pl';")
b = s.index('const isDark=')
s = s[:a] + r"""const startHtml=()=>{const pub=co=>(D?.cos?.[co]?.pub||'').replace(/^https?:\/\//,'');const ini2=(ME.name||'?').split(' ').map(x=>x[0]).join('').slice(0,2).toUpperCase();
 const pl=(n,a,b,c)=>n===1?a:(n%10>=2&&n%10<=4&&(n%100<10||n%100>=20))?b:c;
 const ARR='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
 const nReq=REQ.filter(q=>q.status==='counter').length, nMsg=Object.values(UNREAD).reduce((a,b)=>a+b,0), nTask=TASKS.filter(t=>!tDone(t)).length;
 const today=co=>REPS.filter(r=>r.co===co).reduce((a,r)=>a+eventsFor(r,T0).length,0);
 const nRk=REKL.filter(k=>k.co==='pk'&&k.st==='new').length, nCold=CLIENTS.rtm.filter(c=>c.last>=45).length;limNow();
 const rkChip=co=>`${RKO[co]||0} ${pl(RKO[co]||0,'otwarta reklamacja','otwarte reklamacje','otwartych reklamacji')}`;
 const dt=new Date().toLocaleDateString('pl-PL',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
 const card=(co,cls,tag,name,desc,chips,btn)=>`<section class="stc ${cls}"><div class="stc-h">${lg(co,0)}<span class="stc-tag">${tag}</span></div><div class="stc-b"><h2>${name}</h2><p>${desc}</p><div class="stc-chips">${chips.map(x=>`<span>${x}</span>`).join('')}</div>
  <div class="stc-go"><a class="stc-btn" href="${esc(D?.cos?.[co]?.pub||'#start')}" target="_blank" rel="noopener">${btn} ${ARR}</a><span>${esc(pub(co)||'adres do ustawienia w .env')}</span></div></div></section>`;
 return `<div class="st"><header class="st-top"><div class="st-in">${lg('pk',1)}<span class="st-sep"></span><span class="st-grp">Grupa Polkrys · system sprzedaży</span>
  <div class="st-me"><button type="button" class="st-who" data-acct title="Moje konto"><span class="st-av">${esc(ini2)}</span><span><b>${esc(ME.name)}</b><small>${esc(ME.title||ME.kindName||'Panel centralny')}</small></span></button><button type="button" class="st-out" data-logout>Wyloguj</button></div></div></header>
 <main class="st-main"><div class="st-hi"><span class="st-date">${esc(dt)}</span><h1>Dzień dobry. Gdzie dziś pracujesz?</h1><p>Panel centralny zbiera dane z obu CRM-ów. Do każdego CRM-u logujesz się swoim kontem w tym CRM-ie.</p></div>
 <section class="st-hub"><div class="st-hub-t"><span class="st-badge">Kierownictwo</span><h2>Panel centralny</h2><p>Oba CRM-y w jednym miejscu: kalendarze handlowców, zadania, cele, ${LIM?'':'raporty, '}ogłoszenia, czat i pliki.</p>
  <div class="stc-go"><a class="st-open" href="#przeglad">Otwórz panel ${ARR}</a><span>${esc(location.host)}</span></div></div>
  <div class="st-nums"><a href="#kalendarz"><b>${nReq}</b><span>${pl(nReq,'sprawa','sprawy','spraw')} do akceptacji</span></a><a href="#czat"><b>${nMsg}</b><span>${pl(nMsg,'nowa wiadomość','nowe wiadomości','nowych wiadomości')}</span></a><a href="#zadania"><b>${nTask}</b><span>${pl(nTask,'zadanie','zadania','zadań')} w toku</span></a></div></section>
 <div class="st-cos">${card('pk','pk','Producent opakowań','Polkrys CRM','Klienci i notatki, oferty PDF, kalkulatory kartonów, kalendarz i trasy handlowców.',[`${today('pk')} w kalendarzach dziś`,PRIVL.pk==='full'?`${nRk} ${pl(nRk,'nowa reklamacja','nowe reklamacje','nowych reklamacji')}`:rkChip('pk')],'Przejdź do Polkrys CRM')}
 ${card('rtm','rtm','Hurtownia opakowań','RTM CRM','Klienci i notatki, kalendarz, trasy handlowców i reklamacje hurtowni RTM Opakowania.',[`${today('rtm')} w kalendarzach dziś`,PRIVL.rtm==='full'?`${nCold} ${pl(nCold,'klient','klientów','klientów')} bez kontaktu 45+ dni`:rkChip('rtm')],'Przejdź do RTM CRM')}</div>
 ${['pk','rtm'].filter(c=>D&&!COK[c]).map(c=>`<p class="st-err">${CO[c]} CRM nie odpowiada: ${esc(D.cos[c].err||'')}</p>`).join('')}</main>
 <footer class="st-foot"><div class="st-in"><span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>Połączenie szyfrowane</span><span>Polkrys sp. z o.o. · RTM Opakowania</span></div></footer></div>`};
""" + s[b:]

# render: bez danych nic nie rysuj, baner o niedostępnym CRM, ładowanie czatu
rep('#start{display:none;min-height:100%;padding:clamp(24px,5vw,64px) max(5vw,16px);background:var(--page)}', r'''#start{display:none;min-height:100%;padding:0;background:#F2F4F7;color:#1C2433}
html:has(body.onstart),body.onstart{overflow-x:hidden}
div.st{min-height:100vh;display:flex;flex-direction:column;white-space:normal}.st-nums{align-self:center}.st-in{max-width:1180px;margin:0 auto;padding:14px 32px;display:flex;align-items:center;gap:20px;flex-wrap:wrap}
.st-top{background:#002776;color:#fff}.st-top img{height:34px;width:auto;display:block}.st-sep{width:1px;height:26px;background:#ffffff40}.st-grp{font-size:13px;font-weight:500;color:#C9D7F0}
.st-me{margin-left:auto;display:flex;align-items:center;gap:12px}.st-who{display:flex;align-items:center;gap:12px;background:none;border:0;color:#fff;cursor:pointer;text-align:left;font:inherit;padding:4px;border-radius:10px;min-height:44px}.st-who:hover{background:#ffffff14}
.st-who b{display:block;font-size:13px;font-weight:600;line-height:1.25}.st-who small{font-size:11px;color:#C9D7F0}.st-av{width:38px;height:38px;border-radius:50%;background:#009BE1;display:grid;place-items:center;font-weight:700;font-size:13px}
.st-out{font:inherit;font-size:12px;color:#fff;background:none;border:1px solid #ffffff5c;border-radius:8px;padding:9px 14px;cursor:pointer;min-height:40px}.st-out:hover{background:#ffffff14}
.st-main{flex:1;width:100%;max-width:1180px;margin:0 auto;padding:44px 32px 36px;box-sizing:border-box;display:flex;flex-direction:column;gap:28px}
.st-date{font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#5A6B85}.st-hi h1{font-size:30px;line-height:1.2;color:#002776;margin:8px 0}.st-hi p{margin:0;font-size:16px;color:#4A5568;max-width:680px}
.st-hub{background:#002776;color:#fff;border-radius:18px;padding:34px 36px;display:flex;flex-wrap:wrap;gap:32px;box-shadow:0 6px 20px #0027762e}.st-hub-t{flex:1 1 380px;display:flex;flex-direction:column;gap:14px;min-width:0}
.st-badge{align-self:flex-start;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#002776;background:#4CB9EA;border-radius:6px;padding:5px 10px}.st-hub h2{font-size:26.5px;color:#fff}.st-hub p{margin:0;font-size:14px;line-height:1.55;color:#D3DEF2;max-width:460px}
.stc-go{display:flex;align-items:center;gap:16px;flex-wrap:wrap;margin-top:auto;padding-top:8px}.stc-go>span{font-size:12px;color:#5A6B85}.st-hub .stc-go>span{color:#9FB4DA}
.st-open,.stc-btn{display:inline-flex;align-items:center;gap:10px;text-decoration:none;font-weight:600;font-size:14px;border-radius:10px;padding:12px 20px;min-height:44px;box-sizing:border-box}.st-open{background:#fff;color:#002776}.st-open:hover{background:#E6EEFB}
.st-nums{flex:1 1 420px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;min-width:0}.st-nums a{background:#0B3A8F;border-radius:12px;padding:18px;display:flex;flex-direction:column;gap:6px;color:#fff;text-decoration:none}.st-nums a:hover{background:#12459F}.st-nums b{font-size:26.5px}.st-nums span{font-size:12px;line-height:1.4;color:#C9D7F0}
.st-cos{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:24px}.stc{background:#fff;border:1px solid #D9E1EC;border-radius:18px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 2px 8px #1018280d;transition:box-shadow .15s}.stc:hover{box-shadow:0 10px 28px #0027761f}
.stc-h{padding:24px 30px;display:flex;align-items:center;justify-content:space-between;gap:12px}.stc-h img{height:40px;width:auto}.stc-h img.rl{height:48px}.stc-tag{font-size:11px;font-weight:600;border-radius:6px;padding:5px 10px}
.stc-b{padding:26px 30px 30px;display:flex;flex-direction:column;gap:14px;flex:1}.stc-b h2{font-size:19.5px}.stc-b p{margin:0;font-size:14px;line-height:1.55;color:#4A5568}.stc-chips{display:flex;gap:10px;flex-wrap:wrap}.stc-chips span{font-size:12px;border-radius:8px;padding:6px 10px;border:1px solid}
.stc.pk .stc-h{background:#EEF5FC;border-bottom:1px solid #DDEBF8}.stc.pk .stc-tag{color:#002776;background:#DDEBF8}.stc.pk h2{color:#002776}.stc.pk .stc-chips span{color:#002776;background:#F2F6FB;border-color:#DDEBF8}.stc.pk .stc-btn{background:#002776;color:#fff}.stc.pk .stc-btn:hover{background:#001a52}
.stc.rtm{border-color:#E6DFCF}.stc.rtm .stc-h{background:#FDF4E3;border-bottom:1px solid #F1E4C8}.stc.rtm .stc-tag{color:#004438;background:#DCEFE4}.stc.rtm h2{color:#004438}.stc.rtm .stc-chips span{color:#004438;background:#EEF7F1;border-color:#DCEFE4}.stc.rtm .stc-btn{background:#004438;color:#fff}.stc.rtm .stc-btn:hover{background:#002e26}.stc.rtm .stc-go>span{color:#5A6B5F}
.st-err{margin:0;color:#B42318;font-weight:600}.st-foot{border-top:1px solid #DDE3EC;background:#fff;font-size:12px;color:#5A6B85}.st-foot .st-in{justify-content:space-between}.st-foot span{display:inline-flex;align-items:center;gap:8px}
@media(max-width:600px){.st-in,.st-main{padding-left:16px;padding-right:16px}.st-grp,.st-sep{display:none}.st-hi h1{font-size:23px}.st-hub{padding:24px 20px}.st-nums{grid-template-columns:minmax(0,1fr)}.st-cos{grid-template-columns:minmax(0,1fr)}.stc-h,.stc-b{padding-left:20px;padding-right:20px}.st-who span:last-child{display:none}}''')
rep("function render(){\n", "function render(){if(!D)return;\n")
rep("$('#main').innerHTML=V[v]();", "$('#main').innerHTML=crmBanner()+V[v]();if(v==='czat'&&typeof st.chat==='number'&&!CHAT[st.chat])chatOpen(st.chat);")
rep("const openDr=h=>{$('#dr').innerHTML=", "const openDr=h=>{$('#dr').classList.remove('wide');$('#dr').innerHTML=")
# konto w stopce paska bocznego, stan połączenia w górnym pasku
rep('<button class="who" data-thm><div class="av" style="background:#59616d">JK</div><div><b style="font-size:13px">Jan Kierownik</b><br><small style="color:var(--sideM)">Motyw kolorystyczny ›</small></div></button>',
    '<button class="who" data-acct><div class="av" id="meAv" style="background:#59616d"></div><div><b style="font-size:13px" id="meName"></b><br><small style="color:var(--sideM)">Moje konto ›</small></div></button>')
rep('<div class="sync"><span><i class="dot" style="background:var(--pk)"></i>Polkrys CRM · połączono</span><span><i class="dot" style="background:var(--rtm)"></i>RTM CRM · połączono</span></div>', '<div class="sync" id="sync"></div>')
rep("$('#main').innerHTML=crmBanner()+V[v]();", "$('#meName').textContent=ME.name;$('#meAv').textContent=(ME.name||'?').split(' ').map(x=>x[0]).join('').slice(0,2);$('#sync').innerHTML=['pk','rtm'].map(c=>`<span title=\"${esc(D.cos[c].err||'')}\"><i class=\"dot\" style=\"background:${COK[c]?`var(--${c})`:'var(--bad)'}\"></i>${CO[c]} CRM · ${COK[c]?'połączono':'brak połączenia'}</span>`).join('');$('#main').innerHTML=crmBanner()+V[v]();")
# selektor kliknięć makiety -> MOCKSEL dla przechwytywania
m = re.search(r"const t=e\.target\.closest\('(\[data-cnote\],\[data-ackrem\][^']*)'\);", s)
if not m: raise SystemExit('no MOCKSEL')
sel = m.group(1)
# tytuł strony
s = re.sub(r'<title>[^<]*</title>', '<title>Panel centralny · Polkrys + RTM</title>', s, count=1)
# style dodatkowe
rep('</style>', '.dr.wide{width:min(960px,100vw)}\n@media print{.side,.top,.dr,.ov,.toast,#perSeg,#rptF,[data-x]{display:none!important}main{padding:0!important}}\n</style>')
# kod panelu na końcu skryptu
rep("v!=='klienci'&&st.q.length>2", "v!=='klienci'&&v!=='pliki'&&v!=='poczta'&&st.q.length>2")

# Wideorozmowy: kalendarz (wizyty wideo, zaproszenia z CRM-ów), czat
rep(" for(const m of MY)if(same(m.d,d))o.push({t:m.t,k:m.tag.length&&m.tag.every(i=>repById(i).co===repById(m.tag[0]).co)&&false?repById(m.tag[0]).co:'visit',a:`data-ev=\"M${m.id}\"`,l:m.title,",
    " for(const m of MY)if(same(m.d,d))o.push({t:m.t,k:m.tag.length&&m.tag.every(i=>repById(i).co===repById(m.tag[0]).co)&&false?repById(m.tag[0]).co:'visit',a:m.video?`data-vvis=\"${m.id}\"`:`data-ev=\"M${m.id}\"`,l:(m.video?'📹 ':({meet:'🤝 ',visit:'🤝 ',event:'📅 ',priv:'📅 ',rem:'⏰ ',task:m.done?'✅ ':'✓ '}[m.kind]||''))+m.title,")
rep("o.push({t:e.type==='meeting'?e.at.getHours()*60+e.at.getMinutes():null,k:e.co,a:'',l:`${e.type==='meeting'?(e.pending?'zaproszenie: ':'spotkanie: '):e.type==='task'?'zadanie: ':'przypomnienie: '}${e.title}`,",
    "if(!(e.video&&e.mine)&&!(e.type==='meeting'&&MY.some(m=>m.meetings&&String(m.meetings[e.co])===String(e.id))))o.push({t:e.type==='meeting'?e.at.getHours()*60+e.at.getMinutes():null,k:e.co,pend:e.pending&&e.video?1:0,a:e.video?`data-crmvid=\"${e.co}|${e.id}\"`:'',l:`${e.video?'📹 ':''}${e.type==='meeting'?(e.pending?'zaproszenie: ':e.video?'wideorozmowa: ':'spotkanie: '):e.type==='task'?'zadanie: ':'przypomnienie: '}${e.title}`,")
rep("<b class=\"calT\">%%CALT%%</b>${me?'<button class=\"btn\" data-addvisit=\"\">Dodaj wydarzenie</button>':''}",
    "<b class=\"calT\">%%CALT%%</b>${me?'<button class=\"btn\" data-addvisit=\"\">Dodaj wydarzenie</button>':''}${VIDON?'<button class=\"btn vcall\" data-addvideo=\"\">📹 Zaplanuj wideorozmowę</button>':''}")
rep("${st.calTab==='me'?`<button class=\"btn pri\" data-addvisit=\"${dIso}\">Dodaj wydarzenie</button>`:''}${d>=T0?",
    "${st.calTab==='me'?`<button class=\"btn pri\" data-addvisit=\"${dIso}\">Dodaj wydarzenie</button>`:''}${VIDON&&d>=T0?`<button class=\"btn vcall\" data-addvideo=\"${dIso}\">📹 Wideorozmowa</button>`:''}${d>=T0?")
rep("const msgs=(CHAT[cur]||[]).map(([me,t,w])=>`<div class=\"m${me?' me':''}\">${esc(t)}<small>${esc(w)}</small></div>`).join('');",
    "const msgs=(CHAT[cur]||[]).map(([me,t,w,vr])=>vr?`<div class=\"m${me?' me':''} vmsg\"><b>📹 Wideorozmowa</b><br><span>${me?'Zaprosiłeś(-aś) do rozmowy':'zaprasza Cię do rozmowy'}</span><br><button class=\"btn vjoin\" data-pvjoin=\"${vr}\">📹 Dołącz</button><small>${esc(w)}</small></div>`:`<div class=\"m${me?' me':''}\">${esc(t)}<small>${esc(w)}</small></div>`).join('');")
rep("<br><small class=\"mut\">${r.on?'online':r.seen?'ostatnio '+ago2(r.seen):''}</small></div>`",
    "<br><small class=\"mut\">${r.on?'online':r.seen?'ostatnio '+ago2(r.seen):''}</small></div>${VIDON?`<button class=\"btn vcall\" data-pvcall=\"${r.id}\" style=\"margin-left:auto\">📹 Połącz wideo</button>`:''}`")
# Status pracowników: wszyscy z CRM-ów (handlowcy, administratorzy, BOK…), nie tylko handlowcy
rep("function drAway(){const now=REPS.filter(r=>awayOn(r,T0))", "function drAway(){const now=staff().filter(r=>awayOn(r,T0))")
rep("const row=(r,a)=>`<div class=\"awr\" data-rep=\"${r.id}\">", "const row=(r,a)=>`<div class=\"awr\"${REPS.includes(r)?` data-rep=\"${r.id}\"`:''}>")
rep("${REPS.filter(r=>!awayOn(r,T0)).sort((a,b)=>(b.on?1:0)-(a.on?1:0)).map(r=>`<span class=\"pill\" data-rep=\"${r.id}\" style=\"display:inline-flex;gap:6px;align-items:center;cursor:pointer\" title=\"${r.on?'Zalogowany teraz':'Niezalogowany'}\">${av(r,22)}${esc(r.name.split(' ')[0])}", "${staff().filter(r=>!awayOn(r,T0)).sort((a,b)=>(b.on?1:0)-(a.on?1:0)||a.name.localeCompare(b.name,'pl')).map(r=>`<span class=\"pill\"${REPS.includes(r)?` data-rep=\"${r.id}\"`:''} style=\"display:inline-flex;gap:6px;align-items:center;cursor:pointer\" title=\"${esc(r.role||'Handlowiec')} · ${CO[r.co]}${r.on?' · zalogowany teraz':''}\">${av(r,22)}${esc(r.name)} ${tag(r.co)}")
rep("{const now=REPS.filter(r=>awayOn(r,T0));", "{const now=staff().filter(r=>awayOn(r,T0));")

rep("attributeFilter:['data-theme']});\nrender();\n}\n</script>", "attributeFilter:['data-theme']});\n" + f"const MOCKSEL='{sel}';\n" + open(P + 'boot.js', encoding='utf-8').read() + "\n}\n</script>")
# start: makieta renderowała od razu – usuń początkowe render()
rep('<meta name="viewport" content="width=device-width, initial-scale=1">', '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<meta name="theme-color" content="#16233f">\n<link rel="manifest" href="/manifest.webmanifest">\n<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="Panel">')
# asystent AI – osobne pliki public/agent.css i public/agent.js (okno czatu)
rep('</body>', '<link rel="stylesheet" href="/agent.css">\n<script src="/agent.js" defer></script>\n</body>')
rep(":k==='reklamacje'&&REKL.some(x=>x.st==='new')?`<span class=\"n\">${REKL", ":k==='pliki'&&typeof FNEW!=='undefined'&&FNEW?`<span class=\"n\">${FNEW}</span>`:k==='poczta'&&typeof PM!=='undefined'&&PM.unread?`<span class=\"n\">${PM.unread}</span>`:k==='reklamacje'&&REKL.some(x=>x.st==='new')?`<span class=\"n\">${REKL")
rep('<button class="btn" data-chat-to="${r.id}">Napisz</button><button class="btn" data-cancel="${q.id}"', '<button class="btn" data-chat-to="${r.id}">Napisz na czacie</button><button class="btn" data-pmmail="${q.co}|request|${q.lid}|${loc(q.rep).id}|${esc(rqTitle(q))}">✉️ Napisz w tej sprawie</button><button class="btn" data-cancel="${q.id}"')
open(OUT, 'w', encoding='utf-8').write(s)
print('ok', len(s))

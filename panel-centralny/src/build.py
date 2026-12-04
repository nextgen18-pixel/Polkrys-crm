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
rep(",['czat','Czat'],['rozwiazanie','Jak to działa']]", ",['czat','Czat'],['pliki','Pliki']]")
rep("odświeżone 2 min temu", "odświeżone ${updAgo()}")
rep('\n  <p class="sample">Makieta: wszystkie osoby, klienci i liczby są przykładowe.</p>', '')
rep("esc(r.name.split(' ')[0]+' '+r.name.split(' ')[1][0]+'.')", "esc(shortN(r.name))")
rep('${q.status===\'pending\'?`<button class="btn" data-prev="${q.id}">Odpowiedz jako handlowiec (test)</button>`:\'\'}', '')
rep('${q.status===\'pending\'?`<button class="btn pri" data-prev="${q.id}">Odpowiedz jako handlowiec (test)</button>`:\'\'}', '')
rep("'<span class=\"mut\">2 godz. temu</span>'", "'<span class=\"mut\">'+(r.seen?ago2(r.seen):'jeszcze się nie logował(a)')+'</span>'")
rep("'<span class=\"mut\">wczoraj</span>'", "'<span class=\"mut\">'+(u.seen?ago2(u.seen):'–')+'</span>'")
rep("'Start: '+(r.co==='pk'?'Polkrys':'RTM, Ośno')", "'Start: '+(rt.start||CO[r.co])")
rep('title="Test: odhacz za handlowca"', 'title="Odhacz ręcznie"')
rep('<p class="mut" style="font-size:13px">Kliknięcie zadania odhacza je tak, jakby zrobił to handlowiec w CRM-ie (test). Kierownik dostaje powiadomienie.</p>',
    '<p class="mut" style="font-size:13px">Zadanie etapu trafia do CRM-u wybranej osoby (Pulpit → „Zadania od ${esc(ME.name)}”) i odhacza się samo, gdy osoba je wykona. Możesz też odhaczyć je ręcznie.</p>')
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
rep('W wersji docelowej przychodzą też jako push na telefon.', 'Odpowiedzi na prośby o termin i potwierdzenia przeczytania ogłoszeń. Panel sprawdza CRM-y co 2 minuty.')
rep('<button type="button" class="btn" data-ackdemo="${n.id}">Symuluj: ktoś kliknął „Przeczytałem”</button>', '')
rep(".map(n=>['Jan Kierownik',n.title])", ".map(n=>[ME.name||'Dyrektor',n.title])")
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
s = s[:a] + r"""const startHtml=()=>{const pub=co=>(D?.cos?.[co]?.pub||'').replace(/^https?:\/\//,'');const ini2=(ME.name||'?').split(' ').map(x=>x[0]).join('').slice(0,2);
 return `<div class="sw"><div class="sl">${lg('pk',isDark())}<i></i>${lg('rtm',isDark())}<span class="me"><span class="av" style="background:#59616d">${esc(ini2)}</span><span><b>${esc(ME.name)}</b><br><small class="mut">Dyrektor sprzedaży · <a href="#" data-acct>moje konto</a></small></span></span></div>
 <h1>Dzień dobry. Dokąd wchodzisz?</h1><p class="mut" style="margin:0">Panel centralny zbiera dane z obu CRM-ów. Do każdego CRM-u logujesz się swoim kontem w tym CRM-ie.</p>
 <div class="tiles">
 <a class="tile hub" href="#przeglad"><span class="lock">kierownictwo</span><div class="lg">${lg('pk',1)}${lg('rtm',1)}</div><h2>Panel centralny</h2><p>Oba CRM-y w jednym miejscu: kalendarze handlowców, aktywność u klientów, raporty, reklamacje, tablica główna, czat i pliki.</p><span class="adr">${esc(location.host)}</span><span class="go">Otwórz panel →</span></a>
 <a class="tile pk" href="${esc(D?.cos?.pk?.pub||'#start')}" target="_blank" rel="noopener" data-crm-go="pk"><div class="lg">${lg('pk',1)}</div><h2>Polkrys CRM</h2><p>Klienci, oferty, kalkulatory, kalendarz i trasy handlowców Polkrys.</p><span class="adr">${esc(pub('pk')||'adres do ustawienia w .env')}</span><span class="go">Przejdź do CRM →</span></a>
 <a class="tile rtm" href="${esc(D?.cos?.rtm?.pub||'#start')}" target="_blank" rel="noopener" data-crm-go="rtm"><div class="lg">${lg('rtm',1)}</div><h2>RTM CRM</h2><p>Klienci, kalendarz, trasy i reklamacje hurtowni RTM Opakowania.</p><span class="adr">${esc(pub('rtm')||'adres do ustawienia w .env')}</span><span class="go">Przejdź do CRM →</span></a></div>
 ${['pk','rtm'].filter(c=>D&&!COK[c]).map(c=>`<p class="snote" style="color:var(--bad)">${CO[c]} CRM nie odpowiada: ${esc(D.cos[c].err||'')}</p>`).join('')}</div>`};
""" + s[b:]

# render: bez danych nic nie rysuj, baner o niedostępnym CRM, ładowanie czatu
rep("function render(){\n", "function render(){if(!D)return;\n")
rep("$('#main').innerHTML=V[v]();", "$('#main').innerHTML=crmBanner()+V[v]();if(v==='czat'&&typeof st.chat==='number'&&!CHAT[st.chat])chatOpen(st.chat);")
rep("const openDr=h=>{$('#dr').innerHTML=", "const openDr=h=>{$('#dr').classList.remove('wide');$('#dr').innerHTML=")
# konto w stopce paska bocznego, stan połączenia w górnym pasku
rep('<button class="who" data-thm><div class="av" style="background:#59616d">JK</div><div><b style="font-size:14px">Jan Kierownik</b><br><small style="color:var(--sideM)">Motyw kolorystyczny ›</small></div></button>',
    '<button class="who" data-acct><div class="av" id="meAv" style="background:#59616d"></div><div><b style="font-size:14px" id="meName"></b><br><small style="color:var(--sideM)">Moje konto ›</small></div></button>')
rep('<div class="sync"><span><i class="dot" style="background:var(--pk)"></i>Polkrys CRM · połączono</span><span><i class="dot" style="background:var(--rtm)"></i>RTM CRM · połączono</span></div>', '<div class="sync" id="sync"></div>')
rep("$('#main').innerHTML=crmBanner()+V[v]();", "$('#meName').textContent=ME.name;$('#meAv').textContent=(ME.name||'?').split(' ').map(x=>x[0]).join('').slice(0,2);$('#sync').innerHTML=['pk','rtm'].map(c=>`<span title=\"${esc(D.cos[c].err||'')}\"><i class=\"dot\" style=\"background:${COK[c]?`var(--${c})`:'var(--bad)'}\"></i>${CO[c]} CRM · ${COK[c]?'połączono':'brak połączenia'}</span>`).join('');$('#main').innerHTML=crmBanner()+V[v]();")
# selektor kliknięć makiety -> MOCKSEL dla przechwytywania
m = re.search(r"const t=e\.target\.closest\('(\[data-ackrem\][^']*)'\);", s)
if not m: raise SystemExit('no MOCKSEL')
sel = m.group(1)
# tytuł strony
s = re.sub(r'<title>[^<]*</title>', '<title>Panel centralny · Polkrys + RTM</title>', s, count=1)
# style dodatkowe
rep('</style>', '.dr.wide{width:min(960px,100vw)}\n@media print{.side,.top,.dr,.ov,.toast,#perSeg,[data-x]{display:none!important}main{padding:0!important}}\n</style>')
# kod panelu na końcu skryptu
rep("v!=='klienci'&&st.q.length>2", "v!=='klienci'&&v!=='pliki'&&st.q.length>2")
rep("attributeFilter:['data-theme']});\nrender();\n}\n</script>", "attributeFilter:['data-theme']});\n" + f"const MOCKSEL='{sel}';\n" + open(P + 'boot.js', encoding='utf-8').read() + "\n}\n</script>")
# start: makieta renderowała od razu – usuń początkowe render()
rep('<meta name="viewport" content="width=device-width, initial-scale=1">', '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<meta name="theme-color" content="#16233f">\n<link rel="manifest" href="/manifest.webmanifest">\n<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="Panel">')
# asystent AI – osobne pliki public/agent.css i public/agent.js (okno czatu)
rep('</body>', '<link rel="stylesheet" href="/agent.css">\n<script src="/agent.js" defer></script>\n</body>')
open(OUT, 'w', encoding='utf-8').write(s)
print('ok', len(s))

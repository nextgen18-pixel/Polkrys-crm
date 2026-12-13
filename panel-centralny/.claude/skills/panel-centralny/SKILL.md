---
name: panel-centralny
description: Panel centralny dyrektora sprzedaży grupy Polkrys + RTM (Node/Express + SQLite, PWA, panel.polkrys-crm.pl) – łączy Polkrys CRM i RTM CRM w jeden ekran kierownika. Struktura (makieta + adapter + boot, budowanie przez build.py), protokół hub z CRM-ami, poziomy prywatności, testy lokalne i wydanie nowej wersji (zip + VPS z PowerShella). Używaj zawsze, gdy zadanie dotyczy panelu centralnego, widoków kierownika, zadań/projektów/celów dla handlowców, mapy klientów obu firm albo asystenta AI panelu.
---

# Panel centralny (Polkrys + RTM)

Osobna aplikacja dla kierownictwa sprzedaży dwóch firm: **Polkrys** (kartony, tektura) i **RTM Opakowania** (hurtownia). Pobiera dane z obu CRM-ów (`mini-crm` = Polkrys, `rtm-crm` = RTM) i wysyła do nich polecenia. Interfejs i rozmowa z użytkownikiem **po polsku**; użytkownik pracuje w PowerShellu na Windows.

**Stan na 12.12.2026:** wersja v1.69 (package.json 1.0.69; create_file i offer_pdf zwracają file_id, a kontekst każdej tury wymienia pliki rozmowy z file_id – Kris zapisuje swoje pliki w Plikach CRM-u / załącznikach klienta; crm-paths.js to teraz lista ZAKAZÓW (NO_ANY, NO_READ, NO_DELETE) zamiast listy dozwolonych – Kris może każdą trasę CRM-u według uprawnień osoby, po zatwierdzeniu; zakazy: usuwanie klientów i notatek, konta, hasła, uprawnienia, bezpieczeństwo, ustawienia firmy, dostęp do asystenta, hub, import masowy; crm-api.json przegenerowany (pk 191, rtm 153 tras); w kontekście daty tego, przyszłego i za dwa tygodnie (weekMap, tydzień pn–nd); karteczki na tablicy: crm_action POST board / PATCH board/<id> (bez usuwania); cofnięte przełączanie ofert z wyceną od surowca na mocniejszy model – robi je szybszy model z regułą doboru surowca i wiedzą firmową; wiedza firmowa – remember z company (tylko administrator CRM-u / panelu), wpisy owner=co:pk|co:rtm w agent_memory, w kontekście każdej osoby z firmy, widoczne i usuwalne w ustawieniach; wpis pamięci do 2000 znaków (bez cichego ucinania); oferta z wyceną od surowca (COSTING_RE) → mocniejszy model; reguła doboru surowca po fali, gramaturze i kolorze wierzchu; create_offer do 300 pozycji (wcześniej po cichu ucinał do 80), add_to_offer – dopisanie pozycji do istniejącej oferty (GET + PUT z zachowaniem reszty treści, bez duplikatów), crm_action blokuje PUT/PATCH offers/<id> z items; model wybierany co pytanie – rozmowa nie zostaje na stałe na mocniejszym modelu (agent_conv.tier = model ostatniej tury; mocniejszy dalej tylko przy „dalej/rozwiń…”); wyliczenia z kalkulatora/cennika (CALC_RE: policz, marża, cennik, średnia) idą na szybszy model, mocniejszy tylko z ofertą/rabatem/negocjacjami (OFFER_CALC_RE); narzędzie stats – dokładna suma/średnia/mediana/min/max; narzędzie offer_pdf – PDF/Excel istniejącej oferty Polkrys z szablonu CRM-u (GET offers/<id>/pdf, uprawnienia osoby przez X-Kris-As) załączany w czacie; read_file czyta Excel/CSV w całości (tableText: query – filtr wierszy bez polskich znaków, sheet, offset – przewijanie; wynik do MAX_RESULT); krótsze, treściwe odpowiedzi Krisa – reguły i przykłady w STYLE_RULES; usuwanie spotkań przez Krisa: crm_action DELETE lists/<id> – dozwolone tylko dla pozycji kind=meeting (sprawdzane w prepare), DELETE reminders/<id spotkania> odrzucane z podpowiedzią, add_meeting zwraca id spotkania; dyktowanie na iPhonie: wyciszony przez iOS strumień mikrofonu (track.muted) nie jest używany ponownie, przerwany AudioContext tworzony od nowa w geście, strażnik – po 3 s od połączenia Scribe bez ramek dźwięku albo same zera → przełączenie na dyktowanie telefonu (bez wyłączania Scribe); okno Krisa w CRM-ie (każdy poziom, także administrator CRM-u) widzi dane tylko według uprawnień tej osoby: narzędzia TOOLS_BASIC + crm_read/crm_action jako ona, bez get_snapshot/crm_query/search na całej bazie; poziom rozszerzony = SYSTEM_OWN (każdy temat); zestawienia pracy zespołu tylko w panelu; naturalny głos zawsze, gdy włączony – także autoczytanie (bez trybu „tylko jazda”, serwer nie odrzuca why=auto), odtwarzacz odblokowany pierwszym dotknięciem strony, blokada dźwięku nie przełącza na głos urządzenia; strona „Głos Krisa” zapisuje głos/suwak/emocje od razu; ekspresja głosu: suwak tts_expr 0–100 (dawne calm/natural/lively = 0/50/100) → stability = 1 − n/100, emocje: <25 brak, <70 lekkie, wyżej wyraźne (ponowienie bez voice_settings, gdy model odrzuci), tts_emotions – emoTags() dodaje znaczniki [cheerful]/[concerned]/[warm]/[curious] wg treści, tylko modele z tags (v4, v4 Turbo, v3); jeden głos Krisa dla wszystkich – użytkownicy nie wybierają; strona „Głos Krisa”: administrator trzyma listę „Moje głosy” (tts_voices, do 12, dodawane z konta ElevenLabs albo po ID) i zaznacza używany (tts_voice); strona „Głosy ElevenLabs” w oknie Krisa: `GET/POST /api/agent|kris/admin-voices` – lista z `GET {EL}/v1/voices`, zapis `tts_voices` i `tts_voice`; dostęp `canVoices`: administrator panelu albo administrator Polkrys CRM (`who.isAdmin`, co=pk); status `voiceAdmin`; odsłuch dowolnego ID przez administratora (`adminTry` w POST tts); wcześniej v1.49 (package.json 1.0.49; głosy ElevenLabs do wyboru: ustawienie `tts_voices` [{id,name}] (maks. 12, administrator – pole „nazwa: ID” w linii), wybór osoby w `agent_prefs.el_voice` (POST prefs `el_voice`, tylko z listy), kolejność: głos osoby od administratora (`agent_tts.voice`) → wybór z listy → głos firmy (`elVoiceOf`); status tts: voices, myVoice, fixedVoice; POST tts `voice` = ID z listy albo 'company' do odsłuchu; wcześniej v1.48 (package.json 1.0.48; ElevenLabs: modele głosu po ID (`EL_MODELS`, `elModel()`; domyślnie `eleven_v4_turbo`, administrator może wpisać dowolne ID), `elError()` – zrozumiałe komunikaty (wyczerpane kredyty, brak uprawnienia klucza); rozpoznawanie mowy Scribe Realtime przez serwer: `POST /api/agent|kris/stt-start` → jednorazowy bilet 60 s, WebSocket `/api/agent|kris/stt-ws?t=` (server.js: `server.on('upgrade')` → `sttUpgrade`), panel łączy się z `wss://api.elevenlabs.io/v1/speech-to-text/realtime` (pcm_16000, pl, commit_strategy=vad, keyterms ze słownika administratora + nazw branżowych + product_dict + klientów z migawek CRM, maks. 100/1000 znaków), zużycie w `agent_stt_usage` (sekundy), dostęp/limit minut na osobę w `agent_tts.stt_allowed/stt_minutes`, preferencja `agent_prefs.stt_on`, ustawienia stt_* w agent_settings; przeglądarka: ScriptProcessor → PCM16 16 kHz, przy błędzie przejście na dyktowanie przeglądarki; zależność `ws`; wcześniej v1.47 (package.json 1.0.47; naturalny głos ElevenLabs: `POST /api/agent|kris/tts` {text, why: car|read|auto} → mp3; klucz `ELEVENLABS_API_KEY` tylko w .env; ustawienia firmy w Ustawieniach administratora (tts_enabled, tts_all, tts_model flash|multi, tts_voice, tts_chars – miesięczny limit znaków), osoby w tabeli `agent_tts` (allowed/chars/voice, `POST admin-tts`), zużycie `agent_tts_usage`; preferencje osoby `agent_prefs.tts_on/tts_mode` (drive = tryb jazdy i „przeczytaj”, all = zawsze); w oknie `natSay()` – kawałki po ~1800 znaków, przy błędzie głos urządzenia; CRM-y przepuszczają ścieżkę `tts` w kris.js; wcześniej v1.46: oferty od Krisa bez danych wewnętrznych: `INTERNAL_RX` w agent.js wycina z title/note/items[].note zdania o surowcu, transporcie z kwotą, kalkulatorze, BOBST, użytkach, marży, kursie – podgląd pokazuje „Pominięte w ofercie”; crm_action na offers odrzuca takie treści (`OFFER_INTERNAL_RX` w agent-crm.js); wcześniej v1.45: wygląd okna Krisa do wyboru w ustawieniach – A Miękki biznes / B Nowoczesny asystent / C Komunikator / D Głos najpierw: kolumna `agent_prefs.look`, status `look` (domyślnie `a`), klasa `ag-look-x` na `#ag`, style w agent.css tylko na zmiennych motywu; wcześniej v1.44: iPhone/iPad: `micHold()` w public/agent.js trzyma jeden strumień getUserMedia podczas dyktowania i 3 min po nim (zwalniany po schowaniu aplikacji) – aplikacja z ekranu głównego nie pyta o mikrofon przy każdym wznowieniu rozpoznawania; propozycja crm_action pokazuje czytelny opis (`humanize` w agent-crm.js: polskie nazwy pól, osoby kontaktowe, daty) zamiast metody, ścieżki i JSON-a, wynik „Zapisane w CRM-ie”; contacts w PATCH zastępuje listę – Kris dołącza dotychczasowe osoby; add_client przyjmuje contacts (osoby kontaktowe, zapis w POST clients) i list (ręczna lista po nazwie – dopisanie po utworzeniu), jedna akcja zamiast dwóch; Kris obsługuje ręczne listy klientów – crm-paths: R `sections/lists`, W `sections/<id>/members`, reguła w prompcie; konektor dla Claude (claude.ai, plan Team) – `mcp.js`, `POST /mcp` (MCP Streamable HTTP, bezstanowy, JSON), klucz `MCP_TOKEN` (Bearer, ≥32 znaki; pusty = wyłączony), tylko find_new_companies i find_tenders z leads.js, limit 60/10 min; narzędzia Krisa lita_price (tacki z tektury litej, `POST /api/lita/quote` Polkrysu) i carton_price z `codes` (tektura falista po nazwie) i `podobne_kody`, słownik dyktowania BOBST/EBSK/ESSK w promptach i kontekście głosowym; narzędzie Krisa carton_price – ceny kartonów liczy Polkrys CRM (`POST /api/calc/quote`), domyślnie bez nadruku, druk tylko na wyraźną prośbę; okno Krisa na komputerze ma te same duże rozmiary co na telefonie – w @media zostały tylko szerokość okna, ukryte przyciski nagłówka i przycisk Krisa; stopka okna Krisa także na komputerze jak na telefonie – Plik · Zdjęcie · duże Mów · Wyślij; Enter w trakcie dyktowania wysyła od razu (keydown w fazie capture), po „Mów” na komputerze kursor wraca do pola; ustawienia administratora w oknie Krisa – tabela `agent_settings`, `cfg()` w agent.js, `GET/POST /api/agent/admin-settings` tylko dla roli admin panelu, `showAdmin()` w public/agent.js; wartości z bazy wygrywają z .env; zużycie i limit kosztu na osobę – tabele `agent_usage` (koszt każdej odpowiedzi, `recordUsage`) i `agent_limits`, `usageOf`/`checkLimit`, `POST /api/agent/admin-limits`, karta zużycia w ☰ i Ustawieniach; limity wyszukiwań w .env – AGENT_WEB_SEARCHES/FETCHES, AGENT_SOCIAL_SEARCHES/FETCHES; szukanie na Sonnecie; crm-api.json z tras Polkrysu v7.16; przycisk Krisa przesuwany – `dragFab`; przycisk Krisa: okrągła miniaturka z literą, iskierka, podpis z imieniem; Kris zna nowe trasy CRM-ów: nip, places, sms, pliki list – `crm-paths.js`; zwykłe oferty na Sonnecie; wybór modelu Sonnet/Opus – `pickTier` w agent.js; powrót po minimalizacji, naprawa tool_result; open_link + kolejka wiadomości; Kris robi wszystko w CRM-ach – `agent-crm.js`, `crm-paths.js`, `crm-api.json` (odśwież: `node tools/crm-api.js`); pamięć i zadania cykliczne – `agent-jobs.js`; raporty z Excela – `agent-sales.js`; Kris: pliki – `agent-files.js`, dopasowanie nazw – `fuzzy.js`, Chromium w Dockerfile do PDF) = wersja klienta v1.17 + asystent Kris (`agent.js`, `leads.js`, `public/agent.*`), także w oknie czatu CRM-ów (`/api/kris/*`, skill `kris-agent`). Kolejne wydanie: v1.45. Wersję podbijaj **TYLKO w package.json** – nigdy sedem w package-lock.json (raz zepsuło to `npm ci`: ETARGET core-util-is).

## Struktura

- `server.js` – całe API:
  - logowanie: konta panelu (role admin / full / view, `/api/users`, cookie `panel_sid`); osoba z żądania w `ALS`, `crm()` wysyła do CRM-u nagłówki `X-Hub-Key`, `X-Hub-As`, `X-Hub-Name`; dane prywatne `priv, mycl, my, chatg, prefs` mają klucz `k@id` poza kontem głównym;
  - `/api/data` – migawki obu CRM-ów (`/api/hub/snapshot`, pamięć `SNAP_TTL` 30 s, `invalidate(co)` po nowych zdarzeniach w `pollInbox`) + `store` + powiadomienia;
  - zadania, ogłoszenia, spotkania, przeniesienie „moich klientów” do CRM-u, pliki (`/api/files…`, podgląd przez `preview.js`), raporty `/api/report`;
  - pośrednik `/api/crm/(pk|rtm)/…` tylko dla listy `ALLOW` (czat, prośby, nieobecności, pliki, wiadomości).
  - Odświeżanie migawek co 2 min w tle, powiadomienia z porównania migawek (`diff`), synchronizacja celów (`syncGoals`).
- `public/index.html` – **generowany, nie edytuj ręcznie.** Źródła w `src/`:
  - `makieta.html` – zatwierdzona makieta (wygląd, widoki `V.xxx`, CSS, `render()`, `VIEWS`, `ICON`);
  - `adapter.js` – `applyData(J)` zamienia `/api/data` na struktury makiety: `REPS, OTH, PEOPLE, EVS, CLIENTS, CLALL, TASKS, BOARD, PROJ, GOALS, ROUTES, REQ, AWAY, IDEAS, FEED…`; `PRIVL[co]` = poziom prywatności CRM-u, `hiddenViews()` ukrywa widoki, gdy CRM-y nie dają szczegółów;
  - `boot.js` – logowanie, zapisy przez API (kliknięcia/formularze przechwytywane w fazie capture, `MOCKSEL`), czat, Pliki, konto, pomysły, notatki do zadań, **widok Klienci z mapą** (nadpisuje `V.klienci`);
  - `build.py` – składa całość i robi podmiany `rep(stare, nowe)` w makiecie. Każda kotwica musi wystąpić **dokładnie raz** – po zmianie makiety sprawdź, czy kotwice nadal pasują.
  - Po każdej zmianie: `python3 src/build.py`, potem wyciągnij ostatni `<script>` z `public/index.html` do pliku i `node --check`.
- `public/vendor/leaflet/` – mapa (kopia z CRM-ów); ładowana leniwie w widoku Klienci. Kafelki z tile.openstreetmap.org.
- `public/manifest.webmanifest`, `public/sw.js` (bez cache), `public/icons/` – instalacja jako aplikacja (PWA).
- `agent.js` – asystent AI (Claude API z narzędziami, propozycje akcji do zatwierdzenia, historia rozmów, dziennik, raport tygodniowy). Opis w AGENT.md, sekcja 9. `leads.js` – narzędzia do szukania nowych klientów (KRS, CEIDG, BZP, TED, Google Maps) i akcja `add_leads`; synchronizacja KRS/BZP w tle do tabel `lead_*`. Front: `public/agent.js` + `public/agent.css` (doklejane w `build.py`). Test bez klucza: atrapa API przez `ANTHROPIC_BASE_URL` (serwer SSE odgrywający bloki `tool_use`).
- Plan rozbudowy asystenta „Kris” (role, enova, poczta, WhatsApp, aplikacja osobista, etapy, checklista): skill `kris-agent` (`.claude/skills/kris-agent/SKILL.md`).
- `AGENT.md` – plan asystenta AI (źródła danych, zasady potwierdzania, e-mail, enova365 tylko odczyt). Plan wdrożenia z grafikami: `/home/user/wdrozenie/Plan-wdrozenia-Asystenta-AI.pdf`.
- `INSTRUKCJA.txt` – wdrożenie na serwerze.

## Widoki

Ekran startowy, Przegląd (dzień obu firm, „W trasie teraz”, „Wymaga uwagi”), Zadania dla zespołu (checklisty, „Wszyscy Polkrys / RTM”), Projekty (etapy → zadania; raport handlowca: wykonane / w połowie / nie wykonam + notatki 💬), Pomysły (tablica kolumn, karteczki w stylu tablicy, reakcje 👍❤️🔥🤔💩), Cele, Kalendarz (mój / Polkrys / RTM / obie; prośby o termin), Trasy, Użytkownicy, **Klienci**, Tablica główna, Czat, Wiadomości, Pliki. Przełącznik u góry: Obie firmy / Polkrys / RTM (`st.co`, `vis(co)`).

### Klienci (od v1.08)

- Przełącznik Polkrys / RTM / 🔒 Moi klienci (`st.clTab`); przy wybranej jednej firmie u góry działa ona.
- **Klienci handlowców:** prosta tabela na opiekuna – razem, klienci, potencjalni, nowi (30 dni). Bez wskaźników kontaktu (decyzja użytkownika: mniej szczegółów). Filtry: wszyscy / klienci / potencjalni / nowi. Klik w wiersz albo w legendę filtruje (`st.clRep`).
- **Duża mapa** (`clMapMount`, `clDraw`): kolory = opiekunowie (`CLPAL`, `clCol(co,id)`), grupowanie w siatce ~38 px (kółko z liczbą i obwódką z udziałem opiekunów), klik przybliża; punkty w jednym miejscu → lista. Element mapy jest przenoszony między renderami (nie tworzony od nowa), żeby nie tracić przybliżenia.
- Lista klientów pod mapą tylko od poziomu „Średnio”; przy „Ogólnie” sama mapa bez nazw + komunikat, jak włączyć „Średnio”.

### Projekty udostępnione z CRM-ów (od v1.11)

- Handlowiec w CRM-ie może udostępnić swój projekt kierownictwu (zaznacza konto panelu). Migawka niesie `sharedProjects`; `adapter.js` zbiera je do `CRMPROJ` (tylko te z `HUB[co]` w `hubIds`).
- `boot.js` owija `V.projekty`: sekcja „📁 Udostępnione z CRM-ów” pod nagłówkiem (karty: firma, organizator, cel, postęp, uczestnicy); klik `data-crmproj="co|id"` → szuflada `drCrmProj` z etapami, zadaniami i notatkami. Tylko podgląd – edytuje organizator w CRM-ie.
- Powiadomienie przychodzi przez `hub_inbox` → `pollInbox`.

## Prywatność (decyzje użytkownika)

- O tym, co widzi panel, decyduje administrator każdego CRM-u (`hub_privacy`: `general` domyślnie, `medium`, `full`). Panel tego nie zmienia.
- Panel **nigdy** nie widzi rozmów handlowców między sobą; czat panelu to tylko rozmowy z panelem.
- Raporty z rozbiciem na osoby tylko przy `full`.

## Konwencje

- Identyfikatory handlowców: Polkrys = id z CRM-u, RTM = 100000 + id.
- Dane tylko panelu: tabela `store` (priv, mycl, proj, goals, my, tasks, board, chatg, prefs).
- Czcionka jak w CRM-ach: `"Inter","Segoe UI",system-ui,…`, body 13,5 px (bez Google Fonts).
- Teksty interfejsu po polsku, krótko, bez żargonu.

## Testowanie lokalne

Uruchom oba CRM-y z `HUB_KEY` (porty 3398, 3399) i panel:
`DATA_DIR=/tmp/p PORT=3400 POLKRYS_URL=http://127.0.0.1:3398 POLKRYS_KEY=… RTM_URL=http://127.0.0.1:3399 RTM_KEY=… node server.js`
- Logowanie panelu: `#lgLogin`, `#lgPass`, `#loginF button` (konto testowe `dyrektor` / `haslo1234`); CRM: jan / ola / admin, hasło `haslo1234`.
- Widoki przez `location.hash = '#klienci'` itd. Sprawdź w Playwright brak błędów (`pageerror`) i szerokość 390 px.
- Migawka w panelu żyje 30 s – po zmianie danych w CRM-ie odczekaj albo zrestartuj panel.

## Wydanie nowej wersji

1. Podbij `version` w `package.json`, potem `git add -A -- . ':!*.zip' && git commit -qm "v1.XX: opis"`.
2. `cd /home/user/wdrozenie && rm -f panel-centralny/panel-centralny-v1-*.zip && zip -qr panel-centralny/panel-centralny-v1-XX.zip panel-centralny -x 'panel-centralny/node_modules/*' 'panel-centralny/.git/*' 'panel-centralny/data/*' 'panel-centralny/*.zip'`
3. Sprawdź, że w paczce nie ma `.env` ani `.db`: `unzip -l … | grep -E "/\.env$|\.db$"` (ma być pusto).
4. Kroki dla użytkownika (PowerShell, każde polecenie w osobnym bloku):
   1. `cd $HOME\Downloads`
   2. `scp panel-centralny-v1-XX.zip root@178.250.46.95:/tmp/`
   3. `ssh root@178.250.46.95`
   4. `cd /tmp && rm -rf panel-centralny && unzip -oq panel-centralny-v1-XX.zip && \cp -rf /tmp/panel-centralny/. /opt/panel-centralny/`
   5. `cd /opt/panel-centralny && docker compose up -d --build --force-recreate`
   6. `docker logs --tail 20 panel-centralny`
   7. `exit`, potem Ctrl+F5.
- Zmiany w hub.js / routes.js CRM-ów wymagają też wydania obu CRM-ów (osobne paczki, skille `polkrys-crm` i `rtm-crm`).
- Klucze `HUB_KEY` / `POLKRYS_KEY` / `RTM_KEY` tylko w `.env` na serwerze – nigdy w paczce ani w `.env.example`.

## Wideorozmowy (od v1.12)

- `video.js` (kopia z CRM-ów, prefiks `panel`), `.env`: `VIDEO_URL`, `VIDEO_SECRET`, `VIDEO_APP_ID` – te same co w CRM-ach. `/api/data` zwraca `video`.
- Planowanie: `POST /api/visits {video:true,…}` tworzy wpis w `my` (video, room, duration, meetings{pk,rtm}) i w każdej firmie `crm(co,'POST','hub/video',…)`; „Odwołaj” = `DELETE /api/visits/:id` (kasuje spotkania w CRM-ach). Statusy zaproszonych z `MEETS` (adapter).
- Czat: `data-pvcall` (połącz z osobą), karty `data-pvjoin`; dzwonek: `GET /api/video/incoming` co 15 s (powiadomienia z `video=` z ostatnich 2 min, `pollUser`). Zaproszenia z CRM-u do konta panelu: `data-crmvid` (akceptuj/odrzuć/przypomnienie/dołącz).
- Dzwonienie w panelu: `pvRing` (melodyjka do 45 s), sprawdzanie `/api/video/incoming` co 5 s; „Zakończ” po własnym połączeniu → `crm/(pk|rtm)/video/ring/:room/cancel` (ALLOW).
- Okno rozmowy w panelu: `vDock` w boot.js (`vGo` → `vDock`).
- Serwer wideo: folder `rtm-crm/wideo/` (INSTRUKCJA.txt), Caddy `{$VIDEO_DOMAIN}`.

## Pliki: prywatne + udostępnianie (od v1.12)

- `files.owner_id` (NULL = wspólne, np. pliki etapów projektów – wysyłane z `common=1`), `files.origin`; tabela `file_shares` (udostępnienia między osobami panelu, `seen_at`, `hidden`). Migracja: stare pliki poza „Projekty/…” należą do konta głównego.
- API: `GET /api/files` (moje + wspólne + udostępnione mi), `/api/files/people`, `/api/files/unseen` (panel + oba CRM-y), `POST /api/files/:id/share {panel:[ids], pk:[ids], rtm:[ids]}` (osobom z CRM-ów wysyła kopię do ich „Udostępnione mi”), `…/copy`, `…/hide`, `…/seen`, `POST /api/files/import {co,id}` (plik udostępniony w CRM-ie → własna kopia „od X (Polkrys)”).
- Front (boot.js): zakładki 📁 Moje pliki · 📨 Udostępnione mi · 🗂 Wspólne · Polkrys · RTM; licznik `FNEW` przy „Pliki” w menu; `fShareDr`, `fMarkSeen`. W CRM-ach panel widzi tylko pliki dla wszystkich, swoje i udostępnione mu.

## Wiadomości (od v1.12)

- Widok `poczta` (VIEWS w build.py, licznik `PM.unread` w menu, odpytywanie co 60 s). Dane nie są w panelu: wątki żyją w CRM-ach (mail.js) i są czytane przez pośrednik `ALLOW` (`mail`, `mail/(unread|people)`, `mail/\d+`, `mail/\d+/(reply|archive|unread)`, `mail-file/\d+` – binarnie). Multipart (załączniki) przechodzi w surowej postaci.
- boot.js: `PM`, `pmLoad` (Odebrane / Wysłane / Archiwum z obu CRM-ów), `pmShow`, `pmCompose` (drawer `#pmNew`), `pmPeople` (konta hub obu CRM-ów złączone jako „Panel”), `pmOpenRef` (prośba → `drReq`, wideospotkanie → `drCrmVid`). Odbiorcy z Polkrys i RTM w jednej wiadomości = dwa osobne wątki (po jednym w każdym CRM-ie).
- „✉️ Napisz w tej sprawie” w szczegółach prośby o termin (`data-pmmail="co|request|lid|repLocalId|label"`, rep w `drReq` w build.py) – handlowiec wpisany domyślnie.

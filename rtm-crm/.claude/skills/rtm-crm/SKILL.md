---
name: rtm-crm
description: Praca nad RTM CRM (CRM hurtowni RTM Opakowania; Node/Express + SQLite, PWA) – kopia Polkrys CRM bez modułu ofert. Struktura projektu, konwencje kodu, testowanie lokalne i procedura wydania nowej wersji (zip + wdrożenie na wspólny VPS z Polkrys CRM, z PowerShella). Używaj zawsze, gdy zadanie dotyczy RTM CRM: nowe funkcje, poprawki, trasy, kalendarz, klienci, wygląd, wdrożenie.
---

# RTM CRM

Wieloużytkownikowy CRM firmy **RTM Opakowania Sp. z o.o.** (hurtownia opakowań, Ośno 1B, 87-700 Aleksandrów Kujawski; firma powiązana z Polkrys). Powstał jako kopia **Polkrys CRM v6.83** – bez modułu ofert. Interfejs i komunikacja z użytkownikiem **po polsku**.

**Stan na 23.12.2026:** wersja v1.74 (przyciski e-mail na każdej karcie klienta, także bez adresu; „+” → „E-mail do klienta”); v1.73 (telefon: strona nie wychodzi poza ekran przy długich nazwach; w siatkach `minmax(0,1fr)`); v1.72 (**zakładka Tłumacz** `__trans`, `public/js/translator.js`, jak w Polkrys CRM); v1.71 (**e-mail z głosu**: `public/js/mail-voice.js`, identyczny jak w Polkrys CRM); v1.70 (**wyszukiwarka tylko Polska**: blokadę trzyma panel (`HOME` w `finder.js`), CRM dostaje `home:'PL'`; mapa `public/js/plpick.js` + dane `plmap.js` (Natural Earth, GeoNames CC BY 4.0; miasta powyżej 5 tys.), wybór = `FD.places`, do 10, też „woj. X”); v1.69 (**regiony kontrahentów**: `areas.js` = pole `clients.region`, kolor i konto regionu w `app_settings.areas`, `/api/areas`, przybliżone położenie z `postal-pl.json.gz` (GeoNames, CC BY 4.0); `public/js/areas.js` = obszary i nazwy na mapie; `regions.js` to co innego – podział wg województw; import: „Kod” z nazwami lokali → nazwa, NIP, REGION, pozostałe kolumny → pola własne); v1.68 (Wyszukiwarka → Portale: kolumna HoReCa; v1.67: „Kopiuj” przy szkicu e-maila w czacie; Kris widzi ekran: `public/js/kris-view.js` – sekcja, otwarty klient, zaznaczeni, oferta, okno e-maila; tłumacz w oknie e-maila ze sprawdzeniem AI; **e-mail do klienta** z karty klienta; wyszukiwarka: osobna grupa „Producenci żywności”; wyszukiwarka szuka też grup zakupowych, silnik w panelu; wyszukiwarka: wybór „Claude albo Kris”, zakładka Kontakty z listami, kolorami i folderem „Odrzucone”, szybkie notatki rozwijane kliknięciem w firmę (`fdNotes`, `FD.openRow`), „Przenieś do CRM” przenosi też notatki i kolor, Apollo po kolei `fdApolloQueue`, przetargi z filtrem „Kto zamawia”. Kolory klientów: tabela `client_colors(user_id, client_id, color)`, legenda w ustawieniu `client_legend_<id>`, trasy `POST /api/clients/colors`, `PUT /api/clients/colors/legend`; OSOBISTE dla użytkownika, wspólna legenda z wyszukiwarką; UI: `clrDot`, `clientColorDialog`, filtr `data-flt=color`). Wcześniej v1.61 (wyszukiwarka kontaktów: `public/js/finder.js` i mapa `public/js/fmap.js` (wczytywana dopiero po wejściu), pozycja menu `__find` widoczna z klasą `has-finder`; silnik jest w panelu; pliki finder.js, fmap.js i apollo.js identyczne w obu CRM-ach). Wcześniej v1.60 (Apollo na karcie klienta: `public/js/apollo.js`, przycisk tylko z klasą `has-apollo`). Wcześniej v1.59 (wspólny agent.js z panelu). Wcześniej v1.58 (poprawki: kolejka wiadomości Krisa, okno filtra nad dolnym paskiem). Wcześniej v1.57 (układ na telefon: dolny pasek `renderBottomBar`/menu „＋” `togglePlus` w base.js, przyciski ok. 44 px, paski narzędzi zawijane; ikony konturowe we wszystkich motywach (`iconize`, EMO_ICON); grafika tła tylko logowanie + Pulpit; Pulpit = jedna lista „Co mam dziś zrobić” (domyślnie Dziś)). Wcześniej v1.56 (backup.js – ten sam plik w panelu i obu CRM-ach: „Pobierz kopię” w Administracja → Logowania i kopia, hasło + jednorazowy bilet, .tar.gz bez aktywnych sesji; kompresja odpowiedzi w server.js z wyjątkiem text/event-stream; wcześniej v1.55: kalendarz kont kierowniczych – Prezes i role na nim oparte oraz konta panelu – widzi tylko właściciel i zaproszeni: core.mgmtIds/hiddenFor/meetVisible, listAccess, Zespół, karta klienta, hub-agent widoki per zapytanie; Tablica ogólna: rozwijane szczegóły trasy na żywo; wcześniej v1.54: Kris: board_note; panel nie widzi kalendarza i aktywności Prezesa – core.bossIds, hub snapshot, lists; projekty może zakładać każdy z dostępem do sekcji; wcześniej v1.53: konektor Claude – connector.js, NIE USUWAĆ; wcześniej v1.52: konto administratora bez sekcji Zespół; trasy wielodniowe z noclegiem; zaplanowany start trasy; wybór adresu z listy; cache rtm-crm-v54); wcześniej v1.49 (nowa kopia agent.js – naprawa „głuchego” mikrofonu na iPhonie; cache rtm-crm-v51; kris.js przepuszcza `/api/kris/admin-voices` (panel wpuszcza na razie tylko administratorów Polkrysu), nowa kopia agent.js, cache rtm-crm-v45; wcześniej v1.42 (nowa kopia agent.js: wybór głosu ElevenLabs z listy administratora, cache rtm-crm-v44; wcześniej v1.41 (kris.js: przepuszcza `/api/kris/stt-start` i przekaźnik WebSocket `/api/kris/stt-ws?t=` → panel (rozpoznawanie mowy ElevenLabs; `server.on('upgrade')` w server.js, zależność `ws`), nowa kopia agent.js, cache rtm-crm-v43; wcześniej v1.40 (kris.js przepuszcza `/api/kris/tts` (naturalny głos ElevenLabs z panelu), nowa kopia agent.js, cache rtm-crm-v42; wcześniej v1.39: nowa kopia agent.js/agent.css: wygląd okna Krisa A/B/C/D do wyboru w ustawieniach, cache rtm-crm-v41; wcześniej v1.38: nowa kopia agent.js: na iPhonie jeden strumień mikrofonu na rozmowę głosową (mniej pytań o mikrofon); `GET /api/sections/lists` w core.js – ręczne listy klientów dla Krisa (id, nazwa, can_edit, client_ids); dopisywanie/usuwanie przez istniejące `POST /api/sections/:id/members`; nowa kopia agent.js/agent.css: okno Krisa na komputerze jak na telefonie; stopka jak na telefonie, Enter wysyła dyktowanie; zużycie i limit kosztu; nowy przycisk Krisa, przesuwany; scalone: zmiany klienta z innego konta – `integrations.js` GUS/Google Places/SMS, `public/js/integr.js`, pliki przy zadaniach `list_files`, zdjęcia z aparatu, klikalny pulpit – z asystentem Kris z przełącznikiem „Dokładniej”: robi wszystko w CRM-ie po zatwierdzeniu, zadania cykliczne z pushem, z plikami – `kris.js`, `public/agent.js`, `public/agent.css`), cache `rtm-crm-v40` w `public/sw.js`. Kolejne wydanie: v1.39 / v41. `kris.js`, `hub.js`, `hub-agent.js` są identyczne w obu CRM-ach; `public/agent.js`/`agent.css` – kopia z panelu. Opis: skill `kris-agent` w panel-centralny.

## Czym różni się od Polkrys CRM

- **Brak modułu ofert** (usunięte w całości): sekcja „Oferty”, oferty PDF/xlsx, kalkulator kartonów, kalkulator lita, wizualizator 3D (three.js), siatki NG, seed produktów, `offer-assets/`, puppeteer-core i Chromium w obrazie Dockera. Nie przywracaj ich bez wyraźnej prośby. Biblioteka pdf.js (`public/vendor/pdfjs`) zostaje – używa jej podgląd plików.
- Usunięte też ślady w innych modułach: KPI/feed „oferty” w widoku Zespół (`core.js` `/api/team`, `public/js/team.js`), funkcja uprawnień `calculator`, klucze `UI_STATE` `calc`/`lita` (zostały `theme`, `bpos`).
- **Identyfikacja RTM:** kolory ze strony rtm-opakowania.pl – ciemna zieleń `#004438` (`--navy`), zieleń `#00985F` (`--blue`), link/akcent `#007A4C` (`--blue2`), krem `#FDF4E3` / `#FCF6EB`, piasek `#F7DBA7`. Nazwy zmiennych CSS zostały po Polkrysie (`--navy`, `--blue`) – to teraz zielenie.
- Grafika: `public/brand/logo.svg` (logo RTM, przezroczyste tło), `logo-white.svg`, `znak.svg` (sam znak: romb + strzałka), tło `romby-1.svg` (smuga rombów) i `romby-2.svg` (duże romby). Ikony PWA w `public/icons/` (kremowy kwadrat + znak). Animacja startowa: znak RTM przelatuje przez ekran (`intro.css`, `index.html`).
- Wspólny serwer z Polkrysem: RTM ma **własny folder, bazę, domenę i kontener** `rtm-crm`; HTTPS daje wspólna brama Caddy w `/opt/proxy` (pliki w `proxy/`).

## Stos i struktura

- **Serwer:** Node 22, Express, better-sqlite3 (`crm.db` w `DATA_DIR`), web-push, exceljs, multer, mammoth, qrcode (2FA).
- `server.js` – logowanie, sesje, push, ładuje moduły. Każdy moduł: `module.exports = function x({ app, db, auth, wrap, HttpError, now, getCore })`, schemat zakłada sam (`CREATE TABLE IF NOT EXISTS`), migracje przez `PRAGMA table_info` + `ALTER TABLE ADD COLUMN`.
- Moduły: `core.js` (klienci, uprawnienia `requireSection`/`canSeeClient`/`isAdmin`, `getSetting`/`setSetting`, `/api/calendar`, `/api/team`), `lists.js` (zadania, cele, spotkania `kind='meeting'`), `routes.js` (trasy, Nominatim, `autoTick`), `google.js` (Kalendarz Google, iCal), `lands.js` (landy DE/AT), `preview.js` (podgląd plików), `board.js`, `chat.js`, `regions.js`, `excel.js`, `security.js`, `admin-tool.js`.
- **Frontend:** czysty JS bez bundlera; `public/js/*.js` w kolejności z `public/index.html` (theme, intro, base, clients, work, boards, team, routes, emoji, more). Nowy plik JS/CSS dopisz do index.html **i** do listy SHELL w `public/sw.js`. Wspólny stan `S` i funkcje z `base.js`: `api()`, `toast()`, `modal()`, `esc()`, `hm()`, `DAYS`. Zdarzenia przez delegację `document.addEventListener('click' | 'change')` i atrybuty `data-*`. Style: `public/style.css` + `public/themes.css`.
- Stan UI per użytkownik: `/api/me/state/:key`, `UI_STATE = ['theme','bpos']` w core.js; nowy klucz dopisz do `UI_STATE`.

## Konwencje

- Każda zmiana w `public/` wymaga podbicia wersji cache w `public/sw.js` (`rtm-crm-vNN`, +1).
- Po edycji: `node --check` zmienionych plików, potem całość frontendu (jeden zakres globalny):
  ```bash
  for f in $(grep -o 'src="/js/[^"]*' public/index.html | sed 's#src="#public#'); do cat $f; echo; done > /tmp/all.js && node --check /tmp/all.js
  ```
- Uwaga na komentarze `//`, które połykają kod przy edycji linii.
- Strefa czasowa: serwer w Dockerze działa w UTC, daty planów liczymy w `Europe/Warsaw` przez `Intl`.
- Teksty w UI krótkie, po polsku, z emoji w stylu reszty aplikacji.
- Motywy: reguły przez `:where(.btn)`; `modal()` zwraca `{ form }`, pola przez `form.elements.x`.
- Regex z polskimi literami: `[\p{L}\d]` z flagą `u`, nie `\w`.
- `GROUP_COLORS` w base.js to nazwane kolory grup klientów (niebieski = niebieski) – nie zamieniać na zielenie RTM.
- Zmiany przydatne też w Polkrys CRM opisz użytkownikowi – to osobne repozytorium.

## Testowanie lokalne

```bash
pkill -f "node server.js"; mkdir -p /tmp/crm-test; (DATA_DIR=/tmp/crm-test PORT=3398 setsid nohup node server.js >> /tmp/crm-test/log 2>&1 &)
```
- Pusta baza: pierwsze wejście = formularz „Pierwsze uruchomienie” (`input[name=name|login|password]`) albo `POST /api/setup {name, login, password}` z nagłówkiem `Origin`.
- Playwright: `/?nointro`, logowanie `input[name=login]`/`input[name=password]` + Enter, sekcje przez `location.hash = '#/clients'` itd., `timezoneId: 'Europe/Warsaw'`.

## Wydanie nowej wersji

1. Podbij `public/sw.js` (`rtm-crm-vNN`), dopisz nową funkcję do tego pliku i zrób commit bez zipów:
   ```bash
   git add -A -- . ':!*.zip' && git commit -qm "v1.XX: krótki opis po polsku"
   ```
2. Spakuj z katalogu nadrzędnego (folder w zipie musi się nazywać `rtm-crm`):
   ```bash
   cd /home/user/wdrozenie && rm -f rtm-crm/rtm-crm-v1-*.zip && zip -qr rtm-crm/rtm-crm-v1-XX.zip rtm-crm -x 'rtm-crm/node_modules/*' 'rtm-crm/.git/*' 'rtm-crm/data/*' 'rtm-crm/*.zip'
   ```
3. Wyślij zip i podaj kroki (PowerShell na Windows, każde polecenie w osobnym bloku):
   1. `cd $HOME\Downloads`
   2. `scp rtm-crm-v1-XX.zip root@178.250.46.95:/tmp/`
   3. `ssh root@178.250.46.95`
   4. `cd /tmp && rm -rf rtm-crm && unzip -oq rtm-crm-v1-XX.zip && \cp -rf /tmp/rtm-crm/. /opt/rtm-crm/`
   5. `cd /opt/rtm-crm && docker compose up -d --build --force-recreate crm`
   6. `curl -s https://<domena RTM>/sw.js | grep -o "rtm-crm-v[0-9]*"`
   7. `exit`, potem Ctrl+F5.

## Serwer (wspólny z Polkrys CRM)

- VPS cyber_Folks 178.250.46.95 (4 rdzenie, 8 GB RAM, 100 GB, AlmaLinux + Docker).
- `/opt/polkrys-crm` – Polkrys (kontener `polkrys-crm-crm-1`, sieć `polkrys-crm_default`), jego własny Caddy jest wyłączony.
- `/opt/rtm-crm` – RTM (kontener `rtm-crm`, sieci `rtm-crm_default` + zewnętrzna `web`).
- `/opt/proxy` – brama Caddy (kontener `proxy-caddy`, porty 80/443), `Caddyfile` z blokami `{$POLKRYS_DOMAIN}` i `{$RTM_DOMAIN}`, nazwy w `/opt/proxy/.env`. Po zmianie: `docker compose up -d --force-recreate`.
- Polkrys aktualizujemy tylko poleceniem z `crm` na końcu (`docker compose up -d --build --force-recreate crm`), żeby nie startował jego stary Caddy.

## Panel centralny (hub.js, od Polkrys v6.84 / RTM v1.01)

- `hub.js` – integracja z osobną aplikacją „Panel centralny” (folder `panel-centralny`, subdomena np. panel.polkrys-crm.pl). Panel woła CRM po sieci Dockera z nagłówkiem `X-Hub-Key` = `HUB_KEY` z `.env` (klucz przyjmowany tylko z prywatnego IP i bez `X-Forwarded-For`). Bez `HUB_KEY` hub jest wyłączony.
- Użytkownik huba: `dyrektor` (`is_hub=1`, admin) – w jego imieniu panel tworzy zadania, ogłoszenia, spotkania, odpowiada na czat.
- Endpointy: `GET /api/hub/snapshot` (handlowcy, klienci z liczbą notatek, spotkania, trasy, nieobecności, prośby, zadania, cele, ogłoszenia i potwierdzenia), `POST /api/hub/requests` i `/requests/:id` (`agree|cancel`), `POST|DELETE /api/hub/tasks`, `PUT /api/hub/goals`, `POST /api/hub/board/:id/remind` (push do niepotwierdzonych), `POST /api/hub/board/:id/ack-required`, `PATCH /api/hub/me`.
- Prośby o termin: rodzaje `REQ_KINDS` = client, trip, office, call (stare joint/meeting/other mapowane).
- Front: `public/js/hub.js` (nieobecności, prośby, zadania z checklistą, cele, ogłoszenia z potwierdzeniem). Notatki klienta pokazują datę dodania.
- **Mapa (trasy) dla 400–500 klientów:** kropki 12 px w kolorze opiekuna, grupowanie (`clusterClients` – siatka w pikselach, od 40 punktów i poniżej zoomu 13; kółko z liczbą i kolorami opiekunów; klik przybliża, a klienci w jednym miejscu otwierają listę), filtr „Pokaż” (klienci / potencjalni / bez kontaktu 45+ dni – `lastNote` z `/api/map/clients`), mapa ok. 75% szerokości, zwijany panel tras (`S.rt.side`, localStorage `rt_side`), „⛶ Pełny ekran” (`requestFullscreen`, zapasowo `.rt-max`).
- **Asystent AI panelu (`hub-agent.js`, od Polkrys v6.85 / RTM v1.02):** pełny odczyt bazy dla agenta panelu, tylko z `X-Hub-Key`: `GET /api/hub/agent/schema`, `POST /api/hub/agent/query` (SELECT, readonly), `GET /api/hub/agent/client/:id`, `GET /api/hub/agent/search?q=`. Ukryte: `sessions`, `push_subscriptions`, `google_accounts`, kolumny haseł/2FA/tokenów (`HIDDEN_TABLES`, `SECRET_COL`). Nowa tabela z hasłami lub tokenami → dopisz ją tam. Plik jest identyczny w obu CRM-ach.
- **Poziomy prywatności dla panelu** (`hub_privacy` w `app_settings`, ustawia admin CRM-u: Administracja → Użytkownicy → „Co widzi Panel centralny”, `HUBPRIV` w `public/js/more.js`; domyślnie `general`):
  - `general` (Ogólnie) – terminy spotkań bez klienta i notatek, nieobecności, trasy z nazwami klientów, liczba reklamacji; klienci tylko jako anonimowe punkty (`anon:true`, współrzędne zaokrąglone do 0,01°, opiekun, etap, data kontaktu) – do mapy i liczb na handlowca;
  - `medium` (Średnio) – jak wyżej + lista klientów (nazwa, miasto, opiekun, etap, status, ostatni kontakt, `lat/lng`), bez telefonów i notatek, nazwa klienta przy spotkaniach, reklamacje bez opisów;
  - `full` (Wszystko) – pełne dane, notatki, oferty, raporty.
  - Czatów handlowców panel nie widzi nigdy. Przy `general|medium` pośrednik panelu nie dostaje `/api/clients|notes|attachments|offers|search` (403).
- **Położenie klientów dla panelu:** snapshot co 10 min woła `getRoutes().geoMissing()` (routes.js zwraca `{ geoMissing }`), które dopisuje klientów bez współrzędnych do kolejki geokodowania Nominatim.
- **Zadania z panelu i z projektów:** `hub_tasks.outcome` (`''|done|half|wont`) + tabela `hub_task_notes`; `POST /api/hub-task/:id/report {outcome, note}` wysyła powiadomienie do autora w panelu. Projekty (`projects.js`): raport do zadania `POST /api/projects/:id/task-report`, pomysły (`project_ideas`, styl karteczki `style`, reakcje z 💩).
- **Zaproszenia i udostępnianie projektów (od Polkrys v6.94 / RTM v1.11):** handlowiec tworząc projekt może (nie musi) zaprosić osoby z zespołu i/lub udostępnić projekt kierownictwu (konta panelu `is_hub=1` – `panelPeople()`); jedno pole `members`, walidacja `memberIds()`. Etapy/zadania nadal tylko `validIds()` (kont panelu nie przypisuje się do zadań). Zaproszeni dostają „🚩 Zaproszenie do projektu” i widzą „👥 Uczestniczysz w projekcie organizowanym przez …”; konto panelu dostaje wpis w `hub_inbox` („📁 … udostępnia Ci projekt”). Migawka hub zwraca `sharedProjects` (`sharedForHub()`: tylko projekty z kontem panelu w członkach; etapy, zadania, ostatnie 3 notatki). Frontend: `pjIsPanel`, `pjPeopleOf` pomija konta panelu.
- **Trasy – nowy klient:** `route_stops.is_new`; przy planowaniu można dodać klienta spoza bazy („🆕 nowy klient”, `rtNewClientDialog`), panel pokazuje „jedzie do nowego klienta”.
- **Rola „Dyrektor handlowy”** (`director`, migracja `role_director_v1`) – uprawnienia jak Prezes.
- `hub.js` jest identyczny w obu CRM-ach – zmieniaj w obu naraz.
- **Konto techniczne panelu nigdy nie przejmuje konta człowieka** (od Polkrys v6.93 / RTM v1.10): `hubUser` używa loginu `dyrektor` tylko, gdy to konto techniczne bez historii logowania (`realUser`: wpis w `login_events` z ok=1 albo sesja); inaczej tworzy `dyrektor-panel`. Przy starcie konta `is_hub=1` z historią logowania wracają do zwykłych (`is_hub=0`, log „hub: przywrócono zwykłe konto…”) – tak naprawiono konto Miłosza w RTM, które znikało z użytkowników i miało klientów „bez opiekuna”.

## Wideorozmowy (video.js, od Polkrys v6.95 / RTM v1.12)

- Własny serwer Jitsi z folderu `rtm-crm/wideo/` (oficjalny docker-jitsi-meet `stable-11509-2` + `docker-compose.override.yml`), adres np. https://wideo.polkrys-crm.pl przez wspólną bramę Caddy (`{$VIDEO_DOMAIN} → wideo-web:8000`), UDP 10000 otwarty na serwerze.
- `.env`: `VIDEO_URL`, `VIDEO_SECRET` (= `JWT_APP_SECRET` serwera wideo, ten sam w obu CRM-ach i w panelu), `VIDEO_APP_ID` (domyślnie polkrys-wideo). Pusto = przyciski wideo ukryte (`/api/video/config`).
- `video.js` (identyczny w obu CRM-ach i w panelu): `POST /api/video/room` (losowy pokój `pk-…`/`rtm-…`/`panel-…`), `POST /api/video/join {room}` → podpisany link (JWT HS256, 8 h, `moderator:true`).
- Czat: znacznik `[[wideo:POKÓJ]]` w treści wiadomości = zaproszenie (karta „📹 Dołącz”), dzwonek `vRing` (okno + 10 sygnałów), push `vPush` z `&video=room` (startowy `vAsk`). Zamkniętego CRM-u nie da się uruchomić samoczynnie – tylko trwałe powiadomienie push.
- Kalendarz: spotkanie z `video:true` (`lists.video_room`), zaproszeni akceptują (Akceptuję/Odrzucam), własne przypomnienie `meeting_attendees.remind_before` (`POST /api/lists/:id/my-remind`), push „📹 Wideorozmowa się zaczyna” o czasie (`start_sent`), „📹 Dołącz” ±15 min w agendzie.
- Hub: `POST /api/hub/video` (panel planuje rozmowę z osobami tej firmy – spotkanie konta panelu), `DELETE /api/hub/video/:room`, `POST /api/hub/rsvp/:id`.
- Okno rozmowy w CRM-ie (`vDock` w more.js): iframe z `allow="camera; microphone; display-capture…"`, przyciski pomniejsz (róg ekranu, rozmowa trwa przy zmianie sekcji) / pełny ekran / nowa karta / Zakończ; na telefonie pełny ekran.
- security.js: `frame-src` i `Permissions-Policy` (camera, microphone, display-capture, fullscreen) dopuszczają tylko origin z `VIDEO_URL` – bez tego okienko rozmowy jest puste.
- Wygląd i prywatność Jitsi: `wideo/custom-config.js` (pasek przycisków bez „hangup” – kończy przycisk „Zakończ” okienka, P2P wyłączone, bez zewnętrznych usług) i `custom-interface_config.js` (bez znaków Jitsi), montowane w override; `.env`: `ENABLE_P2P=false`, `JVB_DISABLE_STUN=true`.
- Dzwonienie (chat.js, tabela `video_ring`): po zaproszeniu `[[wideo:…]]` push „📹 X dzwoni…” co 6 s do osób bez otwartego CRM-u (`isLooking`), maks. 45 s, potem „📵 Nieodebrane połączenie”; `POST /api/video/ring/:room/answer|decline|cancel`, `GET /api/video/ring/:room`. Front: `vRing` z melodyjką w pętli (`vToneStart`) i wibracją, sprawdza stan co 3 s; `vJoin` = answer, „Zakończ” w okienku = cancel. Konta panelu (is_hub) pomijane.
- Rozmowa grupowa bez zapisywania grupy: `vGroupCallDialog` (przycisk „📹 Grupowa” na czacie) – zaproszenie do rozmowy 1:1 każdej osoby, ten sam pokój. Zapisane grupy: „＋ Grupa”, edycja członków „👥 Członkowie”.
- Tła rozmów: `wideo/tla/*.jpg` + `tla/branding.json` (`DYNAMIC_BRANDING_URL`); rozmycie wbudowane w Jitsi.

## Pliki prywatne i udostępnianie (od Polkrys v6.95 / RTM v1.12)

- Widoczność `me` (🔒 tylko ja – nie widzi nawet administrator), `custom` (wybrane osoby/role), `all`. `canSeeFile` nie ma już wyjątku dla admina.
- Tabela `file_inbox(file_id,user_id,shared_by,shared_at,seen_at,hidden)` = „Udostępnione mi”: `shareInbox()` przy wysyłce z `custom`, przy dopisaniu osób w PATCH i w `POST /api/files/:id/share {users}` (autor; admin przy plikach dla wszystkich). „NOWY” = `seen_at IS NULL`; otwarcie pliku (`GET /api/files/:id` bez `?thumb=1`, preview, `POST …/seen`) zdejmuje.
- `POST /api/files/:id/copy {visibility:'me'|'all'}` = „📥 Zapisz u siebie” (kopia na dysku, `files.origin` = „od X”, oryginał chowany); `POST /api/files/:id/hide`; `GET /api/files/unseen` → licznik przy „Pliki” w menu (`S.newFiles`, `refreshNewFiles` w `refreshBell`).
- Front (more.js): zakładki 📁 Moje pliki · 📨 Udostępnione mi · 🏢 Dla wszystkich · Wszystkie; `shareFileDialog`, `copyFileDialog`. Konta panelu (`hub`) są na liście osób jako „… (Panel centralny)”.

## Skrzynka ✉️ Wiadomości (mail.js + public/js/mail.js, od Polkrys v6.95 / RTM v1.12)

- Oba pliki są IDENTYCZNE w obu CRM-ach (zmiana w jednym = skopiuj do drugiego). Podpięte w server.js przed czatem: `require('./mail')({ app, db, auth, wrap, HttpError, now, notifyUser, upload, UPLOAD_DIR })`.
- Tabele: `mail_threads` (temat, ref_type/ref_id/ref_label), `mail_members` (read_at, archived), `mail_messages`, `mail_files`. Odniesienia: request, task, meeting, client, complaint, project.
- API: `GET /api/mail?box=inbox|sent|archive|all&q=&ref=type:id`, `/api/mail/unread`, `/api/mail/people` (konta panelu `hub` jako „… (Panel centralny)”), `GET /api/mail/:id` (oznacza przeczytane; `?peek=1` nie), `POST /api/mail` (multipart lub JSON `{subject,to,body,refType,refId,refLabel}`; bez odbiorców przy request/task → właściciel prośby albo pierwsze konto hub), `POST /api/mail/:id/reply {body,addTo}`, `/archive {archived}`, `/unread`, `GET /api/mail-file/:id`. Powiadomienie push `url:'/?mail=ID'`.
- Front: wirtualna sekcja `__mail` (stała pozycja „✉️ Wiadomości” na końcu menu + przycisk koperty `data-act="mail"` w górnym pasku, licznik `M.unread`, odpytywanie co 45 s). `mailCompose({to,subject,ref,body})` pokazuje wcześniejsze wątki w tej sprawie.
- „✉️ Napisz w tej sprawie” = przycisk `data-mailref="type|id|label"` + `data-mailto="ids"`: prośba o termin i zadanie (hub.js), spotkanie (work.js `meetPeopleHtml`), klient (clients.js `detailHtml`), reklamacja (more.js). Karta sprawy w wątku (`data-mailopenref`) otwiera rzecz (`mailOpenRef`: Pulpit + podświetlenie `.flash`, `openMeeting`, `openClient`, `openFromParams`).
- Panel centralny czyta i pisze przez swój pośrednik (`/api/crm/(pk|rtm)/mail…`) jako konto techniczne osoby (X-Hub-As), więc wiadomości panel ↔ panel też są wątkami w CRM-ie.

- **Klient wpisany ręcznie (okno „Dodaj” → Spotkanie):** pole `clientText` pod listą klientów; gdy nie wybrano klienta z listy, nazwa trafia do tytułu („Spotkanie – Nazwa” albo „Tytuł – Nazwa”), clientId=null. Nie tworzy klienta w bazie. Wpisanie tekstu czyści wybór z listy i odwrotnie (work.js, eventDialog).

- **Google → CRM (dwukierunkowy kalendarz, google.js):** co 3 min `pullAll()` pobiera zmiany z Kalendarza Google (events.list z `syncToken`, `singleEvents`, `showDeleted`; pierwsze pobranie od 7 dni wstecz; 410 → pełne od nowa). Nowe wydarzenia → spotkanie w `lists` (`google_origin=1`, `all_day`, `remind_before=0`, bez klienta). Zmiana w Google → zmiana w CRM; usunięcie w Google kasuje tylko spotkania z `google_origin=1`. Wydarzenia CRM (extendedProperties `*MeetingId`/`*ReminderId`) są pomijane. Edycja w CRM spotkania z Google → PATCH (tytuł, miejsce, termin), usunięcie w CRM → usuwa w Google. Przełącznik `google_accounts.pull_from_google` (POST `/api/google/pull {on}`), checkbox w oknie „Synchronizacja kalendarza”; POST `/api/google/sync` wysyła i pobiera. Uprawnienie `calendar.events` wystarcza – bez ponownego łączenia.

- **Wydarzenia 📅 (lists.is_event=1):** typ „Wydarzenie” w oknie „Dodaj” (POST meetings z `event:true`, bez klienta). Nie liczą się do statystyk spotkań (KPI, zespół, cele hub, „bez notatki”, aktywność), są prywatne (widzi właściciel i zaproszeni, nie przełożony ani panel). Wszystko z Google przychodzi jako wydarzenie. Filtr kalendarza `event` (chip `.evt`).
- **Usuwanie wszędzie:** usunięcie w Google kasuje w CRM także spotkania i przypomnienia założone w CRM (hook `gcal.onMeetingRemoved` powiadamia uczestników). „Synchronizuj teraz” = pobranie przyrostowe + pełne (`pullUser(id,true)`): pobiera wszystkie przyszłe wydarzenia i usuwa z CRM te, których w Google już nie ma (CRM: tylko przyszłe i starsze niż 60 s). Wydarzenia cykliczne – rok do przodu.

- **Pełna karta klienta:** przycisk „⤢ Karta klienta” w rozwiniętym kliencie → widok `#/<sekcja>/klient/<id>` (`S.cardId`, `openClientCard`, `renderClientCard`, `detailHtml(d, true)`: nagłówek `clientCardHead` + siatka `.cf-grid` – po lewej duże notatki z wyszukiwarką `[data-nsearch]`, po prawej dane, zadania, terminy, załączniki). Przeciągnięcie plików na kartę = załącznik (na notatkę = do notatki). `go()` zeruje `S.cardId`; popstate obsługuje `/klient/ID`.
- **Dyktowanie 🎤 (base.js):** `dictateBtn()` + globalny handler `[data-dictate]` – Web Speech API (pl-PL, ciągłe), wpisuje do textarea w `.note-add` / `.modal`; „kropka”, „przecinek”, „znak zapytania”, „nowa linia” → znaki. Przy notatkach klienta i w oknie edycji notatki (promptDialog multiline). Brak API (np. Firefox) → podpowiedź o mikrofonie na klawiaturze.

- **Prywatne zadania + oznaczanie osób:** listy zadań i notatniki (`lists.kind=todo`) widzi wyłącznie właściciel – także nie admin/przełożony (`loadLists(ownerId, req)`, `listAccess`, `itemOr404`, `/api/dashboard` done/postpone, hub.js bez todo, `od_list` liczy tylko własne). Tabela `item_people(item_id,user_id)`: oznaczeni (👥 przy zadaniu, „Oznacz osoby” w Dodaj→Zadanie na liście) widzą zadanie w sekcji „👥 Oznaczono Cię” (GET `/api/tagged-tasks`), w kalendarzu/pulpicie, dostają push przy oznaczeniu i przypomnienia; mogą tylko odhaczyć (PATCH `{done}` → push do autora). Zadania „u klienta” (checklist_items) nadal widzą osoby z dostępem do klienta.

- **Administrator w kalendarzu = zwykły użytkownik:** `collectEvents` dla `isAdmin(u)` wymusza `mine:true` (bez owner/bok) – kalendarz i pulpit pokazują tylko jego sprawy; w UI ukryte „Wszyscy / Opiekun / Opiekun BOK” i „Cały zespół”. Sekcja „Zespół” bez zmian.

- **Telefon: przycisk ＋ (FAB) do dodawania klientów:** na ekranie ≤900 px pasek `.toolbar` przewija się w bok i „＋ Klient” był niewidoczny. W `renderClients` (clients.js, po `list-foot`) okrągły `.fab` z `data-act2="new-client"` (ten sam handler co „＋ Klient”), te same warunki uprawnień. CSS: `.fab` ukryty na komputerze, chowa się przy otwartym oknie (`body:has(.modal)`) i menu (`.shell.side-open`).
- **Trasy – kategorie na mapie (routes.js):** pasek `#rt-cats` nad mapą: Klienci / Potencjalni / każda lista ręczna (`clientlist` z `manual`, np. „Klienci od Kasi”; nowe listy pojawiają się same, gdy mają klientów) / 🗺 Wspólna (`S.rt.flt.cat`, localStorage `rt_cat`, domyślnie `all`). `mapCatOf(c)`: członek listy ręcznej (`S.members`) → `l:<id>`, potem `stage='lead'` → `lead`, reszta → `client` (ta sama zasada co `baseClients` – klient z listy nie jest w „Klienci”). Pinezki `client` w kolorze opiekuna, pozostałe żółte `.mpin.y` (#F5C400, obwódka w kolorze opiekuna); `title` = „nazwa · kategoria · opiekun”, w dymku `.pop-cat`. Klastry: żółty wycinek dla nie-klientów. Z `OWNER_COLORS` usunięty ciemnozłoty #946800 (→ #1B4965), żeby nie mylił się z żółtym. Dawny wybór „Pokaż” → „Kontakt: brak 45+ dni” (`flt.stage='cold'`).

## Awaria / utrzymanie (dla przyszłego asystenta)
- Kod działa w Dockerze (`node:22-bookworm-slim`, Caddy 2, `restart: unless-stopped`) – aktualizacje systemu VPS go nie zmieniają. Baza: SQLite w `data/`, kopia co godzinę do `data/backups` (14 dni, security.js) – leży na tym samym VPS, warto mieć snapshoty u dostawcy.
- Diagnoza: `cd /opt/<crm> && docker compose ps` oraz `docker compose logs --tail 100 crm`; typowe przyczyny: pełny dysk (`df -h`), awaria VPS, zmiany w usługach zewnętrznych (Google Calendar API, kafelki OSM, web push), błąd w świeżo wgranej wersji (wtedy wgrać poprzednią paczkę zip).
- Repozytoria nie mają zdalnego origin – kod jest w paczkach zip i na serwerze; zalecane prywatne repo GitHub.

- **Pulpit – wpisy klikalne (work.js, handler `[data-ev]`):** spotkanie → `openMeeting`; zadanie z listy (`src:'list'`) → `openListItem(listId, itemId)`: checklista spotkania → okno spotkania, inaczej sekcja Zadania (albo tablica z `l.sectionId`), czyści `S.taskFilter`, przewija do `[data-litem]` / `[data-tagged]` i podświetla (`.flash`, 3 s); zadanie/przypomnienie u klienta → `openClientCard` (pełna karta); bez klienta i listy → Kalendarz. Kliknięcie przycisków Zrobione/Przesuń nie nawiguje. CSS: strzałka `›` przy `.dash .ev`, podświetlenie przy dotknięciu.

- **Usługi zewnętrzne (integrations.js + public/js/integr.js):** `GET /api/integrations` → flagi (`S.integr`, ładowane w `loadConfig`). Klucze tylko w `.env` (opis w `.env.example`); bez klucza funkcja ukryta.
  - **NIP / GUS:** kolumna `clients.nip`. `GET /api/nip/:nip` (suma kontrolna NIP, cache `gus_cache` 7 dni): GUS BIR 1.1 SOAP (`GUS_KEY`; klucz testowy `abcde12345abcde12345` → środowisko testowe GUS) + biała lista VAT MF (bez klucza: nazwa, adres, VAT, konta, KRS). Bez `GUS_KEY` dane tylko z MF. Województwo z GUS albo `regions.locate` (eksportowane). UI: pole NIP + „🔎 Pobierz z GUS” w oknie Nowy klient (`[data-gus-form]`), w danych klienta „🔎 GUS” (`[data-gus-client]`) → okno z polami do zaznaczenia → PATCH.
  - **Google Places:** `POST /api/places/search {q, box}` (Places API New, searchText z `locationRestriction` = widok mapy, `GOOGLE_PLACES_KEY`, `PLACES_URL` do testów) – oznacza firmy już w CRM (`clientId`, bliskość + nazwa). `POST /api/places/add` → potencjalny klient z lat/lng (`geo_manual=1`) + notatka „📍 Dodano z Google Maps”. UI w Trasach: pole „Firmy z Google” (`placesBarHtml`, wymaga zoom ≥ 9), pinezki „G” (`.gpin`, szare = już w CRM), warstwa `S.rt.layers.places`.
  - **SMS (SMSAPI.pl):** tabela `sms_messages` (dir out/in). `GET/POST /api/clients/:id/sms` (numery: telefon firmy + osoby kontaktowe, limit 30/h na osobę). Wysłany SMS i odpowiedź = notatka klienta („📱 SMS do…”, „📩 Odpowiedź SMS…”, autor null). Odpowiedzi: callback `GET|POST /api/sms/in/<SMS_CALLBACK_SECRET>` (pola `sms_from`, `sms_text`, `MsgId`; odpowiedź „OK”) → klient po ostatnim SMS na ten numer albo po numerze w danych, push do osoby, która wysłała (albo opiekuna). Odpowiedź możliwa tylko przy `SMS_FROM=2way` / numerze dwukierunkowym; nazwa nadawcy (np. POLKRYS) = bez odpowiedzi. `SMS_NORMALIZE=1` usuwa polskie znaki (160 znaków zamiast 70). Przycisk `📱 SMS` (`smsBtn(d)`) w rozwiniętym kliencie i w karcie.
  - **E-mail do klienta (`email.js` + `public/js/email.js`, identyczne w obu CRM-ach):** prawdziwa poczta przez SMTP; nie mylić z `mail.js` (wewnętrzne Wiadomości). Serwer (`email_server`: host, port 465/587) ustawia administrator w menu konta → „Poczta e-mail”, każdy podłącza swoją skrzynkę (`email_accounts`, user_id 0 = wspólna). Hasło sprawdzane przy zapisie, szyfrowane AES-256-GCM, klucz w `DATA_DIR/email.key` (poza kopią do pobrania, więc po odtworzeniu z kopii hasła wpisuje się od nowa), nigdy nie wraca do przeglądarki.
    `GET/POST /api/clients/:id/emails`, szkic `PUT …/email-draft`, pliki `POST …/email-files`; załączniki: z komputera, pliki klienta, w Polkrys oferty PDF (`offersApi.listFor/pdfOf`), razem 20 MB; 50 e-maili/h na osobę; `nonce` chroni przed podwójną wysyłką; wysłany e-mail = notatka klienta („✉️ E-mail do…”). CRM nie odbiera poczty.
    **Wysłać może tylko zalogowana osoba** – `person()` odrzuca `req.hub`/`req.kris`; asystent zapisuje najwyżej szkic. Tabele `email_*` ukryte w `hub-agent.js`. NIE osłabiać. Treść pisze Kris przez panel (`/api/kris/mail-draft`).
  - Testy: atrapa `mock.js` (Places + sms.do) i `SMSAPI_URL`/`PLACES_URL` w env; GUS i MF działają na prawdziwych usługach (klucz testowy GUS).

- **Pliki i zdjęcia z aparatu wszędzie:** `camPick(attr, cls)` (clients.js) = `<input type=file accept="image/*" capture="environment">` – na telefonie od razu aparat; ikona 📷 ukryta na komputerze (`@media (pointer: fine)`), przyciski „📷” w karcie i bloku załączników zostają. `attPick` dodaje 📷 obok 📎 (notatki, zadania, cele klienta, nowa notatka/zadanie – wiele plików czeka w `pendingFiles`). `prepFiles` = nazwa „zdjecie-RRRRMMDDGGMM.jpg” dla zdjęć z aparatu + `shrinkFiles` (zdjęcia >1,2 MB → max 2000 px JPEG 0,85). Miniatury zdjęć zamiast nazw (`filesHtml`, `fileThumbs`).
  - **Tabela `list_files(list_id, item_id NULL)`** (lists.js): pliki przy zadaniach z list zadań i punktach spotkań (`POST /api/list-items/:id/files`) oraz całej listy – notatnik, spotkanie (`POST /api/lists/:id/files`); `GET|DELETE /api/list-files/:id` (dostęp jak do listy, oznaczony w zadaniu – podgląd). `shapeItem.files`, `shapeList.files`. UI: 📎/📷 w `litemHtml`, `listFilesHtml(l)` w notatniku i oknie spotkania, handler `[data-lf-up]` / `[data-lf-del]`, `afterListFiles(lid)`. „Oznaczono Cię” pokazuje pliki zadania.

## Konektor Claude – NIE USUWAĆ (od Polkrys v7.36 / RTM v1.51, panel v1.67)
- `connector.js` + linia w server.js zaraz po `hubApi = require('./hub')(…)`:
  `require('./connector')({ app, db, sec, wrap, HttpError });`
- Daje panelowi `POST /api/hub/connector-login` i `GET /api/hub/connector-user/:id` – logowanie handlowca w aplikacji Claude (konektor MCP w panelu, oauth.js). Bez tej linii konektor w Claude przestaje działać („CRM nie ma jeszcze obsługi konektora”).
- Przy każdej nowej wersji CRM-u sprawdź: `grep -c "require('./connector')" server.js` = 1.

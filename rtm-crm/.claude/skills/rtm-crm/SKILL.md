---
name: rtm-crm
description: Praca nad RTM CRM (CRM hurtowni RTM Opakowania; Node/Express + SQLite, PWA) – kopia Polkrys CRM bez modułu ofert. Struktura projektu, konwencje kodu, testowanie lokalne i procedura wydania nowej wersji (zip + wdrożenie na wspólny VPS z Polkrys CRM, z PowerShella). Używaj zawsze, gdy zadanie dotyczy RTM CRM: nowe funkcje, poprawki, trasy, kalendarz, klienci, wygląd, wdrożenie.
---

# RTM CRM

Wieloużytkownikowy CRM firmy **RTM Opakowania Sp. z o.o.** (hurtownia opakowań, Ośno 1B, 87-700 Aleksandrów Kujawski; firma powiązana z Polkrys). Powstał jako kopia **Polkrys CRM v6.83** – bez modułu ofert. Interfejs i komunikacja z użytkownikiem **po polsku**.

**Stan na 4.12.2026:** wersja v1.02 (hub-agent.js dla asystenta AI), cache `rtm-crm-v3` w `public/sw.js`. Kolejne wydanie: v1.03.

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
   cd /home/user && rm -f rtm-crm/rtm-crm-v1-*.zip && zip -qr rtm-crm/rtm-crm-v1-XX.zip rtm-crm -x 'rtm-crm/node_modules/*' 'rtm-crm/.git/*' 'rtm-crm/data/*' 'rtm-crm/*.zip'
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

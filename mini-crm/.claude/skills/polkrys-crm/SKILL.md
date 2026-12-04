---
name: polkrys-crm
description: Praca nad Polkrys CRM (Node/Express + SQLite, PWA, polkrys-crm.pl) – struktura projektu, konwencje kodu, testowanie lokalne i procedura wydania nowej wersji (zip + wdrożenie na VPS z PowerShella). Używaj zawsze, gdy zadanie dotyczy Polkrys CRM: nowe funkcje, poprawki, oferty, kalkulator, wizualizator 3D, trasy, kalendarz, wdrożenie.
---

# Polkrys CRM

Wieloużytkownikowy CRM firmy Polkrys (opakowania: kartony na pizzę, tektura lita, podkłady). Interfejs i komunikacja z użytkownikiem **po polsku**.

## Stos i struktura

- **Serwer:** Node 22, Express, better-sqlite3 (`crm.db` w `DATA_DIR`), web-push, exceljs, puppeteer-core (PDF), multer.
- `server.js` – logowanie, sesje, push, ładuje moduły. Każdy moduł ma postać `module.exports = function x({ app, db, auth, wrap, HttpError, now, getCore })`, a schemat bazy zakłada sam (`CREATE TABLE IF NOT EXISTS`). Migracje robi przez `PRAGMA table_info` i `ALTER TABLE ADD COLUMN`.
- Moduły:
  - `core.js` – klienci, uprawnienia (`requireSection`, `canSeeClient`, `isAdmin`), `getSetting` / `setSetting`, `/api/calendar`;
  - `lists.js` – zadania, cele i spotkania (`lists.kind='meeting'`, `meeting_at`, `duration_min`, `owner_id`);
  - `routes.js` – trasy, geokodowanie Nominatim i tryb automatyczny (`autoTick`);
  - `offers.js` – oferty PDF i xlsx, drzewo produktów z `productMeta`;
  - `calc.js` i `calcparse.js` – kalkulator;
  - `google.js` – Kalendarz Google i iCal;
  - pozostałe: `board.js`, `chat.js`, `regions.js`, `excel.js`, `security.js`.
  - `preview.js` – podgląd plików w CRM (`/api/attachments|files|complaint-files/:id/preview`): obraz, PDF (pdf.js w przeglądarce), tekst, xlsx (exceljs), docx (mammoth). Każdy link do pliku otwiera się w przeglądarce plików `openFileViewer` w base.js zamiast pobierania. Załączniki klienta mogą być przypięte do notatki, zadania lub celu (`attachments.ref_type` / `ref_id`).
- **Frontend:**
  - czysty JS bez bundlera; pliki `public/js/*.js` ładowane w kolejności z `public/index.html` (intro, base, clients, work, boards, team, routes, offers, calcparse, calc, viz3d, ngpdf, emoji, more);
  - wspólny globalny stan `S` i wspólne funkcje z `base.js`: `api()`, `toast()`, `modal()`, `esc()`, `hm()`, `DAYS`;
  - obsługa zdarzeń przez delegację `document.addEventListener('click' | 'change')` i atrybuty `data-*`;
  - style w `public/style.css`; service worker `public/sw.js`.
- **Wizualizator 3D:** three.js r147 (`viz3d.js`). Wysokość pudełka to całkowita wysokość H, a prostokątne pudełka mają `v.W`.
- **Siatki NG:** pdf.js 3.11 (`ngpdf.js`).

## Konwencje

- Każda zmiana w `public/` wymaga podbicia wersji cache w `public/sw.js` (`polkrys-crm-vNN`, +1). Inaczej użytkownicy zobaczą stary kod.
- Po edycji uruchom `node --check` dla zmienionych plików. Potem sprawdź całość: sklej pliki JS frontendu w kolejności z index.html i uruchom `node --check`, bo pliki dzielą jeden zakres globalny.
  ```bash
  for f in $(grep -o 'src="/js/[^"]*' public/index.html | sed 's#src="#public#'); do cat $f; echo; done > /tmp/all.js && node --check /tmp/all.js
  ```
- **Uwaga na komentarze, które połykają kod.** Przy edycji linii z komentarzem `//` łatwo wkleić kod za komentarz. Kilka razy zepsuło to produkcję, m.in. PDF ofert. Po zmianie sprawdź, czy deklaracje nie znalazły się w komentarzu.
- Oferty są prywatne dla właściciela; admin może przełączyć widok na oferty wszystkich użytkowników.
- Kartony na pizzę nigdy nie mają kolumny „karton”.
- Strefa czasowa: serwer w Dockerze działa w UTC, a daty planów (trasy, kalendarz) liczymy w `Europe/Warsaw` przez `Intl`.
- Teksty w UI mają być krótkie, po polsku i z emoji w stylu reszty aplikacji.

## Testowanie lokalne

```bash
pkill -9 -f "node server.js"; (DATA_DIR=/tmp/crm-test PORT=3398 setsid nohup node server.js >> /tmp/crm-test/log 2>&1 &)
```
- Konta testowe: admin, jan, ola, prezes, bok1 (hasło `haslo1234`). Logowanie przez `POST /api/login {login, password}`; trzeba zapamiętać ciasteczko i wysyłać nagłówek `Origin`.
- Playwright (`require('playwright')`, `chromium.launch()`): wejdź na `/?nointro`, zaloguj się przez `input[name=login]` / `input[name=password]` + Enter, a do sekcji przechodź przez `location.hash = '#/offers'`, `'#/routes'` albo `'#/calendar'`, bo na wąskim ekranie menu jest ukryte. Ustaw `timezoneId: 'Europe/Warsaw'`.
- Serwer potrafi paść między testami, więc restartuj go przed każdym przebiegiem.

## Wydanie nowej wersji

1. Podbij `public/sw.js` (`polkrys-crm-vNN`) i zrób commit.
2. Spakuj projekt z katalogu nadrzędnego (folder w zipie musi się nazywać `mini-crm`):
   ```bash
   zip -qr mini-crm/polkrys-crm-v6-XX.zip mini-crm -x 'mini-crm/node_modules/*' 'mini-crm/.git/*' 'mini-crm/data/*' 'mini-crm/*.zip'
   ```
3. Wyślij zip użytkownikowi. Krótko po polsku opisz zmiany i podaj kroki wdrożenia (użytkownik pracuje w PowerShellu na Windows, każde polecenie w osobnym bloku):
   1. `cd $HOME\Downloads`
   2. `scp polkrys-crm-v6-XX.zip root@178.250.46.95:/tmp/`
   3. `ssh root@178.250.46.95`
   4. `cd /tmp && rm -rf mini-crm && unzip -oq polkrys-crm-v6-XX.zip && \cp -rf /tmp/mini-crm/. /opt/polkrys-crm/`
   5. `cd /opt/polkrys-crm && docker compose up -d --build --force-recreate crm`
   6. `curl -s https://polkrys-crm.pl/sw.js | grep -o "polkrys-crm-v[0-9]*"` (powinien pokazać nowy numer)
   7. `exit`, potem Ctrl+F5 w przeglądarce.

## Ważniejsze funkcje (gdzie szukać)

- **Zapamiętywanie wpisów:** pola kalkulatorów (`AUTOSAVE_SEL` w base.js) zapisują się po 0,9 s przerwy w pisaniu (zdarzenie `change` z `detail: 'auto'` – handlery nie przeformatowują wtedy pola) i przy zamykaniu strony (`flushSaves` na pagehide/beforeunload, `api()` z `keepalive`). Stan szybkiej oferty kalkulatora kartonów (`calcSnap` / `calcRestore`) trzymany na serwerze: `/api/me/state/calc` (ustawienie `ui_calc_<uid>`).

- **Trasy (`routes.js` + `public/js/routes.js`):**
  - `planOf(r)` liczy przyjazd i wyjazd;
  - tryb automatyczny: serwerowy `autoTick` (czas wizyty + dojazd `legMin`, a przy spotkaniu czeka do `appt_at`);
  - trasy ze spotkań: `syncMeetingRoutes` tworzy trasę „🤝 Spotkania dd.mm” dla każdego dnia ze spotkaniami; trasy oznaczone `from_meetings` i `meet_sig`; ustawienie `fromMeetings`;
  - panel „📋 Plan wizyt”.
- **Motywy kolorystyczne:** `public/themes.css` (atrybut `html[data-theme=biz|night|rose|purple|burgund]`; brak atrybutu = „Klasyczny”). Reguły `@media (prefers-color-scheme: dark)` w style.css/intro.css są zawężone do `html:not([data-theme])` / `:root:not([data-theme])` – nowe reguły ciemnego trybu systemowego pisz tak samo. Wybór: menu „⋯” przy nazwisku → 🎨 Motyw kolorystyczny (`themeDialog`, `applyTheme`, `THEMES` w base.js); zapis per użytkownik `PUT /api/me/state/theme {t}` (setting `ui_theme_<uid>`, zwracany w `/api/me` jako `me.theme`); `public/js/theme.js` w <head> ustawia motyw z localStorage `crm_theme` przed renderem. Ikony menu: SVG `#ti-<typ sekcji>` (`navSvg`) widoczne tylko w nowych motywach, w klasycznym emoji.
- **Ikony w nowych motywach:** `iconize()` w base.js (MutationObserver) zamienia emoji z początku tekstu przycisków / nagłówków (`EI_SEL`) na `<svg class="ei"><use href="#ti-…">` wg `EMO_ICON`; `deiconize()` przy powrocie do „Klasycznego”. Nowe emoji → dopisz do `EMO_ICON` i symbol `ti-…` w sprite. Ikona tylko dla nowych motywów: `<svg class="ei ei-x">`.
- **Karteczki (boards.js):** swobodne przeciąganie myszą (`.bgrid.free`, `boardLayout`), pozycje per użytkownik w `/api/me/state/bpos` `{id:[x,y,z]}`; „↺ Ułóż automatycznie” (`data-barrange`) czyści pozycje; na dotyku zwykła siatka.
- **Katalog ofert – główne kategorie:** `productMeta` w `offers.js`: „Kartony na pizzę”, „Tektura falista” (`isFalista`: nazwa z „biało/szare” albo „Hamburger”; grupy `FALISTA_TYPES`: Kartony na pączki (podgrupa z nazwy PączekXxx), na ciastka i ptysie, na torty (Z klapą/Z rączką), Hamburgery, na pierogi, Pudełka cukiernicze; seed `seed_falista_v1` z `kalkulator-falista.json`), „Tektura lita” (`LITA_GROUPS`). Frontend: `OF_MAINS` w `public/js/offers.js`.
- **Kalkulator (`calc.js` + `public/js/calc.js`):** pozycje w `calc_rows` (seed: `seed/kalkulator-pizza.json` + `seed/kalkulator-falista.json` – pudełka, torty, hamburgery z polami tektura/gsm/min w `orig`, dopisywane przy starcie, jeśli ich brak); filtr grupy `grpOf`; kolumna ✎ (`S.calc.tbl.mark`) + wiersz „Zaznaczone” (`data-cbm`, `calcBulkMark`) = ta sama wartość dla wielu pozycji; kolumna „Oferta” = wybór do oferty.
- **Landy (DE, AT):** `lands.js` (`LANDS`, `landOf`) – w polu `voivodeship` zapisujemy niemiecką nazwę landu; frontend `regionLabel` / `regionOptions` / `landName` (base.js); filtr „Land” w sekcji z krajem DE/AT. Import (`excel.js`): kolumny Land/Bundesland, „Sachsen (Saksonia)” → „Sachsen”; nagłówki dopasowywane też „zawiera” (np. „Miejscowość / Miasto”); nazwa ≥ 95% → domyślnie „Uzupełnij”, opcja `overwriteAddr` zastępuje dane adresowe; pole „Tylko zaktualizuj” (`onlyUpdate`, front) zamienia wszystko poza „Uzupełnij” na „Pomiń”.
- **Kalkulator lita – tacki (`lita.js` + `public/js/lita.js`, zakładka Oferty → „Kalkulator lita”):** tabele `lita_groups` (dostawca, transport auta €) i `lita_rows`, seed `seed/kalkulator-lita.json` (z „Kkal talerzy”, arkusz GIETZ/Peerless); wzory w `litaCalc` (na 1000 szt.); pola ✎ (marża, %, est. marża, cena PLN) liczą wstecz cenę € (`litaSolve`); transport auta = km × €/km, na 1000 szt.: auto × kurs / `pallets` (33) / `pal_qty` (szt. na palecie) (`km`, `eur_km` w `lita_groups`; ręczna kwota czyści km); kurs € z NBP (`fx_eur_nbp`, co 3 h) albo ręczny (`fx_eur_manual`); `/api/lita/xlsx` – Excel z formułami. Kolumna „Minimalna marża” (`min_margin`, tekst: „700” = min. est. marża zł, „20%” = min. marża %) – `litaLow` podświetla na czerwono tylko pole Est. marża.
- **Kalendarz (`public/js/work.js`, `renderCalendar`):** domyślnie pokazuje tylko spotkania; typy przełącza się chipami legendy (`S.calTypes`, localStorage).
- **Oferty:**
  - drzewo produktów `ofTreeHtml`; kartony na pizzę dzielą się na „Rogi proste (K)” i „Rogi ścięte (Ś)”;
  - tektura lita: `LITA_GROUPS`;
  - zdjęcie nagłówka oferty według `offerMix`;
  - matryca do druku, strony z wizualizacją 3D i siatkami NG.
- **Oferta – jednostki i symulacja (v6.79):** pozycja ma `unit` = `szt` | `op` | `k` (cena za 1000 szt.; ilość wtedy w sztukach, wartość = cena × ilość / 1000). `pack` (szt. w zgrzewce) i `carton` (zgrzewek w kartonie) są edytowalne przy każdym produkcie, także pizzy. Własny produkt spoza katalogu: `custom: true`, `size` (opis), przycisk „＋ Własny produkt” (`ofCustomDialog`). Zakładka „🧪 Oferta symulacja” (`S.of.tab='sim'`, osobny szkic `S.of.sdraft`; zwykła oferta `S.of.ndraft`) zapisuje `data.sim=true`; w „Moje oferty” znaczek 🧪 i filtr „Rodzaj”.
- **Katalog ofert – produkty dodane ręcznie (v6.80):** kolumna `offer_products.extra` (JSON: main, group, sub, size, pack, carton, desc) nadpisuje metadane z nazwy (`applyExtra`, `metaOf` w PDF/Excel). API: `POST /api/offers/products`, `PATCH|DELETE /api/offers/products/:id` (usunięcie = active=0). Front: „＋ Nowy produkt” nad listą (`ofProductDialog`, podpowiedzi grup/podgrup), ✎/✕ przy produktach z `own: true`.
- **Oferta – dodatkowe koszty i edycja nazw (v6.81):** `data.extras` = [{label, price, per}] (dowolny opis, kwota, „za co”; nie wliczane do sumy) – sekcja „Dodatkowe koszty” w edytorze (`ofExtrasHtml`), w PDF (`.xcost`) i w Excelu. W symulacji nazwę/opis produktu z katalogu można zmienić – pozycja staje się `custom` z `base` (nazwa wyjściowa). „＋ Własny produkt” ma pole „Na podstawie produktu z katalogu” (wypełnia nazwę, opis, pakowanie).
- **Kontakty w ofertach (v6.83):** telefon/e-mail osób w `offer_settings.contactPhone/contactEmail` ({userId: …}); administrator edytuje je dla wszystkich w „Treści i ustawienia → Dane kontaktowe w ofertach” (`ofContactsFill`, PUT settings `contacts`, imię przez `PATCH /api/users/:id`). PDF: „Obsługa BOK” (klient.bok_id) z telefonem i e-mailem (`contactLine`, e-mail jako jawny `mailto:`), `showSign` wyłącza podpis.

## Panel centralny (hub.js, od Polkrys v6.84 / RTM v1.01)

- `hub.js` – integracja z osobną aplikacją „Panel centralny” (folder `panel-centralny`, subdomena np. panel.polkrys-crm.pl). Panel woła CRM po sieci Dockera z nagłówkiem `X-Hub-Key` = `HUB_KEY` z `.env` (klucz przyjmowany tylko z prywatnego IP i bez `X-Forwarded-For`). Bez `HUB_KEY` hub jest wyłączony.
- Użytkownik huba: `dyrektor` (`is_hub=1`, admin) – w jego imieniu panel tworzy zadania, ogłoszenia, spotkania, odpowiada na czat.
- Endpointy: `GET /api/hub/snapshot` (handlowcy, klienci z liczbą notatek, spotkania, trasy, nieobecności, prośby, zadania, cele, ogłoszenia i potwierdzenia), `POST /api/hub/requests` i `/requests/:id` (`agree|cancel`), `POST|DELETE /api/hub/tasks`, `PUT /api/hub/goals`, `POST /api/hub/board/:id/remind` (push do niepotwierdzonych), `POST /api/hub/board/:id/ack-required`, `PATCH /api/hub/me`.
- Prośby o termin: rodzaje `REQ_KINDS` = client, trip, office, call (stare joint/meeting/other mapowane).
- Front: `public/js/hub.js` (nieobecności, prośby, zadania z checklistą, cele, ogłoszenia z potwierdzeniem). Notatki klienta pokazują datę dodania.
- **Mapa (trasy) dla 400–500 klientów:** kropki 12 px w kolorze opiekuna, grupowanie (`clusterClients` – siatka w pikselach, od 40 punktów i poniżej zoomu 13; kółko z liczbą i kolorami opiekunów; klik przybliża, a klienci w jednym miejscu otwierają listę), filtr „Pokaż” (klienci / potencjalni / bez kontaktu 45+ dni – `lastNote` z `/api/map/clients`), mapa ok. 75% szerokości, zwijany panel tras (`S.rt.side`, localStorage `rt_side`), „⛶ Pełny ekran” (`requestFullscreen`, zapasowo `.rt-max`).
- **Asystent AI panelu (`hub-agent.js`, od Polkrys v6.85 / RTM v1.02):** pełny odczyt bazy dla agenta panelu, tylko z `X-Hub-Key`: `GET /api/hub/agent/schema`, `POST /api/hub/agent/query` (SELECT, readonly), `GET /api/hub/agent/client/:id`, `GET /api/hub/agent/search?q=`. Ukryte: `sessions`, `push_subscriptions`, `google_accounts`, kolumny haseł/2FA/tokenów (`HIDDEN_TABLES`, `SECRET_COL`). Nowa tabela z hasłami lub tokenami → dopisz ją tam. Plik jest identyczny w obu CRM-ach.

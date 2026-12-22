---
name: polkrys-crm
description: Praca nad Polkrys CRM (Node/Express + SQLite, PWA, polkrys-crm.pl) – struktura projektu, konwencje kodu, testowanie lokalne i procedura wydania nowej wersji (zip + wdrożenie na VPS z PowerShella). Używaj zawsze, gdy zadanie dotyczy Polkrys CRM: nowe funkcje, poprawki, oferty, kalkulator, wizualizator 3D, trasy, kalendarz, wdrożenie.
---

# Polkrys CRM

Wieloużytkownikowy CRM firmy Polkrys (opakowania: kartony na pizzę, tektura lita, podkłady). Interfejs i komunikacja z użytkownikiem **po polsku**.

**Stan na 22.12.2026:** wersja v7.50 (wyszukiwarka kontaktów: `public/js/finder.js` i mapa `public/js/fmap.js` (wczytywana dopiero po wejściu), pozycja menu `__find` widoczna z klasą `has-finder`; silnik jest w panelu; pliki finder.js, fmap.js i apollo.js identyczne w obu CRM-ach). Wcześniej v7.49 (kalkulatory kartonów i lita: wartości OSOBISTE w `calc_own`/`lita_own`, tabele calc_rows/lita_* = wartości firmowe, administrator zmienia je przez `calc/publish`, `lita/publish`; Administracja → „Kredyty”: `adminCredits`). Wcześniej v7.48 (Apollo na karcie klienta: `public/js/apollo.js`, przycisk tylko z klasą `has-apollo`). Wcześniej v7.47 (kontrola oferty przed pobraniem: `offer-check.js` – zwykły kod bez AI, trasy `offers/check`, `offers/:id/check`, `offers/check-pref`, okno `ofCheck` w `public/js/offers.js`; tylko uwagi, nic nie zmienia ani nie blokuje). Wcześniej v7.46 (wizualizator 3D: ścianki z jednej warstwy tektury, B 2,6 mm, E 1,5 mm). Wcześniej v7.45 (wizualizator 3D: światło studyjne z uśredniania próbek, ciągłe zagięcia, dopasowanie kadru, wybór tła). Wcześniej v7.44 (poprawki: kolejka wiadomości Krisa, okno filtra nad dolnym paskiem). Wcześniej v7.43 (układ na telefon: dolny pasek `renderBottomBar`/menu „＋” `togglePlus` w base.js, przyciski ok. 44 px, paski narzędzi zawijane; ikony konturowe we wszystkich motywach (`iconize`, EMO_ICON); grafika tła tylko logowanie + Pulpit; Pulpit = jedna lista „Co mam dziś zrobić” (domyślnie Dziś); Oferty na telefonie jako karty `.of-cards` i filtry pod przyciskiem). Wcześniej v7.42 (backup.js – ten sam plik w panelu i obu CRM-ach: „Pobierz kopię” w Administracja → Logowania i kopia, hasło + jednorazowy bilet, .tar.gz bez aktywnych sesji; kompresja odpowiedzi w server.js z wyjątkiem text/event-stream; wcześniej v7.41: kalendarz kont kierowniczych – Prezes i role na nim oparte oraz konta panelu – widzi tylko właściciel i zaproszeni: core.mgmtIds/hiddenFor/meetVisible, listAccess, Zespół, karta klienta, hub-agent widoki per zapytanie; Tablica ogólna: rozwijane szczegóły trasy na żywo; wcześniej v7.40: Kris: board_note; panel nie widzi kalendarza i aktywności Prezesa – core.bossIds, hub snapshot, lists; projekty może zakładać każdy z dostępem do sekcji; wcześniej v7.39: konektor Claude – connector.js, NIE USUWAĆ; wcześniej v7.38: trasy wielodniowe: route_stops.day, routes.days z noclegiem i wyjazdem; „Ruszam” na przyszły dzień = start o godzinie wyjazdu (go_at); wybór adresu startu/noclegu z listy trafień – /api/geo/search?list=1; cache polkrys-crm-v172); wcześniej v7.34 (nowa kopia agent.js – naprawa „głuchego” mikrofonu na iPhonie; cache polkrys-crm-v168; kris.js przepuszcza `/api/kris/admin-voices` – administrator CRM-u zarządza głosami ElevenLabs w oknie Krisa; nowa kopia agent.js, cache polkrys-crm-v162; wcześniej v7.27 (nowa kopia agent.js: wybór głosu ElevenLabs z listy administratora, cache polkrys-crm-v161; wcześniej v7.26 (kris.js: przepuszcza `/api/kris/stt-start` i przekaźnik WebSocket `/api/kris/stt-ws?t=` → panel (rozpoznawanie mowy ElevenLabs; `server.on('upgrade')` w server.js, zależność `ws`), nowa kopia agent.js, cache polkrys-crm-v160; wcześniej v7.25 (kris.js przepuszcza `/api/kris/tts` (naturalny głos ElevenLabs z panelu), nowa kopia agent.js, cache polkrys-crm-v159; wcześniej v7.24: nowa kopia agent.js/agent.css: wygląd okna Krisa A/B/C/D do wyboru w ustawieniach, cache polkrys-crm-v158; wcześniej v7.23: nowa kopia agent.js: na iPhonie jeden strumień mikrofonu na rozmowę głosową (mniej pytań o mikrofon); `GET /api/sections/lists` w core.js – ręczne listy klientów dla Krisa (id, nazwa, can_edit, client_ids); dopisywanie/usuwanie przez istniejące `POST /api/sections/:id/members`; `POST /api/calc/quote` w calc.js – wycena z polecenia dla Krisa, te same formuły co kalkulator, domyślnie bez nadruku, `codes` = pozycje falistej po nazwie, `podobne_kody` = kody różniące się jedną literą (EBSK/ESSK); `POST /api/lita/quote` w lita.js – wycena tacek z tektury litej na 1000 szt., zmiany wartości, cena z marży; nic nie zapisują; nowa kopia agent.js/agent.css: okno Krisa na komputerze jak na telefonie; stopka jak na telefonie, Enter wysyła dyktowanie; zużycie i limit kosztu; scalone: wersja klienta v7.07 z innego konta – `integrations.js` GUS/Google Places/SMS, `public/js/integr.js`, pliki przy zadaniach `list_files`, zdjęcia z aparatu, klikalny pulpit – z asystentem Kris; klient może dalej rozwijać CRM na innym koncie: przed wydaniem scal jego kod trójstronnie, baza = ostatnia wspólna wersja; asystent Kris z przełącznikiem „Dokładniej”: robi wszystko w CRM-ie po zatwierdzeniu, zadania cykliczne z pushem `POST /api/hub/kris-notify`, z plikami i ofertą create_offer – `kris.js`, `public/agent.js`, `public/agent.css`), cache `polkrys-crm-v157` w `public/sw.js`. Kolejne wydanie: v7.24 / v158. `kris.js`, `hub.js`, `hub-agent.js` są identyczne w obu CRM-ach; `public/agent.js`/`agent.css` – kopia z panelu (zmieniaj w panelu i kopiuj). Opis: skill `kris-agent` w panel-centralny.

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
  - `lita.js` – kalkulator tacek z tektury litej (kurs € z NBP);
  - `lands.js` – landy DE/AT;
  - pozostałe: `board.js`, `chat.js`, `regions.js`, `excel.js`, `security.js`, `admin-tool.js`.
  - `preview.js` – podgląd plików w CRM (`/api/attachments|files|complaint-files/:id/preview`): obraz, PDF (pdf.js w przeglądarce), tekst, xlsx (exceljs), docx (mammoth). Każdy link do pliku otwiera się w przeglądarce plików `openFileViewer` w base.js zamiast pobierania. Załączniki klienta mogą być przypięte do notatki, zadania lub celu (`attachments.ref_type` / `ref_id`).
- **Frontend:**
  - czysty JS bez bundlera; pliki `public/js/*.js` ładowane w kolejności z `public/index.html` (theme, intro, base, clients, work, boards, team, routes, offers, calcparse, calc, lita, viz3d, ngpdf, emoji, more). Nowy plik JS/CSS dopisz do index.html **i** do listy SHELL w `public/sw.js`;
  - wspólny globalny stan `S` i wspólne funkcje z `base.js`: `api()`, `toast()`, `modal()`, `esc()`, `hm()`, `DAYS`;
  - obsługa zdarzeń przez delegację `document.addEventListener('click' | 'change')` i atrybuty `data-*`;
  - style w `public/style.css` (+ `public/themes.css` dla motywów); service worker `public/sw.js`;
  - stan UI per użytkownik na serwerze: `/api/me/state/:key`, dozwolone klucze `UI_STATE = ['calc','lita','theme','bpos']` w core.js (setting `ui_<key>_<uid>`); nowy klucz dopisz do `UI_STATE`.
- **Wizualizator 3D:** three.js r147 (`viz3d.js`). Wysokość pudełka to całkowita wysokość H, a prostokątne pudełka mają `v.W`. Obraz końcowy to średnia wielu próbek światła (`vizSample`/`vizShow`, ustawienia `VIZ_LIGHT`), podgląd w ruchu to jedna klatka (`vizLive`); po każdej zmianie sceny ustaw `VZ.dirty = true`. Ekspozycja `VIZ_EXPO` jest skalibrowana do kolorów nadruku (biel ok. 240) – nie zmieniać bez pomiaru.
- **Siatki NG:** pdf.js 3.11 (`ngpdf.js`).

## Konwencje

- Każda zmiana w `public/` wymaga podbicia wersji cache w `public/sw.js` (`polkrys-crm-vNN`, +1). Inaczej użytkownicy zobaczą stary kod.
- Po edycji uruchom `node --check` dla zmienionych plików. Potem sprawdź całość: sklej pliki JS frontendu w kolejności z index.html i uruchom `node --check`, bo pliki dzielą jeden zakres globalny.
  ```bash
  for f in $(grep -o 'src="/js/[^"]*' public/index.html | sed 's#src="#public#'); do cat $f; echo; done > /tmp/all.js && node --check /tmp/all.js
  ```
- **Uwaga na komentarze, które połykają kod.** Przy edycji linii z komentarzem `//` łatwo wkleić kod za komentarz. Kilka razy zepsuło to produkcję, m.in. PDF ofert. Po zmianie sprawdź, czy deklaracje nie znalazły się w komentarzu.
- Oferty są prywatne dla właściciela; admin może przełączyć widok na oferty wszystkich użytkowników.
- Kartony na pizzę domyślnie nie mają kartonu zbiorczego (pole puste), ale od v6.79 można go wpisać ręcznie.
- Strefa czasowa: serwer w Dockerze działa w UTC, a daty planów (trasy, kalendarz) liczymy w `Europe/Warsaw` przez `Intl`.
- Teksty w UI mają być krótkie, po polsku i z emoji w stylu reszty aplikacji.
- Przyciski w motywach: reguły motywów piszemy przez `:where(.btn)`, żeby nie nadpisywały kolorowych przycisków (`.danger-solid`, `.pri`).
- `modal()` zwraca `{ form }`; sam formularz to `form.modal` (nie `.modal form`). Pól formularza szukaj przez `form.elements.x` – `form.name` to atrybut formularza, nie pole.
- Regex z polskimi literami: `[\p{L}\d]` z flagą `u`, nie `\w` (`\w` ucina „ł”, „ś”).

## Testowanie lokalne

```bash
pkill -9 -f "node server.js"; (DATA_DIR=/tmp/crm-test PORT=3398 setsid nohup node server.js >> /tmp/crm-test/log 2>&1 &)
```
- Konta testowe: admin, jan, ola, prezes, bok1 (hasło `haslo1234`). Logowanie przez `POST /api/login {login, password}`; trzeba zapamiętać ciasteczko i wysyłać nagłówek `Origin`.
- Playwright (`require('playwright')`, `chromium.launch()`): wejdź na `/?nointro`, zaloguj się przez `input[name=login]` / `input[name=password]` + Enter, a do sekcji przechodź przez `location.hash = '#/offers'`, `'#/routes'` albo `'#/calendar'`, bo na wąskim ekranie menu jest ukryte. Ustaw `timezoneId: 'Europe/Warsaw'`.
- Serwer potrafi paść między testami, więc restartuj go przed każdym przebiegiem.
- Skrypty testowe zapisuj narzędziem Write do pliku (heredoc z tekstem „DELETE”/„rm” bywa blokowany). PDF oferty: pobierz przez `fetch` w zalogowanej stronie i obejrzyj `pdftoppm -png` / `pdftotext -layout`.
- Po teście przywróć zmienione ustawienia globalne (np. `showSign`) w testowej bazie.

## Wydanie nowej wersji

1. Podbij `public/sw.js` (`polkrys-crm-vNN`), dopisz nową funkcję do tego pliku (sekcja „Ważniejsze funkcje”) i zrób commit bez zipów:
   ```bash
   git add -A -- . ':!*.zip' && git commit -qm "v7.XX: krótki opis po polsku"
   ```
2. Usuń stare paczki i spakuj projekt z katalogu nadrzędnego (folder w zipie musi się nazywać `mini-crm`):
   ```bash
   cd /home/user/wdrozenie && rm -f mini-crm/polkrys-crm-v*.zip && zip -qr mini-crm/polkrys-crm-v7-XX.zip mini-crm -x 'mini-crm/node_modules/*' 'mini-crm/.git/*' 'mini-crm/data/*' 'mini-crm/*.zip'
   ```
3. Wyślij zip użytkownikowi. Krótko po polsku opisz zmiany i podaj kroki wdrożenia (użytkownik pracuje w PowerShellu na Windows, każde polecenie w osobnym bloku):
   1. `cd $HOME\Downloads`
   2. `scp polkrys-crm-v7-XX.zip root@178.250.46.95:/tmp/`
   3. `ssh root@178.250.46.95`
   4. `cd /tmp && rm -rf mini-crm && unzip -oq polkrys-crm-v7-XX.zip && \cp -rf /tmp/mini-crm/. /opt/polkrys-crm/`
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
- **Kalkulator kartonów – usuwanie i transport (v6.73–v6.75):** ✕ przy wierszu i „🗑 Usuń N” dla zaznaczonych; usunięte kody zapisane w ustawieniu `calc_deleted`, żeby seed ich nie przywracał (`POST /api/calc/rows/delete {ids}`). Transport: kolumna przy każdym kartonie (`tr`, puste = wspólny) + pole „Transport dla wszystkich” (`data-cgtr`) – jego zmiana ustawia `calc.global.transport` i czyści własne `tr` wszystkich wierszy. „Przywróć wartości z Excela” przywraca oryginały.
- **Kalkulator lita – ukrywanie kolumn (v6.72):** „ukryj” pod nagłówkami (`LC_HIDE`, `lcVis()`); ukryte kolumny dalej liczą się; lista w `S.lita.hidden`, zapis `/api/me/state/lita {hidden}`.
- **Tabele szerokie:** `topBar(w)` w clients.js dodaje pasek przewijania nad tabelą (`.tbl-topscroll`, sticky).
- **Ekran powitalny:** `intro.js`/`intro.css`, `DURATION = 1450` ms; `/?nointro` pomija.
- **Oferta – przyciski listy (v6.77):** „Zaznacz widoczne / Odznacz / ＋ Dodaj zaznaczone” są nad i pod listą produktów (`.of-addtop`, licznik `.of-pickn`).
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
- **Prośby o konto (v6.85):** `/api/register` tworzy użytkownika `status='pending'` i wysyła adminom powiadomienie z `url: '/?section=__admin'`. Ten adres (start i `openFromParams`) otwiera Administracja → Użytkownicy (`S.adminTab='users'`). `me.pendingUsers` (core.js) = licznik przy „Administracja” (`#adm-pend`, odświeżany w `renderNav`) i na zakładce „Użytkownicy ⏳ N”.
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
  - Testy: atrapa `mock.js` (Places + sms.do) i `SMSAPI_URL`/`PLACES_URL` w env; GUS i MF działają na prawdziwych usługach (klucz testowy GUS).

- **Pliki i zdjęcia z aparatu wszędzie:** `camPick(attr, cls)` (clients.js) = `<input type=file accept="image/*" capture="environment">` – na telefonie od razu aparat; ikona 📷 ukryta na komputerze (`@media (pointer: fine)`), przyciski „📷” w karcie i bloku załączników zostają. `attPick` dodaje 📷 obok 📎 (notatki, zadania, cele klienta, nowa notatka/zadanie – wiele plików czeka w `pendingFiles`). `prepFiles` = nazwa „zdjecie-RRRRMMDDGGMM.jpg” dla zdjęć z aparatu + `shrinkFiles` (zdjęcia >1,2 MB → max 2000 px JPEG 0,85). Miniatury zdjęć zamiast nazw (`filesHtml`, `fileThumbs`).
  - **Tabela `list_files(list_id, item_id NULL)`** (lists.js): pliki przy zadaniach z list zadań i punktach spotkań (`POST /api/list-items/:id/files`) oraz całej listy – notatnik, spotkanie (`POST /api/lists/:id/files`); `GET|DELETE /api/list-files/:id` (dostęp jak do listy, oznaczony w zadaniu – podgląd). `shapeItem.files`, `shapeList.files`. UI: 📎/📷 w `litemHtml`, `listFilesHtml(l)` w notatniku i oknie spotkania, handler `[data-lf-up]` / `[data-lf-del]`, `afterListFiles(lid)`. „Oznaczono Cię” pokazuje pliki zadania.

## Konektor Claude – NIE USUWAĆ (od Polkrys v7.36 / RTM v1.51, panel v1.67)
- `connector.js` + linia w server.js zaraz po `hubApi = require('./hub')(…)`:
  `require('./connector')({ app, db, sec, wrap, HttpError });`
- Daje panelowi `POST /api/hub/connector-login` i `GET /api/hub/connector-user/:id` – logowanie handlowca w aplikacji Claude (konektor MCP w panelu, oauth.js). Bez tej linii konektor w Claude przestaje działać („CRM nie ma jeszcze obsługi konektora”).
- Przy każdej nowej wersji CRM-u sprawdź: `grep -c "require('./connector')" server.js` = 1.

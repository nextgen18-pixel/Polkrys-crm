---
name: kris-agent
description: Plan budowy asystenta AI „Kris” dla Grupy Polkrys (Panel centralny + Polkrys CRM + RTM CRM) – ustalenia z klientem, architektura, role, moduły (enova365, poczta, WhatsApp, Kalendarz Google, przeglądarka, aplikacja osobista w stylu Muse), etapy wdrożenia, checklista funkcji i koszty. Czytaj przed każdą pracą nad asystentem.
---

# Kris – asystent AI Grupy Polkrys

**Stan na 9.12.2026:** działa Kris w Panelu centralnym (v1.04, `agent.js` + `leads.js`). Wszystko poniżej „Etap 1” to uzgodniony plan – **nie wdrożone**. Klient (Dawid, dyrektor sprzedaży) decyduje punktami z checklisty; nic nie zaczynamy bez jego „tak”. Rozmowa z klientem: zawsze po polsku, prosto, bez żargonu.

## Zasady nadrzędne (z AGENT.md – nie łamać)
- Każda zmiana w CRM/panelu tylko jako **propozycja do zatwierdzenia** („Wykonaj” albo „tak”).
- Nigdy: usuwanie klientów lub notatek, zmiana haseł/kluczy, zapis do enova365.
- Dane klientów nie wychodzą do zewnętrznych usług poza modelem AI i mailem zatwierdzonym przez człowieka.
- Klucze (ANTHROPIC_API_KEY, HUB_KEY, CEIDG_TOKEN, GOOGLE_MAPS_API_KEY, przyszłe: enova, poczta, WhatsApp, Google OAuth) tylko w `.env` na serwerze.
- Wszystko, co wychodzi na zewnątrz (mail do obcego adresu, wiadomość, eksport), zatwierdza człowiek – to główna ochrona przed prompt injection z maili, stron i WhatsAppa.

## Co już jest (v1.04)
- Okno czatu w panelu (Ctrl+K), głos (mikrofon po kliknięciu, czytanie odpowiedzi), powitanie po imieniu (tylko imię, `firstName`), imię asystenta `AGENT_NAME` (domyślnie Kris), rozmowy przypisane do użytkownika (`agent_conv.user_id`).
- Odczyt obu CRM-ów przez `/api/hub/*` (`hub-agent.js`, SELECT tylko do odczytu), panel, pliki (PDF/XLSX/DOCX), internet (`web_search`/`web_fetch`), media społecznościowe (`social_search`).
- Leady: KRS (Biuletyn), CEIDG, przetargi BZP (45 dni) i TED w kategoriach opakowania/jednorazowe/chemia/higiena, Google Maps (limity miesięczne), akcja `add_leads`.
- Akcje do zatwierdzenia (`agent_actions`), raport tygodniowy, e-mail (SMTP).
- Modele: `claude-opus-5-6` i `claude-sonnet-5-6`, adaptive thinking, effort medium. Zaczyna Sonnet; `hand_over` przekazuje trudne zadanie Opusowi (tylko okno Krisa, nie konektor). Długa rozmowa: `compact_20260112` przy 150 tys. tokenów, `loadMsgs` wysyła historię od ostatniego bloku `compaction`; koszt streszczenia z `usage.iterations`.

## Dostęp i okno na telefon (panel v1.20, Polkrys v7.08, RTM v1.25 – 10.12.2026)

- Decyzja klienta: Kris w PANELU widzi oba CRM-y w całości; Kris w Polkrys CRM – tylko Polkrys, w RTM CRM – tylko RTM.
  - Panel: wrapper `crm()` w agent.js dodaje `X-Kris-Panel: 1` (konta panelu poza „Tylko podgląd”, także raport tygodniowy);
    `hub.js` CRM-ów: przy tym nagłówku `req.kris='panel'` → bez blokady prywatności i dostęp do hub-agent. `getSnap` (crm0) dalej wg prywatności.
  - CRM: wrapper rzuca 403 dla drugiej firmy; `runTool` wymusza `company`/`source` = firma rozmówcy; `ownTools()` usuwa te pola ze schematów;
    `find_client`, kontekst i status tylko dla tej firmy.
- Okno (`public/agent.css`): kolory z motywu CRM (`--pri`/`--navy`, RTM zielony), awatar, karty odpowiedzi; na telefonie (`max-width:640px`
  lub `pointer:coarse`) duże przyciski: pole na całą szerokość, pod nim 📎 · „🎤 Mów” · ➤ (62 px), Wykonaj/Anuluj 52 px.
- Dyktowanie (`startVoice`/`stopVoice` w public/agent.js): `continuous`, wznawianie po `onend`, wysyłka po `SILENCE_MS` = 5 s ciszy
  (pasek `#agVbar` z odliczaniem, „Wyślij teraz”, „Anuluj”; pisanie przerywa). Test: symulowany SpeechRecognition w Playwright.

## Pliki, głos i oferty (panel v1.19, Polkrys v7.07, RTM v1.24 – 10.12.2026)

- `agent-files.js`: tabela `agent_files` (właściciel `pk:uid` / `rtm:uid` / `panel:uid`), pliki w `uploads/kris`, kasowane po 60 dniach.
  Załącznik: `POST {base}/files` z surowymi bajtami (X-File-Name, X-File-Type; maks. 20 MB). W rozmowie zapisany jako blok `kris_file`,
  który `forModel()` zamienia przy każdym zapytaniu na dokument / obraz / tekst (xlsx/docx/csv – tekst wyciągnięty przy wysyłce).
  Pobieranie: `GET {base}/files/:id` (`?view=1` = inline). CRM (`kris.js`) przekazuje oba w obie strony.
- Narzędzie `create_file` (każdy poziom, nie wymaga zatwierdzenia): pdf (markdown → HTML → Chromium/puppeteer-core w kontenerze panelu,
  nagłówek firmy wg `brandOf`), xlsx (exceljs), csv (średnik + BOM), txt, md, html. SSE `file` → przycisk „Pobierz”. Prompt zabrania
  wymyślania linków (wcześniej Kris „tworzył” PDF-y i linki, których nie było).
- Akcja `create_offer` (tylko Polkrys CRM): `POST offers` jako ta osoba + PDF z `offers/:id/pdf` zapisany jako plik akcji
  (`actShape.files`). `crm_get offer_products` = katalog produktów; poziom rozszerzony też ma `crm_get`.
- `find_client` + `fuzzy.js`: dopasowanie „na ucho” (klucz fonetyczny + Levenshtein, także do pojedynczych słów nazwy).
  Okno czatu wysyła `voice: { alts }` (warianty rozpoznania, maxAlternatives=5), serwer dopisuje do kontekstu, że wiadomość była dyktowana.
- Głos w oknie: pytanie zadane 🎤 → odpowiedź czytana na głos; 🔇/🔊 = zawsze; 🔊 pod odpowiedzią = jedna. Mowa odblokowywana przy
  geście (iOS), czytanie dzielone na zdania. Brak lepszego głosu (TTS z chmury) – ewentualnie później.

## Kris w oknie czatu CRM-ów (panel v1.18, Polkrys v7.06, RTM v1.23 – 10.12.2026)
- Bazą są wersje od klienta (panel v1.17, Polkrys v7.05, RTM v1.22 – rozwijane osobno, bez agenta) scalone z agentem z repo.
- CRM: `kris.js` (identyczny w obu) – kolumna `users.kris_level` (''=domyślnie: admin→full, reszta→none | none | basic | full), `GET/PUT /api/kris/access` (admin CRM),
  pośrednik `/api/kris/(status|convs|chat|actions)` → `PANEL_URL/api/kris/…` z `X-Hub-Key`=HUB_KEY i `X-Kris-User` (base64 JSON: id, name, login, level), SSE przepuszczane strumieniem.
- CRM `hub.js` `user()`: nagłówek `X-Kris-As: <id>` (tylko z X-Hub-Key) → `req.user` = ta osoba (jej uprawnienia), `req.kris` = poziom; bez dostępu → 403.
  `X-Hub-As` jest zajęte przez konta techniczne osób panelu – nie mylić.
- `hub-agent.js`: dostęp tylko przy `hub_privacy='full'` albo `req.kris==='full'`; zawsze ukryte: czaty (messages, chat_*), Wiadomości (mail_*), file_inbox/file_access,
  video_ring, login_events; widoki TEMP `lists`/`list_items` bez `todo`, `files` tylko `visibility='all'`; słowa `main`/`temp` zabronione w SQL.
- Panel `agent.js`: `who` = {kind:'panel'|'crm', co, uid, name, level, view}; `mount('/api/agent', auth)` i `mount('/api/kris', extAuth)` (klucz POLKRYS_KEY/RTM_KEY → firma, IP prywatne, bez XFF).
  `KRIS` (AsyncLocalStorage) – każde `crm()` do firmy tej osoby dostaje `X-Kris-As`. Rozmowy: `agent_conv.ext_co/ext_uid`; dziennik `agent_log.who`.
  Poziomy (decyzja klienta 10.12): brak / podstawowy / rozszerzony (klucz `full`).
  Narzędzia: panel – wszystko; CRM rozszerzony – odczyt obu CRM-ów + internet + leady (bez panel_data, Plików panelu, add_leads) i rozmowa na każdy temat;
  CRM podstawowy – `crm_get` (clients, client, dashboard, calendar, my_lists, offers, offer, complaints, files – zwykłe API CRM jako osoba), `read_file`, web_search/web_fetch,
  social_search i leady (find_new_companies, find_tenders, google_places) – prompt: internet tylko do szukania/sprawdzania klientów i spraw sprzedaży, inne tematy – odmowa.
  Akcje na obu poziomach (`CRM_ACTS`, w CRM-ie tej osoby, `X-Kris-As`): add_client (domyślnie lead, POST /clients + notatka), add_client_note, add_reminder (POST clients/:id/reminders),
  add_meeting (POST ws/:id/meetings, przypomnienie 30 min), send_chat, send_email (zawsze zatwierdzenie). Ofert Kris nie zapisuje (treść + wyliczenia).
  Konto panelu „Tylko podgląd” (role view) – rozmowa bez akcji.
- Front: ten sam `public/agent.js` + `agent.css` w panelu i w CRM-ach (`data-api="/api/kris" data-key="j"`, klasa `ag-crm` mapuje kolory motywu CRM). Treść powitania/podpowiedzi z `/status`.

## Architektura docelowa – JEDEN agent
- **Jeden Kris** (jeden backend w panelu centralnym), nie kilku agentów. CRM-y i aplikacja telefonu łączą się z backendem panelu (przez hub, z tożsamością i rolą użytkownika).
- Model to tylko parametr zapytania: ta sama pamięć, narzędzia, uprawnienia.
- „Uczenie się” = trwała pamięć w bazie (oceny, uwagi, wytyczne do zatwierdzenia), nie trenowanie modelu ani długie okno rozmowy.
- Duże dane (poczta z lat, enova, raporty Excel) → baza + indeks/zestawienia liczone SQL-em; AI dostaje tylko wynik. Liczby liczy baza, nie AI.
- Wszystkie moduły budujemy od razu, **wyłączone przełącznikami** w „Ustawieniach Krisa” – klient włącza je później bez nowej wersji (konfiguracja, nie kod).

## Role (etap 1)
| | Brak | Handlowiec (podstawowy) | Kierownik | Zarząd – „Kris osobisty” |
|---|---|---|---|---|
| Gdzie | – | tylko w CRM | CRM + panel | CRM, panel, aplikacja Kris na telefon, WhatsApp |
| Dane CRM | – | swoi klienci (jak w CRM) | swój zespół | wszystko |
| Internet, leady, przetargi | – | – | ✓ | ✓ |
| Rozmowy poza CRM | – | odmawia (instrukcja) | ✓ | ✓ |
| Kalendarz Google, WhatsApp, przeglądarka, pamięć osobista, cele | – | – | częściowo | ✓ |
| enova / poczta | – | swoje | zespół | wszystko, marże tylko tu |
- Poziom podstawowy: narzędzia internetowe **odcięte na serwerze** (nie tylko w prompcie).
- Domyślnie nowe konto = Brak. Rolę ustawia administrator, osobno w każdym CRM i w panelu.
- Każdy użytkownik może nadać asystentowi własne imię (pole „Imię asystenta”), admin może to wyłączyć; w dziennikach i widokach wspólnych – nazwa domyślna.

## Modele i koszty
- Ceny (USD/MTok, wejście/wyjście): Opus 5.6 4/20 (cache 0,20), Sonnet 5.6 2/10 (cache 0,10), Haiku 5.5 0,10/0,50. Web search 10 USD / 1000. Batch –50%.
- **Decyzja klienta (pkt 36):** proste rzeczy → Sonnet, reszta → Opus. Kris wybiera sam per zapytanie, może eskalować do Opusa; przycisk „Dokładniej” wymusza Opus; zadania automatyczne mają model na stałe. Haiku na razie nie (ewentualnie później do czytania maili).
- Szacunek na handlowca (15 zapytań CRM + 5 enova dziennie, 35 maili odebranych, 5–10 wysłanych, raport tygodniowy, 10 leadów/tydz.): **~210 zł/mies.** (160–260); 7 osób ≈ 1 500 zł. Tylko Opus ~320 zł, z Haiku ~105–160 zł.
- Rozliczenie: jedno firmowe konto Anthropic, **dwie przestrzenie robocze** (Workspaces) „Kris CRM” i „Kris Zarząd” z osobnymi kluczami i limitami; Kris wybiera klucz wg roli/zadania. Licznik kosztów w panelu per osoba i kategoria (CRM, osobiste, przeglądarka, poczta, automaty) + limity.

## Moduły – ustalenia techniczne
**enova365** (serwer zdalny klienta, „stara chmura”, pulpit zdalny):
- Rekomendacja: **łącznik** (mały program/usługa na serwerze z enovą) czyta tylko do odczytu (konto SQL na widokach albo API enova) i **wysyła zmiany na zewnątrz** HTTPS do serwera CRM (bez otwierania portów na serwerze enovy). Alternatywy: VPN, oficjalne API (jedyna droga przy oficjalnej chmurze enova365), eksport CSV/Excel na start.
- Kopia w bazie panelu: kontrahenci, towary/cenniki, sprzedaż, zamówienia odbiorców, rozrachunki/płatności, windykacja, magazyn, opcjonalnie zakupy (marża). **Nigdy kadry/płace.**
- Łączenie: klient po NIP, handlowiec (opiekun ↔ konto CRM), produkt po kodzie (+ słownik produktów).
- Odświeżanie: stany i otwarte zamówienia co 5–15 min, płatności co godzinę, reszta co godzinę + pełne w nocy; przycisk „Odśwież teraz”, znacznik „stan z HH:MM”. Płatność widać dopiero po zaksięgowaniu w enovie.
- Widoki w CRM **bez AI** (pkt 37): kolumna stanów przy produktach, zakładka „enova” w karcie klienta, ostrzeżenie w kalkulatorze oferty.
- Mapowanie zapytań do konkretnej enovy = plik konfiguracyjny ustawiany przy podłączeniu (testy na danych próbnych).
- Pytania do IT/dostawcy serwera: własny serwer czy oficjalna chmura; czy można zainstalować usługę; dostęp do internetu wychodzący; konto tylko do odczytu; wersja enovy.
- PDF dla klienta: „Kris + enova365 – co asystent mógłby widzieć w enovie” (10 stron, przykłady fikcyjne).

**Poczta:** IMAP/SMTP + Microsoft 365 (OAuth). Import archiwum do bazy (bez cytatów/stopek), przypisanie do klienta po adresie/domenie (bez AI), profil mailowy klienta (AI raz, potem przyrostowo co noc), narzędzia: szukaj w poczcie, profil, wątek. Wysyłka zawsze z zatwierdzeniem. Wykluczenia skrzynek/folderów, RODO – poinformować pracowników. Pytania: dostawca poczty, ile skrzynek i lat, czyje skrzynki.

**WhatsApp:** tylko oficjalne WhatsApp Business Platform (Cloud API), osobny numer Krisa. Groups API – odbiór wiadomości z grupy przez webhook; możliwe, że grupę musi założyć numer firmowy (sprawdzić FAQ/limity). Zastosowanie **wąskie**: link/firma w grupie → KRS/CEIDG/www → sprawdzenie duplikatu → dopisanie do potencjalnych klientów → krótkie „✅ dodane”. Bez danych z CRM w odpowiedziach (serwery Meta). Uwaga na zasady Meta dla dostawców AI (ogólne czaty AI ograniczone). Koszt: wiadomości od ludzi darmowe, 1000 darmowych wiadomości obsługowych/mies. na numer → u nas ~0 zł; plus numer telefonu. Bez nieoficjalnych mostków (ban numeru).

**Kalendarz Google:** OAuth per członek zarządu (projekt Google z Polkrys CRM), odczyt + dodawanie po „tak”, karta klienta przed spotkaniem.

**Przeglądarka:** sterowanie przeglądarką w telefonie niemożliwe (iOS/Android). Zamiast tego przeglądarka na serwerze (computer use / Playwright): szuka, klika, pokazuje zrzuty, dochodzi do płatności i daje link – **nigdy nie płaci, nie podaje karty, nie loguje się bez wyraźnej zgody**. Droższe (kilkadziesiąt gr – kilka zł za zadanie).

**Aplikacja „Kris” (w stylu Muse):** PWA z własną ikoną i manifestem (osobna od CRM), instalacja ze strony (Android: „Zainstaluj aplikację”, iPhone: „Do ekranu początkowego”, iOS 16.4+ dla powiadomień), bez App Store/Google Play. Logowanie kontem CRM, funkcje wg roli. Praca w tle na serwerze, Web Push z „Zatwierdź/Odrzuć” (przyciski w powiadomieniu tylko Android; iPhone otwiera ekran zatwierdzania), pamięć o użytkowniku, cele rozpisywane na kroki z raportami postępu. Sklepy – opcja na później (Apple 99 USD/rok, Google 25 USD).

**Łowca leadów z pamięcią:** profile wyszukiwania (branże, regiony, wskazówki), codzienny przebieg rano, ocena 👍/👎 + „dlaczego” (też z czatu/głosu), odrzuconych nie pokazuje ponownie, dobre/złe przykłady w każdym przebiegu, okresowe wytyczne do zatwierdzenia. ~2–5 zł/dzień. Zastępuje „codzienne zestawienie gastro i przetargów”.

**Raporty z Excela:** słownik produktów (skrót → nazwa, grupa, jednostka; też nauka z czatu z zatwierdzeniem) + instrukcja czytania raportu; folder „Raporty sprzedaży” – import do bazy przy wgraniu (bez AI), analizy SQL w czasie, podsumowanie po wgraniu. Przy zmianie formatu Kris pyta.

**Zadania cykliczne:** ustawiane poleceniem w czacie. Warianty: (a) tylko informacja, (b) Kris sam wpisuje do „Moich klientów”, (c) propozycje wpisów w CRM do zatwierdzenia. Pełna automatyka w CRM = zmiana zasad, decyzja klienta.

**Bezpieczeństwo (pkt 38–40):** dziennik dla IT, wyłącznik modułów (enova/poczta) jednym ustawieniem, limity rekordów w mailu/eksporcie, alert przy masowych zapytaniach, lista dozwolonych odbiorców; Anthropic: brak trenowania na danych API, rozważyć ZDR i DPA przed enovą. Ryzyka do opisania IT: prompt injection, przejęte konto, włamanie na serwer CRM (kopia enovy), wyciek klucza.

## Etapy (jedno wgranie na końcu, raport po każdym)
0. **Klient:** konto Anthropic (Workspaces, limit), wgranie v1.04, test na prawdziwych danych.
1. **Fundament:** role, Ustawienia Krisa z przełącznikami, imię asystenta per użytkownik, wybór modelu Sonnet/Opus, licznik i limity kosztów (Workspaces), dziennik, wyłącznik, ochrona przed wynoszeniem danych.
2. **Kris w Polkrys CRM i RTM CRM** – ten sam backend, zakres danych wg uprawnień.
3. **Zadania cykliczne z czatu** (a/b/c) + Łowca leadów z pamięcią.
4. **Słownik produktów + folder „Raporty sprzedaży”.**
5. **enova:** łącznik, kopia, widoki w CRM, narzędzia Krisa.
6. **Poczta:** odbiór, archiwum, profile, wysyłka z zatwierdzeniem, umawianie spotkań.
7. **Kris osobisty dla zarządu:** aplikacja PWA, powiadomienia z zatwierdzaniem, pamięć, cele, Kalendarz Google.
8. **WhatsApp:** numer, grupa, dopisywanie firm.
9. **Przeglądarka na serwerze.**

## Checklista funkcji (klient wybiera numerami; zrobione: Kris w CRM-ach z poziomami brak/podstawowy/pełny – część punktów 1 i 2; reszta czeka na decyzję)
A. Zespół/dostęp/koszty: 1 Kris w CRM-ach · 2 poziomy dostępu · 3 licznik i limit kosztów · 4 luźniejszy styl poza pracą + domyślne miasto pogody · 36 wybór modelu Sonnet/Opus – ZROBIONE w v1.27 (pkt 5 zastąpiony przez 36).
B. Automaty i leady: 6 zadania kontaktowe (6a/6b/6c) · 7 Łowca leadów · 8 karta leada · 9 trasa po nowych lokalach · 10 szkic pierwszego kontaktu · 11 firmy z przetargów na catering · 12 zadania cykliczne z czatu.
C. Oferty i zespół: 13 szybka oferta z rozmowy · 14 oferty bez odpowiedzi · 15 monitoring cen · 16 poranny brief handlowca · 17 notatka głosowa po wizycie · 18 coaching · 19 „zdrowie” klienta · 20 reklamacje.
D. Excel: 21 słownik produktów · 22 folder „Raporty sprzedaży”.
E. enova: 23 podłączenie (warunek 24–30, 37) · 24 płatności · 25 analizy · 26 rytm zamówień · 27 dosprzedaż · 28 raporty tygodniowe · 29 karta klienta/oferta/status/magazyn · 30 marża · 37 stany/płatności/zamówienia w CRM bez AI.
F. Poczta: 31 umawianie spotkań głosem · 32 oferty głosem · 33 archiwum i profile · 34 wnioski CRM+enova+poczta.
G. Bezpieczeństwo: 38 dziennik dla IT · 39 wyłącznik · 40 ochrona przed wynoszeniem danych.
Nowe (do dopisania przy decyzji): Kris osobisty/aplikacja (etap 7), WhatsApp (etap 8), przeglądarka (etap 9), imię asystenta per użytkownik (etap 1), Workspaces (etap 1).
Odłożone: 35 „Hej Kris” (wake word; komputer – lokalne rozpoznawanie np. Porcupine, telefon – skróty Siri/Asystenta Google). Komunikator zespołu (41–54) porzucony – rozważana integracja ze Slackiem później.
Wiele punktów (14, 15, 16, 18, 19) realizuje mechanizm zadań cyklicznych + polecenie w czacie, nie osobny kod.

## Otwarte decyzje i informacje od klienta
- Wybór punktów i start etapu 1 (czeka na „tak”).
- enova: odpowiedzi IT/dostawcy serwera (5 pytań), kontakt do partnera enova, licencja API.
- Poczta: dostawca, liczba skrzynek, czyje skrzynki.
- WhatsApp: numer dla Krisa, Meta Business, czy nowa grupa.
- Slack: czy i kiedy.
- Telefony zespołu (iPhone/Android).
- Dokument bezpieczeństwa dla IT – klient odłożył („na razie nie”).

## Imię, głos i wygląd (panel v1.21, Polkrys v7.09, RTM v1.26)
- Tabela `agent_prefs` (owner `panel:uid` / `pk:uid` / `rtm:uid`, name, voice). POST `{base}/prefs` (w CRM-ach przez proxy `kris.js`). `nameOf(who)` podmienia „Masz na imię …” w prompcie; `AGENT_CUSTOM_NAMES=0` wyłącza własne imiona.
- Głosy = profile w `public/agent.js` (VOICES: f-calm, f-soft, f-warm, f-bright, f-fun, m-pro, m-deep, m-rough, m-cheer, x-robot, x-squirrel): polski głos urządzenia (damski/męski po nazwie) + pitch/rate; konkretny głos urządzenia w localStorage `ag_dev_voice`. Prawdziwe głosy „z charakterem” (zachrypnięty, uwodzicielski) wymagałyby zewnętrznej usługi TTS (np. ElevenLabs) – tekst odpowiedzi wychodziłby wtedy do kolejnego dostawcy, więc tylko za zgodą klienta.
- „Przeczytaj to na głos / głośno” (READ_ONLY_RE) czyta ostatnią odpowiedź lokalnie, bez AI; inne prośby o czytanie (READ_RE) → odpowiedź czytana w całości; STYLE_RULES w prompcie: bez emotek, pełny tekst do czytania.
- Wygląd: ikony SVG (`P`/`ic()`), monogram imienia zamiast awatara, emotki z serwera i modelu usuwane (`noEmo`).

## Historia rozmowy jest nietykalna (panel v1.22)
- Bloki `thinking` (Opus 5.5) są podpisane razem z całą wcześniejszą historią. `runTool` NIE może zmieniać `u.input` w miejscu (kopia `structuredClone`) – w v1.20–v1.21 wymuszanie `company` w CRM-ach zmieniało wysłaną historię i każda kolejna wiadomość kończyła się błędem 400 „Invalid signature in thinking block”.
- Zabezpieczenie: `thinking.block_binding.prefix_mismatch_behavior: 'drop_block'` + beta `thinking-binding-controls-2026-08-01` – przy niezgodności stare rozumowanie jest pomijane zamiast błędu (naprawia też rozmowy zepsute wcześniej i zmianę imienia asystenta w trakcie rozmowy).

## Kris robi wszystko w CRM-ie, pamięć, zadania, raporty (panel v1.24, Polkrys v7.10, RTM v1.27)
- `agent-crm.js`: `crm_api_doc` (spis tras z `crm-api.json`), `crm_read` (GET), `crm_action` (POST/PATCH/PUT/DELETE, akcja z zatwierdzeniem; pliki multipart z plików Krisa). Dozwolone trasy: `crm-paths.js` (lista biała; DELETE tylko reminders/list-items/checklist). **Po zmianie tras w CRM-ach uruchom `node tools/crm-api.js`** (odświeża `crm-api.json`).
- W CRM-ie Kris działa jako ta osoba (X-Kris-As). Z panelu: konto panelu albo `as_user_id` (X-Kris-As + X-Kris-Panel; hub.js pozwala na to bez poziomu Krisa tej osoby). `create_offer` i `add_client` z panelu: `as_user_id`; `add_client` w panelu ma pole `crm` (pk/rtm), bo `company` = pełna nazwa firmy.
- `agent-jobs.js`: tabele `agent_memory`, `agent_jobs`, kolumna `agent_conv.unread`; narzędzia remember/forget/list_scheduled + akcje schedule_task/cancel_task; harmonogram co 60 s (wyłącz: AGENT_JOBS=0), zadanie w imieniu twórcy, wynik w rozmowie „Zadanie: …”; push przez `POST /api/hub/kris-notify` w CRM-ach (link `/?kris=<conv>` otwiera rozmowę). API: `/jobs`, `/jobs/:id` (active / run), `/memory/:id`, szablony brief/leads/followup. kris.js przepuszcza `jobs` i `memory`.
- `agent-sales.js` (tylko panel): sales_preview, sales_import (akcja), sales_query (SELECT tylko na sales_reports/sales_rows/product_dict), dict_set (akcja).
- Frontend: przycisk Zdjęcie (capture=environment, gotowe polecenie „wizytówka → klient”), tryb jazdy (localStorage `ag_car`), lista zadań i pamięci w ⚙ Ustawieniach, czerwona kropka nieprzeczytanych wyników (status.unread, odpytywanie co 2 min).
- ElevenLabs (klient wybrał plan Creator i zgodził się na wysyłanie tekstu czytanych odpowiedzi i nagrań poleceń): naturalny głos od panelu v1.47 (domyślnie model eleven_v4_turbo od v1.48), rozpoznawanie mowy Scribe Realtime przez serwer panelu od v1.48 – włączniki, limity na osobę i słownik nazw w Ustawieniach administratora; przy błędzie zawsze powrót do głosu/dyktowania urządzenia.

## Linki z Facebooka i kolejka wiadomości (panel v1.25, Polkrys v7.11, RTM v1.28)
- `open_link` (agent-crm.js): przekierowania (np. facebook.com/share/…) + og:title/og:description/telefony/e-maile; UA facebookexternalhit (FB pokazuje wtedy nazwę i opis profilu); blokada adresów wewnętrznych (DNS + prywatne IP).
- Sam link bez polecenia → Kris mówi, co to za firma, i proponuje dodanie jako potencjalnego klienta.
- Frontend: wiadomość wysłana, gdy Kris jeszcze odpowiada, czeka w kolejce („wyślę po odpowiedzi”) i wysyła się sama; przycisk Wyślij nie jest blokowany.

## Przycisk Krisa (panel v1.30, RTM v1.32)
- Okrągła miniaturka z pierwszą literą imienia (`.ag-fabav` > `.ag-mono`), żółta iskierka `.ag-spark`, pod spodem podpis z imieniem (`#agFabLbl`, zmienia `rename()` po zapisaniu imienia w ustawieniach). Wzór od klienta (atrapa „Kris” z innego konta w Polkrysie – przy scalaniu Polkrysu usuń atrapę, zostaw ten przycisk).

- Przesuwanie (`dragFab`, panel v1.31): myszką od razu, na telefonie po przytrzymaniu 0,4 s (touchmove preventDefault, żeby nie przewijać); pozycja w `localStorage.ag_fab_pos` (ułamek szerokości/wysokości, przycinana do ekranu); podwójne kliknięcie przywraca róg.

## Ceny kartonów z kalkulatora (panel v1.38, Polkrys v7.20)
- Kris liczył ceny sam z tabeli calc_rows i doliczał Druk 1K/2K także przy „bez nadruku”. Teraz narzędzie `carton_price` (tylko Polkrys) wysyła polecenie do `POST /api/calc/quote` w Polkrys CRM – te same reguły co szybka oferta kalkulatora (`public/js/calcparse.js`: parse, effective, prices, sourceRow, offerName). Brak słowa o nadruku = bez nadruku. Nic nie zapisuje; dostęp jak do kalkulatora (uprawnienie „Kalkulator kartonów”, panel – zawsze).

## Kalkulatory falista i lita, słownik dyktowania (panel v1.39, Polkrys v7.21)
- `carton_price` przyjmuje też `codes` – pozycje bez rozmiaru pizzy (tektura falista: pudełka, torty, hamburgery) po dokładnej nazwie albo słowach z nazwy; kilka trafień → `ambiguous` (dopytaj). Wynik ma `podobne_kody`, gdy w kalkulatorze jest kod tego samego rozmiaru różniący się jedną literą (22 EBSK/4,0 ↔ 22 ESSK/4,0) – przy dyktowaniu Kris pyta.
- `lita_price` → `POST /api/lita/quote` (lita.js): tacki z tektury litej, na 1000 szt., formuły jak w kalkulatorze lita (surowiec = Format × GSM × Surowiec / Użytki; transport = auto € × kurs / palet / szt. na palecie × 1000; suma + karton + etykieta + pracownik; cena zł = cena € × kurs). `overrides` (mat, gsm, w, u, palQty, karton, etykieta, prac, priceEur), cena z marży `margin_pct`/`margin_zl`, kurs `rate` (domyślnie NBP/ręczny z kalkulatora). Uprawnienie jak kalkulator lita; nic nie zapisuje.
- Słownik dyktowania w promptach i w kontekście wiadomości głosowej: BOBST (bob, bost, bopst, popst, „oby” przed kwotą), EBSK słyszane jako ESSK, „e be es ka”, lita/falista. Właściwe rozpoznanie robi `calcparse.js` w CRM – Kris przekazuje oryginalne słowa.

## Ustawienia administratora (panel v1.35, Polkrys v7.17, RTM v1.34)
- Administrator panelu (rola `admin`): okno Krisa → ☰ → „Ustawienia administratora”. Zmienia dla całej firmy: wybór modelu wł./wył., staranność (low/medium/high), limity na pytanie 1–30 (web_searches, web_fetches, social_searches, social_fetches).
- Zapis w tabeli `agent_settings` (key, value JSON, updated_by); `cfg()` czyta przy każdym zapytaniu – baza wygrywa z .env, „Przywróć domyślne” kasuje zapisy. Endpoint `GET/POST /api/agent/admin-settings` tylko w panelu (`panelWho.admin`); w CRM-ach brak (404).
- Zużycie: `recordUsage(who, msg)` po każdej odpowiedzi modelu (runAgent i social_search) → `agent_usage` (owner = prefKey, koszt z `PRICES`: Opus 4/20/0,20/5, Sonnet 2/10/0,10/2,5 USD za MTok, wyszukiwanie 0,01). Okres day/week/month w czasie polskim. Limit domyślny `limit_usd` (0 = brak) i własne w `agent_limits`; `checkLimit` przed pytaniem (czat i zadania; raport tygodniowy `panel:0` bez limitu) → 429. Status zwraca `usage`, karta w ☰ i Ustawieniach.
- Zmiana limitów zmienia definicje narzędzi w trakcie rozmowy – to tylko odrzuca stare bloki myślenia (`drop_block`), nie powoduje błędu.

## Wybór modelu Sonnet/Opus (panel v1.27, Polkrys v7.13, RTM v1.30)
- `pickTier()` w agent.js: `opts.tier` (zadania cykliczne i raport tygodniowy = 'strong'), pref `precise` („Dokładniej”, kolumna `agent_prefs.precise`), rozmowa oznaczona `agent_conv.tier='strong'`, załączniki, tekst > 400 znaków albo `HARD_RE` → AGENT_MODEL; reszta → AGENT_MODEL_FAST. Od v1.28 zwykłe oferty idą na szybszy model (decyzja klienta); Opus tylko przy wyliczeniach, rabatach, marży, negocjacjach i doborze produktów („zaproponuj”, „dobierz”, „co mu zaoferować”).
- Od v1.33 szukanie (internet, social_search, przetargi, nowe firmy) na szybszym modelu – usunięte z `HARD_RE`; `social_search` używa MODEL_FAST z effort medium i rozbudowanym SOCIAL_SYSTEM (plan zapytań, pewność PEWNE/PRAWDOPODOBNE/DOMYSŁ, czego nie sprawdzono); zadania cykliczne bez wymuszonego tier.
- Eskalacja: po `MAX_FAST_STEPS` (8 od v1.33, wcześniej 4) krokach na szybszym modelu przejście na AGENT_MODEL i zapis `tier='strong'` (rozmowa zostaje na Opusie).
- Zasady (preserved thinking): te same `messages`, `system`, narzędzia, `thinking` z `block_binding` i nagłówki beta dla obu modeli – zmienia się tylko `model`. Nie usuwać bloków thinking przy zmianie modelu (API samo pomija bloki, których model nie czyta).
- `AGENT_ROUTING=0` wyłącza. Status: `modelFast`, `precise`; frontend: przełącznik „Dokładniej” w ⚙ Ustawieniach (tylko gdy `modelFast`).

## Minimalizacja na telefonie i wyniki narzędzi (panel v1.26, Polkrys v7.12, RTM v1.29)
- Telefon zamraża stronę → strumień się urywa, a Kris kończy na serwerze. Frontend: `resume()` dociąga rozmowę co 3 s, dopóki `conv.busy` (convView); `visibilitychange` przerywa zamrożone połączenie; `localStorage.ag_last` przywraca otwarte okno i rozmowę po przeładowaniu (30 min).
- `tool_result.content` musi być tekstem albo listą bloków: `asContent()` w runTool zamienia obiekty (np. wynik find_tenders) na JSON, a `fixResults()` w forModel naprawia stare rozmowy z takim błędem (400 „Found an object”).

## Oferty zawsze z szablonu CRM (panel v1.23)
- `create_offer` działa w oknie Polkrys CRM (w imieniu tej osoby) i w Panelu centralnym (autor = konto panelu w Polkrys CRM, przez hub). W RTM nie ma modułu ofert.
- `create_file` odrzuca pliki wyglądające na ofertę Polkrys (tytuł/nazwa „Oferta …” albo numer „OF/RRRR/”) – model ma użyć `create_offer`; numerów ofert nie wymyśla.

## Konektor dla Claude – KRS, CEIDG, przetargi (panel v1.40)
- Klient chciał szukać leadów zwykłym Claude (plan Team) bez kredytów API Krisa. `mcp.js` w panelu: serwer MCP pod `https://panel.polkrys-crm.pl/mcp` (Caddy przekazuje całą domenę), Streamable HTTP bez sesji, odpowiedzi JSON, GET/DELETE → 405.
- Autoryzacja: `Authorization: Bearer <MCP_TOKEN>` (porównanie timingSafeEqual); w claude.ai Właściciel dodaje konektor (Organization settings → Connectors → Add → Custom → Web) z kluczem API / nagłówkiem. Bez MCP_TOKEN → 404.
- Narzędzia: tylko odczyt – `find_new_companies`, `find_tenders` (te same funkcje co Kris, `LEADS.READ`). Bez google_places (płatne) i bez add_leads (zapis). Pole „w CRM” ujawnia, że firma jest klientem – to idzie do Claude (Anthropic), jak przy Krisie.
- Sprawdzone oficjalnym klientem `@modelcontextprotocol/sdk` (initialize, tools/list, tools/call).

## Konektor Claude z logowaniem kontem (panel v1.67, Polkrys v7.36, RTM v1.51 – 14.12.2026)
- `oauth.js` (panel): OAuth 2.1 dla konektora – DCR (`/oauth/register`, tylko adresy powrotu Claude i loopback), strona logowania `/oauth/authorize` (wybór Polkrys/RTM/Panel, login, hasło, 2FA), `/oauth/token` (PKCE S256, refresh z rotacją i wykrywaniem ponownego użycia → unieważnienie rodziny), metadane `/.well-known/oauth-*`. Tabele `oauth_*`. Issuer z `PANEL_PUBLIC`/`PANEL_DOMAIN`. `MCP_OAUTH=0` wyłącza. Admin: `GET/DELETE /api/mcp/connections`.
- CRM-y: `connector.js` – `POST /api/hub/connector-login` (sec.checkLogin z IP osoby: blokady, 2FA, dziennik, push o nowym urządzeniu; wymaga poziomu Krisa basic/full) i `GET /api/hub/connector-user/:id` (sprawdzenie przy odświeżaniu tokenu).
- `agent.js` → most `mcpTools/mcpCall/mcpInstructions/mcpWho`: narzędzia Krisa z `setFor(who)` bez web_search/web_fetch, social_search i narzędzi pamięci/zadań; akcje dwuetapowo – propozycja w `agent_actions` (`mcp_owner` = prefKey) → `confirm_action` / `cancel_action` (wygasa po 2 h). Konto panelu działa w `asPanel` (ALS z server.js). `offer_pdf` wydzielone do `offerPdf()`.
- `mcp.js`: OAuth (osoba) albo stary `MCP_TOKEN` (tylko leady); 401 z `resource_metadata`; limit 120 wywołań/10 min na osobę; pliki – podpisany link HMAC `/mcp/f/<id>.<exp>.<sig>/<nazwa>` (7 dni, sekret `store.mcp_file_secret`); PDF z read_file → tekst (`pdftext.js`, pdfjs-dist 5.6.205).
- Test: oba CRM-y + panel lokalnie, skrypt OAuth (DCR → authorize → token) + `@modelcontextprotocol/sdk` – logowanie, odmowa bez poziomu, propozycja/zgoda, oferta z PDF, rotacja i odebranie dostępu.

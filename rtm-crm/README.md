# RTM CRM

CRM firmy **RTM Opakowania** (hurtownia opakowań) – kopia Polkrys CRM v6.83 bez modułu ofert (oferty PDF, kalkulatory, wizualizacja 3D, siatki NG). Wdrożenie na wspólnym serwerze z Polkrys CRM: **INSTRUKCJA.txt**.

Prosty CRM zrobiony na podstawie kartki: **Klienci | Notatka | Checklista | Kalendarz**.
Działa w przeglądarce na komputerze i jako **aplikacja na telefonie** (PWA: instalujesz ją ze strony, bez App Store i Google Play).

## Wersja 2 (firmowa baza klientów)

- **Jedna wspólna baza klientów.** Każdy klient ma **opiekuna** (handlowca) i **opiekuna BOK**.
- **Role:** Administrator, Handlowiec, BOK i Stażysta. W menu ☰ → Administracja → Uprawnienia ustawiasz, kto widzi których klientów (swoich albo wszystkich) oraz które sekcje, kolumny i funkcje (eksport, usuwanie, zmiana opiekuna) ma dostępne.
- **Pulpit:** zaległe sprawy, spotkania, zadania, przypomnienia i reklamacje, z filtrami „Moje / Cały zespół”, opiekun i opiekun BOK. Zaległość odhaczysz albo przesuniesz jednym kliknięciem.
- **Klienci:** gęsta tabela (jeden klient w jednym wierszu), flagi grup i filtry (województwo, miasto, kraj, opiekun, opiekun BOK, status, „Niewykonane”). Szczegóły klienta rozwijają się po kliknięciu. Dane firmy i kontaktowe (osoby kontaktowe, telefon z kierunkowym, www, adres, kod pocztowy, miejscowość, województwo, kraj) są domyślnie zwinięte. Notatki mają autora i oznaczenie BOK.
- **Sekcje:** Potencjalni klienci, listy z filtrem (np. „Klienci – Niemcy”), tablice zadań i notatek. Administrator dodaje sekcje, zmienia ich nazwy (dwuklik na tytule) i kolejność (przeciąganie w menu).
- **Własne kolumny:** tekst, liczba, data, lista wyboru albo tak/nie.
- **Zadania:** wiele okien z list zadań i notatników z edytowalnymi nazwami. Każde zadanie może mieć klienta, termin i przypomnienie (np. dzień wcześniej).
- **Reklamacje:** klient, czas zdarzenia, opis, załączniki, status i osoba odpowiedzialna. Reklamacje nie trafiają do kalendarza.
- **Pliki:** przy wysyłaniu wybierasz osoby lub role, które mogą zobaczyć plik.
- **Czat grupowy.**
- **Powiadomienia:** „⚠ Termin minął”, przypomnienie przed terminem, poranne podsumowanie dnia o 8:00, notatka BOK u Twojego klienta, nowa reklamacja i udostępniony plik.
- **Wygląd:** półprzezroczyste elementy i romby RTM w tle (zielenie i krem z identyfikacji RTM Opakowania). Przy otwarciu odtwarza się krótka animacja znaku RTM. Układ jest dopasowany do telefonu.
- **Aktualizacja z wersji 1** jest automatyczna. Dotychczasowy właściciel zostaje opiekunem klienta, a tekst notatki zostaje zapisany jako pierwszy wpis w historii notatek.

## Co potrafi

| Funkcja | Opis |
|---|---|
| Klienci | Tabela jak na kartce: jeden wiersz to jeden klient. Na telefonie każdy klient to rozwijana karta. |
| Panel klienta (⤢) | Wszystko o kliencie w jednym miejscu: firma, telefon (zadzwoń), e-mail, adres, status, notatka, zadania, przypomnienia i załączniki. |
| Notatka | Zapisuje się sama podczas pisania. |
| Checklista | Zadania do odhaczenia. Każde zadanie może mieć **krótką notatkę** (📝) i **kolor** (kropka: czerwony = ważne, pomarańczowy = pilne itd.). Znaczenie kolorów ustawiasz sam. |
| Cele klienta 🎯 | Przy każdym kliencie druga lista: „Cele / do zrobienia”, czyli cele długoterminowe z opcjonalnym terminem (np. „do 03.2027”). |
| Zakładka „Zadania” | **Do zrobienia**: ogólna lista niezwiązana z klientem. **Spotkania**: checklista prosto ze spotkania (tytuł, data, klient, notatki). Niezrobione punkty można jednym kliknięciem przenieść do checklisty albo celów klienta. |
| Pełny ekran ⛶ (tylko w aplikacji) | W aplikacji zainstalowanej na telefonie dotknięcie listy lub spotkania rozwija ją na cały ekran. Pole „Dopisz punkt” jest zawsze na dole, a Enter od razu dodaje kolejny punkt. W przeglądarce spotkanie otwiera się w panelu bocznym. Podgląd trybu aplikacji w przeglądarce: dopisz `?app=1` do adresu (`?app=0` wyłącza). |
| Planowanie spotkań | W zakładce „Kalendarz” dotykasz dnia i wybierasz „Spotkanie”. Ustawiasz klienta z listy, godzinę, czas trwania, miejsce i powiadomienie push przed spotkaniem. Spotkania są granatowe w kalendarzu i mają checklistę oraz notatki. |
| Synchronizacja kalendarza | **Google:** po połączeniu konta spotkania i przypomnienia trafiają do Kalendarza Google od razu (dodanie, zmiana, usunięcie). **iPhone:** przycisk „Dodaj do kalendarza iPhone” (subskrypcja). **Android:** przez Kalendarz Google. **Pojedyncze spotkanie:** plik .ics. Kierunek: w obie strony z Google – wydarzenia dodane w Kalendarzu Google pojawiają się w CRM (co ok. 3 min, można wyłączyć w oknie synchronizacji). iPhone/iCal: CRM → kalendarz. |
| Kalendarz | Przypomnienia przy kliencie oraz widok miesiąca. O ustalonej godzinie przychodzi **powiadomienie push** na telefon lub komputer. |
| Załączniki | Pliki przy kliencie (PDF, zdjęcia, dokumenty), do 25 MB każdy. Na komputerze można je przeciągnąć na wiersz klienta. |
| Konta | Logowanie loginem i hasłem. Administrator zakłada konta innym osobom. |
| Czat | Przycisk 💬: rozmowy między użytkownikami na żywo, zielona kropka przy osobach online, „ostatnio X min temu”, potwierdzenie przeczytania. Gdy odbiorca jest offline, dostaje powiadomienie push. |
| Udostępnianie | Swój CRM udostępniasz wybranym osobom z prawem **podglądu** albo **edycji**, a dostęp możesz w każdej chwili cofnąć. |
| Ustawienia CRM | Włączanie i wyłączanie modułów, własne nazwy kolumn, lista statusów i znaczenie kolorów. |
| Excel | Eksport do .xlsx (arkusze Klienci, Zadania i Przypomnienia) lub .csv. Import z .xlsx lub .csv (jest gotowy szablon do pobrania). |
| Kalendarz Google | (1) automatyczne dodawanie przypomnień do Kalendarza Google przez połączenie konta albo (2) link iCal do subskrypcji (Google, Apple, Outlook). |

## Bezpieczeństwo

- **Weryfikacja dwuetapowa (2FA):** kod z Google lub Microsoft Authenticator. Włączasz ją w menu ☰ → Bezpieczeństwo.
- **Blokada konta** na 15 min po 5 błędnych próbach logowania. Dodatkowo obowiązuje limit prób na adres IP.
- **Powiadomienie push o logowaniu z nowego urządzenia** oraz o zablokowaniu konta.
- **Lista zalogowanych urządzeń**, wylogowanie wybranego albo wszystkich innych. Zmiana hasła wylogowuje inne urządzenia.
- **Dziennik logowań:** każdy widzi swoje logowania, a administrator wszystkie (menu ☰ → Użytkownicy).
- **Nagłówki bezpieczeństwa** (CSP, HSTS, X-Frame-Options), ochrona przed CSRF i limit zapytań.
- **Blokada wgrywania plików wykonywalnych** (.exe, .bat, .js…).
- **Automatyczna codzienna kopia bazy** w `data/backups` (14 dni).
- Awaryjne `admin-tool.js` i zabezpieczenie serwera (fail2ban, automatyczne poprawki) są opisane w INSTRUKCJA.txt.

## Uruchomienie na serwerze z własną domeną

Potrzebujesz serwera VPS z Linuxem (1 GB RAM wystarczy) i swojej domeny. RTM CRM działa obok Polkrys CRM na tym samym VPS – szczegóły w INSTRUKCJA.txt.

1. U operatora domeny dodaj rekord **A**, np. `rtm-crm.pl`, który wskazuje na adres IP serwera.
2. Na serwerze zainstaluj Dockera: `curl -fsSL https://get.docker.com | sh`
3. Wgraj folder `mini-crm` na serwer, a potem:
   ```bash
   cd mini-crm
   cp .env.example .env
   nano .env        # wpisz swoją domenę (DOMAIN i PUBLIC_URL)
   docker network create web
   docker compose --profile osobny-serwer up -d --build   # osobny serwer
   ```
   Na wspólnym serwerze z Polkrys CRM: bez `--profile`, HTTPS daje brama z folderu `proxy/` (patrz INSTRUKCJA.txt).
4. Wejdź na `https://rtm-crm.pl`. Przy pierwszym wejściu zakładasz konto administratora.
   Certyfikat HTTPS tworzy się sam (Caddy + Let's Encrypt). Powiadomienia push wymagają HTTPS.

**Kopie zapasowe:** wszystkie dane (baza, załączniki, klucze push) leżą w folderze `data/`. Kopiuj go regularnie.
Nie usuwaj pliku `data/vapid.json`, bo bez niego wszystkie telefony trzeba będzie ponownie zapisać do powiadomień.

Uruchomienie lokalne (do testów): `npm install && npm start`, a potem otwórz http://localhost:3000

## Aplikacja na telefonie

* **Android (Chrome):** otwórz stronę, wybierz menu ⋮ i **Zainstaluj aplikację**.
* **iPhone (Safari, iOS 16.4 lub nowszy):** Udostępnij ⎋, a potem **Do ekranu początkowego**. Otwórz aplikację z ikony i włącz powiadomienia w menu ☰.
  Na iPhonie powiadomienia działają **tylko** w aplikacji dodanej do ekranu początkowego.
* Powiadomienia trzeba włączyć osobno na każdym urządzeniu (menu ☰ → Powiadomienia push → możesz wysłać testowe).

## Kalendarz Google: konfiguracja (opcja 1, automatyczna synchronizacja)

1. Wejdź na https://console.cloud.google.com i utwórz projekt.
2. **APIs & Services → Library**: włącz **Google Calendar API**.
3. **OAuth consent screen**: typ *External*, wpisz nazwę aplikacji i dodaj zakres `.../auth/calendar.events`.
   Dopóki aplikacja jest w trybie *Testing*, dodaj w *Test users* adresy Gmail osób, które będą jej używać.
4. **Credentials → Create credentials → OAuth client ID**, typ *Web application*.
   W polu *Authorized redirect URIs* wpisz: `https://rtm-crm.pl/api/google/callback`
5. Wpisz Client ID i Client Secret do `.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), a potem uruchom `docker compose up -d`.
6. W CRM każdy użytkownik wybiera menu ☰ → Kalendarz Google → **Połącz z Google**.

Od tej chwili każde dodane, zmienione lub usunięte przypomnienie pojawia się albo znika w Kalendarzu Google tej osoby.
Przypomnienia sprzed połączenia wyślesz przyciskiem „Wyślij istniejące przypomnienia”.

**Opcja 2 (bez konfiguracji):** menu ☰ → Kalendarz Google → skopiuj link iCal. W Kalendarzu Google wybierz *Inne kalendarze → + → Z adresu URL*.
Google odświeża taki kalendarz co kilka godzin, więc to rozwiązanie nadaje się do podglądu, a nie do pilnych przypomnień.

## Import z Excela

Pierwszy arkusz to klienci. Pierwszy wiersz zawiera nagłówki: **Nazwa** (wymagana), Firma, Status, Telefon, E-mail, Adres, Notatka
(rozpoznawane są też nazwy w rodzaju „Klient”, „Tel”, „Uwagi”).
Opcjonalnie możesz dodać arkusze **Zadania** (Klient, Zadanie, Zrobione, Kolor, Notatka) i **Przypomnienia** (Klient, Data i godzina, Opis).
Najprościej zacząć od szablonu: menu ☰ → Import / eksport Excel → *Pobierz szablon*.
Stary format `.xls` zapisz najpierw w Excelu jako `.xlsx`.

## Technologia

Node.js + Express, baza SQLite (jeden plik), frontend w czystym JavaScripcie jako PWA, Web Push (VAPID), ExcelJS i Google Calendar API.
Pliki: `server.js` (API, konta, uprawnienia, przypomnienia), `google.js` (Google i iCal), `excel.js` (import i eksport), `public/` (aplikacja).

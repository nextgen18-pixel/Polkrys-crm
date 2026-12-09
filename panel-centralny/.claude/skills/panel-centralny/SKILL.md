---
name: panel-centralny
description: Panel centralny dyrektora sprzedaży (Polkrys + RTM) – budowa interfejsu, API, testy i wydanie nowej wersji.
---

# Panel centralny

**Stan na 4.12.2026:** wersja v1.04 (asystent AI + media społecznościowe `social_search` + nowi potencjalni klienci: KRS, CEIDG, przetargi BZP/TED, Google Maps – `leads.js`). Osobna aplikacja Node/Express/better-sqlite3 w `/opt/panel-centralny`, subdomena np. panel.polkrys-crm.pl. Łączy się z Polkrys CRM (od v6.84) i RTM CRM (od v1.01) przez `/api/hub/*` (nagłówek `X-Hub-Key`, sieć Dockera).

## Struktura
- `server.js` – całe API: logowanie (jedno konto dyrektora, cookie `panel_sid`), `/api/data` (migawki obu CRM-ów + `store` + powiadomienia), zadania, ogłoszenia, spotkania, przeniesienie „moich klientów”, pliki, pośrednik `/api/crm/(pk|rtm)/…` z listą `ALLOW`. Odświeżanie migawek co 2 min w tle, powiadomienia z porównania migawek (`diff`), synchronizacja celów (`syncGoals`).
- `agent.js` – asystent AI (Claude API z narzędziami, propozycje akcji do zatwierdzenia, historia rozmów, dziennik, raport tygodniowy). Opis w AGENT.md, sekcja 9. `leads.js` – narzędzia do szukania nowych klientów (KRS, CEIDG, BZP, TED, Google Maps) i akcja `add_leads`; synchronizacja KRS/BZP w tle do tabel `lead_*`. Front: `public/agent.js` + `public/agent.css` (doklejane w `build.py`). Test bez klucza: atrapa API przez `ANTHROPIC_BASE_URL` (serwer SSE odgrywający bloki `tool_use`).
- `preview.js` – podgląd PDF/DOCX/XLSX (kopia z CRM).
- `public/index.html` – **generowany, nie edytuj ręcznie.** Źródła w `src/`:
  - `makieta.html` – zatwierdzona makieta (wygląd, widoki, CSS),
  - `adapter.js` – `applyData(J)` zamienia odpowiedź `/api/data` na struktury makiety (REPS, EVS, CLIENTS, TASKS, BOARD…),
  - `boot.js` – logowanie, zapisy przez API (przechwytywanie kliknięć/formularzy w fazie capture, `MOCKSEL`), czat, Pliki, konto,
  - `build.py` – składa całość; po każdej zmianie: `python3 src/build.py`, potem wyciągnij ostatni `<script>` do pliku i `node --check`.
- `public/manifest.webmanifest`, `public/sw.js`, `public/icons/` – instalacja jako aplikacja (PWA).
- Plan rozbudowy asystenta „Kris” (role, enova, poczta, WhatsApp, aplikacja osobista, etapy, checklista): skill `kris-agent` (`.claude/skills/kris-agent/SKILL.md`).
- `AGENT.md` – plan asystenta AI (źródła danych, zasady potwierdzania, e-mail, enova365 tylko odczyt).
- `INSTRUKCJA.txt` – wdrożenie na serwerze.

## Konwencje
- Identyfikatory handlowców: Polkrys = id, RTM = 100000 + id.
- Dane tylko panelu: tabela `store` (priv, mycl, proj, goals, my, tasks, board, chatg, prefs).
- Teksty interfejsu po polsku, bez żargonu.

## Testowanie lokalne
Uruchom oba CRM-y z `HUB_KEY` (np. porty 3398, 3399) i panel:
`DATA_DIR=/tmp/p PORT=3400 POLKRYS_URL=http://127.0.0.1:3398 POLKRYS_KEY=… RTM_URL=http://127.0.0.1:3399 RTM_KEY=… node server.js`
Sprawdź wszystkie widoki w Playwright (brak błędów w konsoli) i szerokość 390 px.

## Wydanie nowej wersji
1. `git add -A -- . ':!*.zip' && git commit -qm "v1.XX: opis"`
2. `cd /home/user/wdrozenie && rm -f panel-centralny/panel-centralny-v1-*.zip && zip -qr panel-centralny/panel-centralny-v1-XX.zip panel-centralny -x 'panel-centralny/node_modules/*' 'panel-centralny/.git/*' 'panel-centralny/data/*' 'panel-centralny/*.zip'`
3. Kroki dla użytkownika (PowerShell, każde polecenie osobno):
   1. `cd $HOME\Downloads`
   2. `scp panel-centralny-v1-XX.zip root@178.250.46.95:/tmp/`
   3. `ssh root@178.250.46.95`
   4. `cd /tmp && rm -rf panel-centralny && unzip -oq panel-centralny-v1-XX.zip && \cp -rf /tmp/panel-centralny/. /opt/panel-centralny/`
   5. `cd /opt/panel-centralny && docker compose up -d --build --force-recreate`
   6. `exit`, potem Ctrl+F5.

'use strict';
/**
 * Konektor dla Claude (claude.ai, aplikacja Claude na telefonie i komputerze, Claude Code) – serwer MCP
 * (Streamable HTTP, bezstanowy, odpowiedzi JSON).   Adres:  https://<domena panelu>/mcp
 *
 * Dwa sposoby logowania:
 *  1) OAuth (od panelu v1.67, zalecany): każda osoba łączy Claude ze SWOIM kontem w Polkrys CRM, RTM CRM albo Panelu
 *     centralnym (oauth.js). Dostaje te same narzędzia co asystent Kris na jej poziomie: odczyt CRM-u, kalkulatory, oferty,
 *     klienci, notatki, przypomnienia, spotkania, pliki, nowe firmy i przetargi. Zmiany dwuetapowo: propozycja → confirm_action
 *     po wyraźnej zgodzie użytkownika. Uprawnienia i poziom asystenta sprawdza CRM przy każdym żądaniu.
 *  2) Stały klucz MCP_TOKEN (jak w v1.40): Authorization: Bearer <MCP_TOKEN> – tylko wyszukiwanie nowych firm i przetargów.
 *
 * Pliki tworzone przez konektor (create_file, PDF ofert) – podpisany link /mcp/f/<id>.<ważność>.<podpis>, ważny 7 dni.
 * Koszt AI: liczy się do limitów kont Claude (plan Team), nie do kredytów API asystenta Kris.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER = { name: 'polkrys-crm', title: 'Grupa Polkrys – CRM', version: '2.0.0' };
const LEADS_INSTR = 'Wyszukiwanie potencjalnych klientów dla Grupy Polkrys (opakowania, jednorazowe artykuły gastronomiczne, chemia, higiena): '
  + 'nowo zarejestrowane firmy z KRS (spółki) i CEIDG (jednoosobowe działalności) oraz przetargi publiczne (BZP, TED). '
  + 'Pole „w CRM” mówi, czy firma jest już klientem w Polkrys CRM lub RTM CRM. Ten sposób połączenia tylko czyta.';
const LEADS_ONLY = ['find_new_companies', 'find_tenders'];
const TITLES = { foreign_clients: 'Klienci spoza Polski', find_buyers: 'Znajdź odbiorców', find_buyers_result: 'Wynik wyszukiwania', found_contacts: 'Znalezione kontakty', trade_fairs: 'Targi', foreign_tenders: 'Przetargi w Europie', trade_portals: 'Portale branżowe i przetargowe', save_contacts: 'Zapis kontaktów', find_new_companies: 'Nowe firmy (KRS, CEIDG)', find_tenders: 'Przetargi (BZP, TED)', crm_get: 'Dane z CRM', crm_read: 'Odczyt z CRM', crm_action: 'Zmiana w CRM',
  carton_price: 'Cena kartonów (kalkulator)', lita_price: 'Tacki – tektura lita', create_offer: 'Nowa oferta Polkrys', offer_pdf: 'PDF oferty', create_file: 'Plik do pobrania',
  find_client: 'Szukaj klienta', read_file: 'Odczyt pliku', add_client: 'Nowy klient', add_client_note: 'Notatka u klienta', add_complaint: 'Nowa reklamacja', add_reminder: 'Przypomnienie', add_meeting: 'Spotkanie',
  email_draft: 'Szkic e-maila', send_email: 'E-mail', send_chat: 'Wiadomość na czacie CRM' };

module.exports = function mcp({ app, db, LEADS, oauth, bridge }) {
  const TOKEN = String(process.env.MCP_TOKEN || '').trim();
  const tokenOn = TOKEN.length >= 32;
  const oauthOn = () => !!oauth && oauth.enabled();

  /* ---------- podpisane linki do plików ---------- */
  let SECRET = db.prepare("SELECT value FROM store WHERE key='mcp_file_secret'").get()?.value;
  if (!SECRET) { SECRET = JSON.stringify(crypto.randomBytes(32).toString('hex')); db.prepare("INSERT OR REPLACE INTO store (key,value,updated_at) VALUES ('mcp_file_secret',?,?)").run(SECRET, Date.now()); }
  const KEY = Buffer.from(JSON.parse(SECRET), 'hex');
  const sign = (s) => crypto.createHmac('sha256', KEY).update(s).digest('base64url').slice(0, 32);
  const linkFor = (base) => (f) => { const exp = Math.floor(Date.now() / 1000) + 7 * 86400; const s = `${f.id}.${exp}`; return `${base}/mcp/f/${s}.${sign(s)}/${encodeURIComponent(f.name)}`; };
  app.get('/mcp/f/:sig/:name?', (req, res) => {
    const m = String(req.params.sig).match(/^(\d+)\.(\d+)\.([A-Za-z0-9_-]{32})$/);
    if (!m) return res.status(404).type('text').send('Nie ma takiego pliku');
    const s = `${m[1]}.${m[2]}`;
    const good = Buffer.from(sign(s)); const got = Buffer.from(m[3]);
    if (good.length !== got.length || !crypto.timingSafeEqual(good, got)) return res.status(404).type('text').send('Nie ma takiego pliku');
    if (Number(m[2]) * 1000 < Date.now()) return res.status(410).type('text').send('Link wygasł – poproś Claude o plik jeszcze raz');
    const f = db.prepare('SELECT * FROM agent_files WHERE id=?').get(Number(m[1]));
    const dir = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'uploads', 'kris');
    const fp = f && path.join(dir, f.token);
    if (!f || !fs.existsSync(fp)) return res.status(404).type('text').send('Plik już nie istnieje (pliki są przechowywane 60 dni)');
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'none'; sandbox" });
    fs.createReadStream(fp).pipe(res);
  });

  /* ---------- kto pyta ---------- */
  const okToken = (req) => {
    if (!tokenOn) return false;
    const m = String(req.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
    if (!m) return false;
    const a = Buffer.from(m[1].trim()); const b = Buffer.from(TOKEN);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  /** { mode: 'user', who } | { mode: 'leads' } | null */
  function caller(req) {
    if (oauthOn()) {
      const t = oauth.verify(req);
      if (t) { const who = bridge.who(t.subject); return who ? { mode: 'user', who } : null; }
    }
    return okToken(req) ? { mode: 'leads' } : null;
  }

  /* ---------- narzędzia ---------- */
  const leadTools = () => LEADS.TOOLS.filter((t) => LEADS_ONLY.includes(t.name) && LEADS.READ[t.name]).map((t) => ({
    name: t.name, title: TITLES[t.name], description: t.description, inputSchema: t.input_schema, annotations: { readOnlyHint: true, openWorldHint: true },
  }));
  const userTools = (who) => bridge.tools(who).map((t) => ({
    name: t.name, title: t.title || TITLES[t.name] || t.name, description: t.description, inputSchema: t.input_schema,
    annotations: t.act
      ? { readOnlyHint: false, destructiveHint: t.confirm === true || t.name === 'crm_action', idempotentHint: false, openWorldHint: false }
      : { readOnlyHint: true, openWorldHint: ['find_new_companies', 'find_tenders', 'google_places', 'open_link', 'find_buyers', 'find_buyers_result', 'search_sources', 'trade_fairs', 'foreign_tenders'].includes(t.name) },
  }));

  // limit: 120 wywołań na 10 minut na osobę (ochrona CRM-ów, API urzędów i tokenu CEIDG)
  const hits = new Map();
  const limited = (k) => { const t = Date.now(); const h = (hits.get(k) || []).filter((x) => t - x < 600000); if (h.length >= 120) { hits.set(k, h); return true; } h.push(t); hits.set(k, h); return false; };
  const rpcErr = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  const txt = (s, isError) => ({ content: [{ type: 'text', text: s }], ...(isError ? { isError: true } : {}) });

  async function handle(msg, c, base) {
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcErr(msg?.id, -32600, 'Invalid Request');
    if (msg.id === undefined || msg.id === null) return null; // powiadomienia – bez odpowiedzi
    const { id, method } = msg; const p = msg.params || {};
    const tools = c.mode === 'user' ? userTools(c.who) : leadTools();
    try {
      switch (method) {
        case 'initialize': {
          const v = PROTOCOLS.includes(p.protocolVersion) ? p.protocolVersion : PROTOCOLS[0];
          return { jsonrpc: '2.0', id, result: { protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER,
            instructions: c.mode === 'user' ? bridge.instructions(c.who) : LEADS_INSTR } };
        }
        case 'ping': return { jsonrpc: '2.0', id, result: {} };
        case 'tools/list': return { jsonrpc: '2.0', id, result: { tools } };
        case 'resources/list': return { jsonrpc: '2.0', id, result: { resources: [] } };
        case 'resources/templates/list': return { jsonrpc: '2.0', id, result: { resourceTemplates: [] } };
        case 'prompts/list': return { jsonrpc: '2.0', id, result: { prompts: [] } };
        case 'tools/call': {
          const name = String(p.name || '');
          if (!tools.some((t) => t.name === name)) return rpcErr(id, -32602, `Nieznane narzędzie: ${name}`);
          const who = c.mode === 'user' ? c.who : null;
          const key = who ? `${who.kind}:${who.co || 'panel'}:${who.uid}` : 'token';
          if (limited(key)) return { jsonrpc: '2.0', id, result: txt('Za dużo wywołań w krótkim czasie (limit 120 na 10 minut). Spróbuj za kilka minut.', true) };
          const args = p.arguments && typeof p.arguments === 'object' ? p.arguments : {};
          const t0 = Date.now();
          try {
            let result;
            if (who) result = { content: await bridge.call(who, name, args, { link: linkFor(base), tag: 'Claude' }) };
            else { const out = await LEADS.READ[name](args); result = txt((typeof out === 'string' ? out : JSON.stringify(out)).slice(0, 200000)); }
            console.log(`[mcp] ${who ? bridge.tag(who) : 'klucz'} · ${name} ${JSON.stringify(args).slice(0, 160)} (${Date.now() - t0} ms)`);
            return { jsonrpc: '2.0', id, result };
          } catch (e) {
            console.log(`[mcp] ${who ? bridge.tag(who) : 'klucz'} · ${name} BŁĄD: ${e.message}`);
            return { jsonrpc: '2.0', id, result: txt(`Błąd: ${e.message}`, true) };
          }
        }
        default: return rpcErr(id, -32601, `Method not found: ${method}`);
      }
    } catch (e) { return rpcErr(id, -32603, e.message); }
  }

  const json = express.json({ limit: '2mb' });
  app.post('/mcp', (req, res, next) => {
    if (!oauthOn() && !tokenOn) return res.status(404).json({ error: 'Konektor wyłączony' });
    const c = caller(req);
    if (!c) {
      // 401 + adres opisu zasobu: Claude sam zaczyna logowanie OAuth
      res.setHeader('WWW-Authenticate', oauthOn() ? `Bearer resource_metadata="${oauth.base(req)}/.well-known/oauth-protected-resource", scope="crm"` : 'Bearer');
      return res.status(401).json(rpcErr(null, -32001, 'Zaloguj się (konektor wymaga połączenia z kontem)'));
    }
    req.mcpCaller = c;
    next();
  }, json, async (req, res) => {
    const base = oauth ? oauth.base(req) : `${req.protocol}://${req.get('host')}`;
    const body = req.body;
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((m) => handle(m, req.mcpCaller, base)))).filter(Boolean);
      return out.length ? res.json(out) : res.status(202).end();
    }
    const r = await handle(body, req.mcpCaller, base);
    if (!r) return res.status(202).end();
    res.json(r);
  });
  // bezstanowy serwer: brak strumienia SSE (GET) i sesji (DELETE)
  app.get('/mcp', (req, res) => res.status(405).set('Allow', 'POST').end());
  app.delete('/mcp', (req, res) => res.status(405).set('Allow', 'POST').end());
  console.log(`Konektor Claude (MCP): /mcp – logowanie kontem ${oauthOn() ? 'włączone' : 'wyłączone (MCP_OAUTH=0)'}, stały klucz ${tokenOn ? 'włączony (tylko leady)' : 'wyłączony'}`);
};

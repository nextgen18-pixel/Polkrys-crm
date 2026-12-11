'use strict';
/**
 * Konektor dla Claude (claude.ai, aplikacja Claude, Claude Desktop) – serwer MCP (Streamable HTTP, bezstanowy, odpowiedzi JSON).
 *
 *   Adres:  https://<domena panelu>/mcp          (np. https://panel.polkrys-crm.pl/mcp)
 *   Klucz:  nagłówek  Authorization: Bearer <MCP_TOKEN>   (MCP_TOKEN w .env panelu; bez niego konektor jest wyłączony)
 *
 * Daje tylko wyszukiwanie: nowe firmy z KRS i CEIDG (find_new_companies), przetargi BZP/TED (find_tenders).
 * Nic nie zapisuje w CRM-ach ani w panelu. Token CEIDG zostaje na serwerze – do Claude trafiają tylko wyniki.
 * Koszt AI: liczy się do limitów kont Claude (plan Team), nie do kredytów API asystenta Kris.
 */
const crypto = require('crypto');

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER = { name: 'polkrys-leady', title: 'Polkrys – nowi klienci (KRS, CEIDG, przetargi)', version: '1.0.0' };
const INSTRUCTIONS = 'Wyszukiwanie potencjalnych klientów dla Grupy Polkrys (opakowania, jednorazowe artykuły gastronomiczne, chemia, higiena): '
  + 'nowo zarejestrowane firmy z KRS (spółki) i CEIDG (jednoosobowe działalności) oraz przetargi publiczne (BZP, TED). '
  + 'Pole „w CRM” mówi, czy firma jest już klientem w Polkrys CRM lub RTM CRM. Konektor tylko czyta – do CRM-u nic nie zapisuje.';
const ALLOWED = ['find_new_companies', 'find_tenders'];

module.exports = function mcp({ app, LEADS, rateKey = 'mcp' }) {
  const TOKEN = String(process.env.MCP_TOKEN || '').trim();
  const enabled = TOKEN.length >= 32;
  const tools = LEADS.TOOLS.filter((t) => ALLOWED.includes(t.name) && LEADS.READ[t.name]).map((t) => ({
    name: t.name,
    title: t.name === 'find_new_companies' ? 'Nowe firmy (KRS, CEIDG)' : 'Przetargi (BZP, TED)',
    description: t.description,
    inputSchema: t.input_schema,
    annotations: { readOnlyHint: true, openWorldHint: true },
  }));

  // prosty limit: 60 wywołań narzędzi na 10 minut (ochrona API urzędów i tokenu CEIDG)
  let hits = [];
  const limited = () => { const t = Date.now(); hits = hits.filter((x) => t - x < 600000); if (hits.length >= 60) return true; hits.push(t); return false; };

  const okToken = (req) => {
    const h = String(req.get('authorization') || '');
    const m = h.match(/^Bearer\s+(.+)$/i);
    if (!m) return false;
    const a = Buffer.from(m[1].trim()); const b = Buffer.from(TOKEN);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const rpcErr = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

  async function handle(msg) {
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcErr(msg?.id, -32600, 'Invalid Request');
    const isNote = msg.id === undefined || msg.id === null;
    const { id, method } = msg; const p = msg.params || {};
    if (isNote) return null; // notifications/initialized, notifications/cancelled… – bez odpowiedzi
    try {
      switch (method) {
        case 'initialize': {
          const v = PROTOCOLS.includes(p.protocolVersion) ? p.protocolVersion : PROTOCOLS[0];
          return { jsonrpc: '2.0', id, result: { protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: INSTRUCTIONS } };
        }
        case 'ping': return { jsonrpc: '2.0', id, result: {} };
        case 'tools/list': return { jsonrpc: '2.0', id, result: { tools } };
        case 'resources/list': return { jsonrpc: '2.0', id, result: { resources: [] } };
        case 'prompts/list': return { jsonrpc: '2.0', id, result: { prompts: [] } };
        case 'tools/call': {
          const name = String(p.name || '');
          if (!tools.some((t) => t.name === name)) return rpcErr(id, -32602, `Nieznane narzędzie: ${name}`);
          if (limited()) return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: 'Za dużo wyszukiwań w krótkim czasie (limit 60 na 10 minut). Spróbuj za kilka minut.' }] } };
          const args = p.arguments && typeof p.arguments === 'object' ? p.arguments : {};
          try {
            const out = await LEADS.READ[name](args);
            const text = typeof out === 'string' ? out : JSON.stringify(out);
            console.log(`[mcp] ${name} ${JSON.stringify(args).slice(0, 200)}`);
            return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: text.slice(0, 200000) }] } };
          } catch (e) {
            return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: `Błąd: ${e.message}` }] } };
          }
        }
        default: return rpcErr(id, -32601, `Method not found: ${method}`);
      }
    } catch (e) { return rpcErr(id, -32603, e.message); }
  }

  const json = require('express').json({ limit: '1mb' });
  app.post('/mcp', (req, res, next) => {
    if (!enabled) return res.status(404).json({ error: 'Konektor wyłączony – ustaw MCP_TOKEN w .env panelu' });
    if (!okToken(req)) { res.setHeader('WWW-Authenticate', 'Bearer'); return res.status(401).json(rpcErr(null, -32001, 'Brak lub zły klucz konektora (Authorization: Bearer …)')); }
    next();
  }, json, async (req, res) => {
    const body = req.body;
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map(handle))).filter(Boolean);
      return out.length ? res.json(out) : res.status(202).end();
    }
    const r = await handle(body);
    if (!r) return res.status(202).end();
    res.json(r);
  });
  // bezstanowy serwer: brak strumienia SSE (GET) i sesji (DELETE)
  app.get('/mcp', (req, res) => res.status(405).set('Allow', 'POST').end());
  app.delete('/mcp', (req, res) => res.status(405).set('Allow', 'POST').end());
  if (enabled) console.log(`Konektor Claude (MCP) włączony: /mcp, narzędzia: ${tools.map((t) => t.name).join(', ')}`);
};

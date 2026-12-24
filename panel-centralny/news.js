'use strict';
/* Newsy w CRM-ach – narzędzia konektora dla agentów (Claude): news_guide (co już jest, jakie firmy obserwować) i add_news.
   add_news zapisuje OD RAZU, bez confirm_action: agenci pracują według harmonogramu, a wpis trafia tylko do sekcji „Newsy”
   (administrator może go usunąć). Nie zmienia klientów ani niczego innego. Dane trzyma CRM (mini-crm/news.js, rtm-crm/news.js). */
const TOPICS = { world: { branza: 'opakowania, producenci, trendy', surowce: 'papier, tektura, folia, ceny surowców i energii', prawo: 'PPWR, SUP, podatki, normy', gastro: 'gastronomia, sieci, handel', rynek: 'gospodarka, kursy, transport', targi: 'targi i wydarzenia', swiat: 'inne ważne informacje ze świata' },
  comp: { produkty: 'nowe produkty', ceny: 'ceny i promocje', inwestycje: 'inwestycje, przejęcia, zmiany w zarządzie', klienci: 'nowi klienci i przetargi', inne: 'pozostałe' } };
const NAMES = { pk: 'Polkrys CRM', rtm: 'RTM CRM' };
module.exports = function news({ crm, HttpError }) {
  const cos = (i, w) => { if (w.kind === 'crm') return [w.co]; const c = String(i.company || 'both'); if (c === 'both') return ['pk', 'rtm']; if (!NAMES[c]) throw new HttpError(400, 'company: pk, rtm albo both'); return [c]; };
  const each = async (i, w, fn) => { const list = cos(i, w); const r = []; for (const co of list) { try { r.push([co, await fn(co)]); } catch (e) { r.push([co, { blad: e.message }]); } } if (r.every(([, x]) => x.blad)) throw new HttpError(502, r.map(([co, x]) => `${NAMES[co]}: ${x.blad}`).join('; ')); return Object.fromEntries(r); };
  const MCP = {
    async news_guide(i, w) { const r = await each(i, w, (co) => crm(co, 'GET', 'news/guide')); return { ...r, wskazowki: 'Pomiń informacje z „recent” (także o innym tytule, jeśli to to samo zdarzenie). Potem add_news.' }; },
    async add_news(i, w) {
      const items = (Array.isArray(i.items) ? i.items : []).slice(0, 30).map((x) => ({ kind: x.kind, topic: x.topic, firm: x.firm, title: x.title, summary: x.summary, impact: x.impact, url: x.url, source: x.source, day: x.date }));
      if (!items.length) throw new HttpError(400, 'Podaj items'); return each(i, w, (co) => crm(co, 'POST', 'news', { items }));
    },
  };
  const s = (description) => ({ type: 'string', description });
  const TOOLS = [
    { name: 'news_guide', title: 'Newsy – co już jest', description: 'Zacznij od tego przed dodawaniem newsów: dzisiejsza data, działy, lista obserwowanych firm konkurencji i informacje dodane w ostatnich 30 dniach (żeby ich nie powtarzać).', input_schema: { type: 'object', properties: {}, additionalProperties: false } },
    { name: 'add_news', title: 'Dodaj newsy do CRM', act: true, description: 'Dodaje informacje do sekcji „Newsy” w CRM-ie. Bez pytania o zgodę: użytkownik zlecił to agentom, a wpis nie zmienia nic poza tą sekcją. Do 30 naraz; powtórki CRM pomija sam. Tylko informacje znalezione w źródle, które otworzyłeś, z adresem konkretnego artykułu; niczego nie dopisuj ani nie zgaduj. Pisz po polsku, krótko i rzeczowo, własnymi słowami.',
      input_schema: { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', minItems: 1, maxItems: 30, items: { type: 'object', additionalProperties: false, required: ['kind', 'topic', 'title', 'summary', 'url', 'date'], properties: {
        kind: { type: 'string', enum: ['world', 'comp'], description: 'world = świat i branża, comp = konkurencja' },
        topic: { type: 'string', enum: Object.values(TOPICS).flatMap((x) => Object.keys(x)), description: Object.entries(TOPICS).map(([k, x]) => `${k}: ${Object.entries(x).map(([a, b]) => `${a} (${b})`).join(', ')}`).join('. ') },
        firm: s('nazwa firmy konkurencji, wymagana przy comp; tak jak na liście z news_guide'), title: s('tytuł po polsku, do 120 znaków'), summary: s('2–4 zdania: co się stało, liczby, daty'), impact: s('jedno zdanie: co to znaczy dla producenta i dystrybutora opakowań; pomiń, gdy nic nie wynika'),
        url: s('adres artykułu'), source: s('nazwa portalu'), date: s('dzień publikacji RRRR-MM-DD, według niego układają się newsy') } } } } } },
  ];
  const noCo = TOOLS; const withCo = TOOLS.map((t) => ({ ...t, input_schema: { ...t.input_schema, properties: { ...t.input_schema.properties, company: { type: 'string', enum: ['pk', 'rtm', 'both'], description: 'do którego CRM-u; domyślnie oba' } } } }));
  return { MCP, tools: (w) => (w.kind === 'crm' ? noCo : withCo) };
};

'use strict';
/* Ściąga z kodu obu CRM-ów opis tras API, z których asystent może korzystać (crm_api_doc / crm_action).
   Uruchom po każdej zmianie tras w CRM-ach:  node panel-centralny/tools/crm-api.js
   Wynik: panel-centralny/crm-api.json  ({ pk: [{ m, p, src }], rtm: [...] }) – fragmenty kodu obsługi trasy. */
const fs = require('fs'); const path = require('path');
const { readOk, writeOk } = require('../crm-paths');
const ROOT = path.join(__dirname, '..', '..');
const out = {};
for (const [co, dir] of [['pk', 'mini-crm'], ['rtm', 'rtm-crm']]) {
  const list = [];
  for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(ROOT, dir, f), 'utf8');
    const re = /app\.(get|post|put|patch|delete)\(\s*'\/api\/([^']+)'/g; let m;
    while ((m = re.exec(src))) {
      const meth = m[1].toUpperCase(); const p = m[2].replace(/\(\\\\d\+\)/g, '');
      const sample = p.replace(/:[a-zA-Z]+/g, '1');
      if (!(meth === 'GET' ? readOk(sample) : writeOk(meth, sample))) continue;
      const start = m.index; const next = src.indexOf('\n  app.', start + 10);
      let body = src.slice(start, next > 0 ? Math.min(next, start + 2600) : start + 2600);
      // funkcje pomocnicze (np. writeOffer) – dołącz ich treść, gdy trasa je wywołuje
      for (const fn of [...new Set([...body.matchAll(/\b(write[A-Z]\w*|offerData|clientInput|normClient)\(/g)].map((x) => x[1]))]) {
        const k = src.indexOf(`function ${fn}(`); if (k >= 0) body += `\n/* ${fn}: */\n${src.slice(k, k + 1800)}`;
      }
      list.push({ m: meth, p: `/${p}`, src: body.replace(/\n\s+/g, '\n ').slice(0, 4000) });
    }
  }
  out[co] = list;
}
fs.writeFileSync(path.join(__dirname, '..', 'crm-api.json'), JSON.stringify(out));
console.log(Object.entries(out).map(([k, v]) => `${k}: ${v.length} tras`).join(', '));

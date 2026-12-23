'use strict';
/* Szerokie szukanie: branżowe hasła w językach krajów i miejscowości (finder-towns.json, dane GeoNames, CC BY 4.0).
   W każdym kraju najpierw największe miasta, potem mniejsze, rozłożone po całej mapie. */
const TOWNS = require('./finder-towns.json');
const PART = 15; // tyle miejscowości w jednej części
const partsOf = (c) => Math.ceil((TOWNS[c] || []).length / PART);
const townsOf = (c, part) => (TOWNS[c] || []).slice((part - 1) * PART, part * PART);
const TL = { PL: ['pl'], DE: ['de'], AT: ['de'], LI: ['de'], CH: ['de', 'fr', 'it'], FR: ['fr'], MC: ['fr'], LU: ['fr', 'de'], BE: ['nl', 'fr'], NL: ['nl'], IT: ['it'], SM: ['it'], ES: ['es'], AD: ['es'], PT: ['pt'], CZ: ['cs'], SK: ['sk'], HU: ['hu'], RO: ['ro'], MD: ['ro'], SE: ['sv'], NO: ['no'], DK: ['da'], FI: ['fi'], HR: ['hr'], BA: ['hr'], RS: ['sr'], ME: ['sr'], SI: ['sl'], GR: ['el'], CY: ['el'], BG: ['bg'], MK: ['mk'], UA: ['uk'], LT: ['lt'], LV: ['lv'], EE: ['et'], TR: ['tr'], AL: ['sq'], XK: ['sq'], IS: ['is'] };
/* [hurt opakowań, hurt gastronomiczny, hurt cukierniczy i piekarniczy] */
const W = {
  pl: [['hurtownia opakowań', 'opakowania jednorazowe hurt', 'hurtownia opakowań gastronomicznych', 'opakowania i chemia hurtownia'], ['hurtownia gastronomiczna', 'zaopatrzenie gastronomii hurt', 'artykuły jednorazowe dla gastronomii'], ['hurtownia cukiernicza', 'zaopatrzenie piekarni i cukierni']],
  de: [['Verpackungsgroßhandel', 'Einwegverpackungen Großhandel', 'Serviceverpackungen Großhandel', 'Verpackung und Hygiene Fachgroßhandel', 'Papier- und Verpackungsgroßhandel', 'Einweggeschirr Großhandel', 'To-go-Verpackungen Großhandel', 'Papiergroßhandel', 'Verpackungsmaterial Großhandel'], ['Gastronomiebedarf Großhandel', 'Gastro Großhandel Zustellung', 'Imbissbedarf Großhandel', 'Hotel- und Gaststättenbedarf Großhandel', 'Pizzeria Großhandel Lieferant'], ['Bäckereibedarf Großhandel', 'Konditoreibedarf Großhandel', 'Bäko Bäckereieinkauf', 'Tortenkartons Tortenunterlagen Großhandel']],
  fr: [['grossiste emballage alimentaire', 'grossiste emballages jetables', 'distributeur emballage et hygiène', 'grossiste vaisselle jetable', 'fournisseur emballage métiers de bouche'], ['grossiste restauration CHR', 'fournisseur restauration rapide', 'grossiste alimentaire professionnels'], ['grossiste boulangerie pâtisserie', 'fournitures boulangerie pâtisserie emballage']],
  it: [['ingrosso imballaggi alimentari', 'ingrosso monouso', 'forniture imballaggi e detergenza', 'ingrosso carta e packaging alimentare', 'articoli monouso per ristorazione ingrosso'], ['forniture per ristorazione ingrosso', 'grossista ho.re.ca.', 'forniture pizzerie ingrosso'], ['forniture pasticceria ingrosso', 'forniture panifici e pasticcerie']],
  es: [['mayorista envases alimentarios', 'distribuidor envases desechables', 'mayorista embalaje alimentario', 'productos de un solo uso hostelería mayorista', 'envases y limpieza distribuidor'], ['mayorista hostelería', 'distribuidor horeca', 'suministros para restauración mayorista'], ['mayorista pastelería y panadería', 'suministros para pastelerías envases']],
  pt: [['grossista embalagens alimentares', 'distribuidor embalagens descartáveis', 'embalagens e higiene grossista', 'descartáveis para restauração'], ['grossista horeca', 'distribuidor para restauração'], ['produtos para pastelaria e panificação grossista', 'embalagens para pastelaria']],
  nl: [['groothandel verpakkingen', 'groothandel disposables', 'horeca verpakkingen groothandel', 'verpakkingen en hygiëne groothandel', 'foodverpakkingen leverancier'], ['horecagroothandel', 'groothandel cafetaria snackbar', 'horeca groothandel bezorging'], ['groothandel bakkerijbenodigdheden', 'bakkerij groothandel grondstoffen verpakking']],
  cs: [['velkoobchod obaly', 'jednorázové obaly velkoobchod', 'gastro obaly velkoobchod', 'obaly a hygiena velkoobchod', 'papírové obaly pro gastronomii'], ['gastro velkoobchod', 'velkoobchod pro gastronomii', 'potřeby pro restaurace velkoobchod'], ['cukrářské potřeby velkoobchod', 'pekařské a cukrářské suroviny velkoobchod']],
  sk: [['veľkoobchod obaly', 'jednorazové obaly veľkoobchod', 'gastro obaly veľkoobchod', 'obaly a hygiena veľkoobchod'], ['gastro veľkoobchod', 'veľkoobchod pre gastronómiu'], ['cukrárske potreby veľkoobchod', 'pekárske a cukrárske suroviny veľkoobchod']],
  hu: [['csomagolóanyag nagykereskedés', 'élelmiszer csomagolás nagyker', 'eldobható csomagolás vendéglátás nagyker', 'csomagolóanyag és higiénia nagykereskedés'], ['vendéglátóipari nagykereskedés', 'horeca nagyker', 'gasztro nagykereskedés'], ['cukrászati nagykereskedés', 'sütőipari és cukrászati alapanyag nagyker']],
  ro: [['ambalaje alimentare en-gros', 'distribuitor ambalaje de unică folosință', 'ambalaje horeca en-gros', 'ambalaje și curățenie distribuitor'], ['distribuitor horeca', 'furnizor restaurante en-gros'], ['materii prime cofetărie patiserie distribuitor', 'ambalaje cofetărie patiserie']],
  sv: [['grossist förpackningar', 'engångsartiklar grossist', 'förpackningar och hygien grossist', 'take away förpackningar grossist'], ['restauranggrossist', 'grossist storkök restaurang', 'pizzeria grossist'], ['bagerigrossist', 'konditori och bageri grossist']],
  no: [['emballasje grossist', 'engangsartikler grossist', 'emballasje og hygiene grossist', 'take away emballasje leverandør'], ['storhusholdning grossist', 'grossist restaurant serveringsmarked'], ['bakeri og konditori grossist', 'konditoriutstyr emballasje grossist']],
  da: [['emballage grossist', 'engangsservice grossist', 'fødevareemballage engros', 'emballage og rengøring grossist', 'take away emballage engros'], ['foodservice grossist', 'restaurant grossist engros', 'pizzeria grossist'], ['bagerigrossist', 'konditori bageri engros']],
  fi: [['pakkaustukku', 'kertakäyttöastiat tukku', 'elintarvikepakkaukset tukku', 'pakkaukset ja hygienia tukku'], ['ravintolatukku', 'suurkeittiötukku', 'horeca-tukku'], ['leipomotukku', 'konditoria- ja leipomotarvikkeet tukku']],
  hr: [['veleprodaja ambalaže', 'jednokratna ambalaža veleprodaja', 'ambalaža za hranu veleprodaja', 'ambalaža i higijena veleprodaja'], ['veleprodaja za ugostiteljstvo', 'horeca veleprodaja', 'opskrba ugostitelja'], ['slastičarski i pekarski repromaterijal veleprodaja', 'ambalaža za slastičarne']],
  sr: [['veleprodaja ambalaže', 'jednokratna ambalaža veleprodaja', 'ambalaža za hranu veleprodaja', 'ambalaža i higijena veleprodaja'], ['veleprodaja za ugostiteljstvo', 'horeca veleprodaja', 'snabdevanje restorana'], ['poslastičarski i pekarski repromaterijal veleprodaja', 'ambalaža za poslastičarnice']],
  sl: [['veleprodaja embalaže', 'embalaža za enkratno uporabo veleprodaja', 'embalaža za živila veleprodaja'], ['veleprodaja za gostinstvo', 'horeca veleprodaja', 'oskrba gostinstva'], ['slaščičarske in pekarske surovine veleprodaja', 'embalaža za slaščičarne']],
  el: [['χονδρική είδη συσκευασίας', 'είδη συσκευασίας τροφίμων χονδρική', 'αναλώσιμα εστίασης χονδρική', 'είδη συσκευασίας και καθαρισμού'], ['χονδρική horeca', 'προμήθειες εστίασης χονδρική'], ['είδη ζαχαροπλαστικής χονδρική', 'πρώτες ύλες αρτοποιίας ζαχαροπλαστικής']],
  bg: [['опаковки на едро', 'опаковки за еднократна употреба на едро', 'хранителни опаковки на едро', 'опаковки и хигиена на едро'], ['хорека доставчик на едро', 'доставки за ресторанти на едро'], ['сладкарски суровини на едро', 'опаковки за сладкарници на едро']],
  mk: [['амбалажа на големо', 'амбалажа за еднократна употреба', 'амбалажа за храна големопродажба'], ['хорека големопродажба', 'снабдување ресторани на големо'], ['слаткарски и пекарски суровини на големо']],
  uk: [['упаковка оптом', 'одноразова упаковка оптом', 'упаковка для їжі оптом', 'одноразовий посуд оптом', 'пакувальні матеріали та гігієна оптом'], ['постачальник для HoReCa оптом', 'товари для ресторанів оптом'], ['кондитерська упаковка оптом', 'сировина для пекарень і кондитерських оптом']],
  lt: [['pakuotės didmena', 'vienkartinės pakuotės didmena', 'maisto pakuotės didmeninė prekyba', 'pakuotės ir higiena didmena'], ['horeca didmena', 'prekės restoranams didmena'], ['konditerijos žaliavos didmena', 'pakuotės konditerijai']],
  lv: [['iepakojums vairumtirdzniecība', 'vienreizlietojamais iepakojums vairumtirdzniecība', 'pārtikas iepakojums vairumā', 'iepakojums un higiēna vairumtirdzniecība'], ['horeca vairumtirdzniecība', 'preces restorāniem vairumā'], ['konditorejas izejvielas vairumtirdzniecība', 'iepakojums konditorejām']],
  et: [['pakendid hulgimüük', 'ühekordsed nõud hulgimüük', 'toidupakendid hulgi', 'pakendid ja hügieen hulgimüük'], ['horeca hulgimüük', 'toitlustuse hulgimüük'], ['pagari- ja kondiitritarbed hulgimüük', 'kondiitripakendid']],
  tr: [['gıda ambalaj toptan', 'tek kullanımlık ambalaj toptan', 'ambalaj ve temizlik toptan', 'karton ambalaj toptancısı'], ['horeca toptancı', 'restoran malzemeleri toptan'], ['pastane malzemeleri toptan', 'pastane ambalaj toptan']],
  sq: [['ambalazhe me shumicë', 'ambalazhe ushqimore me shumicë', 'ambalazhe njëpërdorimshe'], ['furnizues horeca me shumicë', 'furnizim restorantesh me shumicë'], ['lëndë e parë pastiçeri me shumicë']],
  is: [['umbúðir heildsala', 'einnota umbúðir heildsala', 'matvælaumbúðir'], ['heildsala veitingahús', 'stóreldhús heildsala'], ['bakarí heildsala umbúðir']],
  en: [['food packaging wholesaler', 'disposable packaging wholesale', 'catering disposables wholesale', 'packaging and hygiene supplies distributor', 'takeaway packaging supplier'], ['catering supplies wholesaler', 'foodservice distributor', 'pizza and fast food wholesaler'], ['bakery supplies wholesaler', 'cake boxes and boards wholesale']],
};
const CAT = [['hurtownia_opakowan', 'sklep_internetowy', 'importer'], ['hurtownia_gastro', 'hurtownia_spozywcza'], ['hurtownia_cukiernicza']];
/** Hasła hurtowe w językach kraju; only = wybrane rodzaje firm (puste: wszystkie trzy grupy). Na przemian z grup, od najogólniejszych.
   Hurtownie opakowań często opisują się jako zaopatrzenie piekarni lub gastronomii (np. Bäckereibedarf), więc dostają też te hasła. */
function wordsOf(c, only = []) {
  const g = [0, 1, 2].filter((i) => !only.length || CAT[i].some((k) => only.includes(k))); const out = [];
  for (const l of TL[c] || ['en']) {
    for (let n = 0; n < 10; n++) for (const i of g) { const x = (W[l] || W.en)[i][n]; if (x && !out.includes(x)) out.push(x); }
    if (g.includes(0)) for (const i of [2, 1]) if (!g.includes(i)) for (const x of (W[l] || W.en)[i].slice(0, 2)) if (!out.includes(x)) out.push(x);
  }
  return out;
}
/** Dwa hasła do łączenia z miejscowościami: opakowania i zaopatrzenie piekarni albo gastronomii */
function townWords(c, only = []) {
  const l = wordsOf(c, only); if (l.length < 2) return l; const g = W[(TL[c] || ['en'])[0]] || W.en; const at = (x) => g.findIndex((y) => y.includes(x));
  return [l[0], l.find((x) => at(x) === 2 && at(l[0]) !== 2) || l.find((x) => at(x) >= 0 && at(x) !== at(l[0])) || l[1]];
}
/* Katalogi firm: nie są klientami, ale ich strony dla miejscowości wymieniają lokalne hurtownie */
const DIRS = /(^|\.)(11880|gelbeseiten|dasoertliche|dastelefonbuch|goyellow|meinestadt|branchenbuch[a-z-]*|cylex[a-z-]*|wlw|europages|kompass|lieferanten|firmenwissen|northdata|yumda|dnb|herold|firmenabc|local|search|pagesjaunes|societe|paginegialle|paginasamarillas|pai|paginasamarelas|goudengids|pagesdor|telefoonboek|firmy|zivefirmy|zlatestranky|azet|aranyoldalak|listafirme|paginiaurii|hitta|eniro|allabolag|gulesider|proff|krak|degulesider|fonecta|finder|panoramafirm|pkt|aleo|yell|thomsonlocal|goldenpages|xo|vrisko|zlatnestrane|bizi|rekvizitai|visalietuva|1188|firmas|teatmik|rusprofile|yellowpages|hotfrog|infobel|tupalo)\.[a-z.]{2,7}$/i;
module.exports = { townWords, DIRS, TOWNS, PART, partsOf, townsOf, wordsOf, TL, W };

'use strict';
/* Sieci handlowe (dyskonty, markety, drogerie, sklepy z artykułami do domu), które sprzedają jednorazowe talerzyki, i ich dostawcy.
   Lista sieci to punkt startowy: działalność w kraju i ofertę trzeba sprawdzić. */
const CHAINS = {
  PL: ['Biedronka', 'Dealz', 'Rossmann', 'Auchan', 'Carrefour', 'Lidl', 'Kaufland', 'Netto', 'Dino', 'Action', 'Pepco', 'TEDi', 'Hebe', 'Polomarket', 'Stokrotka', 'Selgros', 'Makro', 'Eurocash'],
  DE: ['Rossmann', 'dm', 'Müller', 'Action', 'TEDi', 'Woolworth', 'Mäc-Geiz', 'Thomas Philipps', 'Aldi', 'Lidl', 'Penny', 'Netto', 'Norma', 'Kaufland', 'Edeka', 'Rewe', 'Globus', 'Metro', 'Selgros', 'tedox', 'Jawoll'],
  AT: ['Spar', 'Billa', 'Hofer', 'Lidl', 'Penny', 'Müller', 'dm', 'Bipa', 'Action', 'TEDi', 'Metro'], CH: ['Migros', 'Coop', 'Denner', 'Aldi Suisse', 'Lidl', 'Volg', 'Landi', 'Otto’s', 'Action'],
  FR: ['Auchan', 'Carrefour', 'E.Leclerc', 'Intermarché', 'Coopérative U', 'Lidl', 'Aldi', 'Action', 'GiFi', 'La Foir’Fouille', 'Centrakor', 'Stokomani', 'Noz', 'B&M', 'Monoprix', 'Metro'],
  IT: ['Conad', 'Coop', 'Esselunga', 'Carrefour', 'Eurospin', 'Lidl', 'MD', 'Aldi', 'Pam', 'Acqua & Sapone', 'Tigotà', 'Risparmio Casa', 'Action', 'Metro'], ES: ['Mercadona', 'Carrefour', 'Alcampo', 'Lidl', 'Aldi', 'Dia', 'Eroski', 'Consum', 'Action', 'Primaprix', 'Makro'],
  PT: ['Continente', 'Pingo Doce', 'Auchan', 'Lidl', 'Intermarché', 'Mercadona', 'Minipreço', 'Makro'], NL: ['Albert Heijn', 'Jumbo', 'Action', 'HEMA', 'Kruidvat', 'Etos', 'Wibra', 'Zeeman', 'Lidl', 'Aldi', 'Plus', 'Makro', 'Sligro'], BE: ['Colruyt', 'Delhaize', 'Carrefour', 'Action', 'Aldi', 'Lidl', 'Kruidvat', 'Wibra', 'HEMA', 'AVA'],
  CZ: ['Albert', 'Kaufland', 'Lidl', 'Penny', 'Billa', 'Tesco', 'Globus', 'Teta', 'Rossmann', 'dm', 'Action', 'Pepco', 'TEDi', 'Makro'], SK: ['Tesco', 'Kaufland', 'Lidl', 'Billa', 'Coop Jednota', 'Teta', 'dm', 'Action', 'Pepco', 'TEDi', 'Metro'], HU: ['Tesco', 'Spar', 'Auchan', 'Lidl', 'Aldi', 'Penny', 'CBA', 'Coop', 'Rossmann', 'dm', 'Müller', 'Pepco', 'TEDi', 'Metro'],
  RO: ['Kaufland', 'Lidl', 'Carrefour', 'Auchan', 'Mega Image', 'Profi', 'Penny', 'Pepco', 'Jysk', 'Selgros', 'Metro'], BG: ['Kaufland', 'Lidl', 'Billa', 'Fantastico', 'T Market', 'Metro', 'Pepco', 'dm'], HR: ['Konzum', 'Spar', 'Kaufland', 'Lidl', 'Plodine', 'Studenac', 'dm', 'Müller', 'Bipa', 'Pepco', 'TEDi', 'Metro'], SI: ['Mercator', 'Spar', 'Hofer', 'Lidl', 'Tuš', 'dm', 'Müller', 'Pepco', 'TEDi'],
  RS: ['Maxi', 'Mercator', 'Lidl', 'Univerexport', 'dm', 'Lilly', 'Pepco', 'Metro'], GR: ['Sklavenitis', 'AB Vassilopoulos', 'Masoutis', 'Lidl', 'My Market', 'Metro Cash & Carry', 'Jumbo'], SE: ['ICA', 'Coop', 'Axfood', 'Lidl', 'City Gross', 'Dollarstore', 'ÖoB', 'Rusta', 'Normal'], NO: ['Rema 1000', 'Kiwi', 'Coop', 'Europris', 'Nille', 'Rusta', 'Normal'], DK: ['Salling Group', 'Netto', 'Rema 1000', 'Coop', 'Lidl', 'Normal', 'Søstrene Grene', 'Harald Nyborg'], FI: ['S-ryhmä', 'Kesko', 'Lidl', 'Tokmanni', 'Rusta', 'Normal'],
  GB: ['Tesco', 'Sainsbury’s', 'Asda', 'Morrisons', 'Aldi', 'Lidl', 'B&M', 'Home Bargains', 'Poundland', 'The Range', 'Boots', 'Booker', 'Costco'], IE: ['Dunnes Stores', 'SuperValu', 'Tesco', 'Lidl', 'Aldi', 'Dealz', 'Mr Price', 'Musgrave'], LT: ['Maxima', 'Iki', 'Rimi', 'Lidl', 'Norfa', 'Pepco'], LV: ['Maxima', 'Rimi', 'Lidl', 'Mego', 'Pepco', 'Drogas'], EE: ['Selver', 'Rimi', 'Maxima', 'Coop', 'Prisma', 'Lidl', 'Pepco'], UA: ['ATB', 'Silpo', 'Novus', 'Auchan', 'Metro', 'Varus', 'EVA'],
  TR: ['BİM', 'A101', 'Şok', 'Migros', 'CarrefourSA', 'Metro'], US: ['Walmart', 'Target', 'Dollar Tree', 'Dollar General', 'Family Dollar', 'Five Below', 'Costco', 'Sam’s Club', 'Kroger', 'Walgreens', 'CVS', 'Party City'], CA: ['Dollarama', 'Walmart', 'Loblaws', 'Costco', 'Dollar Tree', 'Giant Tiger'],
};
const Q = { // [sieci, dostawcy sieci]
  pl: [['zostań dostawcą sieć handlowa', 'dział zakupów sieć marketów artykuły jednorazowe'], ['dostawca sieci handlowych artykuły jednorazowe', 'marka własna talerze papierowe producent dystrybutor']],
  de: [['Lieferant werden Handelskette', 'Discounter Zentrale Einkauf Non-Food', 'Sonderpostenmarkt Kette Filialen'], ['Lieferant Lebensmitteleinzelhandel Serviceverpackungen', 'Papierwaren Konsumgüter Großhandel Private Label', 'Haushaltswaren Lieferant Discounter Pappteller']],
  fr: [['devenir fournisseur enseigne', 'enseigne discount centrale d’achat non alimentaire'], ['fournisseur grande distribution vaisselle jetable', 'marque de distributeur assiettes carton fournisseur']], it: [['diventa fornitore catena supermercati', 'catena discount ufficio acquisti'], ['fornitore GDO monouso', 'private label piatti carta GDO']],
  es: [['ser proveedor cadena supermercados', 'cadena descuento departamento de compras'], ['proveedor gran distribución desechables', 'marca blanca platos papel distribuidor']], nl: [['leverancier worden winkelketen', 'discounter hoofdkantoor inkoop'], ['leverancier retail wegwerpservies', 'private label papieren borden leverancier']],
  cs: [['staňte se dodavatelem řetězec', 'diskontní řetězec nákup nepotravinářské zboží'], ['dodavatel pro obchodní řetězce jednorázové nádobí', 'privátní značka papírové talíře']], en: [['become a supplier retail chain', 'discount retailer buying department'], ['supplier to supermarkets disposable tableware', 'private label paper plates supplier']],
};
/* Firmy, z którymi Polkrys już handluje: podane przez handlowca, sprawdzone na stronach firm. dom = pomijana w wynikach */
const PARTNERS = { pk: [
  { name: 'igefa (cała grupa, także Henry Kruse)', country: 'DE', dom: 'igefa.de', about: 'ogólnokrajowa grupa hurtowni z regionalnymi firmami: higiena, czystość, gastronomia i hotele, opakowania jednorazowe' },
  { name: 'Doppelpack', country: 'DE', city: 'Berlin', dom: 'doppel-pack.de', about: 'hurtownia gastronomiczna z kilkoma marketami: opakowania, higiena, żywność' },
  { name: 'Comcoplast', country: 'DE', dom: 'comcoplast.com', about: 'zaopatruje sieci spożywcze w opakowania: torby, woreczki, folie, tacki; dostawca sieci handlowych' },
  { name: 'HEKU', country: 'DE', city: 'Visselhövede', dom: 'heku-produkte.de', about: 'artykuły papierowe i gospodarstwa domowego dla małych i dużych sieci, także marki własne; dostawca sieci handlowych' },
  { name: 'Ronald Modler Farben + Verpackungen', country: 'DE', city: 'Magdeburg', dom: '', about: 'głównie farby, a tacki i opakowania sprzedaje dodatkowo i nie pisze o tym na stronie; widać to po nazwie sklepu na eBayu' },
  { name: 'KTC Körner Trading Consulting', country: 'DE', city: 'Gelsenkirchen', dom: '', about: 'importuje z Chin artykuły jednorazowe i zaopatruje sieci, także pod ich markami; importer i dostawca sieci handlowych' },
  { name: 'Vivaplast', country: 'DE', dom: 'vivaplast.de', about: 'opakowania i artykuły jednorazowe: torby, kubki, folie, sztućce, talerzyki papierowe' },
  { name: 'DEKOS R', country: 'CZ', city: 'Říčany', dom: 'shop-obaly.cz', about: 'hurtownia opakowań z dużym sklepem internetowym: opakowania gastronomiczne, naczynia jednorazowe, kubki, torby, folie, higiena' },
  { name: 'Aluplast', country: 'FR', dom: 'aluplast.fr', about: 'dystrybutor i producent opakowań i naczyń (aluminium, karton, trzcina, drewno) dla hurtowni' },
  { name: 'Firstpack', country: 'FR', dom: 'firstpack.fr', about: 'opakowania i naczynia jednorazowe dla gastronomii, duży sklep internetowy, marka Packnwood', more: ['packnwood.com'] },
] };
const only = (l) => l.length > 0 && l.every((x) => x === 'siec_handlowa' || x === 'dostawca_sieci');
const on = (l) => l.includes('siec_handlowa') || l.includes('dostawca_sieci');
const queriesOf = (langs, l) => [...new Set(langs.flatMap((x) => { const q = Q[x] || Q.en; return [...(!l.length || l.includes('siec_handlowa') ? q[0] : []), ...(!l.length || l.includes('dostawca_sieci') ? q[1] : [])]; }))];
const IS = 'Sieć handlowa (siec_handlowa) = dyskont, market, drogeria albo sieć z artykułami do domu, która ma w sklepach jednorazowe talerzyki lub może je mieć (np. Auchan, Rossmann, Dealz). Dostawca sieci (dostawca_sieci) = firma, która zaopatruje sieci w opakowania i artykuły jednorazowe, także pod marką własną sieci.';
/** sekcja promptu dla Claude */
function section(cs, l, cName, langs) {
  const c = cs.filter((x) => CHAINS[x]); const chain = !l.length || l.includes('siec_handlowa'); const sup = !l.length || l.includes('dostawca_sieci'); if (l.length && !chain && !sup) return '';
  return ['## Sieci handlowe i ich dostawcy', IS, chain && c.length && `- **Sieci na start** (sprawdź, czy działają w kraju, i dopisz brakujące, także regionalne): ${c.map((x) => `${cName(x)}: ${CHAINS[x].join(', ')}`).join('; ')}`,
    `- **Hasła:** ${queriesOf(langs, l).slice(0, 14).map((x) => `„${x}”`).join(', ')}`,
    chain && '- Przy sieci zapisz centralę w danym kraju, nie pojedynczy sklep. Szukaj strony dla dostawców („zostań dostawcą”) i kontaktu do działu zakupów artykułów niespożywczych lub jednorazowych. W `reason` napisz, czy widać talerzyki w ofercie.',
    sup && '- Dostawców sieci szukaj po tym, kto widnieje jako producent lub dystrybutor na jednorazowych naczyniach sprzedawanych w sieciach i w ich sklepach internetowych, oraz na targach marek własnych (np. PLMA) i artykułów gospodarstwa domowego (np. Ambiente).',
    !l.length && '- To dodatek do hurtowni: przeznacz na sieci i ich dostawców najwyżej jedną czwartą listy.'].filter(Boolean).join('\n');
}
module.exports = { CHAINS, PARTNERS, only, on, queriesOf, section, IS };

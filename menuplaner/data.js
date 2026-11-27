/* Feste Daten: Wochenrhythmus, Abteilungen, Beispielrezepte */

// Mahlzeiten pro Woche. day: 0 = Montag … 6 = Sonntag
// trip: in welchem Einkauf die Zutaten landen ("mo" = Montag, "fr" = Freitag)
const SLOTS = [
  { id: 'mo-m', day: 0, meal: 'Mittag', trip: 'mo' },
  { id: 'mo-a', day: 0, meal: 'Abend', trip: 'mo' },
  { id: 'di-m', day: 1, meal: 'Mittag', trip: 'mo', adultsOnly: true, defaultLeftover: 'mo-a' },
  { id: 'di-a', day: 1, meal: 'Abend', trip: 'mo', stress: true },
  { id: 'mi-a', day: 2, meal: 'Abend', trip: 'mo', stress: true },
  { id: 'do-m', day: 3, meal: 'Mittag', trip: 'mo' },
  { id: 'do-a', day: 3, meal: 'Abend', trip: 'mo' },
  { id: 'fr-m', day: 4, meal: 'Mittag', trip: 'fr', defaultLeftover: 'do-a' },
  { id: 'fr-a', day: 4, meal: 'Abend', trip: 'fr' },
  { id: 'sa-m', day: 5, meal: 'Mittag', trip: 'fr' },
  { id: 'sa-a', day: 5, meal: 'Abend', trip: 'fr' },
  { id: 'so-m', day: 6, meal: 'Mittag', trip: 'fr' },
  { id: 'so-a', day: 6, meal: 'Abend', trip: 'fr' },
];

const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const DAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

const DAY_INFO = [
  'Betreuung zu Hause',
  'Beide arbeiten – schnell oder Reste',
  'Beide arbeiten – schnell oder Reste',
  'Betreuung zu Hause',
  'Betreuung zu Hause',
  'Wochenende',
  'Wochenende',
];

const TRIPS = {
  mo: { label: 'Montag', range: 'Mo–Do' },
  fr: { label: 'Freitag', range: 'Fr–So' },
};

// Abteilungen in ungefährer Laufreihenfolge im Migros
const DEPTS = [
  { id: 'gemuese', name: 'Früchte & Gemüse' },
  { id: 'brot', name: 'Brot & Backwaren' },
  { id: 'fleisch', name: 'Fleisch & Fisch' },
  { id: 'milch', name: 'Milch, Käse & Eier' },
  { id: 'kuehl', name: 'Kühlregal' },
  { id: 'vorrat', name: 'Teigwaren, Reis & Konserven' },
  { id: 'backen', name: 'Backen & Frühstück' },
  { id: 'tk', name: 'Tiefkühl' },
  { id: 'getraenke', name: 'Getränke' },
  { id: 'haushalt', name: 'Haushalt & Diverses' },
  { id: 'basis', name: 'Grundvorrat – zu Hause prüfen' },
];

// Stichworte, um eine Zutat automatisch einer Abteilung zuzuordnen.
// Reihenfolge zählt: der erste Treffer gewinnt.
const DEPT_KEYWORDS = [
  ['tk', ['tiefgekühlt', 'tiefkühl', 'tk-', 'glace']],
  ['basis', ['salz', 'pfeffer', 'muskat', 'paprika edel', 'paprikapulver', 'curry', 'öl', 'essig', 'bouillon', 'zucker', 'mehl', 'maizena', 'senf', 'oregano', 'thymian getrocknet', 'gewürz', 'bratbutter', 'tomatenpüree', 'honig']],
  ['fleisch', ['poulet', 'huhn', 'rind', 'kalb', 'schwein', 'hack', 'bratwurst', 'wurst', 'cervelat', 'speck', 'schinken', 'lachs', 'fisch', 'thon', 'crevett', 'geschnetzelt', 'plätzli', 'filet']],
  ['milch', ['milch', 'rahm', 'butter', 'käse', 'gruyère', 'gruyere', 'emmentaler', 'parmesan', 'sbrinz', 'mozzarella', 'joghurt', 'quark', 'mascarpone', 'ricotta', 'feta', 'appenzeller', 'tilsiter', 'raclette', 'vacherin', 'mostbröckli', 'ei', 'eier', 'crème fraîche', 'creme fraiche', 'saucenhalbrahm']],
  ['kuehl', ['rösti', 'blätterteig', 'kuchenteig', 'pizzateig', 'tofu', 'gnocchi', 'frische teigwaren', 'ravioli', 'spätzli', 'knöpfli']],
  ['brot', ['brot', 'zopf', 'brötli', 'toast', 'paniermehl', 'tortilla']],
  ['vorrat', ['hörnli', 'teigwaren', 'spaghetti', 'penne', 'nudeln', 'reis', 'risotto', 'polenta', 'couscous', 'bulgur', 'linsen', 'kichererbsen', 'bohnen aus', 'dose', 'pelati', 'passata', 'tomaten gehackt', 'kokosmilch', 'apfelmus', 'mayonnaise', 'ketchup', 'pesto', 'oliven', 'sauce', 'bratensauce', 'weisswein', 'wein']],
  ['backen', ['backpulver', 'hefe', 'vanille', 'schokolade', 'müesli', 'haferflocken', 'konfi']],
  ['gemuese', ['kartoffel', 'zwiebel', 'knoblauch', 'rüebli', 'karotte', 'zucchetti', 'zucchini', 'peperoni', 'tomate', 'gurke', 'salat', 'spinat', 'broccoli', 'blumenkohl', 'lauch', 'sellerie', 'kürbis', 'pilz', 'champignon', 'erbsen', 'bohnen', 'fenchel', 'kohl', 'randen', 'apfel', 'äpfel', 'birne', 'banane', 'zitrone', 'orange', 'beeren', 'trauben', 'petersilie', 'schnittlauch', 'basilikum', 'koriander', 'dill', 'kräuter', 'ingwer', 'avocado', 'mais', 'wirz', 'krautstiel', 'mangold', 'marroni', 'rosenkohl', 'chicorée', 'nüsslisalat', 'federkohl', 'pastinake', 'rucola', 'radiesli', 'spargel', 'aubergine', 'kefen', 'schalotte', 'rhabarber', 'zwetschge', 'aprikose', 'kirsche', 'erdbeere', 'himbeere', 'heidelbeere', 'quitte', 'mango', 'ananas', 'limette', 'kiwi', 'rande']],
  ['getraenke', ['wasser', 'saft', 'sirup', 'tee', 'kaffee']],
];

// Einheiten, die beim Erfassen erkannt werden
const UNITS = {
  'g': 'g', 'gr': 'g', 'gramm': 'g', 'kg': 'kg',
  'ml': 'ml', 'cl': 'cl', 'dl': 'dl', 'l': 'l', 'liter': 'l',
  'el': 'EL', 'esslöffel': 'EL', 'tl': 'TL', 'teelöffel': 'TL',
  'prise': 'Prise', 'prisen': 'Prise', 'msp': 'Msp', 'msp.': 'Msp',
  'stk': 'Stk', 'stk.': 'Stk', 'stück': 'Stk',
  'bund': 'Bund', 'zweig': 'Zweig', 'zweige': 'Zweig',
  'pack': 'Pack', 'packung': 'Pack', 'packungen': 'Pack', 'beutel': 'Beutel',
  'dose': 'Dose', 'dosen': 'Dose', 'glas': 'Glas', 'becher': 'Becher',
  'zehe': 'Zehe', 'zehen': 'Zehe', 'scheibe': 'Scheibe', 'scheiben': 'Scheibe',
  'handvoll': 'Handvoll', 'kopf': 'Kopf',
};

const TAG_SUGGESTIONS = ['vegi', 'Fleisch', 'Fisch', 'kinderfreundlich', 'Klassiker', 'Ofen', 'vorkochen', 'Gäste'];

// Beispielrezepte (eigene Formulierung)
const SAMPLE_RECIPES = [
  {
    id: 'r-aelpler',
    name: 'Älplermagronen mit Apfelmus',
    portions: 4,
    time: 40,
    tags: ['vegi', 'kinderfreundlich', 'Klassiker'],
    ingredients: `400 g Kartoffeln, festkochend
250 g Hörnli
2 Zwiebeln
1 EL Butter
2 dl Milch
1 dl Vollrahm
150 g Gruyère, gerieben
1 Prise Muskat
Salz
Pfeffer
500 g Apfelmus`,
    steps: `Kartoffeln schälen und in ca. 1,5 cm grosse Würfel schneiden.
Kartoffeln in Salzwasser ca. 5 Min. kochen, Hörnli dazugeben und weich kochen. Abtropfen.
Zwiebeln in Ringe schneiden und in der Butter goldbraun braten.
Milch und Rahm aufkochen, mit Muskat, Salz und Pfeffer würzen.
Hörnli, Kartoffeln, Milch und Käse lagenweise in eine Pfanne geben, kurz ziehen lassen.
Mit den Zwiebeln garnieren, Apfelmus dazu servieren.`,
  },
  {
    id: 'r-risotto',
    name: 'Gemüserisotto',
    portions: 4,
    time: 35,
    tags: ['vegi', 'kinderfreundlich'],
    ingredients: `1 Zwiebel
1 EL Olivenöl
300 g Risottoreis
1 l Gemüsebouillon
2 Rüebli
1 Zucchetti
150 g Erbsen, tiefgekühlt
50 g Parmesan, gerieben
1 EL Butter
Salz
Pfeffer`,
    steps: `Zwiebel fein hacken, Rüebli und Zucchetti in kleine Würfel schneiden.
Zwiebel im Öl andünsten, Reis dazugeben und kurz mitdünsten.
Bouillon nach und nach dazugiessen, unter gelegentlichem Rühren ca. 18 Min. köcheln lassen.
Nach 10 Min. Rüebli dazugeben, nach 14 Min. Zucchetti und Erbsen.
Parmesan und Butter unterrühren, abschmecken.`,
  },
  {
    id: 'r-roesti',
    name: 'Rösti mit Bratwurst und Broccoli',
    portions: 4,
    time: 30,
    tags: ['Fleisch', 'kinderfreundlich', 'Klassiker'],
    ingredients: `2 Pack Rösti (à 500 g)
4 Kalbsbratwürste
500 g Broccoli
2 EL Bratbutter
1 Zwiebel
1 Beutel Bratensauce
Salz`,
    steps: `Rösti in einer Bratpfanne mit 1 EL Bratbutter nach Packungsangabe goldbraun braten.
Bratwürste in der zweiten Pfanne mit der restlichen Bratbutter rundum ca. 10 Min. braten.
Zwiebel in Streifen schneiden, im Bratsatz andünsten, Bratensauce dazugeben.
Broccoli in Röschen teilen und ca. 6 Min. über Dampf garen, leicht salzen.`,
  },
  {
    id: 'r-lachs',
    name: 'Lachs aus dem Ofen mit Salzkartoffeln und Spinat',
    portions: 4,
    time: 35,
    tags: ['Fisch', 'Ofen'],
    ingredients: `500 g Lachsfilet
1 Zitrone
800 g Kartoffeln, festkochend
500 g Blattspinat
1 Knoblauchzehe
2 EL Olivenöl
Salz
Pfeffer`,
    steps: `Ofen auf 180 °C vorheizen.
Kartoffeln schälen, halbieren und in Salzwasser ca. 20 Min. weich kochen.
Lachs in eine Form legen, mit 1 EL Öl beträufeln, salzen, pfeffern, Zitronenscheiben darauflegen. Ca. 15 Min. im Ofen garen.
Knoblauch hacken, im restlichen Öl andünsten, Spinat dazugeben und zusammenfallen lassen. Würzen.`,
  },
  {
    id: 'r-stroganoff',
    name: 'Poulet-Stroganoff mit Reis',
    portions: 4,
    time: 30,
    tags: ['Fleisch', 'kinderfreundlich'],
    ingredients: `500 g Poulet-Geschnetzeltes
300 g Reis
1 Zwiebel
250 g Champignons
1 Peperoni, rot
1 EL Öl
1 EL Paprika edelsüss
1 EL Tomatenpüree
2 dl Saucenhalbrahm
1 dl Gemüsebouillon
Salz
Pfeffer`,
    steps: `Reis nach Packungsangabe kochen.
Zwiebel hacken, Champignons in Scheiben, Peperoni in Streifen schneiden.
Poulet im Öl portionenweise kurz anbraten, herausnehmen, würzen.
Zwiebel, Champignons und Peperoni andünsten. Paprika und Tomatenpüree kurz mitdünsten.
Bouillon und Rahm dazugiessen, aufkochen. Poulet wieder dazugeben und nur noch heiss werden lassen.`,
  },
];

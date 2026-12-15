// Taux de prise : marge calculée à partir des montants de la caisse (MONTANT HT, ventes hors menu).
// Exemples de décembre (Thillois PROD) : Expresso 1 338,73 ; Mojito Original 271,33 ; Sex on the Beach 406,38 ; Vittel 1L 408,51.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.take-rate-cash-'));
const transpile = (name, patch = (text) => text) => {
  const sourcePath = join(root, 'src', 'utils', `${name}.ts`);
  const { outputText } = ts.transpileModule(readFileSync(sourcePath, 'utf8'), {
    fileName: sourcePath,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
  });
  writeFileSync(join(tempDir, `${name}.mjs`), patch(outputText), 'utf8');
};
const load = (name) => import(pathToFileURL(join(tempDir, `${name}.mjs`)).href);

const HEADER = 'NUM_GROUPE,CATEGORIE,PRODUIT_PARENT,NUM_PLU,LIBELLE,QUANTITE_OFFERT,PRIX_PLU,NOMBRE,COMPTE_SEUL,MONTANT,COMPTE_MENU,NOMBRE_SPE,POURCENTAGE_SPE,%_DE_CATEGORIE,%_TOTAL,#/1000';
const line = (label, price, nb, alone, amount, menu, parent = '') =>
  `1,Categorie,${parent},1,${label},"0,","${price}","${nb},","${alone},","${amount}","${menu},","0,",0,"1","1","1"`;
const CSV = [
  HEADER,
  line('Expresso', '2', 791, 791, '1520,655', 0),
  line('Expresso', '0', 363, 363, '0', 0, 'Menu Coup De Coeur'),
  line('Mojito Original', '7,08', 48, 48, '331,808', 0),
  line('Sex on the Beach', '7,08', 72, 72, '496,383', 0),
  line('Vittel 1L', '4,73', 107, 107, '491,973', 0),
  line('Vittel 50cl', '3,82', 106, 78, '277,845', 28),
  line('Dessert maison', '5', 10, 10, '50', 0),
].join('\r\n');

try {
  transpile('takeRateResultsModel');
  const rep = (text) => text.replace("'./takeRateResultsModel'", "'./takeRateResultsModel.mjs'");
  transpile('takeRateSalesParser', rep);
  transpile('takeRateCashControl');
  const parser = await load('takeRateSalesParser');
  const results = await load('takeRateResultsModel');
  const control = await load('takeRateCashControl');

  // Colonnes de caisse : montant, ventes hors menu, prix. Les lignes à prix 0 sont comprises dans un menu ou une formule.
  const rows = parser.buildTakeRateImportRows(CSV);
  const expresso = rows.find(row => row.label === 'Expresso');
  assert.equal(expresso.quantity, 1154, 'toutes les ventes restent comptées');
  assert.equal(expresso.aloneSales, 791, 'la ligne à 0 € n’est pas hors menu');
  assert.equal(Math.round(expresso.amount * 1000) / 1000, 1520.655);
  assert.deepEqual(expresso.prices, [2]);
  assert.equal(rows.find(row => row.label === 'Vittel 50cl').aloneSales, 78);
  assert.equal(parser.buildTakeRateSalesMap(CSV).get('expresso'), 1154, 'les ventes du taux de prise ne changent pas');

  // Sans colonnes de montant : aucune donnée de caisse.
  const plain = 'LIBELLE,NOMBRE\nExpresso,100\n';
  assert.equal(parser.buildTakeRateImportRows(plain)[0].hasCash, false);
  assert.equal(parser.buildTakeRateCashMap(plain).size, 0);
  assert.equal(parser.sumTakeRateCashAmount(plain), null);
  assert.equal(parser.sumTakeRateCashAmount(CSV), 3168.66);

  const productRows = [
    { id: 'e', label: 'Expresso', family: 'Cafèterie', costHt: '0,23', sellPriceHt: '2,20', marginSource: 'auto', linkedImports: ['Expresso'] },
    { id: 'm', label: 'Mojito original (14cl)', family: 'Cocktail alcool', costHt: '1,26', sellPriceHt: '8,90', marginSource: 'auto', linkedImports: ['Mojito Original'] },
    { id: 's', label: 'Sex on the beach (18cl)', family: 'Cocktail alcool', costHt: '1,25', sellPriceHt: '8,90', marginSource: 'auto', linkedImports: ['Sex on the Beach'] },
    { id: 'v', label: 'Vittel (1L)', family: 'Eau', costHt: '0,78', sellPriceHt: '5,90', marginSource: 'auto', linkedImports: ['Vittel 1L'] },
    { id: 'v5', label: 'Vittel (50cl)', family: 'Eau', costHt: '0,62', sellPriceHt: '4,90', marginSource: 'auto', linkedImports: ['Vittel 50cl'] },
  ];
  const run = (overrides = {}) => results.buildTakeRateResultRows({
    rows: productRows,
    salesByImport: parser.buildTakeRateSalesMap(CSV),
    cashByImport: parser.buildTakeRateCashMap(CSV),
    monthCovers: 5989,
    familyFilter: 'all',
    search: '',
    sortBy: 'sales',
    ...overrides,
  });
  const byId = (list, id) => list.find(row => row.id === id);
  const cash = run();

  // Marge € HT = MONTANT − coût × ventes hors menu.
  assert.equal(byId(cash, 'e').marginTotal, 1338.73);
  assert.equal(byId(cash, 'm').marginTotal, 271.33);
  assert.equal(byId(cash, 's').marginTotal, 406.38);
  assert.equal(byId(cash, 'v').marginTotal, 408.51);
  assert.equal(byId(cash, 'e').marginMode, 'caisse');

  // Ventes en menu : dans les ventes et le taux de prise, « dont X en menu », sans marge.
  assert.equal(byId(cash, 'e').sales, 1154);
  assert.equal(byId(cash, 'e').aloneSales, 791);
  assert.equal(byId(cash, 'e').inMenu, 363);
  assert.equal(Math.round(byId(cash, 'e').takeRate * 100) / 100, Math.round((1154 / 5989) * 10000) / 100);
  const vittel50 = byId(cash, 'v5');
  assert.equal(vittel50.sales, 106);
  assert.equal(vittel50.inMenu, 28);
  assert.equal(vittel50.marginTotal, 229.49, '277,845 − 0,62 × 78');

  // Sans montant de caisse (mois figé ou fichier sans montant) : calcul estimé conservé (prix TTC, TVA).
  const estimated = run({ cashByImport: undefined });
  assert.equal(byId(estimated, 'e').marginMode, 'estimee');
  assert.equal(byId(estimated, 'e').marginEuro, 1.77);
  assert.equal(byId(estimated, 'e').marginTotal, 1.77 * 1154);
  assert.equal(byId(estimated, 'e').inMenu, null);
  assert.equal(byId(run({ cashByImport: new Map() }), 'm').marginEuro, 6.16);
  const unknownLink = results.buildTakeRateResultRows({
    rows: [{ ...productRows[1], linkedImports: ['Libellé absent de la caisse'] }],
    salesByImport: new Map([['libelle absent de la caisse', 5]]),
    cashByImport: parser.buildTakeRateCashMap(CSV),
    monthCovers: 100, familyFilter: 'all', search: '', sortBy: 'sales',
  });
  assert.equal(unknownLink[0].marginMode, 'estimee', 'libellé sans montant de caisse : marge estimée');

  // Saisie manuelle prioritaire ; coût absent : à vérifier et exclu du total.
  const manual = run({ rows: [{ ...productRows[0], marginSource: 'manual', marginEuro: '1,50' }] });
  assert.equal(manual[0].marginMode, 'manuelle');
  assert.equal(manual[0].marginTotal, 1.5 * 1154);
  const noCost = run({ rows: [{ ...productRows[0], costHt: '' }] });
  assert.equal(noCost[0].needsReview, true);
  assert.equal(noCost[0].marginTotal, 0);
  assert.equal(results.countTakeRateRowsExcludedFromMargin(noCost), 1);

  // Écart entre MONTANT et CA HT du mois : signalé au-delà de 2 %.
  assert.equal(control.evaluateTakeRateCashTotal(114955.51, 114956).status, 'ok', 'janvier : égal au CA HT');
  assert.equal(control.evaluateTakeRateCashTotal(105170.76, 105171).status, 'ok');
  const november = control.evaluateTakeRateCashTotal(117927.84, 90168);
  assert.equal(november.status, 'gap');
  assert.ok(Math.abs(november.gapPercent - 30.79) < 0.01);
  assert.equal(control.evaluateTakeRateCashTotal(null, 90168).status, 'unknown');
  assert.equal(control.evaluateTakeRateCashTotal(117927.84, 0).status, 'unknown');

  // Montant de caisse à 0 : aucune marge (« — » partout), rien n'est ajouté au total, jamais de marge négative.
  const zeroCsv = [HEADER, line('Mousse au Chocolat Kids', '2,73', 134, 1, '0', 133), line('Expresso', '2', 791, 791, '1520,655', 0)].join('\r\n');
  const zeroRows = [
    { id: 'mo', label: 'Mousse au chocolat', family: 'Dessert', costHt: '1,03', sellPriceHt: '7,50', marginSource: 'auto', linkedImports: ['Mousse au Chocolat Kids'] },
    productRows[0],
  ];
  const zero = results.buildTakeRateResultRows({
    rows: zeroRows,
    salesByImport: parser.buildTakeRateSalesMap(zeroCsv),
    cashByImport: parser.buildTakeRateCashMap(zeroCsv),
    monthCovers: 5989, familyFilter: 'all', search: '', sortBy: 'sales',
  });
  const mousse = byId(zero, 'mo');
  assert.equal(mousse.noMargin, true);
  assert.equal(mousse.marginTotal, 0);
  assert.equal(mousse.marginEuro, 0, 'pas de −1,03 €');
  assert.equal(mousse.marginPercent, 0);
  assert.equal(mousse.needsReview, false);
  assert.equal(mousse.sales, 134, 'les ventes restent comptées');
  assert.equal(zero.reduce((sum, row) => sum + row.marginTotal, 0), 1338.73, 'rien n’est ajouté au total');
  assert.equal(byId(cash, 'e').noMargin, false);
  assert.equal(byId(estimated, 'e').noMargin, false);

  // Écran : « hors ventes en menu », « — » sans montant, mois sans caisse.
  const resultsPage = readFileSync(join(root, 'src', 'pages', 'TakeRateResultsPage.tsx'), 'utf8');
  assert.match(resultsPage, /Marge générée \(HT, hors ventes en menu\)/);
  assert.match(resultsPage, /row\.needsReview \|\| row\.noMargin \? '—' : formatMoney\(row\.marginEuro\)/);
  assert.match(resultsPage, /row\.needsReview \|\| row\.noMargin \? '—' : formatPercent\(row\.marginPercent\)/);
  assert.match(resultsPage, /Pas de ventes importées pour ce mois/);
  assert.match(resultsPage, /monthSalesMap\.size === 0/);

  // Écran : « dont X en menu », marge « estimée », contrôle du total, sans changer les mois figés.
  const page = readFileSync(join(root, 'src', 'pages', 'TakeRateResultsPage.tsx'), 'utf8');
  assert.match(page, /dont \$\{formatInt\(row\.inMenu\)\} en menu/);
  assert.match(page, />estimée</);
  assert.match(page, /evaluateTakeRateCashTotal\(sumTakeRateCashAmount\(/);
  assert.match(page, /monthIsFrozenWithSales \? undefined : buildTakeRateCashMap/);
  assert.match(page, /Marge € HT \(caisse\)/);

  console.log('Marge de caisse : MONTANT HT, ventes hors menu, estimation sans montant, contrôle du total protégés.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

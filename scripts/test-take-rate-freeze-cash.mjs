// Taux de prise : figer un mois enregistre aussi ses ventes, ventes en menu et montants de caisse.
// Sa marge reste celle de la caisse (pas « estimée »). Défiger puis refiger ne perd rien.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.take-rate-freeze-cash-'));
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
const line = (label, price, nb, alone, amount, menu) =>
  `1,Categorie,,1,${label},"0,","${price}","${nb},","${alone},","${amount}","${menu},","0,",0,"1","1","1"`;
const CSV = [HEADER, line('Expresso', '2', 791, 791, '1520,655', 0), line('Expresso', '0', 363, 363, '0', 0),
  line('Vittel 50cl', '3,82', 106, 78, '277,845', 28)].join('\r\n');

try {
  transpile('takeRateResultsModel');
  const rep = (text) => text.replace("'./takeRateResultsModel'", "'./takeRateResultsModel.mjs'");
  transpile('takeRateSalesParser', rep);
  transpile('takeRateSnapshot');
  transpile('takeRateSnapshotFromImport', (text) => text.replace("'./takeRateSnapshot'", "'./takeRateSnapshot.mjs'").replace("'./takeRateSalesParser'", "'./takeRateSalesParser.mjs'"));
  const parser = await load('takeRateSalesParser');
  const results = await load('takeRateResultsModel');
  const base = await load('takeRateSnapshot');
  const fromImport = await load('takeRateSnapshotFromImport');
  const snapshots = { ...base, ...fromImport };

  const rows = [
    { id: 'e', label: 'Expresso', family: 'Cafèterie', costHt: '0,23', sellPriceHt: '2,20', marginSource: 'auto', linkedImports: ['Expresso'] },
    { id: 'v', label: 'Vittel (50cl)', family: 'Eau', costHt: '0,62', sellPriceHt: '4,90', marginSource: 'auto', linkedImports: ['Vittel 50cl'] },
  ];
  const freeze = (importContent = CSV) => snapshots.createTakeRateMonthSnapshotFromImport({
    rows, marginCatalog: [], marginFileName: 'carte.xlsx', importContent, covers: 5989, frozenAt: '2026-01-01T00:00:00.000Z',
  });

  // Le figement enregistre ventes, montants et ventes hors menu.
  const snapshot = freeze();
  assert.equal(snapshot.salesByImport.expresso, 1154);
  assert.deepEqual(snapshot.cashByImport.expresso, { amount: 1520.655, aloneSales: 791, quantity: 1154 });
  assert.equal(snapshot.cashByImport['vittel 50cl'].aloneSales, 78);
  assert.equal(snapshot.cashByImport['vittel 50cl'].quantity - snapshot.cashByImport['vittel 50cl'].aloneSales, 28, 'ventes en menu retrouvables');

  // La marge d'un mois figé reste celle de la caisse, identique à celle du mois ouvert.
  const compute = (cashByImport) => results.buildTakeRateResultRows({
    rows: snapshot.rows,
    salesByImport: new Map(Object.entries(snapshot.salesByImport)),
    cashByImport,
    monthCovers: snapshot.covers, familyFilter: 'all', search: '', sortBy: 'sales',
  });
  const open = compute(parser.buildTakeRateCashMap(CSV));
  const frozen = compute(new Map(Object.entries(snapshot.cashByImport)));
  assert.deepEqual(frozen, open, 'mois figé et mois ouvert donnent les mêmes résultats');
  assert.equal(frozen.find(row => row.id === 'e').marginMode, 'caisse');
  assert.equal(frozen.find(row => row.id === 'e').marginTotal, 1338.73);
  assert.equal(frozen.find(row => row.id === 'e').inMenu, 363);

  // Défiger puis refiger ne perd rien.
  let months = snapshots.setFrozenTakeRateMonth({}, 'dec', snapshot);
  months = snapshots.removeFrozenTakeRateMonth(months, 'dec');
  assert.deepEqual(months, {});
  assert.deepEqual(snapshots.setFrozenTakeRateMonth(months, 'dec', freeze()).dec, snapshot);

  // Le snapshot est indépendant : modifier le fichier ou le résultat ne change pas le mois figé.
  const copy = freeze();
  copy.cashByImport.expresso.amount = 1;
  assert.equal(freeze().cashByImport.expresso.amount, 1520.655);

  // Un fichier sans montants : ventes seules, pas de montants inventés. Les anciens figements restent lisibles.
  const plain = snapshots.createTakeRateMonthSnapshotFromImport({ rows, marginCatalog: [], marginFileName: '', importContent: 'LIBELLE,NOMBRE\nExpresso,100\n', covers: 10 });
  assert.equal(plain.cashByImport, undefined);
  assert.equal(plain.salesByImport.expresso, 100);
  const legacy = snapshots.createTakeRateMonthSnapshot({ rows, marginCatalog: [], marginFileName: '', salesByImport: { expresso: 5 }, covers: 10 });
  assert.equal(legacy.cashByImport, undefined);
  assert.equal(results.buildTakeRateResultRows({
    rows, salesByImport: new Map([['expresso', 5]]), cashByImport: undefined, monthCovers: 10, familyFilter: 'all', search: '', sortBy: 'sales',
  })[0].marginMode, 'estimee', 'un ancien figement garde sa marge estimée');

  // Mois à figer : ceux qui ont des ventes et ne sont pas déjà figés.
  assert.deepEqual(
    snapshots.listTakeRateMonthsWithSalesToFreeze(['jan', 'feb', 'mar', 'apr'], { jan: CSV, feb: '', mar: CSV, apr: 'LIBELLE,NOMBRE\nA,1' }, { mar: {} }),
    ['jan', 'apr'],
  );

  // Écrans : figement depuis le fichier de caisse, lecture des montants figés.
  const page = readFileSync(join(root, 'src', 'pages', 'TakeRatePage.tsx'), 'utf8');
  assert.match(page, /createTakeRateMonthSnapshotFromImport\(\{/);
  const resultsPage = readFileSync(join(root, 'src', 'pages', 'TakeRateResultsPage.tsx'), 'utf8');
  assert.match(resultsPage, /frozenMonths\[selectedMonth\]\?\.cashByImport/);

  console.log('Mois figés : ventes, ventes en menu et montants de caisse enregistrés, marge de caisse conservée.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

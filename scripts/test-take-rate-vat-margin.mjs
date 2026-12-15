// Taux de prise : marge en euros HT = prix TTC ÷ (1 + TVA) − coût. TVA 20 % pour les boissons alcoolisées,
// 10 % pour le reste ; le pourcentage et le montant enregistrés d'une ligne importée sont ignorés.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const modelPath = join(root, 'src', 'utils', 'takeRateResultsModel.ts');
const tempDir = mkdtempSync(join(tmpdir(), 'gestion-take-rate-vat-'));
const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};

try {
  writeFileSync(join(tempDir, 'model.mjs'), ts.transpileModule(readFileSync(modelPath, 'utf8'), {
    fileName: modelPath,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
  }).outputText, 'utf8');
  const model = await import(pathToFileURL(join(tempDir, 'model.mjs')).href);

  // Lignes telles qu'enregistrées en PROD : importées (« auto »), prix TTC, pourcentage du classeur rangé dans marginEuro.
  const imported = (family, label, costHt, sellPriceHt, marginEuro) => ({
    id: label, label, family, linkedImports: [label], costHt, sellPriceHt, marginEuro, marginPercent: '', marginSource: 'auto',
  });
  const expresso = imported('Cafèterie', 'Expresso', '0,23', '2,20', '88,60');
  const double = imported('Cafèterie', 'Double expresso', '0,31', '3,90', '91,20');
  const mojito = imported('Cocktail alcool', 'Mojito original (14cl)', '1,26', '8,90', '84,40');
  const picon = imported('Bière', 'Picon bière - 33 cl', '1,46', '6,90', '76,70');
  const beaujolais = imported('Vin', 'BEAUJOLAIS-VILLAGES AOP LE VIN DES HIPPOPOTES 75cl', '5,44', '25,90', '76,90');
  const margin = (row) => model.computeTakeRateMargin(row);

  // Règle 1 : résultats attendus (TTC ÷ (1 + TVA) − coût).
  assert.equal(margin(expresso).marginEuro, 1.77);
  assert.equal(margin(double).marginEuro, 3.24);
  assert.equal(margin(mojito).marginEuro, 6.16);
  assert.equal(margin(picon).marginEuro, 4.29);
  assert.equal(margin(beaujolais).marginEuro, 16.14);

  // Règle 2 : TVA 20 % pour les boissons alcoolisées, 10 % pour le reste.
  assert.equal(margin(expresso).vatRate, 0.1);
  [mojito, picon, beaujolais].forEach(row => assert.equal(margin(row).vatRate, 0.2, row.label));

  // Règle 3 : reconnaissance par la famille et des mots génériques ; familles mélangées et bières sans alcool.
  const vat = (family, label) => model.getTakeRateVatRate(family, label);
  ['Whisky William Lawson\'s (4cl)', 'Ricard (2 cl)', 'Kir Royal (12cl)', 'Champagne GH Martel – Brut Prestige (75cl)']
    .forEach(label => assert.equal(vat('Apéritif', label), 0.2, label));
  ['Armagnac (4cl)', 'Baileys (4cl)'].forEach(label => assert.equal(vat('Digestif', label), 0.2, label));
  assert.equal(vat('Bière', '1664 blonde (5,5°) - 33 cl'), 0.2);
  assert.equal(vat('Bière', 'Monaco / panache - 25 cl'), 0.2);
  assert.equal(vat('Bière', '1664 (0.0°)'), 0.1, 'bière sans alcool : 10 %');
  assert.equal(vat('Bière', 'Brasserie sans alcool 33cl'), 0.1);
  assert.equal(vat('Apéritif', 'Supplément soda ou jus'), 0.1, 'famille mélangée : un soda reste à 10 %');
  assert.equal(vat('Cocktail sans alcool', 'Virgin mojito original (14 cl)'), 0.1);
  assert.equal(vat('Cocktail alcool', 'Virgin mojito original'), 0.1, 'le marqueur « virgin » prime sur la famille');
  assert.equal(vat('Cafèterie', 'Irish coffee'), 0.2, 'boisson alcoolisée rangée dans une famille de boissons chaudes');
  assert.equal(vat('Cafèterie', 'Expresso'), 0.1);
  ['Soft', 'Eau', 'Dessert', 'Burger', 'Bœuf', 'Salade'].forEach(family => assert.equal(vat(family, 'Produit'), 0.1, family));
  assert.equal(vat('Soft', 'Ruby Ginger (18cl)'), 0.1, '« gin » ne doit pas reconnaître « ginger »');
  assert.equal(vat('Dessert', 'Dame blanche'), 0.1);

  // Règle 4 : le pourcentage affiché vient du même calcul (marge ÷ prix HT).
  assert.equal(margin(expresso).marginPercent, 88.5);
  assert.equal(margin(mojito).marginPercent, 83.06);
  assert.equal(margin(mojito).priceHt, 8.9 / 1.2);

  // Règle 5 : ligne « auto » : le marginEuro enregistré (en réalité un pourcentage) est ignoré ; saisie manuelle prioritaire.
  assert.notEqual(margin(expresso).marginEuro, 88.6);
  assert.equal(margin({ ...expresso, marginEuro: '1,50', marginSource: 'manual' }).marginEuro, 1.5, 'marge en euros saisie : prioritaire');
  assert.equal(margin({ ...expresso, marginEuro: '1,50', marginSource: 'manual' }).manual, true);
  assert.equal(margin({ ...expresso, marginEuro: '', marginPercent: '50', marginSource: 'manual' }).marginEuro, 1, '50 % saisi sur le prix HT (2,00)');
  assert.equal(margin({ ...mojito, marginEuro: '', marginPercent: '', marginSource: 'auto' }).marginEuro, 6.16, 'rien à corriger dans les données : le calcul suffit');

  // Règle 6 : prix ou coût absent, ou marge supérieure au prix HT : « à vérifier », exclue des totaux.
  const noPrice = { ...expresso, sellPriceHt: '' };
  const noCost = { ...expresso, costHt: '' };
  const tooHigh = { ...expresso, marginEuro: '9', marginSource: 'manual' };
  assert.deepEqual([margin(noPrice).needsReview, margin(noPrice).reason], [true, 'missing-price']);
  assert.deepEqual([margin(noCost).needsReview, margin(noCost).reason], [true, 'missing-cost']);
  assert.deepEqual([margin(tooHigh).needsReview, margin(tooHigh).reason], [true, 'margin-above-price']);
  assert.equal(margin({ ...expresso, costHt: '0' }).needsReview, false, 'un coût saisi à 0 reste un vrai coût');
  const rows = deepFreeze([expresso, mojito, noPrice, noCost, tooHigh].map((row, index) => ({ ...row, id: String(index) })));
  const computed = model.buildTakeRateResultRows({
    rows,
    salesByImport: new Map([[model.normalizeTakeRateKey('Expresso'), 10], [model.normalizeTakeRateKey('Mojito original (14cl)'), 2]]),
    monthCovers: 100, familyFilter: 'all', search: '', sortBy: 'marginTotal',
  });
  const total = computed.reduce((sum, row) => sum + row.marginTotal, 0);
  // expresso (x3 lignes liées au même libellé : 10 ventes chacune) et mojito x2
  const reviewed = computed.filter(row => row.needsReview);
  assert.equal(reviewed.length, 3);
  assert.ok(reviewed.every(row => row.marginTotal === 0), 'une ligne à vérifier n’entre jamais dans le total');
  assert.equal(Math.round(total * 100) / 100, Math.round((10 * 1.77 + 2 * 6.16) * 100) / 100);
  assert.equal(model.countTakeRateRowsExcludedFromMargin(computed), 3, 'nombre de lignes vendues exclues du total');
  assert.equal(computed[0].reviewReason === null || typeof computed[0].reviewReason === 'string', true);
  assert.equal(model.takeRateMarginReviewLabel('missing-cost'), 'Coût absent');

  // Règle 7 : mois figé : aucune ligne d'entrée modifiée (objets gelés, aucune exception) ; seul l'affichage est recalculé.
  assert.equal(Object.isFrozen(rows[0]), true);

  // Règle 8 : écran : « PV TTC » partout où la valeur est TTC, plus de « PV HT ».
  const results = readFileSync(join(root, 'src', 'pages', 'TakeRateResultsPage.tsx'), 'utf8');
  const mapping = readFileSync(join(root, 'src', 'pages', 'TakeRatePage.tsx'), 'utf8');
  assert.match(results, /label: 'PV TTC'/);
  assert.doesNotMatch(results, /PV HT/);
  assert.match(results, /À vérifier/);
  assert.match(results, /à vérifier, exclue/);
  assert.match(mapping, /Prix TTC €/);
  assert.match(mapping, /computeTakeRateMargin\(row\)/);
  // Mode expert : coût et prix à deux décimales (expresso 0,23 € et 2,20 €), totaux à l'euro.
  assert.match(results, /label: 'CM HT', value: row\.costHt > 0 \? formatMoney\(row\.costHt\)/);
  assert.match(results, /label: 'PV TTC', value: row\.sellPriceHt > 0 \? formatMoney\(row\.sellPriceHt\)/);
  assert.match(results, /label: 'CA théo TTC', value: row\.caTheo > 0 \? formatCurrency\(row\.caTheo\)/);
  assert.match(results, /value: formatCurrency\(totalMargin\)/);
  assert.match(results, /minimumFractionDigits: 2, maximumFractionDigits: 2/);
  assert.doesNotMatch(results, /saveToSupabase|upsertOrderLineState/, 'la page de résultats n’écrit jamais en base');

  console.log('Taux de prise : marge HT (TVA 10 % / 20 %), alcools, à vérifier, saisie manuelle et écran protégés.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

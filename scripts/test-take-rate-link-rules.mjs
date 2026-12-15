// Taux de prise : règles génériques de rapprochement produit / vente importée.
// Cas réels de Thillois (PROD) : « Thé » relié à « Sex on the Beach », Vittel 50 cl et 1 L reliés à « Vittel 1L »,
// « 1664 (0.0°) » relié à « 1664 25cl ». Aucune liaison déjà enregistrée n'est modifiée.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.take-rate-link-rules-'));
const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};
const transpile = (name, patch = (text) => text) => {
  const sourcePath = join(root, 'src', 'utils', `${name}.ts`);
  const { outputText } = ts.transpileModule(readFileSync(sourcePath, 'utf8'), {
    fileName: sourcePath,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false },
  });
  writeFileSync(join(tempDir, `${name}.mjs`), patch(outputText), 'utf8');
};

try {
  transpile('takeRateResultsModel');
  transpile('takeRateMappingModel', (text) => text.replace("'./takeRateResultsModel'", "'./takeRateResultsModel.mjs'"));
  const model = await import(pathToFileURL(join(tempDir, 'takeRateMappingModel.mjs')).href);
  const score = model.scoreTakeRateImportMatch;
  const MIN = 155;

  // Règle 1 : un mot court ne se relie pas à un morceau d'un autre nom.
  assert.equal(score('Thé', 'Sex on the Beach'), -1, '« Thé » ne se relie pas à « Sex on the Beach »');
  assert.equal(score('Kir (12cl)', 'Kir Royal 12cl'), -1, 'mot court : seul un libellé identique convient');
  assert.equal(score('Gin', 'Gin Tonic'), -1);
  assert.equal(score('Thé', 'Thé'), 1000, 'le libellé identique reste prioritaire');
  assert.ok(score('Expresso', 'Expresso allongé') >= MIN, 'un mot long peut toujours se relier à un nom plus long');
  assert.equal(model.getTakeRateLabelConflict('Thé', 'Sex on the Beach'), 'short-name');
  assert.equal(model.getTakeRateLabelConflict('Thé', 'Th Infusions'), 'short-name', '« Th » (thé sans son accent) est un morceau de « Th Infusions »');
  assert.equal(model.getTakeRateLabelConflict('Thé', 'Sans lien commun'), null, 'aucun mot commun : pas signalé');
  assert.equal(model.getTakeRateLabelConflict('Thé', 'Th'), null, 'même mot sans son accent : pas un morceau d’un autre nom');

  // Règle 2 : deux contenances différentes ne se relient jamais automatiquement.
  assert.equal(score('Vittel (50cl)', 'Vittel 1L'), -1);
  assert.ok(score('Vittel (1L)', 'Vittel 1L') >= MIN);
  assert.ok(score('San pellegrino (1lL)', 'San Pellegrino 1L') >= MIN, 'la faute « 1lL » vaut 1 litre');
  assert.equal(score('San pellegrino (50cl)', 'San Pellegrino 1L'), -1);
  assert.equal(score('BROUILLY AOP 37,5cl', 'BROUILLY AOP 75cl'), -1);
  assert.deepEqual(model.extractTakeRateCapacities('Brouilly 37,5cl'), ['v375']);
  assert.deepEqual(model.extractTakeRateCapacities('Onglet env. 200 g'), ['w200']);
  assert.equal(model.getTakeRateLabelConflict('Perrier (33cl)', 'Perrier'), null, 'sans contenance côté import : pas de conflit de contenance');
  assert.equal(model.getTakeRateLabelConflict('Vittel (50cl)', 'Vittel 1L'), 'capacity');

  // Règle 3 : sans alcool et avec alcool ne se relient jamais automatiquement.
  assert.equal(score('1664 (0.0°)', '1664 25cl'), -1);
  assert.equal(model.getTakeRateLabelConflict('1664 (0.0°)', '1664 25cl'), 'non-alcohol');
  assert.equal(score('Mojito original (14cl)', 'Virgin Mojito original 14cl'), -1);
  assert.equal(score('Virgin mojito original (14 cl)', 'Mojito original 14cl'), -1);
  assert.ok(score('1664 (0.0°)', '1664 0.0 BT') >= MIN, 'sans alcool avec sans alcool : liaison possible');
  assert.equal(model.hasTakeRateNonAlcoholMarker('1664 00 BT'), true);
  assert.equal(model.hasTakeRateNonAlcoholMarker('Bière sans alcool'), true);
  assert.equal(model.hasTakeRateNonAlcoholMarker('1664 blonde (5,5°)'), false);

  // Règle 4 : une même vente ne compte que pour un produit ; doublons signalés avec les deux produits.
  const rows = deepFreeze([
    { id: 'a', label: 'Burger Bacon', family: 'Burgers', linkedImports: [] },
    { id: 'b', label: 'Burger Bacon XL', family: 'Burgers', linkedImports: [] },
    { id: 'c', label: 'Dessert maison', family: 'Desserts', linkedImports: ['Lien manuel'] },
  ]);
  const linked = model.applyAutomaticTakeRateLinks(rows, [{ label: 'Burger Bacon XL' }, { label: 'Burger Bacon' }]);
  assert.deepEqual(linked.rows[0].linkedImports, ['Burger Bacon'], 'chaque vente va au produit qui lui correspond le mieux');
  assert.deepEqual(linked.rows[1].linkedImports, ['Burger Bacon XL']);
  const taken = model.applyAutomaticTakeRateLinks(
    [{ id: 'x', label: 'Vittel (1L)', family: 'Eau', linkedImports: ['Vittel 1L'] }, { id: 'y', label: 'Vittel 1L', family: 'Eau', linkedImports: [] }],
    [{ label: 'Vittel 1L' }],
  );
  assert.equal(taken.changed, false, 'une vente déjà reliée n’est plus proposée à un autre produit');
  const prod = deepFreeze([
    { id: '1', label: 'Vittel (50cl)', family: 'Eau', linkedImports: ['Vittel 1L'] },
    { id: '2', label: 'Vittel (1L)', family: 'Eau', linkedImports: ['Vittel 1L'] },
    { id: '3', label: 'Thé', family: 'Cafèterie', linkedImports: ['Sex on the Beach'] },
    { id: '4', label: '1664 (0.0°)', family: 'Bière', linkedImports: ['1664 25cl'] },
    { id: '5', label: 'Expresso', family: 'Cafèterie', linkedImports: ['Expresso'] },
  ]);
  const duplicates = model.findDuplicateTakeRateLinks(prod);
  assert.deepEqual(duplicates, [{ importLabel: 'Vittel 1L', products: ['Vittel (50cl)', 'Vittel (1L)'] }]);
  assert.equal(model.describeDuplicateTakeRateLink(duplicates[0]), '« Vittel 1L » est reliée à « Vittel (50cl) » et « Vittel (1L) »');

  // Règle 5 : aucune liaison déjà enregistrée n'est modifiée ; les douteuses sont « À vérifier » (même avec des ventes).
  const sales = { 'vittel 1l': 40, 'sex on the beach': 70, '1664 25cl': 30, expresso: 1154 };
  const keys = model.getTakeRateDuplicateKeys(prod);
  const status = (row) => model.getTakeRateMappingStatus(row, sales, keys);
  assert.equal(status(prod[0]), 'review');
  assert.equal(status(prod[1]), 'review', 'la vente comptée deux fois est signalée sur les deux produits');
  assert.equal(status(prod[2]), 'review');
  assert.equal(status(prod[3]), 'review');
  assert.equal(status(prod[4]), 'ok', 'une liaison cohérente reste OK');
  assert.deepEqual(model.getTakeRateLinkIssues(prod[0], keys).map(issue => issue.kind), ['capacity', 'duplicate']);
  assert.deepEqual(model.getTakeRateLinkIssues(prod[2], keys).map(issue => issue.kind), ['short-name']);
  assert.deepEqual(model.getTakeRateLinkIssues(prod[3], keys).map(issue => issue.kind), ['non-alcohol']);
  assert.deepEqual(prod.map(row => row.linkedImports), [['Vittel 1L'], ['Vittel 1L'], ['Sex on the Beach'], ['1664 25cl'], ['Expresso']],
    'les liaisons enregistrées restent telles quelles');
  assert.equal(model.applyAutomaticTakeRateLinks(prod, [{ label: 'Thé' }, { label: 'Vittel 50cl' }]).changed, false,
    'une ligne déjà reliée n’est jamais refaite automatiquement');

  // Règle 6 : écran : doublons signalés sur les deux pages, motifs affichés sur les lignes douteuses.
  const mapping = readFileSync(join(root, 'src', 'pages', 'TakeRatePage.tsx'), 'utf8');
  const results = readFileSync(join(root, 'src', 'pages', 'TakeRateResultsPage.tsx'), 'utf8');
  assert.match(mapping, /findDuplicateTakeRateLinks\(rows\)/);
  assert.match(mapping, /describeDuplicateTakeRateLink\(entry\)/);
  assert.match(mapping, /getTakeRateMappingStatus\(row, importSalesByName, duplicateKeys\)/);
  assert.match(mapping, /TAKE_RATE_LINK_ISSUE_LABELS\[issue\.kind\]/);
  assert.match(results, /findDuplicateTakeRateLinks\(rows\)/);
  assert.match(results, /comptée[\s\S]{0,40}pour plusieurs produits/);

  // Règle 7 : lettres accentuées absentes de la caisse (« Crme Brule », « Picon Bire ») et libellés coupés à 24 caractères.
  assert.ok(score('Crème brûlée', 'Crme Brule') >= MIN, 'accents perdus : « Crème brûlée » = « Crme Brule »');
  assert.ok(score('Picon bière - 33 cl', 'Picon Bire 33cl') >= MIN, 'accents perdus avec contenance');
  assert.ok(score('Café gourmand', 'Caf Gourmand') >= MIN);
  assert.equal(score('Café gourmand', 'Caf Douceur'), -1, 'un mot différent reste interdit');
  assert.ok(score('Bouteille Bourgogne Blanc', 'Bouteille Bourgogne Blan') >= MIN, 'libellé coupé à 24 caractères');
  assert.equal(model.getTakeRateLabelConflict('Thé', 'Th'), null, 'même mot sans son accent');

  // Règle 8 : vins. « Verre X » = 15 cl, « Bouteille X » = 75 cl, « 25cl X » et « 50cl X » portent leur contenance.
  const WINE = 'Vin';
  const wine15 = 'BROUILLY AOP - Georges Duboeuf 15cl';
  const wine75 = 'BROUILLY AOP - Georges Duboeuf 75cl';
  assert.ok(score(wine15, 'Verre Brouilly AOP', WINE) >= MIN, '« Verre X » = 15 cl');
  assert.equal(score(wine75, 'Verre Brouilly AOP', WINE), -1, 'un verre n’est pas une bouteille');
  assert.ok(score(wine75, 'Bouteille Brouilly AOP', WINE) >= MIN, '« Bouteille X » = 75 cl');
  assert.equal(score(wine15, 'Bouteille Brouilly AOP', WINE), -1);
  const carafe25 = "IGP Pays d'Oc Cabernet Sauvignon - (Rouge) 25cl";
  const carafe50 = "IGP Pays d'Oc Cabernet Sauvignon - (Rouge) 50cl";
  assert.ok(score(carafe25, '25cl Cabernet', WINE) >= MIN, '« 25cl X » = carafe de 25 cl');
  assert.equal(score(carafe50, '25cl Cabernet', WINE), -1);
  assert.ok(score(carafe50, '50cl Cabernet', WINE) >= MIN);
  assert.equal(score(wine15, 'Verre Brouilly AOP'), -1, 'hors famille Vin, « Verre » n’a pas de contenance : pas de lien automatique');
  assert.deepEqual(model.extractTakeRateCapacities('Verre Gascogne', WINE), ['v150']);
  assert.deepEqual(model.extractTakeRateCapacities('Bouteille Gascogne', WINE), ['v750']);

  // Règle 9 : le prix de caisse (HT) contrôle le prix du classeur (TTC) : rapport 1,10 ou 1,20.
  assert.equal(model.checkTakeRatePrice('3,90', [3.25]), 'match');
  assert.equal(model.checkTakeRatePrice('8,90', [8.09]), 'match');
  assert.equal(model.checkTakeRatePrice('8,90', [4.5]), 'mismatch');
  assert.equal(model.checkTakeRatePrice('', [4.5]), 'unknown');
  assert.equal(model.checkTakeRatePrice('8,90', []), 'unknown');

  // Règle 10 : correspondance unique et sûre = liaison automatique ; sinon proposition à confirmer.
  const planRows = deepFreeze([
    { id: 'v15', label: wine15, family: 'Vin', sellPriceHt: '5,50', linkedImports: [] },
    { id: 'v75', label: wine75, family: 'Vin', sellPriceHt: '28,00', linkedImports: [] },
    { id: 'b33', label: '1664 blonde (5,5°) - 33 cl', family: 'Bière', sellPriceHt: '5,20', linkedImports: [] },
    { id: 'b33b', label: '1664 blanc (5°) - 33 cl', family: 'Bière', sellPriceHt: '5,20', linkedImports: [] },
    { id: 'mon', label: 'Monaco / panache - 25 cl', family: 'Bière', sellPriceHt: '4,00', linkedImports: [] },
    { id: 'exp', label: 'Expresso', family: 'Café', sellPriceHt: '2,20', linkedImports: [] },
    { id: 'cher', label: 'Dessert cher', family: 'Dessert', sellPriceHt: '30,00', linkedImports: [] },
    { id: 'old', label: 'Dessert ancien', family: 'Dessert', sellPriceHt: '6,00', linkedImports: ['Lien ancien'] },
  ]);
  const planImports = [
    { label: 'Verre Brouilly AOP', prices: [4.55] },
    { label: 'Bouteille Brouilly AOP', prices: [25.45] },
    { label: '1664 33cl', prices: [4.73] },
    { label: 'Monaco 25cl', prices: [3.64] },
    { label: 'Panache 25cl', prices: [3.64] },
    { label: 'Expresso', prices: [2] },
    { label: 'Dessert cher', prices: [4] },
    { label: 'Lien ancien', prices: [5] },
  ];
  const plan = model.planTakeRateLinks(planRows, planImports);
  const autoOf = (id) => plan.auto.find(link => link.rowId === id)?.importLabel;
  assert.equal(autoOf('v15'), 'Verre Brouilly AOP', 'correspondance unique et prix cohérent : automatique');
  assert.equal(autoOf('v75'), 'Bouteille Brouilly AOP');
  assert.equal(autoOf('exp'), 'Expresso', 'libellé identique : automatique');
  assert.equal(autoOf('b33'), undefined, 'deux produits pour une même vente : pas de lien automatique');
  assert.equal(autoOf('b33b'), undefined);
  const proposalOf = (id) => plan.proposals.find(item => item.rowId === id);
  assert.deepEqual(proposalOf('b33').candidates.map(c => c.label), ['1664 33cl'], 'proposition à confirmer');
  assert.deepEqual(proposalOf('b33b').candidates.map(c => c.label), ['1664 33cl']);
  assert.equal(autoOf('mon'), undefined, 'deux ventes possibles pour un produit : proposition');
  assert.deepEqual(proposalOf('mon').candidates.map(c => c.label).sort(), ['Monaco 25cl', 'Panache 25cl']);
  assert.equal(proposalOf('mon').reason, 'several');
  assert.equal(proposalOf('cher'), undefined, 'libellé identique sans prix cohérent : lien automatique conservé (nom exact)');
  assert.equal(autoOf('cher'), 'Dessert cher');
  const priced = model.planTakeRateLinks(
    [{ id: 'p', label: 'Bouteille Gascogne', family: 'Vin', sellPriceHt: '6,00', linkedImports: [] }],
    [{ label: 'Bouteille Gascogne 75cl', prices: [25] }],
  );
  assert.equal(priced.auto.length, 0, 'prix de caisse incohérent : jamais automatique');
  assert.equal(priced.proposals[0].reason, 'price');
  assert.equal(plan.auto.some(link => link.rowId === 'old'), false, 'aucune liaison existante modifiée');
  assert.deepEqual(planRows[7].linkedImports, ['Lien ancien']);

  // Règle 11 : ventes non reliées, de la plus vendue à la moins vendue, avec le produit probable ; ventes à 0 € repérées.
  const unlinked = model.listUnlinkedTakeRateSales(planRows, [
    { label: 'Frites', quantity: 4061, amount: 0, prices: [] },
    { label: 'Monaco 25cl', quantity: 29, amount: 90, prices: [3.64] },
    { label: 'Lien ancien', quantity: 12, amount: 60, prices: [5] },
    { label: '1664 33cl', quantity: 70, amount: 331, prices: [4.73] },
    { label: 'Inconnu', quantity: 0, amount: 0, prices: [] },
  ], plan.proposals);
  assert.deepEqual(unlinked.map(item => item.label), ['Frites', '1664 33cl', 'Monaco 25cl'], 'tri par quantité, liaisons et ventes nulles exclues');
  assert.equal(unlinked[0].free, true, 'vente à 0 € : masquée par défaut');
  assert.equal(unlinked[1].free, false);
  assert.deepEqual(unlinked[1].probableProducts.sort(), ['1664 blanc (5°) - 33 cl', '1664 blonde (5,5°) - 33 cl']);

  // Règle 13 : écran : propositions à confirmer et ventes non reliées (ventes à 0 € masquées par défaut).
  const mappingPage = readFileSync(join(root, 'src', 'pages', 'TakeRatePage.tsx'), 'utf8');
  const panel = readFileSync(join(root, 'src', 'components', 'TakeRateUnlinkedPanel.tsx'), 'utf8');
  assert.match(mappingPage, /planTakeRateLinks\(rows, importRows\)/);
  assert.match(mappingPage, /<TakeRateUnlinkedPanel/);
  assert.match(mappingPage, /addTakeRateImportLinks\(prev, rowId, \[importLabel\]\)/, 'seule la confirmation de l’utilisateur crée une liaison proposée');
  assert.match(panel, /useState\(false\)[\s\S]*showFree/, 'ventes à 0 € masquées par défaut');
  assert.match(panel, /item\.free/);
  assert.match(panel, />\s*Relier\s*</);

  // Règle 12 : aucune liste de marques, de vins ou de producteurs dans le code.
  const mappingSource = readFileSync(join(root, 'src', 'utils', 'takeRateMappingModel.ts'), 'utf8').toLowerCase();
  ['brouilly', 'grimbergen', '1664', 'picon', 'monaco', 'peyrassol', 'duboeuf', 'chapoutier', 'cabernet', 'vittel'].forEach(name => {
    assert.equal(mappingSource.includes(name), false, `le modèle ne doit pas citer « ${name} »`);
  });

  console.log('Rapprochement : mots courts, contenances, sans alcool, ventes uniques et liaisons douteuses protégés.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

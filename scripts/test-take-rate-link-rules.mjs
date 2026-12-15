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
  assert.equal(model.getTakeRateLabelConflict('Thé', 'Th Infusions'), null, 'lien manuel sans morceau commun : pas signalé');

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

  console.log('Rapprochement : mots courts, contenances, sans alcool, ventes uniques et liaisons douteuses protégés.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

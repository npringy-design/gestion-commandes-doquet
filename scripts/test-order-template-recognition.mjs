// Reconnaissance du fournisseur d'un PDF de trame. Exemples fictifs uniquement.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { loadOrderTemplateModules } from './helpers/load-order-template-modules.mjs';

const { modules, tempDir } = await loadOrderTemplateModules([
  'ratioImportNames',
  'orderTemplateProductMatching',
  'orderTemplateSupplierRecognition',
]);
try {
  const { recognizeTemplateSupplier, checkChosenSupplier, buildSupplierKnowledge, SUPPLIER_RECOGNITION_THRESHOLDS } = modules.orderTemplateSupplierRecognition;

  const names = (prefix, count) => Array.from({ length: count }, (_, index) => `${prefix} ${String.fromCharCode(97 + index)}${index} qualité`);
  const productsFor = (supplierId, prefix, count) => names(prefix, count).map((name, index) => ({
    id: `${supplierId}-${index}`, supplierId, name, searchName: '',
  }));
  const linesOf = (prefix, count, withCode = false) => names(prefix, count).map((article, index) => (
    withCode ? { article, code: `${prefix}${index}` } : { article }
  ));

  const products = [
    ...productsFor('boissons', 'boisson', 12),
    ...productsFor('epicerie', 'epicerie', 10),
  ];
  const input = (lines, extra = {}) => ({
    lines,
    supplierIds: ['boissons', 'epicerie', 'vide'],
    products,
    templatesBySupplier: {},
    ...extra,
  });

  // 1. Reconnu : le PDF correspond à un seul fournisseur, sans tenir compte de l'onglet ouvert.
  {
    const result = recognizeTemplateSupplier(input(linesOf('boisson', 12)));
    assert.equal(result.verdict, 'recognized');
    assert.equal(result.supplierId, 'boissons');
    assert.equal(result.ranking[0].coverage, 1);
    assert.equal(result.ranking[1].recognized, 0);
  }

  // 2. Texte nettoyé : majuscules, accents et ponctuation ne changent pas le résultat.
  {
    const upper = linesOf('boisson', 12).map((line) => ({ article: line.article.toUpperCase().replace(/É/g, 'E') }));
    assert.equal(recognizeTemplateSupplier(input(upper)).supplierId, 'boissons');
  }

  // 3. Seuils : au moins 3 lignes, 60 % du PDF, le deuxième au plus la moitié du premier.
  {
    assert.equal(SUPPLIER_RECOGNITION_THRESHOLDS.minRecognizedLines, 3);
    assert.equal(SUPPLIER_RECOGNITION_THRESHOLDS.minCoverage, 0.6);
    const twoLines = recognizeTemplateSupplier(input(linesOf('boisson', 2)));
    assert.equal(twoLines.verdict, 'uncertain', 'Moins de 3 lignes reconnues : incertain');
    const half = [...linesOf('boisson', 6), ...Array.from({ length: 6 }, (_, index) => ({ article: `produit inconnu numéro ${index}` }))];
    const halfResult = recognizeTemplateSupplier(input(half));
    assert.equal(halfResult.verdict, 'uncertain', '50 % reconnu : incertain');
    const sixtyPercent = [...linesOf('boisson', 8), ...Array.from({ length: 4 }, (_, index) => ({ article: `produit inconnu numéro ${index}` }))];
    assert.equal(recognizeTemplateSupplier(input(sixtyPercent)).verdict, 'recognized', 'Deux tiers reconnus : reconnu');
  }

  // 4. Deux fournisseurs aussi proches l'un que l'autre : incertain.
  {
    const shared = Array.from({ length: 6 }, (_, index) => `article commun ${String.fromCharCode(97 + index)}${index}`);
    const both = shared.map((name, index) => ({ id: `x${index}`, supplierId: 'boissons', name, searchName: '' }))
      .concat(shared.map((name, index) => ({ id: `y${index}`, supplierId: 'epicerie', name, searchName: '' })));
    const result = recognizeTemplateSupplier({ lines: shared.map((article) => ({ article })), supplierIds: ['boissons', 'epicerie'], products: both, templatesBySupplier: {} });
    assert.equal(result.verdict, 'uncertain');
    assert.equal(result.supplierId, undefined);
  }

  // 5. Fournisseur sans produit ni trame : jamais reconnu, mais la liste le contient.
  {
    const result = recognizeTemplateSupplier(input(linesOf('conserve', 8)));
    assert.equal(result.verdict, 'uncertain');
    assert.equal(result.ranking.some((score) => score.supplierId === 'vide'), true);
  }

  // 6. La trame enregistrée reconnaît un fournisseur sans produit (lignes sans produit comprises).
  {
    const rows = linesOf('conserve', 6).map((line, index) => ({ article: line.article, sourceCode: `C${index}` }));
    const result = recognizeTemplateSupplier(input(linesOf('conserve', 6, true).map((line, index) => ({ article: line.article, code: `C${index}` })), {
      templatesBySupplier: { vide: rows },
    }));
    assert.equal(result.verdict, 'recognized');
    assert.equal(result.supplierId, 'vide');
  }

  // 7. Lignes polluées : une ligne qui pointe vers un produit d'un autre fournisseur ou supprimé ne sert jamais.
  {
    const polluted = [
      ...linesOf('boisson', 6).map((line, index) => ({ article: line.article, productId: `boissons-${index}`, sourceCode: `B${index}` })),
      { article: 'ligne vers produit supprimé', productId: 'supprime', sourceCode: 'S1' },
    ];
    const knowledge = buildSupplierKnowledge('epicerie', products, polluted);
    assert.equal(knowledge.rows.length, 0);
    assert.equal(knowledge.ignoredRowCount, 7);
    const result = recognizeTemplateSupplier(input(linesOf('boisson', 6, true).map((line, index) => ({ article: `${line.article} renommé`, code: `B${index}` })), {
      templatesBySupplier: { epicerie: polluted },
    }));
    assert.notEqual(result.supplierId, 'epicerie', 'Une trame polluée ne fait jamais reconnaître le mauvais fournisseur');
    assert.equal(result.ranking.find((score) => score.supplierId === 'epicerie').ignoredRowCount, 7);
  }

  // 8. « Ce n'est pas lui » : le fournisseur écarté disparaît du résultat.
  {
    const result = recognizeTemplateSupplier(input(linesOf('boisson', 12), { rejectedSupplierIds: ['boissons'] }));
    assert.equal(result.verdict, 'uncertain');
    assert.equal(result.ranking.some((score) => score.supplierId === 'boissons'), false);
  }

  // 9. Fournisseur choisi à la main : alerte seulement si un autre est reconnu et que le choisi couvre moins de 20 %.
  {
    const lines = linesOf('boisson', 12);
    const alert = checkChosenSupplier(input(lines), 'epicerie');
    assert.equal(alert.kind, 'alert');
    assert.equal(alert.recognizedSupplierId, 'boissons');
    assert.equal(alert.chosenCoverage, 0);
    assert.equal(checkChosenSupplier(input(lines), 'boissons').kind, 'ok');
    assert.equal(checkChosenSupplier(input(linesOf('conserve', 8)), 'vide').kind, 'ok', 'Aucun fournisseur reconnu : pas d\'alerte (premier import)');
    const mixed = [...linesOf('boisson', 8), ...linesOf('epicerie', 4)];
    assert.equal(checkChosenSupplier(input(mixed), 'epicerie').kind, 'ok', 'Le fournisseur choisi couvre plus de 20 % : pas d\'alerte');
  }

  // 10. PDF vide : incertain, sans erreur.
  assert.equal(recognizeTemplateSupplier(input([])).verdict, 'uncertain');

  console.log('Reconnaissance du fournisseur : OK');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

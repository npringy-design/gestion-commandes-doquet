// Fournisseur de l'import d'une trame : décidé par le contenu du PDF et transmis explicitement.
// Exemples fictifs uniquement.
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { loadOrderTemplateModules } from './helpers/load-order-template-modules.mjs';
import { readOrderTemplateSources } from './helpers/order-template-sources.mjs';

const { modules, tempDir } = await loadOrderTemplateModules([
  'ratioImportNames',
  'orderTemplateProductMatching',
  'orderTemplateSupplierRecognition',
  'pdfTableLayout',
  'columnKeywords',
  'orderTemplateColumnRoles',
  'orderTemplateImportTarget',
  'orderTemplateSearch',
]);
try {
  const { resolveImportTarget, collectStoredRoleSets } = modules.orderTemplateImportTarget;

  const names = (prefix, count) => Array.from({ length: count }, (_, index) => `${prefix} ${String.fromCharCode(97 + index)}${index} qualité`);
  const productsFor = (supplierId, prefix, count) => names(prefix, count).map((name, index) => ({
    id: `${supplierId}-${index}`, supplierId, name, searchName: '',
  }));
  const products = [...productsFor('boissons', 'boisson', 12), ...productsFor('epicerie', 'epicerie', 10)];
  const base = (lines, extra = {}) => ({
    lines, supplierIds: ['boissons', 'epicerie'], products, templatesBySupplier: {}, ...extra,
  });
  const linesOf = (prefix, count) => names(prefix, count).map((article) => ({ article }));

  // 1. Le fournisseur vient du contenu du PDF : l'onglet Vente ratio (ici « epicerie ») n'entre pas
  //    dans la décision. Le même PDF va chez « boissons » quel que soit l'onglet.
  {
    const decision = resolveImportTarget(base(linesOf('boisson', 12)));
    assert.equal(decision.kind, 'recognized');
    assert.equal(decision.supplierId, 'boissons');
    // Aucune entrée de la fonction ne porte l'onglet partagé.
    assert.ok(!Object.keys(base([])).some((key) => /tab/i.test(key)));
  }

  // 2. Reconnaissance incertaine : on demande le fournisseur.
  {
    const decision = resolveImportTarget(base(linesOf('inconnu', 12)));
    assert.equal(decision.kind, 'ask');
  }

  // 3. Fournisseur choisi à la main mais contenu d'un autre : bloqué avec l'alerte.
  {
    const decision = resolveImportTarget(base(linesOf('boisson', 12), { chosenSupplierId: 'epicerie' }));
    assert.equal(decision.kind, 'alert');
    assert.equal(decision.recognizedSupplierId, 'boissons');
    assert.equal(decision.chosenSupplierId, 'epicerie');
  }

  // 4. Fournisseur choisi à la main, contenu cohérent ou inconnu : accepté.
  {
    assert.equal(resolveImportTarget(base(linesOf('boisson', 12), { chosenSupplierId: 'boissons' })).kind, 'chosen');
    assert.equal(resolveImportTarget(base(linesOf('inconnu', 12), { chosenSupplierId: 'epicerie' })).kind, 'chosen');
  }

  // 5. « Ce n'est pas lui » : le fournisseur écarté n'est plus proposé.
  {
    const decision = resolveImportTarget(base(linesOf('boisson', 12), { rejectedSupplierIds: ['boissons'] }));
    assert.notEqual(decision.supplierId, 'boissons');
  }

  // 6. Rôles mémorisés : jeux de rôles distincts, sans doublon, seulement ceux qui s'appliquent.
  {
    const headers = ['Article', 'Stock', 'Colisage'];
    const fallback = ['ignore', 'ignore', 'ignore'];
    const a = { article: 'article', stock: 'storageUnit', colisage: 'packagingUnit' };
    const b = { article: 'article', stock: 'storageUnit', colisage: 'ignore' };
    const sets = collectStoredRoleSets({ s1: a, s2: { ...a }, s3: b, s4: { autre: 'article' }, s5: null }, headers, fallback);
    assert.deepEqual(sets, [
      ['article', 'storageUnit', 'packagingUnit'],
      ['article', 'storageUnit', 'ignore'],
    ]);
  }

  // 7. La page : fournisseur transmis explicitement, plus d'onglet partagé, un seul bouton d'import.
  {
    const page = readOrderTemplateSources();
    assert.doesNotMatch(page, /ratioTab|setRatioTab/, 'La page ne lit ni ne change l’onglet fournisseur partagé');
    assert.match(page, /const startReview = useCallback\(\(imported: ImportedPdf, supplierId: string, recognized: boolean\)/, 'Le fournisseur est transmis explicitement à l’écran de vérification');
    assert.match(page, /resolveImportTarget\(/);
    assert.equal((page.match(/>\s*Importer un PDF|'Importer un PDF'/g) ?? []).length, 1, 'Un seul bouton « Importer un PDF »');
    assert.doesNotMatch(page, /Vider le tableau/);
    assert.match(page, /Nouvelle trame reçue \?/);
    assert.match(page, /Tes fournisseurs/);
    assert.match(page, /à traiter, affichés en premier/);
    assert.match(page, /Tes corrections s’enregistrent toutes seules\./);
  }

  // 8. Recherche sans accents ni majuscules ; nom de produit lisible en entier ; alerte et refus.
  {
    const { matchesSearch } = modules.orderTemplateSearch;
    assert.equal(matchesSearch('Crème fraîche épaisse 30%', 'creme'), true);
    assert.equal(matchesSearch('Crème fraîche', 'CRÈME   FRAICHE'), true);
    assert.equal(matchesSearch('Crème fraîche', 'beurre'), false);
    assert.equal(matchesSearch('Crème fraîche', '  '), true);
    const page = readOrderTemplateSources();
    const grow = readFileSync(join(process.cwd(), 'src', 'components', 'orderTemplate', 'AutoGrowTextarea.tsx'), 'utf8');
    assert.match(grow, /overflow-hidden/);
    assert.match(grow, /scrollHeight/);
    assert.match(page, /<col className="w-1\/2" \/>/, 'Colonne Produit : la moitié du tableau');
    assert.match(page, /Choisir un autre PDF/);
    assert.match(page, /Choisir un autre fournisseur/);
    assert.match(page, /Choisis le fournisseur :/);
  }

  console.log('Import de la trame : fournisseur reconnu, choisi ou bloqué, transmis explicitement : OK');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

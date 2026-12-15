// Rapprochement des lignes d'un PDF de trame avec les produits d'un fournisseur.
// Exemples fictifs uniquement : aucune donnée réelle n'est recopiée dans le dépôt.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { loadOrderTemplateModules } from './helpers/load-order-template-modules.mjs';

const { modules, tempDir } = await loadOrderTemplateModules(['ratioImportNames', 'orderTemplateProductMatching']);
try {
  const { matchImportLines } = modules.orderTemplateProductMatching;
  const match = (lines, products, rows = [], mode = 'reimport') => matchImportLines(
    lines.map((line) => (typeof line === 'string' ? { article: line } : line)),
    { products, rows },
    { mode },
  );
  const product = (id, name, searchName = '') => ({ id, name, searchName });

  // --- Sûr : code source, nom, alias, ligne de trame -------------------------------------------
  {
    const products = [product('p1', 'cola vc', 'Cola 33cl vc'), product('p2', 'tonic vc', 'Tonic 25cl vc')];
    const byAlias = match(['COLA 33 CL VC'], products).matches[0];
    assert.equal(byAlias.level, 'sure', 'Même texte nettoyé qu\'un alias : sûr');
    assert.equal(byAlias.preselectedProductId, 'p1');

    const rows = [{ productId: 'p2', article: 'Tonic indien bouteille 25 cl', sourceCode: '5551' }];
    const byCode = match([{ article: 'Libellé entièrement renommé', code: '5551' }], products, rows).matches[0];
    assert.equal(byCode.level, 'sure', 'Même code source qu\'une ligne de trame : sûr, même si le libellé a changé');
    assert.equal(byCode.preselectedProductId, 'p2');
    assert.deepEqual(byCode.reasons, ['code']);

    const byRow = match(['Tonic indien bouteille 25 cl'], products, rows).matches[0];
    assert.equal(byRow.level, 'sure', 'Même article qu\'une ligne de trame : sûr');
  }

  // --- Mémorisation par la ligne de trame, jamais par searchName ----------------------------------
  {
    const products = [product('p1', 'sirop fraise')];
    const before = match(['Sirop de fraise bouteille 100 cl MARQUE'], products).matches[0];
    assert.notEqual(before.level, 'sure', 'Avant mémorisation : jamais sûr');
    assert.equal(products[0].searchName, '', 'Le rapprochement ne modifie jamais searchName');
    const memorized = [{ productId: 'p1', article: 'Sirop de fraise bouteille 100 cl MARQUE', sourceCode: '77' }];
    assert.equal(match(['Sirop de fraise bouteille 100 cl MARQUE'], products, memorized).matches[0].level, 'sure');
    assert.equal(match([{ article: 'Autre texte', code: '77' }], products, memorized).matches[0].level, 'sure');
  }

  // --- Probable : mêmes mots, même contenance, un seul candidat -------------------------------------
  {
    const products = [product('p1', 'cola vc', 'Cola 33cl vc'), product('p2', 'cola zero vc', 'Cola zero 33cl vc')];
    const result = match(['Cola VC bouteille 33 cl MARQUE'], products).matches[0];
    assert.equal(result.level, 'toConfirm', 'Un mot de marque en plus : à confirmer, jamais probable');
    const exact = match(['Cola vc bouteille 33 cl'], products).matches[0];
    assert.equal(exact.level, 'probable', 'Mêmes mots significatifs et même contenance : probable');
    assert.equal(exact.preselectedProductId, 'p1');
    assert.equal(exact.candidates[0].productId, 'p1', 'Le candidat aux mêmes mots passe devant celui qui a un mot en plus');
  }

  // --- Formats : jamais rapprochés, ou à confirmer -------------------------------------------------
  {
    const products = [product('p25', 'limonade 25cl'), product('p33', 'limonade 33cl'), product('pf', 'bière blonde fût 20l'), product('pb', 'bière blonde bouteille 33cl')];
    const l25 = match(['Limonade bouteille 25 cl'], products).matches[0];
    assert.deepEqual(l25.candidates.map((candidate) => candidate.productId), ['p25'], '25 cl ne propose jamais 33 cl');
    const l100 = match(['Limonade bouteille 100 cl'], products).matches[0];
    assert.equal(l100.level, 'none', 'Contenance lue et différente : aucun candidat');
    const keg = match(['Bière blonde fût 20 L'], products).matches[0];
    assert.equal(keg.candidates.some((candidate) => candidate.productId === 'pb'), false, 'Un fût ne devient jamais une bouteille');
    assert.equal(keg.preselectedProductId, 'pf');
    const bottle = match(['Bière blonde bouteille 33 cl'], products).matches[0];
    assert.equal(bottle.candidates.some((candidate) => candidate.productId === 'pf'), false, 'Une bouteille ne devient jamais un fût');
  }
  {
    // « Fût » absent d'un côté : à confirmer, pas « aucun ».
    const products = [product('p1', 'bière brune 20l')];
    const result = match(['Bière brune fût 20 L'], products).matches[0];
    assert.equal(result.level, 'toConfirm');
    assert.equal(result.candidates[0].productId, 'p1');
    assert.equal(result.candidates[0].format, 'unknown');
  }
  {
    // Contenance absente du nom du produit : jamais probable, à confirmer.
    const result = match(['Eau plate bouteille 50 cl'], [product('p1', 'eau plate')]).matches[0];
    assert.equal(result.level, 'toConfirm');
    assert.equal(result.preselectedProductId, 'p1');
  }
  {
    // Nom et alias de contenances différentes : le nom prime et la ligne reste à confirmer.
    const products = [product('p1', 'bière ambrée 20l', 'Bière ambrée fût 30 L')];
    const l20 = match(['Bière ambrée fût 20 L'], products).matches[0];
    assert.equal(l20.level, 'toConfirm');
    assert.equal(l20.preselectedProductId, 'p1');
    assert.ok(l20.reasons.includes('format-conflict'));
    const l30 = match(['Bière ambrée fût 30 L'], products).matches[0];
    assert.equal(l30.candidates.length, 0, 'Le nom prime : 30 L n\'est pas la contenance du produit (20 l)');
    const exactAlias = match(['Bière ambrée fût 30 L'], [product('p1', 'bière ambrée', 'Bière ambrée fût 30 L')]).matches[0];
    assert.equal(exactAlias.level, 'sure');
  }
  {
    // « PET L » se lit comme un litre.
    const products = [product('p1', 'jus 25cl', 'Nectar poire VP bouteille 25 cl'), product('p2', 'jus 1l', 'Nectar poire bouteille 100 cl')];
    const result = match(['Nectar poire PET L'], products).matches[0];
    assert.equal(result.preselectedProductId, 'p2');
    assert.equal(result.candidates.some((candidate) => candidate.productId === 'p1'), false);
  }

  // --- Ordre des propositions et présélection --------------------------------------------------------
  {
    const products = [product('p1', 'sirop de framboise', 'Sirop framboise 100cl'), product('p2', 'purée de framboise')];
    const result = match(['Sirop framboise bouteille 100 cl MARQUE'], products).matches[0];
    assert.equal(result.candidates[0].productId, 'p1');
    assert.equal(result.preselectedProductId, 'p1');
    assert.equal(result.level, 'toConfirm');
  }
  {
    // Égalité parfaite : aucune présélection.
    const products = [product('p1', 'tonic'), product('p2', 'tonic')];
    const result = match(['Tonic'], [product('p1', 'tonic indien'), product('p2', 'tonic citron')]).matches[0];
    assert.equal(result.preselectedProductId, undefined, 'Deux candidats à égalité : aucune présélection');
    assert.equal(result.level, 'toConfirm');
    const tied = match(['Tonic classique'], [product('a', 'tonic classique'), product('b', 'tonic classique')]).matches[0];
    assert.equal(tied.preselectedProductId, undefined);
    assert.equal(products.length, 2);
  }
  {
    // Seul un candidat dont tous les mots sont retrouvés est présélectionné (jamais une simple ressemblance).
    const products = [product('p1', 'bière blonde pale ale')];
    const result = match(['Bière blonde brasserie locale IPA bouteille 33 cl'], products).matches[0];
    assert.equal(result.preselectedProductId, undefined);
    assert.equal(result.level === 'toConfirm' || result.level === 'none', true);
  }
  {
    // Mots accolés par le PDF.
    const result = match(['Fuzetea pêche bouteille 25 cl'], [product('p1', 'fuze tea pêche 25cl')]).matches[0];
    assert.equal(result.preselectedProductId, 'p1');
  }

  // --- Deux lignes pour un même produit --------------------------------------------------------------
  {
    const products = [product('p1', 'bière 20l')];
    const result = match(['Bière blonde fût 20 L', 'Bière brune fût 20 L'], products).matches;
    assert.equal(result.every((item) => item.level === 'toConfirm'), true);
    assert.equal(result.every((item) => item.preselectedProductId === undefined), true, 'Revendication à égalité : aucune présélection');
    assert.ok(result[0].reasons.includes('duplicate-claim'));
  }
  {
    // La revendication la plus forte garde sa proposition, l'autre la perd.
    const products = [product('p1', 'bière blonde 1664')];
    const [strong, weak] = match(['Bière blonde 1664 fût 20 L', 'Bière blonde 1664 brune fût 20 L'], products).matches;
    assert.equal(strong.preselectedProductId, 'p1');
    assert.equal(weak.preselectedProductId, undefined);
    assert.ok(weak.reasons.includes('duplicate-claim'));
  }

  // --- Premier import : jamais de doublon silencieux ---------------------------------------------------
  {
    const products = [product('p1', 'cola vc'), product('p2', 'tonic vc')];
    const lines = ['Cola vc bouteille 33 cl', 'Sirop de menthe 70 cl'];
    const first = match(lines, products, [], 'first');
    assert.equal(first.matches[1].level, 'toConfirm', 'Ligne sans correspondance, produits non reliés : à confirmer');
    assert.ok(first.matches[1].reasons.includes('unlinked-products-remain'));
    assert.deepEqual(first.unlinkedProductIds.sort(), ['p1', 'p2'].filter((id) => id !== first.matches[0].preselectedProductId || first.matches[0].level === 'toConfirm').sort());
    const reimport = match(lines, products, [], 'reimport');
    assert.equal(reimport.matches[1].level, 'none', 'Réimport : une ligne sans correspondance reste un nouveau produit');
    const allLinked = match(['Cola vc'], [product('p1', 'cola vc')], [], 'first');
    assert.equal(allLinked.matches[0].level, 'sure');
    const nothingLeft = match(['Cola vc', 'Autre produit'], [product('p1', 'cola vc')], [], 'first');
    assert.equal(nothingLeft.matches[1].level, 'none', 'Plus aucun produit non relié : nouveau produit sans question');
  }
  {
    // Les plus proches candidats sont proposés sans présélection.
    const products = [product('p1', 'sirop vanille 70cl'), product('p2', 'tonic')];
    const result = match(['Sirop vanille bouteille 100 cl'], products, [], 'first').matches[0];
    assert.equal(result.level, 'toConfirm');
    assert.equal(result.preselectedProductId, undefined);
  }

  // --- Lignes de trame sans produit --------------------------------------------------------------------
  {
    const rows = [{ article: 'Article importé sans produit', sourceCode: '9' }];
    const result = match(['Article importé sans produit'], [], rows).matches[0];
    assert.equal(result.level, 'sure');
    assert.equal(result.preselectedProductId, undefined);
    assert.equal(result.candidates.length, 0, 'Une ligne sans produit n\'est jamais proposée comme candidat');
  }

  // --- Ligne vide ----------------------------------------------------------------------------------------
  assert.equal(match(['   '], [product('p1', 'x')]).matches[0].level, 'none');

  console.log('Rapprochement des lignes de trame : OK');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

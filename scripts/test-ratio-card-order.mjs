import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourcePath = join(process.cwd(), 'src', 'utils', 'productOrder.ts');
const pageSource = readFileSync(join(process.cwd(), 'src', 'pages', 'RatiosPage.tsx'), 'utf8');
const actionsSource = readFileSync(join(process.cwd(), 'src', 'hooks', 'useProductActions.ts'), 'utf8');
const source = readFileSync(sourcePath, 'utf8');
const tempDir = mkdtempSync(join(tmpdir(), 'gestion-ratio-card-order-'));

try {
  const { outputText, diagnostics = [] } = ts.transpileModule(source, {
    fileName: sourcePath,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: false,
    },
  });
  assert.equal(
    diagnostics.length,
    0,
    diagnostics.map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')).join('\n'),
  );

  const compiledPath = join(tempDir, 'productOrder.mjs');
  writeFileSync(compiledPath, outputText, 'utf8');
  const { sortVisibleItemsAlphabetically } = await import(pathToFileURL(compiledPath).href);

  // L'ordre de la page est celui de la page de commande : la liste des produits, sans re-tri.
  assert.equal(typeof (await import(pathToFileURL(compiledPath).href)).orderProductsByTemplate, 'undefined', 'Plus de re-tri par la trame (triée par nom)');
  assert.doesNotMatch(pageSource, /orderProductsByTemplate|\.sort\(/, 'La page ne re-trie pas les produits');
  assert.match(pageSource, /const orderedProducts = React\.useMemo\(\s*\(\) => visibleProductsOf\(safeRatioTab\)/, 'Ordre = liste des produits du fournisseur, comme la page de commande');
  const orderPageSource = readFileSync(join(process.cwd(), 'src', 'pages', 'SupplierOrderPage.tsx'), 'utf8');
  assert.match(orderPageSource, /const displayedProducts = products\.filter\(p => p\.supplierId === currentSupplierId\);/, 'La page de commande lit la même liste, sans tri');

  // Le tri A→Z de la page Commandes reste disponible.
  const named = [{ id: '2', name: 'B' }, { id: '1', name: 'A' }];
  assert.deepEqual(sortVisibleItemsAlphabetically(named, ['1', '2']).map(item => item.id), ['1', '2']);

  // Un produit ajouté à la main va en fin de liste (ratioProductOrder suit la liste des produits).
  assert.match(actionsSource, /setProducts\(\(prev\) => \[\.\.\.prev, newProd\]\)/, 'Ajout en fin de liste');
  assert.doesNotMatch(actionsSource, /\[newProd, \.\.\.prev\]/);
  assert.doesNotMatch(actionsSource, /window\.prompt|jumpProductTo/, 'Plus de question de position à la création');

  // Retraits de la page : glisser-déposer, tri A→Z, sélection, tuiles de mois qui figent.
  [
    /draggable/, /onDragStart/, /onDrop/, /Maintenir et déplacer/, /Ordre : #/,
    /Trier A→Z/, /Tout sélectionner/, /Supprimer produit/, /selectedProductIds/, /toggleProductSelection/,
    /Figer les mois de vente/, /toggleValidateMonth/, /Produits non liés/, /À revoir/,
  ].forEach((forbidden) => {
    assert.doesNotMatch(pageSource, forbidden, `La page ne contient plus ${forbidden}`);
  });

  // Vocabulaire visible : aucun des anciens termes techniques à l'écran.
  const visibleStrings = [pageSource, readFileSync(join(process.cwd(), 'src', 'components', 'RatiosReviewPanel.tsx'), 'utf8')]
    .flatMap(text => [...text.matchAll(/(?<!=)>\s*([^<>{}=;]+?)\s*</g)].map(match => match[1])
      .concat([...text.matchAll(/(?:placeholder|title|aria-label)="([^"]+)"/g)].map(match => match[1])));
  visibleStrings.forEach((text) => {
    assert.doesNotMatch(text, /alias|÷ ?KG|nom attendu|conso|libellé/i, `Terme technique visible : ${text}`);
  });

  console.log('Ordre ratio OK : même ordre que la page de commande, ajout en fin, glisser-déposer et sélection retirés.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

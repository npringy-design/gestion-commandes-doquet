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
  const componentSource = (name) => readFileSync(join(process.cwd(), 'src', 'components', name), 'utf8');
  const visibleStrings = [pageSource, ...['RatiosReviewPanel.tsx', 'RatiosTable.tsx', 'RatioProductPanel.tsx', 'RatioDivisorEditor.tsx'].map(componentSource)]
    .flatMap(text => [...text.matchAll(/(?<!=)>\s*([^<>{}=;]+?)\s*</g)].map(match => match[1])
      .concat([...text.matchAll(/(?:placeholder|title|aria-label)="([^"]+)"/g)].map(match => match[1])));
  visibleStrings.forEach((text) => {
    assert.doesNotMatch(text, /alias|÷ ?KG|nom attendu|conso|libellé/i, `Terme technique visible : ${text}`);
  });

  // Bloc « À vérifier » : branché sur le modèle de cartes, toutes les lignes affichées (aucun « Voir les N autres »), boutons de 40 px.
  const panelSource = readFileSync(join(process.cwd(), 'src', 'components', 'RatiosReviewPanel.tsx'), 'utf8');
  assert.match(pageSource, /buildReviewCards\(\{\s*products: orderedProducts,/, 'Les cartes viennent des mêmes produits que le badge, dans l’ordre de la page');
  assert.doesNotMatch(panelSource, /VISIBLE_CARDS|Voir les|Voir moins|slice\(0,/, 'Toutes les lignes À vérifier sont affichées');
  assert.match(panelSource, /Nom changé ce mois \(avant : \$\{card\.previousName\}\)/, 'Renommage automatique : phrase « Nom changé ce mois (avant : … ) »');
  assert.match(panelSource, /Déjà relié à \$\{main\.claimedBy\}/, 'Nom déjà relié : mention affichée');
  assert.match(panelSource, /data-primary-validate/, 'La ligne sûre porte le bouton plein « Valider »');
  ['Changer', 'Rechercher un autre nom du fichier', 'Rechercher un nom du fichier', 'Pas vendu', 'Valider'].forEach((label) => {
    assert.ok((panelSource + componentSource('RatioDivisorEditor.tsx')).includes(label), `Bouton « ${label} »`);
  });
  // Boutons et champs de 44 px minimum dans le bloc.
  const classNames = [...panelSource.matchAll(/(?:className|Class)=?\s*[:=]?\s*[`'"]([^`'"]*(?:min-h|<button)[^`'"]*)[`'"]/g)].map(match => match[1]);
  assert.ok(classNames.length > 0);
  assert.match(panelSource, /const outlineButtonClass =\s*'min-h-\[40px\]/);
  assert.match(panelSource, /const primaryButtonClass =\s*'min-h-\[40px\]/);
  assert.match(panelSource, /md:grid-cols-\[minmax\(0,1fr\)_minmax\(0,1fr\)_228px\]/, 'Colonnes produit / nom trouvé égales, Action fixe 228 px (2 × 110 px + 8 px)');
  assert.doesNotMatch(panelSource, /text-\[(?:[0-9]|1[0-3])px\]/, 'Aucun texte sous 14 px dans le bloc');
  assert.doesNotMatch(panelSource, /h-\[(?:[0-9]|[1-2][0-9]|3[0-9])px\]/, 'Aucune hauteur fixe sous 40 px dans le bloc');
  // Vocabulaire : aucun terme technique dans les textes du bloc, y compris les libellés définis en constantes.
  const quoted = [...panelSource.matchAll(/'((?:[^'\\\n]|\\.)+)'|"([^"\n]+)"/g)].map(match => match[1] ?? match[2]);
  quoted.filter(text => /\s/.test(text) || /^[A-ZÀ-Ý]/.test(text)).forEach((text) => {
    assert.doesNotMatch(text, /alias|÷ ?KG|nom attendu|conso|libellé/i, `Terme technique dans le bloc : ${text}`);
  });

  console.log('Ordre ratio OK : même ordre que la page de commande, ajout en fin, glisser-déposer et sélection retirés.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

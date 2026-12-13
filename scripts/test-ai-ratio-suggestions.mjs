import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const read = (...parts) => readFileSync(join(root, ...parts), 'utf8');
const tempDir = mkdtempSync(join(tmpdir(), 'gestion-ai-ratio-'));

const transpile = (source, fileName) => {
  const { outputText, diagnostics = [] } = ts.transpileModule(source, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  });
  assert.equal(diagnostics.length, 0, diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
  return outputText;
};

try {
  const functionDir = join('supabase', 'functions', 'suggest-ratio-links');
  const validateSource = read(functionDir, 'validate.ts');
  const indexSource = read(functionDir, 'index.ts');
  writeFileSync(join(tempDir, 'validate.mjs'), transpile(validateSource, 'validate.ts'), 'utf8');
  const v = await import(pathToFileURL(join(tempDir, 'validate.mjs')).href);

  // Le module client est chargé sans le client Supabase ni import.meta.
  const clientSource = read('src', 'utils', 'aiLinkSuggestions.ts')
    .replace("import { supabase } from '../lib/supabaseClient';", 'const supabase = null;')
    .replace(/import\.meta\.env\.VITE_AI_TEST_USER_ID/g, 'globalThis.__TEST_AI_USER');
  writeFileSync(join(tempDir, 'client.mjs'), transpile(clientSource, 'aiLinkSuggestions.ts'), 'utf8');
  const client = await import(pathToFileURL(join(tempDir, 'client.mjs')).href);

  // --- Validation de la requête (produits à revoir -> libellés d'inventaire) ---
  const products = [
    { ref: 'P1', name: 'Nectar ananas', expectedName: 'Nectar ananas VP', packaging: 'carton x 6' },
    { ref: 'P2', name: 'Fuze Tea pêche 50 cl', expectedName: '', packaging: '' },
  ];
  assert.equal(v.parseRequest(null).ok, false);
  assert.equal(v.parseRequest({ labels: [], products }).ok, false, 'Sans libellé, rien à parcourir');
  assert.equal(v.parseRequest({ labels: ['a'], products: [] }).ok, false, 'Sans produit à revoir, rien à chercher');
  assert.equal(
    v.parseRequest({ labels: Array.from({ length: 601 }, (_, i) => `libellé ${i}`), products }).ok,
    false,
    'Plus de 600 libellés par appel est refusé',
  );
  assert.equal(
    v.parseRequest({
      labels: ['a'],
      products: Array.from({ length: 26 }, (_, i) => ({ ref: `P${i}`, name: `Produit ${i}` })),
    }).ok,
    false,
    'Plus de 25 produits par appel est refusé',
  );
  const ok = v.parseRequest({ labels: ['  Nectar   ananas VP ', 'Nectar ananas VP', 12], products });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value.labels, ['Nectar ananas VP'], 'Les libellés sont nettoyés et dédoublonnés');
  const withExtra = v.parseRequest({
    labels: ['x'],
    products: [{ ref: 'P1', name: 'Nom', packaging: 'colis', id: 'custom-123', siteId: 'hippo_thillois' }],
  });
  assert.deepEqual(
    Object.keys(withExtra.value.products[0]).sort(),
    ['expectedName', 'name', 'packaging', 'ref'],
    'Seuls référence, noms et conditionnement sont retenus : ni identifiant interne ni site',
  );

  // --- Nettoyage de la réponse du modèle ------------------------------------
  const request = { labels: ['Nectar ananas VP', 'Fuze Tea 25 cl'], products };
  const clean = v.sanitizeSuggestions([
    { product_ref: 'P1', label: 'Nectar ananas VP', divisor: 0.15, confidence: 'low' },
    { product_ref: 'P1', label: 'Fuze Tea 25 cl' },
    { product_ref: 'P2', label: 'Libellé inventé' },
    { product_ref: 'P9', label: 'Fuze Tea 25 cl' },
    { product_ref: 'P2', label: 'Fuze Tea 25 cl' },
  ], request);
  assert.deepEqual(clean, [
    { productRef: 'P1', label: 'Nectar ananas VP' },
    { productRef: 'P2', label: 'Fuze Tea 25 cl' },
  ], 'Libellé inventé, référence inconnue et doublon par produit écartés ; ni diviseur ni confiance renvoyés');
  assert.deepEqual(v.sanitizeSuggestions("n'importe quoi", request), []);
  assert.doesNotMatch(validateSource, /divisor/i, 'Le diviseur est retiré de la fonction IA');
  assert.match(v.SYSTEM_PROMPT, /UNIQUEMENT quand une information du libellé CONTREDIT/, 'Refus seulement sur contradiction');
  assert.match(v.SYSTEM_PROMPT, /ABSENTE du libellé[^\n]*N'est pas une contradiction|ABSENTE du libellé[^\n]*PAS une contradiction/i, 'Information absente = pas une contradiction');
  assert.match(v.SYSTEM_PROMPT, /Beurre doux plaque 250 g », libellé « Beurre doux » : OUI/);
  assert.match(v.SYSTEM_PROMPT, /libellé « Beurre doux 500g » : NON/);
  assert.match(v.SYSTEM_PROMPT, /bte = canette\/boîte, vp\/vc = verre, pet = plastique/, 'bte/vp/vc/pet indiquent le conditionnement');
  assert.match(v.SYSTEM_PROMPT, /Ignore uniquement : carton, colis, sachet/);
  assert.doesNotMatch(v.SYSTEM_PROMPT, /Ignore[^\n]*(bte|pet|vp|vc|bouteille)/, 'Les indicateurs de conditionnement ne sont plus ignorés');
  assert.match(v.SYSTEM_PROMPT, /Coca cola VC bouteille 33 cl », libellé « Coca cola bte 33cl » : NON/);
  const examplesAt = v.SYSTEM_PROMPT.indexOf('Exemples :');
  assert.ok(v.SYSTEM_PROMPT.indexOf("N'invente rien") < examplesAt, 'La règle « n’invente rien » est hors de la liste des exemples');
  assert.match(v.SYSTEM_PROMPT, /Sirop de cannelle 70 cl », libellé « Sirop noisette 70cl » : NON/);

  // --- Erreurs ---------------------------------------------------------------
  assert.equal(v.classifyAnthropicFailure(400, '{"message":"Your credit balance is too low"}'), 'credits');
  assert.equal(v.classifyAnthropicFailure(429, ''), 'rate_limit');
  assert.equal(v.classifyAnthropicFailure(500, ''), 'upstream');
  assert.match(v.FAILURE_MESSAGES.credits, /liaison manuelle reste disponible/);
  assert.match(v.FAILURE_MESSAGES.timeout, /liaison manuelle reste disponible/);

  // --- Lots et références côté client ---------------------------------------
  const many = Array.from({ length: 60 }, (_, i) => `p${i}`);
  assert.deepEqual(client.splitIntoBatches(many).map(b => b.length), [25, 25, 10], 'Lots de 25 produits maximum');
  const built = client.buildAiProducts([
    { id: 'custom-1699-1', name: 'Nectar ananas', expectedName: 'Nectar ananas VP', packagingUnit: 'carton x 6', packaging: 6 },
    { id: 'custom-1699-2', name: 'Fuze Tea', expectedName: 'Fuze Tea', packagingUnit: '', packaging: 12 },
  ]);
  assert.deepEqual(built.aiProducts, [
    { ref: 'P1', name: 'Nectar ananas', expectedName: 'Nectar ananas VP', packaging: 'carton x 6' },
    { ref: 'P2', name: 'Fuze Tea', expectedName: 'Fuze Tea', packaging: 'conditionnement x 12' },
  ]);
  assert.equal(built.idByRef.get('P2'), 'custom-1699-2');
  assert.equal(client.isAiTestUser('u1'), false, 'Sans VITE_AI_TEST_USER_ID la fonctionnalité est éteinte');
  globalThis.__TEST_AI_USER = 'u1';
  assert.equal(client.isAiTestUser('u1'), true);
  assert.equal(client.isAiTestUser('u2'), false, 'Un autre compte ne voit pas le bouton');
  delete globalThis.__TEST_AI_USER;

  // --- Garde-fous sur les sources -------------------------------------------
  assert.match(indexSource, /status|403/);
  assert.match(indexSource, /return json\(403,/, 'Un autre utilisateur reçoit 403');
  assert.match(indexSource, /Deno\.env\.get\('AI_TEST_USER_ID'\)/);
  assert.match(indexSource, /Deno\.env\.get\('ANTHROPIC_API_KEY'\)/);
  assert.match(indexSource, /claude-sonnet-5-5/);
  assert.match(indexSource, /tool_choice: \{ type: 'auto' \}/, 'tool_choice forcé incompatible avec le thinking de sonnet-5-5');
  assert.match(indexSource, /console\.error\('anthropic_error', response\.status, text\.slice\(0, 500\)\)/, 'Corps d’erreur tronqué journalisé');
  assert.doesNotMatch(indexSource, /console\.(error|log)\([^)]*(apiKey|headers)/, 'Ni clé ni en-têtes dans les journaux');
  assert.match(indexSource, /!toolUse\?\.input\) return failure\(502, 'invalid_response'\)/, 'Sans tool_use : invalid_response');
  assert.match(indexSource, /AbortController/, 'Un délai maximal est prévu côté fonction');
  assert.doesNotMatch(indexSource, /sk-ant-/, 'Aucune clé en dur');
  assert.match(read('supabase', 'config.toml'), /\[functions\.suggest-ratio-links\]\s*verify_jwt = true/);

  const frontFiles = ['src/utils/aiLinkSuggestions.ts', 'src/components/RatiosReviewPanel.tsx', 'src/pages/RatiosPage.tsx']
    .map(file => read(...file.split('/')));
  frontFiles.forEach(source => {
    assert.doesNotMatch(source, /ANTHROPIC_API_KEY|api\.anthropic\.com|sk-ant-/, 'Aucune clé ni appel Anthropic côté front');
  });
  const page = read('src', 'pages', 'RatiosPage.tsx');
  assert.match(page, /ai=\{aiAllowed \? \{/, 'La recherche IA n’apparaît que pour le compte autorisé');
  assert.equal(existsSync(join(root, 'src', 'components', 'AiSuggestionsPanel.tsx')), false, 'Plus de panneau IA séparé');
  assert.match(
    page,
    /acceptAiSuggestion[\s\S]{0,300}state\.addRatioAlias\(productId, label\)/,
    'Valider une suggestion passe par addRatioAlias, comme « C’est celui-ci »',
  );
  assert.doesNotMatch(
    page.slice(page.indexOf('const runAiSuggestions'), page.indexOf('const acceptAiSuggestion')),
    /addRatioAlias|setProducts/,
    'Lancer la recherche ne lie jamais rien',
  );
  assert.match(page, /requestAiSuggestions\(aiProducts, reviewOrphanNames\)/, 'Sens unique : produits à revoir -> libellés');
  const reviewPanel = read('src', 'components', 'RatiosReviewPanel.tsx');
  assert.match(reviewPanel, /Aucun libellé trouvé \(IA\)/);
  assert.match(reviewPanel, />\s*IA\s*</, 'Le candidat IA est marqué « IA »');
  assert.equal(
    /ai-assistant/.test(read('src', 'utils', 'aiLinkSuggestions.ts')),
    false,
    'api/ai-assistant.ts n’est pas utilisé',
  );

  console.log('Suggestions IA OK : produits -> libellés, lots de 25, réponses nettoyées, erreurs claires, accès restreint, liaison au clic.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

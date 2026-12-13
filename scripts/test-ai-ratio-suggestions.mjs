import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

  // --- Validation de la requête ---------------------------------------------
  const products = [
    { ref: 'P1', name: 'Nectar ananas', packaging: 'carton x 6' },
    { ref: 'P2', name: 'Fuze Tea pêche 50 cl', packaging: '' },
  ];
  assert.equal(v.parseRequest(null).ok, false);
  assert.equal(v.parseRequest({ labels: [], products }).ok, false, 'Sans libellé, rien à traiter');
  assert.equal(v.parseRequest({ labels: ['a'], products: [] }).ok, false, 'Sans produit, rien à comparer');
  assert.equal(
    v.parseRequest({ labels: Array.from({ length: 101 }, (_, i) => `libellé ${i}`), products }).ok,
    false,
    'Plus de 100 libellés par appel est refusé',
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
    ['name', 'packaging', 'ref'],
    'Seuls référence, nom et conditionnement sont retenus : ni identifiant interne ni site',
  );

  // --- Nettoyage de la réponse du modèle ------------------------------------
  const request = { labels: ['Nectar ananas VP', 'Fuze Tea 25 cl'], products };
  const clean = v.sanitizeSuggestions([
    { label: 'Nectar ananas VP', product_ref: 'P1', confidence: 'high', divisor: 0.15 },
    { label: 'Nectar ananas VP', product_ref: 'P2', confidence: 'high' },
    { label: 'Libellé inventé', product_ref: 'P1', confidence: 'high' },
    { label: 'Fuze Tea 25 cl', product_ref: 'P9', confidence: 'high' },
    { label: 'Fuze Tea 25 cl', product_ref: 'P2', confidence: 'certain' },
    { label: 'Fuze Tea 25 cl', product_ref: 'P2', confidence: 'low', divisor: -3 },
  ], request);
  assert.deepEqual(clean.map(s => [s.label, s.productRef, s.confidence, s.divisor]), [
    ['Nectar ananas VP', 'P1', 'high', 0.15],
    ['Fuze Tea 25 cl', 'P2', 'low', null],
  ], 'Libellés/références inconnus, doublons, confiances et diviseurs invalides sont écartés');
  assert.deepEqual(v.sanitizeSuggestions('n\'importe quoi', request), []);

  // --- Erreurs ---------------------------------------------------------------
  assert.equal(v.classifyAnthropicFailure(400, '{"message":"Your credit balance is too low"}'), 'credits');
  assert.equal(v.classifyAnthropicFailure(429, ''), 'rate_limit');
  assert.equal(v.classifyAnthropicFailure(500, ''), 'upstream');
  assert.match(v.FAILURE_MESSAGES.credits, /liaison manuelle reste disponible/);
  assert.match(v.FAILURE_MESSAGES.timeout, /liaison manuelle reste disponible/);

  // --- Lots et références côté client ---------------------------------------
  const labels = Array.from({ length: 250 }, (_, i) => `l${i}`);
  assert.deepEqual(client.splitIntoBatches(labels).map(b => b.length), [100, 100, 50], 'Découpage en lots de 100 maximum');
  const built = client.buildAiProducts([
    { id: 'custom-1699-1', name: 'Nectar ananas', packagingUnit: 'carton x 6', packaging: 6 },
    { id: 'custom-1699-2', name: 'Fuze Tea', packagingUnit: '', packaging: 12 },
  ]);
  assert.deepEqual(built.aiProducts, [
    { ref: 'P1', name: 'Nectar ananas', packaging: 'carton x 6' },
    { ref: 'P2', name: 'Fuze Tea', packaging: 'conditionnement x 12' },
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
  assert.match(indexSource, /claude-haiku-5-5/);
  assert.match(indexSource, /AbortController/, 'Un délai maximal est prévu côté fonction');
  assert.doesNotMatch(indexSource, /sk-ant-/, 'Aucune clé en dur');
  assert.match(read('supabase', 'config.toml'), /\[functions\.suggest-ratio-links\]\s*verify_jwt = true/);

  const frontFiles = ['src/utils/aiLinkSuggestions.ts', 'src/components/AiSuggestionsPanel.tsx', 'src/pages/RatiosPage.tsx']
    .map(file => read(...file.split('/')));
  frontFiles.forEach(source => {
    assert.doesNotMatch(source, /ANTHROPIC_API_KEY|api\.anthropic\.com|sk-ant-/, 'Aucune clé ni appel Anthropic côté front');
  });
  const page = read('src', 'pages', 'RatiosPage.tsx');
  assert.match(page, /\{aiAllowed && \(\s*<AiSuggestionsPanel/, 'Le panneau n’apparaît que pour le compte autorisé');
  assert.match(
    page,
    /acceptAiSuggestion[\s\S]{0,300}state\.addRatioAlias\(productId, row\.label\)/,
    'Valider une suggestion passe par addRatioAlias, comme « C’est celui-ci »',
  );
  assert.doesNotMatch(
    page.slice(page.indexOf('const runAiSuggestions'), page.indexOf('const acceptAiSuggestion')),
    /addRatioAlias|setProducts/,
    'Lancer l’analyse ne lie jamais rien',
  );
  assert.match(page, /const labels = reviewOrphanNames;/, 'Seuls les libellés non retrouvés par alias sont envoyés');
  assert.equal(
    /ai-assistant/.test(read('src', 'utils', 'aiLinkSuggestions.ts')),
    false,
    'api/ai-assistant.ts n’est pas utilisé',
  );

  console.log('Suggestions IA OK : validation, lots de 100, réponses nettoyées, erreurs claires, accès restreint, liaison au clic.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

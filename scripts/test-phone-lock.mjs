// Verrou téléphone : Paramètres et toutes les pages qui en dépendent sont fermés en largeur téléphone,
// y compris au rechargement (état initial lu de façon synchrone) et à la réouverture sur la dernière page.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const tempDir = mkdtempSync(join(root, '.phone-lock-'));
try {
  const source = readFileSync(join(root, 'src', 'utils', 'phoneLock.ts'), 'utf8');
  writeFileSync(join(tempDir, 'phoneLock.mjs'), ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText, 'utf8');
  const lock = await import(pathToFileURL(join(tempDir, 'phoneLock.mjs')).href);

  // Pages verrouillées : Paramètres et chaque page accessible depuis Paramètres.
  const expected = {
    stats: 'Paramètres',
    supplier_settings: 'Paramètres fournisseurs',
    ratios: 'Calcul vente ratio',
    prep_ratios: 'Calcul prod ratio',
    take_rate: 'Taux de prise',
    take_rate_sheet: 'Taux de prise',
    order_template: 'Trame commande',
  };
  Object.entries(expected).forEach(([view, title]) => assert.equal(lock.getPhoneLockTitle(view), title, view));
  ['home', 'daily_forecast', 'prep_sheet', 'doquet', 'cost_analysis', 'product_mix'].forEach((view) => {
    assert.equal(lock.getPhoneLockTitle(view), undefined, `${view} reste ouvert`);
  });

  // Seuil de largeur : 1 023 px et moins = téléphone/tablette étroite, comme avant.
  assert.equal(lock.PHONE_LOCK_MEDIA_QUERY, '(max-width: 1023px)');
  const withWidth = (width) => {
    globalThis.window = { matchMedia: (query) => ({ matches: width <= Number(/max-width:\s*(\d+)px/.exec(query)[1]) }) };
    return lock.isPhoneWidth();
  };
  assert.equal(withWidth(375), true);
  assert.equal(withWidth(1023), true);
  assert.equal(withWidth(1024), false);
  assert.equal(withWidth(1280), false);
  delete globalThis.window;
  assert.equal(lock.isPhoneWidth(), false);

  // Le routeur : état initial synchrone (rechargement), un seul verrou placé avant toute page.
  const router = readFileSync(join(root, 'src', 'components', 'AppRouter.tsx'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(router, /useState\(isPhoneWidth\)/, 'état initial lu de façon synchrone');
  assert.doesNotMatch(router, /&& isMobile/, 'plus de verrou page par page');
  const lockIndex = router.indexOf('isMobile && phoneLockTitle');
  assert.ok(lockIndex > 0, 'verrou central présent');
  ['view === \'home\'', 'view === \'ratios\'', 'view === \'take_rate\'', 'view === \'stats\''].forEach((marker) => {
    assert.ok(router.indexOf(`if (${marker}`) > lockIndex, `${marker} vient après le verrou`);
  });
  assert.match(router, /désactivée sur téléphone/, 'même message');
  console.log('Verrou téléphone : OK');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

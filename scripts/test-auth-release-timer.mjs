// Le minuteur de « Déblocage forcé du chargement » est annulé dès que session et profil sont chargés,
// et reste armé tant que le chargement n'est pas terminé.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = readFileSync(join(process.cwd(), 'src', 'auth', 'AuthProvider.tsx'), 'utf8').replace(/\r\n/g, '\n');
assert.match(source, /const releaseTimerRef = useRef</);
assert.match(source, /releaseTimerRef\.current = releaseTimer;/, 'le minuteur est mémorisé à l’armement');
assert.match(source, /AUTH_TIMEOUT_MS \+ 1000\);\n\s+releaseTimerRef\.current = releaseTimer;/, 'délai de sécurité conservé');
const effectAt = source.indexOf('if (loadingSession || loadingProfile || releaseTimerRef.current === null) return;');
assert.ok(effectAt > 0, 'annulation conditionnée à la fin des deux chargements');
const effect = source.slice(effectAt, source.indexOf('}, [loadingSession, loadingProfile]);', effectAt));
assert.match(effect, /clearTimeout\(releaseTimerRef\.current\)/);
assert.match(source, /console\.warn\('\[auth\] Déblocage forcé du chargement\.'\);/, 'le message reste pour un vrai blocage');
// Le forçage lui-même est inchangé : il lève les deux états de chargement.
const forced = source.slice(source.indexOf("console.warn('[auth] Déblocage forcé"), source.indexOf('}, AUTH_TIMEOUT_MS + 1000);'));
assert.match(forced, /setLoadingSession\(false\);[\s\S]*setLoadingProfile\(false\);/);
console.log('Connexion : minuteur de déblocage annulé quand le chargement se termine.');

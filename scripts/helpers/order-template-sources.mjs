// Texte de la page Trame commande et de tout ce qui la compose (hooks et écrans), pour les tests qui
// vérifient le code source : le découpage de la page en fichiers ne change pas ce qu'ils contrôlent.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const readOrderTemplateSources = (root = process.cwd()) => {
  const files = [
    join(root, 'src', 'pages', 'OrderTemplatePage.tsx'),
    ...readdirSync(join(root, 'src', 'hooks'))
      .filter((name) => /^use(OrderTemplate|Template)/.test(name))
      .map((name) => join(root, 'src', 'hooks', name)),
    ...readdirSync(join(root, 'src', 'components', 'orderTemplate'))
      .map((name) => join(root, 'src', 'components', 'orderTemplate', name)),
  ];
  return files.map((file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).join('\n');
};

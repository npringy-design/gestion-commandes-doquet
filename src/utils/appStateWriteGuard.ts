// Affichage sans écriture : quand une page remplace un état partagé par une valeur simplement relue
// (ouverture d'une trame, changement d'onglet fournisseur), cette valeur est déclarée ici. La
// persistance la reconnaît à sa signature et ne l'écrit pas en base ; toute autre valeur, donc toute
// vraie modification de l'utilisateur, est enregistrée normalement.
const readOnlySignatures = new Map<string, string>();

export const declareReadOnlyAppStateValue = (key: string, signature: string): void => {
  readOnlySignatures.set(key, signature);
};

// Vrai une seule fois pour la signature déclarée : la valeur est ensuite considérée comme connue.
export const consumeReadOnlyAppStateValue = (key: string, signature: string): boolean => {
  if (readOnlySignatures.get(key) !== signature) return false;
  readOnlySignatures.delete(key);
  return true;
};

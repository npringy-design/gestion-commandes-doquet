// Verrou téléphone : Paramètres et toutes les pages accessibles depuis Paramètres sont fermés
// en largeur téléphone, pour éviter les réglages accidentels (entrée, rechargement, réouverture).
export const PHONE_LOCK_MEDIA_QUERY = '(max-width: 1023px)';

export const PHONE_LOCKED_VIEWS: Record<string, string> = {
  stats: 'Paramètres',
  supplier_settings: 'Paramètres fournisseurs',
  ratios: 'Calcul vente ratio',
  prep_ratios: 'Calcul prod ratio',
  take_rate: 'Taux de prise',
  take_rate_sheet: 'Taux de prise',
  order_template: 'Trame commande',
};

// Titre du message de blocage si la page est verrouillée sur téléphone, sinon undefined.
export const getPhoneLockTitle = (view: string): string | undefined => PHONE_LOCKED_VIEWS[view];

// Lecture synchrone : sert d'état initial, pour qu'aucune page verrouillée ne s'affiche au chargement.
export const isPhoneWidth = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  && window.matchMedia(PHONE_LOCK_MEDIA_QUERY).matches;

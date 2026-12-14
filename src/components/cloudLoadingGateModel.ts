// Blocage de la saisie pendant le chargement initial depuis le cloud : tant que les données ne sont
// pas chargées, une saisie serait ignorée sans message (écriture « mémorisée » mais jamais envoyée).
// Toute page qui peut écrire est donc rendue inerte (champs et boutons non utilisables) avec un
// message « Chargement… ». Les pages sans saisie restent utilisables (navigation).
export const NON_WRITING_VIEWS: ReadonlySet<string> = new Set([
  'home',
  'admin_dashboard',
  'tutorials',
  'suppliers',
  'user_management',
]);

export const isCloudLoadingGateActive = (view: string, supabaseLoaded: boolean): boolean =>
  !supabaseLoaded && !NON_WRITING_VIEWS.has(view);

export const CLOUD_LOADING_MESSAGE = 'Chargement… la saisie est disponible dès que les données sont chargées.';

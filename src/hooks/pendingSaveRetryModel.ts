// Nouvel essai automatique de la file de sauvegarde, sans dépendre d'un événement de connexion :
// cas visé = Supabase injoignable (maintenance) alors qu'internet fonctionne.
export const PENDING_SAVE_RETRY_INTERVAL_MS = 30_000;

type RetryLoopOptions = {
  getPendingCount: () => number;
  retry: () => Promise<void> | void;
  intervalMs?: number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
};

// Tant que la file n'est pas vide, retente à chaque intervalle. Renvoie la fonction d'arrêt.
export const startPendingSaveRetryLoop = ({
  getPendingCount,
  retry,
  intervalMs = PENDING_SAVE_RETRY_INTERVAL_MS,
  setTimer = (callback, ms) => setInterval(callback, ms),
  clearTimer = (timer) => clearInterval(timer as ReturnType<typeof setInterval>),
}: RetryLoopOptions): (() => void) => {
  const timer = setTimer(() => {
    if (getPendingCount() > 0) void retry();
  }, intervalMs);
  return () => clearTimer(timer);
};

export const UNSAVED_CHANGES_MESSAGE = 'Des modifications ne sont pas encore enregistrées';

// Gestionnaire de fermeture d'onglet : demande confirmation seulement si des modifications
// ne sont pas confirmées par Supabase. Les navigateurs affichent leur propre texte standard.
export const createBeforeUnloadHandler = (
  hasUnsavedChanges: () => boolean,
): ((event: { preventDefault: () => void; returnValue?: unknown }) => string | undefined) =>
  (event) => {
    if (!hasUnsavedChanges()) return undefined;
    event.preventDefault();
    event.returnValue = UNSAVED_CHANGES_MESSAGE;
    return UNSAVED_CHANGES_MESSAGE;
  };

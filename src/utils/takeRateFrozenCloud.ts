import { isSupabaseConfigured } from '../lib/supabaseClient';
import { loadAllFromSupabase } from './supabase';
import { hydrateTakeRateCloudRows, TAKE_RATE_FROZEN_CLOUD_KEY } from './takeRateCloudModel';

// Mois figés du taux de prise (enregistrés dans le cloud). null quand ils ne sont pas lisibles : on ne suppose rien.
export const loadTakeRateFrozenMonths = async (): Promise<{
  frozenMonths: Record<string, unknown>;
  updatedAtByKey: Record<string, string>;
} | null> => {
  if (!isSupabaseConfigured()) return null;
  const cloud = await loadAllFromSupabase();
  if (!Array.isArray(cloud)) return null;
  const hydrated = hydrateTakeRateCloudRows(cloud);
  if (!hydrated.acceptedKeys[TAKE_RATE_FROZEN_CLOUD_KEY]) return { frozenMonths: {}, updatedAtByKey: hydrated.updatedAtByKey };
  return { frozenMonths: hydrated.frozenMonths, updatedAtByKey: hydrated.updatedAtByKey };
};

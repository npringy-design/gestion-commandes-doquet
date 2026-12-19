// Lecture et écriture du journal d'import : Supabase quand il est configuré, sinon le stockage local.
import { isSupabaseConfigured, loadKeysFromSupabase, saveToSupabase } from './supabase';
import { getImportJournalKey, type JournalWriter } from './orderTemplateImportJournal';

export const writeJournalValue: JournalWriter = async (key, value, ts) => {
  if (isSupabaseConfigured()) return saveToSupabase(key, value, ts);
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return ts;
  } catch {
    return null;
  }
};

export const readJournalValue = async (supplierId: string): Promise<unknown> => {
  const key = getImportJournalKey(supplierId);
  if (isSupabaseConfigured()) return (await loadKeysFromSupabase([key]))?.[0]?.value ?? null;
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? 'null') as unknown;
  } catch {
    return null;
  }
};

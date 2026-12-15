// =============================================================
// utils/orderTemplateSearch.ts
// Recherche dans une trame : sans accents ni majuscules (« creme » trouve « Crème »).
// =============================================================

export const normalizeSearchText = (value: string): string => value
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/\s+/g, ' ')
  .trim();

export const matchesSearch = (text: string, search: string): boolean => {
  const needle = normalizeSearchText(search);
  return needle === '' || normalizeSearchText(text).includes(needle);
};

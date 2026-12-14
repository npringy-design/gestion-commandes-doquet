type OrderedItem = {
  id: string;
};

// Ordre d'affichage de Calcul vente ratio : les produits liés à une ligne de la trame, dans l'ordre
// des lignes (un produit lié à plusieurs lignes prend la place de sa première ligne), puis les
// produits hors trame, dans leur ordre d'origine (ratioProductOrder). Ne modifie rien : renvoie une
// nouvelle liste, et la même référence si l'ordre est déjà celui-là.
export const orderProductsByTemplate = <T extends OrderedItem>(
  items: T[],
  templateProductIds: ReadonlyArray<string | undefined>,
): T[] => {
  const byId = new Map(items.map(item => [item.id, item]));
  const placed = new Set<string>();
  const ordered: T[] = [];
  templateProductIds.forEach((id) => {
    if (!id || placed.has(id)) return;
    const item = byId.get(id);
    if (!item) return;
    placed.add(id);
    ordered.push(item);
  });
  items.forEach((item) => {
    if (!placed.has(item.id)) ordered.push(item);
  });
  return ordered.every((item, index) => item === items[index]) ? items : ordered;
};

const compareNames = (a: string, b: string) =>
  a.localeCompare(b, 'fr', { sensitivity: 'base', numeric: true });

type NamedItem = OrderedItem & { name: string };

// Trie A→Z les cartes visibles, sans bouger les autres. Renvoie `items` tel quel
// (même référence) si les cartes visibles sont déjà triées.
export const sortVisibleItemsAlphabetically = <T extends NamedItem>(
  items: T[],
  visibleIds: string[],
): T[] => {
  const visibleIdSet = new Set(visibleIds);
  const visibleItems = items.filter(item => visibleIdSet.has(item.id));
  const sortedVisibleItems = [...visibleItems].sort((a, b) => compareNames(a.name, b.name));
  if (sortedVisibleItems.every((item, index) => item === visibleItems[index])) return items;

  let visibleIndex = 0;
  return items.map(item => (
    visibleIdSet.has(item.id) ? sortedVisibleItems[visibleIndex++] : item
  ));
};

/**
 * Включено ли блюдо в меню iiko. Заказ с исключённым блюдом касса отклоняет целиком
 * (ProductExludedFromMenu). Если iiko не прислала признак, считаем блюдо доступным.
 */
export function isInMenu(product: { rawData?: unknown }): boolean {
  const raw = product.rawData as { defaultIncludedInMenu?: unknown } | null | undefined;
  return raw?.defaultIncludedInMenu !== false;
}

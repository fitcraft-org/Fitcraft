import { FOOD_SOURCES, type FoodSourceInfo } from '@fitcraft/shared';

/** The source family of a `foods.data_source` value. */
export function sourceFamily(dataSource: string | null | undefined): keyof typeof FOOD_SOURCES | null {
  if (!dataSource) return null;
  if (dataSource === 'usda' || dataSource.startsWith('usda_')) return 'usda';
  if (dataSource === 'indb' || dataSource === 'recipe' || dataSource === 'off' || dataSource === 'curated') return dataSource;
  return null;
}

/** Where a food's nutrients come from, in words. */
export function sourceLabel(dataSource: string | null | undefined): string | null {
  const family = sourceFamily(dataSource);
  if (!family) return null;
  return family === 'curated' ? `${FOOD_SOURCES.curated.name} (pending review)` : FOOD_SOURCES[family].name;
}

/** The record's id in its source: "fdc:171287", the INDB code "ASC096", "recipe:dal_tadka" or a barcode. */
export function sourceId(dataSource: string | null | undefined, sourceRef: string | null | undefined): string | null {
  if (!sourceRef) return null;
  const family = sourceFamily(dataSource);
  if (family === 'curated') return null;
  if (family === 'indb') return sourceRef.replace(/^indb:/, '');
  if (family === 'off') return sourceRef.replace(/^off:/, '');
  return sourceRef;
}

/** The distinct databases behind a list of data sources, in first-seen order. */
export function sourcesUsed(dataSources: (string | null | undefined)[]): FoodSourceInfo[] {
  const out: FoodSourceInfo[] = [];
  const seen = new Set<string>();
  for (const ds of dataSources) {
    const family = sourceFamily(ds);
    if (!family || seen.has(family)) continue;
    seen.add(family);
    out.push({ ...FOOD_SOURCES[family] });
  }
  return out;
}

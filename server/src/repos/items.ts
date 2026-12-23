import type { Database } from '../db/client.ts'

export type CountWeight = {
  unitId: string
  unitName: string
  gramsPerItem: string
}

export type Item = {
  id: string
  name: string
  gramsPerMl: string | null
  countWeights: CountWeight[]
}

// Canonical items whose name contains `query`. Names that start with it come first.
export async function searchItems(db: Database, query: string, limit: number): Promise<Item[]> {
  // % and _ are LIKE wildcards, so escape them to match them literally
  const escaped = query.replace(/[\\%_]/g, '\\$&')

  const rows = await db
    .selectFrom('items')
    .select(['itemId as id', 'name', 'gramsPerMl'])
    .where('canonicalItemId', 'is', null)
    .where('name', 'ilike', `%${escaped}%`)
    .orderBy((eb) => eb('name', 'ilike', `${escaped}%`), 'desc')
    .orderBy('name')
    .limit(limit)
    .execute()

  return withCountWeights(db, rows)
}

// The item with this id, or its canonical item when the id is an alias.
export async function findCanonicalItem(db: Database, id: string): Promise<Item | undefined> {
  const row = await db
    .selectFrom('items as given')
    .innerJoin('items', (join) =>
      join.on((eb) => eb('items.itemId', '=', eb.fn.coalesce('given.canonicalItemId', 'given.itemId'))),
    )
    .select(['items.itemId as id', 'items.name', 'items.gramsPerMl'])
    .where('given.itemId', '=', id)
    .executeTakeFirst()

  if (!row) return undefined
  const [item] = await withCountWeights(db, [row])
  return item
}

async function withCountWeights(db: Database, items: Omit<Item, 'countWeights'>[]): Promise<Item[]> {
  if (items.length === 0) return []

  // The schema doesn't stop a weight on a mass or volume unit, so filter on dimension
  const weights = await db
    .selectFrom('weightsPerCount')
    .innerJoin('units', 'units.unitId', 'weightsPerCount.unitId')
    .innerJoin('dimensions', 'dimensions.dimensionId', 'units.dimensionId')
    .select(['weightsPerCount.itemId', 'units.unitId', 'units.name as unitName', 'weightsPerCount.gramsPerItem'])
    .where('dimensions.name', '=', 'count')
    .where(
      'weightsPerCount.itemId',
      'in',
      items.map((item) => item.id),
    )
    .orderBy('units.name')
    .execute()

  return items.map((item) => ({
    ...item,
    countWeights: weights.filter((w) => w.itemId === item.id).map(({ itemId: _, ...weight }) => weight),
  }))
}

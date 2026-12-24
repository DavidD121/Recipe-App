import { describe, expect, test } from './fixtures.ts'
import type { Database } from '../src/db/client.ts'

type Item = { id: string; name: string; gramsPerMl: string | null; countWeights: unknown[] }

async function itemId(db: Database, name: string) {
  const row = await db.selectFrom('items').select('itemId').where('name', '=', name).executeTakeFirstOrThrow()
  return row.itemId
}

describe('GET /api/items', () => {
  const names = async (res: Response) => ((await res.json()) as Item[]).map((i) => i.name)

  test('matches any part of the name, ignoring case', async ({ app }) => {
    const res = await app.request('/api/items?q=MILK')

    expect(res.status).toBe(200)
    expect(await names(res)).toEqual(['Milk', 'Evaporated Milk'])
  })

  test('never returns aliases', async ({ app }) => {
    expect(await names(await app.request('/api/items?q=egg'))).toEqual(['Egg'])
    expect(await names(await app.request('/api/items?q=flor'))).toEqual([])
  })

  test('returns density and count weights as strings', async ({ app, db }) => {
    const [egg] = (await (await app.request('/api/items?q=egg')).json()) as Item[]
    const [water] = (await (await app.request('/api/items?q=water')).json()) as Item[]

    expect(egg).toEqual({
      id: await itemId(db, 'Egg'),
      name: 'Egg',
      gramsPerMl: null,
      countWeights: [
        { unitId: expect.any(String), unitName: 'dozen', gramsPerItem: '600' },
        { unitId: expect.any(String), unitName: 'each', gramsPerItem: '50' },
      ],
    })
    expect(water).toMatchObject({ gramsPerMl: '1.00', countWeights: [] })
  })

  test('limits the number of results, 10 by default', async ({ app }) => {
    expect(await names(await app.request('/api/items'))).toHaveLength(10)
    expect(await names(await app.request('/api/items?limit=2'))).toHaveLength(2)
  })

  test('treats % and _ as ordinary characters', async ({ app }) => {
    expect(await names(await app.request('/api/items?q=%25'))).toEqual([])
    expect(await names(await app.request('/api/items?q=_'))).toEqual([])
  })

  test.for(['0', '51', '1.5', 'abc'])('rejects limit=%s', async (limit, { app }) => {
    const res = await app.request(`/api/items?limit=${limit}`)

    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({
      error: { code: 'validation_failed', details: [{ path: 'limit', message: expect.any(String) }] },
    })
  })
})

describe('GET /api/items/:id', () => {
  test('returns the item', async ({ app, db }) => {
    const id = await itemId(db, 'Water')
    const res = await app.request(`/api/items/${id}`)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ id, name: 'Water', gramsPerMl: '1.00', countWeights: [] })
  })

  test('returns the canonical item for an alias', async ({ app, db }) => {
    const res = await app.request(`/api/items/${await itemId(db, 'Eggs')}`)

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ id: await itemId(db, 'Egg'), name: 'Egg' })
  })

  test.for(['999999', 'abc', '-1', '99999999999999999999'])('returns 404 for %s', async (id, { app }) => {
    const res = await app.request(`/api/items/${id}`)

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: { code: 'not_found', message: 'No such item.' } })
  })
})

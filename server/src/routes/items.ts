import { Hono } from 'hono'
import { z } from 'zod'
import type { AppEnv } from '../app.ts'
import { HttpError } from '../lib/errors.ts'
import { validate } from '../lib/validate.ts'
import { findCanonicalItem, searchItems } from '../repos/items.ts'

const searchQuery = z.object({
  q: z.string().trim().default(''),
  // query strings arrive as text, hence coerce
  limit: z.coerce.number().int().min(1).max(50).default(10),
})

// Positive and short enough to fit a bigint. Anything else can't name an item.
const ID = /^[1-9]\d{0,17}$/

export const itemsRoutes = new Hono<AppEnv>()
  .get('/', validate('query', searchQuery), async (c) => {
    const { q, limit } = c.req.valid('query')
    return c.json(await searchItems(c.var.db, q, limit))
  })
  .get('/:id', async (c) => {
    const id = c.req.param('id')
    const item = ID.test(id) ? await findCanonicalItem(c.var.db, id) : undefined
    if (!item) throw new HttpError(404, 'not_found', 'No such item.')
    return c.json(item)
  })

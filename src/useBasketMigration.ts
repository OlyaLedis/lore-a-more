// Copies a signed-in reader's saved stories (Save, from before the basket) into "To tell" on this phone,
// once per account (src/basket.ts `migrateSaved`). The server's rows are left as they were.
import { useQuery } from 'convex/react'
import { useEffect } from 'react'
import { api } from '../convex/_generated/api'
import { migrateSaved } from './basket'
import { updateBasket, useBasket } from './useBasket'

export function useBasketMigration() {
  const me = useQuery(api.users.me)
  const basket = useBasket()
  const needed = me && !basket.migrated.includes(me._id)
  const saved = useQuery(api.library.savedForBasket, needed ? {} : 'skip')
  useEffect(() => {
    if (!saved) return
    updateBasket((b) =>
      migrateSaved(
        b,
        saved.userId,
        saved.stories.map((s) => ({ id: s._id, code: s.code, title: s.title, category: s.category, place: s.place })),
      ),
    )
  }, [saved])
}

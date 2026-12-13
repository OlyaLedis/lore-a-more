// The basket on this phone (src/basket.ts) for React: every component sees the same basket and updates
// together, including other tabs of the app. Without storage (a private window that refuses it) the basket
// still works for the visit, in memory.
import { useSyncExternalStore } from 'react'
import { STORAGE_KEY, loadBasket, saveBasket, type Basket } from './basket'

function storage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

let current: Basket | null = null
const listeners = new Set<() => void>()

function read(): Basket {
  current ??= loadBasket(storage())
  return current
}

export function updateBasket(change: (basket: Basket) => Basket) {
  const next = change(read())
  if (next === current) return
  current = next
  saveBasket(storage(), next)
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  // Another tab changed it.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return
    current = loadBasket(storage())
    listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function useBasket(): Basket {
  return useSyncExternalStore(subscribe, read)
}

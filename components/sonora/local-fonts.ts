import { useEffect, useState } from 'react'

type StoredFont = { id: string; name: string; bytes: ArrayBuffer }
export type LocalFace = Pick<StoredFont, 'id' | 'name'>

function transact<T>(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open('sonora.fonts', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('fonts', { keyPath: 'id' })
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('fonts', mode)
      const result = request(tx.objectStore('fonts'))
      tx.oncomplete = () => resolve(result.result)
      tx.onabort = () => reject(tx.error)
      db.close()
    }
  })
}

const registered = new Map<string, FontFace>()
async function register({ id, bytes }: StoredFont) {
  if (!/^local-[a-f0-9-]+$/.test(id) || registered.has(id)) return
  const face = await new FontFace(id, bytes).load()
  if (!registered.has(id)) {
    document.fonts.add(face)
    registered.set(id, face)
  }
}

export function useLocalFonts() {
  const [list, setList] = useState<LocalFace[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    transact<StoredFont[]>('readonly', store => store.getAll()).then(async fonts => {
      for (const font of fonts) {
        if (!alive) return
        try {
          await register(font)
          if (alive) setList(items => [...items, { id: font.id, name: font.name }])
        } catch {
          if (alive) setError('A saved font could not load. Try importing it again.')
        }
      }
    }).catch(() => { if (alive) setError('Local font storage is unavailable.') })
    return () => { alive = false }
  }, [])

  async function add(file: File) {
    setError('')
    if (!/\.(ttf|otf|woff2)$/i.test(file.name) || !file.size || file.size > 20 * 1024 * 1024) {
      setError('Choose a TTF, OTF or WOFF2 file up to 20 MB.')
      return
    }
    const id = 'local-' + Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16)).join('-')
    const name = file.name.replace(/\.[^.]+$/, '')
    try {
      const font = { id, name, bytes: await file.arrayBuffer() }
      await register(font)
      await transact('readwrite', store => store.put(font))
      setList(items => [...items, { id, name }])
      return id
    } catch {
      unregister(id)
      setError('Could not load or store this font. Check the file and available storage.')
    }
  }

  async function remove(id: string) {
    try {
      await transact('readwrite', store => store.delete(id))
      unregister(id)
      setList(items => items.filter(item => item.id !== id))
      setError('')
      return true
    } catch {
      setError('Could not remove this font from storage.')
      return false
    }
  }
  return { list, add, remove, error }
}

function unregister(id: string) {
  const face = registered.get(id)
  if (face) document.fonts.delete(face)
  registered.delete(id)
}

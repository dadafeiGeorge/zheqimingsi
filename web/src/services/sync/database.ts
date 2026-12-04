import {
  emptyDocument,
  groups,
  joinClocks,
  mergeDocuments,
  mergeVersions,
  stableJson,
  type BookDescriptor,
  type Clock,
  type SyncDocument,
  type SyncExtras,
  type SyncKind,
  type SyncVersion,
} from './protocol'

export interface LocalValue {
  id: string
  kind: SyncKind
  bookKey: string
  data: Record<string, unknown>
}

export interface Observed {
  id: string
  kind: SyncKind
  bookKey: string
  fingerprint: string
  clock: Clock
}

const fingerprint = (data: unknown) => stableJson(data)

function read<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function atomic<T>(
  db: IDBDatabase,
  stores: string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>
): Promise<T> {
  const tx = db.transaction(stores, mode)
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error || new Error('本地同步事务中断'))
  })
  try {
    const [result] = await Promise.all([work(tx), done])
    return result
  } catch (error) {
    try {
      tx.abort()
    } catch {
      /* 事务可能已结束 */
    }
    throw error
  }
}

export async function openSyncDatabase(profileId: string) {
  const opening = indexedDB.open('philo-sync-v1:' + profileId, 1)
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore('meta')
    opening.result.createObjectStore('observed', { keyPath: 'id' })
  }
  const db = await read(opening)
  db.onversionchange = () => db.close()

  const deviceId = await atomic(db, ['meta'], 'readwrite', async (tx) => {
    const store = tx.objectStore('meta')
    const known = await read(store.get('deviceId'))
    if (known) return known as string
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    const id = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
    store.put(id, 'deviceId')
    return id
  })

  const document = () =>
    atomic(db, ['meta'], 'readonly', async (tx) => ((await read(tx.objectStore('meta').get('document'))) as SyncDocument) || emptyDocument())

  async function capture(
    values: LocalValue[],
    books: BookDescriptor[],
    deviceName: string,
    presentIds: Set<string> = new Set(),
    extras?: SyncExtras
  ) {
    await atomic(db, ['meta', 'observed'], 'readwrite', async (tx) => {
      const meta = tx.objectStore('meta')
      const observed = tx.objectStore('observed')
      let doc: SyncDocument = (await read(meta.get('document'))) || emptyDocument()
      let sequence: number = (await read(meta.get('sequence'))) || 0
      const previous: Observed[] = await read(observed.getAll())
      const old = new Map(previous.map((item) => [item.id, item]))
      const current = new Map(values.map((item) => [item.id, item]))
      const edits: SyncVersion[] = []

      const record = (item: LocalValue | Observed, data: Record<string, unknown> | null) => {
        const baseline = old.get(item.id)
        const heads = groups(doc.records).get(item.id) || []
        const clock = { ...(baseline?.clock || {}) }
        sequence = Math.max(sequence, ...heads.map((v) => v.clock[deviceId] || 0)) + 1
        clock[deviceId] = sequence
        const version: SyncVersion = {
          id: item.id,
          kind: item.kind,
          bookKey: item.bookKey,
          deviceId,
          deviceName,
          clock,
          at: Date.now(),
          deleted: data === null,
          data,
        }
        edits.push(version)
        observed.put({
          id: item.id,
          kind: item.kind,
          bookKey: item.bookKey,
          fingerprint: fingerprint(data),
          clock,
        })
      }

      for (const value of values) {
        if (old.get(value.id)?.fingerprint !== fingerprint(value.data)) record(value, value.data)
      }
      for (const oldValue of previous) {
        if (!current.has(oldValue.id) && !presentIds.has(oldValue.id) && oldValue.fingerprint !== 'null') {
          record(oldValue, null)
        }
      }
      doc = mergeDocuments(doc, { schema: 1, books, records: edits, ...(extras ? { extras } : {}) })
      meta.put(doc, 'document')
      meta.put(sequence, 'sequence')
    })
  }

  async function replaceDocument(nextDoc: SyncDocument) {
    await atomic(db, ['meta'], 'readwrite', async (tx) => {
      tx.objectStore('meta').put(nextDoc, 'document')
    })
  }

  async function merge(remote: SyncDocument) {
    await atomic(db, ['meta'], 'readwrite', async (tx) => {
      const meta = tx.objectStore('meta')
      const local: SyncDocument = (await read(meta.get('document'))) || emptyDocument()
      meta.put(mergeDocuments(local, remote), 'document')
    })
  }

  async function acknowledge(rows: SyncVersion[]) {
    await atomic(db, ['observed'], 'readwrite', async (tx) => {
      for (const row of rows) {
        tx.objectStore('observed').put({
          id: row.id,
          kind: row.kind,
          bookKey: row.bookKey,
          clock: row.clock,
          fingerprint: fingerprint(row.data),
        })
      }
    })
  }

  async function resolve(id: string, chosen: SyncVersion, deviceName: string) {
    await atomic(db, ['meta', 'observed'], 'readwrite', async (tx) => {
      const meta = tx.objectStore('meta')
      const doc: SyncDocument = (await read(meta.get('document'))) || emptyDocument()
      const heads = groups(doc.records).get(id) || []
      if (!heads.some((row) => stableJson(row) === stableJson(chosen))) {
        throw new Error('批注版本已变化，请刷新后重选')
      }
      const clock = joinClocks(heads.map((v) => v.clock))
      const seq = Math.max((await read(meta.get('sequence'))) || 0, clock[deviceId] || 0) + 1
      clock[deviceId] = seq
      const result: SyncVersion = { ...chosen, deviceId, deviceName, clock, at: Date.now() }
      meta.put({ ...doc, records: mergeVersions([...doc.records, result]) }, 'document')
      meta.put(seq, 'sequence')
    })
  }

  const receivedBooks = (): Promise<string[]> =>
    atomic(db, ['meta'], 'readonly', async (tx) => (await read(tx.objectStore('meta').get('receivedBooks'))) || [])

  async function markBooks(keys: string[]) {
    await atomic(db, ['meta'], 'readwrite', async (tx) => {
      const meta = tx.objectStore('meta')
      const previous: string[] = (await read(meta.get('receivedBooks'))) || []
      meta.put([...new Set([...previous, ...keys])], 'receivedBooks')
    })
  }

  return {
    deviceId,
    capture,
    merge,
    replaceDocument,
    document,
    acknowledge,
    resolve,
    receivedBooks,
    markBooks,
    close: () => db.close(),
  }
}

export type SyncDatabase = Awaited<ReturnType<typeof openSyncDatabase>>

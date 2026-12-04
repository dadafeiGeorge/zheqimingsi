import type {
  BookOverride,
  CustomReadingZone,
  RadioCheckpoint,
  ReadingAnchor,
  StudyStats,
  UserCollection,
} from '../../types'
import { stableJson } from '../readingAnchor'

/** 同步文档仅包含书目元信息、段落位置、批注书签及学习扩展档案，绝不包含 AI/翻译/语音等密钥 */
export type Anchor = ReadingAnchor
export type Clock = Record<string, number>
export type SyncKind = 'progress' | 'highlight' | 'bookmark'
export type WriteMode = 'conditional' | 'compat'

export { stableJson }

export interface SyncVersion {
  id: string
  kind: SyncKind
  bookKey: string
  deviceId: string
  deviceName: string
  clock: Clock
  at: number
  deleted: boolean
  data: Record<string, unknown> | null
}

export interface BookDescriptor {
  key: string
  title: string
  author: string
  category: string
  lang: 'zh' | 'en'
  hash?: string
}

/** 扩展全自动同步数据（向后兼容 schema: 1）：收藏、自定义合集、阅读区、图书归类覆写、隐藏内置书、听书进度与学习统计 */
export interface SyncExtras {
  favorites?: { items: string[]; updatedAt: number }
  userCollections?: UserCollection[]
  deletedCollectionIds?: Record<string, number>
  customZones?: CustomReadingZone[]
  deletedZoneIds?: Record<string, number>
  bookOverrides?: { items: Record<string, BookOverride>; updatedAt: number }
  deletedBookIds?: { items: string[]; updatedAt: number }
  radioBookProgress?: Record<string, RadioCheckpoint>
  stats?: StudyStats
}

export interface SyncDocument {
  schema: 1
  books: BookDescriptor[]
  records: SyncVersion[]
  extras?: SyncExtras
}

export interface HttpRequest {
  url: string
  method: 'GET' | 'PUT' | 'DELETE' | 'HEAD' | 'PROPFIND' | 'MKCOL'
  headers: Record<string, string>
  body?: string
  timeoutMs?: number
}

export interface HttpResponse {
  status: number
  headers?: Record<string, string>
  body: string
  error?: string
}

export type Request = (request: HttpRequest) => Promise<HttpResponse>

export interface ExchangeResult {
  document: SyncDocument
  writeMode: WriteMode
}

export interface ProbeResult {
  directoryExists: boolean
  exists: boolean
  hasEtag: boolean
  isWeakEtag: boolean
  booksCount: number
  recordsCount: number
}

export class DavError extends Error {
  status: number
  retryAfterMs?: number
  constructor(message: string, status: number, retryAfterMs?: number) {
    super(message)
    this.name = 'DavError'
    this.status = status
    this.retryAfterMs = retryAfterMs
  }
}

export function joinClocks(clocks: Clock[]): Clock {
  const result: Clock = {}
  for (const clock of clocks) {
    for (const [device, seq] of Object.entries(clock)) {
      result[device] = Math.max(result[device] || 0, seq)
    }
  }
  return result
}

export function dominates(a: Clock, b: Clock): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return (
    [...keys].every((key) => (a[key] || 0) >= (b[key] || 0)) &&
    [...keys].some((key) => (a[key] || 0) > (b[key] || 0))
  )
}

export function versionKey(row: SyncVersion): string {
  return row.id + ':' + stableJson(row.clock)
}

export function valueKey(row: SyncVersion): string {
  return stableJson([row.bookKey, row.deleted, row.data])
}

/** 并发修改保留为独立分支，待读者在设置页明确选择后收敛 */
export function mergeVersions(rows: SyncVersion[]): SyncVersion[] {
  const unique = new Map<string, SyncVersion>()
  for (const row of rows) {
    const key = versionKey(row)
    const known = unique.get(key)
    if (known && stableJson(known) !== stableJson(row)) {
      throw new Error('同步记录的版本标识重复且内容不同')
    }
    unique.set(key, row)
  }
  const byId = new Map<string, SyncVersion[]>()
  for (const row of unique.values()) {
    byId.set(row.id, [...(byId.get(row.id) || []), row])
  }
  return [...byId.values()]
    .flatMap((group) => group.filter((row) => !group.some((other) => dominates(other.clock, row.clock))))
    .sort((a, b) => versionKey(a).localeCompare(versionKey(b), 'en'))
}

export function groups(rows: SyncVersion[]): Map<string, SyncVersion[]> {
  const result = new Map<string, SyncVersion[]>()
  for (const row of rows) {
    result.set(row.id, [...(result.get(row.id) || []), row])
  }
  return result
}

export function preferred(group: SyncVersion[]): SyncVersion {
  // 编辑与删除并发时优先保持可见编辑，等待用户手动确认是否删除
  return [...group].sort(
    (a, b) =>
      Number(a.deleted) - Number(b.deleted) ||
      b.at - a.at ||
      versionKey(a).localeCompare(versionKey(b), 'en')
  )[0]
}

function mergeTombstoneMap(
  a?: Record<string, number>,
  b?: Record<string, number>
): Record<string, number> | undefined {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})])
  if (keys.size === 0) return undefined
  const out: Record<string, number> = {}
  for (const k of keys) {
    out[k] = Math.max(a?.[k] || 0, b?.[k] || 0)
  }
  return out
}

function mergeNamedEntityList<T extends { id: string; name: string; bookIds: string[]; createdAt: number; updatedAt: number }>(
  aList: T[] | undefined,
  bList: T[] | undefined,
  deletedMap: Record<string, number> | undefined
): T[] | undefined {
  if (!aList && !bList) return undefined
  const map = new Map<string, T>()
  for (const item of [...(aList || []), ...(bList || [])]) {
    if (!item?.id) continue
    const delAt = deletedMap?.[item.id] || 0
    if (delAt > (item.updatedAt || 0)) continue
    const prev = map.get(item.id)
    if (!prev) {
      map.set(item.id, item)
    } else if ((item.updatedAt || 0) > (prev.updatedAt || 0)) {
      map.set(item.id, item)
    } else if ((item.updatedAt || 0) === (prev.updatedAt || 0) && stableJson(item) < stableJson(prev)) {
      map.set(item.id, item)
    }
  }
  return [...map.values()].sort((x, y) => x.id.localeCompare(y.id, 'en'))
}

export function mergeExtras(a?: SyncExtras, b?: SyncExtras): SyncExtras | undefined {
  if (!a && !b) return undefined
  const out: SyncExtras = {}

  if (a?.favorites || b?.favorites) {
    const fa = a?.favorites
    const fb = b?.favorites
    if (!fa) out.favorites = fb
    else if (!fb) out.favorites = fa
    else if (fb.updatedAt > fa.updatedAt) out.favorites = fb
    else if (fa.updatedAt > fb.updatedAt) out.favorites = fa
    else {
      out.favorites = {
        items: Array.from(new Set([...fa.items, ...fb.items])).sort(),
        updatedAt: fa.updatedAt,
      }
    }
  }

  const deletedCol = mergeTombstoneMap(a?.deletedCollectionIds, b?.deletedCollectionIds)
  if (deletedCol) out.deletedCollectionIds = deletedCol
  const cols = mergeNamedEntityList(a?.userCollections, b?.userCollections, deletedCol)
  if (cols) out.userCollections = cols

  const deletedZones = mergeTombstoneMap(a?.deletedZoneIds, b?.deletedZoneIds)
  if (deletedZones) out.deletedZoneIds = deletedZones
  const zones = mergeNamedEntityList(a?.customZones, b?.customZones, deletedZones)
  if (zones) out.customZones = zones

  if (a?.bookOverrides || b?.bookOverrides) {
    const oa = a?.bookOverrides
    const ob = b?.bookOverrides
    if (!oa) out.bookOverrides = ob
    else if (!ob) out.bookOverrides = oa
    else if (ob.updatedAt > oa.updatedAt) out.bookOverrides = ob
    else if (oa.updatedAt > ob.updatedAt) out.bookOverrides = oa
    else {
      out.bookOverrides = {
        items: { ...oa.items, ...ob.items },
        updatedAt: oa.updatedAt,
      }
    }
  }

  if (a?.deletedBookIds || b?.deletedBookIds) {
    const da = a?.deletedBookIds
    const db = b?.deletedBookIds
    if (!da) out.deletedBookIds = db
    else if (!db) out.deletedBookIds = da
    else if (db.updatedAt > da.updatedAt) out.deletedBookIds = db
    else if (da.updatedAt > db.updatedAt) out.deletedBookIds = da
    else {
      out.deletedBookIds = {
        items: Array.from(new Set([...da.items, ...db.items])).sort(),
        updatedAt: da.updatedAt,
      }
    }
  }

  if (a?.radioBookProgress || b?.radioBookProgress) {
    const mergedRadio: Record<string, RadioCheckpoint> = {}
    const keys = new Set([...Object.keys(a?.radioBookProgress || {}), ...Object.keys(b?.radioBookProgress || {})])
    for (const k of keys) {
      const ra = a?.radioBookProgress?.[k]
      const rb = b?.radioBookProgress?.[k]
      if (!ra && rb) mergedRadio[k] = rb
      else if (ra && !rb) mergedRadio[k] = ra
      else if (ra && rb) mergedRadio[k] = (rb.updatedAt || 0) >= (ra.updatedAt || 0) ? rb : ra
    }
    out.radioBookProgress = mergedRadio
  }

  if (a?.stats || b?.stats) {
    const sa = a?.stats
    const sb = b?.stats
    if (!sa) out.stats = sb
    else if (!sb) out.stats = sa
    else {
      const dailyMap: Record<string, { read: number; listen: number }> = {}
      const days = new Set([...Object.keys(sa.dailyMap || {}), ...Object.keys(sb.dailyMap || {})])
      let dailyReadSum = 0
      let dailyListenSum = 0
      for (const day of days) {
        const read = Math.max(sa.dailyMap?.[day]?.read || 0, sb.dailyMap?.[day]?.read || 0)
        const listen = Math.max(sa.dailyMap?.[day]?.listen || 0, sb.dailyMap?.[day]?.listen || 0)
        dailyMap[day] = { read, listen }
        dailyReadSum += read
        dailyListenSum += listen
      }
      out.stats = {
        totalReadSeconds: Math.max(sa.totalReadSeconds || 0, sb.totalReadSeconds || 0, dailyReadSum),
        totalListenSeconds: Math.max(sa.totalListenSeconds || 0, sb.totalListenSeconds || 0, dailyListenSum),
        dailyMap,
        booksOpened: Array.from(new Set([...(sa.booksOpened || []), ...(sb.booksOpened || [])])).sort(),
      }
    }
  }

  return Object.keys(out).length > 0 ? out : undefined
}

export function mergeDocuments(a: SyncDocument, b: SyncDocument): SyncDocument {
  const books = new Map<string, BookDescriptor>()
  for (const book of [...a.books, ...b.books]) {
    const previous = books.get(book.key)
    if (!previous || stableJson(book) < stableJson(previous)) books.set(book.key, book)
  }
  const extras = mergeExtras(a.extras, b.extras)
  return {
    schema: 1,
    books: [...books.values()].sort((x, y) => x.key.localeCompare(y.key, 'en')),
    records: mergeVersions([...a.records, ...b.records]),
    ...(extras ? { extras } : {}),
  }
}

/** 清理过期的已删除墓碑记录（保留所有活跃记录、未解决并发冲突及本机仍持有的活跃书目） */
export function compactDocument(
  doc: SyncDocument,
  tombstoneRetentionMs = 30 * 24 * 3600 * 1000,
  now = Date.now(),
  keepBookKeys?: Set<string>
): { document: SyncDocument; removedTombstones: number; removedBooks: number } {
  const byId = groups(doc.records)
  const keptRecords: SyncVersion[] = []
  let removedTombstones = 0

  for (const versions of byId.values()) {
    const isResolvedSingleDelete =
      versions.length === 1 && versions[0].deleted && now - versions[0].at >= tombstoneRetentionMs
    if (isResolvedSingleDelete) {
      removedTombstones++
      continue
    }
    keptRecords.push(...versions)
  }

  const referencedBookKeys = new Set(keptRecords.map((r) => r.bookKey))
  const keptBooks = doc.books.filter((b) => referencedBookKeys.has(b.key) || Boolean(keepBookKeys?.has(b.key)))
  const removedBooks = doc.books.length - keptBooks.length

  let extras = doc.extras
  if (extras) {
    const nextExtras: SyncExtras = { ...extras }
    if (nextExtras.deletedCollectionIds) {
      const pruned: Record<string, number> = {}
      for (const [id, at] of Object.entries(nextExtras.deletedCollectionIds)) {
        if (now - at < tombstoneRetentionMs) pruned[id] = at
        else removedTombstones++
      }
      if (Object.keys(pruned).length > 0) nextExtras.deletedCollectionIds = pruned
      else delete nextExtras.deletedCollectionIds
    }
    if (nextExtras.deletedZoneIds) {
      const pruned: Record<string, number> = {}
      for (const [id, at] of Object.entries(nextExtras.deletedZoneIds)) {
        if (now - at < tombstoneRetentionMs) pruned[id] = at
        else removedTombstones++
      }
      if (Object.keys(pruned).length > 0) nextExtras.deletedZoneIds = pruned
      else delete nextExtras.deletedZoneIds
    }
    extras = Object.keys(nextExtras).length > 0 ? nextExtras : undefined
  }

  return {
    document: {
      schema: 1,
      books: keptBooks,
      records: keptRecords.sort((a, b) => versionKey(a).localeCompare(versionKey(b), 'en')),
      ...(extras ? { extras } : {}),
    },
    removedTombstones,
    removedBooks,
  }
}

export const emptyDocument = (): SyncDocument => ({ schema: 1, books: [], records: [] })

const integer = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
const text = (s: unknown) => typeof s === 'string'
export const hashPattern = /^[a-f0-9]{64}$/

export function validAnchor(value: unknown): value is Anchor {
  const v = value as Anchor
  return !!v && text(v.edition) && integer(v.chapterIndex) && integer(v.blockIndex) && text(v.quote)
}

export function validateData(kind: SyncKind, data: Record<string, unknown>): boolean {
  if (!validAnchor(data)) return false
  if (kind === 'progress') return true
  if (!text(data.bookTitle) || !text(data.chapterTitle) || !integer(data.createdAt)) return false
  if (kind === 'bookmark') return text(data.excerpt)
  return (
    text(data.author) &&
    text(data.text) &&
    text(data.note) &&
    ['sky', 'rose', 'emerald', 'indigo', 'amber'].includes(String(data.color)) &&
    (data.style === undefined || ['highlight', 'underline'].includes(String(data.style))) &&
    (data.startOffset === undefined || integer(data.startOffset)) &&
    (data.endOffset === undefined || integer(data.endOffset))
  )
}

function sanitizeExtras(raw: unknown): SyncExtras | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const src = raw as Record<string, any>
  const out: SyncExtras = {}

  if (src.favorites && Array.isArray(src.favorites.items) && integer(src.favorites.updatedAt)) {
    out.favorites = {
      items: src.favorites.items.filter((x: unknown) => typeof x === 'string'),
      updatedAt: src.favorites.updatedAt,
    }
  }
  if (Array.isArray(src.userCollections)) {
    out.userCollections = src.userCollections.filter(
      (c: any) => c && text(c.id) && text(c.name) && Array.isArray(c.bookIds)
    )
  }
  if (src.deletedCollectionIds && typeof src.deletedCollectionIds === 'object') {
    const map: Record<string, number> = {}
    for (const [k, v] of Object.entries(src.deletedCollectionIds)) {
      if (integer(v)) map[k] = Number(v)
    }
    if (Object.keys(map).length) out.deletedCollectionIds = map
  }
  if (Array.isArray(src.customZones)) {
    out.customZones = src.customZones.filter(
      (z: any) => z && text(z.id) && text(z.name) && Array.isArray(z.bookIds)
    )
  }
  if (src.deletedZoneIds && typeof src.deletedZoneIds === 'object') {
    const map: Record<string, number> = {}
    for (const [k, v] of Object.entries(src.deletedZoneIds)) {
      if (integer(v)) map[k] = Number(v)
    }
    if (Object.keys(map).length) out.deletedZoneIds = map
  }
  if (
    src.bookOverrides &&
    src.bookOverrides.items &&
    typeof src.bookOverrides.items === 'object' &&
    !Array.isArray(src.bookOverrides.items) &&
    integer(src.bookOverrides.updatedAt)
  ) {
    const items: Record<string, BookOverride> = {}
    for (const [k, v] of Object.entries<any>(src.bookOverrides.items)) {
      if (v && typeof v === 'object') {
        const clean: BookOverride = {}
        if (text(v.title) && v.title) clean.title = v.title
        if (text(v.author) && v.author) clean.author = v.author
        if (text(v.category) && v.category) clean.category = v.category
        if (v.lang === 'zh' || v.lang === 'en') clean.lang = v.lang
        if (Object.keys(clean).length > 0) items[k] = clean
      }
    }
    out.bookOverrides = { items, updatedAt: src.bookOverrides.updatedAt }
  }
  if (src.deletedBookIds && Array.isArray(src.deletedBookIds.items) && integer(src.deletedBookIds.updatedAt)) {
    out.deletedBookIds = {
      items: src.deletedBookIds.items.filter((x: unknown) => typeof x === 'string'),
      updatedAt: src.deletedBookIds.updatedAt,
    }
  }
  if (src.radioBookProgress && typeof src.radioBookProgress === 'object' && !Array.isArray(src.radioBookProgress)) {
    const map: Record<string, RadioCheckpoint> = {}
    for (const [k, v] of Object.entries<any>(src.radioBookProgress)) {
      if (v && typeof v === 'object' && text(v.bookId) && integer(v.chapterIndex)) {
        map[k] = v as RadioCheckpoint
      }
    }
    if (Object.keys(map).length) out.radioBookProgress = map
  }
  if (src.stats && typeof src.stats === 'object' && !Array.isArray(src.stats)) {
    const dailyMap: Record<string, { read: number; listen: number }> = {}
    if (src.stats.dailyMap && typeof src.stats.dailyMap === 'object') {
      for (const [day, val] of Object.entries<any>(src.stats.dailyMap)) {
        if (val && typeof val === 'object') {
          dailyMap[day] = {
            read: Math.max(0, Number(val.read) || 0),
            listen: Math.max(0, Number(val.listen) || 0),
          }
        }
      }
    }
    out.stats = {
      totalReadSeconds: Math.max(0, Number(src.stats.totalReadSeconds) || 0),
      totalListenSeconds: Math.max(0, Number(src.stats.totalListenSeconds) || 0),
      dailyMap,
      booksOpened: Array.isArray(src.stats.booksOpened)
        ? src.stats.booksOpened.filter((x: unknown) => typeof x === 'string')
        : [],
    }
  }
  return Object.keys(out).length ? out : undefined
}

export function parseDocument(body: string): SyncDocument {
  if (new TextEncoder().encode(body).byteLength > 16 * 1024 * 1024) {
    throw new Error('同步目录文件超过 16 MiB')
  }
  const doc = JSON.parse(body)
  if (doc?.schema !== 1 || !Array.isArray(doc.books) || !Array.isArray(doc.records)) {
    throw new Error('同步格式不兼容，原文件已保留')
  }
  const bookKeys = new Set<string>()
  for (const book of doc.books) {
    if (
      !book ||
      !text(book.key) ||
      !text(book.title) ||
      !text(book.author) ||
      !text(book.category) ||
      !['zh', 'en'].includes(book.lang) ||
      bookKeys.has(book.key) ||
      !(book.key.startsWith('builtin:') || (hashPattern.test(book.hash) && book.key === 'custom:' + book.hash))
    ) {
      throw new Error('同步书目格式无效')
    }
    bookKeys.add(book.key)
  }
  for (const row of doc.records) {
    const validClock =
      row?.clock &&
      typeof row.clock === 'object' &&
      !Array.isArray(row.clock) &&
      Object.keys(row.clock).length > 0 &&
      Object.entries(row.clock).every(([key, value]) => /^[a-f0-9]{32}$/.test(key) && integer(value) && Number(value) > 0)
    if (
      !row ||
      !text(row.id) ||
      !['progress', 'highlight', 'bookmark'].includes(row.kind) ||
      !text(row.bookKey) ||
      !bookKeys.has(row.bookKey) ||
      !/^[a-f0-9]{32}$/.test(row.deviceId) ||
      !text(row.deviceName) ||
      !validClock ||
      !row.clock[row.deviceId] ||
      !integer(row.at) ||
      typeof row.deleted !== 'boolean' ||
      !row.id.startsWith(row.kind + ':') ||
      (row.kind === 'progress' && row.id !== 'progress:' + row.bookKey + ':' + row.deviceId) ||
      (row.deleted ? row.data !== null : !row.data || !validateData(row.kind, row.data))
    ) {
      throw new Error('同步记录格式无效')
    }
  }
  const extras = sanitizeExtras(doc.extras)
  return {
    schema: 1,
    books: doc.books,
    records: mergeVersions(doc.records),
    ...(extras ? { extras } : {}),
  }
}

function isLocalOrLanHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  if (['localhost', '127.0.0.1', '[::1]'].includes(h)) return true
  if (h.endsWith('.local') || h.endsWith('.lan')) return true
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(h)) return true
  return false
}

export function normalizeDirectory(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) throw new Error('请填写 WebDAV 目录地址')
  const url = new URL(trimmed)
  if (url.username || url.password || url.search || url.hash || !['https:', 'http:'].includes(url.protocol)) {
    throw new Error('请填写不含账号、查询参数和片段的 WebDAV 目录地址')
  }
  if (url.protocol === 'http:' && !isLocalOrLanHost(url.hostname)) {
    throw new Error('公网 WebDAV 目录需要使用 HTTPS（局域网 NAS 可用 HTTP）')
  }
  url.pathname = url.pathname.replace(/\/?$/, '/')
  return url.href
}

export function extractEtag(headers?: Record<string, string>): { raw?: string; isWeak: boolean } {
  const val = Object.entries(headers || {}).find(([k]) => k.toLowerCase() === 'etag')?.[1]?.trim()
  if (!val) return { isWeak: false }
  const isWeak = /^[wW]\//.test(val)
  return { raw: val, isWeak }
}

export function parseRetryAfterMs(headers?: Record<string, string>): number | undefined {
  const val = Object.entries(headers || {}).find(([k]) => k.toLowerCase() === 'retry-after')?.[1]?.trim()
  if (!val) return undefined
  const seconds = Number(val)
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, 10 * 60 * 1000)
  }
  const dateMs = Date.parse(val)
  if (Number.isFinite(dateMs) && dateMs > Date.now()) {
    return Math.min(dateMs - Date.now(), 10 * 60 * 1000)
  }
  return undefined
}

export function davFailure(response: HttpResponse): DavError {
  const retryAfterMs = parseRetryAfterMs(response.headers)
  if (response.status === 0) {
    return new DavError(
      response.error ? `网络连接失败：${response.error}` : '无法连接 WebDAV 服务器，请检查网络与地址',
      0
    )
  }
  if ([401, 403].includes(response.status)) {
    return new DavError('WebDAV 认证失败，请检查账号和应用密码（坚果云需使用第三方应用密码）', response.status)
  }
  if (response.status === 404) {
    return new DavError('WebDAV 目录或文件不存在，请先在网盘中创建该目标目录', 404)
  }
  if (response.status === 409) {
    return new DavError('WebDAV 目标父目录不存在（HTTP 409），请先确认上级目录存在', 409)
  }
  if (response.status === 423) {
    return new DavError('WebDAV 文件暂时被锁定（HTTP 423），请稍后重试', 423)
  }
  if (response.status === 429 || response.status === 503) {
    const waitHint = retryAfterMs ? `，约 ${Math.ceil(retryAfterMs / 1000)} 秒后自动重试` : '，稍后将自动重试'
    return new DavError(`WebDAV 请求频繁或服务限流（HTTP ${response.status}），本机修改已保留${waitHint}`, response.status, retryAfterMs)
  }
  return new DavError(
    `WebDAV 请求失败（HTTP ${response.status}）${response.error ? ' ' + response.error : ''}`,
    response.status,
    retryAfterMs
  )
}

const PROPFIND_XML_BODY =
  '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>'

/** 确保 WebDAV 目标目录存在；若返回 404 则自动执行 MKCOL 逐级建目录 */
export async function ensureDirectory(directory: string, request: Request): Promise<boolean> {
  const check = await request({
    url: directory,
    method: 'PROPFIND',
    headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
    body: PROPFIND_XML_BODY,
  })
  if ([200, 204, 207].includes(check.status)) return true
  if ([401, 403, 429, 503, 0].includes(check.status)) throw davFailure(check)

  // 若服务端不支持 PROPFIND（400/405/501），直接返回 true 交由后续 PUT 处理
  if ([400, 405, 501].includes(check.status)) return true

  if (check.status === 404) {
    const url = new URL(directory)
    const segments = url.pathname.split('/').filter(Boolean)
    let createdAny = false
    const mk = await request({ url: directory, method: 'MKCOL', headers: {} })
    if ([200, 201, 204, 405].includes(mk.status)) return true
    if (mk.status === 409 && segments.length > 1) {
      let currentPath = '/'
      for (const seg of segments) {
        currentPath += seg + '/'
        const target = `${url.origin}${currentPath}`
        const step = await request({ url: target, method: 'MKCOL', headers: {} })
        if ([200, 201, 204].includes(step.status)) createdAny = true
        else if (![405, 403, 301, 302].includes(step.status)) {
          if (currentPath === url.pathname) throw davFailure(step)
        }
      }
      return createdAny || true
    }
    if ([401, 403, 429, 503, 0].includes(mk.status)) throw davFailure(mk)
  }
  return false
}

/** 探测 WebDAV 目录真实存在性与同步文件 ETag 能力（解决 404 误报目录存在问题） */
export async function probeWebDav(directory: string, request: Request): Promise<ProbeResult> {
  let directoryExists = true
  const dirCheck = await request({
    url: directory,
    method: 'PROPFIND',
    headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
    body: PROPFIND_XML_BODY,
  })
  if ([401, 403, 429, 503, 0].includes(dirCheck.status)) throw davFailure(dirCheck)
  if (dirCheck.status === 404) {
    return {
      directoryExists: false,
      exists: false,
      hasEtag: false,
      isWeakEtag: false,
      booksCount: 0,
      recordsCount: 0,
    }
  }
  if (![200, 204, 207, 400, 405, 501].includes(dirCheck.status)) {
    directoryExists = false
  }

  const url = directory + 'philo-sync-v1.json'
  const response = await request({ url, method: 'GET', headers: { 'Cache-Control': 'no-cache' } })
  if (response.status === 404) {
    return { directoryExists, exists: false, hasEtag: false, isWeakEtag: false, booksCount: 0, recordsCount: 0 }
  }
  if (response.status !== 200) throw davFailure(response)
  const doc = parseDocument(response.body)
  const etag = extractEtag(response.headers)
  return {
    directoryExists: true,
    exists: true,
    hasEtag: Boolean(etag.raw),
    isWeakEtag: etag.isWeak,
    booksCount: doc.books.length,
    recordsCount: doc.records.length,
  }
}

/** 通过 PROPFIND Depth:1 列出同步目录下所有孤立的 book-<sha256>.json 文件名 */
export async function listRemoteBookFiles(directory: string, request: Request): Promise<string[]> {
  const res = await request({
    url: directory,
    method: 'PROPFIND',
    headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
    body: PROPFIND_XML_BODY,
  })
  if (![200, 207].includes(res.status)) return []
  let decoded = res.body
  try {
    decoded = decodeURIComponent(res.body)
  } catch {
    // 忽略非法百分号转义，直接按原文匹配
  }
  const matches = decoded.match(/book-[a-f0-9]{64}\.json/gi) || []
  return Array.from(new Set(matches.map((m) => m.toLowerCase())))
}

/**
 * 同步文档交换：
 * - 优先采用强/弱 ETag 条件写入（If-Match / If-None-Match）防并发覆盖
 * - 对坚果云 / Alist / Nginx / NAS 等不支持条件头、省略 ETag 或目录未建的服务端自动平滑处理
 */
export async function exchangeDocument(
  directory: string,
  local: SyncDocument,
  request: Request,
  cancelled: () => boolean = () => false,
  options?: { transformMerged?: (merged: SyncDocument) => SyncDocument }
): Promise<ExchangeResult> {
  const url = directory + 'philo-sync-v1.json'
  let writeMode: WriteMode = 'conditional'
  let triedMkcol = false

  for (let attempt = 0; attempt < 5; attempt++) {
    if (cancelled()) throw new Error('本次同步已取消')
    const response = await request({ url, method: 'GET', headers: { 'Cache-Control': 'no-cache' } })
    const missing = response.status === 404
    if (!missing && response.status !== 200) throw davFailure(response)

    const remote = missing ? emptyDocument() : parseDocument(response.body)
    const rawMerged = mergeDocuments(remote, local)
    const merged = options?.transformMerged ? options.transformMerged(rawMerged) : rawMerged
    if (!missing && stableJson(remote) === stableJson(merged)) {
      const etag = extractEtag(response.headers)
      return { document: merged, writeMode: etag.raw ? 'conditional' : 'compat' }
    }

    const body = stableJson(merged)
    parseDocument(body)
    if (cancelled()) throw new Error('本次同步已取消')

    const baseHeaders: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8' }
    const etag = missing ? { raw: undefined, isWeak: false } : extractEtag(response.headers)
    const headers: Record<string, string> = { ...baseHeaders }
    let usedConditional = false

    if (missing) {
      headers['If-None-Match'] = '*'
      usedConditional = true
    } else if (etag.raw) {
      headers['If-Match'] = etag.raw
      usedConditional = true
    } else {
      writeMode = 'compat'
    }

    let saved = await request({ url, method: 'PUT', headers, body })

    // 目录尚未创建返回 409 时，自动尝试 MKCOL 建目录后重试一次
    if (saved.status === 409 && !triedMkcol) {
      triedMkcol = true
      await ensureDirectory(directory, request)
      continue
    }

    // 兼容不支持 If-Match / If-None-Match 的 WebDAV 服务（部分 Alist / NAS / 反向代理）
    if (usedConditional && [400, 405, 501].includes(saved.status)) {
      writeMode = 'compat'
      saved = await request({ url, method: 'PUT', headers: baseHeaders, body })
    }

    if (saved.status === 412) {
      if (!missing && etag.isWeak) {
        const verify = await request({ url, method: 'GET', headers: { 'Cache-Control': 'no-cache' } })
        if (verify.status === 200 && verify.body === response.body) {
          writeMode = 'compat'
          saved = await request({ url, method: 'PUT', headers: baseHeaders, body })
          if ([200, 201, 204].includes(saved.status)) {
            return { document: merged, writeMode }
          }
          throw davFailure(saved)
        }
      }
      continue
    }

    if (![200, 201, 204].includes(saved.status)) throw davFailure(saved)
    return { document: merged, writeMode }
  }
  throw new Error('其他设备正在保存，本机修改已保留，请稍后同步')
}

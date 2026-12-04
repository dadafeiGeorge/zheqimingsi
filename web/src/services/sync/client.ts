import type { BookCatalogItem, BookmarkItem, HighlightItem } from '../../types'
import { fetchBookMeta, fetchCatalog, fetchChapter, invalidateBookMetaCache, restoreSyncedBook } from '../libraryApi'
import {
  LEARNING_DATA_EVENT,
  loadAllProgress,
  loadAllRadioBookProgress,
  loadBookOverrides,
  loadBookOverridesUpdatedAt,
  loadBookmarks,
  loadCustomBook,
  loadCustomBooksCatalog,
  loadCustomZones,
  loadDeletedBookIds,
  loadDeletedBookIdsUpdatedAt,
  loadDeletedCollectionIds,
  loadDeletedZoneIds,
  loadFavorites,
  loadFavoritesUpdatedAt,
  loadHighlights,
  loadStats,
  loadUserCollections,
  saveAllRadioBookProgress,
  saveBookOverridesMap,
  saveBookmarks,
  saveCustomBook,
  saveCustomZones,
  saveDeletedBookIdsList,
  saveDeletedCollectionIds,
  saveDeletedZoneIds,
  saveFavorites,
  saveHighlights,
  saveStats,
  saveUserCollections,
} from '../storage'
import {
  deleteSecureSecret,
  getPlatform,
  loadSecureSecret,
  nativeHttpRequest,
  saveSecureSecret,
} from '../platform'
import { chapterEdition, quoteText, resolveBlock, sha256 } from '../readingAnchor'
import { archiveBook, archiveHash, downloadBook, uploadBook, type BookArchive } from './books'
import { openSyncDatabase, type LocalValue, type SyncDatabase } from './database'
import {
  compactDocument,
  DavError,
  ensureDirectory,
  exchangeDocument,
  groups,
  listRemoteBookFiles,
  normalizeDirectory,
  preferred,
  probeWebDav,
  stableJson,
  valueKey,
  type Anchor,
  type BookDescriptor,
  type ProbeResult,
  type Request,
  type SyncExtras,
  type SyncVersion,
  type WriteMode,
} from './protocol'

export interface SyncSettings {
  directory: string
  username: string
  deviceName: string
  enabled: boolean
  /** 使用本机安全凭据存储记住 WebDAV 应用密码，重启免重输 */
  rememberPassword: boolean
  /** 是否自动下载全部远端自导书（默认关闭：按需在书架点「下载并继续」时拉取） */
  autoDownloadBooks: boolean
}

export interface ResumeItem {
  version: SyncVersion
  bookId?: string
  title: string
}

export interface CleanupResult {
  removedTombstones: number
  removedBooks: number
  removedOrphanFiles: number
}

export interface TransferStatus {
  phase: 'upload' | 'download'
  title: string
  current: number
  total: number
  bytes?: number
}

export interface SyncState {
  settings: SyncSettings
  unlocked: boolean
  hasSavedPassword: boolean
  busy: boolean
  transferStatus?: TransferStatus
  lastSuccess?: number
  writeMode?: WriteMode
  error?: string
  warning?: string
  deviceId?: string
  resumes: ResumeItem[]
  conflicts: SyncVersion[][]
  /** 远端存在、本机尚未下载的自导书数量（按需下载模式下供界面提示） */
  remoteBooksAvailable: number
}

const SETTINGS_KEY = 'philo_sync_settings_v1'
const LEGACY_SECRET_SLOT_KEY = 'webdav_app_password_v1'
const AI_NOTES_BOOK_ID = 'ai_philosophy_notes'
const AI_NOTES_BOOK_KEY = 'builtin:ai_philosophy_notes'
const AI_NOTES_EDITION = 'ai-notes-v1'
/** 面向坚果云免费版等真实 WebDAV 友好的轮询与防抖节奏 */
const FOREGROUND_POLL_MS = 90_000
const LOCAL_DEBOUNCE_MS = 2_000
export const SYNC_APPLIED_EVENT = 'philo-sync-applied'

function defaultDeviceName(): string {
  if (typeof window === 'undefined') return '本机设备'
  const p = getPlatform()
  if (p === 'electron') return 'Windows 电脑'
  if (p === 'android') return 'Android 手机'
  return '浏览器设备'
}

function loadSettings(): SyncSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
    return {
      directory: typeof raw.directory === 'string' ? raw.directory : '',
      username: typeof raw.username === 'string' ? raw.username : '',
      deviceName: typeof raw.deviceName === 'string' && raw.deviceName.trim() ? raw.deviceName : defaultDeviceName(),
      enabled: raw.enabled === true,
      rememberPassword: raw.rememberPassword !== false,
      autoDownloadBooks: raw.autoDownloadBooks === true,
    }
  } catch {
    return {
      directory: '',
      username: '',
      deviceName: defaultDeviceName(),
      enabled: false,
      rememberPassword: true,
      autoDownloadBooks: false,
    }
  }
}

export const initialSyncState = (): SyncState => ({
  settings: loadSettings(),
  unlocked: false,
  hasSavedPassword: false,
  busy: false,
  resumes: [],
  conflicts: [],
  remoteBooksAvailable: 0,
})

const bookKey = (book: BookCatalogItem) => book.syncKey || (book.isCustom ? undefined : 'builtin:' + book.id)

async function secretSlotFor(directory: string, username: string): Promise<string> {
  const norm = normalizeDirectory(directory)
  const hash = await sha256(norm + '\n' + username)
  return 'webdav_pwd_v2_' + hash.slice(0, 24)
}

function annotationData(item: HighlightItem | BookmarkItem, anchor: Anchor): Record<string, unknown> {
  const shared = {
    ...anchor,
    bookTitle: item.bookTitle,
    chapterTitle: item.chapterTitle,
    createdAt: item.createdAt,
  }
  if ('note' in item) {
    return {
      ...shared,
      author: item.author,
      text: item.text,
      note: item.note,
      color: item.color,
      style: item.style,
      groupId: item.groupId,
      startOffset: item.syncOffsets ? item.syncOffsets.startOffset : item.startOffset,
      endOffset: item.syncOffsets ? item.syncOffsets.endOffset : item.endOffset,
    }
  }
  return { ...shared, excerpt: item.excerpt }
}

function snapshotFingerprint(item: LocalValue | undefined): string {
  return stableJson(item?.data ?? null)
}

function encodeBasicAuth(username: string, password: string): string {
  const bytes = new TextEncoder().encode(username + ':' + password)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return 'Basic ' + btoa(binary)
}

function collectLocalExtras(): SyncExtras {
  const favorites = loadFavorites()
  const favUpdatedAt = loadFavoritesUpdatedAt()
  const userCollections = loadUserCollections()
  const deletedCollectionIds = loadDeletedCollectionIds()
  const customZones = loadCustomZones()
  const deletedZoneIds = loadDeletedZoneIds()
  const bookOverrides = loadBookOverrides()
  const bookOverridesUpdatedAt = loadBookOverridesUpdatedAt()
  const deletedBookIds = loadDeletedBookIds()
  const deletedBookIdsUpdatedAt = loadDeletedBookIdsUpdatedAt()
  const radioBookProgress = loadAllRadioBookProgress()
  const stats = loadStats()

  const out: SyncExtras = {}
  if (favorites.length > 0 || favUpdatedAt > 0) {
    out.favorites = { items: favorites, updatedAt: favUpdatedAt || 1 }
  }
  if (userCollections.length > 0 || Object.keys(deletedCollectionIds).length > 0) {
    out.userCollections = userCollections
    if (Object.keys(deletedCollectionIds).length > 0) out.deletedCollectionIds = deletedCollectionIds
  }
  if (customZones.length > 0 || Object.keys(deletedZoneIds).length > 0) {
    out.customZones = customZones
    if (Object.keys(deletedZoneIds).length > 0) out.deletedZoneIds = deletedZoneIds
  }
  if (Object.keys(bookOverrides).length > 0 || bookOverridesUpdatedAt > 0) {
    out.bookOverrides = { items: bookOverrides, updatedAt: bookOverridesUpdatedAt || 1 }
  }
  if (deletedBookIds.length > 0 || deletedBookIdsUpdatedAt > 0) {
    out.deletedBookIds = { items: deletedBookIds, updatedAt: deletedBookIdsUpdatedAt || 1 }
  }
  if (Object.keys(radioBookProgress).length > 0) {
    out.radioBookProgress = radioBookProgress
  }
  if (stats.totalReadSeconds > 0 || stats.totalListenSeconds > 0 || stats.booksOpened.length > 0) {
    out.stats = stats
  }
  return out
}

export function createSyncClient() {
  let state = initialSyncState()
  let db: SyncDatabase | undefined
  let opening: Promise<void> | undefined
  let secret = ''
  let generation = 0
  let stopped = false
  let busy: Promise<void> | undefined
  let syncAgain = false
  let localTask: Promise<void> = Promise.resolve()
  let captureTimer: number | undefined
  let retryAt = 0
  let retryDelay = 3000
  const listeners = new Set<(state: SyncState) => void>()
  const archiveCache = new Map<string, { hash: string; archive: BookArchive }>()
  let localBooks = new Map<string, BookCatalogItem>()
  const assets = new Map<string, { descriptor: BookDescriptor; archive: BookArchive }>()
  const uploaded = new Set<string>()
  const editions = new Map<string, Promise<string>>()
  let catalog: BookCatalogItem[] = []

  function update(patch: Partial<SyncState>) {
    if (stopped) return
    state = { ...state, ...patch }
    listeners.forEach((fn) => fn(state))
  }

  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = localTask.then(job)
    localTask = result.then(
      () => {},
      () => {}
    )
    return result
  }

  async function initialize() {
    if (db || !state.settings.directory) return
    if (!opening) {
      const scope = normalizeDirectory(state.settings.directory) + '\n' + state.settings.username
      opening = (async () => {
        db = await openSyncDatabase(await sha256(scope))
        update({ deviceId: db.deviceId })
      })().finally(() => {
        opening = undefined
      })
    }
    await opening
  }

  async function loadScopedPassword(directory: string, username: string): Promise<string> {
    if (!directory) return ''
    try {
      const slot = await secretSlotFor(directory, username)
      const scoped = await loadSecureSecret(slot)
      if (scoped) return scoped
      // 仅当与已保存配置完全一致时，兼容一次性迁移旧版单一密码槽
      const sameProfile =
        state.settings.directory &&
        normalizeDirectory(directory) === normalizeDirectory(state.settings.directory) &&
        username === state.settings.username
      if (sameProfile) {
        const legacy = await loadSecureSecret(LEGACY_SECRET_SLOT_KEY)
        if (legacy) {
          await saveSecureSecret(slot, legacy)
          await deleteSecureSecret(LEGACY_SECRET_SLOT_KEY)
          return legacy
        }
      }
      return ''
    } catch {
      return ''
    }
  }

  async function prepareBooks() {
    assets.clear()
    const custom = loadCustomBooksCatalog()
    for (const item of custom) {
      let cached = archiveCache.get(item.id)
      if (!cached) {
        const book = await loadCustomBook(item.id)
        if (!book) continue
        const archive = archiveBook(book)
        cached = { archive, hash: await archiveHash(archive) }
        archiveCache.set(item.id, cached)
        if (book.meta.syncKey !== 'custom:' + cached.hash) {
          book.meta.syncKey = 'custom:' + cached.hash
          await saveCustomBook(book)
        }
      }
      const key = 'custom:' + cached.hash
      const descriptor: BookDescriptor = {
        key,
        hash: cached.hash,
        title: item.title,
        author: item.author,
        category: item.category,
        lang: item.lang || 'zh',
      }
      assets.set(key, { descriptor, archive: cached.archive })
    }
    catalog = await fetchCatalog()
    localBooks = new Map([...catalog, ...loadCustomBooksCatalog()].map((book) => [book.id, book]))
    const books: BookDescriptor[] = catalog
      .filter((b) => bookKey(b))
      .map(
        (b) =>
          assets.get(bookKey(b)!)?.descriptor || {
            key: bookKey(b)!,
            title: b.title,
            author: b.author,
            category: b.category,
            lang: b.lang || 'zh',
          }
      )
    for (const { descriptor } of assets.values()) {
      if (!books.some((b) => b.key === descriptor.key)) books.push(descriptor)
    }
    // 支持 AI 独立问答保存的笔记参与自动跨端同步
    if (loadHighlights().some((h) => h.bookId === AI_NOTES_BOOK_ID)) {
      if (!books.some((b) => b.key === AI_NOTES_BOOK_KEY)) {
        books.push({
          key: AI_NOTES_BOOK_KEY,
          title: 'AI 哲思问答',
          author: 'AI 哲思导师',
          category: '思想笔记',
          lang: 'zh',
        })
      }
    }
    return books
  }

  async function editionFor(bookId: string, chapterIndex: number) {
    if (bookId === AI_NOTES_BOOK_ID) return AI_NOTES_EDITION
    const key = bookId + ':' + chapterIndex
    if (!editions.has(key)) editions.set(key, fetchChapter(bookId, chapterIndex).then(chapterEdition))
    try {
      return await editions.get(key)!
    } catch (e) {
      editions.delete(key)
      throw e
    }
  }

  async function snapshot(): Promise<LocalValue[]> {
    const initialData = stableJson([loadAllProgress(), loadHighlights(), loadBookmarks()])
    if (!db) return []
    const lookup = localBooks
    const values: LocalValue[] = []
    for (const progress of Object.values(loadAllProgress())) {
      const book = lookup.get(progress.bookId)
      const key = book && bookKey(book)
      if (!key || !progress.anchor) continue
      values.push({
        id: 'progress:' + key + ':' + db.deviceId,
        kind: 'progress',
        bookKey: key,
        data: { ...progress.anchor, at: progress.updatedAt },
      })
    }
    for (const [kind, items] of [
      ['highlight', loadHighlights()],
      ['bookmark', loadBookmarks()],
    ] as const) {
      for (const item of items) {
        const isAiNote = item.bookId === AI_NOTES_BOOK_ID
        const book = lookup.get(item.bookId)
        const key = isAiNote ? AI_NOTES_BOOK_KEY : book && bookKey(book)
        if (!key) continue
        try {
          const edition = await editionFor(item.bookId, item.chapterIndex)
          const anchor: Anchor = {
            edition,
            chapterIndex: item.chapterIndex,
            blockIndex: item.blockIndex,
            quote: quoteText('text' in item ? item.text : item.excerpt),
          }
          values.push({
            id: kind + ':' + item.id,
            kind,
            bookKey: key,
            data: annotationData(item, item.syncAnchor || anchor),
          })
        } catch {
          // 跳过已缺失章节条目，避免阻塞正常同步
        }
      }
    }
    if (initialData !== stableJson([loadAllProgress(), loadHighlights(), loadBookmarks()])) {
      return snapshot()
    }
    return values
  }

  async function capture() {
    if (!db) return []
    const books = await prepareBooks()
    const values = await snapshot()
    const extras = collectLocalExtras()
    const presentIds = new Set([
      ...loadHighlights().map((item) => 'highlight:' + item.id),
      ...loadBookmarks().map((item) => 'bookmark:' + item.id),
    ])
    await db.capture(values, books, state.settings.deviceName || defaultDeviceName(), presentIds, extras)
    await db.markBooks([...assets.keys()])
    return values
  }

  const onLocalChange = () => {
    if (!state.settings.enabled || !secret || !db) return
    window.clearTimeout(captureTimer)
    captureTimer = window.setTimeout(() => {
      enqueue(capture)
        .then(() => {
          if (busy) syncAgain = true
          else void sync()
        })
        .catch((e) => update({ error: e.message }))
    }, LOCAL_DEBOUNCE_MS)
  }

  async function refreshState() {
    if (!db) return
    const document = await db.document()
    const candidates = new Map(catalog.filter((b) => bookKey(b)).map((b) => [bookKey(b)!, b]))
    const descriptions = new Map(document.books.map((b) => [b.key, b]))
    const localProgress = loadAllProgress()
    const resumes = document.records
      .filter((row) => row.kind === 'progress' && !row.deleted && row.deviceId !== db!.deviceId)
      .map((version) => ({
        version,
        bookId: candidates.get(version.bookKey)?.id,
        title: descriptions.get(version.bookKey)?.title || version.bookKey,
      }))
      .filter((item) => {
        if (!item.bookId) return true
        const local = localProgress[item.bookId]
        // 若本机对同一本书已有更新的阅读进度，不再重复提示另一设备的更早位置
        return !local || item.version.at > (local.updatedAt || 0) + 3000
      })
      .sort((a, b) => b.version.at - a.version.at)
    const conflicts = [...groups(document.records).values()].filter(
      (group) => group[0].kind !== 'progress' && new Set(group.map(valueKey)).size > 1
    )
    const remoteBooksAvailable = document.books.filter(
      (b) => Boolean(b.hash) && !candidates.has(b.key)
    ).length
    update({ resumes, conflicts, remoteBooksAvailable })
  }

  function applyRemoteExtras(extras?: SyncExtras) {
    if (!extras) return
    if (extras.favorites) {
      const curAt = loadFavoritesUpdatedAt()
      const curItems = loadFavorites()
      if (extras.favorites.updatedAt > curAt && stableJson(curItems) !== stableJson(extras.favorites.items)) {
        saveFavorites(extras.favorites.items, { updatedAt: extras.favorites.updatedAt, silent: true })
      }
    }
    if (extras.deletedCollectionIds) {
      const mergedDel = { ...loadDeletedCollectionIds(), ...extras.deletedCollectionIds }
      saveDeletedCollectionIds(mergedDel)
    }
    if (extras.userCollections) {
      if (stableJson(loadUserCollections()) !== stableJson(extras.userCollections)) {
        saveUserCollections(extras.userCollections, { silent: true })
      }
    }
    if (extras.deletedZoneIds) {
      const mergedDel = { ...loadDeletedZoneIds(), ...extras.deletedZoneIds }
      saveDeletedZoneIds(mergedDel)
    }
    if (extras.customZones) {
      if (stableJson(loadCustomZones()) !== stableJson(extras.customZones)) {
        saveCustomZones(extras.customZones, { silent: true })
      }
    }
    if (extras.bookOverrides) {
      const curAt = loadBookOverridesUpdatedAt()
      if (
        extras.bookOverrides.updatedAt > curAt &&
        stableJson(loadBookOverrides()) !== stableJson(extras.bookOverrides.items)
      ) {
        saveBookOverridesMap(extras.bookOverrides.items, {
          updatedAt: extras.bookOverrides.updatedAt,
          silent: true,
        })
        invalidateBookMetaCache()
      }
    }
    if (extras.deletedBookIds) {
      const curAt = loadDeletedBookIdsUpdatedAt()
      if (
        extras.deletedBookIds.updatedAt > curAt &&
        stableJson(loadDeletedBookIds()) !== stableJson(extras.deletedBookIds.items)
      ) {
        saveDeletedBookIdsList(extras.deletedBookIds.items, {
          updatedAt: extras.deletedBookIds.updatedAt,
          silent: true,
        })
        invalidateBookMetaCache()
      }
    }
    if (extras.radioBookProgress) {
      const cur = loadAllRadioBookProgress()
      const next = { ...cur }
      let changed = false
      for (const [bid, cp] of Object.entries(extras.radioBookProgress)) {
        if (!next[bid] || (cp.updatedAt || 0) > (next[bid].updatedAt || 0)) {
          next[bid] = cp
          changed = true
        }
      }
      if (changed) saveAllRadioBookProgress(next)
    }
    if (extras.stats) {
      if (stableJson(loadStats()) !== stableJson(extras.stats)) {
        saveStats(extras.stats)
      }
    }
  }

  async function applyRemote(before: LocalValue[]) {
    if (!db) return
    const document = await db.document()
    const lookup = new Map<string, string>(catalog.filter((b) => bookKey(b)).map((b) => [bookKey(b)!, b.id]))
    lookup.set(AI_NOTES_BOOK_KEY, AI_NOTES_BOOK_ID)

    const locations = new Map<
      string,
      { index: number; unresolved: boolean; anchor: Anchor; start?: number; end?: number }
    >()

    for (const versions of groups(document.records).values()) {
      const row = preferred(versions)
      const bookId = lookup.get(row.bookKey)
      if (row.kind === 'progress' || row.deleted || !bookId) continue
      const data = row.data!
      const anchor: Anchor = {
        edition: String(data.edition),
        chapterIndex: Number(data.chapterIndex),
        blockIndex: Number(data.blockIndex),
        quote: String(data.quote),
      }
      if (bookId === AI_NOTES_BOOK_ID) {
        locations.set(row.id, { index: 0, unresolved: false, anchor })
        continue
      }
      try {
        const ch = await fetchChapter(bookId, anchor.chapterIndex)
        const edition = await editionFor(bookId, ch.chapterIndex)
        const index = resolveBlock(anchor, edition, ch.blocks)
        let start = data.startOffset as number | undefined
        let end = data.endOffset as number | undefined
        if (index !== undefined && edition !== anchor.edition && typeof data.text === 'string') {
          const block = ch.blocks.find((b) => b.index === index)
          const text = block?.speakText || block?.text || ''
          const offset = text.indexOf(data.text)
          start = offset >= 0 ? offset : undefined
          end = offset >= 0 ? offset + data.text.length : undefined
        }
        locations.set(row.id, { index: index ?? -1, unresolved: index === undefined, anchor, start, end })
      } catch {
        locations.set(row.id, { index: -1, unresolved: true, anchor })
      }
    }

    const current = new Map((await snapshot()).map((item) => [item.id, item]))
    const captured = new Map(before.map((item) => [item.id, item]))
    const acknowledged: SyncVersion[] = []
    const high = new Map(loadHighlights().map((item) => [item.id, item]))
    const marks = new Map(loadBookmarks().map((item) => [item.id, item]))

    for (const [id, versions] of groups(document.records)) {
      if (versions[0].kind === 'progress') continue
      const row = preferred(versions)
      const localId = id.slice(row.kind.length + 1)
      if (snapshotFingerprint(current.get(id)) !== snapshotFingerprint(captured.get(id))) continue
      const bookId = lookup.get(row.bookKey)
      if (!bookId && !row.deleted) continue
      const destination = row.kind === 'highlight' ? high : marks
      if (row.deleted) {
        destination.delete(localId)
      } else {
        const data = row.data!
        const location = locations.get(row.id)!
        const common = {
          id: localId,
          bookId: bookId!,
          bookTitle: String(data.bookTitle),
          chapterTitle: String(data.chapterTitle),
          chapterIndex: Number(data.chapterIndex),
          blockIndex: location.index,
          createdAt: Number(data.createdAt),
          updatedAt: row.at,
          syncAnchor: location.anchor,
          locationUnresolved: location.unresolved,
        }
        if (row.kind === 'highlight') {
          high.set(localId, {
            ...common,
            author: String(data.author),
            text: String(data.text),
            note: String(data.note),
            color: data.color as HighlightItem['color'],
            style: data.style as HighlightItem['style'],
            groupId: typeof data.groupId === 'string' ? data.groupId : undefined,
            startOffset: location.start,
            endOffset: location.end,
            syncOffsets: {
              startOffset: data.startOffset as number | undefined,
              endOffset: data.endOffset as number | undefined,
            },
          })
        } else {
          marks.set(localId, { ...common, excerpt: String(data.excerpt) })
        }
      }
      acknowledged.push(row)
    }

    const highlights = [...high.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    const bookmarks = [...marks.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    if (stableJson(loadHighlights()) !== stableJson(highlights)) saveHighlights(highlights, { silent: true })
    if (stableJson(loadBookmarks()) !== stableJson(bookmarks)) saveBookmarks(bookmarks, { silent: true })
    applyRemoteExtras(document.extras)
    if (acknowledged.length) await db.acknowledge(acknowledged)
    window.dispatchEvent(new Event(SYNC_APPLIED_EVENT))
  }

  function requestFor(username: string, password: string): Request {
    const auth = encodeBasicAuth(username, password)
    return (req) =>
      nativeHttpRequest({
        ...req,
        timeoutMs: 45000,
        headers: { ...req.headers, Authorization: auth },
      })
  }

  async function run() {
    if (!state.settings.enabled || !secret || stopped) return
    const revision = generation
    const cancelled = () => stopped || revision !== generation || !state.settings.enabled || !secret
    update({ busy: true, error: undefined, warning: undefined })
    try {
      await initialize()
      await enqueue(capture)
      const request = requestFor(state.settings.username, secret)

      // 优先同步轻量主文档（进度、批注、书签、合集、收藏、电台进度、统计），绝不被大体积自导书卡住
      const exchanged = await exchangeDocument(state.settings.directory, await db!.document(), request, cancelled)
      if (cancelled()) return
      await db!.merge(exchanged.document)

      // 立即将主文档变更投影到本地 UI
      await enqueue(async () => {
        const before = await capture()
        if (!cancelled()) await applyRemote(before)
      })
      await refreshState()

      // 后台容错上传本地自导书：实时上报上传进度，单本书失败不阻塞其他书籍与整体同步成功
      const bookWarnings: string[] = []
      const pendingUploads = [...assets.values()].filter(({ descriptor }) => !uploaded.has(descriptor.key))
      for (let i = 0; i < pendingUploads.length; i++) {
        if (cancelled()) return
        const { descriptor, archive } = pendingUploads[i]
        const estBytes = new TextEncoder().encode(stableJson(archive)).byteLength
        update({
          transferStatus: {
            phase: 'upload',
            title: descriptor.title,
            current: i + 1,
            total: pendingUploads.length,
            bytes: estBytes,
          },
        })
        try {
          await uploadBook(state.settings.directory, descriptor, archive, request)
          uploaded.add(descriptor.key)
        } catch (bookErr: any) {
          bookWarnings.push(`《${descriptor.title}》上传暂未完成（${bookErr?.message || '网络波动'}）`)
        }
      }

      // 仅当用户显式开启「自动下载全部远端自导书」时自动拉取；默认按需点击「下载并继续」时拉取
      if (state.settings.autoDownloadBooks) {
        const receivedKeys = new Set(await db!.receivedBooks())
        const pendingDownloads = exchanged.document.books.filter(
          (b) => b.hash && !assets.has(b.key) && !receivedKeys.has(b.key)
        )
        let downloadedAny = false
        for (let i = 0; i < pendingDownloads.length; i++) {
          if (cancelled()) return
          const descriptor = pendingDownloads[i]
          update({
            transferStatus: {
              phase: 'download',
              title: descriptor.title,
              current: i + 1,
              total: pendingDownloads.length,
            },
          })
          try {
            const archive = await downloadBook(state.settings.directory, descriptor, request)
            if (cancelled()) return
            await restoreSyncedBook(archive, descriptor)
            await db!.markBooks([descriptor.key])
            downloadedAny = true
          } catch (dlErr: any) {
            bookWarnings.push(`《${descriptor.title}》下载暂未完成（${dlErr?.message || '网络波动'}）`)
          }
        }
        if (downloadedAny && !cancelled()) {
          await enqueue(async () => {
            const before = await capture()
            if (!cancelled()) await applyRemote(before)
          })
          await refreshState()
        }
      }

      retryDelay = 3000
      retryAt = 0
      update({
        lastSuccess: Date.now(),
        writeMode: exchanged.writeMode,
        transferStatus: undefined,
        error: undefined,
        warning: bookWarnings.length > 0 ? bookWarnings.slice(0, 2).join('；') : undefined,
      })
    } catch (error: any) {
      if (!cancelled()) {
        const serverWait = error instanceof DavError && error.retryAfterMs ? error.retryAfterMs : 0
        const waitMs = Math.max(retryDelay, serverWait)
        retryAt = Date.now() + waitMs
        retryDelay = Math.min(retryDelay * 2, 120_000)
        update({ error: error?.message || '同步失败，本机修改已保留', transferStatus: undefined })
      }
    } finally {
      update({ busy: false, transferStatus: undefined })
    }
  }

  function sync() {
    if (!busy) {
      syncAgain = false
      busy = run().finally(() => {
        busy = undefined
        if (syncAgain && secret && !stopped) window.setTimeout(() => void sync(), 0)
      })
    }
    return busy
  }

  async function testConnection(config: SyncSettings, inputPassword: string): Promise<ProbeResult> {
    const dir = normalizeDirectory(config.directory)
    if (config.username.includes(':')) throw new Error('WebDAV 用户名不能含冒号')
    const sameActiveProfile =
      state.settings.directory &&
      dir === normalizeDirectory(state.settings.directory) &&
      config.username === state.settings.username
    const effectivePwd =
      inputPassword ||
      (sameActiveProfile ? secret : '') ||
      (await loadScopedPassword(dir, config.username))
    if (!effectivePwd) throw new Error('请先输入该账号对应的 WebDAV 应用密码')
    return probeWebDav(dir, requestFor(config.username, effectivePwd))
  }

  async function configure(config: SyncSettings, inputPassword: string) {
    if (!config.deviceName.trim()) throw new Error('请填写设备名称')
    if (config.username.includes(':')) throw new Error('WebDAV 用户名不能含冒号')
    const normalizedDir = normalizeDirectory(config.directory)
    const changedProfile = normalizedDir !== state.settings.directory || config.username !== state.settings.username
    const effectivePwd =
      inputPassword ||
      (!changedProfile ? secret : '') ||
      (await loadScopedPassword(normalizedDir, config.username))
    if (!effectivePwd) throw new Error('请输入 WebDAV 应用密码')

    const next: SyncSettings = {
      ...config,
      directory: normalizedDir,
      deviceName: config.deviceName.trim(),
    }
    if (busy) throw new Error('正在同步，请等待本次完成后修改设置')
    generation++

    // 自动检测并按需通过 MKCOL 创建目标同步目录，省去手动去网盘建文件夹
    const request = requestFor(next.username, effectivePwd)
    await ensureDirectory(next.directory, request)

    if (changedProfile) {
      await localTask
      await opening
      db?.close()
      db = undefined
      uploaded.clear()
      assets.clear()
      archiveCache.clear()
      editions.clear()
    }
    secret = effectivePwd
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))

    const slot = await secretSlotFor(next.directory, next.username)
    let savedPwd = false
    if (next.rememberPassword) {
      savedPwd = await saveSecureSecret(slot, effectivePwd)
    } else {
      await deleteSecureSecret(slot)
    }

    update({
      settings: next,
      unlocked: true,
      hasSavedPassword: savedPwd,
      error: undefined,
      warning: undefined,
      resumes: changedProfile ? [] : state.resumes,
      conflicts: changedProfile ? [] : state.conflicts,
    })
    await initialize()
    await enqueue(capture)
    await refreshState()
    await sync()
  }

  async function lock(clearSaved = true) {
    generation++
    secret = ''
    const nextSettings: SyncSettings = { ...state.settings, enabled: false }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(nextSettings))
    if (clearSaved) {
      if (state.settings.directory) {
        try {
          const slot = await secretSlotFor(state.settings.directory, state.settings.username)
          await deleteSecureSecret(slot)
        } catch {}
      }
      await deleteSecureSecret(LEGACY_SECRET_SLOT_KEY)
    }
    update({
      settings: nextSettings,
      unlocked: false,
      hasSavedPassword: clearSaved ? false : state.hasSavedPassword,
      error: undefined,
      warning: undefined,
    })
  }

  async function resolveConflict(row: SyncVersion) {
    if (!db) return
    await enqueue(async () => {
      const before = await capture()
      await db!.resolve(row.id, row, state.settings.deviceName || defaultDeviceName())
      await applyRemote(before)
      await refreshState()
    })
    await sync()
  }

  /** 清理云端过期删除墓碑与孤立未引用的 book-<hash>.json 文件（并发安全：412 重试时不丢失其他设备新写入） */
  async function cleanupCloudStorage(tombstoneRetentionMs = 30 * 24 * 3600 * 1000): Promise<CleanupResult> {
    const { dir, request } = await requireActiveDav()
    await initialize()
    if (!db) throw new Error('同步数据库尚未就绪')
    if (busy) throw new Error('正在同步，请稍候再清理')

    await enqueue(prepareBooks)
    const activeLocalKeys = new Set(assets.keys())
    let removedTombstones = 0
    let removedBooks = 0
    const exchanged = await exchangeDocument(dir, await db.document(), request, () => false, {
      transformMerged: (merged) => {
        const res = compactDocument(merged, tombstoneRetentionMs, Date.now(), activeLocalKeys)
        removedTombstones = res.removedTombstones
        removedBooks = res.removedBooks
        return res.document
      },
    })
    const compacted = exchanged.document
    if (removedTombstones > 0 || removedBooks > 0) {
      await db.replaceDocument(compacted)
    }

    // 扫描并清理不再被任何记录或本机书架引用的孤立自导书文件
    const activeHashes = new Set(compacted.books.map((b) => b.hash).filter(Boolean))
    for (const { descriptor } of assets.values()) {
      if (descriptor.hash) activeHashes.add(descriptor.hash)
    }
    const remoteFiles = await listRemoteBookFiles(dir, request)
    let removedOrphanFiles = 0
    for (const fileName of remoteFiles) {
      const match = fileName.match(/^book-([a-f0-9]{64})\.json$/i)
      if (!match) continue
      const hash = match[1].toLowerCase()
      if (!activeHashes.has(hash)) {
        const delRes = await request({ url: dir + fileName, method: 'DELETE', headers: {} })
        if ([200, 204, 404].includes(delRes.status)) {
          removedOrphanFiles++
          uploaded.delete('custom:' + hash)
        }
      }
    }
    await refreshState()
    return { removedTombstones, removedBooks, removedOrphanFiles }
  }

  function start() {
    stopped = false
    window.addEventListener(LEARNING_DATA_EVENT, onLocalChange)
    const onForeground = () => {
      if (!document.hidden && secret && state.settings.enabled && Date.now() >= retryAt) void sync()
    }
    const onVisibility = () => {
      if (document.hidden) {
        window.dispatchEvent(new Event('philo-flush-reading'))
        if (secret && state.settings.enabled) void sync()
      } else if (secret && state.settings.enabled && Date.now() >= retryAt) {
        void sync()
      }
    }
    const onBackground = () => {
      window.dispatchEvent(new Event('philo-flush-reading'))
      if (secret && state.settings.enabled) void sync()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('philo-app-background', onBackground)
    window.addEventListener('online', onForeground)
    window.addEventListener('philo-app-foreground', onForeground)
    const timer = window.setInterval(() => {
      if (!document.hidden && secret && state.settings.enabled && Date.now() >= retryAt) void sync()
    }, FOREGROUND_POLL_MS)

    // 启动时自动从系统安全凭据库恢复当前配置对应的已记住密码并无感开启同步
    ;(async () => {
      try {
        const savedPwd =
          state.settings.rememberPassword && state.settings.directory
            ? await loadScopedPassword(state.settings.directory, state.settings.username)
            : ''
        if (stopped) return
        if (savedPwd) {
          update({ hasSavedPassword: true })
        }
        if (state.settings.directory) {
          await initialize()
          catalog = await fetchCatalog()
          await refreshState()
        }
        if (state.settings.enabled && savedPwd && !stopped) {
          secret = savedPwd
          update({ unlocked: true })
          void sync()
        }
      } catch (e: any) {
        if (!stopped) update({ error: e?.message })
      }
    })()

    return () => {
      stopped = true
      generation++
      secret = ''
      window.clearInterval(timer)
      window.clearTimeout(captureTimer)
      window.removeEventListener(LEARNING_DATA_EVENT, onLocalChange)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('philo-app-background', onBackground)
      window.removeEventListener('online', onForeground)
      window.removeEventListener('philo-app-foreground', onForeground)
      Promise.allSettled([localTask, busy, opening]).then(() => {
        if (stopped) {
          db?.close()
          db = undefined
        }
      })
    }
  }

  async function resume(item: ResumeItem): Promise<{ bookId: string; anchor: Anchor }> {
    if (!item.version.data) throw new Error('此进度没有有效阅读位置')
    let bookId = item.bookId
    if (!bookId) {
      if (!secret || !db) throw new Error('请先在设置页启用 WebDAV 跨设备同步')
      const descriptor = (await db.document()).books.find((b) => b.key === item.version.bookKey)
      if (!descriptor?.hash) throw new Error('本机书库尚未收录此书')
      const archive = await downloadBook(
        state.settings.directory,
        descriptor,
        requestFor(state.settings.username, secret)
      )
      const book = await restoreSyncedBook(archive, descriptor)
      bookId = book.id
      await db.markBooks([descriptor.key])
      catalog = await fetchCatalog()
      await enqueue(async () => {
        const before = await capture()
        await applyRemote(before)
      })
      await refreshState()
      window.dispatchEvent(new Event(SYNC_APPLIED_EVENT))
    }
    const data = item.version.data
    const meta = await fetchBookMeta(bookId)
    const chapterIndex = Math.min(Number(data.chapterIndex), Math.max(0, meta.chapters.length - 1))
    return {
      bookId,
      anchor: {
        edition: String(data.edition),
        chapterIndex,
        blockIndex: Number(data.blockIndex),
        quote: String(data.quote),
      },
    }
  }

  async function requireActiveDav(): Promise<{ dir: string; request: Request }> {
    if (!state.settings.directory) throw new Error('请先在设置页配置 WebDAV 同步目录')
    const pwd =
      secret ||
      (state.settings.rememberPassword
        ? await loadScopedPassword(state.settings.directory, state.settings.username)
        : '')
    if (!pwd) throw new Error('请先在设置页输入 WebDAV 应用密码并启用同步')
    return {
      dir: normalizeDirectory(state.settings.directory),
      request: requestFor(state.settings.username, pwd),
    }
  }

  async function uploadCloudBackup(jsonContent: string): Promise<{ fileName: string; sizeBytes: number }> {
    const { dir, request } = await requireActiveDav()
    await ensureDirectory(dir, request)
    const fileName = 'philo-backup-latest.json'
    const res = await request({
      url: dir + fileName,
      method: 'PUT',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: jsonContent,
    })
    if (![200, 201, 204].includes(res.status)) {
      throw new Error(
        res.status === 401 || res.status === 403
          ? 'WebDAV 认证失败，请检查账号和密码'
          : `上传云端备份失败（HTTP ${res.status}）`
      )
    }
    return { fileName, sizeBytes: new TextEncoder().encode(jsonContent).byteLength }
  }

  async function downloadCloudBackup(): Promise<string> {
    const { dir, request } = await requireActiveDav()
    const fileName = 'philo-backup-latest.json'
    const res = await request({
      url: dir + fileName,
      method: 'GET',
      headers: { 'Cache-Control': 'no-cache' },
    })
    if (res.status === 404) {
      throw new Error('WebDAV 目录中尚无全量备份文件，请先在另一台设备点击「备份到云端」')
    }
    if (res.status !== 200) {
      throw new Error(
        res.status === 401 || res.status === 403
          ? 'WebDAV 认证失败，请检查账号和密码'
          : `下载云端备份失败（HTTP ${res.status}）`
      )
    }
    return res.body
  }

  async function uploadCloudNotesMarkdown(mdContent: string): Promise<{ fileName: string }> {
    const { dir, request } = await requireActiveDav()
    await ensureDirectory(dir, request)
    const fileName = 'philo-notes-latest.md'
    const res = await request({
      url: dir + fileName,
      method: 'PUT',
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
      body: mdContent,
    })
    if (![200, 201, 204].includes(res.status)) {
      throw new Error(
        res.status === 401 || res.status === 403
          ? 'WebDAV 认证失败，请检查账号和密码'
          : `上传笔记至 WebDAV 失败（HTTP ${res.status}）`
      )
    }
    return { fileName }
  }

  return {
    subscribe(fn: (s: SyncState) => void) {
      listeners.add(fn)
      fn(state)
      return () => {
        listeners.delete(fn)
      }
    },
    getState: () => state,
    testConnection,
    configure,
    lock,
    sync,
    resolveConflict,
    cleanupCloudStorage,
    resume,
    uploadCloudBackup,
    downloadCloudBackup,
    uploadCloudNotesMarkdown,
    start,
  }
}

export type SyncClient = ReturnType<typeof createSyncClient>

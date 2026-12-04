/// <reference types="vite/client" />
import { getUiLang, setUiLang } from './i18n'
import { APP_BUILD_DATE, APP_VERSION_LABEL } from '../version'
import type {
  AiConversation,
  AiSettings,
  BookCatalogItem,
  BookMeta,
  BookOverride,
  BookmarkItem,
  ChapterContent,
  CustomReadingZone,
  HighlightItem,
  HighlightStyle,
  RadioCheckpoint,
  RadioQueueItem,
  RadioSettings,
  ReaderSettings,
  ReadingProgress,
  StudyStats,
  TranslationSettings,
  UserCollection,
} from '../types'

/** 本地学习数据变更事件（供界面刷新与未来网络同步模块低耦合订阅） */
export const LEARNING_DATA_EVENT = 'philo-learning-data-changed'
function learningDataChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LEARNING_DATA_EVENT))
}

const KEYS = {
  settings: 'lumen_reader_settings_v1',
  radioSettings: 'lumen_radio_settings_v1',
  radioCheckpoint: 'lumen_radio_checkpoint_v1',
  radioBookProgress: 'lumen_radio_book_progress_v1',
  progress: 'lumen_reading_progress_v1',
  highlights: 'lumen_highlights_v1',
  bookmarks: 'lumen_bookmarks_v1',
  radioQueue: 'lumen_radio_queue_v1',
  stats: 'lumen_study_stats_v1',
  favorites: 'lumen_favorite_books_v1',
  userCollections: 'lumen_user_collections_v1',
  customZones: 'lumen_custom_zones_v1',
  seeded647Collection: 'lumen_seeded_647_col_v1',
  bookOverrides: 'lumen_book_overrides_v1',
  deletedBooks: 'lumen_deleted_books_v1',
  customBooksMeta: 'lumen_custom_books_meta_v1',
  translationSettings: 'lumen_translation_settings_v1',
  aiSettings: 'lumen_ai_settings_v1',
  aiConversations: 'lumen_ai_conversations_v1',
  highlightStylePref: 'lumen_highlight_style_pref_v1',
}

export const DEFAULT_TRANSLATION_SETTINGS: TranslationSettings = {
  activeEngine: 'bing_web',
  sourceLang: 'auto',
  targetLang: 'zh-CN',
  fullTextEnabled: false,
  azureKey: '',
  azureRegion: 'eastasia',
  azureEndpoint: 'https://api.cognitive.microsofttranslator.com',
  googleApiKey: '',
  deeplApiKey: '',
  deeplPlan: 'free',
  offlineLocalUrl: 'http://127.0.0.1:5000/translate',
  offlineUseLocalServer: false,
}

export const DEFAULT_AI_SYSTEM_PROMPT =
  '你是「哲启明思」内置的哲学与学术精读导师。请结合文本上下文，以严谨、清晰、富有启发性的中文（或按用户要求的其他语言）解答用户关于选中段落、哲学术语、论证结构与思想史脉络的问题。'

export const DEFAULT_AI_SETTINGS: AiSettings = {
  preset: 'deepseek',
  protocol: 'openai',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  systemPrompt: DEFAULT_AI_SYSTEM_PROMPT,
  temperature: 0.7,
  maxTokens: 0,
  unlimitedOutput: true,
}

export const MOBILE_BOTTOM_TAB_ORDER: NonNullable<ReaderSettings['mobileBottomTabs']> = [
  'library',
  'reader',
  'radio',
  'ai',
  'notes',
  'settings',
]

export const DEFAULT_MOBILE_BOTTOM_TABS: NonNullable<ReaderSettings['mobileBottomTabs']> = [
  'library',
  'radio',
  'ai',
  'notes',
  'settings',
]

export function normalizeMobileBottomTabs(
  tabs?: ReaderSettings['mobileBottomTabs']
): NonNullable<ReaderSettings['mobileBottomTabs']> {
  const source = Array.isArray(tabs) && tabs.length > 0 ? tabs : DEFAULT_MOBILE_BOTTOM_TABS
  const set = new Set(source)
  set.add('library')
  set.add('settings')
  return MOBILE_BOTTOM_TAB_ORDER.filter((id) => set.has(id))
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  theme: 'paper',
  preferredLightTheme: 'paper',
  followSystemTheme: false,
  oledPureBlack: false,
  mobileBottomTabs: [...DEFAULT_MOBILE_BOTTOM_TABS],
  fontFamily: 'serif',
  fontSize: 18,
  lineHeight: 1.9,
  paraSpacing: 16,
  columnWidth: 'medium',
  textIndent: true,
  justify: true,
  readMode: 'scroll',
  keepScreenOn: true,
  volumeKeyTurn: false,
  dockTocOnWide: true,
  minimizeToTray: false,
}

export const DEFAULT_RADIO_SETTINGS: RadioSettings = {
  voice: 'zh-CN-YunyangNeural',
  rate: 1.0,
  pitch: 0,
  volume: 1.0,
  paraPauseMs: 520,
  announceChapter: true,
  ambientSound: 'none',
  ambientVolume: 0.25,
  azureKey: '',
  azureRegion: 'eastasia',
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return { ...fallback, ...JSON.parse(raw) }
  } catch {
    return fallback
  }
}

function safeParseRaw<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function loadReaderSettings(): ReaderSettings {
  return safeParse(localStorage.getItem(KEYS.settings), DEFAULT_READER_SETTINGS)
}

export function saveReaderSettings(s: ReaderSettings) {
  localStorage.setItem(KEYS.settings, JSON.stringify(s))
}

export function loadRadioSettings(): RadioSettings {
  return safeParse(localStorage.getItem(KEYS.radioSettings), DEFAULT_RADIO_SETTINGS)
}

export function saveRadioSettings(s: RadioSettings) {
  localStorage.setItem(KEYS.radioSettings, JSON.stringify(s))
}

export function loadTranslationSettings(): TranslationSettings {
  return safeParse(localStorage.getItem(KEYS.translationSettings), DEFAULT_TRANSLATION_SETTINGS)
}

export function saveTranslationSettings(s: TranslationSettings) {
  localStorage.setItem(KEYS.translationSettings, JSON.stringify(s))
}

export function loadAiSettings(): AiSettings {
  return safeParse(localStorage.getItem(KEYS.aiSettings), DEFAULT_AI_SETTINGS)
}

export function saveAiSettings(s: AiSettings) {
  localStorage.setItem(KEYS.aiSettings, JSON.stringify(s))
}

export function loadAiConversations(): AiConversation[] {
  return safeParseRaw<AiConversation[]>(localStorage.getItem(KEYS.aiConversations), [])
}

export function saveAiConversations(list: AiConversation[]) {
  try {
    localStorage.setItem(KEYS.aiConversations, JSON.stringify(list.slice(0, 40)))
  } catch {}
}

export function loadHighlightStylePref(): HighlightStyle {
  const raw = localStorage.getItem(KEYS.highlightStylePref)
  return raw === 'underline' ? 'underline' : 'highlight'
}

export function saveHighlightStylePref(style: HighlightStyle) {
  localStorage.setItem(KEYS.highlightStylePref, style)
}

export function loadRadioCheckpoint(): RadioCheckpoint | null {
  const cp = safeParseRaw<RadioCheckpoint | null>(localStorage.getItem(KEYS.radioCheckpoint), null)
  if (!cp || !cp.bookId || typeof cp.chapterIndex !== 'number') return null
  return cp
}

export function saveRadioCheckpoint(cp: RadioCheckpoint) {
  try {
    localStorage.setItem(KEYS.radioCheckpoint, JSON.stringify(cp))
    const map = loadAllRadioBookProgress()
    map[cp.bookId] = cp
    const entries = Object.entries(map)
    if (entries.length > 120) {
      entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0))
      const trimmed: Record<string, RadioCheckpoint> = {}
      for (const [k, v] of entries.slice(0, 120)) trimmed[k] = v
      localStorage.setItem(KEYS.radioBookProgress, JSON.stringify(trimmed))
    } else {
      localStorage.setItem(KEYS.radioBookProgress, JSON.stringify(map))
    }
  } catch {}
}

export function loadAllRadioBookProgress(): Record<string, RadioCheckpoint> {
  return safeParseRaw<Record<string, RadioCheckpoint>>(localStorage.getItem(KEYS.radioBookProgress), {})
}

export function saveAllRadioBookProgress(map: Record<string, RadioCheckpoint>) {
  localStorage.setItem(KEYS.radioBookProgress, JSON.stringify(map))
}

export function getRadioBookProgress(bookId: string): RadioCheckpoint | null {
  if (!bookId) return null
  const map = loadAllRadioBookProgress()
  const cp = map[bookId]
  return cp && typeof cp.chapterIndex === 'number' ? cp : null
}

export function loadAllProgress(): Record<string, ReadingProgress> {
  return safeParseRaw(localStorage.getItem(KEYS.progress), {})
}

export function saveBookProgress(p: ReadingProgress) {
  const all = loadAllProgress()
  all[p.bookId] = p
  localStorage.setItem(KEYS.progress, JSON.stringify(all))
  learningDataChanged()
}

export function loadHighlights(): HighlightItem[] {
  return safeParseRaw(localStorage.getItem(KEYS.highlights), [])
}

export function saveHighlights(list: HighlightItem[], opts?: { silent?: boolean }) {
  localStorage.setItem(KEYS.highlights, JSON.stringify(list))
  if (!opts?.silent) learningDataChanged()
}

export function loadBookmarks(): BookmarkItem[] {
  return safeParseRaw(localStorage.getItem(KEYS.bookmarks), [])
}

export function saveBookmarks(list: BookmarkItem[], opts?: { silent?: boolean }) {
  localStorage.setItem(KEYS.bookmarks, JSON.stringify(list))
  if (!opts?.silent) learningDataChanged()
}

export function loadRadioQueue(): RadioQueueItem[] {
  return safeParseRaw(localStorage.getItem(KEYS.radioQueue), [])
}

export function saveRadioQueue(list: RadioQueueItem[]) {
  localStorage.setItem(KEYS.radioQueue, JSON.stringify(list))
}

const FAVORITES_UPDATED_KEY = 'lumen_favorites_updated_v1'
const DELETED_COLLECTIONS_KEY = 'lumen_deleted_collections_v1'
const DELETED_ZONES_KEY = 'lumen_deleted_zones_v1'

export function loadFavorites(): string[] {
  return safeParseRaw(localStorage.getItem(KEYS.favorites), [])
}

export function loadFavoritesUpdatedAt(): number {
  const n = Number(localStorage.getItem(FAVORITES_UPDATED_KEY) || '0')
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function saveFavorites(ids: string[], opts?: { updatedAt?: number; silent?: boolean }) {
  localStorage.setItem(KEYS.favorites, JSON.stringify(ids))
  localStorage.setItem(FAVORITES_UPDATED_KEY, String(opts?.updatedAt ?? Date.now()))
  if (!opts?.silent) learningDataChanged()
}

export function loadDeletedCollectionIds(): Record<string, number> {
  return safeParseRaw<Record<string, number>>(localStorage.getItem(DELETED_COLLECTIONS_KEY), {})
}

export function saveDeletedCollectionIds(map: Record<string, number>) {
  localStorage.setItem(DELETED_COLLECTIONS_KEY, JSON.stringify(map))
}

export function loadDeletedZoneIds(): Record<string, number> {
  return safeParseRaw<Record<string, number>>(localStorage.getItem(DELETED_ZONES_KEY), {})
}

export function saveDeletedZoneIds(map: Record<string, number>) {
  localStorage.setItem(DELETED_ZONES_KEY, JSON.stringify(map))
}

const IS_647_EDITION = import.meta.env.VITE_EDITION === '647'
const DEFAULT_647_COLLECTION_ID = 'col_647_library'
const DEFAULT_647_BOOK_IDS = [
  'bk_647_01',
  'bk_647_02',
  'bk_647_03',
  'bk_647_04',
  'bk_647_05',
  'bk_647_06',
]

export function loadUserCollections(): UserCollection[] {
  const raw = safeParseRaw<UserCollection[]>(localStorage.getItem(KEYS.userCollections), [])
  const list: UserCollection[] = Array.isArray(raw)
    ? raw
        .filter((c) => {
          if (!c || typeof c.id !== 'string' || typeof c.name !== 'string') return false
          if (!IS_647_EDITION && (c.id === DEFAULT_647_COLLECTION_ID || c.name.trim() === '647的阅读库')) {
            return false
          }
          return true
        })
        .map((c) => ({
          id: c.id,
          name: c.name.trim() || '未命名合集',
          zone:
            c.zone === 'en' || c.zone === 'all' || (typeof c.zone === 'string' && c.zone.startsWith('zone_'))
              ? c.zone
              : 'zh',
          bookIds: Array.isArray(c.bookIds)
            ? Array.from(
                new Set(
                  c.bookIds.filter((x) => typeof x === 'string' && (IS_647_EDITION || !x.startsWith('bk_647_')))
                )
              )
            : [],
          createdAt: typeof c.createdAt === 'number' ? c.createdAt : Date.now(),
          updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : Date.now(),
        }))
    : []

  if (IS_647_EDITION) {
    try {
      if (!localStorage.getItem(KEYS.seeded647Collection)) {
        if (!list.some((s) => s.id === DEFAULT_647_COLLECTION_ID || s.name === '647的阅读库')) {
          const now = Date.now()
          list.unshift({
            id: DEFAULT_647_COLLECTION_ID,
            name: '647的阅读库',
            zone: 'all',
            bookIds: [...DEFAULT_647_BOOK_IDS],
            createdAt: now,
            updatedAt: now,
          })
          localStorage.setItem(KEYS.userCollections, JSON.stringify(list))
        }
        localStorage.setItem(KEYS.seeded647Collection, '1')
      }
    } catch {}
  }

  return list
}

export function saveUserCollections(list: UserCollection[], opts?: { silent?: boolean }) {
  if (!opts?.silent) {
    const prev = loadUserCollections()
    const nextIds = new Set(list.map((c) => c.id))
    const deleted = loadDeletedCollectionIds()
    let changedDel = false
    const now = Date.now()
    for (const c of prev) {
      if (!nextIds.has(c.id)) {
        deleted[c.id] = now
        changedDel = true
      }
    }
    if (changedDel) saveDeletedCollectionIds(deleted)
  }
  localStorage.setItem(KEYS.userCollections, JSON.stringify(list))
  if (!opts?.silent) learningDataChanged()
}

export function loadCustomZones(): CustomReadingZone[] {
  const raw = safeParseRaw<CustomReadingZone[]>(localStorage.getItem(KEYS.customZones), [])
  if (!Array.isArray(raw)) return []
  return raw
    .filter((z) => z && typeof z.id === 'string' && typeof z.name === 'string')
    .map((z) => ({
      id: z.id,
      name: z.name.trim() || '自定义阅读区',
      bookIds: Array.isArray(z.bookIds)
        ? Array.from(
            new Set(z.bookIds.filter((x) => typeof x === 'string' && (IS_647_EDITION || !x.startsWith('bk_647_'))))
          )
        : [],
      createdAt: typeof z.createdAt === 'number' ? z.createdAt : Date.now(),
      updatedAt: typeof z.updatedAt === 'number' ? z.updatedAt : Date.now(),
    }))
}

export function saveCustomZones(list: CustomReadingZone[], opts?: { silent?: boolean }) {
  if (!opts?.silent) {
    const prev = loadCustomZones()
    const nextIds = new Set(list.map((z) => z.id))
    const deleted = loadDeletedZoneIds()
    let changedDel = false
    const now = Date.now()
    for (const z of prev) {
      if (!nextIds.has(z.id)) {
        deleted[z.id] = now
        changedDel = true
      }
    }
    if (changedDel) saveDeletedZoneIds(deleted)
  }
  localStorage.setItem(KEYS.customZones, JSON.stringify(list))
  if (!opts?.silent) learningDataChanged()
}

/* ---------- 图书自由归类覆写 & 删除/恢复管理 ---------- */
const BOOK_OVERRIDES_UPDATED_KEY = 'lumen_book_overrides_updated_v1'
const DELETED_BOOKS_UPDATED_KEY = 'lumen_deleted_books_updated_v1'

export function loadBookOverrides(): Record<string, BookOverride> {
  const raw = safeParseRaw<Record<string, BookOverride>>(localStorage.getItem(KEYS.bookOverrides), {})
  return raw && typeof raw === 'object' ? raw : {}
}

export function loadBookOverridesUpdatedAt(): number {
  const n = Number(localStorage.getItem(BOOK_OVERRIDES_UPDATED_KEY) || '0')
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function saveBookOverridesMap(
  map: Record<string, BookOverride>,
  opts?: { updatedAt?: number; silent?: boolean }
) {
  localStorage.setItem(KEYS.bookOverrides, JSON.stringify(map))
  localStorage.setItem(BOOK_OVERRIDES_UPDATED_KEY, String(opts?.updatedAt ?? Date.now()))
  if (!opts?.silent) learningDataChanged()
}

export function saveBookOverride(bookId: string, patch: BookOverride) {
  const all = loadBookOverrides()
  const merged: BookOverride = { ...(all[bookId] || {}), ...patch }
  if (!merged.category) delete merged.category
  if (!merged.lang) delete merged.lang
  if (!merged.title) delete merged.title
  if (!merged.author) delete merged.author
  if (merged.exclusiveZoneId === '') delete merged.exclusiveZoneId
  if (Object.keys(merged).length === 0) {
    delete all[bookId]
  } else {
    all[bookId] = merged
  }
  saveBookOverridesMap(all)
}

export function clearBookOverride(bookId: string) {
  const all = loadBookOverrides()
  if (bookId in all) {
    delete all[bookId]
    saveBookOverridesMap(all)
  }
}

export function loadDeletedBookIds(): string[] {
  const raw = safeParseRaw<string[]>(localStorage.getItem(KEYS.deletedBooks), [])
  return Array.isArray(raw) ? Array.from(new Set(raw.filter((x) => typeof x === 'string'))) : []
}

export function loadDeletedBookIdsUpdatedAt(): number {
  const n = Number(localStorage.getItem(DELETED_BOOKS_UPDATED_KEY) || '0')
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function saveDeletedBookIdsList(ids: string[], opts?: { updatedAt?: number; silent?: boolean }) {
  localStorage.setItem(KEYS.deletedBooks, JSON.stringify(Array.from(new Set(ids))))
  localStorage.setItem(DELETED_BOOKS_UPDATED_KEY, String(opts?.updatedAt ?? Date.now()))
  if (!opts?.silent) learningDataChanged()
}

export function addDeletedBookId(bookId: string) {
  saveDeletedBookIdsList([...loadDeletedBookIds(), bookId])
}

export function restoreDeletedBookId(bookId: string) {
  saveDeletedBookIdsList(loadDeletedBookIds().filter((id) => id !== bookId))
}

export function restoreAllDeletedBooks() {
  saveDeletedBookIdsList([])
}

export function loadStats(): StudyStats {
  return safeParse(localStorage.getItem(KEYS.stats), {
    totalReadSeconds: 0,
    totalListenSeconds: 0,
    dailyMap: {},
    booksOpened: [],
  })
}

export function saveStats(stats: StudyStats) {
  localStorage.setItem(KEYS.stats, JSON.stringify(stats))
}

export function recordStudySeconds(kind: 'read' | 'listen', seconds: number, bookId?: string) {
  const stats = loadStats()
  const today = new Date().toISOString().slice(0, 10)
  if (!stats.dailyMap[today]) stats.dailyMap[today] = { read: 0, listen: 0 }
  if (kind === 'read') {
    stats.totalReadSeconds += seconds
    stats.dailyMap[today].read += seconds
  } else {
    stats.totalListenSeconds += seconds
    stats.dailyMap[today].listen += seconds
  }
  if (bookId && !stats.booksOpened.includes(bookId)) {
    stats.booksOpened.push(bookId)
  }
  localStorage.setItem(KEYS.stats, JSON.stringify(stats))
}

/* ---------- IndexedDB 存储用户导入的本地书籍 ---------- */
const DB_NAME = 'lumen_custom_library'
const STORE_NAME = 'books'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export interface StoredCustomBook {
  id: string
  meta: BookMeta
  chapters: ChapterContent[]
}

export async function saveCustomBook(book: StoredCustomBook): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(book)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error || new Error('保存导入书籍事务中断'))
    })
  } finally {
    db.close()
  }
  const list = loadCustomBooksCatalog().filter((b) => b.id !== book.id)
  const { chapters: _omit, ...catItem } = book.meta
  list.unshift(catItem)
  localStorage.setItem(KEYS.customBooksMeta, JSON.stringify(list))
  learningDataChanged()
}

export function loadCustomBooksCatalog(): BookCatalogItem[] {
  return safeParseRaw(localStorage.getItem(KEYS.customBooksMeta), [])
}

export async function loadCustomBook(id: string): Promise<StoredCustomBook | null> {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(id)
      req.onsuccess = () => resolve((req.result as StoredCustomBook) || null)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

export async function updateCustomBookMeta(id: string, patch: BookOverride): Promise<void> {
  const existing = await loadCustomBook(id)
  if (existing) {
    const nextMeta: BookMeta = {
      ...existing.meta,
      ...(patch.category ? { category: patch.category } : {}),
      ...(patch.lang ? { lang: patch.lang } : {}),
      ...(patch.title ? { title: patch.title } : {}),
      ...(patch.author ? { author: patch.author } : {}),
      ...(patch.exclusiveZoneId !== undefined
        ? { exclusiveZoneId: patch.exclusiveZoneId || undefined }
        : {}),
    }
    await saveCustomBook({ ...existing, meta: nextMeta })
    return
  }
  const list = loadCustomBooksCatalog().map((b) =>
    b.id === id
      ? {
          ...b,
          ...(patch.category ? { category: patch.category } : {}),
          ...(patch.lang ? { lang: patch.lang } : {}),
          ...(patch.title ? { title: patch.title } : {}),
          ...(patch.author ? { author: patch.author } : {}),
          ...(patch.exclusiveZoneId !== undefined
            ? { exclusiveZoneId: patch.exclusiveZoneId || undefined }
            : {}),
        }
      : b
  )
  localStorage.setItem(KEYS.customBooksMeta, JSON.stringify(list))
  learningDataChanged()
}

export async function deleteCustomBook(id: string): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error || new Error('删除导入书籍事务中断'))
    })
  } finally {
    db.close()
  }
  const list = loadCustomBooksCatalog().filter((b) => b.id !== id)
  localStorage.setItem(KEYS.customBooksMeta, JSON.stringify(list))
  learningDataChanged()
}

/* ---------- 跨端全量学习档案备份与恢复（本地 JSON / WebDAV 云端备份共用） ---------- */
export function exportFullBackupJson(options?: { includeSecrets?: boolean }): string {
  const includeSecrets = options?.includeSecrets !== false
  const rawRadio = loadRadioSettings()
  const rawTrans = loadTranslationSettings()
  const rawAi = loadAiSettings()

  const radioSettings = includeSecrets ? rawRadio : { ...rawRadio, azureKey: '' }
  const translationSettings = includeSecrets
    ? rawTrans
    : { ...rawTrans, azureKey: '', googleApiKey: '', deeplApiKey: '' }
  const aiSettings = includeSecrets ? rawAi : { ...rawAi, apiKey: '' }

  const payload = {
    app: '哲启明思',
    appVersion: APP_VERSION_LABEL,
    buildDate: APP_BUILD_DATE,
    schemaVersion: 4,
    secretsStripped: !includeSecrets,
    exportedAt: new Date().toISOString(),
    uiLang: getUiLang(),
    readerSettings: loadReaderSettings(),
    radioSettings,
    translationSettings,
    aiSettings,
    radioCheckpoint: loadRadioCheckpoint(),
    radioBookProgress: loadAllRadioBookProgress(),
    progress: loadAllProgress(),
    highlights: loadHighlights(),
    bookmarks: loadBookmarks(),
    favorites: loadFavorites(),
    userCollections: loadUserCollections(),
    customZones: loadCustomZones(),
    bookOverrides: loadBookOverrides(),
    deletedBookIds: loadDeletedBookIds(),
    radioQueue: loadRadioQueue(),
    stats: loadStats(),
  }
  return JSON.stringify(payload, null, 2)
}

export function importFullBackupJson(rawText: string): {
  highlights: number
  bookmarks: number
  booksProgress: number
} {
  const data = JSON.parse(rawText)
  if (!data || typeof data !== 'object') {
    throw new Error('无效的备份文件格式')
  }

  // 智能合并进度（保留最新时间戳；时间相同时优先保留含段落锚点的记录）
  if (data.progress && typeof data.progress === 'object') {
    const cur = loadAllProgress()
    for (const [bid, p] of Object.entries<any>(data.progress)) {
      if (!p || typeof p !== 'object' || typeof p.chapterIndex !== 'number') continue
      const existing = cur[bid]
      const incomingAt = Number(p.updatedAt) || 0
      const existingAt = existing?.updatedAt || 0
      const shouldReplace =
        !existing ||
        incomingAt > existingAt ||
        (incomingAt === existingAt && Boolean(p.anchor) && !existing.anchor)
      if (shouldReplace) {
        cur[bid] = {
          bookId: typeof p.bookId === 'string' && p.bookId ? p.bookId : bid,
          chapterIndex: p.chapterIndex,
          blockIndex: typeof p.blockIndex === 'number' ? p.blockIndex : 0,
          scrollRatio: typeof p.scrollRatio === 'number' ? p.scrollRatio : 0,
          ...(p.anchor && typeof p.anchor === 'object' ? { anchor: p.anchor } : {}),
          updatedAt: incomingAt || Date.now(),
        }
      }
    }
    localStorage.setItem(KEYS.progress, JSON.stringify(cur))
  }

  // 智能合并划线与批注（按 id 去重，保留更新时间较新的版本）
  let hlCount = 0
  if (Array.isArray(data.highlights)) {
    const cur = loadHighlights()
    const map = new Map<string, HighlightItem>(cur.map((h) => [h.id, h]))
    for (const h of data.highlights) {
      if (!h?.id || !h?.bookId) continue
      const existing = map.get(h.id)
      const incomingAt = Number(h.updatedAt || h.createdAt) || 0
      const existingAt = Number(existing?.updatedAt || existing?.createdAt) || 0
      if (!existing || incomingAt >= existingAt) {
        map.set(h.id, h)
      }
    }
    const merged = Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    saveHighlights(merged)
    hlCount = merged.length
  }

  // 智能合并书签（按 id 去重，保留更新时间较新的版本）
  let bmCount = 0
  if (Array.isArray(data.bookmarks)) {
    const cur = loadBookmarks()
    const map = new Map<string, BookmarkItem>(cur.map((b) => [b.id, b]))
    for (const b of data.bookmarks) {
      if (!b?.id || !b?.bookId) continue
      const existing = map.get(b.id)
      const incomingAt = Number(b.updatedAt || b.createdAt) || 0
      const existingAt = Number(existing?.updatedAt || existing?.createdAt) || 0
      if (!existing || incomingAt >= existingAt) {
        map.set(b.id, b)
      }
    }
    const merged = Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    saveBookmarks(merged)
    bmCount = merged.length
  }

  if (Array.isArray(data.favorites)) {
    const mergedFav = Array.from(new Set([...loadFavorites(), ...data.favorites]))
    saveFavorites(mergedFav)
  }

  if (Array.isArray(data.userCollections)) {
    const cur = loadUserCollections()
    const map = new Map<string, UserCollection>(cur.map((c) => [c.id, c]))
    for (const c of data.userCollections) {
      if (c?.id && c?.name) {
        const existing = map.get(c.id)
        if (existing) {
          map.set(c.id, {
            ...existing,
            name: (c.updatedAt || 0) >= existing.updatedAt ? c.name : existing.name,
            bookIds: Array.from(new Set([...existing.bookIds, ...(Array.isArray(c.bookIds) ? c.bookIds : [])])),
            updatedAt: Math.max(existing.updatedAt, c.updatedAt || 0),
          })
        } else {
          map.set(c.id, {
            id: c.id,
            name: String(c.name).trim() || '未命名合集',
            zone:
              c.zone === 'en' || c.zone === 'all' || (typeof c.zone === 'string' && c.zone.startsWith('zone_'))
                ? c.zone
                : 'zh',
            bookIds: Array.isArray(c.bookIds) ? Array.from(new Set(c.bookIds)) : [],
            createdAt: c.createdAt || Date.now(),
            updatedAt: c.updatedAt || Date.now(),
          })
        }
      }
    }
    saveUserCollections(Array.from(map.values()))
  }

  if (Array.isArray(data.customZones)) {
    const cur = loadCustomZones()
    const map = new Map<string, CustomReadingZone>(cur.map((z) => [z.id, z]))
    for (const z of data.customZones) {
      if (z?.id && z?.name) {
        const existing = map.get(z.id)
        if (existing) {
          map.set(z.id, {
            ...existing,
            name: (z.updatedAt || 0) >= existing.updatedAt ? String(z.name).trim() || existing.name : existing.name,
            bookIds: Array.from(new Set([...existing.bookIds, ...(Array.isArray(z.bookIds) ? z.bookIds : [])])),
            updatedAt: Math.max(existing.updatedAt, z.updatedAt || 0),
          })
        } else {
          map.set(z.id, {
            id: z.id,
            name: String(z.name).trim() || '自定义阅读区',
            bookIds: Array.isArray(z.bookIds) ? Array.from(new Set(z.bookIds)) : [],
            createdAt: z.createdAt || Date.now(),
            updatedAt: z.updatedAt || Date.now(),
          })
        }
      }
    }
    saveCustomZones(Array.from(map.values()))
  }

  if (data.bookOverrides && typeof data.bookOverrides === 'object') {
    const cur = loadBookOverrides()
    localStorage.setItem(KEYS.bookOverrides, JSON.stringify({ ...cur, ...data.bookOverrides }))
  }

  if (Array.isArray(data.deletedBookIds)) {
    const mergedDel = Array.from(new Set([...loadDeletedBookIds(), ...data.deletedBookIds.filter((x: unknown) => typeof x === 'string')]))
    localStorage.setItem(KEYS.deletedBooks, JSON.stringify(mergedDel))
  }

  if (Array.isArray(data.radioQueue)) {
    const cur = loadRadioQueue()
    const seen = new Set(cur.map((q) => `${q.bookId}_${q.chapterIndex}`))
    const merged = [...cur]
    for (const q of data.radioQueue) {
      const k = `${q.bookId}_${q.chapterIndex}`
      if (!seen.has(k)) {
        seen.add(k)
        merged.push(q)
      }
    }
    saveRadioQueue(merged)
  }

  if (data.uiLang === 'zh' || data.uiLang === 'en') {
    setUiLang(data.uiLang)
  }
  if (data.readerSettings && typeof data.readerSettings === 'object') {
    saveReaderSettings({ ...loadReaderSettings(), ...data.readerSettings })
  }
  if (data.radioSettings && typeof data.radioSettings === 'object') {
    const cur = loadRadioSettings()
    const merged = { ...cur, ...data.radioSettings }
    if (data.secretsStripped && !data.radioSettings.azureKey && cur.azureKey) {
      merged.azureKey = cur.azureKey
    }
    saveRadioSettings(merged)
  }
  if (data.translationSettings && typeof data.translationSettings === 'object') {
    const cur = loadTranslationSettings()
    const merged = { ...cur, ...data.translationSettings }
    if (data.secretsStripped) {
      if (!data.translationSettings.azureKey && cur.azureKey) merged.azureKey = cur.azureKey
      if (!data.translationSettings.googleApiKey && cur.googleApiKey) merged.googleApiKey = cur.googleApiKey
      if (!data.translationSettings.deeplApiKey && cur.deeplApiKey) merged.deeplApiKey = cur.deeplApiKey
    }
    saveTranslationSettings(merged)
  }
  if (data.aiSettings && typeof data.aiSettings === 'object') {
    const cur = loadAiSettings()
    const merged = { ...cur, ...data.aiSettings }
    if (data.secretsStripped && !data.aiSettings.apiKey && cur.apiKey) {
      merged.apiKey = cur.apiKey
    }
    saveAiSettings(merged)
  }
  if (data.radioBookProgress && typeof data.radioBookProgress === 'object') {
    const cur = loadAllRadioBookProgress()
    for (const [bid, cp] of Object.entries<any>(data.radioBookProgress)) {
      if (cp?.bookId && (!cur[bid] || (cp?.updatedAt || 0) >= (cur[bid].updatedAt || 0))) {
        cur[bid] = cp
      }
    }
    localStorage.setItem(KEYS.radioBookProgress, JSON.stringify(cur))
  }
  if (data.radioCheckpoint && typeof data.radioCheckpoint === 'object' && data.radioCheckpoint.bookId) {
    const cur = loadRadioCheckpoint()
    if (!cur || (data.radioCheckpoint.updatedAt || 0) >= (cur.updatedAt || 0)) {
      saveRadioCheckpoint(data.radioCheckpoint)
    }
  }
  if (data.stats && typeof data.stats === 'object') {
    const cur = loadStats()
    const mergedDaily = { ...cur.dailyMap }
    for (const [day, val] of Object.entries<any>(data.stats.dailyMap || {})) {
      const prev = mergedDaily[day] || { read: 0, listen: 0 }
      mergedDaily[day] = {
        read: Math.max(prev.read, val?.read || 0),
        listen: Math.max(prev.listen, val?.listen || 0),
      }
    }
    const mergedStats: StudyStats = {
      totalReadSeconds: Math.max(cur.totalReadSeconds, data.stats.totalReadSeconds || 0),
      totalListenSeconds: Math.max(cur.totalListenSeconds, data.stats.totalListenSeconds || 0),
      dailyMap: mergedDaily,
      booksOpened: Array.from(new Set([...cur.booksOpened, ...(data.stats.booksOpened || [])])),
    }
    localStorage.setItem(KEYS.stats, JSON.stringify(mergedStats))
  }

  learningDataChanged()

  return {
    highlights: hlCount,
    bookmarks: bmCount,
    booksProgress: Object.keys(loadAllProgress()).length,
  }
}

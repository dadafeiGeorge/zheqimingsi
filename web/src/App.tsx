import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, BookmarkCheck, Library, Radio, Settings, Sparkles } from 'lucide-react'
import type {
  AiConversation,
  AiSettings,
  AppTab,
  BookCatalogItem,
  BookmarkItem,
  CustomReadingZone,
  HighlightItem,
  LightThemeId,
  RadioQueueItem,
  RadioSettings,
  ReaderSettings,
  ReadingAnchor,
  ReadingProgress,
  StudyStats,
  ThemeId,
  TranslationSettings,
  UserCollection,
} from './types'
import { fetchCatalog, getInitialCatalogSync } from './services/libraryApi'
import { radioEngine } from './services/radioEngine'
import { tx, useUiLang } from './services/i18n'
import {
  dispatchRegisteredBackHandlers,
  getPlatform,
  getSystemDarkMode,
  notifyToast,
  subscribeSystemDarkMode,
  subscribeToast,
  syncSystemChrome,
  triggerHaptic,
} from './services/platform'
import {
  DEFAULT_READER_SETTINGS,
  loadAiConversations,
  loadAiSettings,
  loadAllProgress,
  loadBookmarks,
  loadCustomZones,
  loadFavorites,
  loadHighlights,
  loadRadioQueue,
  loadRadioSettings,
  loadReaderSettings,
  loadStats,
  loadTranslationSettings,
  loadUserCollections,
  normalizeMobileBottomTabs,
  saveAiConversations,
  saveAiSettings,
  saveBookmarks,
  saveCustomZones,
  saveFavorites,
  saveHighlights,
  saveRadioQueue,
  saveReaderSettings,
  saveTranslationSettings,
  saveUserCollections,
} from './services/storage'
import { TitleBar } from './components/TitleBar'
import { LibraryView } from './components/LibraryView'
import { MiniRadioDock } from './components/MiniRadioDock'
import { SyncResume } from './components/SyncResume'
import type { AiSaveNoteMeta } from './components/AiAssistantPanel'
import { createSyncClient, SYNC_APPLIED_EVENT, type ResumeItem } from './services/sync/client'
import { FLUSH_READING_EVENT } from './hooks/useReadingPosition'

const ReaderView = lazy(() => import('./components/ReaderView').then((m) => ({ default: m.ReaderView })))
const RadioStudioView = lazy(() =>
  import('./components/RadioStudioView').then((m) => ({ default: m.RadioStudioView }))
)
const NotesHubView = lazy(() => import('./components/NotesHubView').then((m) => ({ default: m.NotesHubView })))
const SettingsView = lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })))
const AiAssistantPanel = lazy(() =>
  import('./components/AiAssistantPanel').then((m) => ({ default: m.AiAssistantPanel }))
)
const AiSettingsModal = lazy(() =>
  import('./components/AiSettingsModal').then((m) => ({ default: m.AiSettingsModal }))
)
const TranslationSettingsModal = lazy(() =>
  import('./components/TranslationSettingsModal').then((m) => ({ default: m.TranslationSettingsModal }))
)
const SyncSettings = lazy(() => import('./components/SyncSettings').then((m) => ({ default: m.SyncSettings })))

export default function App() {
  const [uiLang] = useUiLang()
  const syncClient = useMemo(() => createSyncClient(), [])
  const [syncState, setSyncState] = useState(() => syncClient.getState())
  useEffect(() => {
    const unsubscribe = syncClient.subscribe(setSyncState)
    const stop = syncClient.start()
    // 首屏渲染稳定后在后台静默预热阅读器分包，打开第一本书保持瞬开体验
    const warmTimer = window.setTimeout(() => {
      void import('./components/ReaderView')
    }, 1200)
    return () => {
      window.clearTimeout(warmTimer)
      unsubscribe()
      stop()
    }
  }, [syncClient])
  const [activeTab, setActiveTab] = useState<AppTab>('library')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [windowFullscreen, setWindowFullscreen] = useState(false)
  const fullscreenTriggeredByReaderRef = useRef(false)
  const windowFullscreenRef = useRef(false)
  windowFullscreenRef.current = windowFullscreen
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  )
  const [radioDockVisible, setRadioDockVisible] = useState(false)
  const [books, setBooks] = useState<BookCatalogItem[]>(() => getInitialCatalogSync())
  const [catalogReady, setCatalogReady] = useState<boolean>(() => books.length > 0)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [settings, setSettings] = useState<ReaderSettings>(() => {
    const loaded = loadReaderSettings()
    const prefLight: LightThemeId =
      loaded.preferredLightTheme === 'sepia' || loaded.preferredLightTheme === 'sage' || loaded.preferredLightTheme === 'paper'
        ? loaded.preferredLightTheme
        : loaded.theme === 'sepia' || loaded.theme === 'sage'
        ? loaded.theme
        : 'paper'
    const resolvedTheme = loaded.followSystemTheme ? (getSystemDarkMode() ? 'night' : prefLight) : loaded.theme
    return { ...loaded, preferredLightTheme: prefLight, theme: resolvedTheme }
  })
  const [radioSettings, setRadioSettings] = useState<RadioSettings>(() => loadRadioSettings())
  const [isRadioPlaying, setIsRadioPlaying] = useState<boolean>(() => {
    const st = radioEngine.getState().status
    return st === 'playing' || st === 'loading'
  })
  const [progressMap, setProgressMap] = useState<Record<string, ReadingProgress>>(() => loadAllProgress())
  const [favorites, setFavorites] = useState<string[]>(() => loadFavorites())
  const [userCollections, setUserCollections] = useState<UserCollection[]>(() => loadUserCollections())
  const [customZones, setCustomZones] = useState<CustomReadingZone[]>(() => loadCustomZones())
  const [highlights, setHighlights] = useState<HighlightItem[]>(() => loadHighlights())
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() => loadBookmarks())
  const [radioQueue, setRadioQueue] = useState<RadioQueueItem[]>(() => loadRadioQueue())
  const [stats, setStats] = useState<StudyStats>(() => loadStats())
  const [translationSettings, setTranslationSettings] = useState<TranslationSettings>(() => loadTranslationSettings())
  const [aiSettings, setAiSettings] = useState<AiSettings>(() => loadAiSettings())
  const [aiConversations, setAiConversations] = useState<AiConversation[]>(() => loadAiConversations())
  const [showTranslationSettings, setShowTranslationSettings] = useState(false)
  const [showAiSettings, setShowAiSettings] = useState(false)
  const [toastMsg, setToastMsg] = useState<string | null>(null)

  const readerOpenTokenRef = useRef(0)
  const [readerTarget, setReaderTarget] = useState<{
    bookId: string
    chapterIndex: number
    blockIndex: number
    scrollRatio?: number
    anchor?: ReadingAnchor
    highlightJump?: boolean
    token: number
  } | null>(null)
  // 移动端书架当前所在合集由 App 统一持有，且 LibraryView 保持挂载，确保「合集 → 阅读 → 返回」100% 精准回到原合集
  const [mobileShelfTarget, setMobileShelfTarget] = useState<string | null>(null)
  const lastTabExitAtRef = useRef<number>(0)

  // 导航历史栈：支持返回键按真实浏览路径逐级回退
  const tabHistoryRef = useRef<AppTab[]>([])
  const activeTabRef = useRef<AppTab>('library')
  const isRadioPlayingRef = useRef<boolean>(false)
  const lastBackExitPressRef = useRef<number>(0)
  const toastTimerRef = useRef<number | null>(null)

  activeTabRef.current = activeTab
  isRadioPlayingRef.current = isRadioPlaying

  // 订阅手机/系统深浅色切换事件：开启「跟随系统主题」时实时联动切换（浅色始终回到用户选定的默认浅色主题）
  useEffect(() => {
    return subscribeSystemDarkMode((nextDark) => {
      setSettings((prev) => {
        if (!prev.followSystemTheme) return prev
        const prefLight: LightThemeId = prev.preferredLightTheme || 'paper'
        const target: ThemeId = nextDark ? 'night' : prefLight
        if (prev.theme === target) return prev
        const next: ReaderSettings = { ...prev, theme: target }
        saveReaderSettings(next)
        return next
      })
    })
  }, [])

  // 全局统一轻盈 Toast 订阅
  useEffect(() => {
    return subscribeToast((msg) => {
      setToastMsg(msg)
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
      toastTimerRef.current = window.setTimeout(() => {
        setToastMsg(null)
        toastTimerRef.current = null
      }, msg.length > 24 ? 3200 : 2100)
    })
  }, [])

  const navigateToTab = useCallback((next: AppTab) => {
    window.dispatchEvent(new Event(FLUSH_READING_EVENT))
    setActiveTab((prev) => {
      if (prev === next) return prev
      if (next === 'library') {
        tabHistoryRef.current = []
      } else {
        const stack = tabHistoryRef.current
        if (stack[stack.length - 1] !== prev) {
          stack.push(prev)
          if (stack.length > 10) stack.shift()
        }
      }
      return next
    })
  }, [])

  const navigateBack = useCallback(() => {
    window.dispatchEvent(new Event(FLUSH_READING_EVENT))
    lastTabExitAtRef.current = Date.now()
    const prev = tabHistoryRef.current.pop()
    if (prev && prev !== activeTabRef.current) {
      setActiveTab(prev)
    } else {
      setActiveTab('library')
    }
  }, [])

  // 最近阅读的书（用于底部「阅读」标签一键直达续读）
  const mostRecentProgress = useMemo(() => {
    const entries = Object.values(progressMap).sort((a, b) => b.updatedAt - a.updatedAt)
    for (const p of entries) {
      if (books.some((b) => b.id === p.bookId)) return p
    }
    return null
  }, [progressMap, books])

  const refreshCatalog = useCallback(() => {
    fetchCatalog()
      .then((list) => {
        setBooks(list)
        setCatalogError(null)
        setCatalogReady(true)
      })
      .catch((err) => {
        setCatalogError(err?.message || '书库加载失败')
        setCatalogReady(true)
      })
  }, [])

  const bootNotifiedRef = useRef(false)

  useEffect(() => {
    if (bootNotifiedRef.current) return
    const isDesktopPreloaded = typeof window !== 'undefined' && Boolean(window.electronAPI?.initialCatalog?.books?.length)
    if (books.length === 0 && !catalogError && isDesktopPreloaded) return
    if (books.length === 0 && !catalogError && typeof window !== 'undefined' && !window.electronAPI) {
      // Android / Web：待目录到达后再撤下启屏（最多 600ms 兜底在 index.html）
      return
    }
    bootNotifiedRef.current = true
    let raf2 = 0
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        window.electronAPI?.notifyRendererReady?.()
        window.AndroidBridge?.notifyRendererReady?.()
      })
    })
    return () => {
      window.cancelAnimationFrame(raf1)
      if (raf2) window.cancelAnimationFrame(raf2)
    }
  }, [books.length, catalogError])

  useEffect(() => {
    refreshCatalog()
    const onResize = () => setIsCompactViewport(window.innerWidth < 768)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [refreshCatalog])

  // 同步系统主题、OLED 纯黑、状态栏、开屏主题模式、移动端常亮与桌面端最小化到托盘设置
  useEffect(() => {
    syncSystemChrome(settings.theme, Boolean(settings.oledPureBlack), Boolean(settings.followSystemTheme))
    try {
      window.AndroidBridge?.setKeepScreenOn(settings.keepScreenOn)
      window.AndroidBridge?.setVolumeKeyTurn(settings.volumeKeyTurn)
      window.electronAPI?.setMinimizeToTray?.(settings.minimizeToTray)
    } catch {}
  }, [
    settings.theme,
    settings.oledPureBlack,
    settings.followSystemTheme,
    settings.keepScreenOn,
    settings.volumeKeyTurn,
    settings.minimizeToTray,
  ])

  // 挂载 Android 系统返回键与手势侧滑返回处理入口
  useEffect(() => {
    window.__handleAndroidBack = () => {
      // 防连击抖动：刚从阅读页/子页面返回书馆 260ms 内，忽略重复触发的返回事件，防止连退两级直接跳回首页
      if (Date.now() - lastTabExitAtRef.current < 260) {
        return 'consumed'
      }
      // 1. 优先交由当前打开的弹窗、浮卡、抽屉、面板或阅读器分层处理
      if (dispatchRegisteredBackHandlers()) {
        return 'consumed'
      }
      // 2. 非书馆首页：按历史栈返回上一级页面（或回到书馆首页）
      if (activeTabRef.current !== 'library') {
        navigateBack()
        return 'consumed'
      }
      // 3. 书馆首页：2 秒内双击返回键确认退出，避免误触直接退出软件
      const now = Date.now()
      if (now - lastBackExitPressRef.current < 2000) {
        return isRadioPlayingRef.current ? 'exit_background' : 'exit'
      }
      lastBackExitPressRef.current = now
      notifyToast(
        isRadioPlayingRef.current
          ? '电台正在后台播报，再按一次返回桌面'
          : '再按一次返回键退出哲启明思'
      )
      return 'consumed'
    }
    return () => {
      window.__handleAndroidBack = undefined
    }
  }, [navigateBack])

  // 订阅电台引擎粗粒度播报状态（彻底解耦：进度时间滴答不再触发 App / 书馆重渲染）、桌面端媒体快捷键与全屏状态变更
  useEffect(() => {
    const unsub = radioEngine.subscribe((next) => {
      const playing = next.status === 'playing' || next.status === 'loading'
      setIsRadioPlaying((prev) => (prev === playing ? prev : playing))
      if (playing || next.status === 'paused') {
        setRadioDockVisible((prev) => (prev ? prev : true))
      }
    })
    const unsubMedia = window.electronAPI?.onMediaCommand((cmd) => {
      if (cmd === 'toggle') radioEngine.togglePlayPause()
      else if (cmd === 'next') radioEngine.nextSegment()
      else if (cmd === 'prev') radioEngine.prevSegmentOrChapter()
    })
    window.electronAPI?.isFullScreen?.().then((fs) => {
      setWindowFullscreen(Boolean(fs))
    }).catch(() => {})
    const unsubFs = window.electronAPI?.onFullScreenChange?.((fs) => {
      setWindowFullscreen(fs)
      if (!fs) {
        fullscreenTriggeredByReaderRef.current = false
        setIsFullscreen(false)
      }
    })
    const onDomFs = () => {
      if (!window.electronAPI && !window.AndroidBridge) {
        const fs = Boolean(document.fullscreenElement)
        setWindowFullscreen(fs)
        if (!fs) {
          fullscreenTriggeredByReaderRef.current = false
          setIsFullscreen(false)
        }
      }
    }
    document.addEventListener('fullscreenchange', onDomFs)
    return () => {
      unsub()
      unsubMedia?.()
      unsubFs?.()
      document.removeEventListener('fullscreenchange', onDomFs)
    }
  }, [])

  const handleToggleFullscreen = useCallback(
    (force?: boolean) => {
      const next = typeof force === 'boolean' ? force : !isFullscreen
      setIsFullscreen(next)
      if (window.electronAPI?.setFullScreen) {
        if (next) {
          if (!windowFullscreenRef.current) {
            fullscreenTriggeredByReaderRef.current = true
            window.electronAPI.setFullScreen(true)
          }
        } else if (fullscreenTriggeredByReaderRef.current) {
          fullscreenTriggeredByReaderRef.current = false
          window.electronAPI.setFullScreen(false)
        }
      } else if (window.AndroidBridge?.setImmersiveFullscreen) {
        window.AndroidBridge.setImmersiveFullscreen(next)
      } else {
        if (next && !document.fullscreenElement) {
          fullscreenTriggeredByReaderRef.current = true
          document.documentElement.requestFullscreen?.().catch(() => {})
        } else if (!next && document.fullscreenElement && fullscreenTriggeredByReaderRef.current) {
          fullscreenTriggeredByReaderRef.current = false
          document.exitFullscreen?.().catch(() => {})
        }
      }
    },
    [isFullscreen]
  )

  // 桌面端全屏展开自动切至「舒展宽栏」，退回窗口模式自动切回「经典书页」
  const effectiveDesktopFs = windowFullscreen || isFullscreen
  const prevEffectiveDesktopFsRef = useRef<boolean>(effectiveDesktopFs)
  useEffect(() => {
    if (getPlatform() === 'android' || isCompactViewport) {
      prevEffectiveDesktopFsRef.current = effectiveDesktopFs
      return
    }
    if (prevEffectiveDesktopFsRef.current === effectiveDesktopFs) return
    prevEffectiveDesktopFsRef.current = effectiveDesktopFs
    const targetCol: ReaderSettings['columnWidth'] = effectiveDesktopFs ? 'wide' : 'medium'
    setSettings((prev) => {
      if (prev.columnWidth === targetCol) return prev
      const next = { ...prev, columnWidth: targetCol }
      saveReaderSettings(next)
      return next
    })
  }, [effectiveDesktopFs, isCompactViewport])

  // 离开阅读页时自动退出沉浸全屏，避免导航栏被隐藏
  useEffect(() => {
    if (activeTab !== 'reader' && isFullscreen) {
      handleToggleFullscreen(false)
    }
  }, [activeTab, isFullscreen, handleToggleFullscreen])

  // 切换标签页时刷新本地进度与统计
  useEffect(() => {
    setProgressMap(loadAllProgress())
    setStats(loadStats())
  }, [activeTab])

  const handleUpdateSettings = useCallback((partial: Partial<ReaderSettings>) => {
    setSettings((prev) => {
      const next: ReaderSettings = { ...prev, ...partial }
      // 只要用户手动选择任意浅色主题（宣纸/羊皮/青苔），即记住为新的默认浅色主题
      if (partial.theme === 'paper' || partial.theme === 'sepia' || partial.theme === 'sage') {
        next.preferredLightTheme = partial.theme
        // 若当前系统处于深色且已开启跟随系统，用户主动点选浅色主题时退出跟随系统以立即生效
        if (next.followSystemTheme && partial.followSystemTheme === undefined && getSystemDarkMode()) {
          next.followSystemTheme = false
        }
      } else if (partial.theme === 'night' && partial.followSystemTheme === undefined && prev.followSystemTheme) {
        if (!getSystemDarkMode()) {
          next.followSystemTheme = false
        }
      }
      if (partial.followSystemTheme === true) {
        const prefLight: LightThemeId =
          next.preferredLightTheme === 'sepia' || next.preferredLightTheme === 'sage' || next.preferredLightTheme === 'paper'
            ? next.preferredLightTheme
            : 'paper'
        next.preferredLightTheme = prefLight
        next.theme = getSystemDarkMode() ? 'night' : prefLight
      }
      saveReaderSettings(next)
      return next
    })
  }, [])

  const handleResetSettings = () => {
    const fresh: ReaderSettings = {
      ...DEFAULT_READER_SETTINGS,
      mobileBottomTabs: settings.mobileBottomTabs,
    }
    saveReaderSettings(fresh)
    setSettings(fresh)
  }

  const handleUpdateRadioSettings = (partial: Partial<RadioSettings>) => {
    radioEngine.updateSettings(partial)
    setRadioSettings(radioEngine.getSettings())
  }

  const handleUpdateTranslationSettings = (partial: Partial<TranslationSettings>) => {
    setTranslationSettings((prev) => {
      const next = { ...prev, ...partial }
      saveTranslationSettings(next)
      return next
    })
  }

  const handleUpdateAiSettings = (partial: Partial<AiSettings>) => {
    setAiSettings((prev) => {
      const next = { ...prev, ...partial }
      saveAiSettings(next)
      return next
    })
  }

  const handleSaveAiConversations = (next: AiConversation[]) => {
    setAiConversations(next)
    saveAiConversations(next)
  }

  const handleOpenBook = useCallback(
    (
      bookId: string,
      chapterIndex?: number,
      blockIndex?: number,
      options?: { anchor?: ReadingAnchor; highlightJump?: boolean }
    ) => {
      window.dispatchEvent(new Event(FLUSH_READING_EVENT))
      if (blockIndex !== undefined && blockIndex < 0) {
        notifyToast('该批注尚未匹配到新版正文，已打开原章节')
        blockIndex = 0
      }
      const book = books.find((b) => b.id === bookId)
      const savedProg = loadAllProgress()[bookId]
      const targetChapter =
        typeof chapterIndex === 'number'
          ? chapterIndex
          : savedProg
          ? savedProg.chapterIndex
          : book?.firstBodyChapter || 0
      const useSaved = Boolean(
        !options?.anchor &&
          savedProg &&
          savedProg.chapterIndex === targetChapter &&
          (blockIndex === undefined || blockIndex === (savedProg.blockIndex || 0))
      )
      const resolvedBlock = blockIndex ?? (useSaved && savedProg ? savedProg.blockIndex : 0)
      const isExplicitJump = Boolean(
        options?.highlightJump ?? (!useSaved && typeof blockIndex === 'number' && blockIndex > 0)
      )
      setReaderTarget({
        bookId,
        chapterIndex: targetChapter,
        blockIndex: resolvedBlock,
        scrollRatio: useSaved && savedProg ? savedProg.scrollRatio || 0 : 0,
        anchor: options?.anchor ?? (useSaved && savedProg ? savedProg.anchor : undefined),
        highlightJump: isExplicitJump,
        token: ++readerOpenTokenRef.current,
      })
      navigateToTab('reader')
    },
    [books, navigateToTab]
  )

  const handleSelectTab = useCallback(
    (tab: AppTab) => {
      if (tab === 'library' && activeTabRef.current === 'library' && mobileShelfTarget !== null) {
        // 已在书馆合集页时再次点击底部「书馆」图标，平滑回到书架首页
        setMobileShelfTarget(null)
        return
      }
      if (tab === 'reader') {
        if (readerTarget) {
          handleOpenBook(readerTarget.bookId)
          return
        }
        if (mostRecentProgress) {
          handleOpenBook(mostRecentProgress.bookId, mostRecentProgress.chapterIndex, mostRecentProgress.blockIndex)
          return
        }
        if (books.length > 0) {
          const first = books[0]
          handleOpenBook(first.id, first.firstBodyChapter || 0, 0)
          notifyToast(`已为您展开《${first.title}》`)
          return
        }
        notifyToast('请先在书馆中选择一本典籍')
        return
      }
      navigateToTab(tab)
    },
    [readerTarget, mostRecentProgress, books, handleOpenBook, navigateToTab, mobileShelfTarget]
  )

  const handleDataImported = () => {
    setProgressMap(loadAllProgress())
    setFavorites(loadFavorites())
    setUserCollections(loadUserCollections())
    setCustomZones(loadCustomZones())
    setHighlights(loadHighlights())
    setBookmarks(loadBookmarks())
    setRadioQueue(loadRadioQueue())
    setStats(loadStats())
    setSettings(loadReaderSettings())
    setTranslationSettings(loadTranslationSettings())
    setAiSettings(loadAiSettings())
    const newRadio = loadRadioSettings()
    radioEngine.updateSettings(newRadio)
    setRadioSettings(radioEngine.getSettings())
    refreshCatalog()
  }

  useEffect(() => {
    const refreshFromSync = () => {
      setProgressMap(loadAllProgress())
      setHighlights(loadHighlights())
      setBookmarks(loadBookmarks())
      setFavorites(loadFavorites())
      setUserCollections(loadUserCollections())
      setCustomZones(loadCustomZones())
      setStats(loadStats())
      refreshCatalog()
    }
    window.addEventListener(SYNC_APPLIED_EVENT, refreshFromSync)
    return () => window.removeEventListener(SYNC_APPLIED_EVENT, refreshFromSync)
  }, [refreshCatalog])

  const handleRemoteResume = useCallback(
    async (item: ResumeItem) => {
      window.dispatchEvent(new Event(FLUSH_READING_EVENT))
      const target = await syncClient.resume(item)
      setReaderTarget({
        bookId: target.bookId,
        chapterIndex: target.anchor.chapterIndex,
        blockIndex: target.anchor.blockIndex,
        anchor: target.anchor,
        highlightJump: false,
        token: ++readerOpenTokenRef.current,
      })
      navigateToTab('reader')
    },
    [syncClient, navigateToTab]
  )

  const handleSaveUserCollections = useCallback((next: UserCollection[]) => {
    setUserCollections(next)
    saveUserCollections(next)
  }, [])

  const handleSaveCustomZones = useCallback((next: CustomReadingZone[]) => {
    setCustomZones(next)
    saveCustomZones(next)
  }, [])

  const handlePlayBookRadio = useCallback(
    (bookId: string, chapterIndex?: number, blockIndex = 0) => {
      const book = books.find((b) => b.id === bookId)
      const savedRadio = radioEngine.getSavedBookCheckpoint(bookId)
      if (savedRadio && blockIndex === 0 && (typeof chapterIndex !== 'number' || savedRadio.chapterIndex === chapterIndex)) {
        radioEngine.playChapter(bookId, savedRadio.chapterIndex, savedRadio.blockIndex, 'current', {
          allowFrontMatter: true,
          startSegmentIndex: savedRadio.segmentIndex,
          startTimeSec: savedRadio.segmentTime,
        })
      } else {
        const targetChapter =
          typeof chapterIndex === 'number' ? chapterIndex : book?.firstBodyChapter || 0
        radioEngine.playChapter(bookId, targetChapter, blockIndex, 'current')
      }
      if (activeTabRef.current === 'library') {
        navigateToTab('radio')
      }
    },
    [books, navigateToTab]
  )

  const handlePlayBookRadioFromLibrary = useCallback(
    (id: string, ch?: number) => {
      handlePlayBookRadio(id, ch, 0)
    },
    [handlePlayBookRadio]
  )

  const handleToggleFavorite = useCallback((bookId: string) => {
    setFavorites((prev) => {
      const next = prev.includes(bookId) ? prev.filter((id) => id !== bookId) : [bookId, ...prev]
      saveFavorites(next)
      return next
    })
  }, [])

  const handleAddHighlight = useCallback((input: HighlightItem | HighlightItem[]) => {
    const incoming = Array.isArray(input) ? input : [input]
    const now = Date.now()
    setHighlights((prev) => {
      const map = new Map(prev.map((h) => [h.id, h]))
      const newOnes: HighlightItem[] = []
      for (const raw of incoming) {
        const item: HighlightItem = { ...raw, updatedAt: raw.updatedAt ?? now }
        if (map.has(item.id)) {
          map.set(item.id, item)
        } else {
          newOnes.push(item)
        }
      }
      const next = [...newOnes, ...prev.map((h) => map.get(h.id) || h)]
      saveHighlights(next)
      return next
    })
  }, [])

  const handleSaveAiReplyAsNote = useCallback(
    (aiReply: string, quoteText?: string, meta?: AiSaveNoteMeta) => {
      const cleanReply = aiReply.trim()
      if (!cleanReply) return
      const matchedBook = meta?.bookId ? books.find((b) => b.id === meta.bookId) : undefined
      const excerpt =
        quoteText?.trim() ||
        meta?.userQuestion?.trim() ||
        cleanReply.slice(0, 140)
      handleAddHighlight({
        id: `hl_ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        bookId: matchedBook?.id || meta?.bookId || 'ai_philosophy_notes',
        bookTitle: matchedBook?.title || meta?.bookTitle || 'AI 哲思问答',
        author: matchedBook?.author || 'AI 哲思导师',
        chapterIndex: 0,
        chapterTitle: meta?.chapterTitle || meta?.convTitle || 'AI 对话摘录',
        blockIndex: 0,
        text: excerpt,
        note: `【AI 解读】\n${cleanReply}`,
        color: 'indigo',
        style: 'highlight',
        createdAt: Date.now(),
      })
      notifyToast('已加入思想笔记与批注')
    },
    [books, handleAddHighlight]
  )

  const handleDeleteHighlight = (id: string) => {
    setHighlights((prev) => {
      const target = prev.find((h) => h.id === id)
      const gid = target?.groupId
      const next = gid ? prev.filter((h) => h.groupId !== gid && h.id !== id) : prev.filter((h) => h.id !== id)
      saveHighlights(next)
      return next
    })
  }

  const handleToggleBookmark = (item: Omit<BookmarkItem, 'id' | 'createdAt'>) => {
    setBookmarks((prev) => {
      const exists = prev.find((b) => b.bookId === item.bookId && b.chapterIndex === item.chapterIndex)
      let next: BookmarkItem[]
      if (exists) {
        next = prev.filter((b) => b.id !== exists.id)
        notifyToast('已移除本章书签')
      } else {
        const now = Date.now()
        next = [{ ...item, id: `bm_${now.toString(36)}`, createdAt: now, updatedAt: now }, ...prev]
        notifyToast('已添加本章书签')
      }
      saveBookmarks(next)
      return next
    })
  }

  const handleDeleteBookmark = (id: string) => {
    setBookmarks((prev) => {
      const next = prev.filter((b) => b.id !== id)
      saveBookmarks(next)
      return next
    })
  }

  const handleAddToRadioQueue = (item: RadioQueueItem) => {
    setRadioQueue((prev) => {
      if (prev.some((q) => q.bookId === item.bookId && q.chapterIndex === item.chapterIndex)) {
        return prev
      }
      const next = [...prev, item]
      saveRadioQueue(next)
      return next
    })
  }

  const handleAddManyToRadioQueue = (items: RadioQueueItem[]) => {
    setRadioQueue((prev) => {
      const seen = new Set(prev.map((q) => `${q.bookId}#${q.chapterIndex}`))
      const toAppend = items.filter((it) => {
        const key = `${it.bookId}#${it.chapterIndex}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      if (toAppend.length === 0) return prev
      const next = [...prev, ...toAppend]
      saveRadioQueue(next)
      return next
    })
  }

  const handleRemoveQueueItem = (id: string) => {
    setRadioQueue((prev) => {
      const next = prev.filter((q) => q.id !== id)
      saveRadioQueue(next)
      return next
    })
  }

  const handleMoveQueueItem = (index: number, delta: -1 | 1) => {
    setRadioQueue((prev) => {
      const target = index + delta
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const tmp = next[index]
      next[index] = next[target]
      next[target] = tmp
      saveRadioQueue(next)
      return next
    })
  }

  const handleClearRadioQueue = () => {
    setRadioQueue([])
    saveRadioQueue([])
  }

  // 手机端/APK：底部功能栏中仅「书馆」页保留全局顶部栏，其余页面（阅读、电台、AI、笔记、设置）取消顶部栏以释放更大沉浸空间
  const isMobileViewport = getPlatform() === 'android' || isCompactViewport
  const isMobileImmersiveReader = activeTab === 'reader' && isMobileViewport
  const hideChrome = (activeTab === 'reader' && isFullscreen) || isMobileImmersiveReader
  const hideTitleBar = hideChrome || (isMobileViewport && activeTab !== 'library')
  const hasQuickReadableBook = Boolean(readerTarget || mostRecentProgress || books.length > 0)
  const mobileNavItems = useMemo(() => {
    const catalog: Record<AppTab, { id: AppTab; label: string; icon: React.ReactNode }> = {
      library: { id: 'library', label: tx(uiLang, '书馆', 'Library'), icon: <Library className="w-5 h-5" /> },
      reader: { id: 'reader', label: tx(uiLang, '阅读', 'Reader'), icon: <BookOpen className="w-5 h-5" /> },
      radio: { id: 'radio', label: tx(uiLang, '电台', 'Radio'), icon: <Radio className="w-5 h-5" /> },
      ai: { id: 'ai', label: 'AI', icon: <Sparkles className="w-5 h-5" /> },
      notes: { id: 'notes', label: tx(uiLang, '笔记', 'Notes'), icon: <BookmarkCheck className="w-5 h-5" /> },
      settings: { id: 'settings', label: tx(uiLang, '设置', 'Settings'), icon: <Settings className="w-5 h-5" /> },
    }
    return normalizeMobileBottomTabs(settings.mobileBottomTabs).map((id) => catalog[id])
  }, [settings.mobileBottomTabs, uiLang])

  return (
    <div className="h-full w-full flex flex-col overflow-hidden" style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
      {!hideTitleBar && (
        <TitleBar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          theme={settings.theme}
          onSelectTheme={(nextTheme) => handleUpdateSettings({ theme: nextTheme })}
          isRadioPlaying={isRadioPlaying}
          hasActiveBook={hasQuickReadableBook}
        />
      )}

      {/* 主视图舞台 */}
      <main className="flex-1 min-h-0 relative overflow-hidden">
        {!catalogReady && books.length === 0 && !catalogError ? (
          <div className="h-full w-full" style={{ backgroundColor: 'var(--bg)' }} />
        ) : catalogError && books.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center gap-3">
            <p className="font-serif text-base font-bold">典藏书库初始化失败</p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {catalogError}
            </p>
            <button
              onClick={refreshCatalog}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              重新加载
            </button>
          </div>
        ) : (
          <>
            <div className={activeTab === 'library' ? 'h-full w-full' : 'hidden'}>
              <LibraryView
                continuation={
                  <SyncResume
                    state={syncState}
                    latestLocalBookId={mostRecentProgress?.bookId}
                    onResume={handleRemoteResume}
                    onRefresh={() => void syncClient.sync()}
                  />
                }
                isActive={activeTab === 'library'}
                mobileShelfTarget={mobileShelfTarget}
                onChangeMobileShelfTarget={setMobileShelfTarget}
                books={books}
                progressMap={progressMap}
                favorites={favorites}
                userCollections={userCollections}
                customZones={customZones}
                onToggleFavorite={handleToggleFavorite}
                onSaveUserCollections={handleSaveUserCollections}
                onSaveCustomZones={handleSaveCustomZones}
                onOpenBook={handleOpenBook}
                onPlayBookRadio={handlePlayBookRadioFromLibrary}
                onLibraryChanged={refreshCatalog}
              />
            </div>

            <Suspense fallback={<div className="h-full w-full" style={{ backgroundColor: 'var(--bg)' }} />}>
            {activeTab === 'reader' && readerTarget && (
              <ReaderView
                key={`${readerTarget.bookId}:${readerTarget.token}`}
                bookId={readerTarget.bookId}
                initialChapterIndex={readerTarget.chapterIndex}
                initialBlockIndex={readerTarget.blockIndex}
                initialScrollRatio={readerTarget.scrollRatio || 0}
                initialAnchor={readerTarget.anchor}
                initialHighlightJump={readerTarget.highlightJump}
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onResetSettings={handleResetSettings}
                isFullscreen={isFullscreen}
                isWindowFullscreen={windowFullscreen}
                onToggleFullscreen={handleToggleFullscreen}
                highlights={highlights.filter((item) => !item.locationUnresolved)}
                bookmarks={bookmarks}
                onAddHighlight={handleAddHighlight}
                onDeleteHighlight={handleDeleteHighlight}
                onToggleBookmark={handleToggleBookmark}
                onAddToRadioQueue={handleAddToRadioQueue}
                onPlayRadioFrom={(id, ch, blk) => {
                  const saved = blk === 0 ? radioEngine.getSavedBookCheckpoint(id) : null
                  if (saved && saved.chapterIndex === ch && saved.segmentIndex > 0) {
                    radioEngine.playChapter(id, ch, saved.blockIndex, 'current', {
                      allowFrontMatter: true,
                      startSegmentIndex: saved.segmentIndex,
                      startTimeSec: saved.segmentTime,
                    })
                  } else {
                    radioEngine.playChapter(id, ch, blk, 'current', { allowFrontMatter: blk > 0 })
                  }
                }}
                onOpenRadioStudio={() => navigateToTab('radio')}
                onJumpToBook={(bid, ch, blk) => handleOpenBook(bid, ch, blk || 0)}
                onBackToLibrary={navigateBack}
                translationSettings={translationSettings}
                onUpdateTranslationSettings={handleUpdateTranslationSettings}
                onOpenTranslationSettings={() => setShowTranslationSettings(true)}
                aiSettings={aiSettings}
                aiConversations={aiConversations}
                onSaveAiConversations={handleSaveAiConversations}
                onOpenAiSettings={() => setShowAiSettings(true)}
              />
            )}

            {activeTab === 'radio' && (
              <RadioStudioView
                books={books}
                favorites={favorites}
                userCollections={userCollections}
                customZones={customZones}
                radioSettings={radioSettings}
                onUpdateRadioSettings={handleUpdateRadioSettings}
                queue={radioQueue}
                onAddToQueue={handleAddToRadioQueue}
                onAddManyToQueue={handleAddManyToRadioQueue}
                onRemoveQueueItem={handleRemoveQueueItem}
                onMoveQueueItem={handleMoveQueueItem}
                onClearQueue={handleClearRadioQueue}
                onOpenReader={handleOpenBook}
                onSaveHighlight={handleAddHighlight}
                onCancelRadio={() => {
                  radioEngine.stop()
                  setRadioDockVisible(false)
                  navigateBack()
                }}
              />
            )}

            {activeTab === 'ai' && (
              <AiAssistantPanel
                variant="page"
                aiSettings={aiSettings}
                conversations={aiConversations}
                onSaveConversations={handleSaveAiConversations}
                onOpenAiSettings={() => setShowAiSettings(true)}
                onOpenTranslationSettings={() => setShowTranslationSettings(true)}
                notes={highlights}
                onSaveAsNote={handleSaveAiReplyAsNote}
              />
            )}

            {activeTab === 'notes' && (
              <NotesHubView
                books={books}
                progressMap={progressMap}
                favorites={favorites}
                highlights={highlights}
                bookmarks={bookmarks}
                stats={stats}
                onDeleteHighlight={handleDeleteHighlight}
                onDeleteBookmark={handleDeleteBookmark}
                onJumpTo={handleOpenBook}
                onPlayBookRadio={(id, ch) => handlePlayBookRadio(id, ch, 0)}
                onDataImported={handleDataImported}
                cloudBackupEnabled={syncState.unlocked}
                onCloudBackupUpload={syncClient.uploadCloudBackup}
                onCloudBackupRestore={syncClient.downloadCloudBackup}
                onCloudNotesUpload={syncClient.uploadCloudNotesMarkdown}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                syncSettings={<SyncSettings client={syncClient} state={syncState} />}
                cloudBackupEnabled={syncState.unlocked}
                onCloudBackupUpload={syncClient.uploadCloudBackup}
                onCloudBackupRestore={syncClient.downloadCloudBackup}
                onCloudNotesUpload={syncClient.uploadCloudNotesMarkdown}
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onResetSettings={handleResetSettings}
                radioSettings={radioSettings}
                aiSettings={aiSettings}
                translationSettings={translationSettings}
                books={books}
                progressMap={progressMap}
                highlights={highlights}
                bookmarks={bookmarks}
                userCollections={userCollections}
                customZones={customZones}
                stats={stats}
                onOpenAiSettings={() => setShowAiSettings(true)}
                onOpenTranslationSettings={() => setShowTranslationSettings(true)}
                onOpenRadioTab={() => navigateToTab('radio')}
                onDataImported={handleDataImported}
                onLibraryChanged={refreshCatalog}
              />
            )}
            </Suspense>
          </>
        )}

        {/* 悬浮迷你电台条（组件内部自订阅电台引擎，进条丝滑刷新且零拖累书馆重渲染） */}
        {activeTab !== 'radio' && !hideChrome && radioDockVisible && (
          <div className="absolute bottom-0 inset-x-0 pointer-events-none z-30">
            <MiniRadioDock
              onTogglePlay={() => radioEngine.togglePlayPause()}
              onNext={() => radioEngine.nextSegment()}
              onOpenStudio={() => navigateToTab('radio')}
              onClose={() => {
                radioEngine.stop()
                setRadioDockVisible(false)
              }}
            />
          </div>
        )}
      </main>

      {/* 移动端底部自定义功能栏（默认：书馆 / 电台 / AI / 笔记 / 设置，可在设置页自由勾选） */}
      {!hideChrome && (
        <nav
          className="md:hidden shrink-0 border-t safe-bottom grid z-30 select-none"
          style={{
            backgroundColor: 'var(--bg-glass)',
            borderColor: 'var(--border)',
            backdropFilter: 'blur(20px)',
            gridTemplateColumns: `repeat(${mobileNavItems.length}, minmax(0, 1fr))`,
          }}
        >
          {mobileNavItems.map(({ id, label, icon }) => {
            const active = activeTab === id
            return (
              <button
                key={id}
                onClick={() => {
                  triggerHaptic()
                  handleSelectTab(id)
                }}
                className="h-[54px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium relative transition-transform active:scale-95"
                style={{ color: active ? 'var(--accent)' : 'var(--text-secondary)' }}
              >
                <span
                  className="px-2.5 py-1 rounded-full flex items-center justify-center transition-colors"
                  style={active ? { backgroundColor: 'var(--accent-soft)' } : undefined}
                >
                  {icon}
                </span>
                <span className={active ? 'font-semibold' : ''}>{label}</span>
                {id === 'radio' && isRadioPlaying && (
                  <span
                    className="absolute top-1.5 right-[24%] w-2 h-2 rounded-full animate-pulse"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                )}
              </button>
            )
          })}
        </nav>
      )}

      {/* 全局翻译服务与双语配置弹窗 */}
      <Suspense fallback={null}>
        {showTranslationSettings && (
          <TranslationSettingsModal
            settings={translationSettings}
            aiSettings={aiSettings}
            onUpdateSettings={handleUpdateTranslationSettings}
            onOpenAiSettings={() => setShowAiSettings(true)}
            onClose={() => setShowTranslationSettings(false)}
          />
        )}

        {/* 全局 AI API 接口设置弹窗 */}
        {showAiSettings && (
          <AiSettingsModal
            settings={aiSettings}
            onUpdateSettings={handleUpdateAiSettings}
            onClose={() => setShowAiSettings(false)}
          />
        )}
      </Suspense>

      {/* 全局统一轻盈提示胶囊（顶部居中悬浮，外层全宽居中避免 animate-float-in 覆盖水平位移） */}
      {toastMsg && (
        <div className="fixed inset-x-0 top-16 md:top-14 z-[90] flex justify-center px-4 pointer-events-none select-none">
          <div
            className="max-w-[84vw] px-4 py-2 rounded-full text-xs font-medium shadow-xl animate-float-in text-center"
            style={{
              backgroundColor: settings.theme === 'night' ? 'rgba(235, 229, 217, 0.95)' : 'rgba(35, 31, 27, 0.9)',
              color: settings.theme === 'night' ? '#16181d' : '#f7f3eb',
              backdropFilter: 'blur(10px)',
            }}
          >
            {toastMsg}
          </div>
        </div>
      )}
    </div>
  )
}

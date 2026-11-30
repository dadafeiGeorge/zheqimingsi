/// <reference types="vite/client" />
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Bug,
  Check,
  ChevronRight,
  Code2,
  Download,
  ExternalLink,
  FileText,
  Globe,
  HardDriveDownload,
  HardDriveUpload,
  Headphones,
  HeartHandshake,
  HelpCircle,
  Languages,
  MessageSquare,
  Palette,
  RefreshCw,
  RotateCcw,
  Scale,
  Sliders,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react'
import type {
  AiSettings,
  BookCatalogItem,
  BookmarkItem,
  CustomReadingZone,
  HighlightItem,
  RadioSettings,
  ReaderSettings,
  ReadingProgress,
  StudyStats,
  TranslationSettings,
  TtsCacheStats,
  UserCollection,
} from '../types'
import {
  APP_THEMES,
  exportTextFile,
  getPlatform,
  getRuntimeDiagnosticLogs,
  nativeHttpRequest,
  notifyToast,
  openExternalUrl,
  registerBackHandler,
  triggerHaptic,
} from '../services/platform'
import {
  exportFullBackupJson,
  importFullBackupJson,
} from '../services/storage'
import {
  getDeletedBuiltInBooks,
  restoreAllRemovedBuiltInBooks,
} from '../services/libraryApi'
import { radioEngine } from '../services/radioEngine'
import { tx, useUiLang } from '../services/i18n'

const APP_VERSION_SEMVER = '1.3.1'
const APP_BUILD_DATE = '2026.11.30'
const IS_647_EDITION = import.meta.env.VITE_EDITION === '647'
const GITHUB_REPO_URL = 'https://github.com/dadafeiGeorge/zheqimingsi'
const GITHUB_ISSUES_URL = 'https://github.com/dadafeiGeorge/zheqimingsi/issues'
const GITHUB_LATEST_API = 'https://api.github.com/repos/dadafeiGeorge/zheqimingsi/releases/latest'
const AUTHOR_HOMEPAGE_URL = 'https://b23.tv/fzULB29'

interface ChangelogEntry {
  version: string
  date: string
  tagZh?: string
  tagEn?: string
  highlightsZh: string[]
  highlightsEn: string[]
}

const CHANGELOG_LIST: ChangelogEntry[] = [
  {
    version: 'v1.3.1',
    date: '2026.11.30',
    tagZh: '当前版本',
    tagEn: 'Current',
    highlightsZh: [
      '阅读器 AI 助手升级为左右并排可拖拽分栏：拖动中缝时正文实时重排零遮挡，支持一键加宽与精准回缩至原宽幅',
      'AI 独立页支持 Ctrl+B 快捷键收起/展开左侧对话栏，重排居中阅读列；全 AI 页输入框加宽并支持多行自动向上平滑增高',
      '内置离线「霞鹜文楷」字库，排版字体升级为 宋体 / 微软雅黑 / 楷书 / 文楷 四选，全屏与窗口模式自动切换「舒展宽栏 / 经典书页」',
      '桌面端实现真正覆盖 Windows 任务栏的系统全屏（支持 F11）；书馆移除冗余入口并合并「新建 / 导入」统一菜单，支持文件直接拖入导入',
      '修复阅读页 AI 分栏开启时翻译菜单被遮挡的问题，新增顶部极细阅读进度线与自适应呼吸边距',
    ],
    highlightsEn: [
      'Upgraded Reader AI Assistant to a true side-by-side resizable split pane with live text reflow and exact pre-zoom width restoration',
      'Added Ctrl+B shortcut to toggle the AI page sidebar, centered desktop chat layout, and auto-growing multi-line composer across all AI views',
      'Bundled offline LXGW WenKai font (4-font picker: Songti / Microsoft YaHei / Kai / WenKai) and auto wide/classic column switching between fullscreen and windowed modes',
      'Implemented true Windows fullscreen covering the taskbar (with F11), streamlined desktop Library actions into one unified "+ New / Import" menu with drag-and-drop import',
      'Fixed Translate popover clipping over the AI split pane and refined responsive reader margins with a subtle progress hairline',
    ],
  },
  {
    version: 'v1.3',
    date: '2026.11.29',
    highlightsZh: [
      '书架顶栏精简合并「+」快捷菜单（新增阅读区 / 导入本地图书），自定义阅读区视觉统一且合集严格按区隔离',
      '底部导航栏新增「设置」页：支持中英文操作界面即时切换、离线缓存、备份、开源许可、作者主页与启动诊断',
      '思想笔记页 5 大统计卡片全部支持点击进入详情页；电台节目单同步书架分区并支持一键折叠与取消自选章节',
      '阅读器书内搜索更简洁，全面消除子页滑动时顶栏上方透出内容的问题',
      '安卓冷启动新增居中静止品牌 Logo 开屏画面，过渡自然无跳闪',
    ],
    highlightsEn: [
      'Merged bookshelf top-bar "+" menu (New Reading Zone / Import Local Books) with unified custom-zone layout and per-zone collection isolation',
      'Added dedicated Settings tab with instant Chinese/English UI toggle, offline cache control, backups, Open-Source Licenses, Author Homepage, and startup diagnostics',
      'Made all 5 Notes Hub analytics cards interactive detail views; synced Radio playlist with reading zones, collapsible groups, and toggleable queue selection',
      'Decluttered mobile reader search and eliminated top-bar scroll bleed across all detail views',
      'Added static centered brand logo launch splash screen on Android for zero-flash cold start',
    ],
  },
  {
    version: 'v1.2.1',
    date: '2026.11.28',
    highlightsZh: [
      '修复安卓端 Markdown 笔记与全量 JSON 备份导出，直接写入系统 Download/哲启明思/ 目录',
      '修复书架合集点入书籍后返回直接跳回首页的问题，精准回到原合集与滚动位置',
      '修复安卓冷启动 0.1 秒空白跳闪与多文件批量上传选择器兼容',
    ],
    highlightsEn: [
      'Fixed Android native Markdown & JSON backup export to Download/哲启明思/',
      'Fixed returning from a book back to its exact shelf collection and scroll offset',
      'Eliminated cold-start empty flash and enabled multi-file document picking on Android',
    ],
  },
  {
    version: 'v1.2.0',
    date: '2026.11.27',
    highlightsZh: [
      '移动端书架全面重塑为两层实体书架架构，封面 2×2 拼接合集与清爽书目卡片',
      '移除移动阅读页底部冗余主题栏，功能归位至排版面板',
    ],
    highlightsEn: [
      'Redesigned mobile library into a two-level visual bookshelf with 2×2 cover mosaic folders',
      'Streamlined mobile reader bottom bar by consolidating theme controls into Typography',
    ],
  },
]

const OPEN_SOURCE_LICENSES = [
  {
    name: '哲启明思 (Lumen Philosophy Reader)',
    license: 'GNU GPL-3.0',
    descZh: '本项目完全开源免费，遵循 GNU General Public License v3.0 协议，严禁用于任何商业用途。',
    descEn: 'Fully free and open-source under GNU GPL-3.0. Strictly prohibited for commercial use.',
  },
  { name: 'React & React DOM', license: 'MIT License', descZh: '用户界面构建框架', descEn: 'Declarative UI library' },
  { name: 'Tailwind CSS', license: 'MIT License', descZh: '原子化样式工具集', descEn: 'Utility-first CSS framework' },
  { name: 'Lucide Icons', license: 'ISC License', descZh: '轻量矢量图标库', descEn: 'Clean open-source icon toolkit' },
  { name: 'Vite & TypeScript', license: 'MIT / Apache-2.0', descZh: '前端构建工具与类型系统', descEn: 'Frontend build tool & type system' },
  { name: 'AndroidX & OkHttp', license: 'Apache-2.0', descZh: '安卓原生组件与网络引擎', descEn: 'Android Jetpack & HTTP client' },
]

const HANDBOOK_SECTIONS = [
  {
    titleZh: '一、书架与自定义阅读区',
    titleEn: '1. Bookshelf & Custom Reading Zones',
    itemsZh: [
      '顶部页签可在「中文书架」「英文原典」与自定义阅读区之间自由切换。',
      '点击右上角「+」可选择「新增阅读区」或「导入本地图书（.md / .txt）」。',
      '各阅读区内的自建合集相互独立，互不干扰；点击书籍右侧「⋯」可快速听书、加入合集或自由归类。',
    ],
    itemsEn: [
      'Switch smoothly between Chinese, English, and your own custom reading zones at the top.',
      'Tap "+" in the top-right to create a new reading zone or import local .md / .txt books.',
      'Custom collections stay neatly isolated per reading zone. Tap "⋯" on any book for audio, collections, or reclassifying.',
    ],
  },
  {
    titleZh: '二、沉浸阅读与划线批注',
    titleEn: '2. Immersive Reader & Annotations',
    itemsZh: [
      '在阅读页轻点屏幕中央呼出/隐藏工具栏；支持上下滚动与左右分页两种模式。',
      '长按划选正文可添加五色高亮、下划线、撰写批注、词典查词或直接向 AI 导师提问。',
      '阅读器右上角支持全书正文搜索、双语对照翻译与章节书签标记。',
    ],
    itemsEn: [
      'Tap the center of the page to toggle toolbars; switch between continuous scroll and paged mode.',
      'Select text to highlight in 5 colors, underline, add notes, look up terms, or ask the AI Tutor.',
      'Use top-right actions for full-book search, bilingual translation, and bookmarks.',
    ],
  },
  {
    titleZh: '三、微软神经网络电台',
    titleEn: '3. Neural Voice Radio',
    itemsZh: [
      '内置神经网络朗读与系统离线语音引擎，支持锁屏后台连续播报、语速/音色调节与定时休眠。',
      '节目单与书架阅读区一一对应，支持按合集一键折叠/展开，章节右侧「+ / ✓」可随时加入或取消私人播单。',
    ],
    itemsEn: [
      'Built-in neural TTS & system offline voice with lock-screen background playback and sleep timer.',
      'The playlist mirrors your reading zones with collapsible collection groups and toggleable queue buttons.',
    ],
  },
  {
    titleZh: '四、数据备份与多端同步',
    titleEn: '4. Backup & Cross-Device Sync',
    itemsZh: [
      '导出全量备份（JSON）会完整保存阅读进度、划线批注、书签、收藏、自建合集与阅读区。',
      '安卓端导出文件默认保存至系统文件管理器的「Download/哲启明思/」目录。',
    ],
    itemsEn: [
      'Full JSON backup preserves progress, highlights, bookmarks, favorites, collections, zones, and settings.',
      'On Android, exported files are saved directly to Download/哲启明思/.',
    ],
  },
]

const TRANSLATION_ENGINE_LABELS: Record<TranslationSettings['activeEngine'], { zh: string; en: string }> = {
  bing_web: { zh: '必应免费直连', en: 'Bing Free Web' },
  google_web: { zh: 'Google 免费直连', en: 'Google Free Web' },
  azure_api: { zh: 'Azure 翻译 API', en: 'Azure Translator API' },
  google_api: { zh: 'Google Cloud API', en: 'Google Cloud API' },
  deepl_api: { zh: 'DeepL API', en: 'DeepL API' },
  ai: { zh: 'AI 大模型精译', en: 'AI LLM Translation' },
  offline: { zh: '本地离线翻译', en: 'Local Offline Engine' },
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0)
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0)
    if (diff !== 0) return diff
  }
  return 0
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

interface SettingsViewProps {
  settings: ReaderSettings
  onUpdateSettings: (partial: Partial<ReaderSettings>) => void
  onResetSettings: () => void
  radioSettings: RadioSettings
  aiSettings: AiSettings
  translationSettings: TranslationSettings
  books: BookCatalogItem[]
  progressMap: Record<string, ReadingProgress>
  highlights: HighlightItem[]
  bookmarks: BookmarkItem[]
  userCollections: UserCollection[]
  customZones: CustomReadingZone[]
  stats: StudyStats
  onOpenAiSettings: () => void
  onOpenTranslationSettings: () => void
  onOpenRadioTab: () => void
  onDataImported: () => void
  onLibraryChanged: () => void
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  onResetSettings,
  radioSettings,
  aiSettings,
  translationSettings,
  books,
  progressMap,
  highlights,
  bookmarks,
  userCollections,
  customZones,
  stats,
  onOpenAiSettings,
  onOpenTranslationSettings,
  onOpenRadioTab,
  onDataImported,
  onLibraryChanged,
}) => {
  const [uiLang, setUiLang] = useUiLang()
  const isDesktop = getPlatform() === 'electron'
  const [subPage, setSubPage] = useState<'none' | 'handbook' | 'changelog' | 'licenses'>('none')
  const [cacheStats, setCacheStats] = useState<TtsCacheStats>({ fileCount: 0, totalBytes: 0 })
  const [clearingCache, setClearingCache] = useState(false)
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [updateState, setUpdateState] = useState<'latest' | 'checking' | 'newer' | 'offline'>('latest')
  const [latestTag, setLatestTag] = useState<string>('')
  const [exportingDiag, setExportingDiag] = useState(false)
  const backupInputRef = useRef<HTMLInputElement | null>(null)

  const removedBuiltInCount = useMemo(() => getDeletedBuiltInBooks().length, [books])

  useEffect(() => {
    radioEngine.getCacheStats().then(setCacheStats).catch(() => {})
  }, [])

  useEffect(() => {
    if (subPage === 'none') return
    return registerBackHandler(45, () => {
      setSubPage('none')
      return true
    })
  }, [subPage])

  const updateStatusText = useMemo(() => {
    if (updateState === 'checking') return tx(uiLang, '正在检查 GitHub 最新版本…', 'Checking GitHub for updates…')
    if (updateState === 'newer')
      return tx(
        uiLang,
        `发现新版本 ${latestTag}，可前往 GitHub 下载更新。`,
        `New version ${latestTag} available on GitHub.`
      )
    if (updateState === 'offline')
      return tx(
        uiLang,
        `当前已是本地正式版 v${APP_VERSION_SEMVER}（暂未连接到更新源）。`,
        `Running local release v${APP_VERSION_SEMVER} (offline).`
      )
    return tx(
      uiLang,
      `当前已是最新版本（GitHub 正式版 v${APP_VERSION_SEMVER}）。`,
      `You are on the latest version (GitHub Release v${APP_VERSION_SEMVER}).`
    )
  }, [updateState, latestTag, uiLang])

  const themeShortLabel = (id: ReaderSettings['theme'], fallback: string) =>
    uiLang === 'en'
      ? id === 'paper'
        ? 'Paper'
        : id === 'sepia'
        ? 'Sepia'
        : id === 'sage'
        ? 'Sage'
        : 'Night'
      : fallback

  const themeFullLabel = (id: ReaderSettings['theme'], fallback: string) =>
    uiLang === 'en'
      ? id === 'paper'
        ? 'Warm Paper'
        : id === 'sepia'
        ? 'Vintage Sepia'
        : id === 'sage'
        ? 'Eye-Care Sage'
        : 'Midnight Ink'
      : fallback

  const handleClearTtsCache = async () => {
    if (clearingCache) return
    triggerHaptic()
    setClearingCache(true)
    try {
      await radioEngine.clearCache()
      const next = await radioEngine.getCacheStats()
      setCacheStats(next)
      notifyToast(tx(uiLang, '已清理离线语音缓存', 'Offline voice cache cleared'))
    } finally {
      setClearingCache(false)
    }
  }

  const handleCheckUpdate = async () => {
    if (checkingUpdate) return
    triggerHaptic()
    setCheckingUpdate(true)
    setUpdateState('checking')
    try {
      const res = await nativeHttpRequest({
        url: GITHUB_LATEST_API,
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `LumenReader/${APP_VERSION_SEMVER}`,
        },
        timeoutMs: 10000,
      })
      if (res.ok && res.body) {
        const data = JSON.parse(res.body)
        const tag = String(data?.tag_name || '').trim()
        if (tag && compareSemver(tag, APP_VERSION_SEMVER) > 0) {
          setLatestTag(tag)
          setUpdateState('newer')
        } else {
          setUpdateState('latest')
        }
      } else if (res.status === 404) {
        setUpdateState('latest')
      } else {
        setUpdateState('offline')
      }
    } catch {
      setUpdateState('offline')
    } finally {
      setCheckingUpdate(false)
    }
  }

  const handleExportDiagnostics = async () => {
    if (exportingDiag) return
    triggerHaptic()
    setExportingDiag(true)
    try {
      const latestCache = await radioEngine.getCacheStats().catch(() => cacheStats)
      let lsBytes = 0
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i)
          if (k) lsBytes += (k.length + (localStorage.getItem(k)?.length || 0)) * 2
        }
      } catch {}

      const nativeVer = (() => {
        try {
          return window.AndroidBridge?.getAppVersion?.() || `${APP_VERSION_SEMVER} (${APP_BUILD_DATE})`
        } catch {
          return `${APP_VERSION_SEMVER} (${APP_BUILD_DATE})`
        }
      })()

      const zhCount = books.filter((b) => b.lang !== 'en').length
      const enCount = books.filter((b) => b.lang === 'en').length
      const customCount = books.filter((b) => b.isCustom).length
      const logs = getRuntimeDiagnosticLogs()

      const report = [
        '================ 哲启明思 · 启动与运行诊断报告 ================',
        `生成时间: ${new Date().toLocaleString()} (${new Date().toISOString()})`,
        `应用版本: ${nativeVer}`,
        `发行版本: ${IS_647_EDITION ? '647 私人订制版' : '标准正式版'}`,
        `界面语言: ${uiLang}`,
        `运行平台: ${getPlatform()}`,
        `UserAgent: ${typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown'}`,
        `屏幕视口: ${typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight} (DPR ${window.devicePixelRatio || 1})` : 'unknown'}`,
        '',
        '--- 书库与学习数据 ---',
        `馆藏总册数: ${books.length}（中文 ${zhCount} / 英文 ${enCount} / 本地导入 ${customCount}）`,
        `自定义阅读区: ${customZones.length} 个`,
        `自建书单合集: ${userCollections.length} 个`,
        `阅读进度记录: ${Object.keys(progressMap).length} 册`,
        `涉猎典籍记录: ${stats.booksOpened.length} 部`,
        `累计阅读 / 听书: ${Math.round(stats.totalReadSeconds / 60)} 分钟 / ${Math.round(stats.totalListenSeconds / 60)} 分钟`,
        `划线批注 / 书签: ${highlights.length} 条 / ${bookmarks.length} 个`,
        '',
        '--- 阅读器与服务配置 ---',
        `纸张主题: ${settings.theme} | 阅读模式: ${settings.readMode} | 字号: ${settings.fontSize}px | 行距: ${settings.lineHeight}`,
        `屏幕常亮: ${settings.keepScreenOn ? '开' : '关'} | 音量键翻页: ${settings.volumeKeyTurn ? '开' : '关'}`,
        `电台语音: ${radioSettings.voice} | 语速: ${radioSettings.rate}x`,
        `离线语音缓存: ${latestCache.fileCount} 条（${formatBytes(latestCache.totalBytes)}）`,
        `AI 预设 / 模型: ${aiSettings.preset} / ${aiSettings.model}（Key ${aiSettings.apiKey ? '已配置' : '未配置'}）`,
        `翻译引擎: ${translationSettings.activeEngine}`,
        `LocalStorage 估算占用: ${formatBytes(lsBytes)}`,
        '',
        '--- 运行时日志轨迹 ---',
        ...(logs.length > 0 ? logs : ['(无异常日志)']),
        '============================================================',
      ].join('\n')

      const fileName = `哲启明思启动诊断_${new Date().toISOString().slice(0, 10)}.txt`
      const res = await exportTextFile(report, fileName, 'text/plain;charset=utf-8')
      if (res.ok) {
        notifyToast(
          res.path
            ? tx(uiLang, `启动诊断已导出至 ${res.path}`, `Diagnostics saved to ${res.path}`)
            : tx(uiLang, '已导出启动诊断报告', 'Diagnostics report exported')
        )
      } else if (!res.cancelled) {
        notifyToast(tx(uiLang, `导出诊断失败：${res.error || '请检查存储空间'}`, `Export failed: ${res.error || 'storage error'}`))
      }
    } finally {
      setExportingDiag(false)
    }
  }

  const handleExportJsonBackup = async () => {
    triggerHaptic()
    const json = exportFullBackupJson()
    const fileName = `哲启明思学习档案备份_${new Date().toISOString().slice(0, 10)}.json`
    const res = await exportTextFile(json, fileName, 'application/json;charset=utf-8')
    if (res.ok) {
      notifyToast(
        res.path
          ? tx(uiLang, `已保存全量备份至 ${res.path}`, `Backup saved to ${res.path}`)
          : tx(uiLang, '已导出全量学习档案', 'Full backup exported')
      )
    } else if (!res.cancelled) {
      notifyToast(tx(uiLang, `导出备份失败：${res.error || '请检查存储空间'}`, `Backup failed: ${res.error || 'storage error'}`))
    }
  }

  const handleImportJsonBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const raw = await file.text()
      const res = importFullBackupJson(raw)
      onDataImported()
      notifyToast(
        tx(
          uiLang,
          `已恢复档案：${res.highlights} 条批注、${res.bookmarks} 个书签、${res.booksProgress} 册进度`,
          `Restored: ${res.highlights} notes, ${res.bookmarks} bookmarks, ${res.booksProgress} books`
        )
      )
    } catch (err: any) {
      notifyToast(err?.message || tx(uiLang, '导入失败：备份文件格式无效', 'Import failed: invalid backup file'))
    }
  }

  const handleExportNotesMd = async () => {
    triggerHaptic()
    if (highlights.length === 0) {
      notifyToast(tx(uiLang, '暂无可导出的划线批注', 'No highlights to export'))
      return
    }
    const lines: string[] = [
      '# 哲启明思阅读笔记与金句摘录',
      '',
      `> 导出时间：${new Date().toLocaleString()} · 共 ${highlights.length} 条摘录，${bookmarks.length} 个书签`,
      '',
    ]
    for (const h of highlights) {
      lines.push(`## 《${h.bookTitle}》· ${h.chapterTitle}`)
      lines.push(`> ${h.text.replace(/\n/g, '\n> ')}`)
      if (h.note) lines.push(`- **批注**：${h.note}`)
      lines.push('')
    }
    const fileName = `哲启明思哲学笔记_${new Date().toISOString().slice(0, 10)}.md`
    const res = await exportTextFile(lines.join('\n'), fileName, 'text/markdown;charset=utf-8')
    if (res.ok) {
      notifyToast(
        res.path
          ? tx(uiLang, `已保存笔记至 ${res.path}`, `Notes saved to ${res.path}`)
          : tx(uiLang, '已导出 Markdown 笔记', 'Markdown notes exported')
      )
    } else if (!res.cancelled) {
      notifyToast(tx(uiLang, `导出笔记失败：${res.error || '请检查存储空间'}`, `Export failed: ${res.error || 'storage error'}`))
    }
  }

  const renderSubPage = (title: string, children: React.ReactNode) => (
    <div className="h-full flex flex-col overflow-hidden animate-backdrop-in">
      <header
        className="shrink-0 px-4 md:px-8 py-2.5 border-b"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
      >
        <div className="max-w-3xl mx-auto flex items-center gap-2.5">
          <button
            onClick={() => {
              triggerHaptic()
              setSubPage('none')
            }}
            className="w-8 h-8 -ml-1 rounded-full flex items-center justify-center active:scale-90"
            aria-label={tx(uiLang, '返回设置', 'Back to Settings')}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="font-serif font-bold text-base">{title}</h1>
        </div>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 md:px-8 pt-4 pb-28 md:pb-36">
        <div className="max-w-3xl mx-auto space-y-3">{children}</div>
      </div>
    </div>
  )

  if (subPage === 'handbook') {
    return renderSubPage(
      tx(uiLang, '书库使用手册', 'User Handbook'),
      HANDBOOK_SECTIONS.map((sec) => (
        <section
          key={sec.titleZh}
          className="rounded-2xl border p-4 space-y-2.5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
        >
          <h2 className="font-serif font-bold text-sm" style={{ color: 'var(--accent)' }}>
            {tx(uiLang, sec.titleZh, sec.titleEn)}
          </h2>
          <ul className="space-y-2 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {(uiLang === 'en' ? sec.itemsEn : sec.itemsZh).map((line, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ backgroundColor: 'var(--accent)' }} />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </section>
      ))
    )
  }

  if (subPage === 'changelog') {
    return renderSubPage(
      tx(uiLang, '更新目录', 'Changelog'),
      CHANGELOG_LIST.map((entry) => (
        <section
          key={entry.version}
          className="rounded-2xl border p-4 space-y-2.5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-sm">{entry.version}</span>
              {entry.tagZh && (
                <span
                  className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {tx(uiLang, entry.tagZh, entry.tagEn || entry.tagZh)}
                </span>
              )}
            </div>
            <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
              {entry.date}
            </span>
          </div>
          <ul className="space-y-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {(uiLang === 'en' ? entry.highlightsEn : entry.highlightsZh).map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1 text-[10px]" style={{ color: 'var(--accent)' }}>
                  •
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>
      ))
    )
  }

  if (subPage === 'licenses') {
    return renderSubPage(
      tx(uiLang, '开源许可', 'Open-Source Licenses'),
      <>
        {OPEN_SOURCE_LICENSES.map((item) => (
          <section
            key={item.name}
            className="rounded-2xl border p-4 space-y-1.5"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-serif font-bold text-sm">{item.name}</span>
              <span
                className="text-[10px] font-mono px-2 py-0.5 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                {item.license}
              </span>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {tx(uiLang, item.descZh, item.descEn)}
            </p>
          </section>
        ))}
      </>
    )
  }

  const currentThemeObj = APP_THEMES.find((t) => t.id === settings.theme) || APP_THEMES[0]
  const transEngineObj = TRANSLATION_ENGINE_LABELS[translationSettings.activeEngine]

  return (
    <div className="h-full overflow-y-auto overscroll-contain px-4 md:px-8 pt-3 md:pt-5 pb-28 md:pb-36">
      <div className="max-w-3xl mx-auto space-y-5">
        <header>
          <p className="hidden sm:block text-[11px] font-mono tracking-[0.2em] uppercase" style={{ color: 'var(--accent)' }}>
            PREFERENCES & SYSTEM
          </p>
          <h1 className="text-lg sm:text-2xl font-serif font-bold mt-0.5">{tx(uiLang, '设置', 'Settings')}</h1>
        </header>

        {/* 1. 外观与阅读习惯 */}
        <section className="space-y-2">
          <div className="text-xs font-medium px-1" style={{ color: 'var(--text-muted)' }}>
            {tx(uiLang, '外观与阅读', 'Appearance & Reading')}
          </div>
          <div
            className="rounded-2xl border p-4 space-y-4"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <Palette className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                  <span>{tx(uiLang, '阅读纸张主题', 'Reading Paper Theme')}</span>
                </span>
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {themeFullLabel(currentThemeObj.id, currentThemeObj.name)}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {APP_THEMES.map((t) => {
                  const active = settings.theme === t.id
                  return (
                    <button
                      key={t.id}
                      onClick={() => {
                        triggerHaptic()
                        onUpdateSettings({ theme: t.id })
                      }}
                      className="relative flex flex-col items-center gap-1 py-2 px-1 rounded-xl border text-[11px] font-medium transition-transform active:scale-95"
                      style={{
                        backgroundColor: t.swatch,
                        color: t.ink,
                        borderColor: active ? t.accent : 'var(--border-strong)',
                        boxShadow: active ? `0 0 0 2px ${t.accent}` : 'none',
                      }}
                    >
                      {active && (
                        <span
                          className="absolute -top-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center text-white shadow-sm"
                          style={{ backgroundColor: t.accent }}
                        >
                          <Check className="w-2.5 h-2.5" strokeWidth={3} />
                        </span>
                      )}
                      <span className="font-serif text-[15px] font-bold leading-none">{uiLang === 'en' ? 'Aa' : '永'}</span>
                      <span className="text-[10px]">{themeShortLabel(t.id, t.shortName)}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="pt-3 border-t flex items-center justify-between gap-3" style={{ borderColor: 'var(--border)' }}>
              <div>
                <div className="text-xs font-semibold">{tx(uiLang, '翻页阅读方式', 'Reading Mode')}</div>
                <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  {tx(uiLang, '上下滚动或仿真左右翻页', 'Continuous vertical scroll or horizontal pages')}
                </div>
              </div>
              <div
                className="inline-flex rounded-xl border p-0.5 text-[11px] shrink-0"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
              >
                {(
                  [
                    ['scroll', tx(uiLang, '上下滚动', 'Scroll')],
                    ['page', tx(uiLang, '左右分页', 'Paged')],
                  ] as const
                ).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    onClick={() => {
                      triggerHaptic()
                      onUpdateSettings({ readMode: mode })
                    }}
                    className="px-2.5 py-1 rounded-lg font-medium transition-colors"
                    style={
                      settings.readMode === mode
                        ? { backgroundColor: 'var(--accent)', color: '#fff' }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {isDesktop ? (
              <div className="pt-3 border-t flex items-center justify-between gap-3" style={{ borderColor: 'var(--border)' }}>
                <div>
                  <div className="text-xs font-semibold">{tx(uiLang, '宽屏常驻目录侧栏', 'Dock TOC Sidebar on Wide Screen')}</div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {tx(uiLang, '在宽屏窗口阅读时自动固定展示章节目录', 'Keep chapter outline docked in wide windows')}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.dockTocOnWide}
                  onClick={() => {
                    onUpdateSettings({ dockTocOnWide: !settings.dockTocOnWide })
                  }}
                  className="w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center"
                  style={{ backgroundColor: settings.dockTocOnWide ? 'var(--accent)' : 'var(--border-strong)' }}
                >
                  <span
                    className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      settings.dockTocOnWide ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            ) : (
              <>
                <div className="pt-3 border-t flex items-center justify-between gap-3" style={{ borderColor: 'var(--border)' }}>
                  <div>
                    <div className="text-xs font-semibold">{tx(uiLang, '阅读时保持屏幕常亮', 'Keep Screen Awake')}</div>
                    <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {tx(uiLang, '深度精读时防止自动熄屏', 'Prevent auto-sleep while reading')}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.keepScreenOn}
                    onClick={() => {
                      triggerHaptic()
                      onUpdateSettings({ keepScreenOn: !settings.keepScreenOn })
                    }}
                    className="w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center"
                    style={{ backgroundColor: settings.keepScreenOn ? 'var(--accent)' : 'var(--border-strong)' }}
                  >
                    <span
                      className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        settings.keepScreenOn ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="pt-3 border-t flex items-center justify-between gap-3" style={{ borderColor: 'var(--border)' }}>
                  <div>
                    <div className="text-xs font-semibold">{tx(uiLang, '音量键翻页', 'Volume Key Page Turn')}</div>
                    <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {tx(uiLang, '在阅读页按手机音量上下键快速翻页', 'Use hardware volume keys to turn pages')}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.volumeKeyTurn}
                    onClick={() => {
                      triggerHaptic()
                      onUpdateSettings({ volumeKeyTurn: !settings.volumeKeyTurn })
                    }}
                    className="w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center"
                    style={{ backgroundColor: settings.volumeKeyTurn ? 'var(--accent)' : 'var(--border-strong)' }}
                  >
                    <span
                      className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        settings.volumeKeyTurn ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </>
            )}

            <div className="pt-3 border-t flex items-center justify-between gap-3" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                <div>
                  <div className="text-xs font-semibold">{tx(uiLang, '重置阅读排版参数', 'Reset Typography')}</div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {tx(
                      uiLang,
                      `当前 ${settings.fontSize}px · 行距 ${settings.lineHeight}`,
                      `Current ${settings.fontSize}px · Line height ${settings.lineHeight}`
                    )}
                  </div>
                </div>
              </div>
              <button
                onClick={() => {
                  triggerHaptic()
                  onResetSettings()
                  notifyToast(tx(uiLang, '已恢复默认阅读排版设置', 'Typography reset to defaults'))
                }}
                className="px-3 py-1.5 rounded-xl border text-xs font-medium active:scale-95"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
              >
                {tx(uiLang, '恢复默认', 'Reset')}
              </button>
            </div>
          </div>
        </section>

        {/* 2. 界面语言（中文 / English，切换立即生效） */}
        <section className="space-y-2">
          <div className="text-xs font-medium px-1" style={{ color: 'var(--text-muted)' }}>
            {tx(uiLang, '界面语言', 'Interface Language')}
          </div>
          <div
            className="rounded-2xl border p-4 space-y-3"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
          >
            <div>
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Globe className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <span>{tx(uiLang, '软件操作语言', 'App Display Language')}</span>
              </div>
              <div className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                {tx(uiLang, '切换后立即生效，无需重启。', 'Takes effect immediately, no restart required.')}
              </div>
            </div>
            <div
              className="grid grid-cols-2 rounded-2xl border p-1 gap-1"
              style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-strong)' }}
            >
              {(
                [
                  { id: 'zh' as const, label: '中文' },
                  { id: 'en' as const, label: 'English' },
                ] as const
              ).map((opt) => {
                const active = uiLang === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic()
                      setUiLang(opt.id)
                      notifyToast(opt.id === 'en' ? 'Switched to English' : '已切换为中文界面')
                    }}
                    className="py-2 rounded-xl text-xs font-semibold transition-all active:scale-[0.98]"
                    style={
                      active
                        ? { backgroundColor: 'var(--accent)', color: '#fff', boxShadow: '0 2px 6px rgba(0,0,0,0.12)' }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>
        </section>

        {/* 3. AI 与双语翻译 */}
        <section className="space-y-2">
          <div className="text-xs font-medium px-1" style={{ color: 'var(--text-muted)' }}>
            {tx(uiLang, 'AI 与翻译服务', 'AI & Translation')}
          </div>
          <div
            className="rounded-2xl border divide-y overflow-hidden"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
          >
            <button
              onClick={() => {
                triggerHaptic()
                onOpenAiSettings()
              }}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:opacity-80"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{tx(uiLang, 'AI 导师模型与接口配置', 'AI Tutor Model & API')}</div>
                  <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {aiSettings.model} · {aiSettings.apiKey ? tx(uiLang, '已配置密钥', 'API Key set') : tx(uiLang, '未配置密钥', 'No API Key')}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 shrink-0 opacity-50" />
            </button>

            <button
              onClick={() => {
                triggerHaptic()
                onOpenTranslationSettings()
              }}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:opacity-80"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Languages className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{tx(uiLang, '双语翻译引擎设置', 'Translation Engine')}</div>
                  <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {tx(uiLang, '当前：', 'Active: ')}
                    {transEngineObj ? tx(uiLang, transEngineObj.zh, transEngineObj.en) : translationSettings.activeEngine}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 shrink-0 opacity-50" />
            </button>
          </div>
        </section>

        {/* 4. 电台与离线缓存 */}
        <section className="space-y-2">
          <div className="text-xs font-medium px-1" style={{ color: 'var(--text-muted)' }}>
            {tx(uiLang, '电台与存储缓存', 'Radio & Storage')}
          </div>
          <div
            className="rounded-2xl border divide-y overflow-hidden"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
          >
            <button
              onClick={() => {
                triggerHaptic()
                onOpenRadioTab()
              }}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:opacity-80"
              style={{ borderColor: 'var(--border)' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Headphones className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{tx(uiLang, '神经网络电台与发音人', 'Neural Radio & Voices')}</div>
                  <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {radioSettings.voice} · {radioSettings.rate.toFixed(1)}x
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 shrink-0 opacity-50" />
            </button>

            <div className="px-4 py-3.5 flex items-center justify-between gap-3" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-center gap-3 min-w-0">
                <Trash2 className="w-4 h-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{tx(uiLang, '离线语音缓存', 'Offline Audio Cache')}</div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {tx(
                      uiLang,
                      `已缓存 ${cacheStats.fileCount} 段音频 · ${formatBytes(cacheStats.totalBytes)}`,
                      `${cacheStats.fileCount} clips · ${formatBytes(cacheStats.totalBytes)}`
                    )}
                  </div>
                </div>
              </div>
              <button
                onClick={handleClearTtsCache}
                disabled={clearingCache || (cacheStats.fileCount === 0 && cacheStats.totalBytes === 0)}
                className="px-3 py-1.5 rounded-xl border text-xs font-medium disabled:opacity-40 active:scale-95 shrink-0"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
              >
                {clearingCache ? tx(uiLang, '清理中…', 'Clearing…') : tx(uiLang, '清理缓存', 'Clear')}
              </button>
            </div>
          </div>
        </section>

        {/* 5. 数据备份与书库 */}
        <section className="space-y-2">
          <div className="text-xs font-medium px-1" style={{ color: 'var(--text-muted)' }}>
            {tx(uiLang, '数据备份与书库', 'Backup & Library')}
          </div>
          <div
            className="rounded-2xl border p-3.5 space-y-2.5"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
          >
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={handleExportJsonBackup}
                className="py-2.5 px-2 rounded-xl border text-xs font-medium flex flex-col items-center gap-1 active:scale-95"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-strong)', color: 'var(--accent)' }}
              >
                <HardDriveDownload className="w-4 h-4" />
                <span>{tx(uiLang, '导出备份', 'Backup')}</span>
              </button>
              <button
                onClick={() => {
                  triggerHaptic()
                  backupInputRef.current?.click()
                }}
                className="py-2.5 px-2 rounded-xl border text-xs font-medium flex flex-col items-center gap-1 active:scale-95"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-strong)' }}
              >
                <HardDriveUpload className="w-4 h-4" />
                <span>{tx(uiLang, '导入恢复', 'Restore')}</span>
              </button>
              <button
                onClick={handleExportNotesMd}
                className="py-2.5 px-2 rounded-xl border text-xs font-medium flex flex-col items-center gap-1 active:scale-95"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-strong)' }}
              >
                <Download className="w-4 h-4" />
                <span>{tx(uiLang, '导出笔记', 'Export MD')}</span>
              </button>
            </div>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJsonBackup}
              className="hidden"
            />
            {removedBuiltInCount > 0 && (
              <div
                className="pt-2.5 border-t flex items-center justify-between gap-2"
                style={{ borderColor: 'var(--border)' }}
              >
                <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {tx(uiLang, `已从书架移除 ${removedBuiltInCount} 部内置典籍`, `${removedBuiltInCount} built-in books removed`)}
                </span>
                <button
                  onClick={() => {
                    triggerHaptic()
                    restoreAllRemovedBuiltInBooks()
                    onLibraryChanged()
                    notifyToast(tx(uiLang, '已恢复全部已移除内置典籍', 'All removed books restored'))
                  }}
                  className="px-2.5 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1 active:scale-95"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--accent)' }}
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{tx(uiLang, '一键恢复', 'Restore All')}</span>
                </button>
              </div>
            )}
          </div>
        </section>

        {/* 6. 帮助手册 */}
        <section className="space-y-2">
          <div className="text-xs font-medium px-1" style={{ color: 'var(--text-muted)' }}>
            {tx(uiLang, '帮助手册', 'Help & Guide')}
          </div>
          <button
            onClick={() => {
              triggerHaptic()
              setSubPage('handbook')
            }}
            className="w-full rounded-2xl border px-4 py-3.5 flex items-center justify-between gap-3 text-left active:scale-[0.99] transition-transform"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
          >
            <div className="flex items-center gap-3">
              <HelpCircle className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
              <span className="text-[13.5px] font-medium">{tx(uiLang, '书库使用手册', 'Library User Handbook')}</span>
            </div>
            <ChevronRight className="w-4 h-4 shrink-0 opacity-50" />
          </button>
        </section>

        {/* 7. 关于（版本、更新、诊断、开源许可、源代码、问题反馈） */}
        <section className="space-y-2">
          <div className="text-xs font-medium px-1" style={{ color: 'var(--text-muted)' }}>
            {tx(uiLang, '关于', 'About')}
          </div>
          <div
            className="rounded-2xl border overflow-hidden"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
          >
            <div className="p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center font-serif font-bold text-lg shadow-sm border border-white/25 shrink-0"
                    style={{
                      background: 'linear-gradient(145deg, #26805E, #144B37)',
                      color: '#FFFFFF',
                    }}
                  >
                    哲
                  </div>
                  <div className="min-w-0">
                    <div className="font-serif font-bold text-[15px] leading-tight truncate">
                      {tx(uiLang, '哲启明思', 'Lumen Philosophy')}
                    </div>
                    <div className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                      {tx(uiLang, `版本 v${APP_VERSION_SEMVER}`, `Version v${APP_VERSION_SEMVER}`)}
                      {IS_647_EDITION ? tx(uiLang, ' · 647定制版', ' · 647 Edition') : ''}
                    </div>
                  </div>
                </div>

                <button
                  onClick={handleCheckUpdate}
                  disabled={checkingUpdate}
                  className="px-3.5 py-2 rounded-full border text-xs font-medium flex items-center gap-1.5 shrink-0 active:scale-95 transition-transform disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--bg)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text)',
                  }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  <span>{tx(uiLang, '检查更新', 'Check Update')}</span>
                </button>
              </div>

              <div
                className="text-xs pt-2.5 border-t leading-relaxed"
                style={{
                  borderColor: 'var(--border)',
                  color: updateState === 'newer' ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {updateStatusText}
              </div>

              <button
                onClick={handleExportDiagnostics}
                disabled={exportingDiag}
                className="w-full py-2.5 px-4 rounded-2xl text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                <Bug className="w-4 h-4 shrink-0" />
                <span>
                  {exportingDiag
                    ? tx(uiLang, '正在生成诊断日志…', 'Generating diagnostics…')
                    : tx(uiLang, '导出启动诊断', 'Export Startup Diagnostics')}
                </span>
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => {
                    triggerHaptic()
                    setSubPage('changelog')
                  }}
                  className="py-2.5 px-3 rounded-2xl border text-xs font-medium flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
                  style={{
                    backgroundColor: 'var(--bg)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text)',
                  }}
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span>{tx(uiLang, '更新目录', 'Changelog')}</span>
                </button>

                <button
                  onClick={() => {
                    triggerHaptic()
                    openExternalUrl(GITHUB_REPO_URL)
                  }}
                  className="py-2.5 px-3 rounded-2xl border text-xs font-medium flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
                  style={{
                    backgroundColor: 'var(--bg)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text)',
                  }}
                >
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                  <span>GitHub</span>
                </button>
              </div>
            </div>

            {/* 开源许可 / 源代码 / 问题反馈 */}
            <div className="border-t divide-y" style={{ borderColor: 'var(--border)' }}>
              <button
                onClick={() => {
                  triggerHaptic()
                  setSubPage('licenses')
                }}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:opacity-80"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <Scale className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">{tx(uiLang, '开源许可', 'Open-Source Licenses')}</div>
                    <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {tx(uiLang, 'GPL-3.0 与第三方组件许可', 'GPL-3.0 & third-party licenses')}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 shrink-0 opacity-50" />
              </button>

              <button
                onClick={() => {
                  triggerHaptic()
                  openExternalUrl(GITHUB_REPO_URL)
                }}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:opacity-80"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <Code2 className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">{tx(uiLang, '源代码', 'Source Code')}</div>
                    <div className="text-[11px] font-mono truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      github.com/dadafeiGeorge/zheqimingsi
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 shrink-0 opacity-50" />
              </button>

              <button
                onClick={() => {
                  triggerHaptic()
                  openExternalUrl(GITHUB_ISSUES_URL)
                }}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:opacity-80"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <MessageSquare className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">{tx(uiLang, '问题反馈', 'Feedback & Issues')}</div>
                    <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      {tx(uiLang, '前往 GitHub Issues 提交', 'Report bugs or suggestions on GitHub Issues')}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 shrink-0 opacity-50" />
              </button>
            </div>

            <div
              className="px-4 py-2.5 border-t flex items-center justify-between text-[11px]"
              style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
            >
              <span className="flex items-center gap-1">
                <BookOpen className="w-3 h-3" />
                {tx(uiLang, `馆藏 ${books.length} 部 · ${userCollections.length} 个书单`, `${books.length} books · ${userCollections.length} lists`)}
              </span>
              <span className="font-mono">{APP_BUILD_DATE}</span>
            </div>
          </div>
        </section>

        {/* 8. 支持作者（前往作者主页 + 去 GitHub 点个 Star） */}
        <section
          className="rounded-2xl border p-4 space-y-3.5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-start gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-white shadow-sm"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <HeartHandshake className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-serif font-bold text-[15px]">{tx(uiLang, '支持作者', 'Support the Author')}</div>
              <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {tx(
                  uiLang,
                  '如果这个项目对你有帮助，欢迎关注启明子主页或在 GitHub 点个 Star 支持开源',
                  'If this project helps your study, visit the author homepage or star us on GitHub'
                )}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <button
              onClick={() => {
                triggerHaptic()
                openExternalUrl(AUTHOR_HOMEPAGE_URL)
              }}
              className="w-full py-2.5 px-4 rounded-2xl text-xs font-semibold text-white flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-transform"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>{tx(uiLang, '前往作者主页', 'Visit Author Homepage')}</span>
            </button>

            <button
              onClick={() => {
                triggerHaptic()
                openExternalUrl(GITHUB_REPO_URL)
              }}
              className="w-full py-2.5 px-4 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
              style={{
                backgroundColor: 'var(--bg)',
                borderColor: 'var(--border-strong)',
                color: 'var(--accent)',
              }}
            >
              <Star className="w-4 h-4 shrink-0" />
              <span>{tx(uiLang, '去 GitHub 点个 Star', 'Star on GitHub')}</span>
            </button>
          </div>
        </section>

        {/* 9. 底部免责与开源合规声明 */}
        <footer className="pt-1 pb-3 px-2 text-center space-y-1.5">
          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            {tx(
              uiLang,
              '仅限个人学习研究使用，请遵守相关法律法规',
              'For personal study and research only. Please comply with applicable laws.'
            )}
          </p>
          <p
            className="text-[11px] font-medium leading-relaxed"
            style={{ color: 'var(--text-secondary)' }}
          >
            {tx(
              uiLang,
              '本项目严禁用于商业用途，本项目完全开源免费，使用该项目赚取非法收入者法律后果自负！！！',
              'Commercial use is strictly prohibited. This project is completely free & open-source; anyone using it for illegal profit bears full legal responsibility.'
            )}
          </p>
        </footer>
      </div>
    </div>
  )
}

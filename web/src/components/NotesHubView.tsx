import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Bookmark,
  ChevronRight,
  Clock,
  CloudDownload,
  CloudUpload,
  Download,
  HardDriveDownload,
  HardDriveUpload,
  Headphones,
  Heart,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import type {
  BookCatalogItem,
  BookmarkItem,
  HighlightColor,
  HighlightItem,
  ReadingProgress,
  StudyStats,
} from '../types'
import { BookCover } from './BookCover'
import { QuoteCardModal } from './QuoteCardModal'
import { exportTextFile, notifyToast, registerBackHandler, triggerHaptic } from '../services/platform'
import { exportFullBackupJson, importFullBackupJson, loadAllRadioBookProgress } from '../services/storage'
import { tx, useUiLang } from '../services/i18n'
import { APP_VERSION_FULL } from '../version'

type NotesDetailView = null | 'readTime' | 'listenTime' | 'booksOpened' | 'highlights' | 'weeklyTrend'

const HIGHLIGHT_COLORS: Array<{ id: HighlightColor | 'all'; label: string; dot?: string }> = [
  { id: 'all', label: '全部' },
  { id: 'sky', label: '天青', dot: '#38bdf8' },
  { id: 'rose', label: '玫瑰', dot: '#fb7185' },
  { id: 'emerald', label: '青翠', dot: '#34d399' },
  { id: 'indigo', label: '靛蓝', dot: '#818cf8' },
  { id: 'amber', label: '琥珀', dot: '#fbbf24' },
]

const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六']

interface NotesHubViewProps {
  books: BookCatalogItem[]
  progressMap: Record<string, ReadingProgress>
  favorites: string[]
  highlights: HighlightItem[]
  bookmarks: BookmarkItem[]
  stats: StudyStats
  onDeleteHighlight: (id: string) => void
  onDeleteBookmark: (id: string) => void
  onJumpTo: (bookId: string, chapterIndex: number, blockIndex: number) => void
  onPlayBookRadio: (bookId: string, chapterIndex?: number) => void
  onDataImported: () => void
  cloudBackupEnabled?: boolean
  onCloudBackupUpload?: (json: string) => Promise<{ fileName: string; sizeBytes: number }>
  onCloudBackupRestore?: () => Promise<string>
  onCloudNotesUpload?: (md: string) => Promise<{ fileName: string }>
}

export const NotesHubView: React.FC<NotesHubViewProps> = ({
  books,
  progressMap,
  favorites,
  highlights,
  bookmarks,
  stats,
  onDeleteHighlight,
  onDeleteBookmark,
  onJumpTo,
  onPlayBookRadio,
  onDataImported,
  cloudBackupEnabled = false,
  onCloudBackupUpload,
  onCloudBackupRestore,
  onCloudNotesUpload,
}) => {
  const [uiLang] = useUiLang()
  const [cloudAction, setCloudAction] = useState<'idle' | 'backup' | 'restore' | 'notes'>('idle')
  const [subTab, setSubTab] = useState<'highlights' | 'bookmarks'>('highlights')
  const [detailView, setDetailView] = useState<NotesDetailView>(null)
  const [trendRange, setTrendRange] = useState<7 | 14>(7)
  const [hlSearch, setHlSearch] = useState('')
  const [hlColorFilter, setHlColorFilter] = useState<HighlightColor | 'all'>('all')
  const [quoteItem, setQuoteItem] = useState<HighlightItem | null>(null)
  const backupInputRef = useRef<HTMLInputElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!detailView) return
    return registerBackHandler(40, () => {
      setDetailView(null)
      return true
    })
  }, [detailView])

  const openDetail = (next: Exclude<NotesDetailView, null>) => {
    triggerHaptic()
    setDetailView(next)
    scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' })
  }

  const closeDetail = () => {
    triggerHaptic()
    setDetailView(null)
  }

  const bookMap = useMemo(() => new Map(books.map((b) => [b.id, b])), [books])
  const favoriteSet = useMemo(() => new Set(favorites), [favorites])

  // 将同 groupId 的跨段落划线合并展示为一条完整摘录
  const displayHighlights = useMemo(() => {
    const seen = new Set<string>()
    const out: HighlightItem[] = []
    for (const h of highlights) {
      if (h.groupId) {
        if (seen.has(h.groupId)) continue
        seen.add(h.groupId)
        const groupParts = highlights
          .filter((x) => x.groupId === h.groupId)
          .sort((a, b) => a.blockIndex - b.blockIndex)
        const head = groupParts[0]
        const noteText = groupParts.find((x) => x.note)?.note || head.note
        out.push({
          ...head,
          text: groupParts.map((x) => x.text).join('\n'),
          note: noteText,
        })
      } else {
        out.push(h)
      }
    }
    return out
  }, [highlights])

  const filteredDetailHighlights = useMemo(() => {
    const q = hlSearch.trim().toLowerCase()
    return displayHighlights.filter((h) => {
      if (hlColorFilter !== 'all' && h.color !== hlColorFilter) return false
      if (!q) return true
      return (
        h.text.toLowerCase().includes(q) ||
        (h.note && h.note.toLowerCase().includes(q)) ||
        h.bookTitle.toLowerCase().includes(q) ||
        h.chapterTitle.toLowerCase().includes(q)
      )
    })
  }, [displayHighlights, hlSearch, hlColorFilter])

  const formatDuration = (secs: number) => {
    const mins = Math.round(secs / 60)
    if (mins < 60) return `${mins} 分钟`
    return `${(mins / 60).toFixed(1)} 小时`
  }

  const formatDateTime = (ts?: number) => {
    if (!ts) return '—'
    const d = new Date(ts)
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`
  }

  const buildDaysSeries = (count: number) => {
    const days: Array<{ key: string; label: string; weekday: string; readMin: number; listenMin: number }> = []
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000)
      const key = d.toISOString().slice(0, 10)
      const rec = stats.dailyMap[key] || { read: 0, listen: 0 }
      days.push({
        key,
        label: key.slice(5),
        weekday: `周${WEEKDAYS_ZH[d.getDay()]}`,
        readMin: Math.round(rec.read / 60),
        listenMin: Math.round(rec.listen / 60),
      })
    }
    return days
  }

  const last7Days = useMemo(() => buildDaysSeries(7), [stats])
  const trendDays = useMemo(() => buildDaysSeries(trendRange), [stats, trendRange])
  const maxDayMin = Math.max(10, ...last7Days.map((d) => d.readMin + d.listenMin))

  const todayKey = new Date().toISOString().slice(0, 10)
  const todayStats = stats.dailyMap[todayKey] || { read: 0, listen: 0 }

  // 涉猎典籍详细列表（合并 stats.booksOpened 与 progressMap，按最近阅读倒序）
  const openedBooksDetail = useMemo(() => {
    const idSet = new Set<string>([...stats.booksOpened, ...Object.keys(progressMap)])
    const list: Array<{ book: BookCatalogItem; progress?: ReadingProgress; pct: number }> = []
    for (const id of idSet) {
      const b = bookMap.get(id)
      if (!b) continue
      const prog = progressMap[id]
      const pct = prog
        ? Math.min(100, Math.max(1, Math.round(((prog.chapterIndex + 1) / Math.max(1, b.chapterCount)) * 100)))
        : 0
      list.push({ book: b, progress: prog, pct })
    }
    list.sort((a, b) => (b.progress?.updatedAt || 0) - (a.progress?.updatedAt || 0))
    return list
  }, [stats.booksOpened, progressMap, bookMap])

  // 最近电台听书记录
  const radioHistoryList = useMemo(() => {
    const map = loadAllRadioBookProgress()
    return Object.values(map)
      .filter((cp) => cp && cp.bookId)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
  }, [stats.totalListenSeconds, detailView])

  const buildMarkdownContent = () => {
    const lines: string[] = [
      '# 哲启明思阅读笔记与金句摘录',
      '',
      `> 导出时间：${new Date().toLocaleString()} · 共 ${displayHighlights.length} 条摘录，${bookmarks.length} 个书签`,
      '',
    ]
    for (const h of displayHighlights) {
      lines.push(`## 《${h.bookTitle}》· ${h.chapterTitle}`)
      lines.push(`> ${h.text.replace(/\n/g, '\n> ')}`)
      if (h.note) lines.push(`- **批注**：${h.note}`)
      lines.push('')
    }
    return lines.join('\n')
  }

  const handleExportMarkdown = async () => {
    const md = buildMarkdownContent()
    const fileName = `哲启明思哲学笔记_${new Date().toISOString().slice(0, 10)}.md`
    const res = await exportTextFile(md, fileName, 'text/markdown;charset=utf-8')
    if (res.ok) {
      notifyToast(res.path ? `已保存笔记至 ${res.path}` : '已导出 Markdown 笔记文件')
    } else if (!res.cancelled) {
      notifyToast(`导出笔记失败：${res.error || '请检查存储空间'}`)
    }
  }

  const handleCloudUploadNotes = async () => {
    if (!onCloudNotesUpload || displayHighlights.length === 0) return
    triggerHaptic()
    setCloudAction('notes')
    try {
      const res = await onCloudNotesUpload(buildMarkdownContent())
      notifyToast(`已同步笔记至 WebDAV（${res.fileName}）`)
    } catch (err: any) {
      notifyToast(err?.message || '上传笔记至 WebDAV 失败')
    } finally {
      setCloudAction('idle')
    }
  }

  const handleCloudBackup = async () => {
    if (!onCloudBackupUpload) return
    triggerHaptic()
    setCloudAction('backup')
    try {
      const json = exportFullBackupJson({ includeSecrets: false })
      const res = await onCloudBackupUpload(json)
      notifyToast(`已上传全量档案至 WebDAV（${res.fileName}，不含敏感密钥）`)
    } catch (err: any) {
      notifyToast(err?.message || '上传云端备份失败')
    } finally {
      setCloudAction('idle')
    }
  }

  const handleCloudRestore = async () => {
    if (!onCloudBackupRestore) return
    triggerHaptic()
    setCloudAction('restore')
    try {
      const raw = await onCloudBackupRestore()
      const res = importFullBackupJson(raw)
      onDataImported()
      notifyToast(`已从 WebDAV 合并恢复：${res.highlights} 条批注、${res.bookmarks} 个书签、${res.booksProgress} 册进度`)
    } catch (err: any) {
      notifyToast(err?.message || '从 WebDAV 恢复失败')
    } finally {
      setCloudAction('idle')
    }
  }

  const handleExportJsonBackup = async () => {
    const json = exportFullBackupJson()
    const fileName = `哲启明思学习档案备份_${new Date().toISOString().slice(0, 10)}.json`
    const res = await exportTextFile(json, fileName, 'application/json;charset=utf-8')
    if (res.ok) {
      notifyToast(
        res.path
          ? `已保存全量备份至 ${res.path}`
          : '已导出全量学习档案（进度·划线·批注·书签·设置）'
      )
    } else if (!res.cancelled) {
      notifyToast(`导出备份失败：${res.error || '请检查存储空间'}`)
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
        `已智能合并恢复档案：共 ${res.highlights} 条批注、${res.bookmarks} 个书签、${res.booksProgress} 册阅读进度`
      )
    } catch (err: any) {
      notifyToast(err?.message || '导入失败：备份文件格式无效')
    }
  }

  const renderDetailShell = (
    title: string,
    subtitle: string | undefined,
    content: React.ReactNode,
    rightNode?: React.ReactNode,
    extraOverlay?: React.ReactNode
  ) => (
    <div className="h-full flex flex-col overflow-hidden animate-backdrop-in">
      <header
        className="shrink-0 px-3.5 md:px-8 pt-[calc(0.625rem+env(safe-area-inset-top,0px))] pb-2.5 border-b"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
      >
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={closeDetail}
              className="w-8 h-8 -ml-1 rounded-full flex items-center justify-center active:scale-90 shrink-0"
              aria-label="返回笔记概览"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-serif font-bold text-base truncate">{title}</h1>
              {subtitle && (
                <p className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {rightNode}
        </div>
      </header>
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 md:px-8 pt-4 pb-28 md:pb-36">
        <div className="max-w-4xl mx-auto space-y-4">{content}</div>
      </div>
      {extraOverlay}
    </div>
  )

  const renderHighlightCard = (h: HighlightItem) => (
    <div
      key={h.id}
      className="p-4 rounded-2xl border space-y-2.5"
      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
    >
      <p
        className={`font-serif text-sm leading-relaxed hl-${h.color} ${
          h.style === 'underline' ? 'hl-style-underline' : 'hl-style-highlight'
        } inline whitespace-pre-line`}
      >
        {h.text}
      </p>
      {h.note && (
        <div
          className="text-xs px-3 py-2 rounded-lg whitespace-pre-wrap leading-relaxed"
          style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
        >
          📝 {h.note}
        </div>
      )}
      <div
        className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-xs"
        style={{ borderColor: 'var(--border)' }}
      >
        {h.bookId === 'ai_philosophy_notes' ? (
          <span className="font-serif text-left" style={{ color: 'var(--accent)' }}>
            ✨ {h.bookTitle} · {h.chapterTitle}
          </span>
        ) : (
          <button
            onClick={() => onJumpTo(h.bookId, h.chapterIndex, h.blockIndex)}
            className="font-serif hover:underline text-left"
            style={{ color: 'var(--accent)' }}
          >
            《{h.bookTitle}》 · {h.chapterTitle}
          </button>
        )}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setQuoteItem(h)}
            className="px-2.5 py-1 rounded-lg border text-[11px] hover:opacity-80"
            style={{ borderColor: 'var(--border)' }}
          >
            生成卡片
          </button>
          <button
            onClick={() => onDeleteHighlight(h.id)}
            className="p-1.5 rounded-lg hover:text-red-500"
            style={{ color: 'var(--text-muted)' }}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  )

  /* ==================== 5 个统计卡片详情页 ==================== */
  if (detailView === 'readTime') {
    const readActiveDays = Object.values(stats.dailyMap).filter((v) => (v?.read || 0) > 0).length
    const weekReadMin = last7Days.reduce((s, d) => s + d.readMin, 0)
    const maxReadBar = Math.max(10, ...last7Days.map((d) => d.readMin))

    return renderDetailShell(
      '累计阅读详情',
      '书房深度精读时长与最近阅读记录',
      <>
        <section className="grid grid-cols-3 gap-2.5">
          {[
            { label: '累计阅读', value: formatDuration(stats.totalReadSeconds) },
            { label: '今日阅读', value: formatDuration(todayStats.read) },
            { label: '活跃天数', value: `${readActiveDays} 天` },
          ].map((c) => (
            <div
              key={c.label}
              className="p-3.5 rounded-2xl border"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
            >
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {c.label}
              </div>
              <div className="font-serif font-bold text-base sm:text-lg mt-1" style={{ color: 'var(--accent)' }}>
                {c.value}
              </div>
            </div>
          ))}
        </section>

        <section
          className="p-4 rounded-2xl border space-y-3"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">近 7 日每日阅读分钟</span>
            <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
              7日合计 {weekReadMin} 分钟
            </span>
          </div>
          <div className="grid grid-cols-7 gap-2 h-28 items-end">
            {last7Days.map((d) => {
              const h = d.readMin > 0 ? Math.max(10, Math.round((d.readMin / maxReadBar) * 100)) : 0
              return (
                <div key={d.key} className="flex flex-col items-center gap-1 h-full justify-end">
                  <span className="text-[10px] font-mono" style={{ color: d.readMin > 0 ? 'var(--accent)' : 'var(--text-muted)' }}>
                    {d.readMin > 0 ? d.readMin : ''}
                  </span>
                  <div className="w-full max-w-[28px] flex-1 flex flex-col justify-end">
                    {h > 0 ? (
                      <div className="w-full rounded-t-md" style={{ height: `${h}%`, backgroundColor: 'var(--accent)' }} />
                    ) : (
                      <div className="w-full h-1 rounded-full opacity-25" style={{ backgroundColor: 'var(--text-muted)' }} />
                    )}
                  </div>
                  <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                    {d.label}
                  </span>
                </div>
              )
            })}
          </div>
        </section>

        <section className="space-y-2.5">
          <h2 className="font-serif font-bold text-sm px-0.5">最近阅读典籍 ({openedBooksDetail.length})</h2>
          {openedBooksDetail.length === 0 ? (
            <div
              className="p-8 rounded-2xl border text-center text-xs"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
            >
              尚无阅读进度记录，去书馆展开一部典籍开始阅读吧
            </div>
          ) : (
            openedBooksDetail.map(({ book, progress, pct }) => (
              <div
                key={book.id}
                onClick={() => onJumpTo(book.id, progress?.chapterIndex ?? 0, progress?.blockIndex ?? 0)}
                className="p-3 rounded-2xl border flex items-center gap-3 cursor-pointer active:scale-[0.99] transition-transform"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
              >
                <BookCover
                  title={book.title}
                  author={book.author}
                  category={book.category}
                  palette={book.coverPalette}
                  monogram={book.monogram}
                  lang={book.lang === 'en' ? 'en' : 'zh'}
                  bilingual={book.bilingual}
                  size="xxs"
                  className="shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="font-serif font-bold text-sm truncate">{book.title}</div>
                  <div className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
                    {book.author} · {progress ? `第 ${progress.chapterIndex + 1}/${book.chapterCount} 章` : '刚翻开'}
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: 'var(--accent)' }} />
                    </div>
                    <span className="text-[10px] font-mono shrink-0" style={{ color: 'var(--accent)' }}>
                      {pct}%
                    </span>
                  </div>
                </div>
                <div className="text-[10px] font-mono shrink-0 text-right" style={{ color: 'var(--text-muted)' }}>
                  <div>{formatDateTime(progress?.updatedAt)}</div>
                  <span className="inline-block mt-1 font-medium" style={{ color: 'var(--accent)' }}>
                    续读 →
                  </span>
                </div>
              </div>
            ))
          )}
        </section>
      </>
    )
  }

  if (detailView === 'listenTime') {
    const listenActiveDays = Object.values(stats.dailyMap).filter((v) => (v?.listen || 0) > 0).length
    const weekListenMin = last7Days.reduce((s, d) => s + d.listenMin, 0)
    const maxListenBar = Math.max(10, ...last7Days.map((d) => d.listenMin))

    return renderDetailShell(
      '电台收听详情',
      '微软神经网络电台收听统计与断章续听记录',
      <>
        <section className="grid grid-cols-3 gap-2.5">
          {[
            { label: '累计收听', value: formatDuration(stats.totalListenSeconds) },
            { label: '今日收听', value: formatDuration(todayStats.listen) },
            { label: '收听天数', value: `${listenActiveDays} 天` },
          ].map((c) => (
            <div
              key={c.label}
              className="p-3.5 rounded-2xl border"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
            >
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {c.label}
              </div>
              <div className="font-serif font-bold text-base sm:text-lg mt-1" style={{ color: 'var(--gold)' }}>
                {c.value}
              </div>
            </div>
          ))}
        </section>

        <section
          className="p-4 rounded-2xl border space-y-3"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">近 7 日每日电台收听分钟</span>
            <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
              7日合计 {weekListenMin} 分钟
            </span>
          </div>
          <div className="grid grid-cols-7 gap-2 h-28 items-end">
            {last7Days.map((d) => {
              const h = d.listenMin > 0 ? Math.max(10, Math.round((d.listenMin / maxListenBar) * 100)) : 0
              return (
                <div key={d.key} className="flex flex-col items-center gap-1 h-full justify-end">
                  <span className="text-[10px] font-mono" style={{ color: d.listenMin > 0 ? 'var(--gold)' : 'var(--text-muted)' }}>
                    {d.listenMin > 0 ? d.listenMin : ''}
                  </span>
                  <div className="w-full max-w-[28px] flex-1 flex flex-col justify-end">
                    {h > 0 ? (
                      <div className="w-full rounded-t-md" style={{ height: `${h}%`, backgroundColor: 'var(--gold)' }} />
                    ) : (
                      <div className="w-full h-1 rounded-full opacity-25" style={{ backgroundColor: 'var(--text-muted)' }} />
                    )}
                  </div>
                  <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                    {d.label}
                  </span>
                </div>
              )
            })}
          </div>
        </section>

        <section className="space-y-2.5">
          <h2 className="font-serif font-bold text-sm px-0.5">电台听书断点记录 ({radioHistoryList.length})</h2>
          {radioHistoryList.length === 0 ? (
            <div
              className="p-8 rounded-2xl border text-center text-xs"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
            >
              尚无电台收听记录，前往底部「电台」即可开启神经网络听书
            </div>
          ) : (
            radioHistoryList.map((cp) => {
              const b = bookMap.get(cp.bookId)
              return (
                <div
                  key={cp.bookId}
                  className="p-3.5 rounded-2xl border space-y-2.5"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
                >
                  <div className="flex items-center gap-3">
                    {b && (
                      <BookCover
                        title={b.title}
                        author={b.author}
                        category={b.category}
                        palette={b.coverPalette}
                        monogram={b.monogram}
                        lang={b.lang === 'en' ? 'en' : 'zh'}
                        bilingual={b.bilingual}
                        size="xxs"
                        className="shrink-0"
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="font-serif font-bold text-sm truncate">{cp.bookTitle}</div>
                      <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--accent)' }}>
                        第 {cp.chapterIndex + 1} 章 · {cp.chapterTitle}
                      </div>
                      <div className="text-[10px] font-mono mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        最近收听：{formatDateTime(cp.updatedAt)}
                      </div>
                    </div>
                  </div>
                  {cp.currentText && (
                    <p className="text-xs line-clamp-2 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      “{cp.currentText}”
                    </p>
                  )}
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      onClick={() => onJumpTo(cp.bookId, cp.chapterIndex, cp.blockIndex || 0)}
                      className="px-3 py-1.5 rounded-xl border text-xs font-medium active:scale-95"
                      style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-strong)' }}
                    >
                      打开阅读
                    </button>
                    <button
                      onClick={() => onPlayBookRadio(cp.bookId, cp.chapterIndex)}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold text-white flex items-center gap-1 active:scale-95"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      <Headphones className="w-3.5 h-3.5" />
                      <span>电台续听</span>
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </section>
      </>
    )
  }

  if (detailView === 'booksOpened') {
    const coveragePct = books.length > 0 ? Math.round((openedBooksDetail.length / books.length) * 100) : 0
    return renderDetailShell(
      '涉猎典籍清单',
      `已翻阅 ${openedBooksDetail.length} 部 / 馆藏 ${books.length} 部`,
      <>
        <section className="grid grid-cols-3 gap-2.5">
          {[
            { label: '已涉猎典籍', value: `${openedBooksDetail.length} 部` },
            { label: '馆藏探索度', value: `${coveragePct}%` },
            { label: '已收藏典籍', value: `${favorites.length} 部` },
          ].map((c) => (
            <div
              key={c.label}
              className="p-3.5 rounded-2xl border"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
            >
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {c.label}
              </div>
              <div className="font-serif font-bold text-base sm:text-lg mt-1" style={{ color: 'var(--accent)' }}>
                {c.value}
              </div>
            </div>
          ))}
        </section>

        <section className="space-y-2.5">
          {openedBooksDetail.length === 0 ? (
            <div
              className="p-10 rounded-2xl border text-center text-xs"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
            >
              尚未涉猎任何典籍，在书馆中打开第一部原典即可点亮书房足迹
            </div>
          ) : (
            openedBooksDetail.map(({ book, progress, pct }) => (
              <div
                key={book.id}
                onClick={() => onJumpTo(book.id, progress?.chapterIndex ?? 0, progress?.blockIndex ?? 0)}
                className="p-3 rounded-2xl border flex items-center gap-3 cursor-pointer active:scale-[0.99] transition-transform"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
              >
                <BookCover
                  title={book.title}
                  author={book.author}
                  category={book.category}
                  palette={book.coverPalette}
                  monogram={book.monogram}
                  lang={book.lang === 'en' ? 'en' : 'zh'}
                  bilingual={book.bilingual}
                  size="xs"
                  className="shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="font-serif font-bold text-sm truncate">{book.title}</h3>
                    {favoriteSet.has(book.id) && (
                      <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500 shrink-0" />
                    )}
                  </div>
                  <div className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                    {book.author} · {book.category}
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: 'var(--accent)' }} />
                    </div>
                    <span className="text-[10px] font-mono shrink-0" style={{ color: 'var(--accent)' }}>
                      {progress ? `${pct}% · ${progress.chapterIndex + 1}/${book.chapterCount}章` : '已翻开'}
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 shrink-0 opacity-45" />
              </div>
            ))
          )}
        </section>
      </>
    )
  }

  if (detailView === 'highlights') {
    const notedCount = displayHighlights.filter((h) => Boolean(h.note?.trim())).length
    const distinctBookCount = new Set(displayHighlights.map((h) => h.bookId)).size

    return renderDetailShell(
      '金句批注详情',
      `${displayHighlights.length} 条摘录 · ${notedCount} 条含批注 · ${distinctBookCount} 部典籍`,
      <>
        <div className="space-y-2.5">
          <div
            className="flex items-center rounded-2xl border px-3.5 h-10"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
          >
            <Search className="w-4 h-4 shrink-0 mr-2" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={hlSearch}
              onChange={(e) => setHlSearch(e.target.value)}
              placeholder="检索金句正文、批注或书名…"
              className="w-full bg-transparent outline-none text-xs sm:text-sm"
              style={{ color: 'var(--text)' }}
            />
            {hlSearch && (
              <button onClick={() => setHlSearch('')} className="p-1">
                <X className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {HIGHLIGHT_COLORS.map((c) => {
              const active = hlColorFilter === c.id
              return (
                <button
                  key={c.id}
                  onClick={() => {
                    triggerHaptic()
                    setHlColorFilter(c.id)
                  }}
                  className="px-3 py-1 rounded-full text-xs border flex items-center gap-1.5 shrink-0 active:scale-95"
                  style={
                    active
                      ? { backgroundColor: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' }
                      : { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }
                  }
                >
                  {c.dot && <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.dot }} />}
                  <span>{c.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {filteredDetailHighlights.length === 0 ? (
          <div
            className="py-16 rounded-2xl border text-center px-6"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}
          >
            <Sparkles className="w-8 h-8 mx-auto opacity-30 mb-2" />
            <p className="font-serif text-sm">
              {displayHighlights.length === 0
                ? '尚无哲学摘录，在阅读器划词或电台摘录即可沉淀金句批注'
                : '没有符合筛选条件的金句批注'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">{filteredDetailHighlights.map(renderHighlightCard)}</div>
        )}
      </>,
      <button
        onClick={handleExportMarkdown}
        disabled={displayHighlights.length === 0}
        className="px-3 py-1.5 rounded-full border text-xs font-medium flex items-center gap-1 disabled:opacity-40 active:scale-95 shrink-0"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
      >
        <Download className="w-3.5 h-3.5" />
        <span>导出 MD</span>
      </button>,
      quoteItem ? (
        <QuoteCardModal
          text={quoteItem.text}
          bookTitle={quoteItem.bookTitle}
          author={quoteItem.author}
          chapterTitle={quoteItem.chapterTitle}
          onClose={() => setQuoteItem(null)}
        />
      ) : null
    )
  }

  if (detailView === 'weeklyTrend') {
    const maxTrend = Math.max(10, ...trendDays.map((d) => d.readMin + d.listenMin))
    const rangeReadTotal = trendDays.reduce((s, d) => s + d.readMin, 0)
    const rangeListenTotal = trendDays.reduce((s, d) => s + d.listenMin, 0)
    const rangeTotal = rangeReadTotal + rangeListenTotal

    return renderDetailShell(
      '学习时长趋势分布',
      `近 ${trendRange} 日累计 ${rangeTotal} 分钟`,
      <>
        <section className="grid grid-cols-3 gap-2.5">
          {[
            { label: `近${trendRange}日合计`, value: `${rangeTotal} 分钟`, color: 'var(--text)' },
            { label: '阅读时长', value: `${rangeReadTotal} 分钟`, color: 'var(--accent)' },
            { label: '电台收听', value: `${rangeListenTotal} 分钟`, color: 'var(--gold)' },
          ].map((c) => (
            <div
              key={c.label}
              className="p-3.5 rounded-2xl border"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
            >
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {c.label}
              </div>
              <div className="font-serif font-bold text-base mt-1" style={{ color: c.color }}>
                {c.value}
              </div>
            </div>
          ))}
        </section>

        <section
          className="p-4 rounded-2xl border space-y-3"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">每日堆叠趋势图</span>
            <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <span className="flex items-center gap-1">
                <i className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--accent)' }} /> 阅读
              </span>
              <span className="flex items-center gap-1">
                <i className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--gold)' }} /> 电台
              </span>
            </div>
          </div>

          <div
            className="grid gap-1.5 h-36 items-end"
            style={{ gridTemplateColumns: `repeat(${trendRange}, minmax(0, 1fr))` }}
          >
            {trendDays.map((d) => {
              const total = d.readMin + d.listenMin
              const rH = Math.round((d.readMin / maxTrend) * 100)
              const lH = Math.round((d.listenMin / maxTrend) * 100)
              return (
                <div key={d.key} className="flex flex-col items-center gap-1 h-full justify-end">
                  <span className="text-[9px] font-mono" style={{ color: total > 0 ? 'var(--text-secondary)' : 'transparent' }}>
                    {total}
                  </span>
                  <div className="w-full max-w-[26px] flex-1 flex flex-col justify-end gap-0.5">
                    {lH > 0 && (
                      <div className="w-full rounded-t" style={{ height: `${Math.max(8, lH)}%`, backgroundColor: 'var(--gold)' }} />
                    )}
                    {rH > 0 && (
                      <div className="w-full rounded-b" style={{ height: `${Math.max(8, rH)}%`, backgroundColor: 'var(--accent)' }} />
                    )}
                    {total === 0 && (
                      <div className="w-full h-1 rounded-full opacity-25" style={{ backgroundColor: 'var(--text-muted)' }} />
                    )}
                  </div>
                  <span className="text-[9.5px] font-mono" style={{ color: 'var(--text-muted)' }}>
                    {trendRange === 14 ? d.label.slice(3) : d.label}
                  </span>
                </div>
              )
            })}
          </div>
        </section>

        <section
          className="rounded-2xl border divide-y overflow-hidden"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
        >
          {[...trendDays].reverse().map((d) => {
            const total = d.readMin + d.listenMin
            return (
              <div
                key={d.key}
                className="px-4 py-3 flex items-center justify-between gap-2 text-xs"
                style={{ borderColor: 'var(--border)' }}
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold">{d.key}</span>
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {d.weekday}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-mono">
                  <span style={{ color: d.readMin > 0 ? 'var(--accent)' : 'var(--text-muted)' }}>
                    阅读 {d.readMin}m
                  </span>
                  <span style={{ color: d.listenMin > 0 ? 'var(--gold)' : 'var(--text-muted)' }}>
                    电台 {d.listenMin}m
                  </span>
                  <span className="font-semibold w-12 text-right" style={{ color: total > 0 ? 'var(--text)' : 'var(--text-muted)' }}>
                    {total} 分
                  </span>
                </div>
              </div>
            )
          })}
        </section>
      </>,
      <div
        className="inline-flex rounded-xl border p-0.5 text-[11px] shrink-0"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
      >
        {([7, 14] as const).map((r) => (
          <button
            key={r}
            onClick={() => {
              triggerHaptic()
              setTrendRange(r)
            }}
            className="px-2.5 py-1 rounded-lg font-medium transition-colors"
            style={
              trendRange === r
                ? { backgroundColor: 'var(--accent)', color: '#fff' }
                : { color: 'var(--text-secondary)' }
            }
          >
            近{r}日
          </button>
        ))}
      </div>
    )
  }

  /* ==================== 主视图：思想笔记与书房足迹 ==================== */
  return (
    <div ref={scrollRef} className="h-full overflow-y-auto overscroll-contain px-3.5 md:px-8 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] md:pt-5 pb-28 md:pb-36">
      <div className="max-w-5xl mx-auto space-y-4 md:space-y-6">
        {/* 标题与导出/跨端备份恢复 */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 sm:gap-3">
          <div>
            <p className="hidden sm:block text-[11px] font-mono tracking-[0.2em] uppercase" style={{ color: 'var(--accent)' }}>
              MARGINALIA & STUDY ANALYTICS
            </p>
            <h1 className="text-lg sm:text-2xl font-serif font-bold mt-0.5 sm:mt-1">
              {tx(uiLang, '思想笔记与书房足迹', 'Notes & Study Analytics')}
            </h1>
          </div>

          <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-2">
            <button
              onClick={handleExportMarkdown}
              disabled={displayHighlights.length === 0}
              className="px-2.5 sm:px-3 py-2 rounded-xl border text-[11px] sm:text-xs font-medium flex items-center justify-center gap-1 disabled:opacity-40 hover:opacity-85 active:scale-95"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{tx(uiLang, '导出 MD', 'Export MD')}</span>
            </button>

            <button
              onClick={handleExportJsonBackup}
              className="px-2.5 sm:px-3 py-2 rounded-xl border text-[11px] sm:text-xs font-medium flex items-center justify-center gap-1 hover:opacity-85 active:scale-95"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', color: 'var(--accent)' }}
              title="将全部阅读进度、划线批注、书签、收藏与电台配置导出为 JSON，供 PC 与手机间同步恢复"
            >
              <HardDriveDownload className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{tx(uiLang, '导出备份', 'Backup')}</span>
            </button>

            <button
              onClick={() => backupInputRef.current?.click()}
              className="px-2.5 sm:px-3 py-2 rounded-xl border text-[11px] sm:text-xs font-medium flex items-center justify-center gap-1 hover:opacity-85 active:scale-95"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
              title="从备份 JSON 文件智能合并恢复学习档案（不覆盖更新的进度）"
            >
              <HardDriveUpload className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{tx(uiLang, '导入恢复', 'Restore')}</span>
            </button>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJsonBackup}
              className="hidden"
            />
          </div>
        </div>

        {/* WebDAV 已启用时在笔记页提供云端快捷操作条 */}
        {cloudBackupEnabled && onCloudBackupUpload && onCloudBackupRestore && onCloudNotesUpload && (
          <div
            className="rounded-2xl border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
          >
            <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
              {tx(uiLang, 'WebDAV 云端档案快捷操作', 'WebDAV Cloud Shortcuts')}
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                disabled={cloudAction !== 'idle' || displayHighlights.length === 0}
                onClick={() => void handleCloudUploadNotes()}
                className="px-2.5 py-1 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-45 active:scale-95"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-strong)' }}
              >
                <CloudUpload className="w-3.5 h-3.5" />
                <span>{cloudAction === 'notes' ? tx(uiLang, '上传中…', 'Uploading…') : tx(uiLang, '笔记存云端', 'Notes to Cloud')}</span>
              </button>
              <button
                type="button"
                disabled={cloudAction !== 'idle'}
                onClick={() => void handleCloudBackup()}
                className="px-2.5 py-1 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-45 active:scale-95"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-strong)', color: 'var(--accent)' }}
              >
                <CloudUpload className="w-3.5 h-3.5" />
                <span>{cloudAction === 'backup' ? tx(uiLang, '备份中…', 'Backing up…') : tx(uiLang, '备份到云端', 'Cloud Backup')}</span>
              </button>
              <button
                type="button"
                disabled={cloudAction !== 'idle'}
                onClick={() => void handleCloudRestore()}
                className="px-2.5 py-1 rounded-xl border text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-45 active:scale-95"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-strong)' }}
              >
                <CloudDownload className="w-3.5 h-3.5" />
                <span>{cloudAction === 'restore' ? tx(uiLang, '恢复中…', 'Restoring…') : tx(uiLang, '从云端恢复', 'Cloud Restore')}</span>
              </button>
            </div>
          </div>
        )}

        {/* 4 个可点击统计卡片 */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-2.5 md:gap-3">
          {(
            [
              {
                id: 'readTime' as const,
                icon: <Clock className="w-3.5 h-3.5 md:w-4 md:h-4" />,
                label: tx(uiLang, '累计阅读', 'Reading Time'),
                value: formatDuration(stats.totalReadSeconds),
              },
              {
                id: 'listenTime' as const,
                icon: <Headphones className="w-3.5 h-3.5 md:w-4 md:h-4" />,
                label: tx(uiLang, '电台收听', 'Radio Listening'),
                value: formatDuration(stats.totalListenSeconds),
              },
              {
                id: 'booksOpened' as const,
                icon: <BookOpen className="w-3.5 h-3.5 md:w-4 md:h-4" />,
                label: tx(uiLang, '涉猎典籍', 'Books Opened'),
                value: uiLang === 'en' ? `${openedBooksDetail.length}` : `${openedBooksDetail.length} 部`,
              },
              {
                id: 'highlights' as const,
                icon: <Sparkles className="w-3.5 h-3.5 md:w-4 md:h-4" />,
                label: tx(uiLang, '金句批注', 'Highlights'),
                value: uiLang === 'en' ? `${displayHighlights.length}` : `${displayHighlights.length} 条`,
              },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => openDetail(item.id)}
              className="p-3 md:p-4 rounded-2xl border text-left transition-transform active:scale-[0.98] hover:opacity-95 focus:outline-none"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 text-[11px] md:text-xs" style={{ color: 'var(--accent)' }}>
                  {item.icon}
                  <span>{item.label}</span>
                </div>
                <ChevronRight className="w-3.5 h-3.5 opacity-40 shrink-0" style={{ color: 'var(--text-muted)' }} />
              </div>
              <div className="text-lg md:text-xl font-serif font-bold mt-1.5 md:mt-2">{item.value}</div>
            </button>
          ))}
        </section>

        {/* 第 5 个可点击卡片：近 7 日书房学习趋势图 */}
        <section
          role="button"
          tabIndex={0}
          onClick={() => openDetail('weeklyTrend')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              openDetail('weeklyTrend')
            }
          }}
          className="p-4 rounded-2xl border cursor-pointer transition-transform active:scale-[0.99] hover:opacity-95"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center justify-between mb-3 text-xs">
            <span className="font-semibold flex items-center gap-1">
              <span>{tx(uiLang, '近 7 日阅读与电台听书分布', '7-Day Reading & Radio Activity')}</span>
              <ChevronRight className="w-3.5 h-3.5 opacity-45" style={{ color: 'var(--text-muted)' }} />
            </span>
            <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <span className="flex items-center gap-1">
                <i className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--accent)' }} /> {tx(uiLang, '阅读', 'Read')}
              </span>
              <span className="flex items-center gap-1">
                <i className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--gold)' }} /> {tx(uiLang, '电台', 'Radio')}
              </span>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-2 h-24 items-end">
            {last7Days.map((d) => {
              const total = d.readMin + d.listenMin
              const rH = Math.round((d.readMin / maxDayMin) * 100)
              const lH = Math.round((d.listenMin / maxDayMin) * 100)
              return (
                <div key={d.label} className="flex flex-col items-center gap-1.5 h-full justify-end">
                  <div className="w-full max-w-[28px] flex-1 flex flex-col justify-end gap-0.5">
                    {lH > 0 && (
                      <div className="w-full rounded-t" style={{ height: `${Math.max(6, lH)}%`, backgroundColor: 'var(--gold)' }} />
                    )}
                    {rH > 0 && (
                      <div className="w-full rounded-b" style={{ height: `${Math.max(6, rH)}%`, backgroundColor: 'var(--accent)' }} />
                    )}
                    {total === 0 && (
                      <div className="w-full h-1 rounded-full opacity-25" style={{ backgroundColor: 'var(--text-muted)' }} />
                    )}
                  </div>
                  <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                    {d.label}
                  </span>
                </div>
              )
            })}
          </div>
        </section>

        {/* 摘录 / 书签切换 */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              triggerHaptic()
              setSubTab('highlights')
            }}
            className="px-3.5 md:px-4 py-1.5 md:py-2 rounded-full text-xs font-semibold border transition-colors active:scale-95"
            style={
              subTab === 'highlights'
                ? { backgroundColor: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' }
                : { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }
            }
          >
            {tx(uiLang, '划线与批注', 'Highlights & Notes')} ({displayHighlights.length})
          </button>
          <button
            onClick={() => {
              triggerHaptic()
              setSubTab('bookmarks')
            }}
            className="px-3.5 md:px-4 py-1.5 md:py-2 rounded-full text-xs font-semibold border transition-colors active:scale-95"
            style={
              subTab === 'bookmarks'
                ? { backgroundColor: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' }
                : { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }
            }
          >
            {tx(uiLang, '章节书签', 'Bookmarks')} ({bookmarks.length})
          </button>
        </div>

        {/* 列表内容 */}
        {subTab === 'highlights' ? (
          displayHighlights.length === 0 ? (
            <div className="py-16 text-center" style={{ color: 'var(--text-muted)' }}>
              <p className="font-serif text-sm">尚无哲学摘录，在阅读器手动划词选中任意语句进行划线或批注，或在电台点击「摘录此段」即可收藏。</p>
            </div>
          ) : (
            <div className="space-y-3">{displayHighlights.map(renderHighlightCard)}</div>
          )
        ) : bookmarks.length === 0 ? (
          <div className="py-16 text-center" style={{ color: 'var(--text-muted)' }}>
            <Bookmark className="w-8 h-8 mx-auto opacity-30 mb-2" />
            <p className="font-serif text-sm">尚无书签，阅读时点击右上角书签图标即可标记。</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {bookmarks.map((bm) => (
              <div
                key={bm.id}
                onClick={() => onJumpTo(bm.bookId, bm.chapterIndex, bm.blockIndex)}
                className="p-4 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer hover:opacity-90"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
              >
                <div className="min-w-0">
                  <div className="font-serif font-bold text-sm truncate">
                    《{bm.bookTitle}》 · {bm.chapterTitle}
                  </div>
                  <p className="text-xs line-clamp-1 mt-1" style={{ color: 'var(--text-secondary)' }}>
                    {bm.excerpt}
                  </p>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    onDeleteBookmark(bm.id)
                  }}
                  className="p-2 rounded-lg hover:text-red-500 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        <footer
          className="pt-4 pb-2 text-center text-[11px] font-mono tracking-wider opacity-60"
          style={{ color: 'var(--text-muted)' }}
        >
          哲启明思 · PHILO FM · {APP_VERSION_FULL}
        </footer>
      </div>

      {quoteItem && (
        <QuoteCardModal
          text={quoteItem.text}
          bookTitle={quoteItem.bookTitle}
          author={quoteItem.author}
          chapterTitle={quoteItem.chapterTitle}
          onClose={() => setQuoteItem(null)}
        />
      )}
    </div>
  )
}

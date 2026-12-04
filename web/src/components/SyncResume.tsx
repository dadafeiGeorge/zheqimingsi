import React, { useState } from 'react'
import { BookOpen, ChevronDown, ChevronUp, Cloud, Download, RefreshCw, X } from 'lucide-react'
import type { ResumeItem, SyncState } from '../services/sync/client'
import { tx, useUiLang } from '../services/i18n'
import { triggerHaptic } from '../services/platform'

const DISMISS_KEY = 'philo_sync_resume_dismissed_at_v1'

function loadDismissedAt(): number {
  try {
    const raw = Number(localStorage.getItem(DISMISS_KEY) || '0')
    return Number.isFinite(raw) ? raw : 0
  } catch {
    return 0
  }
}

function saveDismissedAt(ts: number) {
  try {
    localStorage.setItem(DISMISS_KEY, String(ts))
  } catch {}
}

function formatCompactTime(ts: number, lang: 'zh' | 'en'): string {
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  if (sameDay) return `${tx(lang, '今天', 'Today')} ${hh}:${mm}`
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const isYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  if (isYesterday) return `${tx(lang, '昨天', 'Yesterday')} ${hh}:${mm}`
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`
}

export function SyncResume({
  state,
  latestLocalBookId,
  onResume,
  onRefresh,
}: {
  state: SyncState
  latestLocalBookId?: string
  onResume: (item: ResumeItem) => Promise<void>
  onRefresh?: () => void
}) {
  const [lang] = useUiLang()
  const [error, setError] = useState('')
  const [openingId, setOpeningId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [dismissedAt, setDismissedAt] = useState<number>(() => loadDismissedAt())

  if (!state.resumes.length) return null

  const latest = state.resumes[0]
  if (latest.version.at <= dismissedAt) return null

  const extraItems = state.resumes.slice(1)
  const isSameBook = Boolean(latest.bookId && latest.bookId === latestLocalBookId)
  const chapterNum = Number(latest.version.data?.chapterIndex) + 1

  function handleDismiss() {
    triggerHaptic()
    const ts = latest.version.at
    setDismissedAt(ts)
    saveDismissedAt(ts)
    setExpanded(false)
  }

  async function open(item: ResumeItem) {
    triggerHaptic()
    setOpeningId(item.version.id)
    setError('')
    try {
      await onResume(item)
      const ts = latest.version.at
      setDismissedAt(ts)
      saveDismissedAt(ts)
    } catch (e: any) {
      setError(e?.message || '打开远端进度失败')
    } finally {
      setOpeningId(null)
    }
  }

  const renderActionBtn = (item: ResumeItem, primary: boolean, compactMobile = false) => {
    const isOpening = openingId === item.version.id
    const hasLocalBook = Boolean(item.bookId)
    return (
      <button
        type="button"
        disabled={openingId !== null}
        onClick={(e) => {
          e.stopPropagation()
          void open(item)
        }}
        className={`${
          compactMobile ? 'px-3.5 py-1.5 rounded-full' : 'px-3.5 py-1.5 rounded-xl'
        } text-xs font-semibold shrink-0 inline-flex items-center gap-1.5 disabled:opacity-50 active:scale-95 transition-transform border`}
        style={
          primary
            ? {
                backgroundColor: 'var(--accent)',
                borderColor: 'var(--accent)',
                color: '#FFFFFF',
              }
            : {
                borderColor: 'var(--border-strong)',
                color: 'var(--accent)',
                backgroundColor: 'var(--bg-card)',
              }
        }
      >
        {hasLocalBook ? <BookOpen className="w-3.5 h-3.5 shrink-0" /> : <Download className="w-3.5 h-3.5 shrink-0" />}
        <span>
          {isOpening
            ? hasLocalBook
              ? tx(lang, '打开中', 'Opening')
              : tx(lang, '下载中', 'Loading')
            : hasLocalBook
            ? compactMobile
              ? tx(lang, '继续', 'Resume')
              : tx(lang, '继续阅读', 'Continue')
            : compactMobile
            ? tx(lang, '下载', 'Get')
            : tx(lang, '下载并继续', 'Download')}
        </span>
      </button>
    )
  }

  const renderUtilityBtns = () => (
    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
      {extraItems.length > 0 && (
        <button
          type="button"
          onClick={() => {
            triggerHaptic()
            setExpanded((v) => !v)
          }}
          className="h-6 px-1.5 rounded-lg border text-[10.5px] font-mono inline-flex items-center gap-0.5 active:scale-95"
          style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg)' }}
          title={tx(lang, '查看其他设备历史续读', 'More remote books')}
        >
          <span>+{extraItems.length}</span>
          {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
      )}
      {onRefresh && state.unlocked && (
        <button
          type="button"
          disabled={state.busy}
          onClick={() => {
            triggerHaptic()
            onRefresh()
          }}
          className="w-6 h-6 rounded-lg border flex items-center justify-center disabled:opacity-50 active:scale-95"
          style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg)' }}
          title={tx(lang, '刷新其他设备进度', 'Refresh remote progress')}
          aria-label={tx(lang, '刷新其他设备进度', 'Refresh remote progress')}
        >
          <RefreshCw className={`w-3 h-3 ${state.busy ? 'animate-spin' : ''}`} />
        </button>
      )}
      <button
        type="button"
        onClick={handleDismiss}
        className="w-6 h-6 rounded-lg flex items-center justify-center opacity-60 hover:opacity-100 active:scale-90 transition-opacity"
        style={{ color: 'var(--text-muted)' }}
        title={tx(lang, '关闭本次续读提示', 'Dismiss')}
        aria-label={tx(lang, '关闭本次续读提示', 'Dismiss')}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  )

  return (
    <section
      className="rounded-2xl border p-3 sm:px-4 sm:py-3 space-y-2.5"
      aria-label={tx(lang, '其他设备上的最近阅读', 'Latest reading position on another device')}
      style={{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border)',
        boxShadow: 'var(--shadow-soft)',
      }}
    >
      {/* 移动端：清爽两行舒展排版（顶部设备/章节 + 操作图标，下方完整书名 + 继续按钮），彻底告别挤成 1 个字 */}
      <div className="sm:hidden space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 text-[11px]">
            <Cloud className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
            <span className="font-semibold shrink-0" style={{ color: 'var(--accent)' }}>
              {isSameBook ? tx(lang, '其他设备更新', 'Synced update') : tx(lang, '跨设备续读', 'Sync resume')}
            </span>
            <span className="opacity-40 shrink-0">·</span>
            <span className="truncate" style={{ color: 'var(--text-muted)' }}>
              {latest.version.deviceName} · {tx(lang, `第 ${chapterNum} 章`, `Ch. ${chapterNum}`)}
            </span>
          </div>
          {renderUtilityBtns()}
        </div>

        <div
          onClick={() => void open(latest)}
          className="flex items-center justify-between gap-3 cursor-pointer"
        >
          <div className="flex-1 min-w-0">
            <h3 className="font-serif font-bold text-[14.5px] leading-snug truncate">{latest.title}</h3>
            <p className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>
              {formatCompactTime(latest.version.at, lang)}
              {!latest.bookId && ` · ${tx(lang, '远端自导书，点击按需下载', 'Remote book, tap to download')}`}
            </p>
          </div>
          {renderActionBtn(latest, true, true)}
        </div>
      </div>

      {/* 桌面端 / 宽屏：舒展单行排布，与上方「最近阅读」视觉浑然一体 */}
      <div className="hidden sm:flex items-center gap-3">
        <div
          className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          <Cloud className="w-4 h-4" />
        </div>

        <div
          onClick={() => void open(latest)}
          className="flex-1 min-w-0 cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[11px] font-semibold shrink-0" style={{ color: 'var(--accent)' }}>
              {isSameBook ? tx(lang, '其他设备进度更新', 'Newer on other device') : tx(lang, '跨设备续读', 'Sync resume')}
            </span>
            <span className="text-[11px] opacity-40 shrink-0">·</span>
            <p className="font-serif text-sm font-bold truncate">{latest.title}</p>
          </div>
          <p className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {latest.version.deviceName}
            {' · '}
            {tx(lang, `第 ${chapterNum} 章`, `Ch. ${chapterNum}`)}
            {' · '}
            {formatCompactTime(latest.version.at, lang)}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {renderActionBtn(latest, true, false)}
          {renderUtilityBtns()}
        </div>
      </div>

      {/* 按需展开的其余远端设备进度 */}
      {expanded && extraItems.length > 0 && (
        <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--border)' }}>
          {extraItems.slice(0, 5).map((item) => {
            const ch = Number(item.version.data?.chapterIndex) + 1
            return (
              <div
                key={item.version.id}
                className="flex items-center gap-2.5 rounded-xl border px-3 py-2"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
              >
                <div className="flex-1 min-w-0">
                  <p className="font-serif text-xs font-semibold truncate">{item.title}</p>
                  <p className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    {item.version.deviceName} · {tx(lang, `第 ${ch} 章`, `Ch. ${ch}`)} ·{' '}
                    {formatCompactTime(item.version.at, lang)}
                  </p>
                </div>
                {renderActionBtn(item, false, true)}
              </div>
            )
          })}
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </section>
  )
}

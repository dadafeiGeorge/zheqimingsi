import { useEffect, useLayoutEffect, useRef } from 'react'
import type { ChapterContent, ContentBlock, ReadingAnchor } from '../types'
import { loadAllProgress, saveBookProgress } from '../services/storage'
import { chapterEdition, quoteText, resolveBlock, visibleBlockIndex } from '../services/readingAnchor'
import { notifyToast } from '../services/platform'

export const FLUSH_READING_EVENT = 'philo-flush-reading'

export interface PositionTarget {
  token: number
  blockIndex: number
  ratio: number
  anchor?: ReadingAnchor
  /** 是否为搜索/批注/书签定向跳转（跳转时居中对齐目标段，常态续读则顶部留白对齐） */
  isJump?: boolean
}

function waitForFontsReady(maxMs = 400): Promise<void> {
  const fontsReady = typeof document !== 'undefined' ? document.fonts?.ready : undefined
  if (!fontsReady) return Promise.resolve()
  return Promise.race([
    fontsReady.then(() => undefined).catch(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, maxMs)),
  ])
}

export function useReadingPosition(options: {
  bookId: string
  chapter: ChapterContent | null
  loading: boolean
  blocks: ContentBlock[]
  pages: ContentBlock[][]
  paginated: boolean
  page: number
  setPage: (page: number) => void
  container: React.RefObject<HTMLDivElement>
  target: PositionTarget | null
  onScrollPctChange?: (pct: number) => void
}) {
  const current = useRef(options)
  current.current = options
  const lastReady = useRef(options)
  const restoredToken = useRef<number | undefined>()
  const ready = useRef(false)
  const edition = useRef('')
  const pending = useRef<number | null>(null)
  const firstPending = useRef(0)
  const previousValue = useRef('')
  const activeChapter = useRef<ChapterContent | null>(null)
  const layoutBox = useRef('')

  const getCurrentBlock = (): ContentBlock | undefined => {
    const active = current.current
    const o = !active.loading && activeChapter.current === active.chapter ? active : lastReady.current
    if (!o.chapter) return undefined
    const el = o.container.current
    const index = o.paginated
      ? o.pages[o.page]?.[0]?.index ?? o.blocks[0]?.index
      : (el ? visibleBlockIndex(el) : undefined) ?? o.blocks[0]?.index
    if (index === undefined) return o.blocks[0] ?? o.chapter.blocks[0]
    return o.chapter.blocks.find((item) => item.index === index) ?? o.blocks[0] ?? o.chapter.blocks[0]
  }

  const flush = () => {
    if (pending.current !== null) window.clearTimeout(pending.current)
    pending.current = null
    firstPending.current = 0
    const active = current.current
    const o = !active.loading && activeChapter.current === active.chapter ? active : lastReady.current
    const el = o.container.current
    if (!ready.current || !el || !o.chapter || activeChapter.current !== o.chapter) return
    if (layoutBox.current !== `${el.clientWidth}:${el.clientHeight}`) return
    lastReady.current = o

    const index = o.paginated
      ? o.pages[o.page]?.[0]?.index ?? o.blocks[0]?.index
      : visibleBlockIndex(el) ?? o.blocks[0]?.index
    const block = o.chapter.blocks.find((item) => item.index === index)
    if (!block) return

    const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight)
    const ratio = o.paginated
      ? o.pages.length <= 1
        ? 0
        : Math.max(0, Math.min(1, o.page / (o.pages.length - 1)))
      : Math.max(0, Math.min(1, el.scrollTop / maxScroll))

    const anchor: ReadingAnchor = {
      edition: edition.current,
      chapterIndex: o.chapter.chapterIndex,
      blockIndex: block.index,
      quote: quoteText(block.text),
    }

    // 当滚动回章首（含章节大标题区）时保留 ratio 区分，避免把“章首”与“第一段中部”混淆
    const topState = !o.paginated && el.scrollTop <= 16 ? 'top' : 'body'
    const value = JSON.stringify([o.bookId, anchor, topState])
    if (value === previousValue.current) return
    previousValue.current = value

    try {
      saveBookProgress({
        bookId: o.bookId,
        chapterIndex: anchor.chapterIndex,
        blockIndex: block.index,
        scrollRatio: ratio,
        anchor,
        updatedAt: Date.now(),
      })
    } catch {
      notifyToast('阅读位置保存失败，请检查设备存储空间')
    }
  }

  const latestFlush = useRef(flush)
  latestFlush.current = flush

  const schedule = () => {
    if (!ready.current) return
    if (!firstPending.current) firstPending.current = Date.now()
    if (pending.current !== null) window.clearTimeout(pending.current)
    const delay = Math.max(0, Math.min(350, 2000 - (Date.now() - firstPending.current)))
    pending.current = window.setTimeout(() => latestFlush.current(), delay)
  }

  useLayoutEffect(() => {
    let cancelled = false
    ready.current = false
    const { chapter } = options
    let target = options.target
    if (options.loading || !chapter || !target) return

    // 同一打开会话中因字号/栏宽/全屏/AI 分栏/分页切换导致的重排，从最新已存锚点无缝保持原段
    const isReflow = restoredToken.current === target.token
    if (isReflow) {
      const saved = loadAllProgress()[options.bookId]
      if (saved?.anchor && saved.chapterIndex === chapter.chapterIndex) {
        target = {
          ...target,
          anchor: saved.anchor,
          blockIndex: saved.blockIndex,
          ratio: saved.scrollRatio,
          isJump: false,
        }
      }
    }

    const destination = target
    activeChapter.current = chapter

    const restore = async () => {
      const [hash] = await Promise.all([chapterEdition(chapter), waitForFontsReady()])
      if (cancelled) return
      edition.current = hash

      let index = destination.blockIndex
      if (destination.anchor) {
        const resolved = resolveBlock(destination.anchor, hash, chapter.blocks)
        if (resolved === undefined) {
          index = chapter.blocks[0]?.index || 0
          notifyToast('正文版本已变化，未能唯一定位原段落，已打开原章节')
        } else {
          index = resolved
        }
      }

      const displayIndex = options.blocks.find((b) => b.index >= index)?.index ?? options.blocks[0]?.index ?? 0
      let targetPage = 0
      if (options.paginated) {
        if (!destination.anchor && index === 0 && destination.ratio > 0.01) {
          // 兼容旧版仅存 scrollRatio 的进度在分页模式下的大致位置恢复
          targetPage = Math.min(
            Math.max(0, options.pages.length - 1),
            Math.max(0, Math.round(destination.ratio * Math.max(0, options.pages.length - 1)))
          )
        } else {
          const foundPage = options.pages.findIndex((p) => p.some((b) => b.index === displayIndex))
          targetPage = Math.max(0, foundPage)
        }
        options.setPage(targetPage)
      }

      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      if (cancelled) return

      const el = current.current.container.current
      if (!el) return

      if (!destination.anchor && index === 0 && destination.ratio > 0.01 && !options.paginated) {
        // 兼容旧版仅存 scrollRatio 的进度记录
        el.scrollTop = Math.round(Math.max(0, el.scrollHeight - el.clientHeight) * destination.ratio)
      } else if (!options.paginated) {
        const firstRendered = el.querySelector<HTMLElement>('[data-block-index]')
        const firstRenderedIdx = firstRendered ? Number(firstRendered.dataset.blockIndex) : 0
        const atChapterTop =
          !destination.isJump && displayIndex <= firstRenderedIdx && destination.ratio < 0.02

        if (atChapterTop) {
          el.scrollTop = 0
        } else {
          const block = el.querySelector<HTMLElement>(`[data-block-index="${displayIndex}"]`)
          if (block) {
            if (destination.isJump) {
              block.scrollIntoView({ behavior: 'auto', block: 'center' })
            } else {
              // 顶部保留 14px 舒适呼吸留白，不让首行紧贴顶栏边缘
              const delta = block.getBoundingClientRect().top - el.getBoundingClientRect().top - 14
              el.scrollTop = Math.max(0, Math.round(el.scrollTop + delta))
            }
          } else {
            el.scrollTop = 0
          }
        }
      } else {
        el.scrollTop = 0
      }

      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      if (cancelled) return

      const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight)
      const restoredPct = options.paginated
        ? Math.round(((targetPage + 1) / Math.max(1, options.pages.length)) * 100)
        : Math.round(Math.max(0, Math.min(1, el.scrollTop / maxScroll)) * 100)
      current.current.onScrollPctChange?.(restoredPct)

      layoutBox.current = `${el.clientWidth}:${el.clientHeight}`
      ready.current = true
      lastReady.current = current.current
      restoredToken.current = destination.token
      latestFlush.current()
    }

    restore().catch(() => {
      if (!cancelled) notifyToast('阅读位置初始化失败，请重新打开本书')
    })

    return () => {
      // 卸载或重排前尽量在旧 DOM 仍有效时补存
      latestFlush.current()
      cancelled = true
      ready.current = false
    }
  }, [options.chapter, options.loading, options.target, options.pages, options.paginated])

  // 分页模式翻页后自动保存当前页首段锚点
  useEffect(() => {
    if (!options.loading && options.paginated) {
      schedule()
    }
  }, [options.page, options.loading, options.paginated])

  useEffect(() => {
    const flushNow = () => latestFlush.current()
    const onVisibility = () => {
      if (document.hidden) flushNow()
    }
    window.addEventListener(FLUSH_READING_EVENT, flushNow)
    window.addEventListener('pagehide', flushNow)
    window.addEventListener('beforeunload', flushNow)
    window.addEventListener('blur', flushNow)
    window.addEventListener('philo-app-background', flushNow)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      flushNow()
      window.removeEventListener(FLUSH_READING_EVENT, flushNow)
      window.removeEventListener('pagehide', flushNow)
      window.removeEventListener('beforeunload', flushNow)
      window.removeEventListener('blur', flushNow)
      window.removeEventListener('philo-app-background', flushNow)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return { schedule, flush, getCurrentBlock }
}

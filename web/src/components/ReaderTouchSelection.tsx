import React, { useEffect, useRef, useState } from 'react'
import { triggerHaptic } from '../services/platform'

const LONG_PRESS_MS = 400
const LONG_PRESS_MOVE_TOLERANCE = 12
const EDGE_SCROLL_ZONE_PX = 68
const EDGE_SCROLL_MAX_SPEED = 22
const IGNORED_SELECTOR = 'a, button, input, select, textarea, [data-fn-key], .user-hl-note-dot'

interface CaretPoint {
  node: Text
  offset: number
}

interface TouchSelectionOverlay {
  rects: DOMRect[]
  start?: { x: number; y: number }
  end?: { x: number; y: number }
}

interface ReaderTouchSelectionProps {
  enabled: boolean
  canStart: boolean
  chapterKey: string
  scrollRef: React.RefObject<HTMLDivElement | null>
  articleRef: React.RefObject<HTMLElement | null>
  draggingRef: React.MutableRefObject<boolean>
  onDragStart: () => void
  onCommit: () => void
}

function caretFromPointInArticle(article: HTMLElement, x: number, y: number): CaretPoint | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (px: number, py: number) => { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?: (px: number, py: number) => Range | null
  }
  const pos = doc.caretPositionFromPoint?.(x, y)
  const range = pos ? null : doc.caretRangeFromPoint?.(x, y)
  const node = pos?.offsetNode ?? range?.startContainer
  const offset = pos?.offset ?? range?.startOffset
  const parentEl = node?.parentElement
  if (
    !node ||
    node.nodeType !== Node.TEXT_NODE ||
    offset === undefined ||
    !parentEl ||
    !article.contains(node) ||
    !parentEl.closest('[data-block-index]') ||
    parentEl.closest(IGNORED_SELECTOR)
  ) {
    return null
  }
  return { node: node as Text, offset }
}

const WordSegmenterCtor = (Intl as any)?.Segmenter
const wordSegmenter = WordSegmenterCtor ? new WordSegmenterCtor(undefined, { granularity: 'word' }) : null

function expandToWord(point: CaretPoint): [CaretPoint, CaretPoint] | null {
  const text = point.node.data
  const idx = Math.min(point.offset, text.length - 1)
  if (idx < 0) return null

  const segments: Array<{ index: number; segment: string }> = wordSegmenter
    ? Array.from(wordSegmenter.segment(text))
    : [...text.matchAll(/[^\S\n]+|[\p{L}\p{N}_]+|[^]/gu)].map((m) => ({
        index: m.index ?? 0,
        segment: m[0],
      }))

  let prevWord: { index: number; segment: string } | undefined
  for (const seg of segments) {
    const start = seg.index
    const end = seg.index + seg.segment.length
    if (start <= idx && idx < end && seg.segment.trim()) {
      return [
        { node: point.node, offset: start },
        { node: point.node, offset: end },
      ]
    }
    if (start > idx && seg.segment.trim()) {
      const chosen = prevWord && idx - (prevWord.index + prevWord.segment.length) <= start - idx ? prevWord : seg
      return [
        { node: point.node, offset: chosen.index },
        { node: point.node, offset: chosen.index + chosen.segment.length },
      ]
    }
    if (seg.segment.trim()) prevWord = seg
  }

  if (prevWord) {
    return [
      { node: point.node, offset: prevWord.index },
      { node: point.node, offset: prevWord.index + prevWord.segment.length },
    ]
  }
  return null
}

function getArticleSelectionRange(article: HTMLElement): Range | null {
  const sel = window.getSelection()
  if (!sel || !sel.rangeCount || sel.isCollapsed) return null
  const range = sel.getRangeAt(0)
  return article.contains(range.startContainer) && article.contains(range.endContainer) ? range : null
}

function comparePoints(a: CaretPoint, b: CaretPoint): number {
  if (a.node === b.node) return a.offset - b.offset
  return a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
}

function applySelectionRange(anchor: CaretPoint, focus: CaretPoint) {
  try {
    const sel = window.getSelection()
    if (!sel) return
    if (typeof sel.setBaseAndExtent === 'function') {
      sel.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset)
    } else {
      const r = document.createRange()
      if (comparePoints(anchor, focus) <= 0) {
        r.setStart(anchor.node, anchor.offset)
        r.setEnd(focus.node, focus.offset)
      } else {
        r.setStart(focus.node, focus.offset)
        r.setEnd(anchor.node, anchor.offset)
      }
      sel.removeAllRanges()
      sel.addRange(r)
    }
  } catch {}
}

function computeOverlay(range: Range, clipRect: DOMRect): TouchSelectionOverlay {
  const rawRects = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0)
  const first = rawRects[0]
  const last = rawRects[rawRects.length - 1]
  const start =
    first && first.bottom >= clipRect.top && first.bottom <= clipRect.bottom
      ? { x: first.left, y: first.bottom }
      : undefined
  const end =
    last && last.bottom >= clipRect.top && last.bottom <= clipRect.bottom
      ? { x: last.right, y: last.bottom }
      : undefined

  const rects: DOMRect[] = []
  for (const r of rawRects) {
    const left = Math.max(clipRect.left, r.left)
    const top = Math.max(clipRect.top, r.top)
    const width = Math.min(clipRect.right, r.right) - left
    const height = Math.min(clipRect.bottom, r.bottom) - top
    if (width > 0 && height > 0) {
      rects.push(new DOMRect(left, top, width, height))
    }
  }
  return { rects, start, end }
}

export const ReaderTouchSelection: React.FC<ReaderTouchSelectionProps> = ({
  enabled,
  canStart,
  chapterKey,
  scrollRef,
  articleRef,
  draggingRef,
  onDragStart,
  onCommit,
}) => {
  const [overlay, setOverlay] = useState<TouchSelectionOverlay | null>(null)
  const callbacksRef = useRef({ canStart, onDragStart, onCommit })
  callbacksRef.current = { canStart, onDragStart, onCommit }

  const gripStartHandlerRef = useRef<(e: React.PointerEvent<HTMLButtonElement>, handle: 'start' | 'end') => void>(
    () => {}
  )

  // 仅在阅读正文且未打开弹窗/输入抽屉时屏蔽 Android 系统原生选择栏，确保 AI 抽屉/批注框/搜索框内仍可正常粘贴复制
  useEffect(() => {
    const suppress = Boolean(enabled && canStart)
    try {
      window.AndroidBridge?.setSuppressNativeSelection?.(suppress)
    } catch {}
    return () => {
      if (suppress) {
        try {
          window.AndroidBridge?.setSuppressNativeSelection?.(false)
        } catch {}
      }
    }
  }, [enabled, canStart])

  useEffect(() => {
    const scrollEl = scrollRef.current
    if (!enabled || !scrollEl) {
      setOverlay(null)
      return
    }

    let pendingPress: { id: number; x: number; y: number; timer: number } | null = null
    let activeDrag: {
      id: number
      handle: 'start' | 'end'
      pinned: CaretPoint
      x: number
      y: number
      yOffset: number
      origin: { x: number; y: number }
      moving: boolean
    } | null = null
    let hasOwnedSelection = false
    let rafId = 0
    let suppressClickUntil = 0
    let lastFrameTs = 0

    const syncOverlay = () => {
      const article = articleRef.current
      const range = hasOwnedSelection && article ? getArticleSelectionRange(article) : null
      if (range) {
        setOverlay(computeOverlay(range, scrollEl.getBoundingClientRect()))
      } else {
        hasOwnedSelection = false
        setOverlay(null)
      }
    }

    const cancelPendingPress = () => {
      if (pendingPress) {
        window.clearTimeout(pendingPress.timer)
        pendingPress = null
      }
    }

    const finishDrag = (pointerId: number) => {
      if (pendingPress?.id === pointerId) cancelPendingPress()
      if (activeDrag?.id === pointerId) {
        activeDrag = null
        draggingRef.current = false
        window.cancelAnimationFrame(rafId)
        suppressClickUntil = performance.now() + 110
        syncOverlay()
        callbacksRef.current.onCommit()
      }
    }

    const stepDrag = (now: number) => {
      const article = articleRef.current
      if (!activeDrag?.moving || !article) return

      const clip = scrollEl.getBoundingClientRect()
      const clampedX = Math.min(clip.right - 1, Math.max(clip.left + 1, activeDrag.x))
      const topEdge = clip.top + 1
      const bottomEdge = clip.bottom - 1

      // 拖拽靠近上下边缘时自动平滑滚屏（速度随逼近程度二次加速，帧率无关）
      const topDist = Math.min(EDGE_SCROLL_ZONE_PX, Math.max(0, topEdge + EDGE_SCROLL_ZONE_PX - activeDrag.y))
      const botDist = Math.min(EDGE_SCROLL_ZONE_PX, Math.max(0, activeDrag.y - (bottomEdge - EDGE_SCROLL_ZONE_PX)))
      const speed =
        EDGE_SCROLL_MAX_SPEED *
        ((botDist / EDGE_SCROLL_ZONE_PX) ** 2 - (topDist / EDGE_SCROLL_ZONE_PX) ** 2)
      const dt = lastFrameTs ? Math.min(35, now - lastFrameTs) : 16.67
      lastFrameTs = now

      if (Math.abs(speed) >= 0.8) {
        scrollEl.scrollTop += (speed * dt) / 16.67
      }

      const sampleY = Math.max(topEdge, Math.min(bottomEdge, activeDrag.y - activeDrag.yOffset))
      const caret = caretFromPointInArticle(article, clampedX, sampleY)
      if (caret && article.contains(activeDrag.pinned.node)) {
        const cmp = comparePoints(caret, activeDrag.pinned)
        if (activeDrag.handle === 'start') {
          if (cmp < 0) applySelectionRange(caret, activeDrag.pinned)
          else if (cmp > 0) applySelectionRange(activeDrag.pinned, caret)
        } else {
          if (cmp > 0) applySelectionRange(activeDrag.pinned, caret)
          else if (cmp < 0) applySelectionRange(caret, activeDrag.pinned)
        }
      }

      syncOverlay()
      rafId = window.requestAnimationFrame(stepDrag)
    }

    const beginDrag = (
      pointerId: number,
      handle: 'start' | 'end',
      pinned: CaretPoint,
      origin: { x: number; y: number },
      yOffset: number
    ) => {
      activeDrag = {
        id: pointerId,
        handle,
        pinned,
        x: origin.x,
        y: origin.y,
        yOffset,
        origin,
        moving: false,
      }
      draggingRef.current = true
      callbacksRef.current.onDragStart()
      lastFrameTs = 0
    }

    const onPointerDown = (e: PointerEvent) => {
      if (activeDrag || !e.isPrimary || e.pointerType !== 'touch' || !callbacksRef.current.canStart) return
      const article = articleRef.current
      if (
        !article ||
        !(e.target instanceof Element) ||
        !article.contains(e.target) ||
        !e.target.closest('[data-block-index]') ||
        e.target.closest(IGNORED_SELECTOR)
      ) {
        return
      }
      cancelPendingPress()
      const { pointerId, clientX, clientY } = e
      pendingPress = {
        id: pointerId,
        x: clientX,
        y: clientY,
        timer: window.setTimeout(() => {
          pendingPress = null
          const caret = caretFromPointInArticle(article, clientX, clientY)
          const wordRange = caret ? expandToWord(caret) : null
          if (!wordRange || !callbacksRef.current.canStart) return
          triggerHaptic()
          hasOwnedSelection = true
          applySelectionRange(wordRange[0], wordRange[1])
          syncOverlay()
          beginDrag(pointerId, 'end', wordRange[0], { x: clientX, y: clientY }, 0)
        }, LONG_PRESS_MS),
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      if (pendingPress?.id === e.pointerId) {
        if (Math.hypot(e.clientX - pendingPress.x, e.clientY - pendingPress.y) > LONG_PRESS_MOVE_TOLERANCE) {
          cancelPendingPress()
        }
      }
      if (activeDrag?.id === e.pointerId) {
        activeDrag.x = e.clientX
        activeDrag.y = e.clientY
        if (!activeDrag.moving && Math.hypot(activeDrag.x - activeDrag.origin.x, activeDrag.y - activeDrag.origin.y) >= 5) {
          activeDrag.moving = true
          rafId = window.requestAnimationFrame(stepDrag)
        }
      }
    }

    const onPointerUpOrCancel = (e: PointerEvent) => finishDrag(e.pointerId)

    const onTouchMove = (e: TouchEvent) => {
      if (activeDrag && e.cancelable) e.preventDefault()
    }

    const onTouchEnd = (e: TouchEvent) => {
      if ((activeDrag || performance.now() <= suppressClickUntil) && e.cancelable) e.preventDefault()
    }

    const onClickCapture = (e: MouseEvent) => {
      if (performance.now() <= suppressClickUntil) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    const onContextMenu = (e: MouseEvent) => {
      const target = e.target
      if (target instanceof Element && articleRef.current?.contains(target) && !target.closest(IGNORED_SELECTOR)) {
        e.preventDefault()
      }
    }

    gripStartHandlerRef.current = (e, handle) => {
      const article = articleRef.current
      const range = article ? getArticleSelectionRange(article) : null
      const pinnedNode = handle === 'start' ? range?.endContainer : range?.startContainer
      if (!range || !pinnedNode || pinnedNode.nodeType !== Node.TEXT_NODE || activeDrag) return
      const pinnedOffset = handle === 'start' ? range.endOffset : range.startOffset
      e.preventDefault()
      e.stopPropagation()
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {}
      beginDrag(
        e.pointerId,
        handle,
        { node: pinnedNode as Text, offset: pinnedOffset },
        { x: e.clientX, y: e.clientY },
        14
      )
    }

    scrollEl.addEventListener('pointerdown', onPointerDown)
    scrollEl.addEventListener('contextmenu', onContextMenu)
    scrollEl.addEventListener('touchmove', onTouchMove, { passive: false })
    scrollEl.addEventListener('touchend', onTouchEnd, { passive: false })
    scrollEl.addEventListener('click', onClickCapture, true)
    scrollEl.addEventListener('scroll', syncOverlay, { passive: true })
    document.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('pointerup', onPointerUpOrCancel)
    document.addEventListener('pointercancel', onPointerUpOrCancel)
    document.addEventListener('selectionchange', syncOverlay)
    window.addEventListener('resize', syncOverlay)

    return () => {
      cancelPendingPress()
      draggingRef.current = false
      window.cancelAnimationFrame(rafId)
      if (hasOwnedSelection) {
        try {
          window.getSelection()?.removeAllRanges()
        } catch {}
      }
      setOverlay(null)
      scrollEl.removeEventListener('pointerdown', onPointerDown)
      scrollEl.removeEventListener('contextmenu', onContextMenu)
      scrollEl.removeEventListener('touchmove', onTouchMove)
      scrollEl.removeEventListener('touchend', onTouchEnd)
      scrollEl.removeEventListener('click', onClickCapture, true)
      scrollEl.removeEventListener('scroll', syncOverlay)
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerup', onPointerUpOrCancel)
      document.removeEventListener('pointercancel', onPointerUpOrCancel)
      document.removeEventListener('selectionchange', syncOverlay)
      window.removeEventListener('resize', syncOverlay)
    }
  }, [enabled, chapterKey, scrollRef, articleRef, draggingRef])

  if (!enabled || !overlay) return null

  return (
    <div className="reader-touch-selection-layer">
      {overlay.rects.map((rect, idx) => (
        <div
          key={idx}
          aria-hidden="true"
          className="reader-touch-selection-mark"
          style={{
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          }}
        />
      ))}
      {(['start', 'end'] as const).map((handle) => {
        const pt = overlay[handle]
        return (
          <button
            key={handle}
            type="button"
            aria-label={handle === 'start' ? '调整选区起点' : '调整选区终点'}
            tabIndex={-1}
            className="reader-touch-selection-grip"
            data-selection-toolbar="true"
            style={{
              left: pt?.x,
              top: pt?.y,
              visibility: pt ? 'visible' : 'hidden',
            }}
            onPointerDown={(e) => gripStartHandlerRef.current(e, handle)}
          />
        )
      })}
    </div>
  )
}

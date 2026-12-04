import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

interface VirtualBookShelfProps<T extends { id: string }> {
  items: T[]
  mode: 'grid' | 'list'
  scrollContainerRef: React.RefObject<HTMLDivElement | null>
  renderItem: (item: T) => React.ReactNode
  overscanRows?: number
  isActive?: boolean
  resetKey?: string
}

function getGridColumns(viewportWidth: number): number {
  if (viewportWidth >= 1024) return 5
  if (viewportWidth >= 768) return 4
  return 3
}

/**
 * 轻量虚拟化书架容器：
 * - 仅渲染当前可视区域附近（上下各 overscanRows 行）的书卡，彻底释放滚过的重封面 DOM，消除长书架越滚越重的问题
 * - 严格保留顶部/底部占位高度，保证滚动条比例与「进书返回原位置」100% 精准一致
 */
export function VirtualBookShelf<T extends { id: string }>({
  items,
  mode,
  scrollContainerRef,
  renderItem,
  overscanRows = 3,
  isActive = true,
  resetKey = '',
}: VirtualBookShelfProps<T>) {
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const sampleRowRef = useRef<HTMLDivElement | null>(null)

  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? Math.max(320, window.innerWidth - 32) : 960
  )
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1024
  )
  const [measuredRowHeight, setMeasuredRowHeight] = useState<number>(0)

  const cols = mode === 'grid' ? getGridColumns(viewportWidth) : 1
  const totalRows = Math.ceil(items.length / cols)

  // 根据当前容器宽度精确估算每行高度，首行真实渲染后立即用实测值校准
  const estimatedRowHeight = useMemo(() => {
    if (measuredRowHeight > 40) return measuredRowHeight
    if (mode === 'list') {
      return viewportWidth >= 768 ? 132 : 114
    }
    const gapX = viewportWidth >= 768 ? 20 : 12
    const gapY = viewportWidth >= 768 ? 20 : 16
    const cardWidth = Math.max(84, (containerWidth - gapX * (cols - 1)) / cols)
    // BookCover aspect-[3/4] + 书名作者底部文案区 + 行间距
    const coverHeight = cardWidth * (4 / 3)
    const footerHeight = viewportWidth >= 768 ? 56 : 50
    return Math.round(coverHeight + footerHeight + gapY)
  }, [measuredRowHeight, mode, viewportWidth, containerWidth, cols])

  const [rowRange, setRowRange] = useState<{ start: number; end: number }>(() => ({
    start: 0,
    end: Math.min(totalRows, 10),
  }))

  // 切换网格/列表或屏幕尺寸变化时重置行高缓存
  useEffect(() => {
    setMeasuredRowHeight(0)
  }, [mode, cols])

  // 监听容器宽度与窗口宽度变化
  useEffect(() => {
    const el = wrapperRef.current
    const updateWidths = () => {
      if (wrapperRef.current) {
        const w = wrapperRef.current.clientWidth
        if (w > 0) setContainerWidth(w)
      }
      setViewportWidth(window.innerWidth)
    }
    updateWidths()
    let ro: ResizeObserver | null = null
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateWidths)
      ro.observe(el)
    }
    window.addEventListener('resize', updateWidths)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', updateWidths)
    }
  }, [])

  // 用第一行实际渲染高度校准 rowHeight（仅校准合理范围，避免空状态误差）
  useLayoutEffect(() => {
    const sampleEl = sampleRowRef.current
    if (!sampleEl) return
    const h = Math.round(sampleEl.getBoundingClientRect().height)
    if (h > 60 && Math.abs(h - measuredRowHeight) > 4) {
      setMeasuredRowHeight(h)
    }
  }, [items.length, mode, cols, containerWidth, measuredRowHeight])

  // 监听外层滚动容器，rAF 节流计算可见行区间，仅在起止行真正变化时触发一次状态更新
  useEffect(() => {
    const scrollEl = scrollContainerRef.current
    const wrapperEl = wrapperRef.current
    if (!scrollEl || !wrapperEl) {
      setRowRange({ start: 0, end: totalRows })
      return
    }

    let rafId = 0
    const computeRange = () => {
      rafId = 0
      const sc = scrollContainerRef.current
      const wr = wrapperRef.current
      if (!sc || !wr) return

      const scRect = sc.getBoundingClientRect()
      const wrRect = wr.getBoundingClientRect()
      // 书馆隐藏（display: none）时切勿用 0 坐标覆写当前可见行区间，避免从阅读页返回时短暂空白
      if (wrRect.width <= 0 || scRect.height <= 0) return

      // 书架容器顶部相对滚动视口顶部的偏移量（向上滚出屏幕后为正值）
      const scrolledPastTop = Math.max(0, scRect.top - wrRect.top)
      const viewportH = sc.clientHeight || window.innerHeight || 720
      const rh = Math.max(60, estimatedRowHeight)

      const firstVisible = Math.floor(scrolledPastTop / rh)
      const visibleCount = Math.ceil(viewportH / rh) + 1
      const start = Math.max(0, firstVisible - overscanRows)
      const end = Math.min(totalRows, firstVisible + visibleCount + overscanRows)

      setRowRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
    }

    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(computeRange)
    }

    if (isActive) {
      schedule()
    }
    scrollEl.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule, { passive: true })
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId)
      scrollEl.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [scrollContainerRef, totalRows, estimatedRowHeight, overscanRows, items.length, isActive, resetKey])

  // 书目数量较少（<= 18 本）时直接全量渲染，零额外开销
  if (items.length <= 18) {
    return mode === 'grid' ? (
      <div
        ref={wrapperRef}
        className="grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-x-3 gap-y-4 md:gap-5"
      >
        {items.map((item) => (
          <React.Fragment key={item.id}>{renderItem(item)}</React.Fragment>
        ))}
      </div>
    ) : (
      <div ref={wrapperRef} className="space-y-2.5">
        {items.map((item) => (
          <React.Fragment key={item.id}>{renderItem(item)}</React.Fragment>
        ))}
      </div>
    )
  }

  const clampedStart = Math.max(0, Math.min(rowRange.start, Math.max(0, totalRows - 1)))
  const clampedEnd = Math.max(clampedStart + 1, Math.min(rowRange.end, totalRows))
  const padTop = clampedStart * estimatedRowHeight
  const padBottom = Math.max(0, (totalRows - clampedEnd) * estimatedRowHeight)

  const visibleRows: Array<{ rowIdx: number; rowItems: T[] }> = []
  for (let r = clampedStart; r < clampedEnd; r++) {
    const slice = items.slice(r * cols, (r + 1) * cols)
    if (slice.length > 0) visibleRows.push({ rowIdx: r, rowItems: slice })
  }

  return (
    <div
      ref={wrapperRef}
      style={{
        paddingTop: `${padTop}px`,
        paddingBottom: `${padBottom}px`,
      }}
    >
      {visibleRows.map(({ rowIdx, rowItems }, idx) =>
        mode === 'grid' ? (
          <div
            key={`row_${rowIdx}`}
            ref={idx === 0 ? sampleRowRef : undefined}
            className="grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-x-3 md:gap-x-5 pb-4 md:pb-5"
          >
            {rowItems.map((item) => (
              <React.Fragment key={item.id}>{renderItem(item)}</React.Fragment>
            ))}
          </div>
        ) : (
          <div
            key={`row_${rowIdx}`}
            ref={idx === 0 ? sampleRowRef : undefined}
            className="pb-2.5"
          >
            {renderItem(rowItems[0])}
          </div>
        )
      )}
    </div>
  )
}

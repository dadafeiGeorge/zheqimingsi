import type { ContentBlock, HighlightItem } from '../types'

export interface BlockSelectionSpan {
  blockIndex: number
  startOffset: number
  endOffset: number
  text: string
}

/**
 * 解析任意单段或跨段落手动选区，返回每个涉及段落内的精确字符区间
 */
export function getMultiBlockSelectionSpans(
  articleEl: HTMLElement,
  range: Range
): BlockSelectionSpan[] {
  const blockNodes = Array.from(articleEl.querySelectorAll<HTMLElement>('[data-block-index]'))
  const spans: BlockSelectionSpan[] = []

  for (const blockEl of blockNodes) {
    let intersects = false
    try {
      intersects = range.intersectsNode(blockEl)
    } catch {
      intersects = false
    }
    if (!intersects) continue

    const blockIndex = Number(blockEl.getAttribute('data-block-index'))
    if (!Number.isFinite(blockIndex)) continue

    const targetEl = blockEl.querySelector<HTMLElement>('[data-block-content="true"]') || blockEl
    let targetIntersects = false
    try {
      targetIntersects = range.intersectsNode(targetEl)
    } catch {
      targetIntersects = false
    }
    if (!targetIntersects) continue

    const subRange = document.createRange()
    subRange.selectNodeContents(targetEl)

    // 如果选区起点在当前段落正文内部，使用精确起点
    if (targetEl.contains(range.startContainer)) {
      subRange.setStart(range.startContainer, range.startOffset)
    }
    // 如果选区终点在当前段落正文内部，使用精确终点
    if (targetEl.contains(range.endContainer)) {
      subRange.setEnd(range.endContainer, range.endOffset)
    }

    const calc = getSelectionOffsetsInBlock(targetEl, subRange)
    if (calc && calc.text.trim().length > 0 && calc.endOffset > calc.startOffset) {
      spans.push({
        blockIndex,
        startOffset: calc.startOffset,
        endOffset: calc.endOffset,
        text: calc.text,
      })
    }
  }

  return spans
}

const CIRCLED_NUM_MAP: Record<string, string> = {
  '①': '1', '②': '2', '③': '3', '④': '4', '⑤': '5',
  '⑥': '6', '⑦': '7', '⑧': '8', '⑨': '9', '⑩': '10',
  '⑪': '11', '⑫': '12', '⑬': '13', '⑭': '14', '⑮': '15',
  '⑯': '16', '⑰': '17', '⑱': '18', '⑲': '19', '⑳': '20',
  '㉑': '21', '㉒': '22', '㉓': '23', '㉔': '24', '㉕': '25',
  '㉖': '26', '㉗': '27', '㉘': '28', '㉙': '29', '㉚': '30',
}

const SUP_DIGIT_MAP: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
}

function decodeSupDigits(supStr: string): string {
  let out = ''
  for (const ch of supStr) {
    out += SUP_DIGIT_MAP[ch] ?? ''
  }
  return out
}

export interface FootnoteEntry {
  id: string
  label: string
  kind: 'footnote' | 'gloss'
  text: string
}

export interface ResolvedChapterFootnotes {
  entries: Map<string, FootnoteEntry>
  /** blockIndex -> Map<tokenKey (e.g. 'circle:1'|'bracket:1'|'tortoise:1'|'sup:1'), entryId> */
  blockRefMap: Map<number, Map<string, string>>
  /** blockIndex -> 需要附加在段落末尾的注脚角标 ID 列表（如【译注】或无行内标号的临近注脚） */
  blockTrailingIds: Map<number, string[]>
  /** 已被收纳为句中注脚、无需在正文流中重复渲染的块索引集合 */
  hiddenBlockIndices: Set<number>
}

type DefKind = 'circle' | 'sup' | 'tortoise' | 'bracket' | 'explicit' | 'numspace'

interface CandidateDef {
  blockIndex: number
  kind: DefKind
  nums: string[]
  text: string
  continuationIndices: number[]
}

const CITATION_HINT_RE =
  /(《|》|第\s*\d+\s*页|年版|同上|参阅|参见|参看|引自|引者|译者|编者|原注|边码|全集|选集|p\.\s*\d|pp\.\s*\d|vol\.|Verlag|Press|University|出版社)/i

const NOTE_SECTION_HEADER_RE = /^(?:注释|注|脚注|尾注|译注|校注|说明)[：:。\s]*$/

function parseCandidateDef(blk: ContentBlock): Omit<CandidateDef, 'continuationIndices'> | null {
  if (blk.type !== 'paragraph' && blk.type !== 'list' && blk.type !== 'quote') return null
  const raw = (blk.text || '').trim()
  if (!raw || raw.length > 2600) return null
  if (raw.startsWith('【译注】')) return null

  // 1) 圆圈编号 ① / ①② / ①②③④ ...
  let m = raw.match(/^([①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳㉑㉒㉓㉔㉕㉖㉗㉘㉙㉚]+)[、.．:：\s]*(.{2,})$/s)
  if (m) {
    const nums = Array.from(m[1])
      .map((c) => CIRCLED_NUM_MAP[c])
      .filter(Boolean)
    if (nums.length > 0) {
      return { blockIndex: blk.index, kind: 'circle', nums, text: m[2].trim() }
    }
  }

  // 2) Unicode 上标编号 ¹ ² ³ ...（如《伦理学体系》）
  m = raw.match(/^([¹²³⁴⁵⁶⁷⁸⁹][⁰¹²³⁴⁵⁶⁷⁸⁹]*)[\s\u3000]+(.{2,})$/s)
  if (m) {
    const num = decodeSupDigits(m[1])
    if (num) return { blockIndex: blk.index, kind: 'sup', nums: [num], text: m[2].trim() }
  }

  // 3) 六角括号 〔1〕（如《历史与阶级意识》）
  m = raw.match(/^〔(\d{1,3})〕[\s\u3000:：]*(.{2,})$/s)
  if (m) {
    const num = Number(m[1])
    const txt = m[2].trim()
    // 三位数且正文较长、无引文特征者多为原书页码边码（如〔208〕），不是脚注
    if (num >= 100 && txt.length > 120 && !CITATION_HINT_RE.test(txt)) return null
    return { blockIndex: blk.index, kind: 'tortoise', nums: [m[1]], text: txt }
  }

  // 4) 方括号 [1] / [^1] / [注1]（如《哲学史讲演录》《法哲学原理》）
  m = raw.match(/^\[\^?(?:注|译注)?(\d{1,3})\][：:\s\u3000]*(.{2,})$/s)
  if (m) {
    return { blockIndex: blk.index, kind: 'bracket', nums: [m[1]], text: m[2].trim() }
  }

  // 5) 显式“注1：/注释1：/译注1：/原注1：/编者注1：/译者注1：/脚注1：”
  m = raw.match(/^(?:注释|译者注|译注|校注|原注|编者注|脚注|注)\s*(\d{1,3})[：:.、\s\u3000]+(.{2,})$/s)
  if (m) {
    return { blockIndex: blk.index, kind: 'explicit', nums: [m[1]], text: m[2].trim() }
  }

  // 6) 纯数字 + 空白/全角空格（如《策略与伦理》`1　《列宁》...`、`12 康德...`）
  // 仅当正文存在对应上标/括号引用时才会被绑定，绝不误伤普通编号段落
  m = raw.match(/^(\d{1,3})[\s\u3000]+([^\d\s].{3,})$/s)
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 300) {
    return { blockIndex: blk.index, kind: 'numspace', nums: [m[1]], text: m[2].trim() }
  }

  return null
}

function isDedicatedNotesChapter(blocks: ContentBlock[]): boolean {
  if (blocks.length === 0) return false
  const firstH = blocks.find((b) => b.type === 'heading')
  if (firstH && /^(?:注释|译者注|译注|尾注|脚注|编者注|注)(?:（续\s*\d+）)?$/.test(firstH.text.trim())) {
    return true
  }
  const nonEmpty = blocks.filter((b) => b.type !== 'hr' && b.type !== 'heading')
  if (nonEmpty.length === 0) return false
  const defLike = nonEmpty.filter((b) => parseCandidateDef(b) !== null).length
  return defLike / nonEmpty.length >= 0.72
}

/**
 * 精准解析整章的句内注脚与【译注】：
 * - 支持同一章多页重复的 ①②③ 按就近原则精确配对，不再互相覆盖；
 * - 支持 ①..㉚、[1]/[^1]、〔1〕、¹²³、注1：、1　及【译注】全部 7 种格式；
 * - 将已绑定到句子的脚注定义块、断行续接块与孤立“注释”分隔标题全部收纳进 hiddenBlockIndices，
 *   消除“句中已有注脚、下文又以正文重复显现一遍”的冗余体验。
 */
export function resolveChapterFootnotes(blocks: ContentBlock[]): ResolvedChapterFootnotes {
  const entries = new Map<string, FootnoteEntry>()
  const blockRefMap = new Map<number, Map<string, string>>()
  const blockTrailingIds = new Map<number, string[]>()
  const hiddenBlockIndices = new Set<number>()

  if (!blocks || blocks.length === 0) {
    return { entries, blockRefMap, blockTrailingIds, hiddenBlockIndices }
  }

  // 优先加载构建期已结构化绑定在段落上的注脚与译注（零冗余正文重复）
  for (const blk of blocks) {
    if (blk.footnotes && blk.footnotes.length > 0) {
      for (const fn of blk.footnotes) {
        entries.set(fn.id, {
          id: fn.id,
          label: fn.label,
          kind: fn.kind,
          text: fn.text,
        })
      }
    }
  }

  const dedicatedNotes = isDedicatedNotesChapter(blocks)

  // Step 1: 收集全部候选脚注定义块与【译注】块
  const candidateDefs: CandidateDef[] = []
  const defByBlockIndex = new Map<number, CandidateDef>()
  const glossBlockIndices: number[] = []

  for (let idx = 0; idx < blocks.length; idx++) {
    const blk = blocks[idx]
    const raw = (blk.text || '').trim()
    if (!raw) continue
    if (raw.startsWith('【译注】')) {
      glossBlockIndices.push(idx)
      continue
    }
    const parsed = parseCandidateDef(blk)
    if (parsed) {
      const cand: CandidateDef = { ...parsed, continuationIndices: [] }
      candidateDefs.push(cand)
      defByBlockIndex.set(blk.index, cand)
    }
  }

  // 合并被 OCR 意外断行的脚注续接段（例如“① ...（译” + 紧邻下一行“文有改动）...”且再下一行是“② ...”）
  const continuationBlockSet = new Set<number>()
  for (let ci = 0; ci < candidateDefs.length; ci++) {
    const def = candidateDefs[ci]
    const arrIdx = blocks.findIndex((b) => b.index === def.blockIndex)
    if (arrIdx < 0) continue
    const nextBlk = blocks[arrIdx + 1]
    const nextNextBlk = blocks[arrIdx + 2]
    if (
      nextBlk &&
      nextBlk.type === 'paragraph' &&
      !defByBlockIndex.has(nextBlk.index) &&
      !nextBlk.text.trim().startsWith('【译注】') &&
      nextBlk.text.trim().length <= 220 &&
      !/[。！？.!?…”』」】）)]$/.test(def.text.trim()) &&
      nextNextBlk &&
      defByBlockIndex.has(nextNextBlk.index)
    ) {
      def.text = `${def.text}${nextBlk.text.trim()}`
      def.continuationIndices.push(nextBlk.index)
      continuationBlockSet.add(nextBlk.index)
    }
  }

  // Step 2: 将所有【译注】块转化为紧邻前一段句末的点击式「译注」注脚，并隐藏冗余块
  for (const arrIdx of glossBlockIndices) {
    const glossBlk = blocks[arrIdx]
    const glossText = glossBlk.text.trim().replace(/^【译注】\s*/, '').trim()
    if (!glossText) {
      hiddenBlockIndices.add(glossBlk.index)
      continue
    }
    // 找到前一个非隐藏、非译注的正文/引文/列表/标题块
    let targetBlk: ContentBlock | null = null
    for (let p = arrIdx - 1; p >= 0; p--) {
      const cand = blocks[p]
      if (cand.type === 'hr') continue
      if (hiddenBlockIndices.has(cand.index)) continue
      if (cand.text.trim().startsWith('【译注】')) continue
      targetBlk = cand
      break
    }
    if (targetBlk) {
      const entryId = `gloss_${glossBlk.index}`
      entries.set(entryId, {
        id: entryId,
        label: '译注',
        kind: 'gloss',
        text: glossText,
      })
      const list = blockTrailingIds.get(targetBlk.index) || []
      list.push(entryId)
      blockTrailingIds.set(targetBlk.index, list)
      hiddenBlockIndices.add(glossBlk.index)
    }
  }

  // 如果是专门的“注释”章节，正文全都是注释条文，不做隐藏折叠（仍允许译注折叠）
  if (dedicatedNotes) {
    return { entries, blockRefMap, blockTrailingIds, hiddenBlockIndices }
  }

  // Step 3: 扫描所有正文块中的行内注脚引用，并按“就近下文优先”精确绑定到对应脚注定义块
  const boundDefBlocks = new Set<number>()

  const isCompatibleKind = (refKind: 'circle' | 'sup' | 'tortoise' | 'bracket', defKind: DefKind): boolean => {
    if (refKind === defKind) return true
    if (defKind === 'explicit') return true
    if (refKind === 'sup' && (defKind === 'numspace' || defKind === 'bracket' || defKind === 'circle')) return true
    if (refKind === 'bracket' && (defKind === 'numspace' || defKind === 'sup')) return true
    if (refKind === 'circle' && defKind === 'numspace') return true
    return false
  }

  const findMatchingDef = (
    bodyBlockIndex: number,
    refKind: 'circle' | 'sup' | 'tortoise' | 'bracket',
    num: string
  ): CandidateDef | null => {
    // 优先向后寻找最近的匹配定义块（完美解决每页重置 ①②③ 的书！）
    let bestForward: CandidateDef | null = null
    let bestForwardSameKind: CandidateDef | null = null
    for (const def of candidateDefs) {
      if (def.blockIndex <= bodyBlockIndex) continue
      if (!def.nums.includes(num)) continue
      if (!isCompatibleKind(refKind, def.kind)) continue
      if (!bestForward) bestForward = def
      if (def.kind === refKind && !bestForwardSameKind) {
        bestForwardSameKind = def
        break
      }
    }
    if (bestForwardSameKind) return bestForwardSameKind
    if (bestForward) return bestForward

    // 极少数 OCR 排版把页底注提前了 1~3 段，允许极近回溯匹配
    for (let ci = candidateDefs.length - 1; ci >= 0; ci--) {
      const def = candidateDefs[ci]
      if (def.blockIndex >= bodyBlockIndex) continue
      if (bodyBlockIndex - def.blockIndex > 4) break
      if (!def.nums.includes(num)) continue
      if (!isCompatibleKind(refKind, def.kind)) continue
      return def
    }
    return null
  }

  for (const blk of blocks) {
    if (blk.type === 'hr' || blk.type === 'table') continue
    if (defByBlockIndex.has(blk.index)) continue
    if (continuationBlockSet.has(blk.index)) continue
    if (hiddenBlockIndices.has(blk.index)) continue

    const raw = blk.text || ''
    if (!raw) continue

    const refHits: Array<{ refKind: 'circle' | 'sup' | 'tortoise' | 'bracket'; num: string }> = []

    // ①..㉚
    for (const m of raw.matchAll(/([①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳㉑㉒㉓㉔㉕㉖㉗㉘㉙㉚])/g)) {
      const num = CIRCLED_NUM_MAP[m[1]]
      if (num) refHits.push({ refKind: 'circle', num })
    }
    // 〔1〕
    for (const m of raw.matchAll(/〔(\d{1,3})〕/g)) {
      refHits.push({ refKind: 'tortoise', num: m[1] })
    }
    // [1] / [^1]（跳过加粗页码 **[13]**）
    for (const m of raw.matchAll(/\[\^?(\d{1,3})\]/g)) {
      const pos = m.index ?? 0
      const before = raw.slice(Math.max(0, pos - 2), pos)
      const after = raw.slice(pos + m[0].length, pos + m[0].length + 2)
      if (before === '**' && after === '**') continue
      refHits.push({ refKind: 'bracket', num: m[1] })
    }
    // Unicode 上标 ¹²³（仅排除孤立数学变量平方如 " x²" / " y³"，不误拦 "1972⁸" / "Lacan¹" / "reason³"）
    for (const m of raw.matchAll(/([¹²³⁴⁵⁶⁷⁸⁹][⁰¹²³⁴⁵⁶⁷⁸⁹]*)/g)) {
      const pos = m.index ?? 0
      const prevCh = pos > 0 ? raw[pos - 1] : ''
      const prev2 = pos > 1 ? raw[pos - 2] : ''
      if ((m[1] === '²' || m[1] === '³') && /[xyzXYZ]/.test(prevCh) && !/[A-Za-z]/.test(prev2)) continue
      const num = decodeSupDigits(m[1])
      if (num) refHits.push({ refKind: 'sup', num })
    }

    if (refHits.length === 0) continue

    const refsForBlock = new Map<string, string>()
    for (const { refKind, num } of refHits) {
      const tokenKey = `${refKind}:${num}`
      if (refsForBlock.has(tokenKey)) continue
      const matched = findMatchingDef(blk.index, refKind, num)
      if (!matched) continue

      const entryId = `fn_${matched.blockIndex}_${num}`
      if (!entries.has(entryId)) {
        entries.set(entryId, {
          id: entryId,
          label: num,
          kind: 'footnote',
          text: matched.text,
        })
      }
      refsForBlock.set(tokenKey, entryId)
      boundDefBlocks.add(matched.blockIndex)
      hiddenBlockIndices.add(matched.blockIndex)
      for (const cIdx of matched.continuationIndices) {
        hiddenBlockIndices.add(cIdx)
      }
    }

    if (refsForBlock.size > 0) {
      blockRefMap.set(blk.index, refsForBlock)
    }
  }

  // Step 4: 兜底收纳明显的“页底未匹配引用型脚注”（例如 OCR 把行内 ① 误识为 ®，导致下行 ①《形而上学》孤立）
  for (const def of candidateDefs) {
    if (boundDefBlocks.has(def.blockIndex)) continue
    if (def.kind !== 'circle' && def.kind !== 'sup' && def.kind !== 'explicit') continue
    if (!CITATION_HINT_RE.test(def.text)) continue

    const arrIdx = blocks.findIndex((b) => b.index === def.blockIndex)
    if (arrIdx <= 0) continue
    // 找紧邻的前一个可见正文段
    let prevBody: ContentBlock | null = null
    for (let p = arrIdx - 1; p >= 0; p--) {
      const cand = blocks[p]
      if (cand.type === 'hr' || cand.type === 'heading') break
      if (hiddenBlockIndices.has(cand.index) || defByBlockIndex.has(cand.index) || continuationBlockSet.has(cand.index)) {
        continue
      }
      if (cand.text.trim().length >= 20) {
        prevBody = cand
        break
      }
    }
    if (!prevBody) continue

    const label = def.nums.join('/')
    const entryId = `fn_${def.blockIndex}_${label}`
    entries.set(entryId, {
      id: entryId,
      label,
      kind: 'footnote',
      text: def.text,
    })
    const list = blockTrailingIds.get(prevBody.index) || []
    list.push(entryId)
    blockTrailingIds.set(prevBody.index, list)
    boundDefBlocks.add(def.blockIndex)
    hiddenBlockIndices.add(def.blockIndex)
    for (const cIdx of def.continuationIndices) {
      hiddenBlockIndices.add(cIdx)
    }
  }

  // Step 5: 若存在孤立的“注释 / 注释：”分隔块，且其下方紧跟的所有脚注块均已折叠隐藏，则一并隐藏该空标题
  for (let idx = 0; idx < blocks.length; idx++) {
    const blk = blocks[idx]
    if (hiddenBlockIndices.has(blk.index)) continue
    if (!NOTE_SECTION_HEADER_RE.test((blk.text || '').trim())) continue
    let sawHiddenNote = false
    let sawVisibleBody = false
    for (let j = idx + 1; j < blocks.length; j++) {
      const nb = blocks[j]
      if (nb.type === 'heading' && !NOTE_SECTION_HEADER_RE.test((nb.text || '').trim())) break
      if (nb.type === 'hr') continue
      if (hiddenBlockIndices.has(nb.index)) {
        sawHiddenNote = true
      } else {
        sawVisibleBody = true
        break
      }
    }
    if (sawHiddenNote && !sawVisibleBody) {
      hiddenBlockIndices.add(blk.index)
    }
  }

  return { entries, blockRefMap, blockTrailingIds, hiddenBlockIndices }
}

/**
 * 为指定正文块的 HTML 注入可点击学术注脚角标（含行内 ①/[1]/〔1〕/¹ 与段末附加的「译注」/注脚徽标）
 */
export function enhanceBlockFootnotesHtml(
  rawHtml: string,
  blockIndex: number,
  resolved: ResolvedChapterFootnotes
): string {
  if (!rawHtml) return rawHtml
  const refsForBlock = resolved.blockRefMap.get(blockIndex)
  const trailingIds = resolved.blockTrailingIds.get(blockIndex)
  if ((!refsForBlock || refsForBlock.size === 0) && (!trailingIds || trailingIds.length === 0)) {
    return rawHtml
  }

  let html = rawHtml

  if (refsForBlock && refsForBlock.size > 0) {
    // 1) 增强已有的 <sup class="fn-ref">[1]</sup>
    html = html.replace(
      /<sup([^>]*)>(\s*\[?\^?(\d{1,3})\]?\s*)<\/sup>/g,
      (full, attrs: string, inner: string, num: string) => {
        const entryId = refsForBlock.get(`bracket:${num}`)
        if (!entryId || attrs.includes('data-fn-key')) return full
        return `<sup${attrs} data-fn-key="${entryId}" class="fn-ref fn-clickable" title="点击查看脚注 [${num}]">${inner}</sup>`
      }
    )

    // 2) 仅对非 HTML 标签的纯文本片段替换 ①、〔1〕、[1]、¹²³
    const parts = html.split(/(<[^>]+>)/g)
    let inSup = false
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      if (part.startsWith('<')) {
        if (/^<sup\b/i.test(part)) inSup = true
        else if (/^<\/sup>/i.test(part)) inSup = false
        continue
      }
      if (inSup || !part) continue

      let updated = part.replace(/\[\^?(\d{1,3})\]/g, (m, num: string) => {
        const entryId = refsForBlock.get(`bracket:${num}`)
        if (!entryId) return m
        return `<sup class="fn-ref fn-clickable" data-fn-key="${entryId}" title="点击查看脚注 [${num}]">[${num}]</sup>`
      })
      updated = updated.replace(/〔(\d{1,3})〕/g, (m, num: string) => {
        const entryId = refsForBlock.get(`tortoise:${num}`)
        if (!entryId) return m
        return `<sup class="fn-ref fn-clickable" data-fn-key="${entryId}" title="点击查看脚注 [${num}]">[${num}]</sup>`
      })
      updated = updated.replace(/([①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳㉑㉒㉓㉔㉕㉖㉗㉘㉙㉚])/g, (m, sym: string) => {
        const num = CIRCLED_NUM_MAP[sym]
        const entryId = num ? refsForBlock.get(`circle:${num}`) : undefined
        if (!entryId) return m
        return `<sup class="fn-ref fn-clickable" data-fn-key="${entryId}" title="点击查看脚注 ${sym}">${sym}</sup>`
      })
      updated = updated.replace(/([¹²³⁴⁵⁶⁷⁸⁹][⁰¹²³⁴⁵⁶⁷⁸⁹]*)/g, (m, supStr: string) => {
        const num = decodeSupDigits(supStr)
        const entryId = num ? refsForBlock.get(`sup:${num}`) : undefined
        if (!entryId) return m
        return `<sup class="fn-ref fn-clickable" data-fn-key="${entryId}" title="点击查看脚注 [${num}]">[${num}]</sup>`
      })
      parts[i] = updated
    }
    html = parts.join('')
  }

  // 3) 附加段末【译注】或兜底注脚角标
  if (trailingIds && trailingIds.length > 0) {
    const badges = trailingIds
      .map((entryId) => {
        const entry = resolved.entries.get(entryId)
        if (!entry) return ''
        if (entry.kind === 'gloss') {
          return `<sup class="fn-ref fn-clickable fn-gloss" data-fn-key="${entryId}" title="点击查看中文译注">译注</sup>`
        }
        return `<sup class="fn-ref fn-clickable" data-fn-key="${entryId}" title="点击查看脚注 [${entry.label}]">[${entry.label}]</sup>`
      })
      .join('')
    html += badges
  }

  return html
}

/** 兼容旧导出 */
export function extractChapterFootnotes(blocks: ContentBlock[]): Map<string, string> {
  const resolved = resolveChapterFootnotes(blocks)
  const out = new Map<string, string>()
  resolved.entries.forEach((v, k) => out.set(k, v.text))
  return out
}

export function enhanceFootnotesHtml(rawHtml: string, _footnoteMap: Map<string, string>): string {
  return rawHtml
}

const NON_SOURCE_TEXT_SELECTOR = '.user-hl-note-dot, .bilingual-para-box, .bilingual-heading-sub'

/**
 * 计算选区在指定段落元素内的精确纯文本字符偏移量
 * 自动排除 .user-hl-note-dot 批注圆点、平行译文块与双语副标题，
 * 并通过 Range.comparePoint 精确支持端点落在元素节点/跨段落边界/已有划线边界的场景。
 */
export function getSelectionOffsetsInBlock(
  blockEl: HTMLElement,
  range: Range
): { startOffset: number; endOffset: number; text: string } | null {
  const rootEl = blockEl.querySelector<HTMLElement>('[data-block-content="true"]') || blockEl
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (parent && parent.closest(NON_SOURCE_TEXT_SELECTOR)) {
        return NodeFilter.FILTER_REJECT
      }
      return NodeFilter.FILTER_ACCEPT
    },
  })

  let offset = 0
  let startOffset = -1
  let endOffset = -1
  let collected = ''
  let compareFailed = false

  let current = walker.nextNode() as Text | null
  while (current) {
    const textVal = current.nodeValue || ''
    const len = textVal.length

    if (len > 0) {
      let cmpStart = 0
      let cmpEnd = 0
      let ok = true
      try {
        cmpStart = range.comparePoint(current, 0)
        cmpEnd = range.comparePoint(current, len)
      } catch {
        ok = false
        compareFailed = true
      }

      if (ok) {
        if (cmpStart > 0) {
          break
        }
        if (cmpEnd >= 0) {
          const localStart =
            current === range.startContainer ? Math.min(Math.max(0, range.startOffset), len) : 0
          const localEnd =
            current === range.endContainer ? Math.min(Math.max(0, range.endOffset), len) : len
          if (localEnd > localStart) {
            if (startOffset < 0) {
              startOffset = offset + localStart
            }
            endOffset = offset + localEnd
            collected += textVal.slice(localStart, localEnd)
          }
        }
      }
    }

    offset += len
    current = walker.nextNode() as Text | null
  }

  // 仅在 comparePoint 异常时走纯文本匹配兜底
  if (compareFailed && (startOffset < 0 || endOffset <= startOffset)) {
    const raw = range.toString().trim()
    if (!raw) return null
    const fullText = getCleanBlockText(rootEl)
    const idx = fullText.indexOf(raw)
    if (idx < 0) return null
    return { startOffset: idx, endOffset: idx + raw.length, text: raw }
  }

  if (startOffset < 0 || endOffset <= startOffset) return null

  const trimmed = collected.trim()
  if (!trimmed) return null
  const leadTrim = collected.length - collected.trimStart().length
  const finalStart = startOffset + Math.max(0, leadTrim)
  const finalEnd = finalStart + trimmed.length
  return { startOffset: finalStart, endOffset: finalEnd, text: trimmed }
}

function getCleanBlockText(el: HTMLElement): string {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (parent && parent.closest(NON_SOURCE_TEXT_SELECTOR)) {
        return NodeFilter.FILTER_REJECT
      }
      return NodeFilter.FILTER_ACCEPT
    },
  })
  let out = ''
  let n = walker.nextNode()
  while (n) {
    out += n.nodeValue || ''
    n = walker.nextNode()
  }
  return out
}

interface ResolvedHighlightSpan {
  start: number
  end: number
  item: HighlightItem
  order: number
}

interface PaintHighlightSegment {
  start: number
  end: number
  item: HighlightItem
}

/** 在 fullText 中寻找与参考偏移量 refPos 最近的精确匹配下标 */
function findClosestOccurrence(fullText: string, needle: string, refPos: number): number {
  if (!needle) return -1
  let bestIdx = -1
  let bestDist = Infinity
  let from = 0
  while (from <= fullText.length - needle.length) {
    const idx = fullText.indexOf(needle, from)
    if (idx < 0) break
    const dist = Math.abs(idx - refPos)
    if (dist < bestDist) {
      bestDist = dist
      bestIdx = idx
    }
    from = idx + 1
  }
  return bestIdx
}

/**
 * 对同一小区间上的多条重叠高亮进行确定性优先级裁决：
 * 1) 严格嵌套时保留内层较短高亮（防止大段划线把句内关键词批注吞没）；
 * 2) 交叉重叠或完全重合时优先显示最新创建/编辑的高亮（updatedAt/createdAt 较新者）。
 */
function pickWinningHighlight(covering: ResolvedHighlightSpan[]): ResolvedHighlightSpan {
  if (covering.length === 1) return covering[0]

  // 先筛出不被其他候选严格包含的“极小区间”（偏序极小元，完全与输入顺序无关）
  const minimal = covering.filter(
    (a) =>
      !covering.some(
        (b) =>
          b !== a &&
          a.start <= b.start &&
          b.end <= a.end &&
          b.end - b.start < a.end - a.start
      )
  )
  const pool = minimal.length > 0 ? minimal : covering

  let best = pool[0]
  for (let i = 1; i < pool.length; i++) {
    const cand = pool[i]
    const candTs = cand.item.updatedAt || cand.item.createdAt || 0
    const bestTs = best.item.updatedAt || best.item.createdAt || 0
    if (candTs !== bestTs) {
      if (candTs > bestTs) best = cand
      continue
    }
    const candLen = cand.end - cand.start
    const bestLen = best.end - best.start
    if (candLen !== bestLen) {
      if (candLen < bestLen) best = cand
      continue
    }
    if (cand.item.id > best.item.id || (cand.item.id === best.item.id && cand.order > best.order)) {
      best = cand
    }
  }
  return best
}

/**
 * 将同段落全部划线（支持同段多条、紧邻、部分重叠与嵌套划线）扫描拆分为
 * 互不重叠的渲染分段 + 每条带批注划线的唯一「注」角标锚点。
 */
function buildHighlightPaintPlan(
  resolved: ResolvedHighlightSpan[]
): { segments: PaintHighlightSegment[]; dotsByPos: Map<number, HighlightItem[]> } {
  const pointSet = new Set<number>()
  for (const r of resolved) {
    pointSet.add(r.start)
    pointSet.add(r.end)
  }
  const pts = Array.from(pointSet).sort((a, b) => a - b)

  const rawSegments: PaintHighlightSegment[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    if (b <= a) continue
    const covering = resolved.filter((r) => r.start <= a && r.end >= b)
    if (covering.length === 0) continue
    const winner = pickWinningHighlight(covering)
    const prev = rawSegments[rawSegments.length - 1]
    if (prev && prev.end === a && prev.item.id === winner.item.id) {
      prev.end = b
    } else {
      rawSegments.push({ start: a, end: b, item: winner.item })
    }
  }

  // 记录每条高亮最后一个可见 <mark> 分段的结束偏移，确保批注圆点紧贴对应高亮末尾且每条仅出现一次
  const lastVisibleEndById = new Map<string, number>()
  for (const seg of rawSegments) {
    lastVisibleEndById.set(seg.item.id, seg.end)
  }

  const dotsByPos = new Map<number, HighlightItem[]>()
  const addedDotIds = new Set<string>()
  const notedOrdered = [...resolved]
    .filter((r) => Boolean(r.item.note && r.item.note.trim()))
    .sort((a, b) => a.end - b.end || a.start - b.start || (a.item.createdAt || 0) - (b.item.createdAt || 0))

  for (const r of notedOrdered) {
    if (addedDotIds.has(r.item.id)) continue
    addedDotIds.add(r.item.id)
    const dotPos = lastVisibleEndById.get(r.item.id) ?? r.end
    const arr = dotsByPos.get(dotPos) || []
    arr.push(r.item)
    dotsByPos.set(dotPos, arr)
  }

  return { segments: rawSegments, dotsByPos }
}

/**
 * 在保留原有内联 HTML（粗体、斜体、脚注角标）的前提下，
 * 精确地为同一段落内的任意多条、相邻、重叠或嵌套划线注入 <mark class="user-hl hl-xxx"> 与行内「注」角标。
 * 每个 DOM Text 节点仅单次扫描并一次性替换，彻底杜绝多条划线互相覆盖或静默丢失。
 */
export function applyInlineHighlightsToHtml(
  rawHtml: string,
  highlights: HighlightItem[]
): string {
  if (!highlights || highlights.length === 0 || typeof document === 'undefined') {
    return rawHtml
  }

  const container = document.createElement('div')
  container.innerHTML = rawHtml

  const fullText = container.textContent || ''
  if (!fullText) return rawHtml

  // 解析并规范化所有高亮区间（偏移有效但与摘录轻度漂移时自动就近纠偏）
  const resolved: ResolvedHighlightSpan[] = []
  for (let idx = 0; idx < highlights.length; idx++) {
    const h = highlights[idx]
    let s = typeof h.startOffset === 'number' && Number.isFinite(h.startOffset) ? Math.floor(h.startOffset) : -1
    let e = typeof h.endOffset === 'number' && Number.isFinite(h.endOffset) ? Math.floor(h.endOffset) : -1

    if (s >= 0 && e > s && e <= fullText.length) {
      if (h.text && fullText.slice(s, e) !== h.text) {
        const healed = findClosestOccurrence(fullText, h.text, s)
        if (healed >= 0) {
          s = healed
          e = Math.min(fullText.length, healed + h.text.length)
        }
      }
    } else if (h.text) {
      let found = fullText.indexOf(h.text)
      if (found < 0 && h.text.length > 60) {
        found = fullText.indexOf(h.text.slice(0, 60))
      }
      if (found >= 0) {
        s = found
        e = Math.min(fullText.length, found + h.text.length)
      }
    }

    s = Math.max(0, Math.min(fullText.length, s))
    e = Math.max(0, Math.min(fullText.length, e))
    if (e > s) {
      resolved.push({ start: s, end: e, item: h, order: idx })
    }
  }

  if (resolved.length === 0) return rawHtml

  const { segments, dotsByPos } = buildHighlightPaintPlan(resolved)
  if (segments.length === 0 && dotsByPos.size === 0) return rawHtml

  // 收集全部非空文本节点及其在 fullText 中的全局字符区间
  const textNodes: Array<{ node: Text; start: number; end: number }> = []
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  let pos = 0
  let cur = walker.nextNode() as Text | null
  while (cur) {
    const len = (cur.nodeValue || '').length
    if (len > 0) {
      textNodes.push({ node: cur, start: pos, end: pos + len })
      pos += len
    }
    cur = walker.nextNode() as Text | null
  }

  const allDotPositions = Array.from(dotsByPos.keys()).sort((a, b) => a - b)

  // 对每个 Text 节点仅执行一次左到右片段构建与一次性 replaceChild
  for (const tn of textNodes) {
    const overlappingSegs = segments.filter((seg) => seg.end > tn.start && seg.start < tn.end)
    const nodeDotPositions = allDotPositions.filter((p) => p > tn.start && p <= tn.end)

    if (overlappingSegs.length === 0 && nodeDotPositions.length === 0) {
      continue
    }

    const cutSet = new Set<number>([tn.start, tn.end])
    for (const seg of overlappingSegs) {
      cutSet.add(Math.max(tn.start, seg.start))
      cutSet.add(Math.min(tn.end, seg.end))
    }
    for (const dp of nodeDotPositions) {
      cutSet.add(dp)
    }
    const cuts = Array.from(cutSet).sort((a, b) => a - b)

    const origText = tn.node.nodeValue || ''
    const frag = document.createDocumentFragment()

    for (let ci = 0; ci < cuts.length - 1; ci++) {
      const subStart = cuts[ci]
      const subEnd = cuts[ci + 1]
      if (subEnd <= subStart) continue

      const slice = origText.slice(subStart - tn.start, subEnd - tn.start)
      const seg = overlappingSegs.find((s) => s.start <= subStart && s.end >= subEnd)

      if (seg) {
        const mark = document.createElement('mark')
        const styleClass = seg.item.style === 'underline' ? 'hl-style-underline' : 'hl-style-highlight'
        mark.className = `user-hl hl-${seg.item.color} ${styleClass}`
        mark.setAttribute('data-hl-id', seg.item.id)
        mark.textContent = slice
        frag.appendChild(mark)
      } else {
        frag.appendChild(document.createTextNode(slice))
      }

      const dotsHere = dotsByPos.get(subEnd)
      if (dotsHere && dotsHere.length > 0) {
        for (const dotItem of dotsHere) {
          const dot = document.createElement('span')
          dot.className = 'user-hl-note-dot'
          dot.setAttribute('data-hl-id', dotItem.id)
          dot.setAttribute('title', `批注：${dotItem.note}`)
          dot.textContent = '注'
          frag.appendChild(dot)
        }
      }
    }

    tn.node.parentNode?.replaceChild(frag, tn.node)
  }

  return container.innerHTML
}

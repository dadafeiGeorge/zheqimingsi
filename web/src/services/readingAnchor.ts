import type { ChapterContent, ContentBlock, RawBlock, ReadingAnchor } from '../types'

/** 规范化文本：统一 Unicode 组合形式与换行符，保证跨平台哈希与引文一致 */
export function normalizeText(text: string): string {
  return text.normalize('NFC').replace(/\r\n?/g, '\n')
}

/** 提取用于跨版本定位的规范化摘录（最多 96 个 Unicode 字符） */
export function quoteText(text: string): string {
  return Array.from(normalizeText(text).replace(/\s+/gu, ' ').trim())
    .slice(0, 96)
    .join('')
}

/** 确定性 JSON 序列化（键按字典序排列），供内容指纹与未来同步协议共用 */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']'
  if (value && typeof value === 'object') {
    return (
      '{' +
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => JSON.stringify(k) + ':' + stableJson(v))
        .join(',') +
      '}'
    )
  }
  return JSON.stringify(value)
}

/** 纯 JS SHA-256 兜底（当非 HTTPS 局域网调试或旧 WebView 缺少 crypto.subtle 时确保永不报错） */
function sha256Fallback(bytes: Uint8Array): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ])
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ])
  const bitLen = bytes.length * 8
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64
  const padded = new Uint8Array(paddedLen)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false)
  view.setUint32(paddedLen - 4, bitLen >>> 0, false)

  const W = new Uint32Array(64)
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4, false)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3)
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10)
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, h] = H
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0
      h = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    H[0] = (H[0] + a) >>> 0
    H[1] = (H[1] + b) >>> 0
    H[2] = (H[2] + c) >>> 0
    H[3] = (H[3] + d) >>> 0
    H[4] = (H[4] + e) >>> 0
    H[5] = (H[5] + f) >>> 0
    H[6] = (H[6] + g) >>> 0
    H[7] = (H[7] + h) >>> 0
  }
  return Array.from(H)
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('')
}

/** 计算 UTF-8 字符串的 SHA-256 十六进制摘要 */
export async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', bytes)
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
    } catch {
      // 非安全上下文等场景自动回退纯 JS 实现
    }
  }
  return sha256Fallback(bytes)
}

/** 计算章节正文内容版本指纹（同一版本按段落号直达，改版后退回摘录定位） */
export function chapterEdition(chapter: ChapterContent): Promise<string> {
  return sha256(
    JSON.stringify([
      normalizeText(chapter.title),
      chapter.blocks.map((b) => [b.type, normalizeText(b.text), b.subText && normalizeText(b.subText), b.langRole]),
    ])
  )
}

export interface BookArchive {
  schema: 1
  chapters: Array<{ title: string; level: number; blocks: RawBlock[] }>
}

const RAW_BLOCK_TYPES = {
  heading: 'h',
  paragraph: 'p',
  quote: 'q',
  list: 'l',
  table: 't',
  hr: 'r',
} as const

/** 将章节正文序列化为与未来跨端同步完全兼容的结构化纯文本归档（不含不可信 HTML） */
export function buildBookArchive(chapters: ChapterContent[]): BookArchive {
  return {
    schema: 1,
    chapters: chapters.map((ch) => ({
      title: normalizeText(ch.title),
      level: ch.level || 1,
      blocks: ch.blocks.map((block) => {
        const raw: RawBlock = { y: RAW_BLOCK_TYPES[block.type], t: normalizeText(block.text) }
        if (block.level !== undefined) raw.l = block.level
        if (block.subText) raw.s = normalizeText(block.subText)
        if (block.langRole) raw.m = block.langRole
        if (block.footnotes?.length) {
          raw.f = block.footnotes.map((fn) => ({
            l: fn.label,
            k: fn.kind === 'gloss' ? 'gloss' : 'fn',
            t: fn.text,
          }))
          raw.t += raw.f.map((_, i) => `⟦fn:${i}⟧`).join('')
        }
        return raw
      }),
    })),
  }
}

/** 计算自导书内容的稳定身份标识（custom:<sha256>），用于本地去重与未来跨端书籍关联 */
export async function computeCustomBookSyncKey(chapters: ChapterContent[]): Promise<string> {
  const archive = buildBookArchive(chapters)
  const hash = await sha256(stableJson(archive))
  return `custom:${hash}`
}

/** 获取滚动容器内当前读者视线最上方正在阅读的段落索引（过滤顶部仅露出几像素的边缘段） */
export function visibleBlockIndex(container: HTMLElement): number | undefined {
  const view = container.getBoundingClientRect()
  const edgeThreshold = Math.min(18, Math.max(6, view.height * 0.02))
  let firstIntersecting: number | undefined
  for (const el of Array.from(container.querySelectorAll<HTMLElement>('[data-block-index]'))) {
    const box = el.getBoundingClientRect()
    if (box.bottom > view.top + 1 && box.top < view.bottom && box.right > view.left && box.left < view.right) {
      const index = Number(el.dataset.blockIndex)
      if (!Number.isInteger(index) || index < 0) continue
      if (firstIntersecting === undefined) firstIntersecting = index
      if (box.bottom > view.top + edgeThreshold) {
        return index
      }
    }
  }
  return firstIntersecting
}

/** 根据锚点解析目标段落：同版本直达，正文改版时在章节内寻找唯一摘录匹配 */
export function resolveBlock(anchor: ReadingAnchor, edition: string, blocks: ContentBlock[]): number | undefined {
  if (anchor.edition === edition && blocks.some((b) => b.index === anchor.blockIndex)) {
    return anchor.blockIndex
  }
  const quote = quoteText(anchor.quote)
  if (!quote) return undefined
  const matches = blocks.filter((b) =>
    [b.text, b.speakText].some((text) => normalizeText(text).replace(/\s+/gu, ' ').includes(quote))
  )
  return matches.length === 1 ? matches[0].index : undefined
}

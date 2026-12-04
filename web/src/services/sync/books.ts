import type { RawBlock } from '../../types'
import type { StoredCustomBook } from '../storage'
import { buildBookArchive, sha256, stableJson, type BookArchive } from '../readingAnchor'
import { davFailure, hashPattern, type BookDescriptor, type Request } from './protocol'

export type { BookArchive }

export function archiveBook(book: StoredCustomBook): BookArchive {
  return buildBookArchive(book.chapters)
}

export function parseArchive(body: string): BookArchive {
  if (new TextEncoder().encode(body).byteLength > 64 * 1024 * 1024) {
    throw new Error('图书正文超过 64 MiB')
  }
  const doc = JSON.parse(body)
  if (doc?.schema !== 1 || !Array.isArray(doc.chapters) || !doc.chapters.length) {
    throw new Error('图书正文格式无效')
  }
  const chapters = doc.chapters.map((chapter: any) => {
    if (
      typeof chapter?.title !== 'string' ||
      !Number.isInteger(chapter.level) ||
      chapter.level < 1 ||
      !Array.isArray(chapter.blocks)
    ) {
      throw new Error('图书章节格式无效')
    }
    const blocks = chapter.blocks.map((raw: any): RawBlock => {
      if (!raw || !['h', 'p', 'q', 'l', 't', 'r'].includes(raw.y) || typeof raw.t !== 'string') {
        throw new Error('图书段落格式无效')
      }
      const block: RawBlock = { y: raw.y, t: raw.t }
      if (raw.l !== undefined) {
        if (!Number.isInteger(raw.l) || raw.l < 1) throw new Error('图书标题级别无效')
        block.l = raw.l
      }
      if (raw.s !== undefined) {
        if (typeof raw.s !== 'string') throw new Error('图书对照文本无效')
        block.s = raw.s
      }
      if (raw.m !== undefined) {
        if (!['en', 'zh'].includes(raw.m)) throw new Error('图书语言标记无效')
        block.m = raw.m
      }
      if (raw.f !== undefined) {
        if (
          !Array.isArray(raw.f) ||
          raw.f.some((f: any) => !f || typeof f.l !== 'string' || typeof f.t !== 'string' || !['fn', 'gloss'].includes(f.k))
        ) {
          throw new Error('图书脚注格式无效')
        }
        block.f = raw.f.map((f: any) => ({ l: f.l, t: f.t, k: f.k }))
      }
      return block
    })
    return { title: chapter.title, level: chapter.level, blocks }
  })
  return { schema: 1, chapters }
}

export async function archiveHash(archive: BookArchive): Promise<string> {
  return sha256(stableJson(archive))
}

export async function downloadBook(
  directory: string,
  descriptor: BookDescriptor,
  request: Request
): Promise<BookArchive> {
  if (!descriptor.hash || !hashPattern.test(descriptor.hash)) {
    throw new Error('图书校验值无效')
  }
  const response = await request({
    url: directory + 'book-' + descriptor.hash + '.json',
    method: 'GET',
    headers: {},
  })
  if (response.status !== 200) throw davFailure(response)
  const archive = parseArchive(response.body)
  if ((await archiveHash(archive)) !== descriptor.hash) {
    throw new Error('图书正文校验失败，请在原设备重新同步')
  }
  return archive
}

export async function uploadBook(
  directory: string,
  descriptor: BookDescriptor,
  archive: BookArchive,
  request: Request
) {
  const body = stableJson(archive)
  parseArchive(body)
  if ((await archiveHash(archive)) !== descriptor.hash) {
    throw new Error('本机图书内容与校验值不一致')
  }
  const url = directory + 'book-' + descriptor.hash + '.json'
  const existing = await request({ url, method: 'GET', headers: {} })
  if (existing.status === 200) {
    if ((await archiveHash(parseArchive(existing.body))) !== descriptor.hash) {
      throw new Error('远端图书校验失败')
    }
    return
  }
  if (existing.status !== 404) throw davFailure(existing)

  const baseHeaders: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8' }
  let saved = await request({
    url,
    method: 'PUT',
    headers: { ...baseHeaders, 'If-None-Match': '*' },
    body,
  })
  // 图书文件按内容 SHA-256 寻址，服务端不支持 If-None-Match 时可安全降级直写
  if ([400, 405, 501].includes(saved.status)) {
    saved = await request({ url, method: 'PUT', headers: baseHeaders, body })
  }
  if (saved.status === 412) {
    await downloadBook(directory, descriptor, request)
    return
  }
  if (![200, 201, 204].includes(saved.status)) throw davFailure(saved)
}

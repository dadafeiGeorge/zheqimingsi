import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  BookmarkPlus,
  Check,
  ChevronDown,
  Copy,
  Languages,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  NotebookPen,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Square,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react'
import type { AiConversation, AiMessage, AiSettings, HighlightItem } from '../types'
import { streamAiChat, type ChatTurn } from '../services/aiService'
import { notifyToast, registerBackHandler, triggerHaptic } from '../services/platform'
import { tx, useUiLang } from '../services/i18n'

export interface AiReadingContext {
  bookId?: string
  bookTitle?: string
  author?: string
  chapterIndex?: number
  chapterTitle?: string
  selectedText?: string
}

export interface AiSaveNoteMeta {
  userQuestion?: string
  bookId?: string
  bookTitle?: string
  chapterTitle?: string
  convTitle?: string
}

interface AiAssistantPanelProps {
  variant: 'page' | 'drawer' | 'split'
  aiSettings: AiSettings
  conversations: AiConversation[]
  onSaveConversations: (next: AiConversation[]) => void
  readingContext?: AiReadingContext | null
  onClearQuote?: () => void
  onOpenAiSettings: () => void
  onOpenTranslationSettings?: () => void
  notes?: HighlightItem[]
  onSaveAsNote?: (content: string, quoteText?: string, meta?: AiSaveNoteMeta) => void
  onClose?: () => void
}

const QUICK_PROMPTS_WITH_QUOTE = [
  { label: '深度解读', prompt: '请深度解读这段话的哲学含义、核心概念及其在哲学史中的意义。' },
  { label: '翻译并解析', prompt: '请将这段内容准确翻译为流畅中文，并逐一解析其中关键术语的原词与学术意涵。' },
  { label: '提炼论点', prompt: '请用清晰的结构化要点提炼这段话的核心论点、前提假设与论证逻辑。' },
  { label: '批判追问', prompt: '请对这段论述提出 2-3 个有深度的批判性思考问题，并指出可对照阅读的哲学家观点。' },
]

interface PromptSuggestionItem {
  label: string
  prompt: string
}

const PROMPT_SUGGESTIONS_POOL: PromptSuggestionItem[] = [
  { label: '康德先验哲学', prompt: '请用通俗且严谨的方式梳理康德《纯粹理性批判》中“先验感性论”与“先验逻辑”的核心区别。' },
  { label: '黑格尔扬弃', prompt: '黑格尔哲学中的“扬弃（Aufhebung）”包含哪三重含义？请结合辩证法举例说明。' },
  { label: '海德格尔此在', prompt: '如何理解海德格尔《存在与时间》中的“此在（Dasein）”与“在世界之中存在”？' },
  { label: '马克思异化劳动', prompt: '请梳理马克思《1844年经济学哲学手稿》中异化劳动的四重规定。' },
  { label: '柏拉图洞穴寓言', prompt: '柏拉图《理想国》中的“洞穴寓言”如何分层展现认识论与存在论的对应关系？' },
  { label: '亚里士多德四因说', prompt: '请用具体例子拆解亚里士多德的质料因、形式因、动力因与目的因，以及它与近代科学因果观的差异。' },
  { label: '笛卡尔我思故我在', prompt: '笛卡尔为何要通过“普遍怀疑”才能抵达“我思故我在”？它如何奠基了近代主体哲学？' },
  { label: '斯宾诺莎实体与样式', prompt: '如何理解斯宾诺莎《伦理学》中“神即自然”、实体、属性与样式三者的逻辑关系？' },
  { label: '休谟因果怀疑论', prompt: '休谟如何通过“习惯联想”质疑因果必然性？这又为何把康德从“独断论的迷梦”中惊醒？' },
  { label: '康德绝对命令', prompt: '康德实践哲学中的“绝对命令”有哪几种经典表述？它与功利主义道德观的根本分歧在哪？' },
  { label: '黑格尔主奴辩证法', prompt: '请解析黑格尔《精神现象学》中“主奴辩证法”如何通过劳动与承认发生反转。' },
  { label: '谢林自由本质', prompt: '谢林《关于人类自由之本质的哲学探究》为何把恶的可能性视为人类自由的核心考验？' },
  { label: '费希特自我设定', prompt: '费希特《全部知识学的基础》中“自我设定自身”与“自我设定非我”究竟在解决什么哲学难题？' },
  { label: '尼采权力意志', prompt: '尼采所说的“权力意志”与“永恒轮回”是否意味着强权崇拜？请澄清其生命哲学原意。' },
  { label: '胡塞尔现象学还原', prompt: '胡塞尔的“悬搁（Epoché）”与“先验还原”分别做什么？为何说意识总是“关于某物的意识”？' },
  { label: '萨特存在先于本质', prompt: '萨特提出“存在先于本质”与“人注定是自由的”，为什么自由反而会带来焦虑与自欺？' },
  { label: '阿尔都塞意识形态询唤', prompt: '请解释阿尔都塞“意识形态国家机器”与“询唤（Interpellation）”如何把个体塑造成主体。' },
  { label: '阿多诺否定的辩证法', prompt: '阿多诺为何批判黑格尔式的同一性哲学，并强调“非同一性”在《否定的辩证法》中的核心地位？' },
  { label: '福柯知识型与规训权力', prompt: '福柯如何将权力从“压制性的法律”重新理解为“生产性的规训与微观机制”？' },
  { label: '拉康三界秩序', prompt: '请简明区分拉康精神分析中的“想象界、象征界与实在界”，以及“镜像阶段”的意义。' },
  { label: '德里达延异与解构', prompt: '德里达造词“延异（Différance）”如何同时指向空间差异与时间延迟，并瓦解逻各斯中心主义？' },
  { label: '齐泽克意识形态犬儒', prompt: '齐泽克为何说当代意识形态不是“他们不知道自己在做什么”，而是“他们很清楚，但依然照做”？' },
  { label: '维特根斯坦语言游戏', prompt: '前期《逻辑哲学论》的图像论与后期《哲学研究》的“语言游戏”“家族相似”之间发生了什么转向？' },
  { label: '庄子齐物与逍遥', prompt: '《庄子·齐物论》中的“物化”与“吾丧我”如何超越主客二元对立，通向精神的逍遥？' },
]

const SHOW_SUGGESTIONS_KEY = 'lumen_ai_show_suggestions_v1'

function pickRandomSuggestions(excludeLabels: string[] = [], count = 4): PromptSuggestionItem[] {
  const excluded = new Set(excludeLabels)
  const fresh = PROMPT_SUGGESTIONS_POOL.filter((item) => !excluded.has(item.label))
  const source = fresh.length >= count ? [...fresh] : [...PROMPT_SUGGESTIONS_POOL]
  for (let i = source.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = source[i]
    source[i] = source[j]
    source[j] = tmp
  }
  return source.slice(0, count)
}

/** 轻量安全的 Markdown 段落渲染（粗体、斜体、行内代码、标题、列表、引用、代码块） */
function renderSimpleMarkdown(md: string): string {
  const escaped = md
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

  const codeBlocks: string[] = []
  let s = escaped.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_, _lang, code) => {
    const idx = codeBlocks.length
    codeBlocks.push(
      `<pre class="my-2 p-2.5 rounded-xl overflow-x-auto text-[11px] font-mono leading-relaxed" style="background:var(--bg);border:1px solid var(--border)"><code>${code.trimEnd()}</code></pre>`
    )
    return `⟦CODE_${idx}⟧`
  })

  const lines = s.split('\n')
  const htmlLines: string[] = []
  let inList = false

  const formatInline = (line: string) =>
    line
      .replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded text-[0.9em] font-mono" style="background:var(--bg)">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>')

  for (const rawLine of lines) {
    const line = rawLine.trimEnd()
    if (!line.trim()) {
      if (inList) {
        htmlLines.push('</ul>')
        inList = false
      }
      htmlLines.push('<div class="h-1.5"></div>')
      continue
    }
    if (/^⟦CODE_\d+⟧$/.test(line.trim())) {
      if (inList) {
        htmlLines.push('</ul>')
        inList = false
      }
      htmlLines.push(line.trim())
      continue
    }
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/)
    if (hMatch) {
      if (inList) {
        htmlLines.push('</ul>')
        inList = false
      }
      htmlLines.push(`<div class="font-bold mt-2 mb-1 text-[1.03em]" style="color:var(--accent)">${formatInline(hMatch[2])}</div>`)
      continue
    }
    if (line.startsWith('&gt; ')) {
      if (inList) {
        htmlLines.push('</ul>')
        inList = false
      }
      htmlLines.push(
        `<blockquote class="my-1.5 pl-2.5 border-l-2 opacity-90" style="border-color:var(--accent)">${formatInline(line.slice(5))}</blockquote>`
      )
      continue
    }
    const liMatch = line.match(/^(?:[-*•]|\d+\.)\s+(.+)$/)
    if (liMatch) {
      if (!inList) {
        htmlLines.push('<ul class="list-disc pl-4 my-1 space-y-1">')
        inList = true
      }
      htmlLines.push(`<li>${formatInline(liMatch[1])}</li>`)
      continue
    }
    if (inList) {
      htmlLines.push('</ul>')
      inList = false
    }
    htmlLines.push(`<p class="my-0.5 leading-relaxed">${formatInline(line)}</p>`)
  }
  if (inList) htmlLines.push('</ul>')

  let out = htmlLines.join('')
  codeBlocks.forEach((blk, idx) => {
    out = out.replace(`⟦CODE_${idx}⟧`, blk)
  })
  return out
}

export const AiAssistantPanel: React.FC<AiAssistantPanelProps> = ({
  variant,
  aiSettings,
  conversations,
  onSaveConversations,
  readingContext,
  onClearQuote,
  onOpenAiSettings,
  onOpenTranslationSettings,
  notes = [],
  onSaveAsNote,
  onClose,
}) => {
  const [uiLang] = useUiLang()
  const [activeConvId, setActiveConvId] = useState<string>(() => conversations[0]?.id || '')
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null)
  const [showHistoryMobile, setShowHistoryMobile] = useState(false)
  // 提问灵感：默认折叠为轻盈「显示提问灵感」入口（可展开、一键随机切换、一键关闭）
  const [showSuggestions, setShowSuggestions] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SHOW_SUGGESTIONS_KEY) === '1'
    } catch {
      return false
    }
  })
  const [suggestions, setSuggestions] = useState<PromptSuggestionItem[]>(() =>
    PROMPT_SUGGESTIONS_POOL.slice(0, 4)
  )
  // 笔记选中录入（把笔记加入提问）
  const [showNotePicker, setShowNotePicker] = useState(false)
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([])

  const groupedNotes = useMemo(() => {
    const byEntry = new Map<string, { primary: HighlightItem; passages: HighlightItem[] }>()
    for (const h of notes) {
      const key = h.groupId || h.id
      const existing = byEntry.get(key)
      if (existing) {
        existing.passages.push(h)
        if (h.note?.trim()) existing.primary = h
      } else {
        byEntry.set(key, { primary: h, passages: [h] })
      }
    }
    const ordered = Array.from(byEntry.entries())
      .filter(([, item]) => Boolean(item.primary.note?.trim() || item.primary.text?.trim()))
      .sort(([, a], [, b]) => b.primary.createdAt - a.primary.createdAt)

    const byBook = new Map<
      string,
      { id: string; title: string; entries: Array<{ id: string; note: HighlightItem; text: string }> }
    >()
    for (const [id, { primary, passages }] of ordered) {
      let group = byBook.get(primary.bookId)
      if (!group) {
        group = { id: primary.bookId, title: primary.bookTitle || '未命名典籍', entries: [] }
        byBook.set(primary.bookId, group)
      }
      const joinedText = [...passages]
        .sort((a, b) => a.blockIndex - b.blockIndex)
        .map((p) => p.text)
        .join(' ')
      group.entries.push({ id, note: primary, text: joinedText })
    }
    return Array.from(byBook.values())
  }, [notes])

  const handleToggleSuggestions = (nextOpen: boolean) => {
    triggerHaptic()
    setShowSuggestions(nextOpen)
    try {
      if (nextOpen) localStorage.setItem(SHOW_SUGGESTIONS_KEY, '1')
      else localStorage.removeItem(SHOW_SUGGESTIONS_KEY)
    } catch {}
  }

  const handleShuffleSuggestions = () => {
    triggerHaptic()
    setSuggestions((prev) => pickRandomSuggestions(prev.map((p) => p.label), 4))
  }

  const handleInsertSelectedNotes = () => {
    if (selectedNoteIds.length === 0) return
    triggerHaptic()
    const picked: Array<{ title: string; chapter: string; text: string; note: string }> = []
    for (const grp of groupedNotes) {
      for (const entry of grp.entries) {
        if (selectedNoteIds.includes(entry.id)) {
          picked.push({
            title: grp.title,
            chapter: entry.note.chapterTitle,
            text: entry.text.trim(),
            note: entry.note.note.trim(),
          })
        }
      }
    }
    if (picked.length === 0) return
    const formatted = picked
      .map((item) => {
        const header = `【笔记摘录 · 《${item.title}》${item.chapter ? ` · ${item.chapter}` : ''}】`
        const parts = [header]
        if (item.text) parts.push(`原文：「${item.text}」`)
        if (item.note) parts.push(`批注：${item.note}`)
        return parts.join('\n')
      })
      .join('\n\n')
    setInput((prev) => (prev.trim() ? `${prev.trimEnd()}\n\n${formatted}\n` : `${formatted}\n`))
    setSelectedNoteIds([])
    setShowNotePicker(false)
    window.setTimeout(() => {
      inputRef.current?.focus()
    }, 30)
  }
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('lumen_ai_sidebar_open')
      if (saved === '0') return false
    } catch {}
    return true
  })
  const [drawerWidthVw, setDrawerWidthVw] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('lumen_ai_drawer_width_vw'))
      if (Number.isFinite(saved) && saved >= 22 && saved <= 62) return saved
    } catch {}
    return 38
  })
  const [resizingDrawer, setResizingDrawer] = useState(false)
  const [isDrawerExpanded, setIsDrawerExpanded] = useState(false)
  const resizeStateRef = useRef<{ startX: number; startVw: number } | null>(null)
  const widthBeforeExpandRef = useRef<number>(drawerWidthVw)
  const latestDrawerVwRef = useRef<number>(drawerWidthVw)
  latestDrawerVwRef.current = drawerWidthVw
  const isSidePanel = variant === 'drawer' || variant === 'split'

  const abortRef = useRef<AbortController | null>(null)
  const listEndRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || conversations[0] || null,
    [conversations, activeConvId]
  )

  const messages = activeConv?.messages || []
  const isConfigured = Boolean(aiSettings.apiKey.trim() || aiSettings.preset === 'ollama')

  useEffect(() => {
    if (!showHistoryMobile) return
    return registerBackHandler(75, () => {
      setShowHistoryMobile(false)
      return true
    })
  }, [showHistoryMobile])

  useEffect(() => {
    if (!showNotePicker) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowNotePicker(false)
    }
    window.addEventListener('keydown', onKeyDown)
    const unregBack = registerBackHandler(96, () => {
      setShowNotePicker(false)
      return true
    })
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      unregBack()
    }
  }, [showNotePicker])

  useEffect(() => {
    if (!isSidePanel || !onClose) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    const unregBack = registerBackHandler(95, () => {
      onClose()
      return true
    })
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      unregBack()
    }
  }, [isSidePanel, onClose])

  const toggleDesktopSidebar = () => {
    setDesktopSidebarOpen((prev) => {
      const next = !prev
      try {
        localStorage.setItem('lumen_ai_sidebar_open', next ? '1' : '0')
      } catch {}
      return next
    })
  }

  // AI 全页模式：Ctrl+B / Cmd+B 快捷收起或展开左侧对话栏
  useEffect(() => {
    if (variant !== 'page') return
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        toggleDesktopSidebar()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [variant])

  useEffect(() => {
    if (!resizingDrawer) return
    const prevUserSelect = document.body.style.userSelect
    const prevCursor = document.body.style.cursor
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'
    const onPointerMove = (e: PointerEvent) => {
      const st = resizeStateRef.current
      if (!st || !window.innerWidth) return
      const deltaVw = ((st.startX - e.clientX) / window.innerWidth) * 100
      // 保证左侧阅读正文至少保留 360px 舒适阅读宽度
      const maxAllowedVw = Math.min(62, Math.max(30, ((window.innerWidth - 360) / window.innerWidth) * 100))
      const nextVw = Math.max(22, Math.min(maxAllowedVw, Math.round((st.startVw + deltaVw) * 10) / 10))
      setDrawerWidthVw(nextVw)
    }
    const onPointerUp = () => {
      setResizingDrawer(false)
      setIsDrawerExpanded(false)
      widthBeforeExpandRef.current = latestDrawerVwRef.current
      resizeStateRef.current = null
      try {
        localStorage.setItem('lumen_ai_drawer_width_vw', String(latestDrawerVwRef.current))
      } catch {}
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerUp)
    return () => {
      document.body.style.userSelect = prevUserSelect
      document.body.style.cursor = prevCursor
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
    }
  }, [resizingDrawer])

  const toggleExpandDrawer = () => {
    if (isDrawerExpanded) {
      const restored = Math.max(22, Math.min(62, widthBeforeExpandRef.current || 38))
      setDrawerWidthVw(restored)
      setIsDrawerExpanded(false)
      try {
        localStorage.setItem('lumen_ai_drawer_width_vw', String(restored))
      } catch {}
    } else {
      widthBeforeExpandRef.current = drawerWidthVw
      const maxAllowedVw =
        typeof window !== 'undefined' && window.innerWidth
          ? Math.min(62, Math.max(36, ((window.innerWidth - 360) / window.innerWidth) * 100))
          : 56
      const targetVw = Math.min(
        maxAllowedVw,
        Math.max(50, Math.round((drawerWidthVw + 14) * 10) / 10)
      )
      setDrawerWidthVw(targetVw)
      setIsDrawerExpanded(true)
      try {
        localStorage.setItem('lumen_ai_drawer_width_vw', String(targetVw))
      } catch {}
    }
  }

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages.length, streaming])

  // 输入栏随换行/自动折行平滑逐行增高（并严格做好高度上限与限宽，超限后内部滚动）
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = '0px'
    const isNarrow = typeof window !== 'undefined' && window.innerWidth < 768
    const minH = variant === 'drawer' || isNarrow ? 40 : 44
    const maxH = variant === 'drawer' ? 136 : isNarrow ? 148 : 188
    const nextH = Math.min(maxH, Math.max(minH, el.scrollHeight))
    el.style.height = `${nextH}px`
    el.style.overflowY = el.scrollHeight > maxH ? 'auto' : 'hidden'
  }, [input, variant, drawerWidthVw])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  const createNewConversation = (initialTitle = '新的哲思对话'): AiConversation => {
    const conv: AiConversation = {
      id: `conv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      title: initialTitle,
      bookId: readingContext?.bookId,
      bookTitle: readingContext?.bookTitle,
      chapterTitle: readingContext?.chapterTitle,
      messages: [],
      updatedAt: Date.now(),
    }
    const next = [conv, ...conversations]
    onSaveConversations(next)
    setActiveConvId(conv.id)
    setShowHistoryMobile(false)
    return conv
  }

  const handleNewConversationClick = () => {
    triggerHaptic()
    if (!activeConv || activeConv.messages.length === 0) {
      setShowHistoryMobile(false)
      notifyToast(tx(uiLang, '已在新对话中', 'Already in a new conversation'))
      return
    }
    createNewConversation()
    notifyToast(tx(uiLang, '已开启新对话', 'New conversation started'))
  }

  const deleteConversation = (id: string) => {
    const next = conversations.filter((c) => c.id !== id)
    onSaveConversations(next)
    if (activeConvId === id) {
      setActiveConvId(next[0]?.id || '')
    }
  }

  const handleSend = async (customPrompt?: string) => {
    const promptText = (customPrompt ?? input).trim()
    if (!promptText || streaming) return

    if (!isConfigured) {
      notifyToast('请先配置 AI API Key 与模型')
      onOpenAiSettings()
      return
    }

    triggerHaptic()
    const quote = readingContext?.selectedText?.trim() || undefined
    let conv = activeConv
    let workingConvs = [...conversations]

    if (!conv) {
      conv = {
        id: `conv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        title: (quote ? `问：${quote.slice(0, 14)}` : promptText.slice(0, 18)) || '新的哲思对话',
        bookId: readingContext?.bookId,
        bookTitle: readingContext?.bookTitle,
        chapterTitle: readingContext?.chapterTitle,
        messages: [],
        updatedAt: Date.now(),
      }
      workingConvs = [conv, ...workingConvs]
      setActiveConvId(conv.id)
    }

    const userMsg: AiMessage = {
      id: `m_u_${Date.now().toString(36)}`,
      role: 'user',
      content: promptText,
      quoteText: quote,
      bookTitle: readingContext?.bookTitle,
      chapterTitle: readingContext?.chapterTitle,
      createdAt: Date.now(),
    }

    const assistantMsgId = `m_a_${Date.now().toString(36)}_r`
    const assistantMsg: AiMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      quoteText: quote,
      createdAt: Date.now(),
    }

    const updatedMessages = [...conv.messages, userMsg, assistantMsg]
    const updatedTitle =
      conv.messages.length === 0
        ? (quote ? `解读：${quote.slice(0, 14)}` : promptText.slice(0, 18))
        : conv.title

    const commitConv = (msgs: AiMessage[]) => {
      const next = workingConvs.map((c) =>
        c.id === conv!.id ? { ...c, title: updatedTitle, messages: msgs, updatedAt: Date.now() } : c
      )
      workingConvs = next
      onSaveConversations(next)
    }

    commitConv(updatedMessages)
    if (!customPrompt) setInput('')
    setStreaming(true)

    // 构造上下文历史（最近 10 轮）
    const turns: ChatTurn[] = []
    const recentHistory = conv.messages.slice(-10)
    for (const m of recentHistory) {
      const contentWithQuote =
        m.role === 'user' && m.quoteText
          ? `【选中原文${m.bookTitle ? ` · 《${m.bookTitle}》` : ''}】\n${m.quoteText}\n\n【问题】\n${m.content}`
          : m.content
      turns.push({ role: m.role, content: contentWithQuote })
    }

    const currentContextParts: string[] = []
    if (readingContext?.bookTitle) {
      currentContextParts.push(
        `当前阅读典籍：《${readingContext.bookTitle}》${readingContext.author ? `（${readingContext.author}）` : ''}${
          readingContext.chapterTitle ? ` · ${readingContext.chapterTitle}` : ''
        }`
      )
    }
    if (quote) {
      currentContextParts.push(`用户选中的原文段落：\n「${quote}」`)
    }
    const finalUserContent =
      currentContextParts.length > 0
        ? `${currentContextParts.join('\n')}\n\n用户提问：${promptText}`
        : promptText
    turns.push({ role: 'user', content: finalUserContent })

    const ac = new AbortController()
    abortRef.current = ac

    try {
      const full = await streamAiChat(aiSettings, turns, {
        signal: ac.signal,
        onDelta: (_delta, soFar) => {
          const patched = updatedMessages.map((m) =>
            m.id === assistantMsgId ? { ...m, content: soFar } : m
          )
          commitConv(patched)
        },
      })
      if (!full && !ac.signal.aborted) {
        const patched = updatedMessages.map((m) =>
          m.id === assistantMsgId ? { ...m, content: '（AI 返回为空，请检查模型配置后重试）' } : m
        )
        commitConv(patched)
      }
    } catch (err: any) {
      if (!ac.signal.aborted) {
        const errText = `请求失败：${err?.message || '请检查网络与 API 配置'}`
        const patched = updatedMessages.map((m) =>
          m.id === assistantMsgId ? { ...m, content: m.content ? `${m.content}\n\n> ${errText}` : errText } : m
        )
        commitConv(patched)
      }
    } finally {
      abortRef.current = null
      setStreaming(false)
    }
  }

  const handleStop = () => {
    abortRef.current?.abort()
    setStreaming(false)
  }

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {})
    setCopiedId(id)
    notifyToast('已复制 AI 回复')
    window.setTimeout(() => setCopiedId(null), 1300)
  }

  const renderHistoryList = () => (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b flex items-center justify-between gap-2 shrink-0" style={{ borderColor: 'var(--border)' }}>
        <span className="text-xs font-bold font-serif">对话记录 ({conversations.length})</span>
        <button
          onClick={handleNewConversationClick}
          className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-white flex items-center gap-1 active:scale-95"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          <Plus className="w-3 h-3" />
          <span>新对话</span>
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {conversations.length === 0 ? (
          <p className="text-[11px] text-center py-8" style={{ color: 'var(--text-muted)' }}>
            暂无历史对话
          </p>
        ) : (
          conversations.map((c) => {
            const active = c.id === activeConv?.id
            return (
              <div
                key={c.id}
                onClick={() => {
                  setActiveConvId(c.id)
                  setShowHistoryMobile(false)
                }}
                className="group flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl cursor-pointer transition-colors"
                style={
                  active
                    ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }
                    : { color: 'var(--text)' }
                }
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium truncate">{c.title}</div>
                  <div className="text-[10px] truncate opacity-65">
                    {c.bookTitle ? `《${c.bookTitle}》 · ` : ''}
                    {c.messages.length} 条消息
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    deleteConversation(c.id)
                  }}
                  className="p-1 rounded-lg opacity-50 hover:opacity-100 text-red-500 shrink-0"
                  title="删除对话"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )
          })
        )}
      </div>
    </div>
  )

  const body = (
    <div className="flex h-full min-h-0 overflow-hidden" style={{ backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
      {/* 桌面端全页模式：可平滑收起/展开的左侧对话历史栏 (Ctrl+B) */}
      {variant === 'page' && (
        <aside
          className={`hidden md:flex shrink-0 flex-col overflow-hidden transition-[width,opacity] duration-200 ease-out ${
            desktopSidebarOpen ? 'w-64 border-r opacity-100' : 'w-0 border-r-0 opacity-0 pointer-events-none'
          }`}
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
          aria-hidden={!desktopSidebarOpen}
        >
          <div className="w-64 h-full flex flex-col">{renderHistoryList()}</div>
        </aside>
      )}

      {/* 右侧对话主区域 */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0 relative">
        {/* 移动端独立 AI 页极简顶栏（与状态栏同底色自然融合，左记录 / 中标题模型 / 右新对话与设置） */}
        {variant === 'page' && (
          <div
            className="md:hidden safe-top px-3.5 py-2 border-b flex items-center justify-between gap-2 shrink-0"
            style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
          >
            <div className="w-16 flex items-center justify-start">
              <button
                onClick={() => {
                  triggerHaptic()
                  setShowHistoryMobile((v) => !v)
                }}
                className="w-9 h-9 -ml-1 rounded-full flex items-center justify-center active:scale-90 transition-transform"
                style={{ color: 'var(--text-secondary)' }}
                title="对话记录"
                aria-label="对话记录"
              >
                <PanelLeft className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic()
                onOpenAiSettings()
              }}
              className="flex-1 min-w-0 flex flex-col items-center justify-center py-1 rounded-xl active:opacity-75 transition-opacity"
              title="切换或配置 AI 模型"
            >
              <span className="text-[15px] font-serif font-bold leading-tight truncate max-w-full">
                {tx(uiLang, 'AI 哲思助手', 'AI Philosophy Tutor')}
              </span>
              <span
                className="mt-0.5 inline-flex items-center gap-1 text-[10.5px] font-mono max-w-full truncate"
                style={{ color: isConfigured ? 'var(--text-muted)' : 'var(--accent)' }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: isConfigured ? 'var(--accent)' : '#ef4444' }}
                />
                <span className="truncate">{isConfigured ? aiSettings.model : tx(uiLang, '点击配置 API', 'Configure API')}</span>
                <ChevronDown className="w-3 h-3 shrink-0 opacity-65" />
              </span>
            </button>

            <div className="w-16 flex items-center justify-end gap-0.5">
              <button
                onClick={handleNewConversationClick}
                className="w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition-transform"
                style={{ color: 'var(--text-secondary)' }}
                title="开启新对话"
                aria-label="开启新对话"
              >
                <SquarePen className="w-[18px] h-[18px]" />
              </button>
              <button
                onClick={() => {
                  triggerHaptic()
                  onOpenAiSettings()
                }}
                className="w-9 h-9 -mr-1 rounded-full flex items-center justify-center active:scale-90 transition-transform"
                style={{ color: !isConfigured ? 'var(--accent)' : 'var(--text-secondary)' }}
                title="AI 接口设置"
                aria-label="AI 接口设置"
              >
                <Settings2 className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>
        )}

        {/* 桌面端或阅读器抽屉顶栏 */}
        <div
          className={`${variant === 'page' ? 'hidden md:flex ' : 'flex '}px-3 md:px-4 py-2.5 border-b items-center justify-between gap-2 shrink-0`}
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            {variant === 'page' && (
              <button
                onClick={toggleDesktopSidebar}
                className="w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 hover:opacity-85 active:scale-95 transition-all"
                style={{
                  backgroundColor: 'var(--bg)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-secondary)',
                }}
                title={desktopSidebarOpen ? '收起对话栏 (Ctrl+B)' : '展开对话栏 (Ctrl+B)'}
                aria-label={desktopSidebarOpen ? '收起对话栏' : '展开对话栏'}
              >
                {desktopSidebarOpen ? (
                  <PanelLeftClose className="w-4 h-4" />
                ) : (
                  <PanelLeftOpen className="w-4 h-4" />
                )}
              </button>
            )}
            <div
              className="w-7 h-7 rounded-xl flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-serif font-bold truncate">AI 哲思助手</div>
              <div className="text-[10px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
                {isConfigured ? `${aiSettings.model} · 已就绪` : '请先配置 API Key'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {isSidePanel && (
              <button
                onClick={() => {
                  triggerHaptic()
                  setShowHistoryMobile((v) => !v)
                }}
                className="h-8 px-2 sm:px-2.5 rounded-xl border text-[11px] font-medium flex items-center gap-1 hover:opacity-85 active:scale-95"
                style={
                  showHistoryMobile
                    ? { backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)', color: 'var(--accent)' }
                    : { backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }
                }
                title="对话记录"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">记录</span>
              </button>
            )}

            {(isSidePanel || !desktopSidebarOpen) && (
              <button
                onClick={handleNewConversationClick}
                className="h-8 px-2 sm:px-2.5 rounded-xl border text-[11px] font-medium flex items-center gap-1 hover:opacity-85 active:scale-95"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
                title="开启新对话"
                aria-label="开启新对话"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">新对话</span>
              </button>
            )}

            {onOpenTranslationSettings && (
              <button
                onClick={() => {
                  triggerHaptic()
                  onOpenTranslationSettings()
                }}
                className="h-8 px-2 sm:px-2.5 rounded-xl border text-[11px] font-medium flex items-center gap-1 hover:opacity-85 active:scale-95"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
                title="翻译引擎设置"
                aria-label="翻译引擎设置"
              >
                <Languages className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                <span className="hidden sm:inline">翻译引擎</span>
              </button>
            )}

            <button
              onClick={() => {
                triggerHaptic()
                onOpenAiSettings()
              }}
              className="h-8 px-2 sm:px-2.5 rounded-xl border text-[11px] font-medium flex items-center gap-1 hover:opacity-85 active:scale-95"
              style={
                !isConfigured
                  ? { backgroundColor: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' }
                  : { backgroundColor: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--accent)' }
              }
              title="配置 AI API 接口与模型"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">API 设置</span>
              <span className="sm:hidden">设置</span>
            </button>

            {variant === 'split' && (
              <button
                onClick={toggleExpandDrawer}
                className="hidden md:flex w-8 h-8 rounded-xl border items-center justify-center hover:opacity-80 active:scale-95"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
                title={
                  isDrawerExpanded
                    ? '回缩至展开前宽幅'
                    : '加宽 AI 对话栏（再次点击精准回到当前宽幅）'
                }
                aria-label={isDrawerExpanded ? '回缩至展开前宽幅' : '加宽 AI 对话栏'}
              >
                {isDrawerExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            )}

            {isSidePanel && onClose && (
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                title="关闭 AI 助手 (Esc)"
                aria-label="关闭 AI 助手"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* 历史对话滑出栏（移动端页面模式 + 底部抽屉模式通用） */}
        {showHistoryMobile && (
          <div
            className={`${variant === 'page' ? 'md:hidden ' : ''}absolute inset-0 z-20 flex bg-black/25`}
            onClick={() => setShowHistoryMobile(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-72 max-w-[82%] h-full border-r shadow-2xl"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
            >
              {renderHistoryList()}
            </div>
          </div>
        )}

        {/* 选中文本上下文卡片 */}
        {readingContext?.selectedText && (
          <div
            className="mx-3 mt-3 p-3 rounded-2xl border space-y-2 shrink-0"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--accent)' }}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold flex items-center gap-1.5 truncate" style={{ color: 'var(--accent)' }}>
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  已引用选中内容{readingContext.bookTitle ? ` · 《${readingContext.bookTitle}》` : ''}
                </span>
              </span>
              {onClearQuote && (
                <button
                  onClick={onClearQuote}
                  className="text-[11px] opacity-65 hover:opacity-100 shrink-0"
                  title="移除引用"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <p
              className="font-serif text-xs leading-relaxed line-clamp-3 pl-2.5 border-l-2"
              style={{ borderColor: 'var(--accent)', color: 'var(--text-secondary)' }}
            >
              「{readingContext.selectedText}」
            </p>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
              {QUICK_PROMPTS_WITH_QUOTE.map((q) => (
                <button
                  key={q.label}
                  onClick={() => handleSend(q.prompt)}
                  disabled={streaming}
                  className="px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0 transition-transform active:scale-95 disabled:opacity-45"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 消息流 */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-6">
          <div className={`space-y-4 ${variant === 'page' ? 'max-w-4xl xl:max-w-5xl mx-auto w-full min-h-full flex flex-col' : ''}`}>
          {!isConfigured && (
            <div
              className="p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
            >
              <div className="space-y-1">
                <div className="text-xs font-bold">通过 API 接口启用 AI 哲思助手</div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  支持 DeepSeek、OpenAI、硅基流动、Google Gemini、Anthropic Claude、OpenRouter 及本地 Ollama 等任意兼容 API。
                </p>
              </div>
              <button
                onClick={onOpenAiSettings}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white shrink-0"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                立即填写 API Key
              </button>
            </div>
          )}

          {messages.length === 0 ? (
            <div
              className={`${
                variant === 'page'
                  ? 'my-auto py-8 max-w-2xl'
                  : 'py-6 max-w-lg'
              } flex flex-col items-center text-center space-y-4 mx-auto w-full`}
            >
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center shadow-sm"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-serif font-bold text-base md:text-lg">
                  {readingContext?.selectedText ? '针对所选段落向 AI 提问' : '与 AI 探讨哲学原典'}
                </h3>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {readingContext?.selectedText
                    ? '点击上方快捷指令一键深度解读，或在下方输入框自由追问。'
                    : '在阅读器划词点击「AI」即可带入原文提问，也可以直接在此探讨任意哲学命题。'}
                </p>
              </div>
              {!readingContext?.selectedText &&
                (showSuggestions ? (
                  <section
                    aria-label={tx(uiLang, '提问灵感', 'Question ideas')}
                    className="w-full rounded-2xl border px-3 pb-2 text-left animate-float-in"
                    style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
                  >
                    <header
                      className="flex items-center gap-1 border-b py-1"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <h4 className="mr-auto pl-1 text-xs font-semibold">
                        {tx(uiLang, '提问灵感', 'Question ideas')}
                      </h4>
                      <button
                        type="button"
                        onClick={handleShuffleSuggestions}
                        className="w-9 h-9 rounded-lg flex items-center justify-center active:scale-90 transition-transform hover:opacity-80"
                        style={{ color: 'var(--accent)' }}
                        aria-label={tx(uiLang, '随机切换提问灵感', 'Shuffle question ideas')}
                        title={tx(uiLang, '换一批灵感', 'Shuffle ideas')}
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleSuggestions(false)}
                        className="w-9 h-9 rounded-lg flex items-center justify-center active:scale-90 transition-transform hover:opacity-80"
                        style={{ color: 'var(--text-secondary)' }}
                        aria-label={tx(uiLang, '关闭提问灵感', 'Hide question ideas')}
                        title={tx(uiLang, '收起', 'Close')}
                      >
                        <X className="w-[17px] h-[17px]" />
                      </button>
                    </header>
                    <div className="grid grid-cols-1 gap-x-2 sm:grid-cols-2 pt-0.5">
                      {suggestions.map((q) => (
                        <button
                          key={q.label}
                          type="button"
                          onClick={() => handleSend(q.prompt)}
                          className="rounded-xl px-2 py-2.5 text-left text-xs transition-colors hover:bg-black/5 dark:hover:bg-white/5 active:scale-[0.99]"
                        >
                          <span className="mb-0.5 block font-semibold" style={{ color: 'var(--accent)' }}>
                            {q.label}
                          </span>
                          <span
                            className="line-clamp-2 text-[11px] leading-relaxed"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {q.prompt}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleToggleSuggestions(true)}
                    className="rounded-xl px-4 py-2 text-xs font-medium transition-opacity hover:opacity-100 active:scale-95"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {tx(uiLang, '显示提问灵感', 'Show suggestions')}
                  </button>
                ))}
            </div>
          ) : (
            messages.map((msg, msgIdx) => {
              const isUser = msg.role === 'user'
              const prevUserQuestion =
                !isUser && msgIdx > 0 && messages[msgIdx - 1]?.role === 'user'
                  ? messages[msgIdx - 1].content
                  : undefined
              return (
                <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[92%] sm:max-w-[84%] md:max-w-[78%] rounded-2xl px-4 py-2.5 text-[13px] leading-relaxed border select-text ${
                      isUser ? 'rounded-br-md' : 'rounded-bl-md'
                    }`}
                    style={
                      isUser
                        ? {
                            backgroundColor: 'var(--accent)',
                            color: '#ffffff',
                            borderColor: 'var(--accent)',
                          }
                        : {
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text)',
                            borderColor: 'var(--border)',
                          }
                    }
                  >
                    {isUser && msg.quoteText && (
                      <div className="mb-2 pl-2 border-l-2 border-white/60 text-[11px] opacity-90 line-clamp-3 font-serif">
                        「{msg.quoteText}」
                      </div>
                    )}
                    {isUser ? (
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    ) : msg.content ? (
                      <div
                        className="prose-ai"
                        dangerouslySetInnerHTML={{ __html: renderSimpleMarkdown(msg.content) }}
                      />
                    ) : (
                      <span className="inline-flex items-center gap-1.5 opacity-70">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>AI 思考中…</span>
                      </span>
                    )}
                  </div>

                  {!isUser && msg.content && (
                    <div className="flex items-center gap-3 mt-1.5 px-1">
                      <button
                        onClick={() => handleCopy(msg.id, msg.content)}
                        className="text-[11px] flex items-center gap-1 opacity-70 hover:opacity-100 active:scale-95 transition-all"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{tx(uiLang, '复制', 'Copy')}</span>
                      </button>

                      {onSaveAsNote && (
                        <button
                          onClick={() => {
                            triggerHaptic()
                            onSaveAsNote(msg.content, msg.quoteText || readingContext?.selectedText, {
                              userQuestion: prevUserQuestion,
                              bookId: readingContext?.bookId || activeConv?.bookId,
                              bookTitle: readingContext?.bookTitle || activeConv?.bookTitle,
                              chapterTitle: readingContext?.chapterTitle || activeConv?.chapterTitle,
                              convTitle: activeConv?.title,
                            })
                            setSavedNoteId(msg.id)
                            window.setTimeout(() => {
                              setSavedNoteId((cur) => (cur === msg.id ? null : cur))
                            }, 1800)
                          }}
                          className="text-[11px] flex items-center gap-1 opacity-85 hover:opacity-100 font-medium active:scale-95 transition-all"
                          style={{ color: savedNoteId === msg.id ? '#10b981' : 'var(--accent)' }}
                        >
                          {savedNoteId === msg.id ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <BookmarkPlus className="w-3 h-3" />
                          )}
                          <span>
                            {savedNoteId === msg.id
                              ? tx(uiLang, '已加入笔记', 'Saved')
                              : tx(uiLang, '加入笔记批注', 'Save to Notes')}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )
            })
          )}
          <div ref={listEndRef} />
          </div>
        </div>

        {/* 底部输入栏（随换行/自动折行平滑增高，同时做好最大高度与最大宽度上限，超限自动滚动） */}
        <div
          className={`px-3 md:px-5 pt-2.5 shrink-0 ${
            isSidePanel ? 'border-t safe-bottom pb-3' : 'pb-3.5 md:pb-5'
          }`}
          style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border)' }}
        >
          <div className={variant === 'page' ? 'max-w-3xl mx-auto w-full' : 'w-full'}>
            {/* 笔记选中录入面板（把笔记加入提问） */}
            {showNotePicker && (
              <section
                aria-label={tx(uiLang, '选择笔记', 'Select notes')}
                className="mb-2.5 rounded-2xl border p-3.5 shadow-lg animate-float-in"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
              >
                <div className="flex items-center justify-between gap-2 pb-1.5">
                  <h3 className="text-sm font-semibold">
                    {tx(uiLang, '把笔记加入提问', 'Add notes to prompt')}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic()
                      setShowNotePicker(false)
                    }}
                    aria-label={tx(uiLang, '关闭笔记列表', 'Close notes list')}
                    className="w-8 h-8 -mr-1 rounded-lg flex items-center justify-center active:scale-90 transition-transform"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="max-h-[30vh] overflow-y-auto overscroll-contain space-y-2.5 pr-0.5">
                  {groupedNotes.length === 0 ? (
                    <p className="py-2 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {tx(
                        uiLang,
                        '还没有批注。划选原文并添加批注后，就能在这里选用。',
                        'No notes yet. Highlight passages and add notes in the reader to pick them here.'
                      )}
                    </p>
                  ) : (
                    groupedNotes.map((grp) => (
                      <details
                        key={grp.id}
                        open={grp.id === readingContext?.bookId || groupedNotes.length === 1 ? true : undefined}
                        className="group"
                      >
                        <summary className="py-1.5 text-xs font-semibold cursor-pointer select-none">
                          {grp.title}（{grp.entries.length}）
                        </summary>
                        <div className="pl-1 space-y-1">
                          {grp.entries.map(({ id, note, text }) => {
                            const checked = selectedNoteIds.includes(id)
                            return (
                              <label
                                key={id}
                                className="flex items-start gap-2.5 py-1.5 px-2 rounded-xl text-xs cursor-pointer transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                              >
                                <input
                                  type="checkbox"
                                  className="mt-0.5 accent-[var(--accent)] shrink-0"
                                  checked={checked}
                                  onChange={(e) => {
                                    const isChecked = e.target.checked
                                    setSelectedNoteIds((prev) =>
                                      isChecked ? [...prev, id] : prev.filter((x) => x !== id)
                                    )
                                  }}
                                />
                                <span className="min-w-0 flex-1 space-y-0.5">
                                  <strong className="block font-semibold truncate">{note.chapterTitle}</strong>
                                  {note.note.trim() && (
                                    <span className="block line-clamp-2 leading-relaxed">{note.note}</span>
                                  )}
                                  {text && (
                                    <span
                                      className="block line-clamp-1 text-[11px]"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      {text}
                                    </span>
                                  )}
                                </span>
                              </label>
                            )
                          })}
                        </div>
                      </details>
                    ))
                  )}
                </div>

                <div className="pt-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleInsertSelectedNotes}
                    disabled={selectedNoteIds.length === 0}
                    className="px-3.5 py-2 rounded-xl text-xs font-medium text-white disabled:opacity-40 active:scale-95 transition-all"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    {tx(uiLang, '加入输入框', 'Insert into input')}
                    {selectedNoteIds.length > 0 ? `（${selectedNoteIds.length}）` : ''}
                  </button>
                  {selectedNoteIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedNoteIds([])}
                      className="text-[11px] px-2 py-1 rounded-lg opacity-75 hover:opacity-100"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {tx(uiLang, '清空已选', 'Clear')}
                    </button>
                  )}
                </div>
              </section>
            )}

            <div
              className="flex items-end gap-1.5 p-2 pl-3.5 rounded-2xl border shadow-sm transition-shadow focus-within:ring-2 w-full min-w-0"
              style={
                {
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-strong)',
                  '--tw-ring-color': 'var(--accent-soft)',
                } as React.CSSProperties
              }
            >
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  const isMobileScreen = typeof window !== 'undefined' && window.innerWidth < 768
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !isMobileScreen) {
                    e.preventDefault()
                    handleSend()
                  }
                }}
                placeholder={
                  readingContext?.selectedText
                    ? tx(uiLang, '针对选中内容继续追问…', 'Ask a follow-up on the selected passage…')
                    : tx(uiLang, '输入你的哲学问题或阅读疑惑…', 'Ask a philosophical question or paste a passage…')
                }
                className="flex-1 min-w-0 bg-transparent outline-none text-[13.5px] leading-[1.58] resize-none px-1 py-1.5 overflow-x-hidden break-words transition-[height] duration-100"
                style={{
                  color: 'var(--text)',
                  minHeight: variant === 'drawer' ? '40px' : '40px',
                  maxHeight: variant === 'drawer' ? '136px' : '188px',
                }}
              />
              <button
                type="button"
                onClick={() => {
                  triggerHaptic()
                  setShowNotePicker((v) => !v)
                }}
                aria-pressed={showNotePicker}
                title={tx(uiLang, '把笔记加入提问', 'Add notes to prompt')}
                aria-label={tx(uiLang, '选择笔记', 'Select notes')}
                className="relative w-10 h-10 mb-0.5 rounded-xl flex items-center justify-center shrink-0 active:scale-90 transition-all"
                style={{
                  color: 'var(--accent)',
                  backgroundColor: showNotePicker ? 'var(--accent-soft)' : 'transparent',
                }}
              >
                <NotebookPen className="w-[18px] h-[18px]" />
                {selectedNoteIds.length > 0 && (
                  <span
                    className="absolute top-1 right-1 min-w-[14px] h-[14px] px-0.5 rounded-full text-[9px] font-bold text-white flex items-center justify-center"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    {selectedNoteIds.length}
                  </span>
                )}
              </button>
              {streaming ? (
                <button
                  onClick={handleStop}
                  className="w-10 h-10 mb-0.5 rounded-xl flex items-center justify-center text-white shrink-0 active:scale-95 transition-transform"
                  style={{ backgroundColor: '#ef4444' }}
                  title="停止生成"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <button
                  onClick={() => handleSend()}
                  disabled={!input.trim()}
                  className="w-10 h-10 mb-0.5 rounded-xl flex items-center justify-center text-white shrink-0 disabled:opacity-35 active:scale-95 transition-transform"
                  style={{ backgroundColor: 'var(--accent)' }}
                  title="发送 (Enter)"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </div>
            {variant === 'page' && (
              <div
                className="hidden md:flex items-center justify-center gap-3 mt-1.5 text-[10.5px] select-none"
                style={{ color: 'var(--text-muted)' }}
              >
                <span>Ctrl+B 收起/展开对话栏</span>
                <span>·</span>
                <span>Enter 发送</span>
                <span>·</span>
                <span>Shift+Enter 换行</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )

  if (variant === 'page') {
    return <div className="h-full w-full overflow-hidden">{body}</div>
  }

  // 桌面端阅读器并排分栏模式：左读原典、右问 AI，拖动中间分隔线时左侧正文宽度与排版实时自适应重排，零遮挡、零虚化
  if (variant === 'split') {
    return (
      <aside
        onClick={(e) => e.stopPropagation()}
        className="relative h-full shrink-0 border-l flex flex-col overflow-hidden animate-drawer-right z-10"
        style={{
          width: `${drawerWidthVw}vw`,
          minWidth: '320px',
          maxWidth: '62vw',
          borderColor: 'var(--border-strong)',
          backgroundColor: 'var(--bg)',
        }}
      >
        {/* 中间分栏拖拽手柄（左右拖动实时同步调整正文与 AI 栏宽幅） */}
        <div
          onPointerDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
            resizeStateRef.current = { startX: e.clientX, startVw: drawerWidthVw }
            setResizingDrawer(true)
          }}
          onDoubleClick={(e) => {
            e.stopPropagation()
            toggleExpandDrawer()
          }}
          title="左右拖拽调整分栏宽幅（双击快速切换标准/均分）"
          className="absolute left-0 inset-y-0 w-3 z-30 cursor-col-resize flex items-center justify-start group select-none"
        >
          <div
            className="w-[3px] h-full transition-colors duration-150"
            style={{
              backgroundColor: resizingDrawer ? 'var(--accent)' : 'transparent',
            }}
          />
          <span
            className="w-1 h-12 rounded-full -ml-[2px] transition-all duration-150 opacity-35 group-hover:opacity-100"
            style={{
              backgroundColor: resizingDrawer ? 'var(--accent)' : 'var(--text-muted)',
            }}
          />
        </div>

        <div className="flex-1 min-h-0 overflow-hidden">{body}</div>
      </aside>
    )
  }

  // 移动端底部抽屉模式
  return (
    <div
      className="fixed inset-0 z-[65] flex justify-end items-end bg-black/40 backdrop-blur-[1px] animate-backdrop-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full h-[84vh] rounded-t-3xl border-t flex flex-col overflow-hidden animate-sheet-up shadow-2xl"
        style={{
          borderColor: 'var(--border-strong)',
          backgroundColor: 'var(--bg)',
        }}
      >
        <div className="flex-1 min-h-0 overflow-hidden">{body}</div>
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'

export type UiLang = 'zh' | 'en'

const UI_LANG_KEY = 'lumen_ui_lang_v1'
const UI_LANG_EVENT = 'lumen-ui-lang-change'

export function getUiLang(): UiLang {
  try {
    const raw = localStorage.getItem(UI_LANG_KEY)
    if (raw === 'en') return 'en'
  } catch {}
  return 'zh'
}

export function setUiLang(lang: UiLang) {
  try {
    localStorage.setItem(UI_LANG_KEY, lang)
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN'
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<UiLang>(UI_LANG_EVENT, { detail: lang }))
  }
}

export function useUiLang(): [UiLang, (lang: UiLang) => void] {
  const [lang, setLangState] = useState<UiLang>(() => getUiLang())

  useEffect(() => {
    const onChange = (ev: Event) => {
      const next = (ev as CustomEvent<UiLang>).detail || getUiLang()
      setLangState(next)
    }
    window.addEventListener(UI_LANG_EVENT, onChange)
    return () => window.removeEventListener(UI_LANG_EVENT, onChange)
  }, [])

  return [lang, setUiLang]
}

export function tx(lang: UiLang, zh: string, en: string): string {
  return lang === 'en' ? en : zh
}

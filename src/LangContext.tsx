import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Rule } from './types'

export type Lang = 'ko' | 'en'

/** {en, ko} 쌍에서 현재 언어에 맞는 텍스트를 뽑는다. ko가 비어 있으면 en으로 대체한다 */
export function localize(text: Rule, lang: Lang): string {
  return lang === 'en' ? text.en : text.ko || text.en
}

interface LangStore {
  lang: Lang
  setLang: (lang: Lang) => void
}

const LangContext = createContext<LangStore | null>(null)

/** storageKey를 주면 고른 언어를 이 기기에 기억한다 (시뮬레이터: 다시 열어도 그대로) */
export function LangProvider({ children, storageKey }: { children: ReactNode; storageKey?: string }) {
  const [lang, setLangState] = useState<Lang>(() => {
    if (!storageKey) return 'ko'
    try {
      return localStorage.getItem(storageKey) === 'en' ? 'en' : 'ko'
    } catch {
      return 'ko'
    }
  })
  const setLang = (next: Lang) => {
    setLangState(next)
    if (!storageKey) return
    try {
      localStorage.setItem(storageKey, next)
    } catch {
      /* 저장소를 못 쓰면 이번에만 바꾼다 */
    }
  }
  // 브라우저 탭 제목과 <html lang>도 현재 언어를 따른다 (기본값은 index.html의 한국어)
  useEffect(() => {
    document.documentElement.lang = lang
    document.title = lang === 'en' ? 'StarcraftTMG Roster Builder (Unofficial)' : 'StarcraftTMG 로스터 빌더 (비공식)'
  }, [lang])
  return <LangContext.Provider value={{ lang, setLang }}>{children}</LangContext.Provider>
}

export function useLang(): LangStore {
  const ctx = useContext(LangContext)
  if (!ctx) throw new Error('useLang must be used within LangProvider')
  return ctx
}

/** 현재 언어에 맞춰 {en, ko} 쌍을 문자열로 변환하는 훅 버전의 localize */
export function useLocalize(): (text: Rule) => string {
  const { lang } = useLang()
  return (text: Rule) => localize(text, lang)
}

/**
 * 화면 문구용 훅. t('한국어', 'English')처럼 두 언어 문구를 나란히 적으면 현재 언어에 맞는 쪽을 돌려준다.
 * 카드/유닛 데이터처럼 이미 {ko, en} 쌍으로 된 값은 useLocalize를 쓴다
 */
export function useT(): (ko: string, en: string) => string {
  const { lang } = useLang()
  return (ko: string, en: string) => (lang === 'en' ? en : ko)
}

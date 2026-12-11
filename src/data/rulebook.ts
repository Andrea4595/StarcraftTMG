import type { Lang } from '../LangContext'

/**
 * 기본 규칙서(룰북) 본문. scripts/rulebook/build_rulebook.py가 PDF에서 목차 번호(예: 8.9.4) 단위로 잘라
 * src/data/rulebook/<lang>.json으로 만든다. 용량이 커서 처음 검색할 때 동적 import로 따로 불러온다.
 */
export interface RulebookSection {
  /** 섹션마다 고유한 값. 번호 섹션은 번호 그대로, 11장 용어집 항목은 "11:<제목>" */
  key: string
  /** 목차 번호 ("8", "8.9", "8.9.4"). 용어집 항목은 모두 "11" */
  num: string
  title: string
  /** PDF 쪽 번호 */
  page: number
  /** 문단은 빈 줄, 소제목은 "### ", 글머리표는 "• "로 시작 */
  body: string
}

export interface Rulebook {
  lang: Lang
  sections: RulebookSection[]
}

interface IndexedSection {
  section: RulebookSection
  normTitle: string
  normBody: string
}

interface LoadedRulebook extends Rulebook {
  indexed: IndexedSection[]
}

export const RULEBOOK_SOURCE: Record<Lang, string> = {
  ko: '기본 규칙서 (한국어 번역본)',
  en: 'Core Rulebook',
}

const cache = new Map<Lang, Promise<LoadedRulebook>>()

/** 공백을 지우고 소문자로 바꾼다. 한국어 PDF는 낱말 중간에서 줄이 바뀌어 공백이 끼므로 공백을 무시하고 찾는다 */
export function normalizeRulebookText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, '')
}

export function loadRulebook(lang: Lang): Promise<LoadedRulebook> {
  let p = cache.get(lang)
  if (!p) {
    const load = lang === 'en' ? import('./rulebook/en.json') : import('./rulebook/ko.json')
    p = load.then((m) => {
      const data = m.default as Rulebook
      return {
        ...data,
        indexed: data.sections.map((section) => ({
          section,
          normTitle: normalizeRulebookText(section.title),
          normBody: normalizeRulebookText(section.body),
        })),
      }
    })
    // 실패하면 다음 검색 때 다시 시도하도록 캐시에서 뺀다
    p.catch(() => cache.delete(lang))
    cache.set(lang, p)
  }
  return p
}

/** "8", "8.9", "8.9.4", "8.9." 처럼 목차 번호만 친 검색어 */
const NUMBER_QUERY = /^\d+(\.\d+)*\.?$/

export interface RulebookMatch {
  section: RulebookSection
  /** 본문에서만 찾았을 때 결과 아래에 보여 줄 앞뒤 글 */
  snippet?: string
}

export function searchRulebook(book: LoadedRulebook, query: string, limit: number): RulebookMatch[] {
  const raw = query.trim()
  if (!raw) return []

  if (NUMBER_QUERY.test(raw)) {
    const num = raw.replace(/\.$/, '')
    const exact = book.sections.filter((s) => s.num === num && !s.key.includes(':'))
    const children = book.sections.filter((s) => s.num.startsWith(num + '.'))
    return [...exact, ...children].slice(0, limit).map((section) => ({ section }))
  }

  const q = normalizeRulebookText(raw)
  if (q.length < 2) return []
  const inTitle: RulebookMatch[] = []
  const inBody: IndexedSection[] = []
  for (const entry of book.indexed) {
    if (entry.normTitle.includes(q)) inTitle.push({ section: entry.section })
    else if (entry.normBody.includes(q)) inBody.push(entry)
  }
  // 본문 일치는 많이 나온 섹션을 위로 올린다
  const count = (s: string) => s.split(q).length - 1
  inBody.sort((a, b) => count(b.normBody) - count(a.normBody))
  const result = [...inTitle, ...inBody.map((e) => ({ section: e.section }))].slice(0, limit)
  return result.map((m) => (inTitle.includes(m) ? m : { ...m, snippet: makeSnippet(m.section.body, q) }))
}

/** 본문에서 검색어가 처음 나온 곳의 앞뒤를 잘라 보여 준다. 공백을 무시하고 찾으므로 원문 위치를 따로 되짚는다 */
function makeSnippet(body: string, normQuery: string): string {
  const flat = body.replace(/^### /gm, '').replace(/\n+/g, ' ')
  const map: number[] = []
  let norm = ''
  for (let i = 0; i < flat.length; i++) {
    const ch = flat[i]
    if (/\s/.test(ch)) continue
    norm += ch.toLowerCase()
    map.push(i)
  }
  const at = norm.indexOf(normQuery)
  if (at < 0) return ''
  const start = map[at]
  const from = Math.max(0, start - 30)
  const to = Math.min(flat.length, start + 70)
  return (from > 0 ? '…' : '') + flat.slice(from, to).trim() + (to < flat.length ? '…' : '')
}

/** 결과·모달 제목에 붙는 번호 표기. 용어집 항목은 "11장" 안의 항목이라 번호를 그대로 둔다 */
export function sectionLabel(section: RulebookSection): string {
  return `${section.num} ${section.title}`
}

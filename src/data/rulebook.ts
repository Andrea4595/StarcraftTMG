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
  /** 문단은 빈 줄, 소제목은 "### ", 글머리표는 "• ", 여백 글·그림 설명은 "> ", 그림은 "![](파일명)" */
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

/** 본문 속 그림 자리 "![](p067-1.webp)". 파일은 public/rulebook/<lang>/에 있다 */
export const FIGURE_RE = /!\[\]\(([^)]+)\)/g

export function figureUrl(lang: Lang, file: string): string {
  return `${import.meta.env.BASE_URL}rulebook/${lang}/${file}`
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
          normBody: normalizeRulebookText(section.body.replace(FIGURE_RE, '')),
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
  const flat = body.replace(FIGURE_RE, '').replace(/^(### |> )/gm, '').replace(/\n+/g, ' ')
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

/**
 * 능력·키워드·룰북 본문에 나오는 룰북 참조. 영문은 "Part 8.9.4", "Parts 6.2 and 8.9.1",
 * 한국어는 "8.9.4 항목", "6.2 및 8.9.1 항목" 꼴이다. 번호 하나하나를 링크로 만들 수 있게 위치를 돌려준다.
 */
const SECTION_NUM = String.raw`\d+(?:\.\d+)+`
const LIST_SEP = String.raw`(?:\s*,\s*|\s+and\s+|\s*&\s*|\s*및\s*|\s*과\s*|\s*와\s*|\s*또는\s*|\s+or\s+)`
const RULE_REF = new RegExp(
  String.raw`(?:\bParts?\s+${SECTION_NUM}(?:${LIST_SEP}${SECTION_NUM})*)|(?:${SECTION_NUM}(?:${LIST_SEP}${SECTION_NUM})*\s*항목)`,
  'g',
)
const NUM_IN_REF = new RegExp(SECTION_NUM, 'g')

export type RuleRefPiece = { text: string } | { text: string; num: string }

/** 글을 일반 글 조각과 룰북 번호 조각으로 나눈다. 번호 조각의 text는 번호 그대로다 */
export function splitRuleRefs(text: string): RuleRefPiece[] {
  const pieces: RuleRefPiece[] = []
  let last = 0
  RULE_REF.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = RULE_REF.exec(text))) {
    const start = m.index
    NUM_IN_REF.lastIndex = 0
    let n: RegExpExecArray | null
    while ((n = NUM_IN_REF.exec(m[0]))) {
      const at = start + n.index
      if (at > last) pieces.push({ text: text.slice(last, at) })
      pieces.push({ text: n[0], num: n[0] })
      last = at + n[0].length
    }
  }
  if (last < text.length) pieces.push({ text: text.slice(last) })
  return pieces
}

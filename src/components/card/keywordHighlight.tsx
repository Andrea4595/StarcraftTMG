import { Fragment, type ReactNode } from 'react'
import { KEYWORDS, type KeywordEntry } from '../../data/keywords'
import { KeywordButton } from './KeywordButton'
import { splitRuleRefs } from '../../data/rulebook'
import { RuleRefButton } from '../RuleRefButton'

/**
 * 문법적으로 너무 흔한 단어라 강조하면 오히려 지저분해지는 키워드는 뺀다. '적', '아군', '안에'
 * 같은 건 거의 모든 문장에 등장해서 강조로서의 의미가 없다.
 */
const EXCLUDED_IDS = new Set(['ENEMY', 'FRIENDLY', 'STATUS', 'WHOLLY WITHIN', 'WITHIN'])

function escapeLiteral(ch: string): string {
  return /[.*+?^${}()|[\]\\]/.test(ch) ? `\\${ch}` : ch
}

/**
 * 키워드 이름 템플릿(예: '버프 [능력치](X)', '안티-회피(X)')을, 실제 능력 설명 본문에 등장하는
 * 형태와 매칭되는 정규식 소스로 바꾼다.
 * - [단어] 자리는 본문에서는 대괄호 없이 실제 값이 그대로 들어간다 (예: '버프 스피드(1)')
 * - (X)/(Y)/(Unit Name)처럼 괄호로 감싼 자리는 실제 값이 그 괄호 안에 들어간다
 * - 괄호/대괄호 밖에 홀로 있는 X/Y는 괄호 없이 숫자만 들어간다. 문자열 맨 끝에 있으면
 *   (예: '임팩트(X) Y') 실제 텍스트에서 그 값 자체가 생략되는 경우가 흔해서, 매칭 대상에서 뺀다.
 */
function buildPatternSource(template: string): string {
  let out = ''
  let i = 0
  while (i < template.length) {
    const ch = template[i]
    if (ch === '[') {
      const end = template.indexOf(']', i)
      if (end === -1) {
        out += escapeLiteral(ch)
        i += 1
        continue
      }
      out += '[^\\s()]+'
      i = end + 1
      continue
    }
    if (ch === '(') {
      const end = template.indexOf(')', i)
      if (end === -1) {
        out += escapeLiteral(ch)
        i += 1
        continue
      }
      out += '\\([^)]*\\)'
      i = end + 1
      continue
    }
    if ((ch === 'X' || ch === 'Y') && (i === 0 || /\s/.test(template[i - 1]))) {
      const rest = template.slice(i + 1)
      if (/^"?\s*$/.test(rest)) {
        out = out.replace(/\s+$/, '')
        break
      }
      out += '\\d+'
      i += 1
      continue
    }
    out += escapeLiteral(ch)
    i += 1
  }
  return out
}

/**
 * 영문 키워드가 더 긴 단어의 일부로 잘못 매칭되는 걸 막는다 (예: 'READY'가 'already' 안의
 * 'ready'에 매칭됨). \b는 한글을 '단어 문자'로 취급하지 않아 한글 패턴 앞뒤에 아예 매칭이 안 되는
 * 부작용이 있어 쓸 수 없다 — 대신 "매칭 앞뒤에 라틴 문자가 없어야 한다"는 조건만 lookaround로
 * 걸어서, 한글 패턴은 그대로 두고 영문 패턴의 부분 문자열 오매칭만 막는다.
 */
function guardLatinBoundary(pattern: string): string {
  return `(?<![A-Za-z])(?:${pattern})(?![A-Za-z])`
}

const PATTERN_SOURCES = KEYWORDS.filter((k) => !EXCLUDED_IDS.has(k.id))
  .flatMap((k) => [k.name.ko, k.name.en])
  .filter((s, index, all) => s.length > 0 && all.indexOf(s) === index)
  .map(buildPatternSource)
  .filter((s) => s.length > 0)
  .map(guardLatinBoundary)
  // 더 길고 구체적인 패턴을 먼저 시도해야, 짧은 패턴이 긴 키워드의 일부를 가로채지 않는다
  // (예: '상태'보다 '인게이지 상태'가 먼저 매칭되어야 함)
  .sort((a, b) => b.length - a.length)

// 'i' 플래그: 키워드 사전의 영문 이름은 전부 대문자(예: 'ENGAGED')인데, 실제 능력 설명 영문
// 본문은 일반 문장 표기('Engaged')를 쓰기 때문에 대소문자를 구분하면 영문 쪽은 거의 매칭되지
// 않는다. 한글에는 대소문자가 없어 영향이 없다. 실제로 강조되는 텍스트는 match[0]을 그대로
// 쓰므로 표기(대소문자)는 원문 그대로 보여진다.
const COMBINED =
  PATTERN_SOURCES.length > 0 ? new RegExp(PATTERN_SOURCES.map((p) => `(?:${p})`).join('|'), 'gi') : null

/** 능력 설명 본문에서 실제로 어떤 키워드가 언급됐는지 찾기 위한, 엔트리별 매칭 정규식 */
const KEYWORD_ENTRY_PATTERNS: { entry: KeywordEntry; regex: RegExp }[] = KEYWORDS.filter(
  (k) => !EXCLUDED_IDS.has(k.id),
)
  .map((entry) => {
    const sources = [entry.name.ko, entry.name.en]
      .filter((s, i, all) => s.length > 0 && all.indexOf(s) === i)
      .map(buildPatternSource)
      .filter((s) => s.length > 0)
      .map(guardLatinBoundary)
    return sources.length > 0 ? { entry, regex: new RegExp(sources.map((p) => `(?:${p})`).join('|'), 'i') } : null
  })
  .filter((p): p is { entry: KeywordEntry; regex: RegExp } => p !== null)

/**
 * 이름 템플릿에서 (X)/(Y)/[Tag] 같은 값 자리와 괄호 밖에 홀로 있는 X/Y를 지워 순수 이름만 남긴다.
 * 무기 프로필의 KEYWORD 칸(예: 'LONG RANGE', 'ANTI-EVADE')은 이미 이 형태(값 없는 순수 이름)로
 * 저장되어 있어서, 키워드 사전 id도 같은 방식으로 다듬어야 서로 비교/매칭할 수 있다. 한글 이름
 * 템플릿(예: '안티-회피(X)')에도 그대로 써서, KEYWORD 칸에 값과 함께 보여줄 때 "안티-회피(X) (1)"처럼
 * 자리표시자가 실제 값 옆에 중복으로 남지 않게 한다.
 */
function stripPlaceholder(template: string): string {
  return template
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/"/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok && tok !== 'X' && tok !== 'Y')
    .join(' ')
    .trim()
}

const KEYWORD_BASE_NAME_MAP = new Map<string, KeywordEntry>(
  KEYWORDS.map((entry) => [stripPlaceholder(entry.id).toUpperCase(), entry]),
)

/** 무기 KEYWORD 칸의 이름(예: 'LONG RANGE')으로 키워드 사전 엔트리를 찾는다. 못 찾으면 undefined */
export function keywordEntryForName(name: string): KeywordEntry | undefined {
  return KEYWORD_BASE_NAME_MAP.get(name.toUpperCase())
}

/**
 * 이미 localize()로 번역된 키워드 이름(예: '안티-회피(X)')에서 (X)/[Tag] 값 자리를 지워, 무기
 * KEYWORD 칸처럼 실제 값(suffix)을 따로 붙이는 자리에 쓸 수 있는 순수 이름으로 만든다.
 */
export function stripKeywordPlaceholder(localizedName: string): string {
  return stripPlaceholder(localizedName)
}

/**
 * 능력 설명 본문에서 키워드 용어를 찾아, 누르면 그 룰을 모달로 띄우는 버튼으로 감싼 노드 배열을 만든다.
 * 룰북 번호("8.9.4 항목", "Part 8.9.4")는 누르면 룰북 섹션을 여는 버튼으로 바꾼다.
 */
export function highlightKeywords(text: string): ReactNode {
  if (!text) return text
  const pieces = splitRuleRefs(text)
  if (pieces.length === 1 && !('num' in pieces[0])) return highlightKeywordTerms(text)
  return pieces.map((piece, i) =>
    'num' in piece ? (
      <RuleRefButton key={`ref${i}`} num={piece.num}>
        {piece.text}
      </RuleRefButton>
    ) : (
      <Fragment key={`txt${i}`}>{highlightKeywordTerms(piece.text)}</Fragment>
    ),
  )
}

function highlightKeywordTerms(text: string): ReactNode {
  if (!COMBINED || !text) return text

  COMBINED.lastIndex = 0
  const nodes: ReactNode[] = []
  let lastEnd = 0
  let match: RegExpExecArray | null
  let key = 0

  while ((match = COMBINED.exec(text))) {
    if (match[0].length === 0) {
      COMBINED.lastIndex += 1
      continue
    }
    if (match.index > lastEnd) nodes.push(text.slice(lastEnd, match.index))
    const term = match[0]
    const entry = KEYWORD_ENTRY_PATTERNS.find((p) => p.regex.test(term))?.entry
    nodes.push(
      entry ? (
        <KeywordButton key={key++} entry={entry} className="card-rule-keyword card-rule-keyword-btn">
          {term}
        </KeywordButton>
      ) : (
        <span className="card-rule-keyword" key={key++}>
          {term}
        </span>
      ),
    )
    lastEnd = match.index + match[0].length
  }
  if (lastEnd < text.length) nodes.push(text.slice(lastEnd))
  return nodes
}

/**
 * 본문에서 언급된 키워드 id들. 본문 강조(highlightKeywordTerms)와 같은 방식으로 찾으므로, 카드
 * 상세에서 강조돼 보이는 키워드와 결과가 같다 (키워드 창의 '나오는 카드' 목록에 쓴다).
 */
export function keywordIdsMentionedIn(text: string): Set<string> {
  const ids = new Set<string>()
  if (!COMBINED || !text) return ids
  const re = new RegExp(COMBINED.source, COMBINED.flags)
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    if (match[0].length === 0) {
      re.lastIndex += 1
      continue
    }
    const term = match[0]
    const entry = KEYWORD_ENTRY_PATTERNS.find((p) => p.regex.test(term))?.entry
    if (entry) ids.add(entry.id)
  }
  return ids
}

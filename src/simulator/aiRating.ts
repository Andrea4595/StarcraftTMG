/**
 * AI 평가 (👍👎 + 코멘트): 추천(💡) 카드나 '방금' 띠의 AI 행동에 사용자가 남긴 평가를
 * 그 순간의 판 상황(행동 전 게임), 고른 수, 상위 후보·가중치와 함께 feedback/ 모음에 남긴다.
 * - 늘 익명 문서(uid 없음)로 보낸다: 로그인 사용자의 '내 피드백' 목록을 평가로 채우지 않고, 기존 보안 규칙 그대로 쓴다.
 * - category 'other', source 'simulator', text는 '[AI 평가 👍|👎 추천|AI] 코멘트', context는 JSON (kind: 'ai-rating').
 * - 나중에 이 라벨로 전술 퍼즐(src/autobattle/puzzles.ts)을 만든다: node scripts/feedback-admin.mjs ratings
 */
import type { AiOption, AiPlan, Game, LogEntry, Side } from '../engine'
import { planSummary } from './planSummary'

/** feedback.ts RATING_CONTEXT_MAX와 같다 (Firestore 규칙 200,000자). 이 파일은 Firebase 없이 시험하려고 따로 둔다 */
export const RATING_CONTEXT_MAX = 200_000

export type AiVote = 'up' | 'down'
export type AiRatingKind = 'tip' | 'ai'

export const AI_RATING_TAG = '[AI 평가'

/** 판 스냅샷 (제보하기와 같은 모양: 카드는 id만, 기록은 끝 80줄) */
export function gameSnapshot(g: Game) {
  return {
    ...g,
    // abilities: 업그레이드를 반영한 능력 id 목록 (카드 id만으로는 업그레이드가 빠져서 평가 퍼즐이 다른 판이 된다, 2026-12-22)
    units: g.units.map(({ card, ...u }) => ({ ...u, card: card.id, abilities: card.abilities.map((a) => a.id) })),
    cards: g.cards && Object.fromEntries(Object.entries(g.cards).map(([sd, cs]) => [sd, cs.map((c) => ({ key: c.key, card: c.card.id, ready: c.ready }))])),
    log: g.log.slice(-80),
  }
}

export interface AiRatingInput {
  kind: AiRatingKind
  vote: AiVote
  comment: string
  /** 행동 전 판 (추천: 지금 판, AI 행동: 그 활성화를 시작할 때 판) */
  game: Game
  side: Side
  /** 평가한 수 (추천이면 보여 준 추천, AI면 실제로 고른 수) */
  plan: AiPlan | null | unknown
  /** 추천: 다른 추천들 (유닛마다 하나) */
  plans?: AiPlan[]
  /** 가중치 높은 후보 (최대 8개) */
  options?: { plan: unknown; weight: number }[]
  /** 화면에 보인 글 (추천 문장, 추천 이유, '방금' 줄) */
  shown?: { text?: string; why?: string[]; lines?: LogEntry[] }
  /** AI 행동: 같은 활성화에서 이어 고른 수 (능력 다음 행동·보조 무기) */
  followUps?: unknown[]
  /** 게임 기록 id (engine-logs/, 다시 돌리기용) */
  recordId?: string
  url?: string
}

const isPlan = (p: unknown): p is AiPlan => !!p && typeof p === 'object' && 'kind' in (p as object)

export function topOptions(options: AiOption[], n = 8) {
  return [...options]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, n)
    .map((o) => ({ plan: planSummary(o.plan), weight: Math.round(o.weight * 1000) / 1000 }))
}

/** Firestore에 보낼 본문과 상황 JSON (순수 함수: 시험용) */
export function ratingDoc(r: AiRatingInput): { text: string; context: string } {
  const head = `${AI_RATING_TAG} ${r.vote === 'up' ? '👍' : '👎'} ${r.kind === 'tip' ? '추천' : 'AI'}]`
  const comment = r.comment.trim()
  const text = comment ? `${head} ${comment}` : head
  const body = {
    kind: 'ai-rating',
    v: 1,
    at: new Date().toISOString(),
    url: r.url ?? (typeof location !== 'undefined' ? location.href : ''),
    rating: { kind: r.kind, vote: r.vote, comment, side: r.side },
    plan: isPlan(r.plan) ? planSummary(r.plan) : (r.plan ?? null),
    plans: r.plans?.map(planSummary),
    options: r.options,
    followUps: r.followUps,
    shown: r.shown,
    recordId: r.recordId,
    game: gameSnapshot(r.game),
  }
  let context = JSON.stringify(body)
  // 너무 길면 덜 중요한 것부터 뺀다 (잘라 내면 JSON이 깨진다)
  if (context.length > RATING_CONTEXT_MAX) context = JSON.stringify({ ...body, options: body.options?.slice(0, 3), game: { ...body.game, log: body.game.log.slice(-20) } })
  if (context.length > RATING_CONTEXT_MAX) context = JSON.stringify({ ...body, options: undefined, game: null })
  return { text, context }
}

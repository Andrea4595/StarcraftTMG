/**
 * 사용자 AI 평가(👍👎, src/simulator/aiRating.ts)를 전술 퍼즐로: 평가한 순간의 판(행동 전 스냅샷)에서
 * AI가 다시 고른 첫 수가 👎 받은 수와 같으면 틀림, 👍 받은 수와 같으면 맞음.
 * 퍼즐 파일은 scripts/bench/rating-puzzles/<평가 id>.json (scripts/ai-rating-puzzles.ts가 만든다),
 * scripts/ai-puzzles.ts가 손으로 만든 퍼즐과 함께 돌린다.
 */
import { getUnit, type AiPlan, type Game, type Side } from '../engine'
import { RACE_DATA } from '../simulator/races'
import type { TacticalCard, UnitCard } from '../types'
import type { Puzzle } from './puzzles'

/** 평가 하나로 만든 퍼즐 파일 */
export interface RatingPuzzleFile {
  /** 평가 문서 id */
  id: string
  createdAt: string
  vote: 'up' | 'down'
  /** 사용자 코멘트 (퍼즐의 전술 한 줄) */
  comment: string
  side: Side
  /** 평가한 수 (planSummary 모양: 무기·능력은 id만) */
  plan: Record<string, unknown>
  /** 행동 전 판 스냅샷 (카드는 id만) */
  game: Record<string, unknown>
}

const UNITS = new Map<string, UnitCard>()
const CARDS = new Map<string, TacticalCard>()
for (const r of RACE_DATA) {
  for (const u of r.units) UNITS.set(u.id, u)
  for (const c of [...r.factionCards, ...r.tacticalCards]) CARDS.set(c.id, c)
}

/** 스냅샷의 카드 id를 카드 데이터로 되돌린다 */
export function hydrateSnapshot(snap: Record<string, unknown>): Game {
  const s = snap as { units: { card: string; abilities?: string[] }[]; cards?: Record<string, { key: string; card: string; ready: boolean }[]> }
  const units = s.units.map(({ abilities, ...u }) => {
    const base = UNITS.get(u.card)
    if (!base) throw new Error(`unknown unit card ${u.card}`)
    // 업그레이드를 반영한 능력 목록이 있으면 그대로 (기본 능력 또는 업그레이드 능력에서 찾는다)
    const pool = [...base.abilities, ...base.upgrades.map((x) => x.ability)]
    // 같은 id가 둘 (여왕 발톱: 공세·전투 무기)이면 차례로 다음 것을 쓴다
    const taken = new Set<(typeof pool)[number]>()
    const pick = (id: string) => {
      const a = pool.find((x) => x.id === id && !taken.has(x)) ?? pool.find((x) => x.id === id)
      if (a) taken.add(a)
      return a
    }
    const card = abilities ? { ...base, abilities: abilities.map(pick).filter((a): a is (typeof pool)[number] => !!a) } : base
    return { ...u, card }
  })
  const cards = s.cards
    ? Object.fromEntries(
        Object.entries(s.cards).map(([side, cs]) => [
          side,
          cs.map((c) => {
            const card = CARDS.get(c.card)
            if (!card) throw new Error(`unknown tactical card ${c.card}`)
            return { ...c, card }
          }),
        ]),
      )
    : undefined
  return { ...(snap as unknown as Game), units, cards, log: [] } as unknown as Game
}

/** 능력 선택지 id ('A-Nerazim-0:Darkness Descends::#0')에서 능력 이름 */
const abilityOf = (optionId: unknown) => (typeof optionId === 'string' ? optionId.split(':')[1] ?? optionId : '')

/** 평가한 수와 같은 수인가: 같은 종류·유닛·대상·무기/능력, 이동류는 대표 모형이 3″ 안 */
export function samePlan(plan: AiPlan, rated: Record<string, unknown>, g: Game): boolean {
  if (plan.kind !== rated.kind) return false
  const p = plan as unknown as Record<string, unknown>
  if (plan.kind === 'ability') {
    const o = rated.option as { id?: string; card?: string } | undefined
    const mine = plan.option
    if (o?.card && o.card !== mine.unit) return false
    return abilityOf(o?.id) === mine.ability.id || (o?.id ?? '').includes(mine.ability.id)
  }
  if ('unit' in p && rated.unit !== undefined && p.unit !== rated.unit) return false
  if ('target' in p && rated.target !== undefined && p.target !== rated.target) return false
  if ('weapon' in p && rated.weapon !== undefined && (p.weapon as { id: string }).id !== rated.weapon) return false
  const models = rated.models as [number, number][] | undefined
  const mine = p.models as { x: number; y: number }[] | undefined
  if (models?.length && mine?.length) {
    // 대표(첫) 모형 자리 비교. 유닛이 없어졌으면 같은 수로 보지 않는다
    if (!g.units.some((u) => u.uid === p.unit)) return false
    return Math.hypot(mine[0].x - models[0][0], mine[0].y - models[0][1]) <= 3
  }
  return true
}

export function ratingPuzzle(f: RatingPuzzleFile): Puzzle {
  return {
    id: `rating-${f.id.slice(0, 8)}`,
    rule: `${f.vote === 'down' ? '👎' : '👍'} ${f.comment || '(코멘트 없음)'}`,
    side: f.side,
    game: () => hydrateSnapshot(f.game),
    ok: (plan, g) => (f.vote === 'down' ? !samePlan(plan, f.plan, g) : samePlan(plan, f.plan, g)),
  }
}

/** 평가 JSONL 한 줄(feedback-admin ratings)을 퍼즐 파일로. 판·수가 없거나 되살릴 수 없으면 null */
export function ratingToFile(r: Record<string, unknown>): RatingPuzzleFile | null {
  const rating = r.rating as { vote?: 'up' | 'down'; comment?: string; side?: Side } | undefined
  const plan = r.plan as Record<string, unknown> | null
  const game = r.game as Record<string, unknown> | undefined
  if (!rating?.vote || !rating.side || !plan || typeof plan !== 'object' || !('kind' in plan) || !game) return null
  try {
    const g = hydrateSnapshot(game)
    if ('unit' in plan && typeof plan.unit === 'string') getUnit(g, plan.unit)
  } catch {
    return null
  }
  return { id: String(r.id), createdAt: String(r.createdAt ?? ''), vote: rating.vote, comment: rating.comment ?? '', side: rating.side, plan, game }
}

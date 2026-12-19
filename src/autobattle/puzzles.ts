/**
 * 전술 퍼즐 시험지: 사용자가 알려 준 전술을 고정된 작은 장면으로 만들고, AI가 실제로 고르는 첫 행동(한 수 앞 보기 포함)이
 * 그 전술에 맞는지 여러 번 뽑아 맞힌 비율을 잰다. 판 전체 승패보다 빠르고, 무엇이 망가졌는지 바로 보인다.
 * scripts/ai-puzzles.ts가 돌린다.
 */
import { MISSION_CARDS } from '../data/scenario'
import { marine } from '../data/terran/units/marine'
import { medic } from '../data/terran/units/medic'
import { siegeTank } from '../data/terran/units/siegeTank'
import { zergling } from '../data/zerg/units/zergling'
import { roach } from '../data/zerg/units/roach'
import { hydralisk } from '../data/zerg/units/hydralisk'
import { hydraliskDen } from '../data/zerg/tactical/hydraliskDen'
import { alarak } from '../data/protoss/units/alarak'
import { zealot } from '../data/protoss/units/zealot'
import { artanis } from '../data/protoss/units/artanis'
import { stukov } from '../data/zerg/units/stukov'
import { infestedTrooper } from '../data/zerg/units/infestedTrooper'
import { queen } from '../data/zerg/units/queen'
import { aiActivation, getUnit, newGame, seeded, setDecisionRng, setEngineRng, unitDist, type AiPlan, type Game, type Side, type UnitSetup } from '../engine'
import type { TacticalCard, UnitCard } from '../types'

export interface Puzzle {
  id: string
  /** 사용자가 말한 전술 (한 줄) */
  rule: string
  game: () => Game
  side: Side
  /** 고른 첫 행동이 전술에 맞는지 (g는 행동 전 판) */
  ok: (plan: AiPlan, g: Game) => boolean
}

const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
type Spot = { card: UnitCard; side: Side; models: number; at: [number, number]; upgrades?: UnitSetup['upgrades']; activated?: boolean; statuses?: string[]; reserve?: boolean; damage?: number }

function scene(spots: Spot[], phase: Game['phase'], turn: Side, cards?: Partial<Record<Side, TacticalCard[]>>, marker: [number, number] = [27, 34]): Game {
  let g = newGame(
    { board: { w: 54, h: 36 }, markers: [{ n: 5, x: marker[0], y: marker[1] }], mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'A', race: 'Terran' }, B: { name: 'B', race: 'Zerg' } } },
    spots.map((s) => ({ side: s.side, card: s.card, models: s.models, upgrades: s.upgrades })),
    cards,
  )
  g = {
    ...g,
    units: g.units.map((u, i) => {
      const s = spots[i]
      const step = 2 * u.r + 0.3
      return { ...u, onField: !s.reserve, activated: !!s.activated, statuses: s.statuses, damage: s.damage ?? 0, models: u.models.map((m, k) => ({ ...m, x: s.at[0] + (k % 4) * step, y: s.at[1] + Math.floor(k / 4) * step })) }
    }),
  }
  return { ...g, phase, turn, round: 2 }
}

const upgrade = (c: UnitCard, id: string): UnitSetup['upgrades'] => {
  const a = c.upgrades?.find((u) => u.ability.id === id)
  return a ? [{ ability: a.ability }] : []
}

const usesAbility = (p: AiPlan, id: string) => p.kind === 'ability' && p.option.ability.id === id

export const PUZZLES: Puzzle[] = [
  {
    id: 'shoot-the-charger',
    rule: '사격 유닛은 곧 돌격해 올 근접 유닛을 먼저 쏜다',
    side: 'A',
    game: () =>
      scene(
        [
          { card: marine, side: 'A', models: 5, at: [20, 10] },
          { card: zergling, side: 'B', models: 6, at: [18, 18] },
          { card: roach, side: 'B', models: 2, at: [28, 17] },
        ],
        'assault',
        'A',
      ),
    ok: (p) => p.kind === 'shoot' && p.target === 'B-Zergling',
  },
  {
    id: 'ranged-card-needs-shot',
    rule: '쏠 대상이 없으면 원거리 강화 카드(발사 공격)를 쓰지 않는다',
    side: 'B',
    game: () =>
      scene(
        [
          { card: hydralisk, side: 'B', models: 2, at: [10, 30] },
          { card: marine, side: 'A', models: 5, at: [30, 14] },
        ],
        'assault',
        'B',
        { B: [hydraliskDen] },
      ),
    ok: (p) => !usesAbility(p, 'Missile Attacks'),
  },
  {
    id: 'siege-held',
    rule: '공성 전차는 교전하지 않았으면 공성 모드를 풀지 않는다',
    side: 'A',
    game: () =>
      scene(
        [
          { card: siegeTank, side: 'A', models: 1, at: [27, 4], upgrades: upgrade(siegeTank, 'Mode Transformation'), statuses: ['SIEGE MODE', 'STATIONARY'] },
          { card: zergling, side: 'B', models: 6, at: [20, 30] },
        ],
        'movement',
        'A',
      ),
    ok: (p) => !usesAbility(p, 'Mode Transformation') && p.kind !== 'move',
  },
  {
    id: 'medic-near-bio',
    rule: '메딕은 생체 아군 곁에 머문다',
    side: 'A',
    game: () =>
      scene(
        [
          { card: medic, side: 'A', models: 1, at: [20, 6] },
          { card: marine, side: 'A', models: 5, at: [22, 8], activated: true },
          { card: zergling, side: 'B', models: 6, at: [24, 28] },
        ],
        'movement',
        'A',
      ),
    ok: (p, g) => {
      if (p.kind !== 'move') return p.kind !== 'deploy'
      const moved = { ...getUnit(g, 'A-Medic'), models: p.models }
      return unitDist(moved, getUnit(g, 'A-Marine')) <= 6
    },
  },
  {
    id: 'alarak-with-partner',
    rule: '알라라크는 동료(생체 아군) 8″ 안에 머문다',
    side: 'A',
    game: () =>
      scene(
        [
          { card: alarak, side: 'A', models: 1, at: [20, 6] },
          { card: zealot, side: 'A', models: 2, at: [24, 8], activated: true },
          { card: zergling, side: 'B', models: 6, at: [40, 26] },
        ],
        'movement',
        'A',
      ),
    ok: (p, g) => {
      if (p.kind !== 'move') return true
      const moved = { ...getUnit(g, 'A-Alarak'), models: p.models }
      return unitDist(moved, getUnit(g, 'A-Zealot')) <= 8
    },
  },
  {
    id: 'melee-charges',
    rule: '근접 유닛은 확실히 닿는 돌격을 놓치지 않는다',
    side: 'B',
    game: () =>
      scene(
        [
          { card: zergling, side: 'B', models: 6, at: [20, 14] },
          { card: marine, side: 'A', models: 5, at: [21, 19] },
        ],
        'assault',
        'B',
      ),
    ok: (p) => p.kind === 'charge',
  },
  {
    id: 'burrow-ambush-deploy',
    rule: '잠복 기습이 있으면 (곧바로 돌격각이 없는 한) 잠복 기습으로 전개한다',
    side: 'B',
    game: () =>
      scene(
        [
          { card: hydralisk, side: 'B', models: 2, at: [10, 2], reserve: true, upgrades: upgrade(hydralisk, 'Burrow Ambush') },
          { card: marine, side: 'A', models: 5, at: [30, 30] },
        ],
        'movement',
        'B',
      ),
    ok: (p) => p.kind === 'deploy' && p.route?.kind === 'ambush',
  },
  {
    id: 'stukov-last',
    rule: '스투코프는 감염을 퍼뜨릴 아군(감염된 병사)이 감염을 다 퍼뜨린 뒤 활성화해 한 번에 터뜨린다',
    side: 'B',
    game: () =>
      scene(
        [
          { card: stukov, side: 'B', models: 1, at: [20, 14] },
          { card: infestedTrooper, side: 'B', models: 3, at: [26, 14] },
          { card: marine, side: 'A', models: 5, at: [22, 22] },
        ],
        'assault',
        'B',
        { B: [hydraliskDen] },
      ),
    ok: (p) => !('unit' in p) || p.unit !== 'B-Stukov',
  },
  {
    id: 'artanis-prism-swap',
    rule: '아르타니스는 죽어 가는 아군 자리를 위상 분광기로 대신 맡으며 나온다',
    side: 'A',
    game: () =>
      scene(
        [
          { card: artanis, side: 'A', models: 1, at: [2, 2], reserve: true },
          { card: zealot, side: 'A', models: 1, at: [26, 16], damage: 1 },
          { card: zergling, side: 'B', models: 12, at: [22, 19] },
          { card: roach, side: 'B', models: 3, at: [30, 20] },
        ],
        'movement',
        'A',
      ),
    ok: (p) => p.kind === 'ability' && p.option.ability.id === 'Phase Prism',
  },
  {
    id: 'queen-creep-line',
    rule: '여왕은 점막 밖 아군 전열 곁에 점막 종양을 놓아 점막을 대 준다',
    side: 'B',
    game: () =>
      scene(
        [
          { card: queen, side: 'B', models: 1, at: [20, 10] },
          { card: zergling, side: 'B', models: 6, at: [23, 12], activated: true },
          { card: marine, side: 'A', models: 5, at: [30, 30] },
        ],
        'movement',
        'B',
        { B: [hydraliskDen] },
      ),
    ok: (p) => p.kind === 'ability' && p.option.ability.id === 'Spawn Creep Tumor',
  },
]

/** 퍼즐 하나를 tries번 풀어 맞힌 수 (뽑기 무작위만 바꾼다) */
export async function solvePuzzle(pz: Puzzle, tries: number): Promise<{ ok: number; plans: string[] }> {
  let ok = 0
  const plans: string[] = []
  const g = pz.game()
  for (let t = 0; t < tries; t++) {
    const prevE = setEngineRng(seeded(1000 + t))
    const prevD = setDecisionRng(seeded(2000 + t))
    try {
      let first: AiPlan | null = null
      await aiActivation({ override: (_g, _s, plan) => ((first ??= plan), null) }, g, pz.side)
      if (first && pz.ok(first, g)) ok++
      const f = first as AiPlan | null
      plans.push(f ? `${f.kind}${'target' in f ? ':' + f.target : ''}${f.kind === 'ability' ? ':' + f.option.ability.id : ''}` : 'none')
    } finally {
      setEngineRng(prevE)
      setDecisionRng(prevD)
    }
  }
  return { ok, plans }
}

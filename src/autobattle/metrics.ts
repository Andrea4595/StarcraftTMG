/**
 * 유닛 지표: 한 판에서 유닛마다 한 일(준 피해, 없앤 광물 가치, 살아남음, 마커, 능력 사용)을 세고,
 * 여러 판을 카드별로 모은다. '가치'는 광물 비용으로 잰다: 없앤 광물 = 대상 비용 × 없앤 모형 / 시작 모형.
 */
import type { Side } from '../engine/types'
import type { BattleTrace, TraceUnit } from './trace'

export interface UnitGameStats {
  gameId: string
  seed?: number
  uid: string
  side: Side
  cardId: string
  name: TraceUnit['name']
  cost: number
  models: number
  won: boolean | null
  deployed: boolean
  survived: boolean
  damageDealt: number
  modelsKilled: number
  /** 없앤 광물 가치 */
  valueKilled: number
  damageTaken: number
  modelsLost: number
  valueLost: number
  attacks: number
  /** 피해를 하나도 못 준 공격 */
  blanks: number
  activations: number
  holds: number
  charges: number
  /** 득점 단계에서 마커 경합에 낀 횟수 */
  markerRounds: number
  /** 능력 id → 쓴 횟수 */
  abilityUses: Record<string, number>
  /** 능력 id → 후보로 나왔던 판단 수 */
  abilityOffered: Record<string, number>
  /** 쏘거나 휘두른 무기 id */
  weaponsUsed: string[]
  weapons: string[]
  actives: string[]
}

export function unitGameStats(t: BattleTrace): UnitGameStats[] {
  const byUid = new Map(t.units.map((u) => [u.uid, u]))
  const valueOf = (uid: string, removed: number) => {
    const u = byUid.get(uid)
    return u ? (u.cost * removed) / Math.max(1, u.models) : 0
  }
  return t.units.map((u) => {
    const mine = t.attacks.filter((a) => a.attacker === u.uid)
    const hitMe = t.attacks.filter((a) => a.target === u.uid)
    const acts = t.decisions.filter((d) => d.unit === u.uid)
    const end = t.end.find((e) => e.uid === u.uid)
    const abilityUses: Record<string, number> = {}
    const abilityOffered: Record<string, number> = {}
    for (const d of acts) if (d.kind === 'ability' && d.ability) abilityUses[d.ability] = (abilityUses[d.ability] ?? 0) + 1
    for (const d of t.decisions)
      for (const o of new Set(d.offered ?? [])) {
        const [uid, ab] = o.split(':')
        if (uid === u.uid && ab) abilityOffered[ab] = (abilityOffered[ab] ?? 0) + 1
      }
    return {
      gameId: t.id,
      seed: t.seed,
      uid: u.uid,
      side: u.side,
      cardId: u.cardId,
      name: u.name,
      cost: u.cost,
      models: u.models,
      won: t.winner === null ? null : t.winner === u.side,
      deployed: !!end?.deployed,
      survived: (end?.models ?? 0) > 0,
      damageDealt: mine.reduce((n, a) => n + a.damage, 0),
      modelsKilled: mine.reduce((n, a) => n + a.removed, 0),
      valueKilled: mine.reduce((n, a) => n + valueOf(a.target, a.removed), 0),
      damageTaken: hitMe.reduce((n, a) => n + a.damage, 0),
      modelsLost: u.models - (end?.models ?? 0),
      valueLost: valueOf(u.uid, u.models - (end?.models ?? 0)),
      attacks: mine.filter((a) => a.kind !== 'impact').length,
      blanks: mine.filter((a) => a.kind !== 'impact' && a.damage === 0).length,
      activations: acts.filter((d) => d.kind !== 'pass').length,
      holds: acts.filter((d) => d.kind === 'hold').length,
      charges: acts.filter((d) => d.kind === 'charge').length,
      markerRounds: (t.markers ?? []).filter((m) => m.units.includes(u.uid)).length,
      abilityUses,
      abilityOffered,
      weaponsUsed: [...new Set(mine.map((a) => a.weapon).filter((w): w is string => !!w))],
      weapons: u.weapons,
      actives: u.actives,
    }
  })
}

export interface UnitAggregate {
  cardId: string
  name: TraceUnit['name']
  /** 이 카드가 나온 유닛 수 (판 × 유닛) */
  n: number
  avgCost: number
  /** 없앤 광물 ÷ 자기 비용 (1이면 제값) */
  efficiency: number
  /** 잃은 광물 ÷ 자기 비용 */
  lossRate: number
  survival: number
  deployRate: number
  /** 이 유닛이 낀 쪽의 승률 (무승부 제외) */
  winRate: number | null
  killsPerGame: number
  damagePerGame: number
  blankRate: number
  holdRate: number
  markerPerGame: number
  /** 능력 id → { 쓴 판 비율, 후보였던 판 비율 } */
  abilities: Record<string, { usedIn: number; offeredIn: number; uses: number }>
  /** 무기 id → 한 번이라도 쓴 판 비율 */
  weapons: Record<string, number>
  games: UnitGameStats[]
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

export function aggregate(stats: UnitGameStats[]): UnitAggregate[] {
  const groups = new Map<string, UnitGameStats[]>()
  for (const s of stats) groups.set(s.cardId, [...(groups.get(s.cardId) ?? []), s])
  return [...groups.entries()].map(([cardId, g]) => {
    const cost = sum(g.map((s) => s.cost))
    const decided = g.filter((s) => s.won !== null)
    const acts = sum(g.map((s) => s.activations))
    const abilities: UnitAggregate['abilities'] = {}
    for (const id of new Set(g.flatMap((s) => s.actives)))
      abilities[id] = {
        usedIn: g.filter((s) => (s.abilityUses[id] ?? 0) > 0).length / g.length,
        offeredIn: g.filter((s) => (s.abilityOffered[id] ?? 0) > 0).length / g.length,
        uses: sum(g.map((s) => s.abilityUses[id] ?? 0)),
      }
    const weapons: UnitAggregate['weapons'] = {}
    for (const id of new Set(g.flatMap((s) => s.weapons))) weapons[id] = g.filter((s) => s.weaponsUsed.includes(id)).length / g.length
    const attacks = sum(g.map((s) => s.attacks))
    return {
      cardId,
      name: g[0].name,
      n: g.length,
      avgCost: cost / g.length,
      efficiency: sum(g.map((s) => s.valueKilled)) / Math.max(1, cost),
      lossRate: sum(g.map((s) => s.valueLost)) / Math.max(1, cost),
      survival: g.filter((s) => s.survived).length / g.length,
      deployRate: g.filter((s) => s.deployed).length / g.length,
      winRate: decided.length ? decided.filter((s) => s.won).length / decided.length : null,
      killsPerGame: sum(g.map((s) => s.modelsKilled)) / g.length,
      damagePerGame: sum(g.map((s) => s.damageDealt)) / g.length,
      blankRate: attacks ? sum(g.map((s) => s.blanks)) / attacks : 0,
      holdRate: acts ? sum(g.map((s) => s.holds)) / acts : 0,
      markerPerGame: sum(g.map((s) => s.markerRounds)) / g.length,
      abilities,
      weapons,
      games: g,
    }
  })
}

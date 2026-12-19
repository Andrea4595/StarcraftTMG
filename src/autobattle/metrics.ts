/**
 * 유닛 지표: 한 판에서 유닛마다 한 일(준 피해, 없앤 광물 가치, 살아남음, 마커, 능력 사용)을 세고,
 * 여러 판을 카드별로 모은다. '가치'는 광물 비용으로 잰다: 없앤 광물 = 대상 비용 × 없앤 모형 / 시작 모형.
 *
 * 기여도 (사용자와 정함, 2026-12-17): 킬 + 지원 + 점령을 광물로 환산해 더한다.
 * - 킬: 공격과 공격 아닌 효과(폭풍·전이·명중 X)로 없앤 광물 가치. 소환물이 한 것은 부른 유닛 몫
 * - 지원: 치유한 체력 × 그 유닛의 체력당 광물 가치
 * - 차단: 역장·자동 포탑이 막은 적 돌격(기대 근접 피해의 광물 가치)과 마커 진입(승점 0.5) (blocking.ts)
 * - 역할: 막아낸 피해(방어·회피), 탐지, 코비드 반응로, 미끼, 감염 도움, 먹이, 부활 (trace.credits, 자원 1 = 승점 0.25)
 * - 점령: 라운드마다 마커로 얻은 승점을 경합한 유닛에 인구수 비율로 나누고, 승점 1 = K 광물로 환산
 *   (K = 전체 판에서 없앤 광물 ÷ 킬 승점, 즉 킬 승점 1점을 얻는 데 드는 광물 가치)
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
  /** 없앤 광물 가치 (공격 + 효과) */
  valueKilled: number
  /** 그중 공격 아닌 효과로 */
  valueKilledByEffects: number
  /** 파괴한 인구수 (킬 승점) */
  killVP: number
  /** 치유한 체력의 광물 가치 */
  healValue: number
  /** 마커 승점 중 이 유닛 몫 */
  markerVP: number
  /** 차단: 막은 돌격의 광물 가치 */
  blockMinerals: number
  /** 차단: 막은 마커 진입의 승점 */
  blockVP: number
  /** 막은 횟수 */
  blocks: number
  /** 역할별 기여 (trace.credits): 종류 → 광물, 자원 */
  roleMinerals: Record<string, number>
  roleCP: number
  role?: string
  /** 소환물이면 자기가 직접 한 것 (부른 유닛 몫으로도 들어감) */
  ownValueKilled: number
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
  const hpValue = (uid: string, hp: number) => {
    const u = byUid.get(uid)
    return u ? (u.cost * hp) / Math.max(1, u.models * (u.hp ?? 1)) : 0
  }
  // 마커 승점을 경합 유닛에 나눈다 (인구수 0도 조금은 몫이 있게 +0.5)
  const markerShare = new Map<string, number>()
  for (const side of ['A', 'B'] as Side[])
    for (let r = 1; r <= t.rounds; r++) {
      const vp = (t.vpLog ?? []).filter((v) => v.round === r && v.side === side && !v.en.startsWith('Enemy supply destroyed')).reduce((n, v) => n + v.vp, 0)
      if (vp <= 0) continue
      const held = (t.markers ?? []).filter((m) => m.round === r && m.after === side)
      const w = new Map<string, number>()
      for (const m of held)
        m.units.forEach((uid, i) => {
          if (byUid.get(uid)?.side === side) w.set(uid, (w.get(uid) ?? 0) + (m.supply?.[i] ?? 1) + 0.5)
        })
      const total = [...w.values()].reduce((a, b) => a + b, 0)
      for (const [uid, x] of w) markerShare.set(uid, (markerShare.get(uid) ?? 0) + (vp * x) / total)
    }
  const effects = t.effects ?? []
  return t.units.map((u) => {
    const mine = t.attacks.filter((a) => a.attacker === u.uid)
    const hitMe = t.attacks.filter((a) => a.target === u.uid)
    // 아군에게 준 피해(희생, 아군을 덮은 폭풍)는 킬이 아니다
    const myFx = effects.filter((e) => e.kind === 'damage' && e.source === u.uid && byUid.get(e.target)?.side !== u.side)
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
      damageDealt: mine.reduce((n, a) => n + a.damage, 0) + myFx.reduce((n, e) => n + e.amount, 0),
      modelsKilled: mine.reduce((n, a) => n + a.removed, 0) + myFx.reduce((n, e) => n + e.removed, 0),
      valueKilled: mine.reduce((n, a) => n + valueOf(a.target, a.removed), 0) + myFx.reduce((n, e) => n + valueOf(e.target, e.removed), 0),
      valueKilledByEffects: myFx.reduce((n, e) => n + valueOf(e.target, e.removed), 0),
      killVP: mine.reduce((n, a) => n + (a.supplyDelta ?? 0), 0) + myFx.reduce((n, e) => n + (e.supplyDelta ?? 0), 0),
      healValue: effects.filter((e) => e.kind === 'heal' && e.source === u.uid).reduce((n, e) => n + hpValue(e.target, e.amount), 0),
      markerVP: markerShare.get(u.uid) ?? 0,
      blockMinerals: (t.blocks ?? []).filter((b) => b.blocker === u.uid).reduce((n, b) => n + b.minerals, 0),
      blockVP: (t.blocks ?? []).filter((b) => b.blocker === u.uid).reduce((n, b) => n + b.vp, 0),
      blocks: (t.blocks ?? []).filter((b) => b.blocker === u.uid).length,
      roleMinerals: (t.credits ?? []).filter((c) => c.uid === u.uid).reduce((m: Record<string, number>, c) => ({ ...m, [c.kind]: (m[c.kind] ?? 0) + c.minerals }), {}),
      role: u.role,
      roleCP: (t.credits ?? []).filter((c) => c.uid === u.uid).reduce((n, c) => n + (c.cp ?? 0), 0),
      ownValueKilled: [...t.attacks.filter((a) => a.via === u.uid), ...effects.filter((e) => e.via === u.uid && e.kind === 'damage')].reduce((n, a) => n + valueOf(a.target, a.removed), 0),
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
  /** 기여도 (킬 + 지원 + 점령, 광물) ÷ 자기 비용 */
  contribution: number
  /** 판당 기여도 나눠 보기 (광물): 킬, 지원, 점령, 차단, 역할(막은 피해·탐지·미끼 등) */
  parts: { kill: number; support: number; marker: number; block: number; role: number }
  /** 역할 기여 종류별 판당 광물 */
  roleParts: Record<string, number>
  role?: string
  /** 소환물: 판당 자기가 직접 없앤 광물 */
  ownKillPerGame: number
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

/** k = 승점 1점의 광물 가치 (킬 승점 기준) */
export function vpValue(stats: UnitGameStats[]): number {
  const v = sum(stats.map((s) => s.valueKilled))
  const k = sum(stats.map((s) => s.killVP))
  return k > 0 ? v / k : 100
}

/** 자원 1의 광물 가치: 승점 1점의 1/4로 둔다 (능력 하나를 한 번 더 쓰는 값) */
export const CP_VP = 0.25

/**
 * 역할에 따른 점수 가중치 (사용자 2026-12-17: 스탯·능력마다 유닛이 받는 점수 가중치를 달리).
 * 막아낸 피해는 탱커의 일이라 탱커만 다 쳐주고, 다른 역할은 조금만. 나머지 기여는 그 능력을 가진 유닛만 생기므로 그대로.
 */
export function roleWeight(role: string | undefined, kind: string): number {
  if (kind === 'armour') return role === 'tank' ? 1 : 0.25
  return 1
}

/** 역할 기여 합 (광물, 가중치 반영) */
export const roleValue = (s: UnitGameStats, k: number) =>
  Object.entries(s.roleMinerals ?? {}).reduce((a, [kind, v]) => a + v * roleWeight(s.role, kind), 0) + (s.roleCP ?? 0) * CP_VP * k

export function aggregate(stats: UnitGameStats[], k = vpValue(stats)): UnitAggregate[] {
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
      contribution: sum(g.map((s) => s.valueKilled + s.healValue + s.markerVP * k + s.blockMinerals + s.blockVP * k + roleValue(s, k))) / Math.max(1, cost),
      parts: {
        kill: sum(g.map((s) => s.valueKilled)) / g.length,
        support: sum(g.map((s) => s.healValue)) / g.length,
        marker: (sum(g.map((s) => s.markerVP)) * k) / g.length,
        block: sum(g.map((s) => s.blockMinerals + s.blockVP * k)) / g.length,
        role: sum(g.map((s) => roleValue(s, k))) / g.length,
      },
      roleParts: [...new Set(g.flatMap((s) => Object.keys(s.roleMinerals ?? {})))].reduce(
        (m: Record<string, number>, kind) => ({ ...m, [kind]: sum(g.map((s) => s.roleMinerals?.[kind] ?? 0)) / g.length }),
        sum(g.map((s) => s.roleCP ?? 0)) ? { cp: (sum(g.map((s) => s.roleCP ?? 0)) * CP_VP * k) / g.length } : {},
      ),
      role: g[0].role,
      ownKillPerGame: sum(g.map((s) => s.ownValueKilled)) / g.length,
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

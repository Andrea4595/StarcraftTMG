/**
 * 콤보 (사용자 2026-12-20: 플레이어는 유닛 하나씩이 아니라 유닛 사이의 콤보를 보고 운용한다. 노바와 밤까마귀를 함께 움직이듯).
 * 한 유닛이 깔아 둔 효과(적 약화·아군 강화)를 아직 공격하지 않은 다른 아군이 거둔다.
 *
 * - 이어 칠 힘 (공격표): 이번에 아직 공격할 유닛마다, 적마다 지금 칠 수 있는 가장 좋은 공격의 가치 (damageValue 단위)
 * - 깔아 주기 이득 (setupGain): 능력을 쓴 판에서 다른 아군의 이어 칠 힘이 늘어난 만큼 + 적의 이어 칠 힘이 줄어든 만큼의 절반.
 *   능력마다 손으로 정한 가중치 위에 더한다 → 대장갑 미사일 → 노바·불곰 사격, 죽음의 표식, 명령 같은 짝을 따로 적지 않아도 찾는다
 * - 기다리기: 곧 강화될 유닛(받는 쪽)은 깔아 주는 유닛보다 먼저 쏘지 않게 그 유닛의 사격·돌격 가중치를 낮춘다
 *
 * 계산은 판을 바꾸지 않고, 효과를 걸어 볼 때도 엔진 주사위를 건드리지 않는다.
 */
import { damageValue, expectedDamage, prefersRanged } from './ai'
import { rangedTargetProblem } from './attack'
import { type ActiveOption } from './abilities'
import { getUnit, weaponsFor } from './game'
import { alive, isEngaged, speedOf, unitDist } from './geometry'
import { seeded, setEngineRng } from './rng'
import type { Game, Side, Unit } from './types'

/** 공격표 한 칸: 이 공격자가 이 대상에게 쓸 수 있는 무기들과 지금 가장 좋은 가치 */
interface Cell {
  weapons: string[]
  v: number
}
/** 공격자 uid → 대상 uid → 칸 */
type Table = Map<string, Map<string, Cell>>

/** 이번 단계(또는 이어지는 공세 단계)에 아직 공격할 유닛인지 */
function willAttack(g: Game, u: Unit): boolean {
  if (!u.onField || !alive(u)) return false
  // 이동 단계에 건 효과는 공세 단계에 모든 유닛이 다시 활성화해 거둔다
  if (g.phase === 'movement') return true
  return g.phase === 'assault' && !u.activated
}

/** 이 칸에서 가장 좋은 공격 가치 (무기마다 기대 피해를 다시 잰다) */
function cellValue(g: Game, att: Unit, tgt: Unit, weapons: string[]): number {
  let best = 0
  for (const w of weaponsFor(att, 'Assault')) {
    if (!weapons.includes(w.id)) continue
    best = Math.max(best, damageValue(tgt, expectedDamage(g, att, tgt, w, 'ranged')))
  }
  return best
}

/** 닿을 수 있는 무기 (공세: 실제 사격 조건, 이동: 사거리 + 속도 안) */
function reachable(g: Game, att: Unit, tgt: Unit): string[] {
  const out: string[] = []
  const move = g.phase === 'movement' && !isEngaged(g, att) ? (speedOf(att, g) ?? 0) : 0
  for (const w of weaponsFor(att, 'Assault')) {
    if (w.stat.rng === 'E' || typeof w.stat.rng !== 'number') continue
    if (g.phase === 'assault') {
      if (rangedTargetProblem(g, att, tgt, w)) continue
    } else if (unitDist(att, tgt) > w.stat.rng + move + 1e-6) continue
    out.push(w.id)
  }
  return out
}

const tables = new WeakMap<Game, Map<Side, Table>>()

/** side 쪽 공격자들의 공격표 (판마다 캐시) */
function table(g: Game, side: Side): Table {
  let bySide = tables.get(g)
  if (!bySide) tables.set(g, (bySide = new Map()))
  const hit = bySide.get(side)
  if (hit) return hit
  const t: Table = new Map()
  const foes = g.units.filter((e) => e.side !== side && e.onField && alive(e))
  for (const u of g.units) {
    if (u.side !== side || !willAttack(g, u) || !prefersRanged(u)) continue
    const row = new Map<string, Cell>()
    for (const e of foes) {
      const weapons = reachable(g, u, e)
      if (!weapons.length) continue
      row.set(e.uid, { weapons, v: cellValue(g, u, e, weapons) })
    }
    if (row.size) t.set(u.uid, row)
  }
  bySide.set(side, t)
  return t
}

const rowBest = (row: Map<string, Cell> | undefined) => Math.max(0, ...[...(row?.values() ?? [])].map((c) => c.v))

export interface SetupGain {
  /** 합 (아군 이득 + 적 손실의 절반) */
  total: number
  /** 이득을 보는 아군 유닛마다 */
  per: Map<string, number>
}

const NONE: SetupGain = { total: 0, per: new Map() }

/** 한 수 앞 보기의 판 복사본 안에서는 콤보를 재지 않는다 (느려진다. 첫 수의 콤보는 바깥에서 이미 쟀다) */
let quiet = false
export function setComboQuiet(on: boolean): boolean {
  const prev = quiet
  quiet = on
  return prev
}

/**
 * 능력 하나를 썼을 때 다른 유닛들이 얻는 이득. 대상이 있는 능력만 (약화·강화가 그 유닛 하나에 걸린다).
 * 능력을 쓰는 유닛 자신의 이득은 손으로 정한 가중치에 이미 들어 있어서 빼고 잰다.
 */
export function setupGain(g: Game, o: ActiveOption): SetupGain {
  if (quiet || !o.target || o.place || o.freeMove || o.pick || o.respawn) return NONE
  const me = getUnit(g, o.unit)
  const tgt0 = g.units.find((u) => u.uid === o.target)
  if (!tgt0 || !tgt0.onField || !alive(tgt0)) return NONE
  const side = me.side
  let g1: Game
  const prev = setEngineRng(seeded(1))
  try {
    g1 = o.apply(g)
  } catch {
    return NONE
  } finally {
    setEngineRng(prev)
  }
  const tgt1 = g1.units.find((u) => u.uid === o.target)
  if (!tgt1 || !tgt1.onField || !alive(tgt1)) return NONE
  // 약화·강화가 실제로 바뀐 유닛이 없으면 (이동·소환 등) 공격표를 만들 필요가 없다
  const changed = g1.units.some((u1) => {
    const u0 = g.units.find((x) => x.uid === u1.uid)
    return !!u0 && (u0.mods !== u1.mods || u0.boosts !== u1.boosts)
  })
  if (!changed) return NONE
  const own = table(g, side)
  const foe = table(g, side === 'A' ? 'B' : 'A')
  const per = new Map<string, number>()
  let total = 0
  if (tgt0.side !== side) {
    // 적에게 건 효과: 아군이 그 적을 칠 때 더 아프다 (방어 약화 등)
    for (const [uid, row] of own) {
      if (uid === me.uid) continue
      const cell = row.get(tgt1.uid)
      if (!cell) continue
      const att = getUnit(g1, uid)
      const v = cellValue(g1, att, tgt1, cell.weapons)
      const before = rowBest(row)
      const after = Math.max(before, v)
      if (after > before + 1e-6) {
        per.set(uid, after - before)
        total += after - before
      }
    }
    // 그 적이 우리를 칠 힘이 줄었다 (명중·사거리 약화 등)
    const row = foe.get(tgt1.uid)
    if (row) {
      const before = rowBest(row)
      let after = 0
      for (const [eid, cell] of row) {
        const e = g1.units.find((u) => u.uid === eid)
        if (!e || !e.onField || !alive(e)) continue
        const weapons = cell.weapons.filter((w) => reachable(g1, tgt1, e).includes(w))
        if (weapons.length) after = Math.max(after, cellValue(g1, tgt1, e, weapons))
      }
      if (before > after) total += 0.5 * (before - after)
    }
  } else if (tgt1.uid !== me.uid) {
    // 아군에게 건 강화: 그 아군이 칠 때 더 아프다 (명령의 치명타, 사거리·타수 강화 등)
    const row = own.get(tgt1.uid)
    if (row) {
      const before = rowBest(row)
      let after = 0
      for (const e of g1.units) {
        if (e.side === side || !e.onField || !alive(e)) continue
        const weapons = reachable(g1, tgt1, e)
        if (weapons.length) after = Math.max(after, cellValue(g1, tgt1, e, weapons))
      }
      if (after > before + 1e-6) {
        per.set(tgt1.uid, after - before)
        total += after - before
      }
    }
  }
  return total > 0 ? { total, per } : NONE
}

/**
 * 받는 쪽 유닛의 기다리기 배율: 아직 활성화하지 않은 다른 아군이 곧 이 유닛을 강화해 줄 수 있으면
 * (깔아 주기 이득 δ가 이 유닛의 가장 좋은 공격 v에 견줘 크면) 먼저 쏘지 않는다. v / (v + 2δ), 최소 0.35
 */
export function waitScale(bestAttack: number, boost: number): number {
  if (boost <= 0 || bestAttack <= 0 || boost < 0.2 * bestAttack) return 1
  return Math.max(0.35, bestAttack / (bestAttack + 2 * boost))
}

/* ───────── 짝끼리 붙어 다니기 ───────── */

const allyCache = new WeakMap<object, { range: number; tag: string | null }[]>()
/**
 * 다른 아군 하나를 골라 강화하는 활성 능력 (명령 8″ 생체, 원시안 12″, 지배적인 존재 6″ 등).
 * 치유(지원형)와 동료가 필요한 유닛(partnerNeed)은 따로 다뤄서 뺀다
 */
function allyBuffs(u: Unit): { range: number; tag: string | null }[] {
  const hit = allyCache.get(u.card)
  if (hit) return hit
  const out: { range: number; tag: string | null }[] = []
  for (const a of u.card.abilities) {
    if (a.kind !== 'rule' || a.type !== 'Active') continue
    const f = a.simulatorFeature
    if (!f || f.kind !== 'targetOne' || f.side !== 'ally' || typeof f.range !== 'number') continue
    if (/HEAL|Restoration|Transfusion/i.test(a.rule.en)) continue
    out.push({ range: f.range, tag: /Friendly (\w+) Unit/.exec(a.rule.en)?.[1] ?? null })
  }
  allyCache.set(u.card, out)
  return out
}

/** 적 하나에 약화를 거는 활성 능력의 사거리 (대장갑 미사일 12″ 등) */
function enemyDebuffRange(u: Unit): number {
  let r = 0
  for (const a of u.card.abilities) {
    if (a.kind !== 'rule' || a.type !== 'Active') continue
    const f = a.simulatorFeature
    if (f?.kind === 'targetOne' && f.side === 'enemy' && typeof f.range === 'number' && /DEBUFF/.test(a.rule.en)) r = Math.max(r, f.range)
  }
  return r
}

/**
 * 콤보 짝 곁 자리 점수 (사용자 2026-12-20: 노바와 밤까마귀를 함께 움직였다).
 * - 아군 강화 능력이 있는 유닛: 그 능력을 받을 아군 중 화력이 가장 센 유닛의 사거리 안
 * - 적 약화 능력이 있는 유닛: 아군 사격이 닿는 적이 약화 사거리 안에 들어오는 자리
 * moved: 옮긴 뒤 이 유닛. firepowerOf: 유닛 화력 (ai.ts firepower)
 */
export function comboPosScore(g: Game, unit: Unit, moved: Unit, firepowerOf: (u: Unit) => number): number {
  let s = 0
  const friends = g.units.filter((f) => f.side === unit.side && f.uid !== unit.uid && f.onField && alive(f))
  for (const b of allyBuffs(unit)) {
    const mates = friends.filter((f) => !b.tag || f.card.tags.some((t) => t.name === b.tag))
    if (!mates.length) continue
    const best = mates.reduce((a, f) => (firepowerOf(f) > firepowerOf(a) ? f : a))
    const d = unitDist(moved, best)
    s += d <= b.range ? 0.8 : -0.3 * Math.min(4, (d - b.range) / 2)
  }
  const r = enemyDebuffRange(unit)
  if (r > 0) {
    const shooters = friends.filter((f) => prefersRanged(f))
    const covered = g.units.some(
      (e) =>
        e.side !== unit.side && e.onField && alive(e) && unitDist(moved, e) <= r &&
        shooters.some((f) => weaponsFor(f, 'Assault').some((w) => typeof w.stat.rng === 'number' && unitDist(f, e) <= w.stat.rng + (speedOf(f, g) ?? 0))),
    )
    if (covered) s += 0.5
  }
  return s
}

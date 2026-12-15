/**
 * 튜토리얼 '첫 게임 해 보기'의 게임 규칙. 기본 규칙서 8장의 라운드 흐름(이동 → 공세 → 전투 → 득점·정리)을
 * 작은 판(24″×16″) 위에서 그대로 따라 한다. 지형·시야·전술 카드는 빼고 거리만 잰다.
 *
 * 유닛 스탯·무기·분대 정보는 카드 데이터를 그대로 읽는다. 단위는 모두 인치, 좌표는 판의 왼쪽 위가 (0,0)이고
 * 저그 진입 경계가 y=0, 테란 진입 경계가 y=BOARD_H다.
 */
import type { Squad, UnitCard, WeaponProfile } from '../types'
import { marine } from '../data/terran/units/marine'
import { marauder } from '../data/terran/units/marauder'
import { zergling } from '../data/zerg/units/zergling'
import { roach } from '../data/zerg/units/roach'
import { MISSION_CARDS, type MissionSide } from '../data/scenario'
import { parseTarget } from '../roster/combatCalc'

export type Side = 'T' | 'Z'
export type Phase = 'intro' | 'rolloff' | 'movement' | 'assault' | 'combat' | 'control' | 'vp' | 'done'

export const BOARD_W = 24
export const BOARD_H = 16
/** 교전 범위 (기본 규칙서 11장) */
export const ENGAGE = 1
/** 임무 마커 점령 거리 (8.9.1) */
export const CONTROL_RANGE = 3
/** 임무 마커 지름 40mm */
export const MARKER_R = 40 / 25.4 / 2
export const MARKER = { x: BOARD_W / 2, y: BOARD_H / 2 }
/** 베이스 접촉으로 보는 오차 */
const CONTACT = 0.05

/** 튜토리얼 임무: 최전선(국지전). 득점 조건을 카드 그대로 보여 준다 */
export const TUTORIAL_MISSION = MISSION_CARDS.find((m) => m.id === 'frontlines')!
export const TUTORIAL_MISSION_SIDE: MissionSide = TUTORIAL_MISSION.sides.skirmish

export interface Model {
  id: number
  x: number
  y: number
}

export type UnitId = 'marine' | 'marauder' | 'zergling' | 'roach'

export interface Unit {
  id: UnitId
  side: Side
  card: UnitCard
  /** 베이스 반지름(인치) */
  r: number
  models: Model[]
  onField: boolean
  /** 이번 단계에 활성화를 마쳤는지 */
  activated: boolean
  /** 피해 마커 (8.7.4 5단계) */
  damage: number
  /** 라운드 시작 시 현재 인구수. '이번 라운드 동안 파괴한 적의 인구수'를 셀 때 쓴다 */
  roundStartSupply: number
}

export interface LogEntry {
  side: Side | null
  ko: string
  en: string
}

export interface Game {
  phase: Phase
  round: number
  units: Unit[]
  /** 지금 활성화할 차례인 쪽 */
  turn: Side
  /** 지금 단계의 선공 마커를 가진 쪽 */
  firstPlayer: Side
  /** 이번 단계에 패스한 순서 */
  passed: Side[]
  log: LogEntry[]
  markerController: Side | null
  vp: Record<Side, number>
}

const MM = 25.4
const baseRadius = (card: UnitCard) => (card.baseSize.shape === 'circle' ? card.baseSize.diameterMm : card.baseSize.widthMm) / MM / 2

const ROSTER: { id: UnitId; side: Side; card: UnitCard; count: number }[] = [
  { id: 'marine', side: 'T', card: marine, count: 6 },
  { id: 'marauder', side: 'T', card: marauder, count: 2 },
  { id: 'zergling', side: 'Z', card: zergling, count: 8 },
  { id: 'roach', side: 'Z', card: roach, count: 2 },
]

let nextModelId = 1

export function newGame(): Game {
  const units: Unit[] = ROSTER.map(({ id, side, card, count }) => {
    const unit: Unit = {
      id,
      side,
      card,
      r: baseRadius(card),
      models: Array.from({ length: count }, () => ({ id: nextModelId++, x: 0, y: 0 })),
      onField: false,
      activated: false,
      damage: 0,
      roundStartSupply: 0,
    }
    unit.roundStartSupply = currentSupply(unit)
    return unit
  })
  return {
    phase: 'intro',
    round: 1,
    units,
    turn: 'T',
    firstPlayer: 'T',
    passed: [],
    log: [],
    markerController: null,
    vp: { T: 0, Z: 0 },
  }
}

export const other = (s: Side): Side => (s === 'T' ? 'Z' : 'T')

/* ───────── 분대·인구수 ───────── */

/** 남은 모형 수에 맞는 분대 칸 (없으면 -1: 파괴됨) */
export function squadTierIndex(squad: Squad[], n: number): number {
  return squad.findIndex((s) => n >= s.modelMin && n <= s.modelMax)
}

/** 현재 인구수 (6.2): 남은 모형 수가 속한 분대 칸의 인구수 */
export function currentSupply(unit: Unit): number {
  const i = squadTierIndex(unit.card.squad, unit.models.length)
  return i < 0 ? 0 : unit.card.squad[i].supply
}

/** 보급품 한도: 임무 카드의 보급품 + (라운드−1)×보급품 증가 */
export function supplyLimit(round: number): number {
  return TUTORIAL_MISSION_SIDE.supply + (round - 1) * TUTORIAL_MISSION_SIDE.escalation
}

/** 잔여 보급품 = 한도 − 전장에 있는 아군 유닛의 현재 인구수 합 */
export function availableSupply(game: Game, side: Side): number {
  const used = game.units.filter((u) => u.side === side && u.onField && alive(u)).reduce((s, u) => s + currentSupply(u), 0)
  return supplyLimit(game.round) - used
}

export const alive = (u: Unit) => u.models.length > 0

/* ───────── 거리 ───────── */

const centerDist = (a: Model, b: Model) => Math.hypot(a.x - b.x, a.y - b.y)
/** 베이스 가장자리 사이 거리 */
export const baseDist = (a: Model, ra: number, b: Model, rb: number) => centerDist(a, b) - ra - rb

/** 두 유닛 사이 가장 가까운 베이스 거리 */
export function unitDist(a: Unit, b: Unit): number {
  let best = Infinity
  for (const m of a.models) for (const n of b.models) best = Math.min(best, baseDist(m, a.r, n, b.r))
  return best
}

export function isEngaged(game: Game, unit: Unit): boolean {
  return engagedWith(game, unit).length > 0
}

export function engagedWith(game: Game, unit: Unit): Unit[] {
  if (!unit.onField || !alive(unit)) return []
  return game.units.filter((e) => e.side !== unit.side && e.onField && alive(e) && unitDist(unit, e) <= ENGAGE + 1e-6)
}

/** 대형 (4.4): 모든 모형이 대표 모형(첫 모형)의 대형 거리 안에 완전히 들어와 있어야 한다 */
export function inCoherency(unit: Unit): boolean {
  const lead = unit.models[0]
  const coh = unit.card.stat.spd?.cohesion ?? 3
  return unit.models.every((m) => centerDist(m, lead) + unit.r <= coh + 1e-6)
}

/* ───────── 대형 놓기 ───────── */

/**
 * 대표 모형을 (x, y)에 두고 나머지 모형을 둘레에 놓는 오프셋. 모두 대표 모형의 대형 거리 안에 완전히 들어온다.
 * facing: 앞쪽 방향(라디안). 첫 모형이 대표 모형이다.
 */
function formationOffsets(unit: Unit, n: number): { dx: number; dy: number }[] {
  const r = unit.r
  if (n === 1) return [{ dx: 0, dy: 0 }]
  if (n <= 2) return [{ dx: 0, dy: 0 }, { dx: 2 * r + 0.15, dy: 0 }].slice(0, n)
  // 대표 모형 하나 + 고리
  const ring = n - 1
  const gap = 2 * r + 0.15
  const radius = Math.max(gap, gap / (2 * Math.sin(Math.PI / ring)))
  const out = [{ dx: 0, dy: 0 }]
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2
    out.push({ dx: Math.cos(a) * radius, dy: Math.sin(a) * radius })
  }
  return out
}

/** 대형을 놓았을 때 대표 모형 앞쪽 끝이 진입 경계에서 들어온 거리 */
export function entryDepth(side: Side, y: number, r: number): number {
  return side === 'T' ? BOARD_H - (y - r) : y + r
}

/** 전개 미리 보기: 대표 모형을 (x, y)에 둔 모형 배치 */
export function deployFormation(unit: Unit, x: number, y: number): Model[] {
  const offs = formationOffsets(unit, unit.models.length)
  // 진입 경계 쪽(뒤)으로 고리를 펼치지 않도록, 고리 모형은 위아래를 그대로 쓴다 (판 밖이면 아래에서 거른다)
  return unit.models.map((m, i) => ({ id: m.id, x: x + offs[i].dx, y: y + offs[i].dy }))
}

export interface PlacementCheck {
  ok: boolean
  ko?: string
  en?: string
}

function onBoard(m: Model, r: number) {
  return m.x - r >= -1e-6 && m.x + r <= BOARD_W + 1e-6 && m.y - r >= -1e-6 && m.y + r <= BOARD_H + 1e-6
}

/** 다른 유닛 모형과 겹치지 않고, 적 교전 범위 밖인지 (8.5.3) */
function placementConflicts(game: Game, unit: Unit, models: Model[], allowEngage: Unit[] = []): PlacementCheck {
  for (const m of models) {
    if (!onBoard(m, unit.r)) return { ok: false, ko: '모형이 판 밖으로 나가요.', en: 'A model would be off the table.' }
  }
  for (const o of game.units) {
    if (o === unit || !o.onField) continue
    for (const n of o.models) {
      for (const m of models) {
        const d = baseDist(m, unit.r, n, o.r)
        if (d < -CONTACT) return { ok: false, ko: '다른 모형과 베이스가 겹쳐요.', en: 'Bases would overlap.' }
        if (o.side !== unit.side && !allowEngage.includes(o) && d < ENGAGE)
          return { ok: false, ko: '적 모형의 교전 범위(1″) 안에서는 끝낼 수 없어요.', en: 'Cannot end within 1″ of an enemy model.' }
      }
    }
  }
  return { ok: true }
}

/** 전개 (8.5.5): 대표 모형이 진입 경계부터 속도만큼만 들어오고, 나머지는 대형 안에 놓는다 */
export function checkDeploy(game: Game, unit: Unit, models: Model[]): PlacementCheck {
  const speed = unit.card.stat.spd?.move ?? 0
  const lead = models[0]
  const depth = entryDepth(unit.side, lead.y, unit.r)
  if (depth > speed + 1e-6)
    return { ok: false, ko: `대표 모형이 진입 경계에서 ${speed}″보다 깊이 들어가요.`, en: `The leading model would go deeper than ${speed}″ from the entry edge.` }
  if (currentSupply(unit) > availableSupply(game, unit.side))
    return { ok: false, ko: '잔여 보급품이 모자라요.', en: 'Not enough Available Supply.' }
  return placementConflicts(game, unit, models)
}

/** 이동·질주: 대형을 그대로 옮긴다. 대표 모형 베이스의 어느 부분도 속도보다 멀리 가지 않는다 */
export function translate(unit: Unit, dx: number, dy: number): Model[] {
  return unit.models.map((m) => ({ id: m.id, x: m.x + dx, y: m.y + dy }))
}

/** 목표 지점(대표 모형 중심)으로 가는 이동을 속도 안으로 줄인다 */
export function clampMove(unit: Unit, tx: number, ty: number, maxDist: number): { dx: number; dy: number } {
  const lead = unit.models[0]
  let dx = tx - lead.x
  let dy = ty - lead.y
  const d = Math.hypot(dx, dy)
  if (d > maxDist) {
    dx = (dx / d) * maxDist
    dy = (dy / d) * maxDist
  }
  return { dx, dy }
}

export function checkMove(game: Game, unit: Unit, models: Model[]): PlacementCheck {
  return placementConflicts(game, unit, models)
}

/* ───────── 돌격 (8.7.7) ───────── */

/** 대표 모형이 대상의 교전 범위에 들어가려면 움직여야 하는 거리 */
export function chargeNeed(unit: Unit, target: Unit): number {
  const lead = unit.models[0]
  let best = Infinity
  for (const n of target.models) best = Math.min(best, baseDist(lead, unit.r, n, target.r))
  return Math.max(0, best - ENGAGE)
}

/**
 * 돌격 이동: 대표 모형을 가장 가까운 대상 모형 쪽으로 돌격 거리만큼(가능하면 베이스 접촉까지) 옮기고,
 * 나머지 모형은 대형 안에서 적과 베이스 접촉하도록 가능한 한 가까이 놓는다. 실패하면 null.
 */
export function chargeMove(game: Game, unit: Unit, target: Unit, distance: number): Model[] | null {
  const lead = unit.models[0]
  let nearest = target.models[0]
  for (const n of target.models) if (centerDist(lead, n) < centerDist(lead, nearest)) nearest = n
  const gap = baseDist(lead, unit.r, nearest, target.r)
  const dirX = (nearest.x - lead.x) / centerDist(lead, nearest)
  const dirY = (nearest.y - lead.y) / centerDist(lead, nearest)
  const step = Math.min(distance, Math.max(0, gap))
  const newLead = { id: lead.id, x: lead.x + dirX * step, y: lead.y + dirY * step }
  if (baseDist(newLead, unit.r, nearest, target.r) > ENGAGE + 1e-6) return null
  const coh = unit.card.stat.spd?.cohesion ?? 3
  const placed: Model[] = [newLead]
  const blockers = game.units.filter((o) => o !== unit && o.onField)
  const free = (m: Model) =>
    onBoard(m, unit.r) &&
    placed.every((p) => baseDist(p, unit.r, m, unit.r) >= -CONTACT) &&
    blockers.every((o) => o.models.every((n) => baseDist(m, unit.r, n, o.r) >= -CONTACT)) &&
    centerDist(m, newLead) + unit.r <= coh + 1e-6 &&
    // 돌격 대상이 아닌 적의 교전 범위에는 들어가지 않는다
    blockers.every((o) => o.side === unit.side || o === target || o.models.every((n) => baseDist(m, unit.r, n, o.r) >= ENGAGE))
  // 나머지 모형은 대상 모형 둘레의 빈자리 중 대표 모형에 가까운 곳부터 채운다 (우선순위: 베이스 접촉 → 교전 범위 → 대형)
  const candidates: Model[] = []
  for (const n of target.models) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2
      const rr = unit.r + target.r + 0.01
      candidates.push({ id: 0, x: n.x + Math.cos(a) * rr, y: n.y + Math.sin(a) * rr })
    }
  }
  for (let ring = 1; ring <= 6; ring++) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2
      const rr = (2 * unit.r + 0.02) * ring * 0.75
      candidates.push({ id: 0, x: newLead.x + Math.cos(a) * rr, y: newLead.y + Math.sin(a) * rr })
    }
  }
  const score = (m: Model) => {
    let nearestEnemy = Infinity
    for (const n of target.models) nearestEnemy = Math.min(nearestEnemy, baseDist(m, unit.r, n, target.r))
    return nearestEnemy * 10 + centerDist(m, newLead)
  }
  candidates.sort((a, b) => score(a) - score(b))
  for (const m of unit.models.slice(1)) {
    const spot = candidates.find(free)
    if (!spot) return null
    placed.push({ id: m.id, x: spot.x, y: spot.y })
  }
  return placed
}

/* ───────── 근접전 공격자 (8.8.1) ───────── */

/** 전투열(적 1″ 이내) + 지원열(전투열 아군과 베이스 접촉) 모형 수 */
export function meleeAttackers(game: Game, unit: Unit): number {
  const enemies = engagedWith(game, unit)
  const fighting = unit.models.filter((m) => enemies.some((e) => e.models.some((n) => baseDist(m, unit.r, n, e.r) <= ENGAGE + 1e-6)))
  const support = unit.models.filter((m) => !fighting.includes(m) && fighting.some((f) => baseDist(m, unit.r, f, unit.r) <= CONTACT))
  return fighting.length + support.length
}

/* ───────── 공격 굴림 (8.7.4) ───────── */

export type AttackKind = 'ranged' | 'melee' | 'impact'

export interface AttackRoll {
  kind: AttackKind
  attacker: UnitId
  target: UnitId
  /** 충격(IMPACT)일 때는 무기 대신 능력 이름 */
  weapon: WeaponProfile | null
  impactAbility?: { name: { ko: string; en: string }; x: number; y: number }
  models: number
  hitTarget: number
  /** 굴린 순서 그대로 */
  hitDice: number[]
  surge: { faces: string; value: number; applies: boolean } | null
  /** 명중한 주사위 수 */
  hits: number
  /** 상성으로 방어 없이 피해가 된 수 */
  surged: number
  armTarget: number
  defDice: number[]
  evade: { target: number; dice: number[] } | null
  evadeReason: { ko: string; en: string }
  damagePer: number
  pierce: boolean
  /** 남은 피해 주사위 수 */
  damageDice: number
  totalDamage: number
  /** 이 공격으로 없어지는 모형 수와 남는 피해 마커 */
  removed: number
  newMarker: number
}

const d6 = () => Math.floor(Math.random() * 6) + 1

function rollSurge(sDie: string): { faces: string; value: number } | null {
  const m = /^D(\d)(?:\+(\d))?$/.exec(sDie.trim())
  if (!m) return null
  const faces = Number(m[1])
  const plus = m[2] ? Number(m[2]) : 0
  const roll = faces === 3 ? Math.ceil(d6() / 2) : d6()
  return { faces: sDie, value: roll + plus }
}

const hasTag = (unit: Unit, tag: string) => unit.card.tags.some((t) => t.name === tag)

/** [분류](X) 관통: 'Armoured (2)' */
function pierceDamage(weapon: WeaponProfile, target: Unit): number | null {
  for (const k of weapon.stat.keyword) {
    if (k.name !== 'PIERCE' || !k.suffix) continue
    const m = /^(\w+)\s*\((\d+)\)$/.exec(k.suffix.trim())
    if (m && hasTag(target, m[1])) return Number(m[2])
  }
  return null
}

/** 피해를 모형에 나눠 준다 (8.7.4 5단계). 체력만큼 쌓일 때마다 모형 하나를 없앤다 */
function allocate(target: Unit, total: number): { removed: number; marker: number } {
  let left = total + target.damage
  let removed = 0
  while (removed < target.models.length && left >= target.card.stat.hp) {
    left -= target.card.stat.hp
    removed++
  }
  return { removed, marker: removed >= target.models.length ? 0 : left }
}

export function rollAttack(game: Game, attacker: Unit, target: Unit, weapon: WeaponProfile, kind: 'ranged' | 'melee'): AttackRoll {
  const models = kind === 'ranged' ? modelsInRange(attacker, target, weapon) : meleeAttackers(game, attacker)
  const roa = typeof weapon.stat.roa === 'number' ? weapon.stat.roa : 1
  const hitTarget = parseTarget(weapon.stat.hit) ?? 4
  const hitDice = Array.from({ length: models * roa }, d6)
  const hits = hitDice.filter((v) => v >= hitTarget).length
  const s = rollSurge(weapon.stat.sDie)
  const applies = !!s && weapon.stat.surge.some((tag) => hasTag(target, tag))
  const surge = s ? { ...s, applies } : null
  const surged = applies && s ? Math.min(hits, s.value) : 0
  return finishRoll(game, {
    kind,
    attacker: attacker.id,
    target: target.id,
    weapon,
    models,
    hitTarget,
    hitDice,
    surge,
    hits,
    surged,
    damagePer: pierceDamage(weapon, target) ?? weapon.stat.dmg,
    pierce: pierceDamage(weapon, target) !== null,
  }, target)
}

/** 충격(X) Y (11장): 돌격 성공 직후, 전투열·지원열 모형마다 X개를 굴려 Y 이상이면 방어 주사위. 상성 없음, 피해 1 */
export function rollImpact(game: Game, attacker: Unit, target: Unit, ability: { name: { ko: string; en: string }; x: number; y: number }): AttackRoll {
  const models = meleeAttackers(game, attacker)
  const hitDice = Array.from({ length: models * ability.x }, d6)
  const hits = hitDice.filter((v) => v >= ability.y).length
  return finishRoll(game, {
    kind: 'impact',
    attacker: attacker.id,
    target: target.id,
    weapon: null,
    impactAbility: ability,
    models,
    hitTarget: ability.y,
    hitDice,
    surge: null,
    hits,
    surged: 0,
    damagePer: 1,
    pierce: false,
  }, target)
}

type RollHead = Pick<AttackRoll, 'kind' | 'attacker' | 'target' | 'weapon' | 'impactAbility' | 'models' | 'hitTarget' | 'hitDice' | 'surge' | 'hits' | 'surged' | 'damagePer' | 'pierce'>

function finishRoll(game: Game, head: RollHead, target: Unit): AttackRoll {
  const armTarget = parseTarget(target.card.stat.arm) ?? 7
  const defDice = Array.from({ length: head.hits - head.surged }, d6)
  const failedDef = defDice.filter((v) => v < armTarget).length
  let damageDice = head.surged + failedDef
  // 회피 (8.7.4 4단계): 원거리 공격에서 대상이 교전 중일 때만. 근접전은 능력이 허용할 때만 (튜토리얼 유닛에는 없음)
  const engaged = isEngaged(game, target)
  let evade: AttackRoll['evade'] = null
  let evadeReason: AttackRoll['evadeReason']
  if (head.kind === 'ranged' && engaged) {
    const t = parseTarget(target.card.stat.eva) ?? 7
    const dice = Array.from({ length: damageDice }, d6)
    evade = { target: t, dice }
    damageDice -= dice.filter((v) => v >= t).length
    evadeReason = { ko: '대상이 교전 중이라 원거리 공격 피해에 회피 굴림을 해요.', en: 'The target is Engaged, so it may Evade Ranged damage.' }
  } else if (head.kind === 'ranged') {
    evadeReason = { ko: '교전 중이 아니고 회피를 주는 능력도 없어 회피 굴림을 하지 않아요.', en: 'Not Engaged and no ability grants Evade, so no Evade Roll.' }
  } else {
    evadeReason = { ko: '근접전 공격은 능력이나 키워드가 허용할 때만 회피해요.', en: 'Close Combat attacks allow Evade only through an ability or keyword.' }
  }
  const totalDamage = damageDice * head.damagePer
  const { removed, marker } = allocate(target, totalDamage)
  return { ...head, armTarget, defDice, evade, evadeReason, damageDice, totalDamage, removed, newMarker: marker }
}

/** 사거리 안에 대상 모형이 하나라도 있는 공격 모형 수 (8.7.3) */
export function modelsInRange(attacker: Unit, target: Unit, weapon: WeaponProfile): number {
  const rng = weapon.stat.rng
  if (rng === 'E') return 0
  return attacker.models.filter((m) => target.models.some((n) => baseDist(m, attacker.r, n, target.r) <= rng + 1e-6)).length
}

/** 사상자 제거. 교전 중이면 8.7.5 우선순위(교전 범위 밖 → 범위 안 → 베이스 접촉), 아니면 공격자에게서 먼 모형부터 */
function removeCasualties(game: Game, target: Unit, attacker: Unit, n: number): Model[] {
  const enemies = engagedWith(game, target)
  const rank = (m: Model) => {
    if (enemies.length === 0) {
      let d = Infinity
      for (const a of attacker.models) d = Math.min(d, baseDist(m, target.r, a, attacker.r))
      return -d
    }
    let d = Infinity
    for (const e of enemies) for (const a of e.models) d = Math.min(d, baseDist(m, target.r, a, e.r))
    if (d > ENGAGE) return 0 - d / 100
    if (d > CONTACT) return 1
    return 2
  }
  const order = [...target.models].sort((a, b) => rank(a) - rank(b))
  const gone = new Set(order.slice(0, n).map((m) => m.id))
  // 대표 모형이 없어지면 남은 첫 모형이 대표가 된다
  return target.models.filter((m) => !gone.has(m.id))
}

/* ───────── 상태 바꾸기 ───────── */

export function findUnit(game: Game, id: UnitId): Unit {
  return game.units.find((u) => u.id === id)!
}

function withUnit(game: Game, id: UnitId, patch: Partial<Unit>): Game {
  return { ...game, units: game.units.map((u) => (u.id === id ? { ...u, ...patch } : u)) }
}

export function addLog(game: Game, side: Side | null, ko: string, en: string): Game {
  return { ...game, log: [...game.log, { side, ko, en }] }
}

export function applyPlacement(game: Game, id: UnitId, models: Model[], onField = true): Game {
  return withUnit(game, id, { models, onField })
}

export function markActivated(game: Game, id: UnitId): Game {
  return withUnit(game, id, { activated: true })
}

export function applyAttack(game: Game, roll: AttackRoll): Game {
  const target = findUnit(game, roll.target)
  const attacker = findUnit(game, roll.attacker)
  const models = removeCasualties(game, target, attacker, roll.removed)
  return withUnit(game, roll.target, { models, damage: models.length === 0 ? 0 : roll.newMarker, onField: models.length > 0 && target.onField })
}

/** 이번 단계에 이 쪽이 활성화할 수 있는 유닛 */
export function eligibleUnits(game: Game, side: Side): Unit[] {
  return game.units.filter((u) => {
    if (u.side !== side || !alive(u) || u.activated) return false
    if (game.phase === 'movement') return u.onField || currentSupply(u) <= availableSupply(game, side)
    if (game.phase === 'assault') return u.onField
    if (game.phase === 'combat') return u.onField && isEngaged(game, u)
    return false
  })
}

/** 단계 시작: 활성화 표시를 지우고 선공 마커를 가진 쪽부터 */
function startPhase(game: Game, phase: Phase, first: Side): Game {
  return { ...game, phase, firstPlayer: first, turn: first, passed: [], units: game.units.map((u) => ({ ...u, activated: false })) }
}

export function startMovement(game: Game, first: Side): Game {
  return advance(startPhase(game, 'movement', first))
}

/** 패스 (8.4.2, 8.6.2) */
export function pass(game: Game, side: Side): Game {
  if (game.passed.includes(side)) return game
  return addLog({ ...game, passed: [...game.passed, side] }, side, '패스', 'Pass')
}

/**
 * 활성화가 끝난 뒤 다음 차례를 정한다. 상대가 아직 패스하지 않았고 활성화할 유닛이 있으면 상대 차례.
 * 활성화할 유닛이 없는 쪽은 자동으로 패스한다. 둘 다 패스하면 다음 단계로 넘어간다.
 */
export function advance(game: Game, justActed?: Side): Game {
  let g = game
  for (const s of ['T', 'Z'] as Side[]) {
    if (!g.passed.includes(s) && eligibleUnits(g, s).length === 0) g = pass(g, s)
  }
  if (g.passed.length === 2) return nextPhase(g)
  const preferred = justActed ? other(justActed) : g.turn
  const turn = g.passed.includes(preferred) ? other(preferred) : preferred
  return { ...g, turn }
}

function nextPhase(game: Game): Game {
  const first = game.passed[0]
  if (game.phase === 'movement') return advance(startPhase(game, 'assault', first))
  if (game.phase === 'assault') return advance(startPhase(game, 'combat', first))
  return { ...game, phase: 'control', units: game.units.map((u) => ({ ...u, activated: false })) }
}

/* ───────── 득점 (8.9) ───────── */

export interface Contest {
  side: Side
  unit: Unit
  supply: number
  tierIndex: number
}

/** 임무 마커 경합 유닛 (8.9.1): 전장에 있고, 마커 3″ 이내에 모형이 있고, 대형 유지 상태인 지상 유닛 */
export function contesting(game: Game): Contest[] {
  const marker = { id: -1, ...MARKER }
  return game.units
    .filter((u) => u.onField && alive(u) && hasTag(u, 'Ground') && inCoherency(u))
    .filter((u) => u.models.some((m) => baseDist(m, u.r, marker, MARKER_R) <= CONTROL_RANGE + 1e-6))
    .map((u) => ({ side: u.side, unit: u, supply: currentSupply(u), tierIndex: squadTierIndex(u.card.squad, u.models.length) }))
}

export function resolveControl(game: Game): { totals: Record<Side, number>; controller: Side | null; contested: Contest[] } {
  const contested = contesting(game)
  const totals = { T: 0, Z: 0 }
  for (const c of contested) totals[c.side] += c.supply
  const tSides = new Set(contested.map((c) => c.side))
  let controller = game.markerController
  if (totals.T > totals.Z) controller = 'T'
  else if (totals.Z > totals.T) controller = 'Z'
  else if (tSides.size === 1) controller = [...tSides][0] // 적이 경합하지 않으면 인구수 0인 유닛도 점령한다
  return { totals, controller, contested }
}

/** 이번 라운드 동안 파괴한 적의 인구수: 적 유닛마다 라운드 시작 인구수 − 지금 인구수 (분대 칸이 내려간 것도 센다) */
export function destroyedSupply(game: Game, side: Side): { unit: Unit; from: number; to: number }[] {
  return game.units
    .filter((u) => u.side !== side)
    .map((u) => ({ unit: u, from: u.roundStartSupply, to: currentSupply(u) }))
    .filter((x) => x.from > x.to)
}

/* ───────── 저그 AI ───────── */

export type AiPlan =
  | { kind: 'deploy'; unit: UnitId; models: Model[] }
  | { kind: 'move'; unit: UnitId; models: Model[]; run: boolean }
  | { kind: 'hold'; unit: UnitId }
  | { kind: 'shoot'; unit: UnitId; target: UnitId; weapon: WeaponProfile }
  | { kind: 'charge'; unit: UnitId; target: UnitId }
  | { kind: 'melee'; unit: UnitId; target: UnitId; weapon: WeaponProfile }
  | { kind: 'pass' }

export const weaponsFor = (unit: Unit, phase: 'Assault' | 'Combat') =>
  unit.card.abilities.filter((a): a is WeaponProfile => a.kind === 'weapon' && a.phase === phase)

function nearestEnemy(game: Game, unit: Unit): Unit | null {
  const enemies = game.units.filter((e) => e.side !== unit.side && e.onField && alive(e))
  enemies.sort((a, b) => unitDist(unit, a) - unitDist(unit, b))
  return enemies[0] ?? null
}

/** 저그가 고를 행동. 단순하다: 저글링은 들이받고, 바퀴는 쏜다 */
export function aiPlan(game: Game): AiPlan {
  const units = eligibleUnits(game, 'Z')
  if (units.length === 0) return { kind: 'pass' }
  // 저글링을 먼저 움직인다
  const unit = units.find((u) => u.id === 'zergling') ?? units[0]
  if (game.phase === 'movement') {
    if (!unit.onField) {
      const speed = unit.card.stat.spd?.move ?? 4
      // 테란이 이미 들어왔다면 그 맞은편으로, 아니면 마커 쪽으로 들어온다
      const terran = game.units.filter((u) => u.side === 'T' && u.onField && alive(u))
      const xs = terran.length ? terran.flatMap((u) => u.models.map((m) => m.x)) : [MARKER.x]
      const tx = xs.reduce((a, b) => a + b, 0) / xs.length + (unit.id === 'roach' ? 3 : -1)
      const ring = unit.models.length > 2 ? 1.6 : 0
      for (const dx of [0, 1.5, -1.5, 3, -3, 5, -5, 7, -7]) {
        for (const depth of [speed, speed - 0.5, speed - 1]) {
          const y = depth - unit.r
          if (y - ring - unit.r < 0) continue
          const models = deployFormation(unit, Math.min(BOARD_W - 3, Math.max(3, tx + dx)), y)
          if (checkDeploy(game, unit, models).ok) return { kind: 'deploy', unit: unit.id, models }
        }
      }
      return { kind: 'hold', unit: unit.id }
    }
    return { kind: 'hold', unit: unit.id }
  }
  if (game.phase === 'assault') {
    const engaged = engagedWith(game, unit)
    if (engaged.length) {
      const w = weaponsFor(unit, 'Assault')[0]
      if (w && modelsInRange(unit, engaged[0], w) > 0) return { kind: 'shoot', unit: unit.id, target: engaged[0].id, weapon: w }
      return { kind: 'hold', unit: unit.id }
    }
    const target = nearestEnemy(game, unit)
    if (!target) return { kind: 'hold', unit: unit.id }
    const shootable = game.units.filter((e) => e.side === 'T' && e.onField && alive(e) && !isEngaged(game, e))
    const w = weaponsFor(unit, 'Assault')[0]
    if (w) {
      const inRange = shootable.filter((e) => modelsInRange(unit, e, w) > 0).sort((a, b) => b.models.length - a.models.length)
      if (inRange.length) return { kind: 'shoot', unit: unit.id, target: inRange[0].id, weapon: w }
    }
    const speed = unit.card.stat.spd?.move ?? 4
    const chargeable = game.units
      .filter((e) => e.side === 'T' && e.onField && alive(e) && chargeNeed(unit, e) <= speed + 6)
      .sort((a, b) => chargeNeed(unit, a) - chargeNeed(unit, b))
    if (chargeable.length && chargeNeed(unit, chargeable[0]) <= speed + 4) return { kind: 'charge', unit: unit.id, target: chargeable[0].id }
    // 질주: 가장 가까운 적 쪽으로, 교전 범위 밖에서 멈춘다
    const lead = unit.models[0]
    let best: Model[] | null = null
    const tm = target.models[0]
    const dist = Math.hypot(tm.x - lead.x, tm.y - lead.y)
    for (let s = speed; s > 0.2; s -= 0.25) {
      const { dx, dy } = clampMove(unit, lead.x + ((tm.x - lead.x) / dist) * s, lead.y + ((tm.y - lead.y) / dist) * s, speed)
      const models = translate(unit, dx, dy)
      if (checkMove(game, unit, models).ok) {
        best = models
        break
      }
    }
    return best ? { kind: 'move', unit: unit.id, models: best, run: true } : { kind: 'hold', unit: unit.id }
  }
  if (game.phase === 'combat') {
    const enemies = engagedWith(game, unit)
    const w = weaponsFor(unit, 'Combat')[0]
    return { kind: 'melee', unit: unit.id, target: enemies[0].id, weapon: w }
  }
  return { kind: 'pass' }
}

/** 돌격 굴림 (8.7.7): 속도 + D6 */
export function rollCharge(unit: Unit, target: Unit): { die: number; distance: number; need: number; success: boolean } {
  const die = d6()
  const distance = (unit.card.stat.spd?.move ?? 0) + die
  const need = chargeNeed(unit, target)
  return { die, distance, need, success: distance >= need - 1e-6 }
}

/** 돌격 성공 직후의 충격(X) Y. 카드의 '파괴적인 돌진' 문장에서 읽는다 */
export function impactOf(unit: Unit): { name: { ko: string; en: string }; x: number; y: number } | null {
  for (const a of unit.card.abilities) {
    if (a.kind !== 'rule') continue
    const m = /IMPACT \((\d+)\) (\d)\+/.exec(a.rule.en)
    if (m) return { name: a.name, x: Number(m[1]), y: Number(m[2]) }
  }
  return null
}

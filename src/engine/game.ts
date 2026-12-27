/** 게임 상태와 라운드 흐름 (기본 규칙서 6.2, 8.2~8.9) */
import type { Ability, Squad, TacticalCard, UnitCard, WeaponProfile } from '../types'
import { alive, baseDist, baseRadius, facingOf, formation, checkModelSpot, checkPlacement, entryDepth, entryEdges, flankDepth, flankEdges, flankPoint, inZone, nearestOnSeg, hasTag, isEngaged, isFlying, speedOf, type BoardEdge } from './geometry'
import { baseOf, maxTravel } from './shape'
import { bakePassives, controlSupply, displaceTokens, freeSupply, isStructure, neverEngaged, removeTimedLife, resolveDelayed, weaponUsable, withStatus } from './abilities'
import { burrowAfterMove, isBurrowed } from './zerg'
import { crushForceFields, forceFieldBlocks, resolveStorms } from './protoss'
import { creepRemoval, flankCards, tumorsStay } from './cards'
import { elevationPath, modelBlockers, pathClear, pathLength, pointInPoly, polyDist, removeTerrain, standOn, trampledGrass } from './terrain'
import { afterMissionScore, initMission, missionRoundStart, relicUpkeep, type RelicPicks } from './missions'

/** 대표 모형이 실제로 움직이는 거리: 지나갈 수 없는 지형이 가로막으면 돌아가는 길 (4.6) */
export function travel(game: Game, unit: Unit, from: Model, to: Model): number {
  const straight = maxTravel(from, to, unit.base)
  // 다른 유닛 모형은 통과할 수 없어 돌아간다 (8.5.3)
  const bl = modelBlockers(game, unit, from)
  if (pathClear(game, unit, from, to, undefined, bl)) return straight
  const center = Math.hypot(to.x - from.x, to.y - from.y)
  const max = speedOf(unit, game) + 1
  // 높이가 다르면 접근 지점을 지난다 (공중·랩터 변종은 지형을 그냥 넘는다)
  const ground = (a: { x: number; y: number }, b: { x: number; y: number }) => pathLength(game, unit, a, b, max, bl)
  if (!isFlying(unit) && standOn(game, from) !== standOn(game, to)) return elevationPath(game, unit, from, to, ground) + (straight - center)
  return ground(from, to) + (straight - center)
}
import type { Game, GameConfig, LogEntry, Model, PlacementCheck, Phase, Rng, Side, Unit, VpLogEntry } from './types'

export const other = (s: Side): Side => (s === 'A' ? 'B' : 'A')
export const d6 = (rng: Rng) => Math.floor(rng() * 6) + 1

/** 굴림 대결 (3.2): 양쪽이 2D6을 굴려 합이 높은 쪽이 이긴다. 같으면 다시 굴린다 */
export function rollOff(rng: Rng): { A: [number, number]; B: [number, number]; winner: 'A' | 'B'; a: number; b: number } {
  for (;;) {
    const A: [number, number] = [d6(rng), d6(rng)]
    const B: [number, number] = [d6(rng), d6(rng)]
    const a = A[0] + A[1]
    const b = B[0] + B[1]
    if (a !== b) return { A, B, winner: a > b ? 'A' : 'B', a, b }
  }
}

/** 임무 마커 점령 거리 (8.9.1) */
export const CONTROL_RANGE = 3
/** 임무 마커 지름 40mm */
export const MARKER_R = 40 / 25.4 / 2
/** 임무 마커 (40mm 원형) */
export const MARKER_BASE = { a: MARKER_R, b: MARKER_R }

export interface UnitSetup {
  side: Side
  card: UnitCard
  models: number
  /** 로스터에서 고른 업그레이드. FOR 무기·능력은 바꿔 끼우고, 원하는 모형만(perModel)이면 그 수만큼만 든다 */
  upgrades?: { ability: Ability; forId?: string; perModel?: boolean; count?: number }[]
}

/** 업그레이드를 반영한 카드: FOR 대상은 바꿔 끼우고 나머지는 덧붙인다.
 * 전문가 무기 (9.1.7)는 모형 하나만 든다: 앞에서부터 차례로 한 모형씩 맡기고, FOR면 그 모형만 원래 무기를 내려놓는다.
 * '원하는 모형만'(야생 변이) 무기는 전문가 무기를 든 모형 다음부터 고른 수만큼 맡기고, 그 모형들도 원래 무기를 내려놓는다
 * (사용자 2026-12-25: 야생 변이 3기면 소총은 나머지 3기만, 6기면 소총 없음, 미사일 발사기와 겹치지 않게) */
function withUpgrades(
  card: UnitCard,
  upgrades: UnitSetup['upgrades'] = [],
): { card: UnitCard; specialists?: Record<string, number>; carriers?: Record<string, number[]>; swappedOut?: Record<string, number[]> } {
  if (!upgrades.length) return { card }
  let abilities = [...card.abilities]
  /** 무기 id → 맡은 모형 순번 (0부터) */
  const specialists: Record<string, number> = {}
  /** 원래 무기 id → 그 무기를 내려놓은 모형 순번 */
  const swapped: Record<string, number[]> = {}
  const perModel: { id: string; forId?: string; count: number }[] = []
  let nextSpecialist = 0
  for (const u of upgrades) {
    const specialist = u.ability.kind === 'weapon' && u.ability.stat.keyword.some((k) => k.name === 'SPECIALIST')
    if (specialist) {
      const slot = nextSpecialist++
      abilities.push(u.ability)
      specialists[u.ability.id] = slot
      if (u.forId && abilities.some((a) => a.id === u.forId)) (swapped[u.forId] ??= []).push(slot)
    } else if (u.perModel) {
      abilities.push(u.ability)
      perModel.push({ id: u.ability.id, forId: u.forId && abilities.some((a) => a.id === u.forId) ? u.forId : undefined, count: u.count ?? 1 })
    } else if (u.forId && u.ability.kind === 'weapon' && abilities.some((a) => a.id === u.forId)) {
      // 무기 업그레이드만 원래 무기를 바꿔 낀다. 능력 업그레이드의 FOR는 '그 무기에 붙는다'는 뜻이라 덧붙인다
      // (사도 공명 파열포·인도가 파동 글레이브를 지워 사도가 쏠 무기가 없던 버그, 사용자 AI 평가 2026-12-22)
      abilities = abilities.map((a) => (a.id === u.forId ? u.ability : a))
    } else abilities.push(u.ability)
  }
  // 전문가 무기를 든 모형 다음 순번부터 '원하는 모형만' 무기를 맡긴다
  let next = nextSpecialist
  const carriers: Record<string, number[]> = {}
  for (const p of perModel) {
    const slots = Array.from({ length: Math.max(0, p.count) }, () => next++)
    carriers[p.id] = slots
    if (p.forId) (swapped[p.forId] ??= []).push(...slots)
  }
  return {
    card: { ...card, abilities },
    specialists: Object.keys(specialists).length ? specialists : undefined,
    carriers: perModel.length ? carriers : undefined,
    swappedOut: Object.keys(swapped).length ? swapped : undefined,
  }
}

export function newGame(config: GameConfig, setup: UnitSetup[], cards?: Partial<Record<Side, TacticalCard[]>>): Game {
  const count: Record<string, number> = {}
  // 모형 번호는 판마다 1부터 (같은 설정이면 어느 기기에서든 같은 처음 상태)
  let modelSeq = 1
  const units: Unit[] = setup.map(({ side, card: baseCard, models, upgrades }) => {
    const { card: upgraded, specialists: specSlots, carriers: carrierSlots, swappedOut: swapSlots } = withUpgrades(baseCard, upgrades)
    const key = `${side}-${upgraded.id}`
    count[key] = (count[key] ?? 0) + 1
    const modelList = Array.from({ length: models }, () => ({ id: modelSeq++, x: 0, y: 0, rot: facingOf(side) }))
    // 전문가 무기를 맡은 모형 순번 → 모형 id
    const idAt = (slot: number) => modelList[Math.min(slot, modelList.length - 1)].id
    // 모형 수를 넘는 순번은 버린다 (로스터는 이미 막지만, 다른 길로 들어온 설정이 남는 모형을 겹쳐 맡기지 않게)
    const idsAt = (slots: number[]) => [...new Set(slots.filter((s) => s < modelList.length).map(idAt))]
    const specialists = specSlots && Object.fromEntries(Object.entries(specSlots).map(([w, slot]) => [w, idAt(slot)]))
    const weaponCarriers = carrierSlots && Object.fromEntries(Object.entries(carrierSlots).map(([w, slots]) => [w, idsAt(slots)]))
    const swappedOut = swapSlots && Object.fromEntries(Object.entries(swapSlots).map(([w, slots]) => [w, idsAt(slots)]))
    // 모든 모형이 다른 무기로 바꿔 들면 원래 무기는 아무도 안 든다: 카드에서 뺀다 (야생 변이 6기 → 소총 없음)
    const card = swappedOut
      ? { ...upgraded, abilities: upgraded.abilities.filter((a) => !(swappedOut[a.id] && swappedOut[a.id].length >= modelList.length)) }
      : upgraded
    const unit: Unit = {
      uid: count[key] > 1 ? `${key}-${count[key]}` : key,
      side,
      card,
      r: baseRadius(card),
      base: baseOf(card),
      models: modelList,
      onField: false,
      activated: false,
      damage: 0,
      roundStartSupply: 0,
      disengaged: false,
      shielded: card.stat.shld !== null && card.stat.shld > 0,
      weaponCarriers,
      specialists,
      swappedOut,
      maxModels: models,
    }
    unit.roundStartSupply = currentSupply(unit)
    // 정지 상태는 라운드 시작 시 모든 유닛이 얻는다
    return { ...bakePassives(unit), statuses: ['STATIONARY'] }
  })
  const g0: Game = {
    config,
    phase: 'rolloff',
    round: 1,
    units,
    turn: 'A',
    firstPlayer: 'A',
    passed: [],
    markerControl: Object.fromEntries(config.markers.map((m) => [m.n, null])),
    vp: { A: 0, B: 0 },
    log: [],
    cards: {
      A: (cards?.A ?? []).map((card, i) => ({ key: `A-${card.id}-${i}`, card, ready: true })),
      B: (cards?.B ?? []).map((card, i) => ({ key: `B-${card.id}-${i}`, card, ready: true })),
    },
    actSeq: 0,
    reactedAt: {},
  }
  return initMission(g0)
}

export function getUnit(game: Game, uid: string): Unit {
  const u = game.units.find((x) => x.uid === uid)
  if (!u) throw new Error(`unknown unit ${uid}`)
  return u
}

export function addLog(game: Game, side: Side | null, ko: string, en: string, use?: LogEntry['use']): Game {
  const entry: LogEntry = { round: game.round, phase: game.phase, side, ko, en, ...(use ? { use } : {}) }
  return { ...game, log: [...game.log, entry] }
}

export function updateUnit(game: Game, uid: string, patch: Partial<Unit>): Game {
  return { ...game, units: game.units.map((u) => (u.uid === uid ? { ...u, ...patch } : u)) }
}

/* ───────── 분대·인구수 (6.2) ───────── */

/** 남은 모형 수가 속한 분대 칸 (없으면 -1) */
export function squadTierIndex(squad: Squad[], n: number): number {
  return squad.findIndex((s) => n >= s.modelMin && n <= s.modelMax)
}

/** 현재 인구수: 남은 모형 수가 속한 분대 칸의 인구수 */
export function currentSupply(unit: Unit): number {
  if (isStructure(unit)) return 0
  const i = squadTierIndex(unit.card.squad, unit.models.length)
  return i < 0 ? 0 : unit.card.squad[i].supply
}

/** 보급품 한도: 임무 카드의 보급품 + 라운드마다 보급품 증가. 마지막 라운드는 무제한 (6.2) */
export function supplyLimit(game: Game): number {
  const m = game.config.mission.side
  if (game.round >= m.length) return Infinity
  return m.supply + (game.round - 1) * m.escalation
}

/** 잔여 보급품 = 한도 − 전장에 있는 아군 유닛의 현재 인구수 합 */
export function availableSupply(game: Game, side: Side): number {
  const used = game.units.filter((u) => u.side === side && u.onField && alive(u) && !freeSupply(u)).reduce((s, u) => s + currentSupply(u), 0)
  return supplyLimit(game) - used
}

/* ───────── 활성화 흐름 (8.2) ───────── */

/** 이번 단계에 이 쪽이 활성화할 수 있는 유닛 */
export function eligibleUnits(game: Game, side: Side): Unit[] {
  const f = game.forcedNext && game.units.find((u) => u.uid === game.forcedNext?.uid)
  const forced = f && alive(f) && f.onField && !f.activated ? f : null
  const can = (u: Unit) => {
    if (!alive(u) || u.activated || isStructure(u)) return false
    if (game.phase === 'movement') return u.onField || currentSupply(u) <= availableSupply(game, u.side)
    if (game.phase === 'assault') return u.onField
    if (game.phase === 'combat') return u.onField && isEngaged(game, u)
    return false
  }
  return game.units.filter((u) => {
    if (forced && forced.side === side && u.uid !== forced.uid) return false
    if (u.side !== side || !can(u)) return false
    // 소환된 유닛은 부모 유닛의 활성화가 끝난 직후에만 활성화한다 (SUMMON): 부모가 아직 활성화할 수 있으면 기다린다
    const p = summonParent(game, u)
    if (p && p.side === side && can(p)) return false
    return true
  })
}

/**
 * 지금 차례라면 활성화할 수 있지만 부모 유닛을 기다리는 소환된 유닛의 그 부모 (SUMMON: 부모 활성화 직후에만). 아니면 null.
 * 화면에서 '왜 이 유닛을 못 고르나요'를 알려 줄 때 쓴다 (커뮤니티 제보 2026-12-23: 갑충탄이 공세 단계에 아무 행동도 안 됨)
 */
export function waitingParent(game: Game, u: Unit): Unit | null {
  if (!alive(u) || u.activated || !u.onField || (game.phase !== 'assault' && game.phase !== 'combat')) return null
  if (game.phase === 'combat' && !isEngaged(game, u)) return null
  const p = summonParent(game, u)
  if (!p || p.side !== u.side || !alive(p) || p.activated || isStructure(p) || !p.onField) return null
  if (game.phase === 'combat' && !isEngaged(game, p)) return null
  return p
}

/** 소환된 유닛의 부모 유닛 (없으면 null) */
export function summonParent(game: Game, u: Unit): Unit | null {
  const pf = u.flags?.find((f) => f.startsWith('parent:'))
  return pf ? (game.units.find((x) => x.uid === pf.slice(7)) ?? null) : null
}

/** 부모 유닛의 활성화가 끝난 직후 곧바로 활성화할 소환된 유닛 (SUMMON) */
function summonedNext(game: Game, parentUid: string): Unit | null {
  return eligibleUnits({ ...game, forcedNext: undefined }, getUnit(game, parentUid).side).find((u) => summonParent(game, u)?.uid === parentUid) ?? null
}

function startPhase(game: Game, phase: Phase, first: Side): Game {
  return { ...game, phase, firstPlayer: first, turn: first, passed: [], units: game.units.map((u) => ({ ...u, activated: false, meleeDone: undefined })) }
}

/** 굴림 대결 승자가 첫 라운드 선공 마커를 가진다 (8.1). goFirst: 이동 단계에 먼저 활성화할 쪽 */
export function startFirstRound(game: Game, firstPlayer: Side, goFirst: Side = firstPlayer): Game {
  const g = missionRoundStart(startPhase(game, 'movement', firstPlayer))
  return advance({ ...g, turn: goFirst })
}

/** 패스 (8.4.2, 8.6.2, 8.8). 가장 먼저 패스한 쪽이 다음 단계의 선공 마커를 가져간다 */
export function pass(game: Game, side: Side): Game {
  if (game.passed.includes(side)) return game
  return addLog({ ...game, passed: [...game.passed, side] }, side, '패스', 'Pass')
}

/** 활성화를 마치고 차례를 넘긴다 */
export function finishActivation(game: Game, uid: string): Game {
  const unit = getUnit(game, uid)
  let g = relicUpkeep(updateUnit(game, uid, { activated: true, meleeDone: undefined }))
  // 카사르 디 템플라리: 곧바로 한 행동을 마친 유닛은 비살상 피해
  if (g.forcedNext?.uid === uid) {
    const x = g.forcedNext.nonLethal ?? 0
    const hit = getUnit(g, uid)
    // 비살상 피해: 보호막 수치를 넘으면 보호막 가동 상태를 잃는다 (FAQ units-3)
    g = { ...updateUnit(g, uid, { damage: hit.damage + x, shielded: hit.shielded && hit.damage + x <= (hit.card.stat.shld ?? 0) }), forcedNext: undefined }
  }
  // 집행자의 의지: 공세 단계에 표지가 붙은 적이 활성화를 마치면 표지를 붙인 쪽이 아군 둘을 잇달아 활성화. 적이 활성화를 마치면 표지는 모두 치운다
  if (g.phase === 'assault') {
    const by = other(unit.side)
    const tag = `Executor:${by}`
    if (g.units.some((u) => (u.flags ?? []).includes(tag))) {
      if ((unit.flags ?? []).includes(tag)) g = addLog({ ...g, bonusTurn: by }, by, '집행자의 의지: 아군 둘을 잇달아 활성화', "Executor's Will: activate two Friendly Units consecutively")
      g = { ...g, units: g.units.map((u) => ((u.flags ?? []).includes(tag) ? { ...u, flags: (u.flags ?? []).filter((f) => f !== tag) } : u)) }
    }
  }
  // 소환된 유닛: 부모 유닛의 활성화가 끝나면 상대 차례 전에 곧바로 그 유닛을 활성화한다 (SUMMON)
  if (!g.passed.includes(unit.side) && !g.forcedNext) {
    const child = summonedNext(g, uid)
    if (child) return addLog({ ...g, forcedNext: { uid: child.uid }, turn: unit.side, actSeq: (g.actSeq ?? 0) + 1 }, unit.side, `${child.card.name.ko}: 부모 유닛 다음에 곧바로 활성화`, `${child.card.name.en}: activates right after its Parent Unit`)
  }
  // 잇단 활성화: 받은 쪽이 한 번 활성화를 마치면 한 번 더
  if (g.bonusTurn && g.bonusTurn === unit.side && !g.passed.includes(unit.side) && game.bonusTurn === unit.side) {
    const next = { ...g, bonusTurn: undefined, actSeq: (g.actSeq ?? 0) + 1 }
    if (next.units.some((u) => u.side === unit.side && u.onField && !u.activated)) return { ...next, turn: unit.side }
    return advance(next, unit.side)
  }
  return advance(g, unit.side)
}

/**
 * 다음 차례를 정한다 (8.2). 활성화할 유닛이 없어도 차례는 돌아오고, 그때는 패스만 할 수 있다.
 * 상대가 아직 패스하지 않았으면 번갈아 활성화하고, 한쪽이 패스하면 다른 쪽이 남은 유닛을 이어서 활성화한다.
 * 둘 다 패스하면 다음 단계로 넘어간다.
 */
export function advance(game: Game, justActed?: Side): Game {
  const g = game
  if (g.passed.length === 2) return nextPhase(g)
  const want = justActed ? other(justActed) : g.turn
  return { ...g, turn: g.passed.includes(want) ? other(want) : want, actSeq: (g.actSeq ?? 0) + 1 }
}

function nextPhase(game0: Game): Game {
  const game = game0.bonusTurn || game0.firstClaim || game0.forcedNext ? { ...game0, bonusTurn: undefined, firstClaim: undefined, forcedNext: undefined } : game0
  // 테란의 끈기: 선공 마커를 가져간 쪽
  const first = game0.firstClaim ?? game.passed[0]
  if (game.phase === 'movement') return advance(startPhase(resolveStorms(game, 'movement'), 'assault', first))
  if (game.phase === 'assault') return advance(startPhase(resolveStorms(resolveDelayed(game, 'assaultEnd'), 'assault'), 'combat', first))
  return { ...game, phase: 'control', units: game.units.map((u) => ({ ...u, activated: false, meleeDone: undefined })) }
}

/* ───────── 이동 단계 행동 ───────── */

/**
 * 전개 경로: 진입 경계 (8.5.5), 잠복 기습 (진입 경계에서 배치(18), 적 10″ 밖), 오메가 망·감염 투하 (아군 베이스가 진입 경계)
 */
export type DeployRoute = { kind: 'edge' } | { kind: 'ambush' } | { kind: 'drop'; x: number; y: number } | { kind: 'gate'; via: string } | { kind: 'flank'; card?: string; edge: BoardEdge; clear?: number } | { kind: 'reinforce'; via: string } | { kind: 'surprise'; via: string }

/** 베이스를 진입 경계로 삼는 능력과 라운드마다 그리로 전개할 수 있는 인구수 합 */
// 차원 관문 (수정탑): 라운드마다 한 번, 지상 유닛 하나 (인구수 제한 없음)
const GATES: Record<string, number> = { 'Omega Network': 2, 'Infested Drop': 1, 'Warp Conduit': 99 }
const gateAbility = (u: Unit) => Object.keys(GATES).find((id) => u.card.abilities.some((a) => a.kind === 'rule' && a.id === id))
/** 이 경로로 전개하면 활성화가 바로 끝나 전개 뒤 능력·카드를 못 쓴다 (신속 증원, 수정탑: FAQ deployment-4) */
export function deployEndsActivation(game: Game, route: DeployRoute): boolean {
  if (route.kind === 'reinforce') return true
  const src = route.kind === 'gate' ? game.units.find((u) => u.uid === route.via) : undefined
  return !!src && gateAbility(src) === 'Warp Conduit'
}
export function gateLeft(src: Unit, unit?: Unit): number {
  const id = gateAbility(src)
  // 이번 라운드에 카드로 놓인 구조물은 진입 경계 능력도 못 쓴다
  if (!id || (src.flags ?? []).includes('justSet')) return 0
  const used = (src.flags ?? []).filter((f) => f.startsWith('gate:'))
  if (id === 'Warp Conduit') return used.length || (unit && !hasTag(unit, 'Ground')) ? 0 : GATES[id]
  return GATES[id] - used.reduce((n, f) => n + Number(f.slice(5)), 0)
}

export function deployRoutes(game: Game, unit: Unit): DeployRoute[] {
  const out: DeployRoute[] = [{ kind: 'edge' }]
  if (unit.card.abilities.some((a) => a.kind === 'rule' && a.id === 'Burrow Ambush')) out.push({ kind: 'ambush' })
  for (const g of game.units)
    if (g.side === unit.side && g.uid !== unit.uid && g.onField && alive(g) && gateAbility(g) && currentSupply(unit) <= gateLeft(g, unit)) out.push({ kind: 'gate', via: g.uid })
  // 신속 증원 (레이너 특공대): 다른 아군 유닛에서 배치(10), 적 모형 8″ 밖. 구조물에서는 안 된다 (FAQ)
  if (unit.card.abilities.some((a) => a.kind === 'rule' && a.id === 'Rapid Reinforcements'))
    for (const f of game.units)
      if (f.side === unit.side && f.uid !== unit.uid && f.onField && alive(f) && f.models.length && !f.card.abilities.some((a) => a.kind === 'rule' && a.id === 'Structure')) out.push({ kind: 'reinforce', via: f.uid })
  // 진입 경계가 아닌 옆 경계 (무장 완료, 차원 전송, 타이밍 러시): 카드를 소모
  const fc = flankCards(game, unit)[0]
  // 어느 변이 진입 경계인지는 전장 카드마다 다르다: 두 플레이어 진입 경계가 아닌 조각이 남은 변만 (커뮤니티 제보 2026-12-27)
  if (fc) for (const edge of flankEdges(game)) out.push({ kind: 'flank', card: fc.key, edge })
  // 내부 탑재 기술 모듈 (밤까마귀): 진입 경계가 아닌 판 가장자리에서, 적 모형 8″ 밖
  else if (unit.card.abilities.some((a) => a.kind === 'rule' && a.id === 'Internal Tech Module')) for (const edge of flankEdges(game)) out.push({ kind: 'flank', edge, clear: 8 })
  return out
}

/** 표지 (진영 표시 마커) 반지름 */
export const DROP_R = 0.5

/** 라운드 종료 시 표지 옆에 전개할 수 있는 유닛 (지상, 예비 병력, 보급품 안). 표지마다 */
export function dropChoices(game: Game, side: Side): { x: number; y: number; units: string[] }[] {
  return (game.tokens ?? [])
    .filter((t) => t.kind === 'dropPoint' && t.side === side)
    .map((t) => ({
      x: t.x,
      y: t.y,
      units: game.units
        .filter((u) => u.side === side && !u.onField && alive(u) && u.models.length && hasTag(u, 'Ground') && !isFlying(u) && currentSupply(u) <= availableSupply(game, side))
        .map((u) => u.uid),
    }))
    .filter((d) => d.units.length)
}

/** 까꿍! (홀로그램 분신): 노바를 분신과 대형 유지 상태로 놓는다 = 노바 베이스가 분신 3″ 안에 온전히 */
export const SURPRISE_RANGE = 3
export const NOVA_IDS = ['Nova Stealth Mode', 'Nova Assault Mode']
/** 라운드 종료 시 아직 '까꿍!'을 정하지 않은 분신과, 그 옆에 놓을 수 있는 아군 노바 (전장 또는 예비 병력) */
export function surpriseChoices(game: Game, side: Side): { decoy: string; units: string[] }[] {
  return game.units
    .filter((d) => d.side === side && d.onField && alive(d) && d.card.abilities.some((a) => a.id === 'Surprise!') && !(d.flags ?? []).includes('surpriseDone'))
    .map((d) => ({
      decoy: d.uid,
      units: game.units
        .filter((u) => u.side === side && alive(u) && u.models.length && NOVA_IDS.includes(u.card.id) && (u.onField || currentSupply(u) <= availableSupply(game, side)))
        .map((u) => u.uid),
    }))
    .filter((c) => c.units.length)
}

/**
 * 표지와 베이스 접촉하게 전개할 모형 자리 (AI·자동 처리). 대표 모형은 표지에 닿고 겹치지 않으며,
 * 나머지는 대형 안, 적 교전 범위 밖 (FAQ: 표지가 막혀 놓을 수 없으면 전개하지 못한다). 없으면 null
 */
export function indicatorDeploy(game: Game, unit: Unit, p: { x: number; y: number }): Model[] | null {
  const mk = { x: p.x, y: p.y, rot: 0 } as Model
  const drop = { a: DROP_R, b: DROP_R }
  const route: DeployRoute = { kind: 'drop', x: p.x, y: p.y }
  const cx = game.config.board.w / 2
  const cy = game.config.board.h / 2
  const toward = Math.atan2(cy - p.y, cx - p.x)
  const reach = Math.max(unit.base.a, unit.base.b) * 2 + DROP_R + 0.2
  for (let k = 0; k < 24; k++) {
    // 판 가운데 쪽부터 번갈아 돌아 본다
    const a = toward + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12)
    let lead: Model | null = null
    for (let s = DROP_R; s <= reach; s += 0.05) {
      const m = { id: unit.models[0].id, x: p.x + Math.cos(a) * s, y: p.y + Math.sin(a) * s, rot: facingOf(unit.side) }
      if (baseDist(m, unit.base, mk, drop) >= 0.01) {
        lead = m
        break
      }
    }
    if (!lead) continue
    const models = formation(unit, lead.x, lead.y, game.config.board)
    if (checkDeploy(game, unit, models, route).ok) return models
  }
  return null
}

/** 표지를 치운다 (전개했거나 전개하지 않기로 했다) */
export function clearDropPoint(game: Game, p: { x: number; y: number }): Game {
  return { ...game, tokens: (game.tokens ?? []).filter((t) => !(t.kind === 'dropPoint' && Math.abs(t.x - p.x) < 1e-6 && Math.abs(t.y - p.y) < 1e-6)) }
}

/** 잠복 기습: 어떤 모형도 적 모형 10″ 안에 놓을 수 없다 */
const AMBUSH_RANGE = 18
const AMBUSH_CLEAR = 10
/** 신속 증원: 배치(10), 적 모형 8″ 밖 */
export const REINFORCE_RANGE = 10
const REINFORCE_CLEAR = 8
/** 이 전개 경로에서 어떤 모형도 들어올 수 없는 적 모형 거리 (없으면 undefined) */
export function deployClear(route: DeployRoute): number | undefined {
  if (route.kind === 'ambush') return AMBUSH_CLEAR
  if (route.kind === 'flank') return route.clear ?? AMBUSH_CLEAR
  if (route.kind === 'reinforce') return REINFORCE_CLEAR
  return undefined
}
function nearEnemy(game: Game, unit: Unit, m: Model, d: number): boolean {
  return game.units.some((e) => e.side !== unit.side && e.onField && alive(e) && e.models.some((n) => baseDist(m, unit.base, n, e.base) <= d + 1e-6))
}

function routeLead(game: Game, unit: Unit, lead: Model, route: DeployRoute): PlacementCheck {
  const speed = speedOf(unit, game)
  if (route.kind === 'drop') {
    // 드롭십·대군주·차원 분광기: 라운드 종료 시 표지와 베이스 접촉
    const d = baseDist(lead, unit.base, { x: route.x, y: route.y, rot: 0 } as Model, { a: DROP_R, b: DROP_R })
    if (d > 0.15) return { ok: false, ko: '대표 모형 베이스가 표지에 닿게 놓아요.', en: 'The leading model must touch the indicator.' }
    // 베이스 접촉은 닿는 것이지 표지 위에 올라서는 것이 아니다
    if (d < -0.05) return { ok: false, ko: '표지 위가 아니라 옆에 닿게 놓아요.', en: 'Set the leading model beside the indicator, not on it.' }
    return { ok: true }
  }
  if (route.kind === 'surprise') {
    const d = game.units.find((u) => u.uid === route.via)
    if (!d || !d.onField || !alive(d)) return { ok: false, ko: '홀로그램 분신이 전장에 없어요.', en: 'The Holo Decoy is not on the battlefield.' }
    const far = Math.min(...d.models.map((m) => baseDist(lead, unit.base, m, d.base))) + 2 * Math.max(unit.base.a, unit.base.b)
    if (far > SURPRISE_RANGE + 1e-6) return { ok: false, ko: `까꿍!: 홀로그램 분신에서 ${SURPRISE_RANGE}″ 안에 온전히 놓아요 (대형 유지).`, en: `Surprise!: wholly within ${SURPRISE_RANGE}″ of the Holo Decoy (in Coherency).` }
    return { ok: true }
  }
  if (route.kind === 'ambush') {
    if (entryDepth(game, unit.side, lead, unit.base) > AMBUSH_RANGE + 1e-6) return { ok: false, ko: `잠복 기습: 진입 경계에서 ${AMBUSH_RANGE}″ 안에 놓아요.`, en: `Burrow Ambush: within ${AMBUSH_RANGE}″ of the Entry Edge.` }
    if (nearEnemy(game, unit, lead, AMBUSH_CLEAR)) return { ok: false, ko: `잠복 기습: 적 모형 ${AMBUSH_CLEAR}″ 안에는 놓을 수 없어요.`, en: `Burrow Ambush: not within ${AMBUSH_CLEAR}″ of an enemy model.` }
    return { ok: true }
  }
  if (route.kind === 'flank') {
    // 그 변 중 어느 플레이어의 진입 경계도 아닌 조각에서 들어온다
    const depth = flankDepth(game, route.edge, lead, unit.base)
    if (depth > speed + 1e-6) return { ok: false, ko: `대표 모형은 진입 경계가 아닌 판 가장자리에서 ${speed}″까지만 들어와요.`, en: `The leading model may enter only ${speed}″ from a table edge that is not an Entry Edge.` }
    const clear = route.clear ?? AMBUSH_CLEAR
    if (nearEnemy(game, unit, lead, clear)) return { ok: false, ko: `적 모형 ${clear}″ 안에는 놓을 수 없어요.`, en: `Not within ${clear}″ of an enemy model.` }
    return { ok: true }
  }
  if (route.kind === 'reinforce') {
    const src = game.units.find((u) => u.uid === route.via)
    if (!src || !src.onField) return { ok: false, ko: '그 유닛이 전장에 없어요.', en: 'That Unit is not on the battlefield.' }
    // 배치(10): 대표 모형이 그 유닛에서 10″ 안에 온전히
    const d = Math.min(...src.models.map((m) => baseDist(lead, unit.base, m, src.base))) + 2 * Math.max(unit.base.a, unit.base.b)
    if (d > REINFORCE_RANGE + 1e-6) return { ok: false, ko: `신속 증원: 대표 모형은 ${src.card.name.ko}에서 ${REINFORCE_RANGE}″ 안에 온전히 놓아요.`, en: `Rapid Reinforcements: the leading model must be wholly within ${REINFORCE_RANGE}″ of ${src.card.name.en}.` }
    if (nearEnemy(game, unit, lead, REINFORCE_CLEAR)) return { ok: false, ko: `신속 증원: 적 모형 ${REINFORCE_CLEAR}″ 안에는 놓을 수 없어요.`, en: `Rapid Reinforcements: not within ${REINFORCE_CLEAR}″ of an enemy model.` }
    return { ok: true }
  }
  if (route.kind === 'gate') {
    const src = game.units.find((u) => u.uid === route.via)
    if (!src || !src.onField) return { ok: false, ko: '그 진입 경계가 전장에 없어요.', en: 'That Entry Edge is not on the battlefield.' }
    if (currentSupply(unit) > gateLeft(src, unit)) return { ok: false, ko: '이번 라운드에 그쪽으로 전개할 인구수가 모자라요.', en: 'Not enough supply left for that Entry Edge this Round.' }
    const d = Math.min(...src.models.map((m) => baseDist(lead, unit.base, m, src.base)))
    // 출발점 유닛과 다른 고도에는 전개할 수 없다 (FAQ deployment-2)
    if (!isFlying(unit) && standOn(game, lead) !== standOn(game, src.models[0]))
      return { ok: false, ko: `${src.card.name.ko} 유닛과 같은 높이에만 전개할 수 있어요.`, en: `Must deploy at the same elevation as ${src.card.name.en}.` }
    if (d > speed + 1e-6) return { ok: false, ko: `대표 모형은 ${src.card.name.ko} 베이스에서 ${speed}″까지만 들어와요.`, en: `The leading model may enter only ${speed}″ from ${src.card.name.en}'s base.` }
    return { ok: true }
  }
  // 지붕 위로 바로 전개하려면 접근 지점을 지난다
  const roof = !isFlying(unit) ? standOn(game, lead) : null
  // 진입 경계에 맞닿은 고지대에는 바로 전개할 수 있다 (FAQ deployment-1)
  const depth = roof && !edgeTouches(game, unit.side, roof.poly)
    ? elevationPath(game, unit, { x: -99, y: -99 }, lead, (_a, b) => entryDepth(game, unit.side, { ...lead, x: b.x, y: b.y }, unit.base))
    : entryDepth(game, unit.side, lead, unit.base)
  if (depth > speed + 1e-6)
    return { ok: false, ko: `대표 모형은 진입 경계에서 ${speed}″까지만 들어와요${roof ? ' (지붕은 접근 지점을 지나서)' : ''}.`, en: `The leading model may enter only ${speed}″ from the entry edge${roof ? ' (onto a roof via an Access Point)' : ''}.` }
  return { ok: true }
}

/** 지형 다각형이 이 쪽 진입 경계에 물리적으로 맞닿는지 */
function edgeTouches(game: Game, side: Side, poly: { x: number; y: number }[]): boolean {
  return entryEdges(game, side).some((s) => {
    const L = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y)
    const n = Math.max(1, Math.ceil(L / 0.25))
    for (let i = 0; i <= n; i++) {
      const p = { x: s.a.x + ((s.b.x - s.a.x) * i) / n, y: s.a.y + ((s.b.y - s.a.y) * i) / n }
      if (pointInPoly(p, poly) || polyDist(p, poly) <= 0.05) return true
    }
    return false
  })
}

/** 전개 (8.5.5): 대표 모형이 진입 경계 밖에서 들어와 속도만큼만 이동하고, 나머지는 대형 안에 놓는다 */
export function checkDeploy(game: Game, unit: Unit, models: Model[], route: DeployRoute = { kind: 'edge' }): PlacementCheck {
  // 까꿍!: 전장에 있던 노바도 분신 옆에 다시 놓을 수 있다 (예비 병력에서 오지 않으니 보급품·영향권 검사는 없다)
  const reset = route.kind === 'surprise' && unit.onField
  if (unit.onField && !reset) return { ok: false, ko: '이미 전장에 있어요.', en: 'Already on the battlefield.' }
  if (!reset && currentSupply(unit) > availableSupply(game, unit.side)) return { ok: false, ko: '잔여 보급품이 모자라요.', en: 'Not enough Available Supply.' }
  const r = routeLead(game, unit, models[0], route)
  if (!r.ok) return r
  // 상대 영향권 안에서는 전개를 끝낼 수 없다 (8.3.3)
  if (!reset && models.some((m) => inZone(game, other(unit.side), m, unit.base))) return { ok: false, ko: '상대 영향권 안에서는 전개를 끝낼 수 없어요 (8.3.3).', en: "Cannot end a Deploy inside the opponent's Zone of Influence (8.3.3)." }
  const clear = deployClear(route)
  if (clear !== undefined && models.some((m) => nearEnemy(game, unit, m, clear)))
    return { ok: false, ko: `적 모형 ${clear}″ 안에는 놓을 수 없어요.`, en: `Not within ${clear}″ of an enemy model.` }
  return checkPlacement(game, unit, models)
}

/** 전개를 마친 뒤: 아군 베이스 진입 경계를 쓴 인구수를 적어 둔다 */
/**
 * 전개하며 판에 들어온 대표 모형이 출발한 곳 (수풀 키워드: 전개도 이동이라 지나간 수풀은 없어진다).
 * 진입 경계 = 대표 모형에 가장 가까운 경계 지점, 옆 경계 = 그 옆 지점, 관문(차원 관문 등) = 그 베이스 한가운데.
 * 놓기(잠복 기습·투하·신속 증원·까꿍!)는 길이 없어 null
 */
export function deployEntryPoint(game: Game, unit: Unit, route: DeployRoute, lead: Model): { x: number; y: number } | null {
  if (route.kind === 'flank') return flankPoint(game, route.edge, lead)?.q ?? null
  if (route.kind === 'gate') {
    const c = game.units.find((u) => u.uid === route.via)?.models[0]
    return c ? { x: c.x, y: c.y } : null
  }
  if (route.kind !== 'edge') return null
  let best: { q: { x: number; y: number }; d: number } | null = null
  for (const s of entryEdges(game, unit.side)) {
    const q = nearestOnSeg(lead, s)
    const d = Math.hypot(lead.x - q.x, lead.y - q.y)
    if (!best || d < best.d) best = { q, d }
  }
  return best?.q ?? null
}

export function afterDeploy(game0: Game, uid: string, route: DeployRoute): Game {
  // 'transport': 개인 수송선으로 예비 병력에 돌아가 이번 활성화에 꼭 전개해야 했다
  let game = updateUnit(game0, uid, { flags: [...new Set([...(getUnit(game0, uid).flags ?? []).filter((f) => f !== 'transport'), 'deployed'])] })
  if (route.kind === 'flank' && route.card && game.cards) {
    const side = getUnit(game, uid).side
    const c = game.cards[side].find((x) => x.key === route.card)
    game = { ...game, cards: { ...game.cards, [side]: game.cards[side].map((x) => (x.key === route.card ? { ...x, ready: false } : x)) } }
    if (c) game = addLog(game, side, `카드: ${c.card.name.ko} 소모 (옆 경계 전개)`, `Card: ${c.card.name.en} exhausted (side-edge deploy)`)
  }
  game = creepRemoval(game, uid)
  // 신속 증원: 이 유닛의 활성화는 끝난다 (행동 뒤 능력 없음)
  if (route.kind === 'reinforce') game = updateUnit(game, uid, { flags: [...(getUnit(game, uid).flags ?? []), 'activationOver'] })
  // 자기 진입 경계가 아닌 곳으로 들어왔다 (광자 과충전)
  // 오메가 벌레·수정탑 베이스는 아군 진입 경계라 여기에 들지 않는다 (FAQ deployment-3)
  if (route.kind !== 'edge' && route.kind !== 'gate') game = updateUnit(game, uid, { flags: [...(getUnit(game, uid).flags ?? []), 'offEdge'] })
  if (route.kind !== 'gate') return game
  const src = game.units.find((u) => u.uid === route.via)
  if (!src) return game
  // 수정탑으로 전개하면 활성화가 바로 끝난다 (FAQ deployment-4)
  if (gateAbility(src) === 'Warp Conduit') game = updateUnit(game, uid, { flags: [...(getUnit(game, uid).flags ?? []), 'activationOver'] })
  return updateUnit(game, src.uid, { flags: [...(src.flags ?? []), `gate:${currentSupply(getUnit(game, uid))}`] })
}

/** 예비 병력으로 복귀 (8.5.5): 피해는 남고, 남긴 토큰은 치운다 */
export function returnToReserves(game: Game, uid: string): Game {
  const u = getUnit(game, uid)
  const g = { ...game, tokens: (game.tokens ?? []).filter((t) => t.owner !== uid) }
  return updateUnit(g, uid, { onField: false, statuses: withStatus({ ...u, statuses: withStatus({ ...u, statuses: withStatus(u, 'BURROWED', false) }, 'HIDDEN', false) }, 'SIEGE MODE', false) })
}

/** 이동·질주 (8.5.3, 8.7.1): 대표 모형 베이스의 어느 부분도 속도보다 멀리 가지 않는다 */
export function checkMove(game: Game, unit: Unit, models: Model[]): PlacementCheck {
  if (!unit.onField) return { ok: false, ko: '전장에 없는 유닛이에요.', en: 'Not on the battlefield.' }
  if (isEngaged(game, unit)) return { ok: false, ko: '교전 중인 유닛은 이동 대신 이탈해야 해요.', en: 'An Engaged unit must Disengage instead.' }
  const lead = unit.models[0]
  // 역장은 돌아가는 길로 travel이 이미 셈한다. 못 가면 곧은 길이 역장에 막혔는지 알려 준다
  if (travel(game, unit, lead, models[0]) > speedOf(unit, game) + 1e-6)
    return forceFieldBlocks(game, unit, lead, models[0])
      ? { ok: false, ko: '크기 2 이하 유닛은 역장을 지나갈 수 없어요.', en: 'Size 2 or less cannot move through a Force Field.' }
      : { ok: false, ko: `속도 ${speedOf(unit, game)}″보다 멀리 갈 수 없어요.`, en: `Cannot move farther than Speed ${speedOf(unit, game)}″.` }
  return checkPlacement(game, unit, models)
}

export type PlaceKind = 'deploy' | 'move' | 'disengage'

/** 대표 모형만 먼저 놓을 때 (8.5.3 1단계, 8.5.5): 거리 제한과 놓을 자리 검사 */
export function checkLead(game: Game, unit: Unit, lead: Model, kind: PlaceKind, route: DeployRoute = { kind: 'edge' }): PlacementCheck {
  const speed = speedOf(unit, game)
  if (kind === 'deploy') {
    const reset = route.kind === 'surprise' && unit.onField
    if (unit.onField && !reset) return { ok: false, ko: '이미 전장에 있어요.', en: 'Already on the battlefield.' }
    if (!reset && currentSupply(unit) > availableSupply(game, unit.side)) return { ok: false, ko: '잔여 보급품이 모자라요.', en: 'Not enough Available Supply.' }
    const r = routeLead(game, unit, lead, route)
    if (!r.ok) return r
  } else {
    if (!unit.onField) return { ok: false, ko: '전장에 없는 유닛이에요.', en: 'Not on the battlefield.' }
    if (kind === 'move' && isEngaged(game, unit)) return { ok: false, ko: '교전 중인 유닛은 이동 대신 이탈해야 해요.', en: 'An Engaged unit must Disengage instead.' }
    const from = unit.models[0]
    if (travel(game, unit, from, lead) > speed + 1e-6)
      return forceFieldBlocks(game, unit, from, lead)
        ? { ok: false, ko: '크기 2 이하 유닛은 역장을 지나갈 수 없어요.', en: 'Size 2 or less cannot move through a Force Field.' }
        : { ok: false, ko: `속도 ${speed}″보다 멀리 갈 수 없어요.`, en: `Cannot move farther than Speed ${speed}″.` }
  }
  return checkModelSpot(game, unit, [], lead)
}

/**
 * 높이가 다른 자리(고지대 지붕 ↔ 지면)를 눌렀는데 속도가 모자라 닿지 않을 때, 접근 지점을 거쳐 그 자리까지 가는 거리 (8.5.3).
 * 닿거나, 높이가 같거나, 공중이거나, 길이 없으면 null
 */
export function elevationShort(game: Game, unit: Unit, to: Model): number | null {
  if (isFlying(unit) || !unit.models.length) return null
  const from = unit.models[0]
  if (standOn(game, from) === standOn(game, to)) return null
  const need = travel(game, unit, from, to)
  return Number.isFinite(need) && need > speedOf(unit, game) + 1e-6 ? need : null
}

/** 모형을 옮긴다. 움직이면 정지 상태를 잃는다 (11장 STATIONARY) */
/** how 'place': 배치(PLACE) 효과. 이동이 아니라 역장을 부수지 않고(FAQ abilities-12), 지형을 밟지 않으며, 점막 종양도 치우지 않는다 (FAQ keywords-2) */
/** entry: 판 밖(예비 병력)에서 전개할 때 대표 모형이 들어온 곳 (deployEntryPoint). 그 길에 걸친 수풀도 없어진다 */
export function placeUnit(game: Game, uid: string, models: Model[], how: 'move' | 'place' = 'move', entry: { x: number; y: number } | null = null): Game {
  const u = getUnit(game, uid)
  const moved = !u.onField || models.some((m) => {
    const o = u.models.find((x) => x.id === m.id)
    return !o || Math.hypot(o.x - m.x, o.y - m.y) > 1e-6
  })
  const isPlace = how === 'place'
  const g00 = u.onField && moved && !isPlace ? crushForceFields(game, u, u.models[0], models[0]) : game
  // 풀숲은 지나가거나 위에 끝나면 없어진다
  // 거대(LARGE): 지나가거나 위에 끝난 크기 0·1 지형도 없어진다
  const gone = moved && !isPlace ? trampledGrass(g00, u, u.onField ? u.models[0] : entry, models) : []
  const crushed = (g00.config.terrain ?? []).filter((t) => gone.includes(t.id) && t.kind !== 'grass').length
  const g0r = removeTerrain(g00, gone)
  const g0 = crushed ? addLog(g0r, u.side, `${u.card.name.ko} 거대: 크기 0·1 지형 ${crushed}개를 밀어 버렸다`, `${u.card.name.en} Large: crushed ${crushed} Size 0-1 terrain piece(s)`) : g0r
  const g = updateUnit(g0, uid, { models, onField: true, statuses: moved ? withStatus(u, 'STATIONARY', false) : u.statuses })
  // 잠복한 유닛은 움직이면 잠복이 풀린다 (굴착 발톱: 교전 중이 아닐 때 이동·질주로는 안 풀림)
  const g2 = moved && !isPlace ? creepRemoval(g, uid) : g
  // 위치 변환: 겹친 토큰은 대표 모형 옆으로 옮긴다
  const g3 = moved ? displaceTokens(g2, uid) : g2
  return moved && u.onField ? burrowAfterMove(g3, uid, isEngaged(game, u)) : g3
}

/* ───────── 득점 (8.9) ───────── */

export interface Contest {
  unit: Unit
  supply: number
  tierIndex: number
}

export interface MarkerResult {
  n: number
  totals: Record<Side, number>
  contest: Contest[]
  before: Side | null
  after: Side | null
}

/**
 * 경합 유닛 (8.9.1): 전장에 있고, 마커 3″ 이내에 모형이 있으며, 대형 유지 상태인 공중이 아닌 유닛. 시야·고도는 지형이 없어 늘 충족.
 * 대형 유지 상태는 위치를 다시 잡을 때만 정해지고, 사상자 때문에 대형 붕괴가 되지는 않는다(4.4).
 * 이 엔진은 대형을 유지할 때만 모형을 놓게 하므로 전장의 유닛은 늘 대형 유지 상태다.
 */
/** 임무 마커를 점령·경합할 수 있는 유닛인지 (8.9.1): 공중·구조물·분신(Decoy)은 못 한다. 잠복은 상태라 따로 본다 */
export const contestsMarkers = (u: Unit) => !isFlying(u) && !isStructure(u) && !neverEngaged(u)

/**
 * 유닛을 models 자리에 두면 점령·경합 범위(3″, 8.9.1)에 드는 마커 번호. 이동 미리 보기에 쓴다 (사용자 2026-12-22: 마커 안으로 들어가는 이동인지 강조).
 * 경합할 수 없는 유닛(공중·구조물·분신·잠복)과 운반 중인 마커는 빈 목록
 */
export function markersInReach(game: Game, unit: Unit, models: Model[]): number[] {
  if (!contestsMarkers(unit) || isBurrowed(unit)) return []
  return game.config.markers
    .filter((mk) => !game.mission?.carried?.[mk.n])
    .filter((mk) => models.some((m) => baseDist(m, unit.base, { x: mk.x, y: mk.y }, MARKER_BASE) <= CONTROL_RANGE + 1e-6))
    .map((mk) => mk.n)
}

export function resolveMarkers(game: Game): MarkerResult[] {
  // 운반 중인 마커는 점령 판정을 하지 않는다 (유물 사냥). 비활성 마커도 정상적으로 점령한다 (FAQ battlefield-2)
  return game.config.markers.filter((mk) => !game.mission?.carried?.[mk.n]).map((mk) => {
    const center = { id: -1, x: mk.x, y: mk.y }
    const contest = game.units
      .filter((u) => u.onField && alive(u) && contestsMarkers(u) && !isBurrowed(u))
      .filter((u) => u.models.some((m) => baseDist(m, u.base, center, MARKER_BASE) <= CONTROL_RANGE + 1e-6))
      .map((u) => ({ unit: u, supply: controlSupply(game, u, currentSupply(u)), tierIndex: squadTierIndex(u.card.squad, u.models.length) }))
    const totals = { A: 0, B: 0 }
    for (const c of contest) totals[c.unit.side] += c.supply
    const sides = new Set(contest.map((c) => c.unit.side))
    const before = game.markerControl[mk.n] ?? null
    let after = before
    if (totals.A > totals.B) after = 'A'
    else if (totals.B > totals.A) after = 'B'
    else if (sides.size === 1) after = [...sides][0] // 적이 경합하지 않으면 인구수 0인 유닛도 점령한다
    return { n: mk.n, totals, contest, before, after }
  })
}

export function applyMarkerControl(game: Game, results: MarkerResult[]): Game {
  const markerControl = { ...game.markerControl }
  for (const r of results) markerControl[r.n] = r.after
  return { ...game, markerControl, lastControl: results.map((r) => ({ n: r.n, before: r.before, after: r.after })), phase: 'vp' }
}

/** 이번 라운드 동안 파괴한 적의 인구수 (5.5, 6.2): 적 유닛마다 라운드 시작 인구수 − 지금 인구수. 분대 칸이 내려간 것도 센다 */
export function destroyedSupply(game: Game, side: Side): { unit: Unit; from: number; to: number; reserve?: boolean }[] {
  // 최종 라운드: 예비 병력에 남은 유닛은 파괴된 것으로 친다 (8.10)
  const final = game.round >= game.config.mission.side.length
  return game.units
    .filter((u) => u.side !== side)
    .map((u) => (final && !u.onField && u.models.length > 0 ? { unit: u, from: u.roundStartSupply, to: 0, reserve: true } : { unit: u, from: u.roundStartSupply, to: currentSupply(u) }))
    .filter((x) => x.from > x.to)
}

/** 승점 반영 후 게임 종료 확인 (8.9.3) */
export function scoreRound(game: Game, gained: Record<Side, number>, lines: { side: Side; ko: string; en: string; vp: number; kind?: 'kill' | 'marker' }[] = [], picks?: RelicPicks): Game {
  const vp = { A: game.vp.A + gained.A, B: game.vp.B + gained.B }
  const round = game.round
  const entries: VpLogEntry[] = lines.filter((l) => l.vp !== 0).map((l) => ({ round, side: l.side, ko: l.ko, en: l.en, vp: l.vp, ...(l.kind ? { kind: l.kind } : {}) }))
  for (const s of ['A', 'B'] as Side[]) {
    // 직접 고친 점수는 차이만큼 따로 적는다
    const diff = gained[s] - lines.filter((l) => l.side === s).reduce((n, l) => n + l.vp, 0)
    if (diff !== 0) entries.push({ round, side: s, ko: '직접 입력', en: 'Entered by hand', vp: diff })
  }
  let g: Game = afterMissionScore({ ...game, vp, vpLog: [...(game.vpLog ?? []), ...entries] }, picks)
  const wiped = (['A', 'B'] as Side[]).filter((s) => !g.units.some((u) => u.side === s && alive(u)))
  if (wiped.length === 1) {
    g = { ...g, vp: { ...g.vp, [other(wiped[0])]: g.vp[other(wiped[0])] + 10 }, vpLog: [...(g.vpLog ?? []), { round, side: other(wiped[0]), ko: '상대 병력 전멸', en: 'Opponent wiped out', vp: 10, kind: 'wipe' }] }
    g = addLog(g, other(wiped[0]), '상대 병력 전멸: 승점 +10, 게임 종료', 'Opponent wiped out: +10 VPs, game over')
    return { ...g, phase: 'gameOver' }
  }
  if (wiped.length === 2) return { ...g, phase: 'gameOver' }
  // 임무 카드의 특수 승리 조건: 승점 차이가 N점 이상이면 즉시 종료 (8.9.3)
  const lead = specialWinLead(g)
  if (lead !== null && Math.abs(g.vp.A - g.vp.B) >= lead) {
    const leader: Side = g.vp.A > g.vp.B ? 'A' : 'B'
    g = addLog(g, leader, `특수 승리 조건: 승점 ${lead}점 이상 앞서 게임 종료`, `Special winning condition: leads by ${lead}+ VPs, game over`)
    return { ...g, phase: 'gameOver' }
  }
  if (g.round >= g.config.mission.side.length) return { ...g, phase: 'gameOver' }
  return g
}

/** 임무 카드 추가 조건의 '승점 N점 이상 차이로 앞서면 즉시 종료'에서 N. 없으면 null */
export function specialWinLead(game: Game): number | null {
  const m = game.config.mission.side.additional?.en.match(/leads by (\d+)\+ VPs/i)
  return m ? Number(m[1]) : null
}

/**
 * 정리 및 갱신 → 주도권 결정 (8.9.5, 8.9.6): 승점이 적은 쪽이 선공 마커. 같으면 굴림 대결.
 * 다음 라운드 이동 단계를 시작한다.
 */
export function nextRound(game: Game, rng: Rng): { game: Game; rolloff: { A: number; B: number; dice: { A: [number, number]; B: [number, number] } } | null } {
  let first: Side
  let rolloff: { A: number; B: number; dice: { A: [number, number]; B: [number, number] } } | null = null
  // 보급품 투하: 임무 마커 활성화 굴림을 우선권 굴림보다 먼저 한다 (FAQ battlefield-6)
  const actRoll = game.config.mission?.id === 'supply-drop' ? rng() : null
  if (game.vp.A !== game.vp.B) first = game.vp.A < game.vp.B ? 'A' : 'B'
  else {
    const r = rollOff(rng)
    rolloff = { A: r.a, B: r.b, dice: { A: r.A, B: r.B } }
    first = r.winner
  }
  // 정리 및 갱신 (8.9.5): 라운드 종료까지인 효과를 지우고, 소모한 카드를 다시 준비 상태로
  // 시한부 생명 유닛 제거, 토큰 제거 (7.3.1)
  // 라운드 종료 시 효과 (8.9.4): 깊은 땅굴 등
  game = resolveDelayed(game, 'roundEnd')
  const units = removeTimedLife(game).units.map((u) => ({
    ...u,
    roundStartSupply: currentSupply(u),
    disengaged: false,
    activated: false,
    mods: undefined,
    reactionsUsed: undefined,
    activesUsed: undefined,
    boosts: undefined,
    flags: u.flags?.filter((f) => f === 'hiddenUntilAction' || f === 'hiddenFresh').length ? u.flags.filter((f) => f === 'hiddenUntilAction' || f === 'hiddenFresh') : undefined,
    // 어둠이 내린다: 라운드 끝까지인 은신은 여기서 풀린다
    statuses: withStatus({ ...u, statuses: u.flags?.includes('hiddenRound') ? withStatus(u, 'HIDDEN', false) : u.statuses }, 'STATIONARY', true),
  }))
  const cards = game.cards && { A: game.cards.A.map((c) => ({ ...c, ready: true })), B: game.cards.B.map((c) => ({ ...c, ready: true })) }
  // 점막 종양이 남는 카드 (살아 있는 조직 덩어리 등)
  const kept = (game.tokens ?? []).filter((t) => t.kind === 'creepTumor' && tumorsStay(game, t.side))
  const g = startPhase({ ...game, round: game.round + 1, units, cards, tokens: kept.length ? kept : undefined, comsat: undefined }, 'movement', first)
  return { game: advance(missionRoundStart(g, actRoll === null ? rng : () => actRoll)), rolloff }
}

/* ───────── 무기 ───────── */

export const weaponsFor = (unit: Unit, phase: 'Assault' | 'Combat'): WeaponProfile[] =>
  unit.card.abilities.filter((a): a is WeaponProfile => a.kind === 'weapon' && a.phase === phase && weaponUsable(unit, a))

/** 무기의 대상 특성 (지상/공중/전체)이 대상과 맞는지 */
export function weaponCanTarget(weapon: WeaponProfile, target: Unit): boolean {
  if (weapon.stat.tgt === 'All') return true
  if (weapon.stat.tgt === 'Ground') return hasTag(target, 'Ground')
  return isFlying(target)
}

/**
 * 이탈 (8.5.4): 교전 중인 유닛이 기본 이동 규칙으로 물러난다. 이 엔진은 모든 모형이 교전 범위를 벗어나는 배치만 받는다.
 * 이탈 페널티: 이어지는 공세 단계에 원거리 공격·돌격 불가. 이탈을 선언한 유닛의 현재 인구수가 교전 중이던 적 전체보다 크면 무시.
 */
export function checkDisengage(game: Game, unit: Unit, models: Model[]): PlacementCheck {
  if (!isEngaged(game, unit)) return { ok: false, ko: '교전 중이 아니에요.', en: 'Not Engaged.' }
  const lead = unit.models[0]
  // 역장은 돌아가는 길로 travel이 이미 셈한다. 못 가면 곧은 길이 역장에 막혔는지 알려 준다
  if (travel(game, unit, lead, models[0]) > speedOf(unit, game) + 1e-6)
    return forceFieldBlocks(game, unit, lead, models[0])
      ? { ok: false, ko: '크기 2 이하 유닛은 역장을 지나갈 수 없어요.', en: 'Size 2 or less cannot move through a Force Field.' }
      : { ok: false, ko: `속도 ${speedOf(unit, game)}″보다 멀리 갈 수 없어요.`, en: `Cannot move farther than Speed ${speedOf(unit, game)}″.` }
  return checkPlacement(game, unit, models)
}

export function disengagePenaltyApplies(game: Game, unit: Unit): boolean {
  // 전술적 후퇴: 이번 라운드 이탈 페널티 무시
  if ((unit.flags ?? []).includes('noDisengagePenalty')) return false
  const foes = game.units.filter((e) => e.side !== unit.side && e.onField && alive(e) && !isFlying(e) && e.models.some((n) => unit.models.some((m) => baseDist(m, unit.base, n, e.base) <= 1 + 1e-6)))
  // 잠복한 유닛의 현재 인구수는 이탈 판정에서 0. 지휘관(레이너)은 이탈 판정에서 인구수 +1
  const sup = (u: Unit) => (isBurrowed(u) ? 0 : currentSupply(u) + (u.card.abilities.some((a) => a.id === 'Commander') ? 1 : 0))
  return sup(unit) <= foes.reduce((s, e) => s + sup(e), 0)
}

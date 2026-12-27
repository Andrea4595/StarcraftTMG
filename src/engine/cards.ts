/**
 * 전술 카드·진영 카드의 능력 (10.5). 카드에 적힌 활성 능력은 그 카드를 소모해서 쓴다.
 * '활성 유닛'은 지금 활성화 중인 유닛이다. 진영 카드의 지속 능력은 카드 상태와 관계없이 늘 적용한다.
 */
import type { Keyword } from '../types'
import { josa } from '../korean'
import { addLog, availableSupply, CONTROL_RANGE, MARKER_BASE, currentSupply, getUnit, indicatorDeploy, other, returnToReserves, updateUnit, weaponsFor } from './game'
import { alive, baseDist, baseRadius, engagedWith, entryEdges, hasTag, immobile, isEngaged, isFlying, nearestOnSeg, speedOf, unitDist } from './geometry'
import { addBoost, addFlag, addMod, cardById, hasAbility, enemies, friends, pickEnemies, pickFriends, hasFlag, hasStatus, heal, enemyNonLethal, summonUnit, threatNear, TOKEN_R, withStatus, type ActiveHandler, type PickZone, type SummonPick } from './abilities'
import { addToken, canBurrow, creepGain, isBurrowed, isInfested, isZerg, onCreep, removeOneModel, respawn, setBurrowed, spotNear, tokenDist } from './zerg'
import { lostSupply, scarabSpent } from './protoss'
import { markerLive } from './missions'
import { damageValue, droneHitValue, exposure, expectedDamage, expectedMeleeIfEngaged, pAtLeast, prefersRanged } from './ai'
import { resourcesReady } from './reactions'
import { seeded, setEngineRng } from './rng'
import { impactOf, pierceDamage, rangedTargetProblem } from './attack'
import { stuckFactor } from './hazardAim'
import { aiParam } from './aiParams'
import { roleOf } from './roles'
import { parseTarget } from '../roster/combatCalc'
import { baseOf } from './shape'
import type { Game, Side, Unit } from './types'

const kw = (name: string, x?: number): Keyword => (x === undefined ? { name } : { name, suffix: `(${x})` })
/** 진영 카드·전술 카드의 지속 능력을 가졌는지 (상태와 관계없이) */
export const sideHas = (g: Game, side: Side, abilityId: string) => (g.cards?.[side] ?? []).some((c) => c.card.cardAbilities.some((a) => a.id === abilityId))

/** 한 무기만: 첫 무기 강화 */
function firstWeapon(name: { ko: string; en: string }, weapons: 'all' | 'melee' | 'ranged', keywords: Keyword[]) {
  return (g: Game, uid: string) => addBoost(g, uid, { name, weapons, keywords, once: true })
}
/**
 * 첫 무기 강화가 이미 걸려 있어 새로 걸어도 소용없는지: 아직 쓰지 않은 '첫 무기' 강화가 같은(또는 겹치는) 무기 종류에 이 키워드들을 같거나 더 높게 이미 준다.
 * 강화 키워드는 가장 높은 것만 적용되고 (FAQ), '첫 무기'는 한 번만이라 두 장을 걸어도 공격이 두 번이 되지 않는다 (사용자 AI 평가 2026-12-22: 신속한 타격 두 장)
 */
export function firstRedundant(u: Unit, kind: 'melee' | 'ranged' | 'all', keywords: Keyword[]): boolean {
  const num = (k?: Keyword) => Number(/\d+/.exec(k?.suffix ?? '')?.[0] ?? 0)
  return (u.boosts ?? []).some(
    (b) =>
      b.once &&
      (b.weapons === kind || b.weapons === 'all') &&
      keywords.every((k) => [...(b.keywords ?? []), ...(b.keyword ? [b.keyword] : [])].some((x) => x.name === k.name && num(x) >= num(k))),
  )
}
const hasWeapon = (u: Unit, kind: 'melee' | 'ranged') => u.card.abilities.some((a) => a.kind === 'weapon' && (kind === 'melee' ? a.stat.rng === 'E' : a.stat.rng !== 'E'))

/**
 * 이 유닛이 이번 단계에 할 수 있는 가장 좋은 공격의 가치 (kind 무기만). 공세 단계 원거리는 지금 쏠 수 있는 적, 이동 단계는 사거리 + 속도 안의 적,
 * 근접은 교전 중인 적 (전투 단계가 아니면 돌격 거리 안의 적도)
 */
function bestAttack(g: Game, u: Unit, kind: 'melee' | 'ranged' | 'all'): number {
  let best = 0
  const foes = enemies(g, u)
  if (kind !== 'melee' && g.phase !== 'combat') {
    const move = g.phase === 'movement' && !hasStatus(u, 'SIEGE MODE') && !immobile(u) ? (speedOf(u, g) ?? 0) : 0
    for (const w of weaponsFor(u, 'Assault')) {
      if (typeof w.stat.rng !== 'number') continue
      for (const e of foes) {
        if (g.phase === 'assault' ? rangedTargetProblem(g, u, e, w) : unitDist(u, e) > w.stat.rng + move + 1e-6) continue
        best = Math.max(best, damageValue(e, expectedDamage(g, u, e, w, 'ranged')))
      }
    }
  }
  if (kind !== 'ranged') {
    const engaged = engagedWith(g, u)
    const reach = g.phase === 'combat' || engaged.length || immobile(u) ? [] : foes.filter((e) => ground(e) && unitDist(u, e) <= (speedOf(u, g) ?? 0) + 6)
    for (const w of weaponsFor(u, 'Combat')) {
      for (const e of engaged) best = Math.max(best, damageValue(e, expectedDamage(g, u, e, w, 'melee')))
      for (const e of reach) best = Math.max(best, damageValue(e, expectedMeleeIfEngaged(u, e, w, g)))
    }
  }
  return best
}

/**
 * 무기 강화 카드가 이번 단계에 실제로 늘리는 공격 가치 (사용자 2026-12-26: AI가 아무 이득도 없는 상황에서 전술 카드를 자주 낭비).
 * 강화를 걸기 전후로 가장 좋은 공격을 잰다. 방어 굴림이 없는 적에 치명타, 이미 거의 다 맞히는 무기에 정밀, 회피하지 않는 적에 회피 억제,
 * 강화 없이도 다 잡을 공격, 쏠·칠 적이 없는 경우는 0이다. 판과 엔진 주사위는 건드리지 않는다
 */
export function attackGain(g: Game, u: Unit, apply: (g: Game) => Game, kind: 'melee' | 'ranged' | 'all'): number {
  const prev = setEngineRng(seeded(1))
  try {
    const g1 = apply(g)
    const u1 = g1.units.find((x) => x.uid === u.uid)
    return u1 ? Math.max(0, bestAttack(g1, u1, kind) - bestAttack(g, u, kind)) : 0
  } catch {
    return 0
  } finally {
    setEngineRng(prev)
  }
}
/**
 * 쓸 이유가 없는 상황의 카드 가중치 (사용자 2026-12-26: 아무 이득도 없는 상황에서 전술 카드를 자주 낭비).
 * 전에는 '거의 안 쓴다'로 0.03~0.05를 주었지만, 라운드 끝에 남을 자원을 다 쓰라는 압력(cardPressure)이 곱해지면 실제로 자주 골랐다.
 * 사람이 고르는 선택지에는 그대로 나온다 (가중치는 자동 상대만 쓴다)
 */
const NO_USE = 0
/** 강화로 늘어나는 가치가 이보다 작으면 카드를 쓰지 않는다 */
const GAIN_MIN = 0.05
/** 늘어나는 가치에 맞춘 가중치: 이득이 없으면 0, 이득이 클수록 커진다 (기본 w는 이득 0.6쯤에서) */
const gainWeight = (w: number, gain: number) => (gain < GAIN_MIN ? 0 : w * Math.min(1.6, 0.4 + gain))

/**
 * 속도 강화가 이번 라운드에 쓸모 있는지: 움직일 수 있고, 근접 유닛(지원형·원거리가 더 강한 유닛 제외)이면 돌격 거리 안팎에 걸린 지상 적이 있거나,
 * 지금 속도로는 못 닿는 마커가 강화한 속도로 닿는다. 지원형 유닛(파멸충·고위 기사·파수기 등)에 속도만 올리면 카드를 버린다 (2026-12-26 자동 대전)
 */
function speedUseful(g: Game, u: Unit, x: number): boolean {
  if (g.phase === 'combat' || isEngaged(g, u) || immobile(u) || hasStatus(u, 'SIEGE MODE')) return false
  const spd = speedOf(u, g) ?? 0
  if (hasWeapon(u, 'melee') && !prefersRanged(u) && roleOf(u.card).role !== 'support' && enemies(g, u).some((e) => ground(e) && unitDist(u, e) <= spd + x + 7)) return true
  return g.config.markers.some((mk) => {
    const d = Math.min(...u.models.map((m) => baseDist(m, u.base, { x: mk.x, y: mk.y }, MARKER_BASE)))
    return d > CONTROL_RANGE + spd + 1e-6 && d <= CONTROL_RANGE + spd + x + 1e-6
  })
}

/**
 * 반응 불가(INSTANT)가 쓸모 있는지: 상대가 이번에 반응할 수 있다 (준비된 카드의 반응 능력, 아직 안 쓴 유닛 반응).
 * 반응할 거리가 없는 상대에게 반응 불가를 걸면 카드만 버린다
 */
export function foeMayReact(g: Game, side: Side): boolean {
  const foe = other(side)
  const cp = resourcesReady(g, foe)
  const cost = (a: { cost?: unknown }) => (typeof a.cost === 'number' ? a.cost : 0)
  if ((g.cards?.[foe] ?? []).some((c) => c.ready && c.card.cardAbilities.some((a) => a.type === 'Reaction' && cost(a) <= resourcesReady(g, foe, c.key)))) return true
  return g.units.some((e) => e.side === foe && e.onField && alive(e) && e.card.abilities.some((a) => a.kind === 'rule' && a.type === 'Reaction' && cost(a) <= cp && (/REPEATABLE/.test(a.rule.en) || !e.reactionsUsed?.includes(a.id))))
}

/** 감염된 적에 대한 저그 카드 (돌림병, 퍼져가는 감염, 역겨운 손길): 그 적의 상대(카드 주인)가 카드를 가졌는지 */
export const infestedBy = (g: Game, u: Unit, abilityId: string) => isInfested(u) && sideHas(g, other(u.side), abilityId)
/** 예비 병력으로 복귀할 수 없는 유닛: 구조물, 생체 구조물(부패주둥이), 악취 나는 손길로 감염된 적 */
export const cantReturnToReserves = (g: Game, u: Unit) => hasAbility(u, 'Structure') || hasAbility(u, 'Biological Structure') || infestedBy(g, u, 'Fetid Touch')

/** 돌림병: 감염된 적의 인구수가 줄거나 파괴되면 그 12″ 안의 아군 생체 유닛 하나가 치유(2) (가장 다친 유닛) */
export function universalCarrier(g: Game, uid: string): Game {
  const hit = getUnit(g, uid)
  if (!infestedBy(g, hit, 'Universal Carrier')) return g
  const at = hit.onField ? hit : { ...hit, models: hit.lastModels ?? hit.models }
  // 구조물(감염된 미사일 포탑 등)은 고를 수 없다 (구조물: 별도 언급이 없는 한 능력의 대상이 될 수 없다)
  const hurt = g.units.filter((f) => f.side !== hit.side && f.onField && alive(f) && bio(f) && !hasAbility(f, 'Structure') && f.damage > 0 && unitDist(f, at) <= 12 + 1e-6)
  if (!hurt.length) return g
  const f = hurt.reduce((a, b) => (b.damage > a.damage ? b : a))
  return addLog(heal(g, f.uid, 2), f.side, `돌림병: ${f.card.name.ko} 치유(2)`, `Universal Carrier: HEAL (2) on ${f.card.name.en}`)
}

/**
 * 활성 유닛 조건 + 첫 무기 강화. 가중치는 이번 단계에 그 강화로 늘어나는 공격 가치에 맞춘다 (attackGain: 늘지 않으면 쓰지 않는다).
 * 반응 불가(INSTANT)만 주는 카드는 상대가 반응할 수 있을 때만
 */
function weaponCard(cond: (u: Unit) => boolean, kind: 'melee' | 'ranged' | 'all', keywords: Keyword[], ko: string, en: string, w = 0.8): ActiveHandler {
  return (g, u, a) => {
    if (!cond(u) || (kind !== 'all' && !hasWeapon(u, kind))) return []
    if (!enemies(g, u).some((e) => unitDist(u, e) <= 30)) return []
    const apply = (g0: Game) => firstWeapon(a.name, kind, keywords)(g0, u.uid)
    const instant = keywords.every((k) => k.name === 'INSTANT')
    const weight = firstRedundant(u, kind, keywords) ? 0 : instant ? (foeMayReact(g, u.side) && bestAttack(g, u, kind) > GAIN_MIN ? w : 0) : gainWeight(w, attackGain(g, u, apply, kind))
    return [{ summary: { ko, en }, weight, apply }]
  }
}

const bio = (u: Unit) => hasTag(u, 'Biological')
const mech = (u: Unit) => hasTag(u, 'Mechanical')
const ground = (u: Unit) => hasTag(u, 'Ground') && !isFlying(u)

/** 적에게서 d″ 밖이면서 아군 쪽에 가까운 자리 */
function safeSpot(g: Game, side: Side, d: number, near?: { x: number; y: number }): { x: number; y: number } | null {
  const foes = g.units.filter((e) => e.side !== side && e.onField && alive(e))
  const mine = g.units.filter((e) => e.side === side && e.onField && alive(e))
  const want = near ?? (mine.length ? mine[0].models[0] : { x: g.config.board.w / 2, y: side === 'A' ? g.config.board.h - 3 : 3 })
  const far = (p: { x: number; y: number }) => foes.every((e) => e.models.every((m) => Math.hypot(m.x - p.x, m.y - p.y) - e.r > d + 1))
  // 마커 쪽으로 조금 당겨 본다
  const mk = g.config.markers[0]
  const pts = mk ? [{ x: (want.x + mk.x) / 2, y: (want.y + mk.y) / 2 }, want] : [want]
  for (const p of pts) {
    const s = spotNear(g, p, far, 12)
    if (s) return s
  }
  return null
}

/** 구조물·드론 소환: 예비 병력에 같은 카드가 있으면 그 유닛을, 없으면 새로 */
function setUnit(g: Game, side: Side, cardId: string, at: { x: number; y: number }, timed = false, within = 3, minFoe = 1, lock = false): Game {
  const reserve = g.units.find((u) => u.side === side && !u.onField && alive(u) && u.card.id === cardId)
  let g1: Game
  let uid: string
  if (reserve) {
    const models = [{ ...reserve.models[0], x: at.x, y: at.y }]
    g1 = updateUnit(g, reserve.uid, { models, onField: true, activated: true })
    uid = reserve.uid
  } else {
    const before = g.units.length
    g1 = summonUnit(g, cardId, side, at, within, undefined, minFoe)
    if (g1.units.length === before) return g
    uid = g1.units[g1.units.length - 1].uid
  }
  // 구조물 카드로 놓은 유닛: 이번 라운드에는 특수 능력을 못 쓴다 (구조물 제외). 드론 카드에는 이 제한이 없다
  if (lock) g1 = addFlag(g1, uid, 'justSet')
  return timed ? addFlag(g1, uid, 'timedLife') : g1
}
function structureCard(cardId: string, ko: string, en: string): ActiveHandler {
  return (g, u) => {
    if (g.units.some((x) => x.side === u.side && x.onField && alive(x) && x.card.id === cardId)) return []
    return [
      {
        summary: { ko: `${josa(ko, '을/를')} 적 10″ 밖에 놓기`, en: `Set ${en} more than 10″ from enemies` },
        weight: 0.9,
        apply: (g0: Game) => {
          const p = safeSpot(g0, u.side, 10)
          return p ? setUnit(g0, u.side, cardId, p, false, 3, 10, true) : g0
        },
        pick: { does: { ko: `${josa(ko, '을/를')} 적 10″ 밖 지면에 놓기`, en: `Set ${en} more than 10″ from enemies` }, cardId, awayFrom: 10, groundOnly: true, apply: (g0: Game, p: { x: number; y: number }) => setUnit(g0, u.side, cardId, p, false, 0, 1, true) },
      },
    ]
  }
}

/** 은신 탐지 표지 (6″): 전장 아무 곳에. 사람은 자리를 직접 고른다 */
function scanner(): ActiveHandler {
  return (g, u) => {
    const put = (g0: Game, p: { x: number; y: number }) => addToken(g0, { kind: 'scan', side: u.side, x: p.x, y: p.y })
    const pick: SummonPick = { does: { ko: '전장 아무 곳에 진영 표시 마커: 6″ 안의 적은 은신을 잃음', en: 'Faction Indicator anywhere: enemies within 6″ lose HIDDEN' }, token: { r: TOKEN_R, name: { ko: '진영 표시 마커', en: 'Faction Indicator' } }, awayFrom: -1, apply: put }
    const hidden = g.units.filter((e) => e.side !== u.side && e.onField && alive(e) && hasStatus(e, 'HIDDEN'))
    const e = hidden.sort((p, q) => q.models.length - p.models.length)[0]
    // 표지는 모형 베이스와 겹치지 않게, 그 유닛 옆 빈자리에 (6″ 안). 은신한 적이 없으면 판 가운데 (AI는 거의 안 쓴다)
    const mid = { x: g.config.board.w / 2, y: g.config.board.h / 2 }
    const p = e ? spotNear(g, e.models[0], (q) => tokenDist(e, q) <= 6 + 1e-6, 6) : spotNear(g, mid, () => true, 6)
    if (!p) return []
    if (!e) return [{ summary: { ko: '전장 아무 곳에 표지: 6″ 안의 적은 은신을 잃음', en: 'Indicator anywhere: enemies within 6″ lose HIDDEN' }, weight: NO_USE, apply: (g0: Game) => put(g0, p), pick }]
    return [{ target: e.uid, summary: { ko: `${e.card.name.ko} 옆에 표지: 6″ 안의 적은 은신을 잃음`, en: `Indicator by ${e.card.name.en}: enemies within 6″ lose HIDDEN` }, weight: 1.2, apply: (g0: Game) => put(g0, p), pick }]
  }
}
/** 탐지 표지 6″ 안이면 은신을 잃는다 */
export function scannedOut(g: Game, u: Unit): boolean {
  return (g.tokens ?? []).some((t) => t.kind === 'scan' && t.side !== u.side && tokenDist(u, t) <= 6 + 1e-6)
}

/** 예비 병력으로 복귀 (행동 대신) */
const recall: ActiveHandler = (g, u) => {
  if (isEngaged(g, u) || !ground(u) || cantReturnToReserves(g, u)) return []
  const hurt = u.damage > 0 || (u.maxModels ?? u.models.length) > u.models.length
  // 이번 라운드에 카드·능력을 들인 유닛(은신·무기 강화 등)을 불러들이면 그 카드가 헛것이 된다 (사용자 테스트 판 2026-12-20: 복귀시킬 거면 은신은 왜 걸었음?)
  const invested = hasFlag(u, 'hiddenRound') || !!u.boosts?.length
  const w = invested ? 0 : Math.max(hurt && threatNear(g, u, 10) ? 0.5 : NO_USE, arcadeWeight(g, u))
  return [{ summary: { ko: '예비 병력으로 복귀 (행동 대신)', en: 'Return to Reserves instead of an action' }, weight: w, ends: true, apply: (g0: Game) => returnToReserves(g0, u.uid) }]
}

/**
 * 아케이드 리버 (사용자 2026-12-27): 갑충탄을 날린 리버는 남아서 할 일이 적다. 갑충탄은 부모가 없으면 혼자 활성화한다(11장 SUMMON).
 * 이번 라운드에 맞을 기대 손실이 남아서 할 일(마커 장악)보다 크면 예비 병력으로 빼서 지키고, 보급을 돌려받는다.
 * 이 전술만 쓰게 하지 않는다: 손실이 작거나 마커를 지켜야 하면 그대로 둔다
 */
export function arcadeWeight(g: Game, u: Unit): number {
  const k = aiParam(u.side, 'arcade')
  if (!k || !scarabSpent(g, u)) return 0
  // 마지막 라운드에는 빼 봐야 다시 나올 라운드가 없다
  if (g.round >= g.config.mission.side.length) return 0
  const spd = speedOf(u, g) ?? 0
  const near = g.config.markers.some((mk) => markerLive(g, mk.n) && Math.min(...u.models.map((m) => baseDist(m, u.base, { x: mk.x, y: mk.y }, MARKER_BASE))) <= CONTROL_RANGE + spd + 1e-6)
  const risk = exposure(g, u, u.models, false, true)
  // 돌려받는 보급으로 지금 못 나오던 예비 유닛이 나올 수 있게 된다
  const avail = availableSupply(g, u.side)
  const own = currentSupply(u)
  const unlock = g.units.some((x) => x.side === u.side && x.uid !== u.uid && !x.onField && x.models.length > 0 && !x.flags?.some((f) => f.startsWith('parent:')) && currentSupply(x) > avail && currentSupply(x) <= avail + own)
  const gain = k * (risk - (near ? 1 : 0)) + (unlock ? 0.3 : 0)
  return gain >= 0.3 ? Math.min(2, 0.4 + gain) : 0
}

/** 라운드 종료 시 표지 옆에 지상 유닛 전개 */
function dropPoint(): ActiveHandler {
  return (g, u) => {
    if (!g.units.some((r) => r.side === u.side && !r.onField && alive(r) && r.models.length && ground(r))) return []
    return [
      {
        summary: { ko: '적 10″ 밖에 표지: 라운드 종료 시 지상 유닛 하나를 그 옆에 전개', en: 'Indicator 10″+ from enemies: at End of Round deploy a Ground Unit next to it' },
        weight: 0.7,
        apply: (g0: Game) => {
          const mk = g0.config.markers[0]
          const p = safeSpot(g0, u.side, 10, mk)
          return p ? addToken(g0, { kind: 'dropPoint', side: u.side, x: p.x, y: p.y, owner: u.uid }) : g0
        },
        // 사람은 표지 자리를 직접 고른다
        pick: {
          does: { ko: '적 10″ 밖에 표지: 라운드 종료 시 예비 병력 지상 유닛 하나를 그 옆에 전개', en: 'Indicator 10″+ from enemies: at End of Round deploy a Ground Unit from Reserves next to it' },
          token: { r: 0.5, name: { ko: '표지', en: 'Indicator' } },
          awayFrom: 10,
          apply: (g0: Game, p: { x: number; y: number }) => addToken(g0, { kind: 'dropPoint', side: u.side, x: p.x, y: p.y, owner: u.uid }),
        },
      },
    ]
  }
}

/**
 * 아군 진입 경계로 치는 베이스 (FAQ deployment-3: 오메가 벌레·수정탑의 베이스는 놓은 플레이어의 아군 진입 경계).
 * 오메가 망·차원로 능력에서 나오므로 탈다림 수정탑도 들고, 놓은 라운드(능력 꺼짐)에는 빠진다
 */
export const entryBases = (g: Game, side: Side): Unit[] =>
  g.units.filter((x) => x.side === side && x.onField && alive(x) && x.models.length && (hasAbility(x, 'Omega Network') || hasAbility(x, 'Warp Conduit')))

/**
 * 점막 확산 카드의 AI 자리: 아군 진입 경계·점막 종양·오메가 벌레에서 닿는 자리 중 새로 덮는 점막이 가장 넓은 곳 (creepGain: 마커·적 쪽 가중).
 * AI 평가 2026-12-23: 전에는 첫 종양에서 마커 1 쪽으로만 6″ 놓아 카드 둘을 같은 자리에 겹쳐 깔았다 ('점막 한 장소에 무더기로')
 */
const creepSpot = (g: Game, u: Unit): { x: number; y: number; gain: number } | null => {
  const tumors = (g.tokens ?? []).filter((t) => t.kind === 'creepTumor' && t.side === u.side)
  const marks = g.config.markers.length ? g.config.markers : [{ x: g.config.board.w / 2, y: g.config.board.h / 2 }]
  // 진입 경계 위에서 마커마다 가장 가까운 점, 경계 양 끝·가운데
  const edgePts = entryEdges(g, u.side).flatMap((sg) => [...marks.map((mk) => nearestOnSeg(mk, sg)), sg.a, sg.b, { x: (sg.a.x + sg.b.x) / 2, y: (sg.a.y + sg.b.y) / 2 }])
  const basePts = entryBases(g, u.side).map((b) => b.models[0])
  const ok = (q: { x: number; y: number }) => !creepSpreadProblem(g, u.side, q)
  let best: { x: number; y: number; gain: number } | null = null
  const seen = new Set<string>()
  for (const f of [...tumors, ...edgePts, ...basePts])
    for (let k = 0; k < 16; k++)
      for (const d of [6, 4]) {
        const a = (k * Math.PI) / 8
        const want = { x: f.x + Math.cos(a) * d, y: f.y + Math.sin(a) * d }
        const key = `${Math.round(want.x)},${Math.round(want.y)}`
        if (seen.has(key)) continue
        seen.add(key)
        if (!ok(want)) continue
        const p = spotNear(g, want, ok, 1.5)
        if (!p) continue
        const gain = creepGain(g, u.side, p)
        if (!best || gain > best.gain) best = { ...p, gain }
      }
  return best
}
/** 점막 종양 중심이 들어갈 수 있는 곳 (creepSpreadProblem과 같은 잣대): 진입 경계·오메가 벌레 베이스 6″+토큰, 아군 점막 종양 6″+토큰 둘 */
export function creepSpreadZone(g: Game, side: Side): PickZone {
  return [
    ...entryEdges(g, side).map((s) => ({ a: s.a, b: s.b, r: 6 + TOKEN_R })),
    ...(g.tokens ?? []).filter((t) => t.kind === 'creepTumor' && t.side === side).map((t) => ({ a: { x: t.x, y: t.y }, b: { x: t.x, y: t.y }, r: 6 + 2 * TOKEN_R })),
    // 오메가 벌레 (둥근 베이스): 베이스 가장자리에서 6″ + 토큰
    ...entryBases(g, side).map((b) => ({ a: { x: b.models[0].x, y: b.models[0].y }, b: { x: b.models[0].x, y: b.models[0].y }, r: Math.min(b.base.a, b.base.b) + 6 + TOKEN_R })),
  ]
}
/** 점막 종양 자리 조건: 아군 진입 경계(오메가 벌레 베이스 포함)나 아군 점막 종양에서 6″ 안 (시야 필요 없음) */
export function creepSpreadProblem(g: Game, side: Side, p: { x: number; y: number }) {
  const ok =
    entryEdges(g, side).some((s) => {
      const q = nearestOnSeg(p, s)
      return Math.hypot(q.x - p.x, q.y - p.y) - TOKEN_R <= 6 + 1e-6
    }) ||
    (g.tokens ?? []).some((t) => t.kind === 'creepTumor' && t.side === side && Math.hypot(t.x - p.x, t.y - p.y) - 2 * TOKEN_R <= 6 + 1e-6) ||
    // 오메가 벌레 베이스는 아군 진입 경계 (FAQ deployment-3)
    entryBases(g, side).some((b) => b.models.some((m) => baseDist(m, b.base, { x: p.x, y: p.y, rot: 0 }, { a: TOKEN_R, b: TOKEN_R }) <= 6 + 1e-6))
  return ok ? null : { ko: '아군 진입 경계나 점막 종양에서 6″ 안이어야 해요.', en: 'Must be within 6″ of your Entry Edge or a friendly Creep Tumor.' }
}
const creepSpread: ActiveHandler = (g, u) => {
  const best = creepSpot(g, u)
  const p = best ? { x: best.x, y: best.y } : null
  const put = (g0: Game, q: { x: number; y: number }) => addToken(g0, { kind: 'creepTumor', side: u.side, x: q.x, y: q.y })
  return p
    ? [
        {
          summary: { ko: '진입 경계나 점막 종양 6″ 안에 점막 종양 토큰', en: 'Creep Tumor within 6″ of your Entry Edge or a Creep Tumor' },
          // 새로 덮는 점막이 적으면 거의 안 쓴다 (여왕의 점막 종양 생성과 같은 잣대)
          weight: best!.gain < 20 ? NO_USE : Math.min(0.9, 0.1 + best!.gain / 120),
          apply: (g0: Game) => put(g0, p),
          pick: {
            does: { ko: '점막 종양 토큰을 놓아 점막을 넓힘', en: 'Set a Creep Tumor token to spread Creep' },
            token: { r: TOKEN_R, name: { ko: '점막 종양', en: 'Creep Tumor' } },
            awayFrom: -1,
            check: (g0: Game, q: { x: number; y: number }) => creepSpreadProblem(g0, u.side, q),
            zone: (g0: Game) => creepSpreadZone(g0, u.side),
            hint: { ko: '아군 진입 경계나 점막 종양에서 6″ 안', en: 'within 6″ of your Entry Edge or a Creep Tumor' },
            apply: put,
          },
        },
      ]
    : []
}

const lowHp = (u: Unit) => u.damage > 0

const DRONE_R = 40 / 25.4 / 2
/** 자리 값을 재 보는 가상의 드론 */
function droneAt(side: Side, p: { x: number; y: number }): Unit {
  const card = cardById('Sabotage Drone')!
  return { uid: 'drone?', side, card, r: baseRadius(card), base: baseOf(card), models: [{ id: -1, x: p.x, y: p.y, rot: 0 }], onField: true, activated: true, damage: 0, roundStartSupply: 0, disengaged: false, statuses: undefined, flags: undefined }
}

/** 그 자리 드론의 값: 3″ 안 적이 받을 피해 × 버틸 확률(교전 중·마커 위는 쉽게 못 비킨다) − 3″ 안 아군 피해 */
export function droneScore(g: Game, side: Side, d: Unit, firmOnly = false): { score: number; foes: Unit[] } {
  let score = 0
  const foes: Unit[] = []
  for (const x of g.units) {
    // 다른 드론은 셈하지 않는다 (어차피 라운드 끝에 사라진다)
    if (x.uid === d.uid || !x.onField || !alive(x) || hasAbility(x, 'Have a Nice Day') || unitDist(d, x) > 3) continue
    if (x.side === side) {
      score -= droneHitValue(x) * (isEngaged(g, x) ? 1 : 0.7)
      continue
    }
    // 비키기 어려운 적일수록 (이번 단계에 이미 움직였거나 교전 중) 값지다. firmOnly: 못 비키는 적만 센다
    const stuck = stuckFactor(g, x, side)
    if (firmOnly && stuck < FIRM) continue
    score += droneHitValue(x) * stuck
    foes.push(x)
  }
  return { score, foes }
}

/** 이 정도면 드론이 터질 때까지 못 비킨다고 본다 (이미 움직임·교전 중·움직이지 못함) */
const FIRM = 0.9

/** 적 모형 둘레(적 1″ 밖, 아군 12″ 안)에서 값이 가장 큰 자리. firmOnly: 못 비키는 적만 센다 */
export function droneSpot(g: Game, side: Side, firmOnly = false): { p: { x: number; y: number }; score: number; foes: Unit[] } | null {
  const mine = g.units.filter((x) => x.side === side && x.onField && alive(x))
  const foes = g.units.filter((x) => x.side !== side && x.onField && alive(x))
  const cands: { p: { x: number; y: number }; score: number; foes: Unit[] }[] = []
  for (const e of foes) {
    if (firmOnly && stuckFactor(g, e, side) < FIRM) continue
    for (const m of e.models)
      for (const dd of [1.3, 2.3])
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2
          const p = { x: m.x + Math.cos(a) * (e.r + DRONE_R + dd), y: m.y + Math.sin(a) * (e.r + DRONE_R + dd) }
          const d = droneAt(side, p)
          if (foes.some((f) => unitDist(d, f) <= 1 + 1e-6)) continue
          if (!mine.some((f) => unitDist(d, f) <= 12)) continue
          const s = droneScore(g, side, d, firmOnly)
          if (s.score > 0.2) cands.push({ p, ...s })
        }
  }
  cands.sort((a, b) => b.score - a.score)
  for (const c of cands.slice(0, 12)) {
    const g1 = setUnit(g, side, 'Sabotage Drone', c.p, true, 0)
    if (g1 !== g) return c
  }
  return null
}

/** 3″ 안에 적이 없을 때: 가장 가까운 적과 아군 사이 길목 (아군 3″ 밖), 적 사격을 받아 내거나 길을 막는다 */
function droneScreenSpot(g: Game, side: Side): { x: number; y: number } | null {
  const mine = g.units.filter((x) => x.side === side && x.onField && alive(x) && !hasAbility(x, 'Structure'))
  const foes = g.units.filter((x) => x.side !== side && x.onField && alive(x))
  let best: { f: Unit; e: Unit; d: number } | null = null
  for (const f of mine) for (const e of foes) { const d = unitDist(f, e); if (!best || d < best.d) best = { f, e, d } }
  if (!best) return null
  const a = best.f.models[0], b = best.e.models[0]
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
  for (const t of [5, 6, 7, 8, 10, 12]) {
    if (t > len - 2) continue
    const p = { x: a.x + ((b.x - a.x) / len) * t, y: a.y + ((b.y - a.y) / len) * t }
    const d = droneAt(side, p)
    if (mine.some((f) => unitDist(d, f) <= 3) || foes.some((f) => unitDist(d, f) <= 1 + 1e-6)) continue
    if (setUnit(g, side, 'Sabotage Drone', p, true, 0) !== g) return p
  }
  return null
}

/**
 * 죽음의 표식으로 이 적에게 늘어날 피해 가치 (아군 무기 중 가장 큰 것, 이번 라운드에 닿을 만한 무기만).
 * 치명타(1): 한 발이 방어 굴림 없이 피해 → 한 발 피해 × 방어 성공 확률. 정밀(1): 빗나간 한 발을 명중으로 → 한 발 피해 × 빗나갈 확률 × 방어 실패 확률.
 * 그래서 한 발 피해가 큰 무기일수록 이득이 크다
 */
export function markGain(g: Game, side: Side, e: Unit): number {
  const save = pAtLeast(parseTarget(e.card.stat.arm) ?? 7)
  let best = 0
  for (const f of g.units) {
    if (f.side !== side || !f.onField || !alive(f) || hasAbility(f, 'Structure')) continue
    const d = unitDist(f, e)
    const spd = speedOf(f) ?? 0
    for (const w of [...weaponsFor(f, 'Assault'), ...weaponsFor(f, 'Combat')]) {
      const melee = w.stat.rng === 'E'
      if (melee ? d > spd + 3 : typeof w.stat.rng === 'number' && d > w.stat.rng + spd) continue
      const pHit = pAtLeast(parseTarget(w.stat.hit) ?? 4)
      const per = pierceDamage(w, e) ?? w.stat.dmg
      const dmg = per * save + per * (1 - pHit) * (1 - save)
      best = Math.max(best, damageValue(e, dmg))
    }
  }
  return best
}

/** 'X 유닛' (카드 문구의 Roach Unit 등): 이름이 X이거나 '변종 (X)'. 애바퀴(Roachling)처럼 이름만 비슷한 것은 아니다 (사용자 2026-12-19) */
export const isKind = (u: Unit, kind: string) => u.card.id === kind || u.card.id.endsWith(`(${kind})`)

export const CARD_ACTIVES: Record<string, ActiveHandler> = {
  // 고치 (궤멸충 변태): 게임에 한 번, 활성 바퀴 유닛이 변형 (궤멸충) 1 (11장 MORPH): 잔여 보급품이 있어야 하고, 궤멸충 1기를 바퀴 모형과 베이스 접촉으로 놓은 뒤 바퀴 1기를 없앤다
  'Ravager Morph': (g, u) => {
    if (!isKind(u, 'Roach') || !u.onField || !alive(u)) return []
    if (availableSupply(g, u.side) < 1) return []
    const near = u.models[u.models.length - 1]
    return [
      {
        summary: { ko: '바퀴 1기를 궤멸충으로 변형 (새 유닛, 이번 라운드 활성화 불가)', en: 'MORPH (Ravager) 1: a Roach becomes a new Ravager Unit' },
        weight: enemies(g, u).some((e) => unitDist(u, e) <= 14) ? 1.1 : 0.5,
        apply: (g0: Game) => {
          // 바퀴 모형과 베이스 접촉하는 자리, 적 쪽부터
          const d = u.r + 80 / 25.4 / 2 + 0.02
          const foes = enemies(g0, u)
          const pts = Array.from({ length: 24 }, (_, k) => ({ x: near.x + Math.cos((k / 24) * Math.PI * 2) * d, y: near.y + Math.sin((k / 24) * Math.PI * 2) * d }))
          const far = (p: { x: number; y: number }) => (foes.length ? Math.min(...foes.map((e) => Math.hypot(e.models[0].x - p.x, e.models[0].y - p.y))) : 0)
          pts.sort((a, b) => far(a) - far(b))
          const before = g0.units.length
          let g1 = g0
          for (const p of pts) {
            g1 = summonUnit(g0, 'Ravager', u.side, p, 0)
            if (g1.units.length > before) break
          }
          if (g1.units.length === before) return g0
          return addLog(removeOneModel(g1, u.uid), u.side, '궤멸충 변태: 바퀴 1기 → 궤멸충', 'Ravager Morph: 1 Roach → Ravager')
        },
      },
    ]
  },
  /* ── 테란 ── */
  'Rapid Ingress': (g, u) => {
    // 규칙상 어디든 놓을 수 있다. AI는 위협받는 큰 아군 옆을 고르고, 그런 아군이 없으면 거의 쓰지 않는다
    const threatened = [...friends(g, u)].filter((f) => threatNear(g, f, 12)).sort((p, q) => currentSupply(q) - currentSupply(p))[0]
    const ally = threatened ?? u
    return [{ summary: { ko: `${ally.card.name.ko} 옆에 점 방어 드론 (라운드 종료 시 제거)`, en: `Point Defense Drone next to ${ally.card.name.en} (removed at End of Round)` }, weight: threatened ? 0.8 : NO_USE, apply: (g0: Game) => setUnit(g0, u.side, 'Point Defense Drone', ally.models[0], true), pick: { does: { ko: '전장 아무 곳에 점 방어 드론 (라운드 종료 시 제거)', en: 'Point Defense Drone anywhere (removed at End of Round)' }, cardId: 'Point Defense Drone', apply: (g0: Game, p: { x: number; y: number }) => setUnit(g0, u.side, 'Point Defense Drone', p, true, 0) } }]
  },
  'Griffin Support': (g, u) => {
    // 사용자 2026-12-19: 플레이어는 거의 매 라운드 쓴다. 공세 끝에 3″ 안 모두(아군 포함)에게 명중 5(1)이라
    // 적 옆(교전 중·마커 위처럼 쉽게 못 비키는 적)에 놓고, 아군은 3″ 밖에 둔다. 비킬 적에게도 자리를 빼앗는 값이 있다
    const left = g.units.filter((x) => x.side === u.side && alive(x) && !x.activated && x.uid !== u.uid && !hasAbility(x, 'Structure')).length
    // 사용자 2026-12-19: 아직 안 움직인 적 옆이면 비키면 그만이니, 이번 단계에 이미 움직인(또는 교전 중인) 적만 센 자리를 고른다.
    // 그런 자리가 없으면 뒤 활성화로 미룬다 (적이 더 움직인 뒤). 우리 활성화가 거의 끝났거나 적이 다 움직였으면 아무 자리나 지금 쓴다
    const enemyLeft = g.units.some((x) => x.side !== u.side && x.onField && alive(x) && !x.activated)
    const patient = aiParam(u.side, 'stuckAim') > 0 && enemyLeft && left > 1
    const firm = patient ? droneSpot(g, u.side, true) : null
    const spot = firm ?? droneSpot(g, u.side)
    const wait = patient && !firm && !!spot
    const fallback = !spot && droneScreenSpot(g, u.side)
    const at = spot?.p ?? fallback
    if (!at) return []
    // 좋은 자리가 없으면 아껴 두되, 이번 단계 마지막 활성화쯤에는 그냥 쓴다 (안 쓰면 라운드 끝에 사라지는 공짜 카드)
    const weight = wait ? 0.2 : spot ? 0.8 + Math.min(3, spot.score) : left <= 1 ? 1 : 0.3
    const where = spot ? `${spot.foes.map((f) => f.card.name.ko).join('·')} 옆` : '적 쪽 길목'
    const whereEn = spot ? `next to ${spot.foes.map((f) => f.card.name.en).join(', ')}` : 'in the enemy path'
    return [{ summary: { ko: `사보타주 드론을 ${where}에 (공세 끝에 3″ 안 명중 5(1), 라운드 종료 시 제거)`, en: `Sabotage Drone ${whereEn} (End of Assault: HITS 5 (1) within 3″)` }, weight, eager: !!spot && !wait, apply: (g0: Game) => setUnit(g0, u.side, 'Sabotage Drone', at, true, 0), pick: { does: { ko: '아군 12″ 안에 사보타주 드론: 공세 끝에 3″ 안 모두 명중 5(1), 라운드 종료 시 제거', en: 'Sabotage Drone within 12″ of a friend: End of Assault HITS 5 (1) within 3″; removed at End of Round' }, cardId: 'Sabotage Drone', near: { units: [...friends(g, u)].map((f) => f.uid).concat(u.uid), within: 12 }, apply: (g0: Game, p: { x: number; y: number }) => setUnit(g0, u.side, 'Sabotage Drone', p, true, 0) } }]
  },
  // 게임당 1회, 행동 대신 배치(12). 놓는 자리만 적 교전 범위 밖이면 되므로 교전 중인 유닛도 빼낼 수 있다 (사용자 2026-12-19).
  // AI는 이 값을 그대로 쓰지 않고 pickupOption(ai.ts)에서 보통 이동과 비교해 결정적인 순간에만 쓴다
  'Ready for Pickup?': (g, u) => [{ summary: { ko: isEngaged(g, u) ? '교전에서 빠져나와 배치(12) (행동 대신)' : '배치(12) (교전 범위 밖, 행동 대신)', en: isEngaged(g, u) ? 'Escape the fight: PLACE (12) (instead of an action)' : 'PLACE (12), not within Engagement Range' }, weight: threatNear(g, u, 8) || isEngaged(g, u) ? 0.6 : 0.3, ends: true, apply: (g0: Game) => g0, place: { unit: u.uid, range: 12 } }],
  // 활성화된 유닛 하나에만 쓴다. 지금 교전 중이거나 이번 활성화에 이미 이탈한 유닛에만 띄운다 (그 밖에는 효과가 없다)
  // AI는 아직 이탈하지 않으니 (교전 중이면 위치 사수) 이탈 페널티를 미리 없애 봐야 버려진다 (AI 평가 2026-12-26). 이미 이탈해 페널티를 받을 때는 쓸모 있다
  'Tactical Retreat': (g, u) => (hasFlag(u, 'noDisengagePenalty') || !(u.disengaged || isEngaged(g, u)) ? [] : [{ summary: { ko: '이번 라운드 이탈 페널티 무시', en: 'Ignore the Disengage penalty this Round' }, weight: u.disengaged ? 0.9 : NO_USE, apply: (g0: Game) => addFlag(updateUnit(g0, u.uid, { disengaged: false }), u.uid, 'noDisengagePenalty') }]),
  'Mark for Death': (g, u) => {
    // 대상은 전장의 적 유닛 아무나 (사람은 고른다). AI는 표식으로 늘어날 피해가 큰 적: 한 발 피해가 큰 무기(은신 노바의 헤드샷 등)가 노릴 수 있는 적 (사용자 2026-12-19)
    const foes = [...pickEnemies(g, u)].map((e) => ({ e, v: markGain(g, u.side, e) })).sort((p, q) => q.v - p.v || currentSupply(q.e) - currentSupply(p.e))
    // 같은 카드의 그리핀 지원과 둘 중 하나만 (카드 소모). 드론 놓을 좋은 자리가 있으면 그쪽을 쓴다
    const drone = g.cards?.[u.side]?.some((c) => c.card.id === 'Nova Covert Ops') && !!droneSpot(g, u.side)
    return foes.map(({ e, v }, i) => ({
      target: e.uid,
      summary: { ko: `${josa(e.card.name.ko, '을/를')} 노리는 아군 첫 무기: 치명타(1)·정밀(1)`, en: `Friendly first weapon vs ${e.card.name.en}: CRITICAL HIT (1), PRECISION (1)` },
      weight: (0.3 + Math.min(2.5, 1.5 * v)) * (i === 0 ? 1 : 0.4) * (drone ? 0.1 : 1),
      apply: (g0: Game) => friends(g0, u).reduce((x, f) => addBoost(x, f.uid, { name: { ko: '죽음의 표식', en: 'Mark for Death' }, weapons: 'all', keywords: [kw('CRITICAL HIT', 1), kw('PRECISION', 1)], vs: e.uid, once: true }), g0),
    }))
  },
  'Vehicle Weapons': weaponCard(mech, 'ranged', [kw('CRITICAL HIT', 1)], '첫 원거리 무기 치명타(1)', 'First Ranged Weapon: CRITICAL HIT (1)'),
  'Infantry Weapons': weaponCard(bio, 'ranged', [kw('CRITICAL HIT', 1)], '첫 원거리 무기 치명타(1)', 'First Ranged Weapon: CRITICAL HIT (1)'),
  "Let's Have a Blast!": weaponCard(bio, 'ranged', [kw('ANTI-EVADE', 1)], '첫 원거리 무기 회피 억제(1)', 'First Ranged Weapon: ANTI-EVADE (1)', 0.6),
  "Pound 'Em Flat!": weaponCard((u) => mech(u) && hasStatus(u, 'STATIONARY'), 'ranged', [kw('PRECISION', 2)], '정지 상태: 첫 원거리 무기 정밀(2)', 'STATIONARY: first Ranged Weapon PRECISION (2)'),
  'Go! Go! Go!': goMove(bio),
  'For the Swarm!': goMove((u) => bio(u) && ground(u)),
  'Strap in!': recall,
  'Tunnel Network': recall,
  'Strategic Recall': recall,
  'Ready For Dust-off': dropPoint(),
  'Ventral Sacs': dropPoint(),
  'Field Repair': (_g, u) => (mech(u) && lowHp(u) ? [{ summary: { ko: '치유(2)', en: 'HEAL (2)' }, weight: 1, apply: (g0: Game) => heal(g0, u.uid, 2) }] : []),
  'Master of Robotics': (_g, u) => (mech(u) && lowHp(u) ? [{ summary: { ko: '치유(2)', en: 'HEAL (2)' }, weight: 1, apply: (g0: Game) => heal(g0, u.uid, 2) }] : []),
  'ComSat Station': (g, u) =>
    g.units.some((e) => e.side !== u.side && !e.onField && alive(e) && e.models.length) && sideFlank(g, other(u.side))
      ? [{ summary: { ko: '이번 라운드 적은 옆 경계에서 전개 못 함', en: 'Enemies cannot Deploy from a side edge this Round' }, weight: 0.6, apply: (g0: Game) => ({ ...g0, comsat: [...(g0.comsat ?? []), u.side] }) }]
      : [],
  'Scanner Sweep': scanner(),
  'Oversight Mode': scanner(),
  Surveillance: scanner(),
  'Additional Supply Depots': (g, u) => {
    if (!g.config.markers.some((mk) => tokenDist(u, mk) <= 6)) return []
    // 마커를 다툴 수 있을 때만 (AI 평가 2026-12-26: 마커 밖에서 공성 모드로 버티는 전차에 씀). 못 움직이면 지금 점령 거리 안, 움직일 수 있으면 이동 거리까지
    const reach = CONTROL_RANGE + (hasStatus(u, 'SIEGE MODE') || immobile(u) || isEngaged(g, u) || g.phase === 'combat' ? 0 : speedOf(u, g))
    const contest = g.config.markers.some((mk) => u.models.some((m) => baseDist(m, u.base, { x: mk.x, y: mk.y }, MARKER_BASE) <= reach + 1e-6))
    return [{ summary: { ko: '마커 점령·목표 인구수 +1', en: 'Supply +1 for Markers and objectives' }, weight: contest ? 0.9 : NO_USE, apply: (g0: Game) => addFlag(g0, u.uid, 'supplyDepot') }]
  },

  /* ── 저그 ── */
  'Wild Mutation': (g, u) => {
    if (!onCreep(g, u)) return []
    const apply = (g0: Game) => firstWeapon({ ko: '야생 변이', en: 'Wild Mutation' }, 'all', [kw('PRECISION', 1)])(addMod(g0, u.uid, { stat: 'spd', x: 1, debuff: false, name: { ko: '야생 변이', en: 'Wild Mutation' } }), u.uid)
    // 전투 단계에는 속도가 쓸모없어 정밀(1)로 늘어나는 피해만 본다. 움직일 수 없는(교전 중·못 움직이는) 유닛도 마찬가지
    const still = g.phase === 'combat' || isEngaged(g, u) || immobile(u)
    const gain = gainWeight(0.7, attackGain(g, u, apply, 'all'))
    return [{ summary: { ko: '속도(1) 강화, 첫 무기 정밀(1)', en: 'BUFF Speed (1), first weapon PRECISION (1)' }, weight: still ? gain : Math.max(gain, speedUseful(g, u, 1) ? 0.6 : 0), apply }]
  },
  'Rapid Burrowing': (g, u) => {
    // 규칙상 조건에 맞는 아군 누구든 고를 수 있다. AI는 이미 활성화했고 위협받는 유닛을 높게 본다
    return pickFriends(g, u)
      .filter((f) => isZerg(f) && ground(f) && canBurrow(f) && !isEngaged(g, f) && !isBurrowed(f))
      .map((t) => ({ target: t.uid, summary: { ko: `${t.card.name.ko} 잠복`, en: `${t.card.name.en} gains BURROWED` }, weight: t.activated && threatNear(g, t, 10) ? 0.6 : NO_USE, apply: (g0: Game) => setBurrowed(g0, t.uid, true) }))
  },
  'Lie in Wait': (g, u) => (ground(u) && canBurrow(u) && !isEngaged(g, u) && !isBurrowed(u) ? [{ summary: { ko: '잠복', en: 'Gains BURROWED' }, weight: threatNear(g, u, 10) ? 0.5 : NO_USE, apply: (g0: Game) => setBurrowed(g0, u.uid, true) }] : []),
  'Nasty Surprise': (g, u) => (ground(u) && isBurrowed(u) ? [{ summary: { ko: '잠복 해제', en: 'Loses BURROWED' }, weight: enemies(g, u).some((e) => unitDist(u, e) <= 12) ? 0.8 : NO_USE, apply: (g0: Game) => setBurrowed(g0, u.uid, false) }] : []),
  'Scourge Queen': (g, u) => {
    const eng = enemies(g, u).filter((e) => e.models.some((n) => u.models.some((m) => baseDist(m, u.base, n, e.base) <= 1 + 1e-6)))
    if (!eng.length || u.models.length <= eng.reduce((n, e) => n + e.models.length, 0)) return []
    const apply = (g0: Game) => addBoost(g0, u.uid, { name: { ko: '칼날 여왕의 무리', en: 'Scourge Queen' }, weapons: 'melee', keywords: [kw('INSTANT'), kw('PRECISION', 4)] })
    const gain = attackGain(g, u, apply, 'melee')
    return [{ summary: { ko: '근접 무기 반응 불가·정밀(4)', en: 'Close Combat Weapons gain INSTANT and PRECISION (4)' }, weight: gain < GAIN_MIN && !foeMayReact(g, u.side) ? 0 : gainWeight(1.5, Math.max(gain, 0.3)), apply }]
  },
  'Hostile Incubation': structureCard('Infested Missile Turret', '감염된 미사일 포탑', 'an Infested Missile Turret'),
  // 오메가 망 (케리건의 군단 진영 카드): 오메가 벌레를 적 10″ 밖 지면에. 벌레 자신의 '오메가 망' (진입 경계)은 지속 능력이라 따로 처리
  'Omega Network': structureCard('Omega Worm', '오메가 벌레', 'an Omega Worm'),
  'Spawn Larva': (_g, u) => {
    if (!bio(u) || u.card.isUnique || (u.card.stat.siz ?? 1) !== 1) return []
    const max = u.maxModels ?? u.models.length
    return max > u.models.length ? [{ summary: { ko: '재생성(2)', en: 'RESPAWN (2)' }, weight: 1, apply: (g0: Game) => respawn(g0, u.uid, 2).game, respawn: { unit: u.uid, x: 2 } }] : []
  },
  // 공세 단계 끝에 이 유닛과 교전 중인 생체 적만 맞는다: 이미 붙어 있거나, 근접 무기로 이번 라운드에 돌격해 닿을 만한 생체 적이 있을 때만
  'Poisonous Essence': (g, u) => [{ summary: { ko: '공세 단계 끝에 교전 중인 생체 적에게 비살상 피해(2)', en: 'Assault end: Engaged Biological enemies suffer NON-LETHAL (2)' }, weight: engagedWith(g, u).some(bio) || (hasWeapon(u, 'melee') && !immobile(u) && enemies(g, u).some((e) => bio(e) && ground(e) && unitDist(u, e) <= 2 * (speedOf(u, g) ?? 0) + 2)) ? 0.6 : 0, apply: (g0: Game) => addFlag(g0, u.uid, `poison:${u.side}`) }],
  // 충격(IMPACT) 능력이 없는 유닛에는 쓸모없다
  'Extended Claws': (g, u) => (!isEngaged(g, u) && !!impactOf(u) && enemies(g, u).some((e) => ground(e) && unitDist(u, e) <= 12) ? [{ summary: { ko: '충격 명중 굴림 +1', en: '+1 to IMPACT Hit Rolls' }, weight: 0.6, apply: (g0: Game) => addFlag(g0, u.uid, 'Extended Claws') }] : []),
  'Creep Spread': creepSpread,
  'Excrete Creep': creepSpread,
  'Missile Attacks': weaponCard(() => true, 'ranged', [kw('PRECISION', 1)], '첫 원거리 무기 정밀(1)', 'First Ranged Weapon: PRECISION (1)', 0.6),
  // 반응 불가는 상대가 반응할 거리(준비된 반응 카드·유닛 반응)가 있을 때만
  Predation: (g, u) => (isEngaged(g, u) && hasWeapon(u, 'melee') && g.phase === 'combat' ? [{ summary: { ko: '근접 무기 반응 불가', en: 'Close Combat Weapons gain INSTANT' }, weight: foeMayReact(g, u.side) ? 0.6 : 0, apply: (g0: Game) => addBoost(g0, u.uid, { name: { ko: '포식', en: 'Predation' }, weapons: 'melee', keywords: [kw('INSTANT')] }) }] : []),
  'Feral Rage': meleeCard(2),
  'Quick Strikes': meleeCard(2),

  /* ── 프로토스 ── */
  'Mass Recall': (g, u) => {
    // 규칙상 표지는 전장 어디든. AI는 교전 중 다친 아군 프로토스 옆을 고르고, 그런 아군이 없으면 거의 쓰지 않는다
    const hurt = friends(g, u).filter((f) => isEngaged(g, f) && f.damage > 0)
    const at = hurt[0] ?? u
    // 표지는 모형과 겹치지 않게 그 유닛 옆 빈자리에
    const spot = spotNear(g, at.models[0], (q) => tokenDist(at, q) <= 1, 3)
    if (!spot) return []
    // 아군 프로토스 유닛 모두 (구조물은 예비 병력으로 돌아갈 수 없다)
    const recall = (g0: Game, p: { x: number; y: number }) =>
      friends(g0, u).filter((f) => !cantReturnToReserves(g0, f) && tokenDist(f, p) <= 6 + 1e-6).reduce((x, f) => returnToReserves(x, f.uid), g0)
    return [
      {
        summary: { ko: `${at.card.name.ko} 옆 표지 6″ 안 아군 프로토스를 예비 병력으로`, en: 'Friendly Protoss within 6″ of the indicator return to Reserves' },
        weight: hurt.length ? 0.2 : NO_USE,
        apply: (g0: Game) => recall(g0, spot),
        pick: { does: { ko: '표지 6″ 안 아군 프로토스를 모두 예비 병력으로 (게임당 1회)', en: 'Friendly Protoss within 6″ of the indicator return to Reserves (once per game)' }, token: { r: 0.5, name: { ko: '표지', en: 'Indicator' } }, apply: recall },
      },
    ]
  },
  'Pylon Warp-In': structureCard('Pylon', '수정탑', 'a Pylon'),
  'Proxy Pylon': structureCard("Tal'darim Pylon", '탈다림 수정탑', "a Tal'darim Pylon"),
  'Darkness Descends': (g, u) => (bio(u) && !hasStatus(u, 'HIDDEN') && threatNear(g, u, 14) ? [{ summary: { ko: '라운드 종료까지 은신', en: 'HIDDEN until the End of the Round' }, weight: 0.8, apply: (g0: Game) => addFlag(updateUnit(g0, u.uid, { statuses: withStatus(getUnit(g0, u.uid), 'HIDDEN', true) }), u.uid, 'hiddenRound') }] : []),
  // 최대 두 장 (한 장만 소모했어도 쓸 수 있다). 이 능력이 적힌 카드는 되돌리지 않는다
  'Our Duty is Unending': (g, u, a) => {
    const n = (g.cards?.[u.side] ?? []).filter((c) => !c.ready && !c.card.cardAbilities.some((x) => x.id === a.id)).length
    return n ? [{ summary: { ko: `소모한 전술 카드 ${Math.min(2, n)}장을 준비 상태로`, en: `Return ${Math.min(2, n)} Exhausted Tactical Card(s) to Ready` }, weight: n >= 2 ? 1.2 : 0.4, apply: (g0: Game) => readyCards(g0, u.side, 2, a.id) }] : []
  },
  'Khassar de Templari': (g, u) => {
    if (g.phase !== 'assault' && g.phase !== 'combat') return []
    // 한 번 더 행동해 거둘 공격이 있는 아군만 (쏠·칠 적이 없는 아군에게 걸면 카드와 이 유닛의 행동, 피해(3)만 버린다)
    const t = pickFriends(g, u)
      .filter((f) => f.uid !== u.uid && bio(f) && f.activated && alive(f) && f.card.stat.hp * f.models.length > 3)
      .map((f) => ({ f, v: bestAttack(g, f, g.phase === 'combat' ? 'melee' : 'all') }))
      .sort((p, q) => q.v - p.v)[0]
    if (!t || t.v < 0.5) return []
    return [{ target: t.f.uid, summary: { ko: `${t.f.card.name.ko}가 한 번 더 행동하고 비살상 피해(3) (이 유닛은 행동 대신)`, en: `${t.f.card.name.en} performs one more action, then NON-LETHAL (3)` }, weight: Math.min(1, 0.2 + 0.3 * t.v), ends: true, apply: (g0: Game) => ({ ...updateUnit(g0, t.f.uid, { activated: false }), bonusTurn: u.side, forcedNext: { uid: t.f.uid, nonLethal: 3 } }) }]
  },
  'Zealous Charge': (g, u) => [{ summary: { ko: '속도(2) 강화', en: 'BUFF Speed (2)' }, weight: speedUseful(g, u, 2) ? 0.6 : NO_USE, apply: (g0: Game) => addMod(g0, u.uid, { stat: 'spd', x: 2, debuff: false, name: { ko: '광신적 돌진', en: 'Zealous Charge' } }) }],
  'Ancient Pride': weaponCard(() => true, 'all', [kw('INSTANT')], '첫 무기 반응 불가', 'First weapon gains INSTANT', 0.4),
  'Ground Weapons': weaponCard(ground, 'ranged', [kw('CRITICAL HIT', 1)], '첫 원거리 무기 치명타(1)', 'First Ranged Weapon: CRITICAL HIT (1)'),
  'Weapons of the Firstborn': (g, u) =>
    ground(u) && hasWeapon(u, 'ranged') && enemies(g, u).some((e) => unitDist(u, e) <= 30) ? [{ summary: { ko: '첫 원거리 무기 사거리(4) 강화', en: 'First Ranged Weapon BUFF Range (4)' }, weight: 0.5, apply: (g0: Game) => addBoost(g0, u.uid, { name: { ko: '첫 번째 자손의 무기', en: 'Weapons of the Firstborn' }, weapons: 'ranged', rng: 4, once: true }) }] : [],
  'Personal Transport': (g, u) => (ground(u) && !isEngaged(g, u) && !cantReturnToReserves(g, u) ? [{ summary: { ko: '예비 병력으로 돌아간 뒤 바로 전개', en: 'Return to Reserves, then Deploy' }, weight: threatNear(g, u, 10) ? 0.3 : NO_USE, apply: (g0: Game) => addFlag(returnToReserves(g0, u.uid), u.uid, 'transport') }] : []),
  "Anakh Su'n": (g, u) => (!hasStatus(u, 'HIDDEN') ? [{ summary: { ko: '다른 행동을 할 때까지 은신', en: 'HIDDEN until it performs another action' }, weight: threatNear(g, u, 14) ? 0.6 : NO_USE, apply: (g0: Game) => addFlag(updateUnit(g0, u.uid, { statuses: withStatus(getUnit(g0, u.uid), 'HIDDEN', true) }), u.uid, 'hiddenFresh') }] : []),
  Phase: (g, u) => (isEngaged(g, u) ? [] : [{ summary: { ko: '배치(3)', en: 'PLACE (3)' }, weight: 0.3, apply: (g0: Game) => g0, place: { unit: u.uid, range: 3 } }]),
  'Warp Conduit': dropPoint(),
}

function goMove(cond: (u: Unit) => boolean): ActiveHandler {
  return (g, u) => {
    if (!cond(u) || isEngaged(g, u) || g.phase !== 'movement') return []
    // 2″ 이동 행동 (사용자 2026-12-18: 대상 없이 자유롭게, 대표 모형 2″ + 나머지는 대형 안 재배치).
    // 자리는 명령이 정한다: 사람은 판에서 고르고 ('move' free), 자동 상대는 aiFreeMove
    return [{ summary: { ko: '2″ 이동 (행동 수에 안 셈)', en: '2″ Move (does not count as an action)' }, weight: enemies(g, u).length ? 0.5 : 0, freeMove: 2, apply: (g0: Game) => g0 }]
  }
}
function meleeCard(x: number): ActiveHandler {
  return (g, u) => {
    if (!isEngaged(g, u) || !hasWeapon(u, 'melee')) return []
    const apply = (g0: Game) => firstWeapon({ ko: '근접 강화', en: 'Melee card' }, 'melee', [kw('PRECISION', x)])(g0, u.uid)
    // 이미 거의 다 맞히거나 강화 없이도 잡을 적이면 정밀이 늘리는 피해가 없다 (AI 평가 2026-12-26 낭비)
    return [{ summary: { ko: `첫 근접 무기 정밀(${x})`, en: `First Close Combat Weapon: PRECISION (${x})` }, weight: firstRedundant(u, 'melee', [kw('PRECISION', x)]) ? 0 : gainWeight(0.8, attackGain(g, u, apply, 'melee')), apply }]
  }
}

function readyCards(g: Game, side: Side, n: number, except: string): Game {
  if (!g.cards) return g
  let left = n
  // 자원이 큰 카드부터
  const order = g.cards[side].filter((c) => !c.ready && !c.card.cardAbilities.some((x) => x.id === except)).sort((a, b) => b.card.resource - a.card.resource).slice(0, n).map((c) => c.key)
  const list = g.cards[side].map((c) => (left > 0 && order.includes(c.key) ? (left--, { ...c, ready: true }) : c))
  return { ...g, cards: { ...g.cards, [side]: list } }
}

/* ───────── 옆 경계 전개 (진입 경계가 아닌 경계) ───────── */

const FLANK: Record<string, (u: Unit) => boolean> = {
  'Armed and Ready': bio,
  'Warp In': ground,
  'Timing Push': (u) => isKind(u, 'Zergling'),
}
/** 이 쪽이 옆 경계로 전개할 수 있는지 (콤샛 스테이션에 막히지 않았는지) */
const sideFlank = (g: Game, side: Side) => (g.cards?.[side] ?? []).some((c) => c.ready && c.card.cardAbilities.some((a) => FLANK[a.id]))
export function flankCards(g: Game, u: Unit): { key: string; id: string }[] {
  if ((g.comsat ?? []).includes(other(u.side))) return []
  // 같은 라운드에 이미 그런 아군 유닛이 전개했으면 못 쓴다
  const out: { key: string; id: string }[] = []
  for (const c of g.cards?.[u.side] ?? []) {
    if (!c.ready) continue
    for (const a of c.card.cardAbilities) {
      const ok = FLANK[a.id]
      if (!ok || !ok(u)) continue
      if (g.units.some((x) => x.side === u.side && hasFlag(x, 'deployed') && ok(x))) continue
      out.push({ key: c.key, id: a.id })
    }
  }
  return out
}

/* ───────── 지속 능력 ───────── */

/** 탈다림 상승의 사슬: 잃은 인구수 4 이상이면 첫 무기 정밀(1), 6 이상이면 치명타(1) */
export function chainOfAscension(g: Game, u: Unit): Keyword[] {
  if (!sideHas(g, u.side, 'Chain of Ascension') || hasFlag(u, 'fired')) return []
  const lost = lostSupply(g, u.side)
  return [...(lost >= 4 ? [kw('PRECISION', 1)] : []), ...(lost >= 6 ? [kw('CRITICAL HIT', 1)] : [])]
}
/** 점막 위 속도 +1 (가속 점막) */
export function cardSpeedBonus(g: Game, u: Unit): number {
  return sideHas(g, u.side, 'Speed on Creep') && isZerg(u) && onCreep(g, u) ? 1 : 0
}
/** 충격 굴림 보정 (뻗은 발톱, 악성 점막) */
export function cardImpactBonus(g: Game, u: Unit): number {
  let x = hasFlag(u, 'Extended Claws') ? 1 : 0
  // 사악한 여군주: 점막 위에서 돌격을 선언했을 때 (선언 때 붙인 표시로 본다)
  if (sideHas(g, u.side, 'Malevolent Matriarch') && isZerg(u) && hasFlag(u, 'creepCharge')) x += 1
  return x
}
/** 돌격 선언 때: 점막 위에서 선언했는지 표시 (사악한 여군주) */
export function markCreepCharge(g: Game, uid: string): Game {
  const u = getUnit(g, uid)
  const flags = (u.flags ?? []).filter((f) => f !== 'creepCharge')
  return updateUnit(g, uid, { flags: onCreep(g, u) ? [...flags, 'creepCharge'] : flags.length ? flags : undefined })
}
/** 반응성 점막: 점막 위 아군 저그는 회피(1) */
export function cardDodge(g: Game, u: Unit): number {
  return sideHas(g, u.side, 'Reactive Tissue') && isZerg(u) && onCreep(g, u) ? 1 : 0
}
/** 점막 종양이 라운드 끝에도 남는다 (살아 있는 조직 덩어리, 스투코프의 점막) */
export const tumorsStay = (g: Game, side: Side) => sideHas(g, side, 'Living Glob of Tissue') || sideHas(g, side, "Stukov's Creep")
/** 적이 행동을 마친 자리 1″ 안의 점막 종양을 치운다 */
export function creepRemoval(g: Game, uid: string): Game {
  const u = getUnit(g, uid)
  const owner = other(u.side)
  if (!sideHas(g, owner, 'Creep Removal') && !sideHas(g, owner, "Stukov's Creep")) return g
  const gone = (g.tokens ?? []).filter((t) => t.kind === 'creepTumor' && t.side === owner && tokenDist(u, t) <= 1 + 1e-6)
  if (!gone.length) return g
  return addLog({ ...g, tokens: (g.tokens ?? []).filter((t) => !gone.includes(t)) }, owner, `${u.card.name.ko}가 점막 종양 ${gone.length}개를 치움`, `${u.card.name.en} removes ${gone.length} Creep Tumor(s)`)
}
/** 공세 단계 끝: 독성 정수 */
export function resolvePoison(g: Game): Game {
  let x = g
  for (const u of g.units.filter((v) => v.onField && alive(v) && (v.flags ?? []).some((f) => f.startsWith('poison:')))) {
    for (const e of enemies(x, u).filter((e) => bio(e) && e.models.some((n) => u.models.some((m) => baseDist(m, u.base, n, e.base) <= 1 + 1e-6)))) {
      const r = enemyNonLethal(x, e.uid, 2, u.side)
      x = addLog(r.game, u.side, `독성 정수: ${e.card.name.ko} 비살상 피해(${r.x})${r.note.ko}`, `Poisonous Essence: ${e.card.name.en} NON-LETHAL (${r.x})${r.note.en}`)
    }
  }
  return x
}
/** 라운드 종료 시: 표지 옆에 지상 유닛 하나 전개 (드롭십, 대군주, 차원 분광기) */
export function resolveDropPoints(g: Game): Game {
  let x = g
  for (const t of (g.tokens ?? []).filter((k) => k.kind === 'dropPoint')) {
    const cands = x.units.filter((u) => u.side === t.side && !u.onField && alive(u) && u.models.length && ground(u)).sort((p, q) => currentSupply(q) - currentSupply(p))
    for (const u of cands) {
      // 대표 모형이 표지와 베이스 접촉, 나머지는 대형 안·교전 범위 밖 (FAQ). 막히면 전개하지 못한다
      const models = indicatorDeploy(x, u, t)
      if (!models) continue
      x = addLog(updateUnit(x, u.uid, { models, onField: true }), t.side, `${u.card.name.ko}가 표지 옆에 전개`, `${u.card.name.en} deploys at the indicator`)
      break
    }
  }
  return x
}
/** 카드 반응 '비용 -1' (고등 훈련, 선조의 지혜): 라운드에 한 번, 지원 유닛, 카드는 소모하지 않음 */
export function cardDiscount(g: Game, u: Unit): { label: { ko: string; en: string }; apply: (g: Game) => Game } | null {
  if (u.card.type !== 'Support') return null
  for (const id of ['Advanced Training', 'Ancestral Wisdom']) {
    // 소모된 카드의 능력은 쓸 수 없다 (사용자 2026-12-19: 소모된 사관학교가 할인을 주던 버그)
    const c = (g.cards?.[u.side] ?? []).find((k) => k.ready && k.card.cardAbilities.some((a) => a.id === id))
    if (!c || (g.onceUsed ?? []).includes(`${u.side}:${id}:${g.round}`)) continue
    const name = c.card.cardAbilities.find((a) => a.id === id)!.name
    return { label: { ko: `${c.card.name.ko} ${name.ko}`, en: `${c.card.name.en} ${name.en}` }, apply: (g0: Game) => ({ ...g0, onceUsed: [...(g0.onceUsed ?? []), `${u.side}:${id}:${g0.round}`] }) }
  }
  return null
}

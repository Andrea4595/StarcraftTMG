/**
 * 자동 상대. 매 순간 할 수 있는 행동을 모두 모아 전술적 이득만큼 가중치를 주고, 그 비율대로 무작위로 고른다.
 * 이득이 전혀 없는 행동은 가중치 0이라 고르지 않는다. 고를 행동이 없으면 이동·공세 단계는 바로 패스해서
 * 다음 단계 선공 마커를 가져간다 (8.2.1). 전투 단계는 교전 중인 유닛이 남아 있으면 패스할 수 없다.
 */
import { decisionRng } from './rng'
import { creepAt, creepGain, isBurrowed, isInfested, isZerg, lungeMove, modelPts, tokenDist, uncreepedAllies } from './zerg'
import { SCARAB_IDS, scarabBar, scarabStab } from './protoss'
import { carriesRelic, isDivide, markerLive, missionActions, quarterOf, quarterTally } from './missions'
const liveMarkers = (g: Game) => { const l = g.config.markers.filter((m) => markerLive(g, m.n)); return l.length ? l : g.config.markers }
import type { WeaponProfile } from '../types'
import { parseTarget } from '../roster/combatCalc'
import { CONTROL_RANGE, MARKER_BASE } from './game'
import {
  alive,
  ENGAGE,
  baseDist,
  checkPlacement,
  clampMove,
  engagedWith,
  entryEdges,
  freeEdges,
  nearestOnSeg,
  formation,
  forwardFormation,
  isEngaged,
  hasTag,
  netMod,
  isFlying,
  immobile,
  speedOf,
  cohesionOf,
  translate,
  unitDist,
  wholeInZone,
  autoPlaceRest,
  zonesOf,
  freshMeleeIds,
} from './geometry'
import { roleOf } from './roles'
import { comboPosScore, setupGain, waitScale } from './combos'
import { planParam } from './gamePlan'
import { aiPayWith, claimScale, spendsClaim } from './cardPlan'
import { cardPressure, resourcesReady } from './reactions'
import { timed } from './aiTiming'
import { boardCache, boardKey, unitKey } from './boardKey'
import { aiParam } from './aiParams'
import { chargePlacementAimed } from './chargeAim'
import { alongRoute, edgeDist, modelBlockers, pathClear, pointInPoly, polyDist, routeLength } from './terrain'
import { checkDeploy, contestsMarkers, currentSupply, getUnit, placeUnit, resolveMarkers, updateUnit, deployRoutes, eligibleUnits, summonParent, travel, weaponsFor, type DeployRoute } from './game'
import { armedModels, chargeOdds, hitsArmTarget, meleeTargets, chargeProblem, keywordNums, maxRange, modelsInRange, pierceDamage, rangedTargetProblem, shieldHp } from './attack'
import { CHARGE_ONLY, RANGED_ONLY, activeOptions, passiveEvade, controlSupply, effectiveWeapon, fireWallDist, fireWallRoute, hasAbility, hasFlag, hasStatus, placeTo, timedLife, type ActiveOption } from './abilities'
import { segTokenDist, tokenEdgeDist } from './tokenShape'
import { hazardsFor } from './hazards'
import type { Game, MissionMarker, Model, Rng, Side, Unit, WeaponBoost } from './types'

export type AiPlan =
  | { kind: 'deploy'; unit: string; models: Model[]; route?: DeployRoute }
  | { kind: 'move'; unit: string; models: Model[] }
  | { kind: 'hold'; unit: string }
  | { kind: 'shoot'; unit: string; target: string; weapon: WeaponProfile }
  /** targets: 다중 대상 돌격 (대상 모두, 첫 대상이 target) */
  | { kind: 'charge'; unit: string; target: string; targets?: string[] }
  /** models: 여러 적과 교전 중 이 대상을 칠 모형 (meleeAssign) */
  | { kind: 'melee'; unit: string; target: string; weapon: WeaponProfile; models?: number[] }
  | { kind: 'ability'; option: ActiveOption }
  | { kind: 'mission'; unit: string; action: string }
  | { kind: 'pass' }

export interface AiOption {
  plan: AiPlan
  weight: number
  /** 콤보: 이 능력이 다른 아군에게 깔아 주는 이득 (combos.ts setupGain). 한 수 앞 보기가 판세에 더한다 */
  combo?: number
}

const enemiesOf = (game: Game, side: Side) => game.units.filter((e) => e.side !== side && e.onField && alive(e))

/** 확률: d6에서 t 이상 */
export const pAtLeast = (t: number) => (t >= 7 ? 0 : t <= 1 ? 1 : (7 - t) / 6)
const avgDie = (sDie: string) => {
  const m = /^D(\d)(?:\+(\d))?$/.exec(sDie.trim())
  if (!m) return 0
  return (Number(m[1]) === 3 ? 2 : 3.5) + (m[2] ? Number(m[2]) : 0)
}

/** 이 공격으로 기대되는 피해(체력 단위, 대상 남은 체력을 넘지 않음). 가중치의 바탕 */
export function expectedDamage(game: Game, attacker: Unit, target: Unit, baseWeapon: WeaponProfile, kind: 'ranged' | 'melee', n?: number): number {
  const weapon = effectiveWeapon(game, attacker, target, baseWeapon).weapon
  // 폭발 템플릿: 덮일 모형 수를 대략 (최대 3) + 수정치
  const bt = typeof weapon.stat.roa === 'string' ? /^BT(?:\+(\d+))?/.exec(weapon.stat.roa) : null
  const roa = typeof weapon.stat.roa === 'number' ? weapon.stat.roa : bt ? Math.min(3, target.models.length) + Number(bt[1] ?? 0) : 1
  // 근접: 아직 치지 않은 모형 중 이 적을 칠 수 있는 모형 (n을 주면 그 수)
  const models = n ?? (kind === 'ranged' ? modelsInRange(attacker, target, weapon, game) : freshMeleeIds(game, attacker, target, armedModels(attacker, baseWeapon, attacker.models).map((m) => m.id)).length)
  if (!models) return 0
  const prec = keywordNums(weapon, 'PRECISION')?.[0] ?? 0
  // 명중 약화(쇠약 타액 등)와 방어 약화(대장갑 미사일·부식성 산 등)는 실제 굴림(attack.ts)과 같게 반영한다:
  // 약화를 걸어 둔 적을 아군이 이어서 노리는 콤보가 가중치에 보이도록 (사용자 2026-12-20)
  const hitMod = netMod((attacker.mods ?? []).filter((m) => m.stat === 'hit' && (kind === 'ranged' || m.weapons === 'all')))
  const pHit = pAtLeast(Math.min(6, Math.max(2, (parseTarget(weapon.stat.hit) ?? 4) - hitMod)))
  const dice = models * roa
  const hits = dice * pHit + Math.min(prec, dice * (1 - pHit))
  const surge = weapon.stat.surge.some((t) => target.card.tags.some((x) => x.name === t)) ? Math.min(hits, avgDie(weapon.stat.sDie)) : 0
  const crit = Math.min(hits - surge, keywordNums(weapon, 'CRITICAL HIT')?.[0] ?? 0)
  const toArmour = hits - surge - crit
  const dmgDice = surge + crit + toArmour * (1 - pAtLeast(hitsArmTarget(game, target)))
  // 회피: 교전 중인 대상을 쏠 때, 또는 능력으로 늘 회피할 때 (날렵함 갑충탄·은신·고지대 엄폐 등, 실제 굴림 attack.ts와 같게).
  // AI 평가 2026-12-22: 날렵함(회피 3+)인 갑충탄을 레일건으로 쏜 것 = 회피를 빼고 계산해 잡을 줄 알았다
  const passive = passiveEvade(game, attacker, target, kind)
  const evT = Math.min(6, (parseTarget(target.card.stat.eva) ?? 7) + (keywordNums(weapon, 'ANTI-EVADE')?.[0] ?? 0))
  const evade = (kind === 'ranged' && isEngaged(game, target)) || passive ? (evT >= 7 ? 0 : pAtLeast(Math.max(2, evT - (passive?.mod ?? 0)))) : 0
  const per = pierceDamage(weapon, target) ?? weapon.stat.dmg
  const hpLeft = target.models.length * target.card.stat.hp - target.damage + shieldHp(target)
  // 점사(CONCENTRATED FIRE X): 한 번에 X기까지만 없앤다 (불멸자 광자 분열기로 해병을 쏘면 1기)
  const conc = keywordNums(weapon, 'CONCENTRATED FIRE')?.[0]
  const cap = conc != null && conc < target.models.length ? conc * target.card.stat.hp - target.damage + shieldHp(target) + (target.card.stat.hp - 1) : Infinity
  return Math.min(hpLeft, cap, dmgDice * (1 - evade) * per)
}

/**
 * 모형 하나뿐인 대상을 이 공격으로 없앨 확률 (대략: 피해 주사위마다 같은 확률로 통과한다고 보고 이항 분포).
 * 한 기짜리는 피해를 일부 줘도 위협이 그대로라 (갑충탄·파괴 드론·영웅) 막는 반격 몫은 없앨 확률로 센다
 */
export function killChance(game: Game, attacker: Unit, target: Unit, baseWeapon: WeaponProfile, kind: 'ranged' | 'melee', n?: number): number {
  const weapon = effectiveWeapon(game, attacker, target, baseWeapon).weapon
  const dmg = expectedDamage(game, attacker, target, baseWeapon, kind, n)
  const per = Math.max(1, pierceDamage(weapon, target) ?? weapon.stat.dmg)
  const hpLeft = target.models.length * target.card.stat.hp - target.damage + shieldHp(target)
  if (dmg >= hpLeft - 1e-6) return 1
  const models = n ?? (kind === 'ranged' ? modelsInRange(attacker, target, weapon, game) : armedModels(attacker, baseWeapon, attacker.models).length)
  const roa = typeof weapon.stat.roa === 'number' ? weapon.stat.roa : Math.min(3, target.models.length)
  const dice = Math.max(1, Math.round(models * roa))
  const q = Math.min(1, dmg / per / dice)
  const need = Math.ceil(hpLeft / per - 1e-9)
  if (need > dice) return 0
  // P(이항(dice, q) ≥ need)
  let p = 0
  let c = 1
  for (let k = 0; k <= dice; k++) {
    if (k > 0) c = (c * (dice - k + 1)) / k
    if (k >= need) p += c * q ** k * (1 - q) ** (dice - k)
  }
  return Math.min(1, p)
}

/** 무기 화력 대략치: 모형 수 × 타수 × 명중 확률 × 피해 (원거리·근접 성향 비교용) */
export function firepower(unit: Unit, phase: 'Assault' | 'Combat'): number {
  let best = 0
  for (const w of weaponsFor(unit, phase)) {
    if (phase === 'Assault' && w.stat.rng === 'E') continue
    const roa = typeof w.stat.roa === 'number' ? w.stat.roa : 3
    const n = armedModels(unit, w, unit.models).length
    best = Math.max(best, n * roa * pAtLeast(parseTarget(w.stat.hit) ?? 4) * w.stat.dmg)
  }
  return best
}

/** 원거리 공격이 근접 공격보다 강한 유닛 (해병 등): 돌격보다 사격을 기본으로 한다 */
export function prefersRanged(unit: Unit): boolean {
  // 자폭(감염된 해병): 적 코앞에 붙어 싸우다 죽으면 터진다 (사용자 2026-12-18)
  if (hasAbility(unit, 'Detonation')) return false
  return firepower(unit, 'Assault') > firepower(unit, 'Combat')
}

/** 무기 상성 유형이 대상 태그와 맞는지 (상성 주사위) */
export function surgeMatches(weapon: WeaponProfile, target: Unit): boolean {
  return weapon.stat.surge.some((t) => target.card.tags.some((x) => x.name === t))
}

/** 지금 판단하는 쪽 (aiOptions가 정한다): damageValue의 손잡이(ptsValue)를 쪽마다 읽으려고 */
let valueSide: Side | null = null

/** 모형 1기 점수의 기준값 (유닛 카드 중앙값 근처): 이 점수인 모형 하나를 없애면 인구수 몫과 같은 무게 */
export const PTS_REF = 90

/**
 * 피해의 가치: 없앤 모형 × (인구수 몫 절반 + 점수 몫 절반) + 유닛을 끝내면 덤.
 * 점수 몫이 없으면 비싼 모형과 싼 모형을 같게 봐서 소환물·싼 유닛만 쏜다 (대상 선택 감사 2026-12-20:
 * 자동 포탑·로치링·홀로 분신·오메가 벌레를 쏘느라 비싼 유닛을 놓친 결정이 많았다).
 * 점수 0인 소환물을 끝내는 덤은 작게 (그 위협은 attackWeight의 반격 몫과 파괴 드론 몫이 따로 센다)
 */
export function damageValue(target: Unit, dmg: number): number {
  const hp = target.card.stat.hp
  const mode = aiParam(valueSide ?? (target.side === 'A' ? 'B' : 'A'), 'ptsValue')
  if (!mode) {
    const k = Math.min(target.models.length, dmg / hp)
    return k * (1 + Math.max(1, currentSupply(target)) / Math.max(1, target.models.length)) + (k >= target.models.length - 1e-6 ? 2 : 0)
  }
  // 이미 다친 모형을 끝내면 그 모형 하나를 통째로 없앤다: 남은 체력만큼만 쳐도 모형 1기 값 (체력 1 남은 밤까마귀·추적자)
  const hurt = Math.min(hp - 1e-6, Math.max(0, target.damage))
  const cash = hurt > 0 ? hurt * Math.min(1, dmg / (hp - hurt)) : 0
  const kills = Math.min(target.models.length, (dmg + cash) / hp)
  const supply = Math.max(1, currentSupply(target))
  const pts = modelPts(target)
  const base = 1 + supply / Math.max(1, target.models.length)
  const per = 0.5 * base + 0.5 * (pts / PTS_REF)
  const wipe = kills >= target.models.length - 1e-6 ? (pts > 0 || currentSupply(target) > 0 ? 2 : 0.5) : 0
  return kills * per + wipe
}

/**
 * 할 일을 다 한 시한부 유닛: 라운드 끝에 저절로 사라지고, 이번 라운드에 더 할 수 있는 것(활성화·아직 안 쓴 반응)이 없다.
 * 사용자 테스트 판 2026-12-20: 경계 사격을 이미 쓴 자동 포탑을 쏜 건 의미 없음 (반응은 라운드에 한 번, 시한부 생명이라 두면 그만)
 */
export function spentTimed(u: Unit): boolean {
  if (!timedLife(u)) return false
  if (!u.activated && !hasAbility(u, 'Structure')) return false
  return u.card.abilities.every((a) => a.kind !== 'rule' || a.type !== 'Reaction' || /REPEATABLE/.test(a.rule.en) || !!u.reactionsUsed?.includes(a.id))
}

/** 파괴 드론(좋은 하루 되세요)이 공세 단계 끝에 이 유닛에 줄 명중 5(1)의 가치. 구조물은 두 번 */
export function droneHitValue(t: Unit): number {
  const arm = parseTarget(t.card.stat.arm ?? '') ?? 7
  return damageValue(t, 5 * (1 - pAtLeast(arm))) * (hasAbility(t, 'Structure') ? 2 : 1)
}

/**
 * 추적 미사일 명중 4(2)의 가치 (방어 약화 반영). 공격이 아닌 명중이라 향상된 방어막(무기 피해 최대 1)에 막히지 않아
 * 불멸자처럼 무기로는 안 죽는 고비용 유닛에 특히 값지다 (사용자 테스트 판 2026-12-19: 밤까마귀가 불멸자 킬러)
 */
export function seekerHitValue(game: Game, t: Unit): number {
  const armT = hitsArmTarget(game, t)
  const unsaved = 4 * (armT >= 7 ? 1 : (armT - 1) / 6)
  // 보호막이 살아 있는 향상된 방어막 유닛: 우리 무기는 피해 1로 깎이니, 깎이지 않는 이 명중의 가치가 두 배
  const proof = t.shielded && hasAbility(t, 'Improved Barrier') ? 2 : 1
  return damageValue(t, 2 * unsaved) * proof
}

/**
 * 최우선 처리 대상 점수 (사용자 2026-12-25): 사람은 로스터에 '가장 마음에 드는 유닛'을 점찍고 그 유닛이 활약하게 짠다.
 * 기계적으로 보면 광물을 많이 쓴 유닛이 핵심이다. 영웅은 예외로 더 높다 (대개 팀 운영의 핵심이고, 운용하기에 따라 광물 값 이상을 한다).
 * 서포터(밤까마귀·파멸충·의무관·부패주둥이 등)도 보이는 것 이상을 해내는 역전 카드라 칠 수 있으면 친다.
 * 사람 기록의 추적 미사일 대상 일치율: 피해 가치 기준 22% → 이 점수 51% (2026-12-25)
 */
export function priorityOf(e: Unit): number {
  const pts = modelPts(e) * e.models.length
  return pts * (e.card.type === 'Hero' ? 2 : 1) * (roleOf(e.card).role === 'support' ? 1.5 : 1)
}

/** 공세 단계 끝에 이 유닛을 노리는 적 추적 미사일의 밤까마귀들 */
export const seekersOn = (game: Game, uid: string): Unit[] =>
  (game.delayed ?? []).filter((d) => d.kind === 'seekerMissile' && d.target === uid).flatMap((d) => game.units.filter((u) => u.uid === d.source && u.onField && alive(u)))

/** 이 밤까마귀가 쏴 둔 추적 미사일의 대상들 */
export const seekerTargetsOf = (game: Game, uid: string): Unit[] =>
  (game.delayed ?? []).filter((d) => d.kind === 'seekerMissile' && d.source === uid).flatMap((d) => game.units.filter((u) => u.uid === d.target && u.onField && alive(u)))

/** 이번 공세 단계 끝에 터질 파괴 드론 (이동·공세 단계에만) */
export const liveDrones = (game: Game): Unit[] =>
  game.phase === 'movement' || game.phase === 'assault' ? game.units.filter((d) => d.onField && alive(d) && hasAbility(d, 'Have a Nice Day')) : []

/**
 * 공격 가치 = 입힐 피해 가치 + 막는 반격 가치.
 * 대상이 이번 단계에 아직 활성화하지 않았으면, 먼저 쳐서 줄이는 모형 비율만큼 그 유닛이 이번 단계에 우리에게 줄 피해를 막는다
 * (예: 아직 싸우지 않은 광전사를 먼저 치면 그만큼 반격을 덜 받는다)
 */
function attackWeight(game: Game, attacker: Unit, target: Unit, w: WeaponProfile, kind: 'ranged' | 'melee', n?: number): number {
  const dmg = expectedDamage(game, attacker, target, w, kind, n)
  // 영웅 (진영 카드의 조커, 팀 운영의 핵심): 드러나 있을 때 잡을 가치를 더 친다. 혼자 떨어져 있으면 (예비대 복귀·아군 합류 전) 더.
  // 사용자 답 2026-12-22 (아르타니스를 노바 헤드샷으로 먼저 잡은 이유)
  const hero = target.card.type === 'Hero' ? (game.units.some((f) => f.side === target.side && f !== target && f.onField && alive(f) && unitDist(f, target) <= 4) ? 1.3 : 1.6) : 1
  // 시한부 한 기짜리(갑충탄 등)는 라운드 끝에 저절로 사라지니, 남기는 피해는 값이 없다: 없앨 확률 × 없앤 값만
  const timedOne = timedLife(target) && target.models.length === 1 && !hasAbility(target, 'Structure')
  const raw = (timedOne ? killChance(game, attacker, target, w, kind, n) * damageValue(target, target.card.stat.hp) : damageValue(target, dmg)) * (spentTimed(target) ? 0.1 : 1) * hero
  let v = raw
  // 터지기 전의 파괴 드론을 부수면 그 폭발(우리 유닛 3″ 안)을 막는다
  if (hasAbility(target, 'Have a Nice Day') && liveDrones(game).includes(target)) {
    const hpLeft = target.models.length * target.card.stat.hp - target.damage
    const p = Math.min(1, dmg / Math.max(1, hpLeft))
    for (const mine of game.units) if (mine.side === attacker.side && mine.onField && alive(mine) && unitDist(target, mine) <= 3) v += p * droneHitValue(mine)
  }
  // 시한부 구조물은 라운드 끝에 저절로 사라지니 부수는 값(raw) 자체도 작게. 파괴 드론 폭발을 막는 값은 그대로
  if (hasAbility(target, 'Structure')) return structureWeight(game, attacker, target, dmg, timedLife(target) ? v - 0.7 * raw : v)
  if (target.activated || v <= 0) return v
  const frac = target.models.length === 1 ? killChance(game, attacker, target, w, kind, n) : Math.min(1, dmg / Math.max(1, target.card.stat.hp) / Math.max(1, target.models.length))
  if (frac <= 0) return v
  let threat = 0
  let charge = 0
  if (game.phase === 'combat') {
    for (const mine of engagedWith(game, target))
      for (const tw of weaponsFor(target, 'Combat')) threat = Math.max(threat, damageValue(mine, expectedDamage(game, target, mine, tw, 'melee')))
  } else if (game.phase === 'assault') {
    for (const mine of game.units.filter((u) => u.side === attacker.side && u.onField && alive(u)))
      for (const tw of weaponsFor(target, 'Assault'))
        if (!rangedTargetProblem(game, target, mine, tw)) threat = Math.max(threat, damageValue(mine, expectedDamage(game, target, mine, tw, 'ranged')))
    // 돌격 위협 (사용자 2026-12-18: 사격 유닛 운용의 핵심은 차지해 들어오려는 적을 먼저 제지하는 것)
    // 아직 활성화하지 않은 근접형 적이 우리 유닛에 돌격해 붙을 확률 × 붙어서 줄 피해. 사격형이 붙들리면 사격까지 잃으니 더 크게
    const melee = weaponsFor(target, 'Combat')[0]
    if (melee && !prefersRanged(target) && !isEngaged(game, target))
      for (const mine of game.units.filter((u) => u.side === attacker.side && u.onField && alive(u))) {
        if (chargeProblem(game, target, mine)) continue
        // 실제 굴림과 같은 계산 (가장 짧게 닿는 모형, 우회로, 도약·2D6)
        const p = chargeOdds(game, target, mine).p
        if (p <= 0) continue
        const pinned = prefersRanged(mine) ? 1.5 : 1
        charge = Math.max(charge, p * damageValue(mine, expectedMeleeIfEngaged(target, mine, melee, game)) * pinned)
      }
  }
  // 돌격해 올 적은 일부만 잡아도 충격·근접 피해가 줄고 다음 사격으로 이어서 끊는다: 잡는 비율이 작아도 30%는 쳐준다
  // 한 기짜리는 없애지 못하면 돌격도 그대로 온다: 없앨 확률만큼만
  const stop = target.models.length === 1 ? frac : Math.min(1, Math.max(frac * 1.5, 0.3))
  return v + frac * threat + stop * charge * planParam(game, attacker, 'chargeThreat')
}

/**
 * 구조물(자동 포탑 등)을 칠 가치. 구조물은 활성화하지 않으니 (구조물 규칙) 막을 위협은 아직 안 쓴 반응(경계 사격) 한 번뿐이고,
 * 그 범위 안에서 활성화를 끝낼 우리 유닛이 있어야 막을 값이 있다: 지금 쏘는 유닛은 그대로, 아직 활성화하지 않은 유닛은 비켜 설 수 있으니 반.
 * 사용자 AI 평가 2026-12-21: '자동 포탑은 진짜 필요한 게 아니면 냅두기. 부숴 봤자 공격 기회만 낭비'
 */
function structureWeight(game: Game, attacker: Unit, target: Unit, dmg: number, v: number): number {
  if (v <= 0) return v
  const base = v
  const frac = Math.min(1, dmg / Math.max(1, target.card.stat.hp) / Math.max(1, target.models.length))
  if (frac <= 0) return base
  let threat = 0
  for (const mine of game.units) {
    if (mine.side !== attacker.side || !mine.onField || !alive(mine)) continue
    const now = mine.uid === attacker.uid
    if (mine.activated && !now) continue
    const hz = hazardsFor(game, mine).find((h) => h.kind === 'reaction' && h.source?.uid === target.uid)
    if (!hz || unitDist(target, mine) > hz.range + 1e-6) continue
    for (const tw of weaponsFor(target, 'Assault'))
      if (!rangedTargetProblem(game, target, mine, tw)) threat = Math.max(threat, damageValue(mine, expectedDamage(game, target, mine, tw, 'ranged')) * (now ? 1 : 0.5))
  }
  return base + frac * threat
}

/** 마커를 지키거나 빼앗는 데 이 위치가 주는 점수 */
/**
 * 공세 단계 마커 몫 (사람 수 비교 2026-12-25): 공세 단계에 마커에 올라서도 점령은 라운드 끝에 센다. 그 사이 아직 쏘지 않은 적이 쏘면 잃는다.
 * assaultMarker 배율 × (markerHold면) 버틸 몫 = 1 − 그 자리에서 받을 기대 손실 / 유닛 가치
 */
function assaultMarkerScale(game: Game, unit: Unit, models: Model[]): number {
  let k = aiParam(unit.side, 'assaultMarker')
  const hold = aiParam(unit.side, 'markerHold')
  if (hold > 0 && k > 0) {
    const worth = damageValue(unit, unit.models.length * unit.card.stat.hp)
    const lost = worth > 0 ? Math.min(1, exposure(game, unit, models, false, true, true) / worth) : 0
    k *= 1 - hold * lost
  }
  return k
}

function markerScore(game: Game, unit: Unit, models: Model[]): number {
  if (isDivide(game) && aiParam(unit.side, 'quarters')) return quarterScore(game, unit, models)
  // 마커를 점령·경합하지 못하는 유닛(공중·구조물·홀로그램 분신)은 마커를 신경 쓰지 않는다 (사용자 2026-12-19)
  if (!contestsMarkers(unit)) return 0
  let s = 0
  for (const mk of liveMarkers(game)) {
    const center = { id: -1, x: mk.x, y: mk.y }
    const near = models.some((m) => baseDist(m, unit.base, center, MARKER_BASE) <= CONTROL_RANGE)
    if (!near) continue
    const held = game.markerControl[mk.n]
    s += (held === unit.side ? 2 : 4) * planParam(game, unit, 'marker') * (aiParam(unit.side, 'markerPivot') ? pivotScale(game, unit, mk) : 1) * planScale(game, unit, mk.n)
  }
  if (s > 0 && game.phase === 'assault') s *= assaultMarkerScale(game, unit, models)
  // 유물 사냥: 이미 유물을 든 유닛은 다른 마커를 못 집으니 마커 점수는 조금만 (점령을 돕는 정도)
  if (game.config.mission.id === 'relic-hunt' && carriesRelic(game, unit.uid)) s *= 0.3
  return s + relicScore(game, unit, models)
}

/** 판마다 한 번 센 4분면 인구수 */
const quarterCache = new WeakMap<Game, ReturnType<typeof quarterTally>>()
const quartersOf = (game: Game) => {
  let q = quarterCache.get(game)
  if (!q) quarterCache.set(game, (q = quarterTally(game)))
  return q
}

/**
 * 분할 정복 자리 점수 (사용자 2026-12-21 '분할 정복에서는 미션 마커 점령을 다르게 봐야'):
 * 마커 1–4는 점령해도 승점이 없고, 점령한 유닛이 자기 4분면 인구수 +1을 받을 뿐이다. 승점은 4분면마다 앞선 쪽 1점, 마커 5 점령 2점.
 * 그래서 이 유닛이 이 자리에서 들어간 4분면의 승부(지는 → 비김 → 이김)를 얼마나 바꾸는지로 본다. 선에 걸치면 어디에도 안 센다.
 * 마커 5는 가운데라 대개 선에 걸친다: 마커 5 점수는 따로 (승점 2라 보통 마커의 1.5배).
 */
function quarterScore(game: Game, unit: Unit, models: Model[]): number {
  const k = planParam(game, unit, 'marker')
  let s = 0
  const canHold = contestsMarkers(unit) && !isBurrowed(unit)
  let bonus = 0
  if (canHold)
    for (const mk of liveMarkers(game)) {
      const center = { id: -1, x: mk.x, y: mk.y }
      if (!models.some((m) => baseDist(m, unit.base, center, MARKER_BASE) <= CONTROL_RANGE)) continue
      const c = contestWithout(game, unit.uid, mk)
      const mine = c.sup[unit.side] + controlSupply(game, unit, currentSupply(unit))
      const foe = c.sup[unit.side === 'A' ? 'B' : 'A']
      const win = mine > foe || (mine === foe && (game.markerControl[mk.n] === unit.side || c.n[unit.side === 'A' ? 'B' : 'A'] === 0))
      if (win) bonus = 1
      if (mk.n === 5) s += (game.markerControl[mk.n] === unit.side ? 3 : 6) * k * (aiParam(unit.side, 'markerPivot') ? pivotScale(game, unit, mk) : 1)
    }
  const qi = quarterOf(game.config.board, models, unit.r)
  if (qi < 0) return s
  const q = quartersOf(game)[qi]
  const foeSide: Side = unit.side === 'A' ? 'B' : 'A'
  // 지금 이 4분면에 세어져 있으면 뺀 값이 '내가 없을 때'
  const here = q.units.find((x) => x.unit.uid === unit.uid)
  const without = q.total[unit.side] - (here ? here.supply + (here.marker !== null ? 1 : 0) : 0) - q.total[foeSide]
  const add = currentSupply(unit) + bonus
  const state = (d: number) => (d > 0 ? 1 : d < 0 ? -1 : 0)
  const swing = state(without + add) - state(without)
  // 승부를 바꾸면 크게 (승점 1점 = 보통 마커 하나 뺏기와 같은 4), 이미 이기는 곳은 넉넉할수록 덜 (적이 들어와도 버티게 조금)
  if (swing > 0) s += 4 * swing * k
  else if (add > 0 && without > 0) s += Math.max(0, 1.2 - 0.3 * without) * k
  else if (add > 0 && without + add < 0) s += Math.max(0, 1 - 0.25 * -(without + add)) * k
  return s + relicScore(game, unit, models)
}

/**
 * 공세 단계 달리기로 마커 판정이 바로 우리 쪽으로 바뀌면 (지금 판에서 resolveMarkers로 본다) 가중치를 키운다.
 * 공세 단계가 라운드 끝 점령 판정 전 마지막 이동이라, 사격보다 먼저 (공세 달리기 진단 16판: 판정을 바꾸는 달리기 26번 중 7번은 사격을 골랐다)
 */
function runFlip(game: Game, unit: Unit, runs: AiOption[]): AiOption[] {
  const k = aiParam(unit.side, 'runFlip')
  // 분할 정복은 마커 1–4에 승점이 없다 (4분면 인구수로 본다: quarterScore)
  if (!k || !runs.length || !contestsMarkers(unit) || (isDivide(game) && aiParam(unit.side, 'quarters'))) return runs
  const ours = (g: Game) => resolveMarkers(g).filter((r) => r.after === unit.side).length
  const base = ours(game)
  for (const o of runs) if (o.plan.kind === 'move' && ours(placeUnit(game, unit.uid, o.plan.models)) > base) o.weight *= 1 + k * (game.phase === 'assault' ? assaultMarkerScale(game, unit, o.plan.models) : 1)
  return runs
}

/** 마커 배정 배율: 배정받은 마커는 크게, 다른 마커에 배정됐으면 그 밖의 마커는 작게 */
function planScale(game: Game, unit: Unit, n: number): number {
  if (!aiParam(unit.side, 'markerPlan')) return 1
  const to = markerPlan(game, unit.side).get(unit.uid)
  return to == null ? 1 : to === n ? 2.2 : 0.6
}

const planCache = new WeakMap<Game, Partial<Record<Side, Map<string, number>>>>()
/**
 * 쪽 전체 마커 배정 (사용자 2026-12-20 '그렇게 시행해봐': 유닛마다 따로 점수를 매기면 한 마커에 몰리거나
 * 노는 유닛이 생겨 마커 운영 감사에서 32판에 28번 놓쳤다). 판마다 한 번:
 *   마커마다 모자란 인구수 = 적 (지금 경합 중 + 이번 라운드에 닿을 수 있는 아직 안 움직인 적의 절반) − 우리 (지금 경합 중), 우리 것이 아니면 +1
 *   모자람이 작은(채울 수 있는) 마커부터, 아직 안 움직였고 교전·마커 밖이며 속도 × 2 안에 닿는 유닛을 가까운 순으로 배정.
 *   다 채울 수 없으면 그 마커는 배정하지 않는다 (헛걸음 금지). 지원형(의무관 등)은 보호 대상 곁을 지키므로 빼고, 마커에 이미 있는 유닛은 그대로 센다
 */
export function markerPlan(game: Game, side: Side): Map<string, number> {
  let bySide = planCache.get(game)
  if (!bySide) planCache.set(game, (bySide = {}))
  const hit = bySide[side]
  if (hit) return hit
  const plan = new Map<string, number>()
  bySide[side] = plan
  if (game.phase !== 'movement' && game.phase !== 'assault') return plan
  const markers = liveMarkers(game)
  const ring = (u: Unit, mk: { x: number; y: number }) => Math.max(0, Math.min(...u.models.map((m) => baseDist(m, u.base, { x: mk.x, y: mk.y }, MARKER_BASE))) - CONTROL_RANGE)
  const sup = (u: Unit) => controlSupply(game, u, currentSupply(u))
  const contesting = game.units.filter((u) => u.onField && alive(u) && contestsMarkers(u) && !isBurrowed(u))
  const onAny = (u: Unit) => markers.some((mk) => ring(u, mk) <= 1e-6)
  const reach = (u: Unit) => (game.phase === 'movement' ? 2 : 1) * (speedOf(u, game) ?? 0)
  const free = contesting.filter((u) => u.side === side && !u.activated && !onAny(u) && !isEngaged(game, u) && !immobile(u) && roleOf(u.card).role !== 'support')
  const need = markers.map((mk) => {
    let mine = 0
    let foe = 0
    for (const u of contesting) {
      const d = ring(u, mk)
      if (u.side === side) mine += d <= 1e-6 ? sup(u) : 0
      else foe += d <= 1e-6 ? sup(u) : !u.activated && !isEngaged(game, u) && d <= reach(u) ? 0.5 * sup(u) : 0
    }
    const held = game.markerControl[mk.n] === side
    return { mk, gap: foe - mine + (held ? 0 : 1) }
  })
  const used = new Set<string>()
  for (const { mk, gap } of need.filter((x) => x.gap > 0).sort((a, b) => a.gap - b.gap)) {
    const cands = free.filter((u) => !used.has(u.uid) && ring(u, mk) <= reach(u)).sort((a, b) => ring(a, mk) - ring(b, mk))
    const pick: Unit[] = []
    let got = 0
    for (const u of cands) {
      if (got >= gap) break
      pick.push(u)
      got += Math.max(sup(u), 0.5)
    }
    if (got < gap) continue
    for (const u of pick) {
      used.add(u.uid)
      plan.set(u.uid, mk.n)
    }
  }
  return plan
}

/** 이 유닛을 뺀 지금 판에서 마커를 경합하는 쪽별 인구수·유닛 수 (판마다 캐시) */
const contestCache = new WeakMap<Game, Map<string, { sup: Record<Side, number>; n: Record<Side, number> }>>()
function contestWithout(game: Game, uid: string, mk: { n: number; x: number; y: number }) {
  let byKey = contestCache.get(game)
  if (!byKey) contestCache.set(game, (byKey = new Map()))
  const key = `${mk.n}:${uid}`
  const hit = byKey.get(key)
  if (hit) return hit
  const out = { sup: { A: 0, B: 0 }, n: { A: 0, B: 0 } }
  const center = { id: -1, x: mk.x, y: mk.y }
  for (const u of game.units) {
    if (u.uid === uid || !u.onField || !alive(u) || !contestsMarkers(u) || isBurrowed(u)) continue
    if (!u.models.some((m) => baseDist(m, u.base, center, MARKER_BASE) <= CONTROL_RANGE + 1e-6)) continue
    out.sup[u.side] += controlSupply(game, u, currentSupply(u))
    out.n[u.side]++
  }
  byKey.set(key, out)
  return out
}

/**
 * 마커 자리 점수 배율 (마커 운영 감사 2026-12-20: 노는 유닛 하나만 들어왔어도 이기거나 지킬 마커를 32판에 28번 놓쳤다).
 * 판정 규칙(resolveMarkers)대로 이 유닛이 들어갈 때와 안 들어갈 때를 견준다:
 * 이 유닛이 들어가야 이기거나 지키면 크게
 */
function pivotScale(game: Game, unit: Unit, mk: { n: number; x: number; y: number }): number {
  const c = contestWithout(game, unit.uid, mk)
  const me = unit.side
  const held = game.markerControl[mk.n] ?? null
  const owner = (sup: Record<Side, number>, n: Record<Side, number>) =>
    sup.A > sup.B ? 'A' : sup.B > sup.A ? 'B' : n.A > 0 && n.B === 0 ? 'A' : n.B > 0 && n.A === 0 ? 'B' : held
  const without = owner(c.sup, c.n)
  const mine = controlSupply(game, unit, currentSupply(unit))
  const withMe = owner({ ...c.sup, [me]: c.sup[me] + mine } as Record<Side, number>, { ...c.n, [me]: c.n[me] + 1 } as Record<Side, number>)
  // 넉넉한 마커를 깎아 보기도 했지만 (0.45배) 적이 나중에 들어와서 놓친 마커가 늘었다 (32판 28 → 35): 깎지 않는다
  return withMe === me && without !== me ? 1.8 : 1
}

/**
 * 돌격으로 얻는 마커 가치 (8.7.7, 8.9.1): 닿기만 해도 붙는 가까운 자리의 마커 점수에,
 * 굴림이 길게 나와 대상 옆을 돌아 마커 쪽으로 붙을 수 있으면 그 확률만큼 더한다 (자동 배치 chargePlacementAimed와 같은 자리).
 */
function chargeMarkerGain(game: Game, unit: Unit, e: Unit, p: number): number {
  if (p <= 0 || !liveMarkers(game).length) return 0
  if (!aiParam(unit.side, 'chargeAim')) return p * markerScore(game, unit, e.models) * 0.3
  // 대상 둘레에 붙은 모형이 마커 3″ 안에 들 수 없을 만큼 먼 대상이면 계산하지 않는다 (느린 자리 탐색을 아낀다)
  const reachIn = CONTROL_RANGE + 2 * Math.max(unit.base.a, unit.base.b) + cohesionOf(unit) + 1
  if (!liveMarkers(game).some((mk) => e.models.some((m) => baseDist(m, e.base, { x: mk.x, y: mk.y }, MARKER_BASE) <= reachIn))) return 0
  const odds = chargeOdds(game, unit, e)
  // 굴림 최대 거리로 찾은 자리 (가장 짧게 닿는 자리와 같은 탐색이라 캐시를 같이 쓴다)
  const top = chargePlacementAimed(game, unit, e, odds.speed + 6 + odds.bonus)
  const base = top?.nearest ? markerScore(game, unit, top.nearest) : 0
  if (!top?.aim) return 0.6 * p * base
  const face = Math.max(1, Math.ceil(top.pose.cost - odds.speed - odds.bonus - 1e-6))
  const one = Math.max(0, (7 - face) / 6)
  const pTop = Math.min(p, odds.dice === 2 ? 1 - (1 - one) ** 2 : one)
  return 0.6 * (p * base + pTop * Math.max(0, markerScore(game, unit, top.models) - base))
}

/** 유물 사냥: 든 유닛이 자기 영향권 안으로 완전히 들어갈수록, 상대가 든 유닛에 (인구수로 이겨) 붙을수록 */
function relicScore(game: Game, unit: Unit, models: Model[]): number {
  const carried = game.config.mission.id === 'relic-hunt' ? game.mission?.carried : undefined
  if (!carried) return 0
  const carries = Object.values(carried).some((c) => c.uid === unit.uid)
  if (carries) {
    // 득점 라운드(마지막)와 그 앞 라운드에는 영향권 안이 곧 큰 승점 (사용자 답 2026-12-22: 5라운드에 유물을 든 채 내 영역 안으로)
    const late = game.round >= game.config.mission.side.length - 1 ? 1.6 : 1
    if (models.every((m) => wholeInZone(game, unit.side, m, unit.base))) return 8 * late
    const zones = zonesOf(game, unit.side).map((z) => z.map(([x, y]) => ({ x, y })))
    const d = Math.min(...models.map((m) => Math.min(...zones.map((z) => polyDist(m, z)))))
    return Math.max(0, 6 - 0.4 * d) * late
  }
  let s = 0
  for (const c of Object.values(carried)) {
    const e = game.units.find((v) => v.uid === c.uid)
    if (!e || e.side === unit.side || !e.onField || currentSupply(unit) <= currentSupply(e)) continue
    const d = Math.min(...models.map((m) => Math.min(...e.models.map((em) => baseDist(m, unit.base, em, e.base)))))
    s += d <= 1 ? 4 : Math.max(0, 2 - 0.1 * d)
  }
  return s
}

/** 유물 사냥 목적지: 든 유닛은 자기 영향권 쪽, 다른 유닛은 상대가 든 유닛 쪽 */
function relicDestinations(game: Game, unit: Unit): { x: number; y: number }[] {
  const carried = game.config.mission.id === 'relic-hunt' ? game.mission?.carried : undefined
  if (!carried) return []
  if (Object.values(carried).some((c) => c.uid === unit.uid)) {
    // 영향권 안에서 가장 가까운 자리 (꼭짓점 평균은 ㄱ자 영향권 밖에 떨어질 수 있다: 너무나도 가까운 다리 2026-12-22)
    const lead = unit.models[0]
    const { w, h } = game.config.board
    const out: { x: number; y: number }[] = []
    // 다른 모형도 함께 들어오게 경계에서 조금 안쪽 (가장자리 영향권 띠는 폭이 6″뿐이다)
    for (const z of zonesOf(game, unit.side)) {
      const poly = z.map(([x, y]) => ({ x, y }))
      for (const margin of [2, 2.5]) {
        let best: { x: number; y: number } | null = null
        let bd = Infinity
        for (let x = 0.5; x < w; x += 1)
          for (let y = 0.5; y < h; y += 1) {
            if (!pointInPoly({ x, y }, poly) || edgeDist({ x, y }, poly) < margin || !wholeInZone(game, unit.side, { ...lead, x, y }, unit.base)) continue
            const d = Math.hypot(x - lead.x, y - lead.y)
            if (d < bd) { bd = d; best = { x, y } }
          }
        if (best) out.push(best)
      }
    }
    return out
  }
  return Object.values(carried)
    .map((c) => game.units.find((v) => v.uid === c.uid))
    .filter((e): e is Unit => !!e && e.side !== unit.side && e.onField && e.models.length > 0)
    .map((e) => ({ x: e.models[0].x, y: e.models[0].y }))
}

const nearestMarker = (game: Game, m: Model): MissionMarker | undefined =>
  [...liveMarkers(game)].sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y))[0]

/** 위치 평가: 마커 + 사격 가능한 적 + 근접 유닛은 적과 가까울수록 */
/**
 * 다른 아군을 대상으로 삼아야 쓰는 능력 ('Target another Friendly Biological Unit Within 8"', 알라라크 등)의 조건.
 * 이런 유닛은 곁에 대상이 될 아군이 있어야 능력도 쓰고 (제물로) 살아남기도 한다.
 */
const partnerCache = new WeakMap<object, { tag: string | null; range: number } | null>()
export function partnerNeed(unit: Unit): { tag: string | null; range: number } | null {
  if (partnerCache.has(unit.card)) return partnerCache.get(unit.card)!
  let need: { tag: string | null; range: number } | null = null
  for (const a of unit.card.abilities) {
    if (a.kind !== 'rule' || (a.type !== 'Active' && a.type !== 'Reaction')) continue
    const m = /[Tt]arget another Friendly (?:(\w+) )?Unit Within (\d+)″?"?/.exec(a.rule.en)
    if (m && (!need || Number(m[2]) < need.range)) need = { tag: m[1] ?? null, range: Number(m[2]) }
  }
  partnerCache.set(unit.card, need)
  return need
}
const isPartner = (u: Unit, f: Unit, tag: string | null) => f.uid !== u.uid && f.side === u.side && f.onField && alive(f) && (!tag || f.card.tags.some((t) => t.name === tag))

/**
 * 호위할 영웅 (사용자 2026-12-22: 알라라크 아미는 죄다 알라라크에게 붙여서 최대한 보호하고 알라라크가 딜을 넣는다).
 * 동료를 자원으로 쓰는 영웅(partnerNeed)이 전장에 있으면 그 영웅. 지원형(파수기)은 영웅을 지킬 아군으로, 영웅의 대상이 될 아군은 그 사거리 안으로 뭉친다
 */
export function escortHero(game: Game, unit: Unit): Unit | undefined {
  if (aiParam(unit.side, 'escort') <= 0 || partnerNeed(unit)) return undefined
  return game.units.find((h) => h.uid !== unit.uid && h.side === unit.side && h.onField && alive(h) && !!partnerNeed(h))
}

/** 대상이 될 아군 곁에 있는지: 필요한 유닛은 크게, 그 대상이 되어 줄 아군은 조금 */
/** 흡수 먹이로 쓰기 좋은 정도: 모형당 체력이 낮고(값싸고) 모형이 많을수록 낮다 */
const fodderCost = (u: Unit) => (u.card.stat.hp + (u.card.stat.shld ?? 0)) / Math.max(1, u.models.length)

/**
 * 곁에 있으면 득이 되는 아군 (사용자 2026-12-18):
 * - 파멸충(흡수): 값싸고 많은 아군(저글링 등)이 4″ 안에. 반대로 그런 아군 하나는 파멸충 곁에 있으면 점수
 * - 수정탑: 칼라이의 재능(4″ 안 PE 능력 비용 -1)은 PE 능력이 있는 유닛, 혈석 구조물(8″ 안에서 보급이 줄면 카드 갱신)은 싸우는 유닛
 */
function allyAuraScore(game: Game, unit: Unit, moved: Unit): number {
  let s = 0
  const friends = game.units.filter((f) => f.side === unit.side && f.uid !== unit.uid && f.onField && alive(f))
  const fodders = friends.filter((f) => f.models.length >= 3 && !hasAbility(f, 'Structure'))
  if (hasAbility(unit, 'Consume') && fodders.length) {
    const best = Math.min(...fodders.map(fodderCost))
    s += fodders.some((f) => fodderCost(f) <= best + 1e-6 && unitDist(moved, f) <= 4) ? 1.2 : fodders.some((f) => unitDist(moved, f) <= 4) ? 0.6 : -0.6
  }
  if (unit.models.length >= 3) {
    const defilers = friends.filter((f) => hasAbility(f, 'Consume'))
    const others = [...fodders.filter((f) => f.uid !== unit.uid), unit]
    if (defilers.length && fodderCost(unit) <= Math.min(...others.map(fodderCost)) + 1e-6 && defilers.some((d) => unitDist(moved, d) <= 4)) s += 0.5
  }
  // 암흑 구름 (사용자 2026-12-18: 파멸충은 암흑 구름·역병을 쓰라고 있는 유닛): 파멸충과 아군이 같은 토큰 4″ 안에 있어야 반응으로 회피를 준다
  for (const t of game.tokens ?? []) {
    if (t.kind !== 'darkSwarm' || t.side !== unit.side) continue
    const owner = game.units.find((x) => x.uid === t.owner)
    if (!owner || !owner.onField || !alive(owner)) continue
    const near = moved.models.some((m) => Math.hypot(m.x - t.x, m.y - t.y) - moved.r - 0.6 <= 4)
    if (!near) continue
    if (owner.uid === unit.uid) s += 0.8
    else if (!isFlying(unit) && tokenDist(owner, t) <= 4 + 1e-6) {
      // 사격 위협 속에서 다가가는 근접 유닛: 엄폐 대신 구름의 회피를 받는다 (사용자 2026-12-18)
      const shot = !prefersRanged(unit) && game.units.some((e) => e.side !== unit.side && e.onField && alive(e) && weaponsFor(e, 'Assault').some((w) => typeof w.stat.rng === 'number' && unitDist(moved, e) <= w.stat.rng))
      s += shot ? 1.2 : 0.5
    }
  }
  const peUser = unit.card.abilities.some((a) => a.kind === 'rule' && typeof a.cost === 'number' && a.cost > 0)
  for (const p of friends) {
    if (hasAbility(p, 'Khalai Ingenuity') && peUser && unitDist(moved, p) <= 4) s += 0.5
    if (hasAbility(p, 'Bloodshard Monument') && !hasAbility(unit, 'Structure') && unitDist(moved, p) <= 8) s += 0.4
  }
  return s
}

function partnerScore(game: Game, unit: Unit, moved: Unit): number {
  let s = allyAuraScore(game, unit, moved)
  const need = partnerNeed(unit)
  // 아군을 자원으로 쓰는 유닛(알라라크): 동료가 곧 자원이자 체력 (사용자 2026-12-18) — 떨어지면 거리만큼 크게 깎는다
  if (need) {
    const mates = game.units.filter((f) => isPartner(unit, f, need.tag))
    const d = mates.length ? Math.min(...mates.map((f) => unitDist(moved, f))) : Infinity
    if (d <= need.range) s += 1.5 * aiParam(unit.side, 'partner')
    else if (mates.length) s -= (4 + 0.5 * (d - need.range)) * aiParam(unit.side, 'partner')
  }
  for (const h of game.units) {
    if (h.uid === unit.uid || h.side !== unit.side || !h.onField || !alive(h)) continue
    const n = partnerNeed(h)
    if (!n || !isPartner(h, unit, n.tag)) continue
    // 호위: 영웅의 제물·능력 대상이 되어 주려면 그 사거리 안. 떨어질수록 깎는다 (영웅이 혼자 남으면 제물이 없어 쉽게 죽는다)
    const d = unitDist(moved, h)
    const k = aiParam(unit.side, 'escort')
    if (d <= n.range) s += 0.3 + 0.6 * k
    else s -= k * Math.min(3, 0.6 + 0.15 * (d - n.range))
  }
  // 콤보 짝 곁 (combos.ts): 강화해 줄 아군 곁, 약화를 걸 적이 아군 사격에 닿는 자리
  const k = aiParam(unit.side, 'comboPos')
  if (k > 0 && roleOf(unit.card).role !== 'support' && !need) s += k * comboPosScore(game, unit, moved, (f) => firepower(f, 'Assault'))
  return s
}

/**
 * 사거리·시야 없이 맞는 자리 (이번 라운드에 놓인 적 담즙 폭탄 3″ 안), 화염 벽: 들어가면 깎는다.
 * 깎는 만큼이 마커 점수(2~4)보다 작아서, 꼭 필요한 마커면 그래도 들어간다.
 */
/**
 * 적 갑충탄이 다음 돌격으로 닿을 확률 × 터질 때 받을 피해 (사용자 2026-12-28: 회피 3+라 쏴서 떨구기 어려우니 적극적으로 피한다).
 * 이동 단계: 아직 활성화하지 않은 갑충탄은 한 번 더 움직이고(속도), 공세 단계에 돌격(속도 + D6).
 * 공세 단계: 아직 활성화하지 않은 갑충탄만 (속도 + D6). 부모가 공성 측량(PE 1)을 쓸 수 있으면 5″ 더.
 * 교전 범위 1″까지 붙으면 터진다고 본다. aiParam 'dodgeScarab' (0 = 끔)
 */
export function scarabDanger(game: Game, unit: Unit, models: Model[]): number {
  const k = aiParam(unit.side, 'dodgeScarab')
  if (!(k > 0) || !hasTag(unit, 'Ground') || (game.phase !== 'movement' && game.phase !== 'assault')) return 0
  let s = 0
  const moved: Unit = { ...unit, models, onField: true }
  for (const sc of game.units) {
    if (sc.side === unit.side || !sc.onField || !alive(sc) || !SCARAB_IDS.includes(sc.card.id)) continue
    if (game.phase === 'assault' && sc.activated) continue
    const w = weaponsFor(sc, 'Combat')[0]
    if (!w) continue
    const spd = speedOf(sc, game)
    const parent = summonParent(game, sc)
    const tri =
      parent && alive(parent) && hasAbility(parent, 'Siege Triangulation') && !(parent.activesUsed ?? []).includes('Siege Triangulation') && !(game.phase === 'assault' && parent.activated) && resourcesReady(game, sc.side) >= 1 ? 5 : 0
    const extra = game.phase === 'movement' && !sc.activated ? spd : 0
    const face = Math.max(1, Math.ceil(unitDist(sc, moved) - extra - spd - tri - 1 - 1e-6))
    const p = Math.max(0, (7 - face) / 6)
    if (p <= 0) continue
    s += k * p * (1.5 * damageValue(moved, expectedMeleeIfEngaged(sc, moved, w, game)) + 0.5)
  }
  return s
}

function dangerZones(game: Game, unit: Unit, models: Model[]): number {
  let s = 0
  // 파괴 드론 3″ 안 (누가 놓았든, 공중 유닛도): 공세 단계 끝에 명중 5(1). 받을 피해 가치보다 조금 더 깎는다
  for (const d of liveDrones(game)) {
    const c = d.models[0]
    if (models.some((m) => Math.hypot(m.x - c.x, m.y - c.y) - unit.r - d.r <= 3)) s += 1.5 * droneHitValue(unit) + 0.8
  }
  // 적 부식성 담즙 토큰 1″(2″) 안: 공세 단계 끝에 명중 5(1). 사람처럼 비켜선다 (그래서 담즙은 이미 움직인 적에게 놓는다)
  if (game.phase === 'movement' || game.phase === 'assault')
    for (const t of game.tokens ?? []) {
      if (t.kind !== 'corrosiveBile' || t.side === unit.side) continue
      if (models.some((m) => Math.hypot(m.x - t.x, m.y - t.y) - unit.r <= (t.aoe ?? 1))) s += 1.5 * droneHitValue(unit) / (hasAbility(unit, 'Structure') ? 2 : 1) + 0.5
    }
  // 적 추적 미사일이 나를 노리면 공세 단계 끝에 그 밤까마귀 8″ 밖에 있어야 피한다 (정지 상태면 어차피 맞는다)
  if (game.phase === 'movement' || game.phase === 'assault') {
    const moved: Unit = { ...unit, models, onField: true }
    for (const r of seekersOn(game, unit.uid)) if (r.side !== unit.side && unitDist(moved, r) <= 8) s += 0.9 * seekerHitValue(game, unit)
  }
  if (isFlying(unit)) return s
  s += scarabDanger(game, unit, models)
  for (const t of game.tokens ?? []) {
    if (t.kind !== 'bileBomb' || t.side === unit.side || t.round !== game.round) continue
    const owner = game.units.find((x) => x.uid === t.owner)
    if (!owner || !alive(owner) || (game.phase !== 'movement' && owner.activated)) continue
    if (models.some((m) => Math.hypot(m.x - t.x, m.y - t.y) - unit.r <= 3)) s += 1.5
  }
  // 화염 벽 (누가 놓았든): 지나가거나 1″ 안에 끝나면 명중 5(1). 받을 피해 가치만큼 깎아, 꼭 필요한 마커가 아니면 돌아간다
  const from = unit.models[0]
  for (const t of game.tokens ?? []) {
    if (t.kind !== 'fireWall' || !from || !unit.onField) continue
    const near = models.some((m) => fireWallDist(m, unit.base, t) <= 1)
    if (near || segTokenDist(t, from, models[0]) < unit.r) s += damageValue(unit, 5 * (1 - pAtLeast(parseTarget(unit.card.stat.arm) ?? 7))) + 0.5
  }
  // 역장 방벽 2″ 안: 이번 라운드에 사이오닉 번개를 아직 안 친 태사다르가 있으면 피해 1 (아군·적 모두 피한다)
  for (const t of game.tokens ?? []) {
    if (t.kind !== 'forceField') continue
    const owner = game.units.find((x) => x.uid === t.owner)
    if (!owner || !alive(owner) || !owner.onField || !hasAbility(owner, 'Psi Lightning') || owner.activesUsed?.includes('Psi Lightning') || (game.phase === 'assault' && owner.activated)) continue
    if (models.some((m) => tokenEdgeDist(t, m) - unit.r <= 2)) { s += 1.5; break }
  }
  return s
}

/**
 * 이 자리에서 다음 행동으로 기대되는 공격 가치: 사거리 안 사격 (공세 단계 무기) 또는 돌격해서 근접 (닿을 확률 × 기대 피해).
 * 배치·질주 능력의 가치 = 옮긴 뒤 이 값이 늘어난 만큼 (사용자 2026-12-17: '거리를 단축해야 할 때' 쓰는 능력)
 */
function attackOpportunity(game: Game, unit: Unit, models: Model[]): number {
  const moved: Unit = { ...unit, models, onField: true }
  const foes = enemiesOf(game, unit.side)
  let best = 0
  for (const w of weaponsFor(unit, 'Assault'))
    for (const e of foes) {
      if (w.stat.rng === 'E' || modelsInRange(moved, e, w, game) === 0) continue
      best = Math.max(best, damageValue(e, expectedDamage(game, moved, e, w, 'ranged')))
    }
  const melee = weaponsFor(unit, 'Combat')[0]
  if (melee && !prefersRanged(unit) && hasTag(unit, 'Ground'))
    for (const e of foes) {
      if (!hasTag(e, 'Ground')) continue
      const gap = unitDist(moved, e)
      const p = pAtLeast(Math.ceil(gap - speedOf(unit, game)))
      if (p > 0) best = Math.max(best, p * damageValue(e, expectedMeleeIfEngaged(unit, e, melee, game)))
    }
  return best
}

/** 배치(range) 후보 자리 중 공격 가치가 가장 크게 늘어나는 곳 */
function bestPlace(game: Game, unit: Unit, range: number): { at: { x: number; y: number }; gain: number } | null {
  const now = attackOpportunity(game, unit, unit.models)
  const risk = exposure(game, unit, unit.models)
  const lead = unit.models[0]
  const want: { x: number; y: number }[] = []
  const reach = Math.max(0, ...weaponsFor(unit, 'Assault').filter((w) => w.stat.rng !== 'E').map(maxRange))
  for (const e of enemiesOf(game, unit.side)) {
    const c = e.models[0]
    const d = Math.hypot(c.x - lead.x, c.y - lead.y)
    if (d < 0.01) continue
    for (const keep of [reach - 1, 3.5, 6]) {
      if (keep <= 0) continue
      const k = Math.max(0, d - keep)
      want.push({ x: lead.x + ((c.x - lead.x) / d) * k, y: lead.y + ((c.y - lead.y) / d) * k })
    }
  }
  let best: { at: { x: number; y: number }; gain: number } | null = null
  for (const p of want) {
    const models = placeTo(game, unit.uid, p.x, p.y, range)
    if (!models) continue
    // 쏠 수 있게 되는 만큼 + 덜 노출되는 만큼(절반) + 마커
    const gain = attackOpportunity(game, unit, models) - now + 0.5 * (risk - exposure(game, unit, models)) + 0.3 * (markerScore(game, unit, models) - markerScore(game, unit, unit.models))
    if (!best || gain > best.gain) best = { at: { x: models[0].x, y: models[0].y }, gain }
  }
  return best
}

/**
 * 게임당 1회, 행동 대신 하는 먼 배치 (레이너 특공대 '탑승 준비 됐나요?' 배치(12)). 사용자 2026-12-19: 이미 싸우는 유닛도
 * 12″ 순간 이동으로 빼내는 조커 카드라, 포지셔닝이 승패를 가르는 순간에 써야 한다.
 * 한 번뿐이니 보통 이동(교전 중이면 제자리)으로 얻을 가장 나은 자리보다 확실히 나을 때만 쓴다.
 * 자리 값 = 위치 점수(마커·사거리·역할) + 공격 기회 − 노출의 절반 (마지막 라운드는 마커를 두 배). 교전 중이면 원거리 무기는 쏠 수 없다고 본다.
 * 아낄 문턱은 남은 라운드가 적을수록 낮아진다. 끝에서 두 번째 라운드(보통 4라운드)부터는 사소한 목적으로도 쓰고, 마지막 라운드에는 조금만 나아도 쓴다.
 */
export function onceLeap(game: Game, unit: Unit, range: number): { at: { x: number; y: number }; margin: number; bar: number } | null {
  if (!unit.onField || immobile(unit)) return null
  const engaged = isEngaged(game, unit)
  // 마지막 라운드에는 마커가 곧 승점이라 마커 점수를 한 번 더 쳐준다
  const last = game.round >= game.config.mission.side.length
  const spot = (models: Model[]) => positionScore(game, unit, models) + (last ? markerScore(game, unit, models) : 0) + attackOpportunity(game, unit, models) - 0.5 * exposure(game, unit, models)
  // 지금 자리에 남을 때: 교전 중이면 근접 공격만 (쏠 수 없다), 아니면 보통 이동 중 가장 나은 자리
  let alt: number
  if (engaged) {
    const melee = weaponsFor(unit, 'Combat')[0]
    const hit = melee ? Math.max(0, ...engagedWith(game, unit).map((e) => damageValue(e, expectedMeleeIfEngaged(unit, e, melee, game)))) : 0
    alt = positionScore(game, unit, unit.models) + (last ? markerScore(game, unit, unit.models) : 0) + hit - 0.5 * exposure(game, unit, unit.models)
  } else {
    alt = spot(unit.models)
    if (game.phase === 'movement') for (const m of moveOptions(game, unit, 'move')) if (m.plan.kind === 'move') alt = Math.max(alt, spot(m.plan.models))
  }
  const lead = unit.models[0]
  const want: { x: number; y: number }[] = contestsMarkers(unit) ? [...liveMarkers(game).map((m) => ({ x: m.x, y: m.y })), ...relicDestinations(game, unit)] : []
  const reach = Math.max(0, ...weaponsFor(unit, 'Assault').filter((w) => w.stat.rng !== 'E').map(maxRange))
  for (const e of enemiesOf(game, unit.side)) {
    const c = e.models[0]
    const d = Math.hypot(c.x - lead.x, c.y - lead.y)
    if (d < 0.01) continue
    for (const keep of [reach - 1, 2, 6]) {
      if (keep <= 0) continue
      want.push({ x: c.x - ((c.x - lead.x) / d) * keep, y: c.y - ((c.y - lead.y) / d) * keep })
    }
  }
  for (let i = 0; i < 8; i++) want.push({ x: lead.x + Math.cos((i / 4) * Math.PI) * range, y: lead.y + Math.sin((i / 4) * Math.PI) * range })
  let best: { at: { x: number; y: number }; v: number } | null = null
  for (const p of want) {
    const models = placeTo(game, unit.uid, p.x, p.y, range)
    if (!models) continue
    const v = spot(models)
    if (!best || v > best.v) best = { at: { x: models[0].x, y: models[0].y }, v }
  }
  if (!best) return null
  const left = Math.max(0, game.config.mission.side.length - game.round)
  // 원거리 유닛이 근접전에 묶였을 때가 이 카드가 가장 빛나는 때라 문턱을 낮춘다
  // 끝까지 안 쓰면 낭비 (사용자 2026-12-20): 끝에서 두 번째 라운드부터는 사소한 이득에도, 마지막 라운드에는 조금이라도 나으면 쓴다
  const base = left >= 2 ? 1.5 + 1.2 * left : left === 1 ? 0.4 : 0
  const bar = (engaged && prefersRanged(unit) ? 0.6 : 1) * base
  return { at: best.at, margin: best.v - alt, bar }
}

/**
 * 이 자리에서 아직 행동할 적에게 받을 기대 손실 (사격 + 돌격 근접, 손실 가치 단위).
 * 치고 빠지기(사용자 2026-12-17: 돌격 모드 노바는 쏜 뒤 벽 뒤로 숨는다)와 배치 능력의 안전 가치에 쓴다.
 */
export function exposure(game: Game, unit: Unit, models: Model[], still = false, share = false, fresh = false): number {
  return timed('노출 계산', () => exposureImpl(game, unit, models, still, share, fresh))
}
/** fresh: 이번 단계에 아직 활성화하지 않은 적만 (공세 단계에 질주로 들어간 자리를 그 단계 안에 쏠 수 있는 적) */
function exposureImpl(game: Game, unit: Unit, models: Model[], still = false, share = false, fresh = false): number {
  const moved: Unit = { ...unit, models, onField: true }
  const g: Game = { ...game, units: game.units.map((u) => (u.uid === unit.uid ? moved : u)) }
  let dmg = 0
  for (const e of enemiesOf(g, unit.side)) {
    // still: 이번 단계에 더 움직이지 못하는 적만 (이미 활성화했거나 움직이지 못하는 유닛)
    if (still && !e.activated && !immobile(e)) continue
    if (fresh && e.activated) continue
    let best = 0
    for (const w of weaponsFor(e, 'Assault')) {
      if (w.stat.rng === 'E' || rangedTargetProblem(g, e, moved, w)) continue
      best = Math.max(best, expectedDamage(g, e, moved, w, 'ranged'))
    }
    const melee = weaponsFor(e, 'Combat')[0]
    if (melee && hasTag(e, 'Ground') && hasTag(moved, 'Ground')) {
      const p = pAtLeast(Math.ceil(unitDist(e, moved) - speedOf(e, g)))
      if (p > 0) best = Math.max(best, p * expectedMeleeIfEngaged(e, moved, melee, g))
    }
    // share: 적은 한 번에 하나만 쏜다. 지금 노릴 수 있는 다른 아군이 있으면 이 유닛이 받을 몫은 그만큼 나뉜다
    if (share && best > 0) {
      const others = g.units.filter((f) => f.side === unit.side && f.uid !== unit.uid && f.onField && alive(f) && weaponsFor(e, 'Assault').some((w) => w.stat.rng !== 'E' && !rangedTargetProblem(g, e, f, w))).length
      best /= 1 + others
    }
    dmg += best
  }
  return damageValue(moved, dmg)
}

/**
 * 행동을 마친 뒤 쓸 배치 능력 (2.7.1: 활성 능력은 행동 직후에도 쓴다). 쏜 뒤 덜 노출되는 자리로 빠진다.
 * 가치 = 줄어든 노출 + 위치 점수 차이 × 0.3. 이득이 작으면 쓰지 않는다
 */
export function aiAfterAction(game: Game, uid: string): ActiveOption | null {
  const unit = game.units.find((u) => u.uid === uid)
  if (!unit || !unit.onField || !alive(unit)) return null
  let best: { o: ActiveOption; gain: number } | null = null
  for (const raw of timed('능력 후보', () => activeOptions(game, uid, true))) {
    if (!raw.place || raw.place.toward || raw.place.unit !== uid || raw.weight <= 0) continue
    // 다른 유닛 몫으로 맡겨 둔 카드는 빠지는 데 쓰지 않는다 (cardPlan.ts)
    if (raw.card && claimScale(game, raw) < 1) continue
    // 아군에게 피해를 주고 쓰는 능력(알라라크 군주의 분노: 동료 피해 2)은 그만한 값이 있을 때만 (사용자 2026-12-22: 동료는 알라라크의 제물·방패)
    const ally = raw.target ? game.units.find((x) => x.uid === raw.target && x.side === unit.side) : undefined
    const lead = unit.models[0]
    // 이동 단계에는 아직 활성화하지 않은 적이 공세 단계 전에 움직여 다시 겨눌 수 있다: 몇 인치 비켜서도 그 적에게서는 숨지 못하니
    // 이미 움직인(움직일 수 없는) 적에게서 덜 노출되는 만큼만 센다 (사용자 AI 평가 2026-12-22: 전개 직후 '위상'은 의미 없이 카드만 씀)
    const still = game.phase === 'movement'
    const now = exposure(game, unit, unit.models, still, true)
    if (now < 0.2) continue
    const here = positionScore(game, unit, unit.models)
    // 카드·자원을 쓰는 배치는 그만큼 확실한 이득이 있을 때만 (그 카드로 다른 데 쓸 수 있었다)
    const bar = raw.card || raw.cost > 0 || ally ? 1.2 : 0.3
    for (let i = 0; i < 16; i++) {
      const a = (i / 8) * Math.PI
      const d = i % 2 ? raw.place.range : raw.place.range / 2
      const models = timed('빠질 자리', () => placeTo(game, uid, lead.x + Math.cos(a) * d, lead.y + Math.sin(a) * d, raw.place!.range))
      if (!models) continue
      const gain = now - timed('빠질 자리 노출', () => exposure(game, unit, models, still, true)) + 0.3 * timed('빠질 자리 점수', () => positionScore(game, unit, models) - here) - (bar - 0.3)
      if (!best || gain > best.gain) best = { o: { ...raw, place: { ...raw.place, at: { x: models[0].x, y: models[0].y } } }, gain }
    }
  }
  if (!best || best.gain < 0.3) return afterActAbility(game, unit)
  const pay = best.o.cost > 0 && !best.o.payWith ? aiPayWith(game, unit.side, best.o.cost, best.o.card) : undefined
  return pay ? { ...best.o, payWith: pay } : best.o
}

/**
 * 전개(행동) 직후 갑충탄 (10.2: 활성 능력은 행동 직후에도 쓴다). 전엔 다음 라운드로 미뤄 리버가 한 라운드 내내 맞기만 했다.
 * 아케이드 리버(사용자 2026-12-27)의 첫 단계: 닿을 만한 적이 있을 때만 (돌격 확률 문턱 그대로), 초소형 공장은 그다음 갑충탄으로 이어진다
 */
function afterActScarab(game: Game, unit: Unit): ActiveOption | null {
  if (!aiParam(unit.side, 'arcade') || !SCARAB_IDS.some((id) => hasAbility(unit, id))) return null
  const bar = 0.6 + 1.6 * scarabBar(unit.side) - 1e-6
  const opts = activeOptions(game, unit.uid, true).filter((o) => (SCARAB_IDS.includes(o.ability.id) || o.ability.id === 'Microfactory') && o.weight >= bar)
  if (!opts.length) return null
  const o = opts.sort((a, b) => b.weight - a.weight)[0]
  const pay = o.cost > 0 && !o.payWith ? aiPayWith(game, unit.side, o.cost, o.card) : undefined
  if (o.cost > 0 && !pay && resourcesReady(game, unit.side) < o.cost) return null
  return pay ? { ...o, payWith: pay } : o
}

/** 행동 뒤에 쓰는 게 나은 능력 (잠복: 움직인 뒤 숨기, 점막 종양: 움직인 자리에서 퍼뜨리기) */
export const AFTER_ACT = new Set(['Burrow', 'Spawn Creep Tumor'])

/** 행동을 마친 뒤 잠복·점막 종양: 쓸 만할 때만 (잠복은 위협받을 때, 점막은 새로 덮는 넓이가 있을 때) */
function afterActAbility(game: Game, unit: Unit): ActiveOption | null {
  const sc = afterActScarab(game, unit)
  if (sc) return sc
  if (!aiParam(unit.side, 'afterAct') || isBurrowed(unit)) return null
  const opts = activeOptions(game, unit.uid, true).filter((o) => AFTER_ACT.has(o.ability.id) && o.weight >= (o.ability.id === 'Burrow' ? 1 : 0.5))
  if (!opts.length) return null
  const o = opts.sort((a, b) => b.weight - a.weight)[0]
  if (o.card && claimScale(game, o) < 1) return null
  const pay = o.cost > 0 && !o.payWith ? aiPayWith(game, unit.side, o.cost, o.card) : undefined
  if (o.cost > 0 && !pay && resourcesReady(game, unit.side) < o.cost) return null
  return pay ? { ...o, payWith: pay } : o
}

/**
 * 역할별 자리 (사용자 2026-12-17: 의무관은 유닛 뒤에 숨겨 보호, 역할에 따라 위치를 달리).
 * 지원형: 보호할 아군(가장 가까운 지원형 아닌 아군) 지원 사거리 안, 그리고 적에게서 그 아군보다 뒤.
 * 탱커: 아군 중 적에게 가장 가까운 자리. 포격형: 적이 사거리 안이되 6″ 넘게 떨어진 자리.
 */
/** 역할 자리 점수 배율 손잡이 (야간 학습이 역할마다 따로 조절) */
const ROLE_KNOB = { support: 'supportPos', tank: 'tankPos', skirmisher: 'skirmPos', artillery: 'artilleryPos' } as const

function roleScore(game: Game, unit: Unit, moved: Unit): number {
  const { role } = roleOf(unit.card)
  if (role === 'line') return 0
  return roleScoreRaw(game, unit, moved) * aiParam(unit.side, ROLE_KNOB[role])
}

function roleScoreRaw(game: Game, unit: Unit, moved: Unit): number {
  const { role, range, tag } = roleOf(unit.card)
  if (role === 'line') return 0
  const foes = enemiesOf(game, unit.side)
  if (!foes.length) return 0
  const nearFoe = (u: Unit) => Math.min(...foes.map((e) => unitDist(u, e)))
  const mine = nearFoe(moved)
  const allies = game.units.filter((f) => f.side === unit.side && f.uid !== unit.uid && f.onField && alive(f) && roleOf(f.card).role !== 'support')
  if (role === 'support') {
    // 지킬 아군: 지원 능력이 닿는 종류(의무관은 생체)만. 없으면 마커라도 (사용자 2026-12-17: 그런 특수한 때가 아니면 늘 생체 아군 곁)
    const wards = allies.filter((f) => !tag || f.card.tags.some((t) => t.name === tag))
    if (!wards.length) return mine < 8 ? -1 : 0
    // 호위할 영웅(알라라크)이 있으면 그 영웅을 지킨다 (수호 방패·회복 4″)
    // 전개할 때는 영웅까지 한 번에 못 닿으니 가까운 아군 기준으로 들어오고 (escortDeploy가 먼저 내보낸다), 그다음부터 영웅 곁으로
    const hero = unit.onField ? escortHero(game, unit) : undefined
    const ward = hero && wards.includes(hero) ? hero : [...wards].sort((a, b) => unitDist(moved, a) - unitDist(moved, b))[0]
    const near = unitDist(moved, ward) <= range
    // 곁에 없으면 크게 깎고, 혼자 마커를 잡으러 가지 않게 마커 점수도 거의 지운다
    let s = near ? 1.5 : -2.5 - 0.8 * markerScore(game, unit, moved.models)
    // 보호할 아군보다 적에게 가까우면 깎고, 뒤에 있으면 조금 더 쳐준다
    const lead = nearFoe(ward) - mine
    s += lead > 0 ? -Math.min(2, lead * 0.5) : Math.min(0.6, -lead * 0.2)
    // 위험: 이 자리에서 받을 기대 손실. 지킬 아군이 내 몸값보다 귀할수록 위험을 더 감수한다
    const worth = (u: Unit) => damageValue(u, u.models.length * u.card.stat.hp)
    const ratio = Math.min(1.5, Math.max(0.3, worth(unit) / Math.max(0.1, worth(ward))))
    s -= Math.min(3, exposure(game, unit, moved.models) * ratio) * planParam(game, unit, 'exposure')
    return s
  }
  if (role === 'tank') return allies.length && mine <= Math.min(...allies.map(nearFoe)) + 1 ? 0.6 : 0
  // 물렁한 사격형: 사거리 안에 적이 있으면 좋고, 이 자리에서 받을 기대 손실만큼 깎는다 (거리 조절)
  if (role === 'skirmisher') return ((mine <= range ? 0.6 : 0) - Math.min(3, exposure(game, unit, moved.models)) * planParam(game, unit, 'exposure')) * (creepDuty(game, unit) ? 0.3 : 1)
  // 포격형
  return mine <= range && mine > 6 ? 0.6 : mine <= 6 ? -0.4 : 0
}

/**
 * 점막 (사용자 2026-12-17: 점막은 최대한 넓게 퍼뜨리고 그 이점을 최대한 얻는다).
 * 점막 종양을 놓을 수 있는 유닛(여왕)은 새로 덮을 넓이가 큰 자리(점막 끝, 싸울 곳 쪽)로, 다른 저그 지상 유닛은 점막 위로.
 */
function creepScore(game: Game, unit: Unit, models: Model[]): number {
  if (!isZerg(unit) || isFlying(unit)) return 0
  let s = models.some((m) => creepAt(game, m)) ? 0.4 : 0
  if (spreadsCreep(unit)) {
    // 여왕 (사용자 2026-12-18): 받치는 전열이 점막 밖이면 그 곁으로 가 점막부터 대 주고, 다 점막 위면 견제형으로 싸운다
    const need = uncreepedAllies(game, unit.side, models[0], 9, unit.uid).length
    s += need ? Math.min(2.4, 0.8 * need) + Math.min(1.5, creepGain(game, unit.side, models[0]) / 80) : 0.3 * Math.min(1.5, creepGain(game, unit.side, models[0]) / 80)
  }
  return s
}

const spreadsCreep = (unit: Unit) => unit.card.abilities.some((a) => a.kind === 'rule' && a.id === 'Spawn Creep Tumor') && !unit.activesUsed?.includes('Spawn Creep Tumor')

/** 점막을 퍼뜨리는 유닛 근처(12″)에 점막 밖 아군 전열이 있다: 견제보다 점막이 먼저 */
function creepDuty(game: Game, unit: Unit): boolean {
  return isZerg(unit) && spreadsCreep(unit) && unit.onField && uncreepedAllies(game, unit.side, unit.models[0], 12, unit.uid).length > 0
}

const nearMarker = (u: Unit, mk: MissionMarker, slack = 0) => u.models.some((m) => baseDist(m, u.base, { x: mk.x, y: mk.y }, MARKER_BASE) <= CONTROL_RANGE + slack + 1e-6)

/** 탱커형 유닛이 서 있는, 아직 우리 것이 아니거나 적도 붙어 다투는 마커 (교전으로 사격을 피할 자리) */
export function pinMarker(game: Game, unit: Unit): MissionMarker | undefined {
  if (!unit.onField || roleOf(unit.card).role !== 'tank' || isEngaged(game, unit)) return undefined
  const foes = enemiesOf(game, unit.side)
  return liveMarkers(game).find((mk) => nearMarker(unit, mk) && (game.markerControl[mk.n] !== unit.side || foes.some((e) => nearMarker(e, mk))))
}

/**
 * 공세 단계 이동·질주 위험 (사람이 이긴 판 49개 분석 2026-12-25): AI가 질주한 유닛의 41%가 그 라운드에 맞았다 (사람은 5%).
 * 노출 감점은 지원형·견제형에만 있었다. 전열·탱커형도 공세 단계에는 그 자리에서 아직 활성화하지 않은 적에게 받을 기대 손실만큼 깎는다.
 * 지금 자리와의 차이로 쓰이므로 (moveOptions), 이미 맞을 자리에 있으면 더 깊이 들어가는 몫만 깎인다. 탱커형은 맞아 주는 역할이라 절반
 */
function dashRisk(game: Game, unit: Unit, models: Model[]): number {
  const k = aiParam(unit.side, 'dashRisk')
  if (!k || game.phase !== 'assault') return 0
  const { role } = roleOf(unit.card)
  if (role !== 'line' && role !== 'tank') return 0
  return Math.min(3, exposure(game, unit, models, false, true, true)) * k * (role === 'tank' ? 0.5 : 1)
}

function positionScore(game: Game, unit: Unit, models: Model[]): number {
  return timed('자리 점수', () => positionScoreImpl(game, unit, models))
}
function positionScoreImpl(game: Game, unit: Unit, models: Model[]): number {
  const moved = { ...unit, models, onField: true }
  const enemies = enemiesOf(game, unit.side)
  let s = markerScore(game, unit, models) + partnerScore(game, unit, moved) - dangerZones(game, unit, models) + creepScore(game, unit, models) + roleScore(game, unit, moved)
  s -= dashRisk(game, unit, models)
  const ranged = weaponsFor(unit, 'Assault')
  if (ranged.length) {
    // 공세 단계 달리기 (사용자 2026-12-21): 사거리에 두는 건 다음 라운드 이동 단계로도 되므로, 지금 자리에서 한 번 이동으로 닿지 않는 적만 센다
    const late = game.phase === 'assault' && aiParam(unit.side, 'runRange') > 0
    const reach = late ? speedOf(unit, game) : 0
    const best = Math.max(0, ...enemies.map((e) => Math.max(...ranged.map((w) => (modelsInRange(moved, e, w, game) > 0 && (!late || unitDist(unit, e) > maxRange(w) + reach) ? 3 * planParam(game, unit, 'rangedPos') : 0)))))
    s += best
    // 이 적을 노리고 쓴 강화(혈석 점멸 등, vs)가 있으면 그 적을 쏠 수 있는 자리에 머문다 (사용자 AI 평가 2026-12-22: 점멸로 다가간 뒤 도로 물러남)
    for (const b of unit.boosts ?? []) {
      const e = b.vs ? enemies.find((x) => x.uid === b.vs) : undefined
      if (e && ranged.some((w) => modelsInRange(moved, e, w, game) > 0)) s += 2.5
    }
  }
  if (weaponsFor(unit, 'Combat').length && enemies.length) {
    const d = Math.min(...enemies.map((e) => unitDist(moved, e)))
    // 근접형은 적에게 다가가고, 원거리형은 적 근접 사거리(약 3″) 안으로 들어가지 않으려 한다
    if (!prefersRanged(unit)) s += Math.max(0, 3 - d / 4) * planParam(game, unit, 'meleePos')
    else if (d < 3) s -= (3 - d) * 0.7
  }
  // 추적 미사일을 쏴 둔 밤까마귀는 공세 단계 끝까지 대상 8″ 안에 머문다 (사용자 테스트 판 2026-12-19: 대공이 약한 상대면 최전방까지)
  if (game.phase === 'movement' || game.phase === 'assault')
    for (const t of seekerTargetsOf(game, unit.uid)) if (unitDist(moved, t) <= 8) s += 0.8 * seekerHitValue(game, t)
  // 살상용 분신: 4″ 안의 적을 노리는 아군 무기에 정밀(1). 적 4″ 안으로 다가간다
  if (hasAbility(unit, 'Lethal Hologram') && enemies.some((e) => unitDist(moved, e) <= 4)) s += 3
  // 아직 점령하지 못한 가장 가까운 마커 쪽으로 조금씩
  const mk = contestsMarkers(unit) ? nearestMarker(game, models[0]) : undefined
  // 배정받은 마커가 있으면 그 마커 쪽으로 (더 세게)
  const to = aiParam(unit.side, 'markerPlan') ? markerPlan(game, unit.side).get(unit.uid) : undefined
  const tmk = to != null ? liveMarkers(game).find((m) => m.n === to) : undefined
  // 다가갈 마커: 배정받은 마커(더 세게), 없으면 아직 점령하지 못한 가장 가까운 마커
  const goal = tmk ? { mk: tmk, top: 4, per: 5 } : mk && game.markerControl[mk.n] !== unit.side ? { mk, top: 2, per: 8 } : undefined
  if (goal) {
    // 이미 그 마커를 점령·경합하는 자리면 더 깊이 들어갈 까닭이 없다: 가장자리에 걸쳐서 다음에 갈 마커 쪽으로
    // (사용자 AI 평가 2026-12-22: '마커 5는 이미 밟고 있음. 완전히 들어가기보다 향후 목적지로 빨리 갈 수 있게 걸치는 게 좋음')
    const center = { id: -1, x: goal.mk.x, y: goal.mk.y }
    const onIt = contestsMarkers(unit) && models.some((m) => baseDist(m, unit.base, center, MARKER_BASE) <= CONTROL_RANGE)
    // 공세 단계에는 마커 몫과 같은 배율 (assaultMarkerScale)
    const gk = game.phase === 'assault' && (aiParam(unit.side, 'assaultMarker') !== 1 || aiParam(unit.side, 'markerHold') > 0) ? assaultMarkerScale(game, unit, models) : 1
    if (!onIt) s += gk * Math.max(0, goal.top - Math.hypot(goal.mk.x - models[0].x, goal.mk.y - models[0].y) / goal.per)
    else {
      s += gk * goal.top
      const next = liveMarkers(game)
        .filter((m) => m.n !== goal.mk.n && game.markerControl[m.n] !== unit.side)
        .sort((p, q) => Math.hypot(p.x - goal.mk.x, p.y - goal.mk.y) - Math.hypot(q.x - goal.mk.x, q.y - goal.mk.y))[0]
      if (next) s += 0.8 * Math.max(0, 1 - Math.hypot(next.x - models[0].x, next.y - models[0].y) / 40)
    }
  }
  return s
}

/**
 * 앞으로 뻗는 이동: 목표에 가장 가까운 모형을 대표로 속도만큼 보내고, 나머지는 그 앞쪽 대형 끝에 놓는다.
 * 대형을 통째로 옮기는 것보다 대형 거리만큼 더 나아가고, 다음 이동도 앞줄에서 시작한다.
 */
/**
 * 이 자리까지 이번 이동으로 갈 수 있는지 (지형과 역장은 돌아간다: modelBlockers에 역장이 들어 있다).
 * 지형을 돌아가는 길 찾기는 비싸서, 곧장 못 가는 자리는 판단 하나에 몇 번만 따져 본다 (budget).
 */
/** 화염 벽 1″ 안에 끝나는 자리 (밟으면 명중 5(1)): 길을 따라 가다 그 앞에서 멈춘다 */
const nearFireWall = (game: Game, unit: Unit, models: Model[]) =>
  (game.tokens ?? []).some((t) => t.kind === 'fireWall' && models.some((m) => fireWallDist(m, unit.base, t) <= 1 + 1e-6))

function canTravel(game: Game, unit: Unit, from: Model, to: Model, max: number, budget: { n: number }): boolean {
  if (pathClear(game, unit, from, to, undefined, modelBlockers(game, unit, from))) return true
  if (budget.n <= 0) return false
  budget.n--
  return travel(game, unit, from, to) <= max + 1e-6
}

function advanceTowards(game: Game, unit: Unit, target: { x: number; y: number }, max: number): Model[] | null {
  return timed('이동 길', () => sameBoardMove('a', game, unit, target, max, advanceTowardsImpl))
}

/** 이동 자리 캐시: 판 복사본이 달라도 배치가 같으면 같은 자리 (한 수 앞 보기가 같은 배치를 표본마다 다시 계산한다) */
const movesByBoard = boardCache<Model[] | null>(3000)
function sameBoardMove(kind: string, game: Game, unit: Unit, target: { x: number; y: number }, max: number, fn: (game: Game, unit: Unit, target: { x: number; y: number }, max: number) => Model[] | null): Model[] | null {
  const key = `${kind}#${target.x},${target.y}#${max}#${unitKey(unit)}#${boardKey(game)}`
  const hit = movesByBoard.get(game, key)
  if (hit !== undefined) return hit
  const v = fn(game, unit, target, max)
  movesByBoard.set(game, key, v)
  return v
}
function advanceTowardsImpl(game: Game, unit: Unit, target: { x: number; y: number }, max: number): Model[] | null {
  if (unit.models.length < 2) return null
  const proj = (m: Model) => -Math.hypot(target.x - m.x, target.y - m.y)
  const front = [...unit.models].sort((a, b) => proj(b) - proj(a))[0]
  if (Math.hypot(target.x - front.x, target.y - front.y) < 0.01) return null
  // 벽에 막히면 돌아가는 길을 따라 간다
  const route = fireWallRoute(game, unit, front, target)
  const d = routeLength(route)
  const led: Unit = { ...unit, models: [front, ...unit.models.filter((m) => m.id !== front.id)] }
  const budget = { n: 3 }
  for (let s = Math.min(max, d); s > 0.2; s -= 0.5) {
    const { p, dir } = alongRoute(route, s)
    const lead: Model = { ...front, x: p.x, y: p.y }
    if (!canTravel(game, led, front, lead, max, budget)) continue
    const models = forwardFormation(game, led, lead, dir)
    if (models && !nearFireWall(game, unit, models) && checkPlacement(game, led, models).ok) return models
  }
  return null
}

function towards(game: Game, unit: Unit, target: { x: number; y: number }, max: number): Model[] | null {
  return timed('이동 길', () => sameBoardMove('t', game, unit, target, max, towardsImpl))
}

function towardsImpl(game: Game, unit: Unit, target: { x: number; y: number }, max: number): Model[] | null {
  const lead = unit.models[0]
  if (Math.hypot(target.x - lead.x, target.y - lead.y) < 0.01) return null
  const route = fireWallRoute(game, unit, lead, target)
  const d = routeLength(route)
  const budget = { n: 3 }
  for (let s = Math.min(max, d); s > 0.2; s -= 0.25) {
    const { p } = alongRoute(route, s)
    const { dx, dy } = clampMove(unit, p.x, p.y, max)
    const models = translate(unit, dx, dy)
    if (nearFireWall(game, unit, models)) continue
    // 지형은 돌아가야 하고 (8.5.3), 크기 2 이하는 역장을 못 지난다
    if (!canTravel(game, unit, lead, models[0], max, budget)) continue
    if (checkPlacement(game, unit, models).ok) return models
  }
  return null
}

/**
 * 대표 모형을 dest 쪽으로 (최대 max″) 옮기고 나머지는 그 둘레에 다시 짠다. 모형마다 max″ 안에서만.
 * 넓게 퍼진 분대가 좁은 영향권 띠(판 가장자리) 안으로 들어갈 때: 대형을 통째로 옮기면 판 밖으로 나간다
 */
function reformAt(game: Game, unit: Unit, dest: { x: number; y: number }, max: number): Model[] | null {
  const lead = unit.models[0]
  const d = Math.hypot(dest.x - lead.x, dest.y - lead.y)
  const s = Math.min(max, d)
  const p = d < 0.01 ? dest : { x: lead.x + ((dest.x - lead.x) / d) * s, y: lead.y + ((dest.y - lead.y) / d) * s }
  const placed = autoPlaceRest(game, unit, [{ ...lead, x: p.x, y: p.y }], dest)
  if (placed.length !== unit.models.length) return null
  const from = new Map(unit.models.map((m) => [m.id, m]))
  if (placed.some((m) => { const o = from.get(m.id); return !o || Math.hypot(m.x - o.x, m.y - o.y) > max + 1e-6 })) return null
  if (!canTravel(game, unit, lead, placed[0], max, { n: 3 })) return null
  return checkPlacement(game, unit, placed).ok ? placed : null
}

/** 가 볼 만한 목적지: 각 마커, 가장 가까운 적, (원거리 유닛이면) 사거리 끝 */
function destinations(game: Game, unit: Unit): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = contestsMarkers(unit) ? [...liveMarkers(game).map((m) => ({ x: m.x, y: m.y })), ...relicDestinations(game, unit)] : []
  // 이번 이동으로 닿는 마커의 가장자리, 다른 마커 쪽 (걸쳐 서서 다음 목적지에 가깝게, 사용자 AI 평가 2026-12-22)
  if (contestsMarkers(unit)) {
    const lead = unit.models[0]
    const reach = CONTROL_RANGE + speedOf(unit, game)
    for (const mk of liveMarkers(game)) {
      const center = { id: -1, x: mk.x, y: mk.y }
      if (!unit.models.some((m) => baseDist(m, unit.base, center, MARKER_BASE) <= reach)) continue
      for (const nx of liveMarkers(game)) {
        if (nx.n === mk.n) continue
        const d = Math.hypot(nx.x - mk.x, nx.y - mk.y)
        if (d < 0.01) continue
        let edge: { x: number; y: number } | null = null
        for (let r = 0.5; r <= 10; r += 0.5) {
          const p = { x: mk.x + ((nx.x - mk.x) / d) * r, y: mk.y + ((nx.y - mk.y) / d) * r }
          if (baseDist({ ...lead, ...p }, unit.base, center, MARKER_BASE) > CONTROL_RANGE - 0.3) break
          edge = p
        }
        if (edge) out.push(edge)
      }
    }
  }
  // 분할 정복: 4분면 한가운데 (공중 유닛도 4분면 인구수는 센다)
  if (isDivide(game) && aiParam(unit.side, 'quarters'))
    for (const q of quartersOf(game)) out.push({ x: (q.rect.x0 + q.rect.x1) / 2, y: (q.rect.y0 + q.rect.y1) / 2 })
  const enemies = enemiesOf(game, unit.side)
  const lead = unit.models[0]
  for (const e of enemies) {
    const c = e.models[0]
    out.push({ x: c.x, y: c.y })
    const w = weaponsFor(unit, 'Assault')[0]
    if (w && w.stat.rng !== 'E') {
      const d = Math.hypot(c.x - lead.x, c.y - lead.y)
      const r = Math.max(0, d - maxRange(w) + 1)
      if (d > 0.01) out.push({ x: lead.x + ((c.x - lead.x) / d) * r, y: lead.y + ((c.y - lead.y) / d) * r })
    }
  }
  // 적 갑충탄이 닿을 만하면 그 반대쪽과 옆으로 비켜서는 자리도 (사용자 2026-12-28: 갑충탄을 적극적으로 피한다)
  if (aiParam(unit.side, 'dodgeScarab') > 0 && hasTag(unit, 'Ground'))
    for (const sc of enemies) {
      if (!SCARAB_IDS.includes(sc.card.id) || scarabDanger(game, unit, unit.models) <= 0) continue
      const c = sc.models[0]
      const d = Math.max(0.01, Math.hypot(lead.x - c.x, lead.y - c.y))
      const ux = (lead.x - c.x) / d
      const uy = (lead.y - c.y) / d
      const r = speedOf(unit, game) + 2
      out.push({ x: lead.x + ux * r, y: lead.y + uy * r }, { x: lead.x + (ux * 0.7 - uy * 0.7) * r, y: lead.y + (uy * 0.7 + ux * 0.7) * r }, { x: lead.x + (ux * 0.7 + uy * 0.7) * r, y: lead.y + (uy * 0.7 - ux * 0.7) * r })
    }
  // 지원형: 지킬 아군 곁과 그 뒤(적 반대쪽 2″)도 목적지로
  const { role, tag } = roleOf(unit.card)
  if (role === 'support' && enemies.length)
    for (const f of game.units) {
      if (f.side !== unit.side || f.uid === unit.uid || !f.onField || !alive(f) || roleOf(f.card).role === 'support') continue
      if (tag && !f.card.tags.some((t) => t.name === tag)) continue
      const c = f.models[0]
      const foe = enemies.reduce((a, b) => (unitDist(f, b) < unitDist(f, a) ? b : a))
      const d = Math.max(0.01, Math.hypot(foe.models[0].x - c.x, foe.models[0].y - c.y))
      out.push({ x: c.x, y: c.y }, { x: c.x - ((foe.models[0].x - c.x) / d) * 2, y: c.y - ((foe.models[0].y - c.y) / d) * 2 })
    }
  return out
}

/** 목표 쪽으로 대형 앞줄이 얼마나 가까워졌는지 (인치) */
function progress(before: Model[], after: Model[], dest: { x: number; y: number }): number {
  const near = (ms: Model[]) => Math.min(...ms.map((m) => Math.hypot(dest.x - m.x, dest.y - m.y)))
  return near(before) - near(after)
}

function moveOptions(game: Game, unit: Unit, kind: 'move'): AiOption[] {
  const now = positionScore(game, unit, unit.models)
  const out: AiOption[] = []
  const relic = new Set(relicDestinations(game, unit).map((p) => `${p.x},${p.y}`))
  for (const dest of destinations(game, unit)) {
    // 대형을 통째로 옮기기와 앞으로 뻗기 중 자리 점수가 나은 쪽 (유물을 들고 영향권으로 갈 때는 그 자리에서 다시 짜기도)
    let best: { models: Model[]; gain: number } | null = null
    const tries = [towards(game, unit, dest, speedOf(unit, game)), advanceTowards(game, unit, dest, speedOf(unit, game))]
    if (relic.has(`${dest.x},${dest.y}`)) tries.push(reformAt(game, unit, dest, speedOf(unit, game)))
    for (const raw of tries) {
      if (!raw) continue
      const models = carriersForward(game, unit, raw)
      // 앞으로 나간 만큼 조금 더 쳐준다 (다음 이동·돌격이 앞에서 시작)
      const gain = positionScore(game, unit, models) - now + 0.1 * Math.max(0, progress(unit.models, models, dest))
      if (!best || gain > best.gain) best = { models, gain }
    }
    if (best && best.gain > 0.05) out.push({ plan: { kind, unit: unit.uid, models: best.models }, weight: best.gain })
  }
  return out
}

/**
 * 카드 효과의 짧은 이동 (자, 빨리빨리! 2″, 행동 수에 안 셈): 보통 이동처럼 대표 모형이 dist만큼 가고
 * 나머지는 대형 거리 안에서 앞쪽으로 다시 놓는다 (사용자 2026-12-18: 모형마다 2″가 아니라 대표 모형 2″ + 대형 재배치).
 * 가 볼 만한 곳 중 자리 점수가 가장 나은 곳. 나아질 게 없으면 null
 */
export function aiFreeMove(game: Game, uid: string, dist: number): Model[] | null {
  const g1 = updateUnit(game, uid, { freeMove: dist })
  const opts = moveOptions(g1, getUnit(g1, uid), 'move')
  const best = opts.reduce<AiOption | null>((a, b) => (!a || b.weight > a.weight ? b : a), null)
  return best && best.plan.kind === 'move' ? best.plan.models : null
}

/**
 * 상성 저격 (사용자 2026-12-18: 불멸자는 상대가 공성 전차 같은 중장갑을 꺼낼 때까지 기다렸다가 그 가까이 전개).
 * 무기 상성(SURGE) 태그를 가진 적이 전장에 없고 예비 병력에만 있으면 기다리고(가중치 ×0.3, 마지막 두 라운드 전까지),
 * 전장에 있으면 그 적에 가까운 전개 자리일수록 더 쳐준다.
 */
function snipeDeploy(game: Game, unit: Unit, opts: AiOption[]): AiOption[] {
  // 저격수: 원거리 무기가 모두 같은 상성 하나만 가진 유닛 (불멸자·추적자·불곰 등). 상성이 둘 이상이면 범용
  // 공성 전차·부패주둥이처럼 자리 잡고 버티는 포대는 먹잇감을 기다리지 않고 먼저 깔아 둔다 (사용자 2026-12-19)
  if (hasAbility(unit, 'Mode Transformation') || immobile(unit)) return opts
  const ranged = unit.card.abilities.filter((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng !== 'E')
  const tags = new Set<string>(ranged.flatMap((w) => w.stat.surge))
  if (!ranged.length || tags.size !== 1 || ranged.some((w) => w.stat.surge.length !== 1) || !opts.length) return opts
  const prey = (e: Unit) => e.side !== unit.side && alive(e) && e.card.tags.some((t) => tags.has(t.name)) && !hasAbility(e, 'Structure')
  const onField = game.units.filter((e) => prey(e) && e.onField)
  const waiting = game.units.some((e) => prey(e) && !e.onField && e.models.length > 0)
  if (!onField.length) return waiting && game.round < game.config.mission.side.length - 1 ? opts.map((o) => ({ ...o, weight: o.weight * 0.3 })) : opts
  return opts.map((o) => {
    if (o.plan.kind !== 'deploy') return o
    const moved = { ...unit, models: o.plan.models, onField: true }
    const d = Math.min(...onField.map((e) => unitDist(moved, e)))
    return { ...o, weight: o.weight + Math.max(0, 3 - d / 6) }
  })
}

/** 동료가 필요한 유닛(알라라크): 동료가 아직 전장에 없고 예비 병력에 있으면 먼저 내보내지 않는다 */
function partnerDeploy(game: Game, unit: Unit, opts: AiOption[]): AiOption[] {
  const need = partnerNeed(unit)
  if (!need || !opts.length) return opts
  const ok = (f: Unit) => f.uid !== unit.uid && f.side === unit.side && alive(f) && (!need.tag || f.card.tags.some((t) => t.name === need.tag))
  if (game.units.some((f) => ok(f) && f.onField)) return opts
  return game.units.some((f) => ok(f) && !f.onField && f.models.length > 0) ? opts.map((o) => ({ ...o, weight: o.weight * 0.2 })) : opts
}

/**
 * 위상 분광기 상성 역전 (사용자 2026-12-19: 발톱 저글링이 불멸자에 붙었을 때 아르타니스가 나타나면 덜 맞고 더 때린다).
 * f 자리에 아르타니스(art)가 서면 곁(3″)의 적들에게 바뀌는 것: 우리가 주는 피해 가치 증가 + 받는 피해 가치 감소.
 * 받는 쪽은 그 적의 근접 피해를 f와 아르타니스에게 각각 매겨 (각자 체력·인구 가치로) 비교한다
 */
export function prismCounter(game: Game, art: Unit, f: Unit, at: Model): number {
  const placed: Unit = { ...art, models: [at], onField: true }
  const near = enemiesOf(game, f.side).filter((e) => unitDist(f, e) <= 3 + 1e-6)
  const best = (u: Unit, e: Unit) => {
    let v = 0
    for (const w of [...weaponsFor(u, 'Combat'), ...weaponsFor(u, 'Assault')]) v = Math.max(v, damageValue(e, w.stat.rng === 'E' ? expectedMeleeIfEngaged(u, e, w, game) : expectedDamage(game, u, e, w, 'ranged')))
    return v
  }
  const taken = (e: Unit, u: Unit) => {
    const m = weaponsFor(e, 'Combat')[0]
    return m ? damageValue(u, expectedMeleeIfEngaged(e, u, m, game)) : 0
  }
  let gain = 0
  for (const e of near) gain += best(placed, e) - best(f, e) + (taken(e, f) - taken(e, placed))
  return gain
}

/**
 * 위상 분광기 (아르타니스, 사용자 2026-12-19): 죽어 가는 아군과 자리를 바꿔 나올 때 진가가 난다.
 * 아군이 전장에 있으면 그냥 전개는 미뤄 두고 (마지막 두 라운드 전까지), 바꿔 나오기(능력 선택지)를 기다린다
 */
function prismDeploy(game: Game, unit: Unit, opts: AiOption[]): AiOption[] {
  if (!hasAbility(unit, 'Phase Prism') || !opts.length) return opts
  const allies = game.units.some((f) => f.side === unit.side && f.uid !== unit.uid && f.onField && alive(f) && !hasAbility(f, 'Structure'))
  const late = game.round >= game.config.mission.side.length - 1
  if (!allies || late) return opts
  // 남은 유닛이 아르타니스뿐이면 그냥 전개하지 않고 패스한다 (다음 라운드에 바꿔 나올 자리를 기다린다)
  if (eligibleUnits(game, unit.side).length <= 1) return opts.filter((o) => o.plan.kind !== 'deploy')
  // 전개 자리가 여럿이면 가중치가 합쳐져 바꿔 나오기를 덮으니, 기다리는 동안은 가장 나은 자리 하나만 약하게 남긴다
  const deploys = opts.filter((o) => o.plan.kind === 'deploy')
  const best = deploys.reduce<AiOption | null>((a, b) => (!a || b.weight > a.weight ? b : a), null)
  return [...opts.filter((o) => o.plan.kind !== 'deploy'), ...(best ? [{ ...best, weight: best.weight * 0.25 }] : [])]
}

/** 자리 잡고 버티는 포대(공성 전차·부패주둥이)는 처음에 안전한 자리에 제대로 깔아 둔다 (사용자 2026-12-19): 첫 두 라운드 전개를 먼저 */
function emplaceDeploy(game: Game, unit: Unit, opts: AiOption[]): AiOption[] {
  if (!(hasAbility(unit, 'Mode Transformation') || immobile(unit))) return opts
  // 안전한 자리: 깔린 자리에서 맞을 기대 피해 가치만큼 뺀다 (멀리서 견제만 해도 충분하다)
  const early = game.round <= 2 ? 2.5 : 1
  return opts.map((o) => (o.plan.kind === 'deploy' ? { ...o, weight: Math.max(0.05, o.weight * early - 0.8 * exposure(game, unit, o.plan.models)) } : o))
}

/** 호위 (사용자 2026-12-22): 영웅(알라라크)을 지킬 지원형(파수기)은 영웅과 함께 일찍 전개한다 (보급품 한도에 밀려 끝까지 못 나오던 문제) */
function escortDeploy(game: Game, unit: Unit, opts: AiOption[]): AiOption[] {
  if (aiParam(unit.side, 'escort') <= 0 || roleOf(unit.card).role !== 'support' || !opts.length) return opts
  // 영웅이 아직 예비 병력이어도 곧 나온다: 보급품 한도를 다른 유닛이 먼저 채우기 전에 같이 나간다
  const hero = game.units.find((h) => h.uid !== unit.uid && h.side === unit.side && alive(h) && h.models.length > 0 && !!partnerNeed(h))
  if (!hero) return opts
  const k = aiParam(unit.side, 'escort')
  return opts.map((o) => (o.plan.kind === 'deploy' ? { ...o, weight: o.weight * (1 + 2 * k) + 2.5 * k } : o))
}

/**
 * 아케이드 리버 (사용자 2026-12-27): 갑충탄을 아직 쏠 수 있는 리버는 전개 직후 고가치 적(공성 전차·영웅)을 노릴 수 있는 자리를 쳐준다.
 * 다른 쪽 전장으로 갑충탄 하나를 보내는 자리도 같은 값으로 센다. 노릴 만한 적이 없으면 그대로 (이 전술만 쓰지 않는다)
 */
function stabDeploy(game: Game, unit: Unit, opts: AiOption[]): AiOption[] {
  const k = aiParam(unit.side, 'arcade')
  if (!k || !SCARAB_IDS.some((id) => hasAbility(unit, id))) return opts
  return opts.map((o) => {
    if (o.plan.kind !== 'deploy') return o
    const at: Unit = { ...unit, models: o.plan.models, onField: true }
    const g = { ...game, units: game.units.map((x) => (x.uid === unit.uid ? at : x)) }
    const v = timed('갑충탄 저격 자리', () => scarabStab(g, at))
    return v > 0 ? { ...o, weight: o.weight + k * v } : o
  })
}

function deployOptions(game: Game, unit: Unit): AiOption[] {
  return emplaceDeploy(game, unit, stabDeploy(game, unit, prismDeploy(game, unit, snipeDeploy(game, unit, escortDeploy(game, unit, partnerDeploy(game, unit, deployOptionsRaw(game, unit))))))).map((o) => (o.plan.kind === 'deploy' ? { ...o, plan: { ...o.plan, models: carriersForward(game, unit, o.plan.models) } } : o))
}

/**
 * 전문가 무기를 든 모형(9.1.7)을 적에게 가장 가까운 자리로 (사용자 2026-12-18: 전문가 모형 위치를 신경 쓴다).
 * 그 모형 하나만 쏘니 사거리 안에 들어야 하고, 교전하면 접촉한 모형이 맨 나중에 빠지고 그 안에서도 전문가가 나중이라 앞이 안전하다.
 * 자리는 그대로 두고 어느 모형이 어느 자리에 서는지만 바꾼다 (같은 베이스라 대형·결속은 같다). 사거리 짧은 무기부터 앞자리
 */
export function carriersForward(game: Game, unit: Unit, models: Model[]): Model[] {
  const sp = unit.specialists
  if (!sp || models.length < 2) return models
  const foes = enemiesOf(game, unit.side)
  const goal = foes.length
    ? foes.reduce((a, b) => (unitDist({ ...unit, models }, b) < unitDist({ ...unit, models }, a) ? b : a)).models[0]
    : nearestMarker(game, models[0])
  if (!goal) return models
  const range = (wid: string) => {
    const w = unit.card.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.id === wid)
    return w ? (w.stat.rng === 'E' ? 0 : maxRange(w)) : 99
  }
  // 대표 모형은 그 자리에 둔다: 대형 거리(4.4)와 이동 거리(8.5.3)는 대표 모형 기준이라, 자리를 바꾸면 대형이 깨질 수 있다
  const lead = models[0]
  const rest = models.slice(1)
  const carriers = [...new Set(Object.entries(sp).sort((a, b) => range(a[0]) - range(b[0])).map(([, id]) => id))].filter((id) => rest.some((m) => m.id === id))
  if (!carriers.length) return models
  const spots = [...rest].sort((a, b) => Math.hypot(a.x - goal.x, a.y - goal.y) - Math.hypot(b.x - goal.x, b.y - goal.y))
  const others = rest.filter((m) => !carriers.includes(m.id))
  const ids = [...carriers, ...others.map((m) => m.id)]
  const byId = new Map(models.map((m) => [m.id, m]))
  const placed = new Map(spots.map((p, i) => [ids[i], { ...byId.get(ids[i])!, x: p.x, y: p.y }]))
  return [lead, ...rest.map((m) => placed.get(m.id)!)]
}

function deployOptionsRaw(game: Game, unit: Unit): AiOption[] {
  const { w, h } = game.config.board
  const enemies = enemiesOf(game, unit.side)
  const hero = escortHero(game, unit)
  const targets = [...(contestsMarkers(unit) ? liveMarkers(game) : []), ...enemies.map((e) => e.models[0]), { x: game.config.board.w / 2, y: game.config.board.h / 2 }, ...(hero ? [hero.models[0]] : [])]
  const out: AiOption[] = []
  // 진입 경계 선분마다, 마커·적에 가장 가까운 점에서 안쪽으로 속도만큼
  for (const seg of entryEdges(game, unit.side)) {
    for (const tp of targets) {
      const base = nearestOnSeg(tp, seg)
      const along = { x: seg.b.x - seg.a.x, y: seg.b.y - seg.a.y }
      const L = Math.hypot(along.x, along.y) || 1
      found: for (const off of [0, 1.5, -1.5, 3, -3, 5, -5]) {
        for (const depth of [speedOf(unit, game), speedOf(unit, game) - 0.5, speedOf(unit, game) - 1, speedOf(unit, game) - 1.5]) {
          const p = { x: base.x + (along.x / L) * off, y: base.y + (along.y / L) * off }
          const x = p.x + seg.n.x * (depth - unit.r)
          const y = p.y + seg.n.y * (depth - unit.r)
          const models = formation(unit, x, y, game.config.board)
          if (!checkDeploy(game, unit, models).ok) continue
          out.push({ plan: { kind: 'deploy', unit: unit.uid, models }, weight: 2 + currentSupply(unit) + positionScore(game, unit, models) })
          break found
        }
      }
    }
  }
  // 잠복 기습 (진입 경계 18″ 안, 적 10″ 밖)과 아군 베이스 진입 경계 (오메가 망, 감염 투하)
  for (const route of deployRoutes(game, unit)) {
    if (route.kind === 'edge') continue
    const spots: { x: number; y: number }[] = []
    if (route.kind === 'ambush') {
      for (const mk of liveMarkers(game))
        for (const dy of [0, 2, -2, 4, -4]) for (const dx of [0, 2, -2, 4, -4]) spots.push({ x: mk.x + dx, y: mk.y + dy })
      // 진입 경계에서 마커·적·가운데 쪽으로 18″까지: 마커 위가 적 10″ 안이면 그 앞까지라도 치고 나간다
      for (const seg of entryEdges(game, unit.side))
        for (const tp of targets) {
          const b0 = nearestOnSeg(tp, seg)
          const dx = tp.x - b0.x
          const dy = tp.y - b0.y
          const L = Math.hypot(dx, dy) || 1
          for (const depth of [18, 16, 14, 12, 10, 8]) {
            const d = Math.min(L, depth - unit.r - 0.1)
            for (const side of [0, 2, -2]) spots.push({ x: b0.x + (dx / L) * d - (dy / L) * side, y: b0.y + (dy / L) * d + (dx / L) * side })
          }
        }
    } else if (route.kind === 'flank') {
      // 진입 경계가 아닌 변 조각: 속도만큼 들어온 줄에서 마커·적 쪽 (판 가운데도 하나)
      const inward = speedOf(unit, game) - unit.r - 0.2
      const aims = [...liveMarkers(game), ...enemies.map((e) => e.models[0]), { x: game.config.board.w / 2, y: h / 2 }]
      for (const seg of freeEdges(game, route.edge)) {
        const horiz = seg.n.y !== 0
        for (const tp of aims) {
          const b0 = nearestOnSeg(tp, seg)
          for (const off of [0, 2, -2, 4, -4, 6, -6]) {
            const p = horiz ? { x: Math.min(Math.max(b0.x + off, seg.a.x), seg.b.x), y: b0.y } : { x: b0.x, y: Math.min(Math.max(b0.y + off, seg.a.y), seg.b.y) }
            spots.push({ x: p.x + seg.n.x * inward, y: p.y + seg.n.y * inward })
          }
        }
      }
    } else if (route.kind === 'reinforce') {
      // 신속 증원: 그 유닛 둘레 10″ 안, 마커 쪽 자리
      const src = game.units.find((u) => u.uid === route.via)!
      const c = src.models[0]
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2
        for (const d of [8, 6, 4, 2.5]) spots.push({ x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d })
      }
    } else if (route.kind === 'gate') {
      const src = game.units.find((u) => u.uid === route.via)!
      const c = src.models[0]
      const r = src.base.a + unit.r + Math.max(0.2, speedOf(unit, game) - 0.3)
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2
        for (const f of [1, 0.6, 0.3]) spots.push({ x: c.x + Math.cos(a) * r * f, y: c.y + Math.sin(a) * r * f })
      }
    }
    let best: AiOption | null = null
    for (const p of spots) {
      if (p.x < 1 || p.y < 1 || p.x > w - 1 || p.y > h - 1) continue
      const models = formation(unit, p.x, p.y, game.config.board)
      if (!checkDeploy(game, unit, models, route).ok) continue
      const opt = { plan: { kind: 'deploy' as const, unit: unit.uid, models, route }, weight: 2.2 + currentSupply(unit) + positionScore(game, unit, models) }
      if (!best || opt.weight > best.weight) best = opt
    }
    if (best) out.push(best)
  }
  return ambushFirst(game, unit, out)
}

/**
 * 잠복 기습 (사용자 2026-12-19): 18″ 전진 배치로 중요 거점을 먼저 차지할 수 있어 좋다.
 * 보통 전개(진입 경계에서 이동) 자리에서 이번 라운드 공세 단계 돌격각(성공 확률 50% 이상)이 나오지 않으면 잠복 기습으로 전개한다
 */
function ambushFirst(game: Game, unit: Unit, opts: AiOption[]): AiOption[] {
  const amb = opts.find((o) => o.plan.kind === 'deploy' && o.plan.route?.kind === 'ambush')
  if (!amb) return opts
  const melee = weaponsFor(unit, 'Combat')[0]
  const chargeAngle = (o: AiOption) => {
    if (!melee || prefersRanged(unit) || o.plan.kind !== 'deploy') return false
    const placed: Unit = { ...unit, models: o.plan.models, onField: true }
    const g: Game = { ...game, units: game.units.map((u) => (u.uid === unit.uid ? placed : u)) }
    return enemiesOf(g, unit.side).some((e) => !chargeProblem(g, placed, e) && chargeOdds(g, placed, e).p >= 0.5)
  }
  const plain = opts.filter((o) => o.plan.kind === 'deploy' && !o.plan.route)
  if (plain.some(chargeAngle)) return opts
  return opts.map((o) => (o === amb ? { ...o, weight: o.weight + 3 } : o.plan.kind === 'deploy' && !o.plan.route ? { ...o, weight: o.weight * 0.03 } : o))
}

/**
 * 이미 활성화한 유닛을 한 번 더 활성화하면 얻을 것 (명령 2 CP: 활성화 마커 제거).
 * 사용자 2026-12-20: 레이너는 명령으로 바이오닉 병력을 한 번 더 움직여 중앙으로 빠르게 보낸다.
 * 그 유닛이 다시 활성화했을 때 고를 수 있는 행동(이동·사격·돌격 …) 중 가장 큰 가중치
 */
export function reactivateValue(game: Game, uid: string): number {
  const u = game.units.find((x) => x.uid === uid)
  if (!u || !u.onField || !alive(u) || !u.activated) return 0
  const g1 = updateUnit(game, uid, { activated: false })
  return Math.max(0, ...aiOptions(g1, u.side, uid).filter((o) => o.plan.kind !== 'ability' && o.plan.kind !== 'hold').map((o) => o.weight))
}

/**
 * 근접 폭발 (갑충탄): 돌격이 닿지 않으면 아직 활성화하지 않은 적 지상 유닛 2″ 안으로 달려 붙는다.
 * 그 적은 이번 공세 단계에 활성화를 끝내는 순간 터지므로, 맞거나 사격을 버리고 달아나야 한다 (사용자 2026-12-24: 사람은 2″ 범위를 보고 피한다)
 */
function stalkOptions(game: Game, unit: Unit, foes: Unit[]): AiOption[] {
  const w = unit.card.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng === 'E')
  if (!w) return []
  const out: AiOption[] = []
  // 돌격으로 닿으면 그 자리에서 바로 터진다. 2″ 곁에서 기다리면 원거리 적은 그냥 쏴서 떨군다 (2026-12-28 기록: 돌격 100%인데 곁으로 달렸다가 담즙 폭탄에 격추)
  if (foes.some((e) => hasTag(e, 'Ground') && !chargeProblem(game, unit, e) && chargeOdds(game, unit, e).p >= 0.5)) return []
  for (const e of foes) {
    if (e.activated || !hasTag(e, 'Ground') || unitDist(unit, e) > speedOf(unit, game) + 2.5) continue
    const g1 = lungeMove(game, unit.uid, e.uid)
    const me = getUnit(g1, unit.uid)
    if (me.models === unit.models || unitDist(me, e) > 2 - 0.05 || isEngaged(g1, me)) continue
    out.push({ plan: { kind: 'move', unit: unit.uid, models: me.models }, weight: 0.6 * damageValue(e, expectedMeleeIfEngaged(unit, e, w, game)) })
  }
  return out
}

/** 부모 유닛이 활성화를 마치면 곧바로 활성화할 소환된 유닛들이 고를 수 있는 가장 큰 가중치 (없으면 0) */
function waitingChildValue(game: Game, parent: Unit): number {
  const kids = game.units.filter((x) => x.side === parent.side && x.onField && alive(x) && !x.activated && summonParent(game, x)?.uid === parent.uid)
  if (!kids.length) return 0
  const g1 = updateUnit(game, parent.uid, { activated: true })
  const side = valueSide
  const best = Math.max(0, ...kids.flatMap((k) => aiOptions(g1, parent.side, k.uid).filter((o) => o.plan.kind !== 'hold').map((o) => o.weight)))
  valueSide = side
  return best
}

/** 지금 이 쪽이 할 수 있는 행동과 가중치 */
export function aiOptions(game: Game, side: Side, focus?: string): AiOption[] {
  valueSide = side
  const units = eligibleUnits(game, side).filter((u) => !focus || u.uid === focus)
  const enemies = enemiesOf(game, side)
  const out: AiOption[] = []
  // 콤보 (combos.ts): 깔아 주는 능력의 이득, 곧 강화될 유닛 uid → 가장 큰 이득, 유닛마다 선택지 구간
  const comboK = aiParam(side, 'combo')
  const boostFor = new Map<string, number>()
  const spans: { uid: string; start: number; end: number }[] = []
  for (const unit of units) {
    const start = out.length
    spans.push({ uid: unit.uid, start, end: -1 })
    const siege = hasStatus(unit, 'SIEGE MODE')
    // 잠복: 이동·질주·이탈·위치 사수만
    const burrowed = isBurrowed(unit)
    // 활성 능력: 행동하기 전에 쓴다 (쓴 뒤에도 같은 유닛이 행동을 이어 간다)
    // 자원을 쓰는 능력: 카드는 라운드마다 다시 준비되니 남긴 자원은 버린 것이다 (사용자 요청 2026-12-17: 적절한 곳에 최대한 다 쓴다).
    // 능력을 쓴 뒤에도 그 유닛은 행동을 이어 가므로 이동·전개와 경쟁하지 않을 만큼 쳐주고, 남을 자원이 많을수록 더 쳐준다
    const spend = 2.5 * (1 + 2 * Math.min(1.5, cardPressure(game, side))) * aiParam(side, 'spend')
    // 움직이지 못하는 유닛(부패주둥이 등)에는 이동·돌격·충격·속도 효과가 쓸모없다
    const still = immobile(unit)
    const useless = (o: ActiveOption) => still && /\b(Speed|Charge|IMPACT|Move|Run|PLACE)\b/i.test(o.summary.en + ' ' + o.ability.rule.en.split('.')[0])
    // 개인 수송선: 예비 병력으로 돌아간 뒤 반드시 전개한다. 놓을 자리가 없으면 그대로 활성화를 끝낸다
    if (!unit.onField && unit.flags?.includes('transport')) {
      const dep = game.phase === 'movement' ? deployOptions(game, unit) : []
      out.push(...(dep.length ? dep : [{ plan: { kind: 'hold' as const, unit: unit.uid }, weight: 0.05 }]))
      continue
    }
    // 점막 종양은 지금 자리가 이미 점막 위면 움직인 뒤에 깐다 (AI 평가 2026-12-23: 바로 옆이 점막인데 하나 더 깔고 이동, 사용자 2026-12-24: 점막이 없는 자리면 지금 까는 게 맞다).
    // 잠복은 행동 전에 쓰면 그 자리에서 숨어 기다린다 (flow.ts: 위치 사수), 움직일 거면 행동 뒤에 (aiAfterAction). 공격할 수 있으면 아낀다 (아래)
    const afterK = aiParam(side, 'afterAct')
    const canMoveOn = unit.onField && !still && !isEngaged(game, unit) && !siege && (game.phase === 'movement' || game.phase === 'assault')
    const onCreep = unit.onField && unit.models.some((m) => creepAt(game, m))
    let freeMoveAt: Map<number, boolean> | undefined
    for (const raw0 of timed('능력 후보', () => activeOptions(game, unit.uid))) {
      const late = afterK && canMoveOn && onCreep && raw0.ability.id === 'Spawn Creep Tumor'
      const raw = late ? { ...raw0, weight: raw0.weight * 0.3 } : raw0
      if (raw.weight <= 0 || useless(raw)) continue
      // 짧은 이동 카드 (자, 빨리빨리! 등): 옮겨서 나아질 자리가 없으면 카드만 소모된다 (AI 평가 2026-12-25: 소모하고 이동도 안 함)
      if (raw.freeMove !== undefined && !raw.moveUnit && !(freeMoveAt ??= new Map()).has(raw.freeMove)) freeMoveAt.set(raw.freeMove, !!timed('짧은 이동 자리', () => aiFreeMove(game, unit.uid, raw.freeMove!)))
      if (raw.freeMove !== undefined && !raw.moveUnit && !freeMoveAt!.get(raw.freeMove)) continue
      // 배치(순간 이동·질주): 옮긴 뒤 늘어나는 공격 기회만큼 쳐주고, 그 자리로 옮긴다
      let o = raw
      // 게임당 1회 행동 대신 하는 배치: 결정적인 순간에만, 쓸 때는 다른 선택보다 먼저
      if (raw.place && !raw.place.toward && raw.place.unit === unit.uid && raw.ends && /Once per Game/i.test(raw.ability.rule.en)) {
        const leap = timed('1회 배치 자리', () => onceLeap(game, unit, raw.place!.range))
        if (!leap || leap.margin <= leap.bar) continue
        out.push({ plan: { kind: 'ability', option: { ...raw, weight: leap.margin, place: { ...raw.place, at: leap.at } } }, weight: 4 + 3 * (leap.margin - leap.bar) })
        continue
      }
      if (raw.place && !raw.place.toward && raw.place.unit === unit.uid) {
        const best = timed('배치 자리', () => bestPlace(game, unit, raw.place!.range))
        if (!best || best.gain < 0.3) continue
        o = { ...raw, weight: Math.min(4, best.gain) / 2, place: { ...raw.place, at: best.at } }
      }
      // 전술 카드 분배 계획 (cardPlan.ts): 비용은 맡겨 둔 카드를 피해서 내고, 다른 유닛 몫의 카드는 아낀다
      const pay = o.cost > 0 && !o.payWith ? aiPayWith(game, side, o.cost, o.card) : undefined
      if (pay) o = { ...o, payWith: pay }
      // 맡겨 둔 카드를 비용으로 내면 그 주인 몫(계획한 쓰임의 가치)을 잃는다
      const lost = spendsClaim(game, side, pay, o.card, { unit: o.unit, ability: o.ability.id })
      const w0 = o.weight * 0.6 * (o.cost > 0 || o.card || o.id.endsWith(':consume') ? spend : 1) * claimScale(game, o)
      const w = lost ? Math.max(w0 * 0.1, w0 - 0.6 * spend * lost) : w0
      // 콤보: 다른 아군이 이어서 거둘 이득을 더한다 (약화를 건 적을 아군이 쏘는 등)
      const gain = comboK > 0 && units.length > 1 ? timed('콤보 이득', () => setupGain(game, o)) : null
      if (gain?.total) {
        for (const [uid, d] of gain.per) if (uid !== unit.uid) boostFor.set(uid, Math.max(boostFor.get(uid) ?? 0, d))
        out.push({ plan: { kind: 'ability', option: o }, weight: w + comboK * gain.total, combo: comboK * gain.total })
      } else out.push({ plan: { kind: 'ability', option: o }, weight: w })
    }
    if (game.phase === 'movement') {
      if (!unit.onField) out.push(...timed('전개 후보', () => deployOptions(game, unit)))
      else if (!isEngaged(game, unit) && !siege) out.push(...timed('이동 후보', () => moveOptions(game, unit, 'move')))
      else if (focus) out.push({ plan: { kind: 'hold', unit: unit.uid }, weight: 0.05 })
    } else if (game.phase === 'assault') {
      const shots: AiOption[] = []
      timed('사격 후보', () => {
        for (const weapon of burrowed ? [] : weaponsFor(unit, 'Assault'))
          for (const e of enemies) {
            if (timed('사격 가능 확인', () => rangedTargetProblem(game, unit, e, weapon))) continue
            const v = timed('사격 가치', () => attackWeight(game, unit, e, weapon, 'ranged'))
            if (v > 0) shots.push({ plan: { kind: 'shoot', unit: unit.uid, target: e.uid, weapon }, weight: v })
          }
      })
      // 공세 단계 사격 몫 (사람 수 비교 2026-12-25): 사격 배율, 아직 활성화하지 않은 적이면 그 적의 다음 행동을 막는 몫
      const shootK = aiParam(unit.side, 'assaultShoot')
      const freshK = aiParam(unit.side, 'shootFresh')
      if (shootK !== 1 || freshK) for (const o of shots) if (o.plan.kind === 'shoot') o.weight *= shootK * (1 + (freshK && !getUnit(game, o.plan.target).activated ? freshK : 0))
      out.push(...surgeFirst(shots, game))
      const melee = weaponsFor(unit, 'Combat')[0]
      // 원거리가 더 강한 유닛은 사격할 대상이 있으면 거의 돌격하지 않는다
      const rangedUnit = prefersRanged(unit)
      const chargeScale = rangedUnit ? (shots.length ? 0.03 : 0.1) : 1
      // 마커를 다투는 탱커형 사격 유닛 (사용자 2026-12-21): 적에게 붙어 교전하면 교전 중이 아닌 적이 쏠 수 없다 (attack.ts: 교전 중인 대상은 PINPOINT만)
      const pinMk = rangedUnit && aiParam(unit.side, 'tankPin') ? pinMarker(game, unit) : undefined
      const pinGain = pinMk ? Math.min(6, exposure(game, unit, unit.models)) * 0.5 * aiParam(unit.side, 'tankPin') : 0
      if (melee && !siege && !burrowed) {
        /** 적마다 혼자 돌격할 때의 가치 (다중 대상 돌격 가치에 쓴다) */
        const single = new Map<string, number>()
        for (const e of enemies) {
          if (timed('돌격 가능 확인', () => chargeProblem(game, unit, e))) continue
          // 닿을 확률: 실제 굴림과 같은 계산 (가장 짧게 닿는 모형이 대표, 우회로 길이, 도약 +2, 돌진·대사촉진 2D6 중 높은 값)
          const p = timed('돌격 확률', () => chargeOdds(game, unit, e).p)
          // 붙은 뒤 근접 공격으로 기대되는 피해 (교전했다고 보고)
          const dmg = expectedMeleeIfEngaged(unit, e, melee, game)
          // 동료가 필요한 유닛은 동료 곁의 적에게만 돌격한다 (혼자 뛰어들면 능력을 못 쓴다)
          const pn = partnerNeed(unit)
          const alone = pn && game.units.some((f) => isPartner(unit, f, pn.tag)) && !game.units.some((f) => isPartner(unit, f, pn.tag) && unitDist(f, e) <= pn.range + 1)
          // 호위 (사용자 2026-12-22): 아직 움직이지 않은 동료(광전사)가 그 적에 닿을 수 있으면 동료가 먼저 붙게 기다린다 (알라라크가 혼자 먼저 맞지 않게)
          const ek = pn ? aiParam(unit.side, 'escort') : 0
          const screen = ek > 0 && !engagedWith(game, e).some((f) => isPartner(unit, f, pn!.tag)) && game.units.some((f) => isPartner(unit, f, pn!.tag) && !f.activated && !isEngaged(game, f) && unitDist(f, e) <= 12)
          // 파괴 드론 3″ 안의 적에게 붙으면 공세 끝에 같이 맞는다
          const boom = liveDrones(game).some((d) => unitDist(d, e) <= 3) ? p * droneHitValue(unit) : 0
          // 파괴 드론에 돌격: 근접 공격은 전투 단계라 드론이 공세 끝에 먼저 터지고, 붙어 버리면 아군도 드론을 쏠 수 없다 (AI 평가 2026-12-27). 충격 피해만 남으니 거의 하지 않는다
          const droneTarget = hasAbility(e, 'Have a Nice Day') ? 0.1 : 1
          const v = (p * damageValue(e, dmg) + timed('돌격 마커 이득', () => chargeMarkerGain(game, unit, e, p))) * chargeScale * (surgeMatches(melee, e) ? 1.5 : 1) * (alone ? 0.3 : 1) * (screen ? Math.max(0.2, 1 - 0.6 * ek) : 1) * droneTarget - boom + (pinGain && pinMk && nearMarker(e, pinMk, 2) ? p * pinGain : 0)
          if (p > 0) single.set(e.uid, v / p)
          if (v > 0) out.push({ plan: { kind: 'charge', unit: unit.uid, target: e.uid }, weight: v * planParam(game, unit, 'charge') })
        }
        out.push(...timed('다중 돌격 후보', () => multiChargeOptions(game, unit, single)))
      }
      if (!isEngaged(game, unit) && !siege) out.push(...timed('질주 마커 판단', () => runFlip(game, unit, timed('질주 후보', () => moveOptions(game, unit, 'move')))))
      if (!isEngaged(game, unit) && hasAbility(unit, 'Proximity Detonation')) out.push(...stalkOptions(game, unit, enemies))
      // 갑충탄: 돌격으로 닿으면 무조건 돌격한다 (2026-12-28 기록: 돌격 100%인데 달리기를 골라 격추. 한 수 앞 보기는 터져 사라지는 갑충탄을 손해로 친다).
      // 어차피 라운드 끝에 사라지는(시한부 생명) 유닛이라 다른 쓰임이 없다
      if (hasAbility(unit, 'Explosive Charge')) {
        const sure = out.slice(start).filter((o) => o.plan.kind === 'charge' && chargeOdds(game, unit, getUnit(game, o.plan.target)).p >= 0.5)
        if (sure.length) out.splice(start, out.length - start, ...sure)
      }
      for (const a of timed('임무 행동 후보', () => missionActions(game, unit))) if (a.weight > 0) out.push({ plan: { kind: 'mission', unit: unit.uid, action: a.id }, weight: a.weight })
      if (focus) out.push({ plan: { kind: 'hold', unit: unit.uid }, weight: 0.05 })
      chargeBuffs(out.slice(start))
      chargeCommit(out, start, unit)
      timed('사격 집중 판단', () => rangedCommit(out, start, unit, game))
      // 감염체 폭발(스투코프): 감염을 퍼뜨릴 아군이 그 일을 다 끝낸 뒤 활성화해 한 번에 터뜨린다 (사용자 2026-12-18, 2026-12-20 다듬음)
      if (!focus && hasAbility(unit, 'Bio-Kill Switch') && !isEngaged(game, unit) && timed('감염 대기 판단', () => infestPending(game, unit))) for (const o of out.slice(start)) o.weight *= 0.1
    } else if (game.phase === 'combat') {
      const foes = engagedWith(game, unit)
      const weapons = burrowed ? [] : weaponsFor(unit, 'Combat')
      const opts: AiOption[] = []
      for (const w of weapons) {
        // 여러 적과 교전 중이면 모형마다 칠 적을 먼저 나눈다 (8.8.1 4단계): 그 대상 몫의 모형만 그 대상을 친다
        const split = foes.length > 1 ? meleeAssign(game, unit, w) : null
        for (const e of foes) {
          const mine = split?.get(e.uid)
          if (split && !mine?.length) continue
          opts.push({ plan: { kind: 'melee', unit: unit.uid, target: e.uid, weapon: w, ...(mine ? { models: mine } : {}) }, weight: Math.max(0.1, attackWeight(game, unit, e, w, 'melee', mine?.length)) })
        }
      }
      if (!focus && units.length > 1) actFirst(game, unit, opts)
      out.push(...(opts.length ? surgeFirst(opts, game) : [{ plan: { kind: 'hold', unit: unit.uid } as AiPlan, weight: 0.1 }]))
    }
    // 소환된 유닛(갑충탄 등)은 부모 활성화 직후에만 활성화한다 (SUMMON): 부모가 할 게 없어 패스하면 소환된 유닛도 못 움직인다.
    // 사용자 2026-12-24 (커뮤니티: AI 파괴자 갑충탄에 한 번도 안 맞음): 교전 중인 파괴자가 패스해 갑충탄이 그냥 사라졌다 → 부모가 기다리기라도 한다
    if (!focus && game.phase !== 'combat' && out.slice(start).every((o) => o.plan.kind === 'ability')) {
      const v = waitingChildValue(game, unit)
      if (v > 0) out.push({ plan: { kind: 'hold', unit: unit.uid }, weight: v })
    }
    // 공세 단계: 소환된 유닛(갑충탄·애바퀴·분신 등)은 부모 활성화 직후에만 움직인다. 적이 먼저 활성화하면 쏴서 떨구거나 비켜 간다
    // (2026-12-28 기록: 파괴자가 늦게 움직여 갑충탄이 먼저 격추, 부패주둥이 바퀴가 늦게 움직여 애바퀴가 돌격도 못 하고 격추)
    // → 부모의 선택지에 소환된 유닛이 이어서 거둘 몫을 더해 먼저 활성화한다
    else if (!focus && game.phase === 'assault' && (aiParam(side, 'kidFirst') || SCARAB_IDS.some((id) => hasAbility(unit, id)))) {
      const v = waitingChildValue(game, unit)
      if (v > 0) for (const o of out.slice(start)) o.weight += v
    }
    if (!focus && units.length > 1 && game.phase === 'assault' && unit.onField) actFirst(game, unit, out.slice(start))
    if (!focus && units.length > 1) {
      const t = timed('활성화 순서', () => tempoScale(game, unit))
      if (t !== 1) for (const o of out.slice(start)) o.weight *= t
    }
    // 행동 전 잠복 = 그 자리에서 숨어 기다리기 (사용자 2026-12-24). 칠 수 있는 공격이 있으면 기다릴 때가 아니다 (AI 평가 YGJY: 공격할 수 있는 애들로 먼저)
    if (afterK && !burrowed && out.slice(start).some((o) => o.plan.kind === 'shoot' || o.plan.kind === 'charge'))
      for (const o of out.slice(start)) if (o.plan.kind === 'ability' && o.plan.option.unit === unit.uid && o.plan.option.ability.id === 'Burrow') o.weight *= 0.3
    spans[spans.length - 1].end = out.length
  }
  // 받는 쪽은 기다린다: 아직 활성화하지 않은 아군이 곧 강화해 줄 유닛은 지금 쏘거나 돌격하지 않게
  if (!focus && game.phase === 'assault')
    for (const sp of spans) {
      const boost = boostFor.get(sp.uid) ?? 0
      if (!boost) continue
      const mine = out.slice(sp.start, sp.end).filter((o) => o.plan.kind === 'shoot' || o.plan.kind === 'charge')
      const k = waitScale(Math.max(0, ...mine.map((o) => o.weight)), boost)
      if (k < 1) for (const o of mine) o.weight *= k
    }
  eagerFirst(out)
  // 전투 단계: 누가 먼저 치나가 승부를 가르니 1등 수를 거의 확정으로 (가중치 비율 무작위의 운을 줄인다)
  if (!focus && game.phase === 'combat' && aiParam(side, 'actOrder') && aiParam(side, 'actCube')) for (const o of out) o.weight = o.weight ** 3
  return out
}

/**
 * 공짜·라운드 끝에 사라지는 카드 효과(그리핀 지원)는 좋은 자리가 있으면 다른 선택보다 먼저 (고를 확률 80%).
 * 유닛마다 같은 카드가 따로 뜨므로 나눠 갖는다. 플레이어는 거의 매 라운드 쓴다 (사용자 2026-12-19)
 */
function eagerFirst(out: AiOption[]): void {
  const isEager = (o: AiOption) => o.plan.kind === 'ability' && !!o.plan.option.eager
  const eager = out.filter(isEager)
  if (!eager.length) return
  const rest = out.filter((o) => !isEager(o)).reduce((n, o) => n + o.weight, 0)
  for (const o of eager) o.weight = Math.max(o.weight, (4 * rest) / eager.length)
}

/** 공세 단계에 적 e가 먼저 활성화하면 u에게 줄 피해: 사격, 또는 닿을 확률 × 돌격 뒤 근접 (해병 vs 저글링: 누가 먼저 치나) */
function assaultHit(game: Game, e: Unit, u: Unit): number {
  if (isEngaged(game, e) && !weaponsFor(e, 'Assault').length) return 0
  let best = 0
  for (const w of weaponsFor(e, 'Assault')) if (!rangedTargetProblem(game, e, u, w)) best = Math.max(best, expectedDamage(game, e, u, w, 'ranged'))
  const melee = weaponsFor(e, 'Combat')[0]
  if (melee && !isEngaged(game, e) && hasTag(e, 'Ground') && hasTag(u, 'Ground')) {
    const p = pAtLeast(Math.ceil(unitDist(e, u) - speedOf(e, game)))
    if (p > 0) best = Math.max(best, p * expectedMeleeIfEngaged(e, u, melee, game))
  }
  return best
}

/**
 * 이 유닛이 행동하기 전에 잃을 몫 (0~1): 아직 활성화하지 않은 적이 먼저 칠 때 줄어들 모형·체력 비율.
 * 전투 단계는 교전 중인 적의 근접, 공세 단계는 이 유닛을 쏘거나 돌격해 올 적 (가장 센 하나 + 나머지 절반)
 */
export function loseBeforeActing(game: Game, unit: Unit): number {
  const hp = unit.models.length * unit.card.stat.hp - unit.damage + shieldHp(unit)
  if (hp <= 0) return 0
  const hits: number[] = []
  if (game.phase === 'combat') {
    for (const e of engagedWith(game, unit)) {
      if (e.activated) continue
      hits.push(Math.max(0, ...weaponsFor(e, 'Combat').map((w) => expectedDamage(game, e, unit, w, 'melee'))))
    }
  } else if (game.phase === 'assault') {
    for (const e of enemiesOf(game, unit.side)) {
      if (e.activated || !e.onField) continue
      hits.push(Math.max(0, assaultHit(game, e, unit)))
    }
  }
  hits.sort((a, b) => b - a)
  const dmg = (hits[0] ?? 0) + 0.5 * hits.slice(1).reduce((n, x) => n + x, 0)
  return Math.min(1, dmg / hp)
}

/** 적 하나가 아직 활성화하지 않았다면 이번 단계에 우리 쪽에 줄 수 있는 가장 큰 피해 가치 (판마다 캐시) */
const foeStrikeCache = new WeakMap<Game, Map<string, number>>()
function foeStrike(game: Game, foe: Unit): number {
  let m = foeStrikeCache.get(game)
  if (!m) foeStrikeCache.set(game, (m = new Map()))
  const hit = m.get(foe.uid)
  if (hit !== undefined) return hit
  let best = 0
  if (!foe.activated && foe.onField)
    for (const u of enemiesOf(game, foe.side)) {
      if (!u.onField) continue
      if (game.phase === 'combat') {
        if (!engagedWith(game, foe).some((x) => x.uid === u.uid)) continue
        for (const w of weaponsFor(foe, 'Combat')) best = Math.max(best, damageValue(u, expectedDamage(game, foe, u, w, 'melee')))
      } else best = Math.max(best, damageValue(u, assaultHit(game, foe, u)))
    }
  m.set(foe.uid, best)
  return best
}

/**
 * 누가 먼저 치나 (사용자 2026-12-24: 선공에 따라 해병이 살거나 다 죽는 파워 싸움, 어디서나 생긴다).
 * 번갈아 활성화하면 결국 모두 행동하니, 순서로 갈리는 몫만 따진다:
 * - 기다리면 잃는 몫: 아직 활성화하지 않은 적이 먼저 치면 이 유닛은 줄어든 힘으로 친다 → 유닛의 모든 선택지 × (1 + 3 × 잃을 비율)
 * - 막는 몫: 아직 활성화하지 않은 적을 먼저 치면 그 적이 되받아칠 힘이 줄어든다 → 그 공격에 (줄일 비율 × 그 적의 한 방 가치)를 더한다
 * - 이미 활성화한 적은 되받아치지도 비켜나지도 않으니 그 적을 치는 건 미뤄도 된다 (이 유닛이 맞을 몫만 남는다: 바닥값 + 3 × 잃을 비율)
 * 전투 단계는 이 판단이 거의 전부라서 끝에서 가중치를 세제곱해 운에 맡기지 않는다 (aiOptions)
 */
function actFirst(game: Game, unit: Unit, opts: AiOption[]): void {
  const k = aiParam(unit.side, 'actOrder')
  if (!k) return
  const kind = game.phase === 'combat' ? 'melee' : 'shoot'
  const lost = loseBeforeActing(game, unit)
  const scale = 1 + k * aiParam(unit.side, 'actLost') * lost
  let bestCut = 0
  for (const o of opts) {
    o.weight *= scale
    if (o.plan.kind !== kind) continue
    const t = getUnit(game, o.plan.target)
    if (t.activated) {
      // 그 적은 이제 움직이지도 되받아치지도 않는다: 미뤄도 잃는 건 이 유닛이 맞을 몫뿐 (1 + 3×잃을 몫 → 바닥값 + 3×잃을 몫)
      const floor = kind === 'melee' ? 0.15 : 0.3
      o.weight *= 1 + k * ((floor + aiParam(unit.side, 'actLost') * lost) / scale - 1)
      continue
    }
    const hp = t.models.length * t.card.stat.hp - t.damage + shieldHp(t)
    const n = o.plan.kind === 'melee' ? o.plan.models?.length : undefined
    const cut = hp > 0 ? Math.min(1, expectedDamage(game, unit, t, o.plan.weapon, kind === 'melee' ? 'melee' : 'ranged', n) / hp) : 0
    const add = k * 2 * aiParam(unit.side, 'actCut') * cut * foeStrike(game, t)
    o.weight += add
    bestCut = Math.max(bestCut, add)
  }
  // 쏘기 전에 쓰는 능력 (헤드샷 등): 이어서 할 공격이 적의 힘을 깎는 몫을 같이 받는다
  if (bestCut > 0) for (const o of opts) if (o.plan.kind === 'ability' && !o.plan.option.place && !AFTER_ACT.has(o.plan.option.ability.id)) o.weight += bestCut
}

/**
 * 활성화 순서 (번갈아 활성화하는 게임의 템포, 사용자 2026-12-19). 유닛의 모든 선택지에 곱한다.
 * - 아직 활성화하지 않은 적에게 위협받는 유닛은 먼저: 맞기 전에 쏘거나 빠진다 (이동·공세 단계)
 * - 붙지 않은 근접형은 이동 단계에서 아껴 둔다: 적이 먼저 움직인 뒤 다가가야 다음 돌격이 가깝다
 * aiParam 'tempo'로 세기 (0이면 끔)
 */
function tempoScale(game: Game, unit: Unit): number {
  const k = aiParam(unit.side, 'tempo')
  if (!k || !unit.onField || game.phase === 'combat' || isEngaged(game, unit)) return 1
  if (!enemiesOf(game, unit.side).some((e) => !e.activated)) return 1
  const g: Game = { ...game, units: game.units.filter((u) => u.side === unit.side || !u.onField || !u.activated) }
  const threat = Math.min(4, exposure(g, unit, unit.models))
  let m = 1 + 0.15 * threat
  if (game.phase === 'movement' && weaponsFor(unit, 'Combat').length && !prefersRanged(unit) && threat < 0.5) m *= 0.7
  return 1 + k * (m - 1)
}

/**
 * 다중 대상 돌격 (8.7.7 1단계): 서로 붙어 있는 적 둘에게 함께 돌격. 대표 모형이 둘 모두의 1″ 안에 닿아야 해서 더 어렵지만,
 * 붙으면 두 유닛을 함께 묶고 충격을 나눠 준다. 가치 = 확률 × (더 나은 쪽 가치 + 다른 쪽 가치의 40%).
 * single: 적마다 혼자 돌격해 붙었을 때의 가치 (확률을 빼고)
 */
function multiChargeOptions(game: Game, unit: Unit, single: Map<string, number>): AiOption[] {
  const out: AiOption[] = []
  const ids = [...single.keys()]
  const reach = 2 * ENGAGE + 2 * Math.max(unit.base.a, unit.base.b) + 0.05
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const a = getUnit(game, ids[i])
      const b = getUnit(game, ids[j])
      // 대표 모형 하나가 둘 모두의 1″ 안에 들 수 있을 만큼 가까운 적끼리만
      if (unitDist(a, b) > reach) continue
      if (chargeProblem(game, unit, [a, b])) continue
      const p = chargeOdds(game, unit, [a, b]).p
      const va = single.get(a.uid) ?? 0
      const vb = single.get(b.uid) ?? 0
      const v = p * (Math.max(va, vb) + 0.4 * Math.min(va, vb))
      // 더 가치 있는 쪽을 첫 대상으로
      const pair = va >= vb ? [a.uid, b.uid] : [b.uid, a.uid]
      if (v > 0) out.push({ plan: { kind: 'charge', unit: unit.uid, target: pair[0], targets: pair }, weight: v * planParam(game, unit, 'charge') })
    }
  return out
}

/**
 * 돌격을 돕는 능력(대사촉진: 돌격 거리 2D6, 아드레날린 과부하: 충격 +1)은 돌격과 경쟁하지 않고 돌격 전에 붙여 쓴다.
 * 같은 유닛의 돌격 후보가 있으면 그 돌격 가치에 맞춰 가중치를 올린다 (쓴 뒤에도 같은 활성화에서 돌격한다)
 */
function chargeBuffs(mine: AiOption[]): void {
  const best = Math.max(0, ...mine.filter((o) => o.plan.kind === 'charge').map((o) => o.weight))
  if (best <= 0) return
  for (const o of mine) {
    if (o.plan.kind !== 'ability') continue
    const rule = o.plan.option.ability.rule.en
    const share = /Charge Distance/i.test(rule) ? 1 : /IMPACT/i.test(rule) ? 0.8 : 0
    if (share) o.weight = Math.max(o.weight, best * share)
  }
}

/** 돌격만 돕는 능력이면 (펼쳐진 발톱, 대사촉진 등) */
const chargeBuff = (o: AiOption) => o.plan.kind === 'ability' && CHARGE_ONLY.has(o.plan.option.ability.id)

/**
 * 돌격을 돕는 능력은 돌격할 때만 쓴다 (사용자 2026-12-18: 돌격하지도 않을 케리건이 펼쳐진 발톱을 썼다).
 * 아직 안 썼으면: 돌격이 이 유닛의 가장 나은 행동의 절반 이상으로 쓸 만할 때만 남긴다.
 * 이미 썼으면 (이번 라운드 표시가 남아 있으면): 돌격할 수 있는 한 돌격만 고른다.
 */
function chargeCommit(out: AiOption[], start: number, unit: Unit): void {
  const mine = out.slice(start)
  const charges = mine.filter((o) => o.plan.kind === 'charge')
  const committed = [...CHARGE_ONLY].some((id) => hasFlag(unit, id))
  let keep: (o: AiOption) => boolean
  if (committed && charges.length) keep = (o) => o.plan.kind === 'charge' || (o.plan.kind === 'ability' && !chargeBuff(o))
  else {
    // 돌격이 다른 행동만큼 (가장 나은 행동의 절반 이상) 쓸 만할 때만: 쓰고 나면 돌격하기로 정한 것이다
    const best = Math.max(0, ...mine.filter((o) => o.plan.kind !== 'ability').map((o) => o.weight))
    const bestCharge = Math.max(0, ...charges.map((o) => o.weight))
    if (bestCharge > 0 && bestCharge >= best * 0.5) return
    keep = (o) => !chargeBuff(o)
  }
  const kept = mine.filter(keep)
  out.splice(start, mine.length, ...kept)
}

/** 이 강화가 원거리 무기에만 붙는지 ('ranged' 또는 공세 단계 무기 id만) */
function rangedOnlyBoost(unit: Unit, b: WeaponBoost): boolean {
  if (b.weapons === 'ranged') return true
  if (!Array.isArray(b.weapons) || !b.weapons.length) return false
  const ranged = new Set(weaponsFor(unit, 'Assault').map((w) => w.id))
  return b.weapons.every((id) => ranged.has(id))
}

/**
 * 원거리 무기만 강화하는 능력이면 (발사 공격, 보병 무기, 공명 파열포 등).
 * 목록에 없는 능력도 써 보고 새로 붙는 강화가 모두 원거리 무기용이면 같다고 본다
 * (사용자 2026-12-19: 쏠 대상이 없는 사도가 공명 파열포로 황혼 의회를 소모하고 질주만 했다).
 */
function rangedBuff(o: AiOption, game: Game, unit: Unit): boolean {
  if (o.plan.kind !== 'ability') return false
  if (RANGED_ONLY.has(o.plan.option.ability.id)) return true
  if (o.plan.option.unit !== unit.uid) return false
  let after: Unit
  try {
    after = getUnit(o.plan.option.apply(game), unit.uid)
  } catch {
    return false
  }
  const before = new Set(unit.boosts ?? [])
  const added = (after.boosts ?? []).filter((b) => !before.has(b))
  return added.length > 0 && added.every((b) => rangedOnlyBoost(unit, b))
}

/**
 * 원거리 무기 강화 카드는 쏠 때만 쓴다 (사용자 2026-12-19: 쏘지도 않을 히드라가 발사 공격으로 히드라리스크 굴 카드를 소모했다 = 카드를 버린 셈).
 * 아직 안 썼으면: 쏠 대상이 있고 사격이 이 유닛의 가장 나은 행동의 절반 이상일 때만 남긴다.
 * 이미 썼으면 (첫 원거리 무기 강화가 남아 있으면): 쏠 수 있는 한 사격만 고른다 (이동·돌격·임무 행동 대신).
 */
function rangedCommit(out: AiOption[], start: number, unit: Unit, game: Game): void {
  const mine = out.slice(start)
  const shots = mine.filter((o) => o.plan.kind === 'shoot')
  const committed = (unit.boosts ?? []).some((b) => (b.once && RANGED_ONLY.has(b.name.en)) || rangedOnlyBoost(unit, b))
  const isBuff = (o: AiOption) => rangedBuff(o, game, unit)
  let keep: (o: AiOption) => boolean
  if (committed && shots.length) keep = (o) => o.plan.kind === 'shoot' || (o.plan.kind === 'ability' && !isBuff(o))
  else {
    const best = Math.max(0, ...mine.filter((o) => o.plan.kind !== 'ability').map((o) => o.weight))
    const bestShot = Math.max(0, ...shots.map((o) => o.weight))
    if (bestShot > 0 && bestShot >= best * 0.5) return
    keep = (o) => !isBuff(o)
  }
  out.splice(start, mine.length, ...mine.filter(keep))
}

/**
 * 상성 우선: 같은 유닛의 공격 중 무기 상성이 대상과 맞는 것이 있으면 그쪽을 크게 앞세운다
 * (예: 경장갑 상성인 해병은 중장갑보다 경장갑 대상을 먼저).
 */
function surgeFirst(opts: AiOption[], game: Game): AiOption[] {
  const match = (o: AiOption) => {
    const pl = o.plan
    if (pl.kind !== 'shoot' && pl.kind !== 'melee') return false
    const t = game.units.find((u) => u.uid === pl.target)
    return !!t && pl.weapon.stat.surge.length > 0 && surgeMatches(pl.weapon, t)
  }
  // 무기마다 따로: 상성 유형이 있는 무기만 대상을 가린다
  const byWeapon = new Map<string, AiOption[]>()
  for (const o of opts) {
    const pl = o.plan as { weapon: WeaponProfile }
    byWeapon.set(pl.weapon.id, [...(byWeapon.get(pl.weapon.id) ?? []), o])
  }
  return opts.map((o) => {
    const group = byWeapon.get((o.plan as { weapon: WeaponProfile }).weapon.id)!
    if (!group.some(match)) return o
    return { ...o, weight: o.weight * (match(o) ? 1.5 : 0.25) }
  })
}

export function expectedMeleeIfEngaged(unit: Unit, target: Unit, base: WeaponProfile, game?: Game): number {
  // 조건부 지속 능력(우리는 하나다: 다른 아군과 교전 중인 적이면 정밀(2) 등)을 반영한 무기
  const w = game ? effectiveWeapon(game, unit, target, base).weapon : base
  const roa = typeof w.stat.roa === 'number' ? w.stat.roa : 1
  const dice = unit.models.length * roa
  const pHit = pAtLeast(parseTarget(w.stat.hit) ?? 4)
  const prec = keywordNums(w, 'PRECISION')?.[0] ?? 0
  const hits = dice * pHit + Math.min(prec, dice * (1 - pHit))
  const dmg = hits * (1 - pAtLeast(game ? hitsArmTarget(game, target) : (parseTarget(target.card.stat.arm) ?? 7))) * (pierceDamage(w, target) ?? w.stat.dmg)
  return Math.min(target.models.length * target.card.stat.hp, dmg)
}

/** 가치 없다고 보는 가중치: 이동·위치 사수는 PASS_MOVE × passFirst 아래, 공격은 PASS_ATTACK 아래, 능력·전개·임무 행동은 PASS_OTHER 아래 */
export const PASS_MOVE = 0.3
const PASS_ATTACK = 0.15
const PASS_OTHER = 0.05

/**
 * 먼저 패스 (사용자 2026-12-24: '가치 없는 행동은 하지 않는다'). 가장 먼저 패스한 쪽이 다음 단계 선공 마커를 가져간다 (8.4.2, 8.6.2).
 * 상대가 아직 패스하지 않았는데 남은 유닛이 모두 할 만한 게 없으면 (능력 없이 위치 사수, 마커 안에서 조금 움직이기 등) 그 행동 대신 먼저 패스한다.
 * 상대가 먼저 패스했으면 얻을 게 없으니 하던 대로. 전투 단계는 다음이 통제 단계라 먼저 패스해도 얻는 게 없다.
 * 잠복 같은 능력, 전개, 임무 행동, 쓸 만한 공격은 가치 있는 행동으로 본다.
 */
export function passFirst(game: Game, side: Side, options: AiOption[]): boolean {
  const k = aiParam(side, 'passFirst')
  if (!k || (game.phase !== 'movement' && game.phase !== 'assault')) return false
  if (game.passed.length || game.forcedNext || game.bonusTurn === side) return false
  return options.every((o) => {
    const kind = o.plan.kind
    if (kind === 'move' || kind === 'hold') return o.weight < PASS_MOVE * k
    if (kind === 'shoot' || kind === 'charge' || kind === 'melee') return o.weight < PASS_ATTACK
    return o.weight < PASS_OTHER
  })
}

/** 가중치 비율대로 하나를 고른다. 고를 것이 없으면 패스 (전투 단계는 패스 대신 위치 사수). 가치 없는 행동만 남았으면 먼저 패스 (passFirst) */
export function aiPlan(game: Game, side: Side, rng: Rng = decisionRng, focus?: string, trace?: { options: AiOption[] }): AiPlan {
  const options = aiOptions(game, side, focus).filter((o) => o.weight > 0)
  if (trace) trace.options = options
  if (!focus && options.length && passFirst(game, side, options)) return { kind: 'pass' }
  if (!options.length) {
    if (focus) return { kind: 'hold', unit: focus }
    const left = eligibleUnits(game, side)
    if (game.phase === 'combat' && left.length) return { kind: 'hold', unit: left[0].uid }
    // 곧바로 행동할 유닛(카사르 디 템플라리)이 할 게 없으면 그 행동만 넘기고, 패스로 단계를 끝내지 않는다
    if (game.forcedNext && left.some((u) => u.uid === game.forcedNext?.uid)) return { kind: 'hold', unit: game.forcedNext.uid }
    return { kind: 'pass' }
  }
  const total = options.reduce((s, o) => s + o.weight, 0)
  let r = rng() * total
  for (const o of options) {
    r -= o.weight
    if (r <= 0) return o.plan
  }
  return options[options.length - 1].plan
}

/**
 * 여러 적과 교전 중인 근접 공격 (8.8.1 4단계): 아직 치지 않은 모형마다 칠 적을 나눈다.
 * 한 적만 칠 수 있는 모형은 그 적, 여럿을 칠 수 있는 모형은 한 기씩 늘렸을 때 가치가 가장 많이 오르는 적에게
 * (피해 가치 + 상대 위협, 대상 체력을 넘는 몫은 셈하지 않는다). 사용자 2026-12-19: 중장갑 불곰보다 해병·의무관.
 */
export function meleeAssign(game: Game, unit: Unit, w: WeaponProfile): Map<string, number[]> {
  const foes = meleeTargets(game, unit, w)
  const armed = armedModels(unit, w, unit.models).map((m) => m.id)
  const can = new Map<string, Set<number>>(foes.map((e) => [e.uid, new Set<number>(freshMeleeIds(game, unit, e, armed))]))
  const out = new Map<string, number[]>(foes.map((e) => [e.uid, []]))
  const ids: number[] = [...new Set<number>([...can.values()].flatMap((s) => [...s]))]
  const flex: number[] = []
  for (const id of ids) {
    const opts = foes.filter((e) => can.get(e.uid)!.has(id))
    if (opts.length === 1) out.get(opts[0].uid)!.push(id)
    else flex.push(id)
  }
  const value = (e: Unit, n: number) => (n > 0 ? attackWeight(game, unit, e, w, 'melee', n) : 0)
  for (const id of flex) {
    let best: Unit | null = null
    let gain = -Infinity
    for (const e of foes) {
      if (!can.get(e.uid)!.has(id)) continue
      const n = out.get(e.uid)!.length
      const g = value(e, n + 1) - value(e, n)
      if (g > gain) {
        gain = g
        best = e
      }
    }
    if (best) out.get(best.uid)!.push(id)
  }
  return out
}

/** 이번 활성화에 아직 쓸 수 있는 무기: 보조 무기(SIDEARM)는 따로, 나머지 무기는 하나만 (8.7.3, 11장) */
export function remainingWeapons(game: Game, unit: Unit, used: string[]): WeaponProfile[] {
  const all = weaponsFor(unit, game.phase === 'combat' ? 'Combat' : 'Assault')
  const isSide = (w: WeaponProfile) => w.stat.keyword.some((k) => k.name === 'SIDEARM')
  // 모형마다 주 무기는 하나 (8.7.3). 이미 주 무기를 쏜 모형 말고 이 무기를 든 모형이 남아 있으면 따로 쏜다
  // (전문가 무기 9.1.7: AGG-12 모형은 소총 묶음과 따로)
  // 근접전 (8.8.1 4단계): 여러 적과 교전하면, 아직 치지 않은 모형이 칠 수 있는 적이 남아 있는 동안 같은 무기로 다른 적을 친다
  if (game.phase === 'combat') return all.filter((w) => (isSide(w) ? !used.includes(w.id) : meleeTargets(game, unit, w).length > 0))
  const fired = new Set(all.filter((w) => used.includes(w.id) && !isSide(w)).flatMap((w) => armedModels(unit, w, unit.models).map((m) => m.id)))
  return all.filter((w) => !used.includes(w.id) && (isSide(w) || armedModels(unit, w, unit.models).some((m) => !fired.has(m.id))))
}

/** 무기 하나를 쓴 뒤, 남은 무기(보조 무기 등)로 이어서 할 공격. 쓸 만한 게 없으면 null */
export function aiFollowUpAttack(game: Game, uid: string, used: string[], rng: Rng = decisionRng): AiPlan | null {
  const unit = game.units.find((u) => u.uid === uid)
  if (!unit || !unit.onField || !alive(unit) || isBurrowed(unit)) return null
  const melee = game.phase === 'combat'
  const options: AiOption[] = []
  for (const w of remainingWeapons(game, unit, used))
    for (const e of melee ? meleeTargets(game, unit, w) : enemiesOf(game, unit.side)) {
      if (!melee && rangedTargetProblem(game, unit, e, w)) continue
      const mine = melee ? meleeAssign(game, unit, w).get(e.uid) : undefined
      if (melee && !mine?.length) continue
      const v = attackWeight(game, unit, e, w, melee ? 'melee' : 'ranged', mine?.length)
      if (v > 0) options.push({ plan: melee ? { kind: 'melee', unit: uid, target: e.uid, weapon: w, models: mine } : { kind: 'shoot', unit: uid, target: e.uid, weapon: w }, weight: v })
    }
  if (!options.length) return null
  const ranked = surgeFirst(options, game)
  const total = ranked.reduce((s, o) => s + o.weight, 0)
  let r = rng() * total
  for (const o of ranked) if ((r -= o.weight) <= 0) return o.plan
  return ranked[ranked.length - 1].plan
}

/**
 * 감염 퍼뜨리기가 아직 남았는지 (스투코프가 기다릴 이유): 아직 활성화하지 않은 다른 아군이 감염 퍼뜨리기를 이번 라운드에 안 썼고,
 * 쓸 자원이 있고, 닿을 만한 곳(8″ + 속도)에 감염되지 않은 적이 있으면. 다 끝났으면 다른 유닛이 남아 있어도 기다리지 않는다 (사용자 2026-12-20)
 */
export function infestPending(game: Game, stukov: Unit): boolean {
  if (resourcesReady(game, stukov.side) <= 0) return false
  const foes = enemiesOf(game, stukov.side).filter((e) => !isInfested(e))
  return game.units.some(
    (f) =>
      f.side === stukov.side &&
      f.uid !== stukov.uid &&
      f.onField &&
      alive(f) &&
      !f.activated &&
      hasAbility(f, 'Spread Infestation') &&
      !f.activesUsed?.includes('Spread Infestation') &&
      foes.some((e) => unitDist(f, e) <= 8 + speedOf(f, game)),
  )
}

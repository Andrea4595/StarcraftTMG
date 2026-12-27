/**
 * 반응형 능력 (기본 규칙서 2.7.3, 10.4, 10.5). 정해진 순간(트리거)이 오면 그때 쓸 수 있는 반응을 모두 모은다.
 * - 이름별로 유닛당 라운드에 한 번 (REPEATABLE 제외), 플레이어당 활성화마다 한 번
 * - 비용은 준비된 카드를 소모해 낸다 (10.5.1). 카드에 적힌 반응은 그 카드를 소모한다 (10.5.2)
 * - 같은 순간에 둘 다 쓰려 하면 활성 플레이어가 먼저 (10.4)
 * - 반응 불가(INSTANT) 무기 공격에는 적이 반응할 수 없다 (11장)
 * 사람 쪽은 화면이 쓸지 묻고, 자동 상대는 weight(전술적 이득)로 무작위로 고른다.
 */
import { withDamageSource } from './damageLog'
import { decisionRng } from './rng'
import type { Rule, RuleAbility, TacticalCard, WeaponProfile } from '../types'
import { applyDirectDamage, hasKeyword, rangedTargetProblem, hitsLogged } from './attack'
import { abilitiesOff, addBoost, addFlag, hasStatus, heal, isStructure, passiveEvade, sizeOf, unitSees, withStatus } from './abilities'
import { CHEAP_FODDER_PTS, canBurrow, consumeFodder, distFrom, lungeMove, modelPts, removeOneModel, setBurrowed, tokenDist } from './zerg'
import { contactFor, empowered, applyZealousRound, feedbackAfter, zealousRoundOk } from './protoss'
import { currentSupply, returnToReserves } from './game'
import { expectedDamage } from './ai'
import { addLog, getUnit, other, updateUnit } from './game'
import { alive, baseDist, hasTag, speedOf, unitDist } from './geometry'
import { parseTarget } from '../roster/combatCalc'
import type { AttackMods, AttackRoll, CardState, ChargeRoll, Game, ImpactAbility, Rng, Side, Unit, UnitMod, WeaponBoost } from './types'
import { chargeNeed } from './charge'
import { cantReturnToReserves, cardDiscount, infestedBy } from './cards'

export type Trigger =
  /** 공격 선언·대상 지정 (원거리: 사격 선언, 근접: 근접 공격 선언) */
  | { kind: 'targeted'; attack: 'ranged' | 'melee'; attacker: string; target: string; weapon: WeaponProfile }
  /** 방어 굴림 직전 */
  | { kind: 'beforeArmour'; roll: AttackRoll }
  /** 회피 굴림 직전 */
  | { kind: 'beforeEvade'; roll: AttackRoll }
  /** 피해를 받을 때 (배분 전) */
  | { kind: 'damage'; roll: AttackRoll }
  /** 공격을 모두 처리한 직후 */
  | { kind: 'attackDone'; roll: AttackRoll; removed: number }
  /** 유닛의 현재 인구수가 줄었을 때. destroyedOnly: 인구수 0인 유닛이 파괴됐다 (인구수는 줄지 않음: 감염만 해당) */
  | { kind: 'supplyReduced'; unit: string; destroyedOnly?: true }
  /** 돌격 선언 */
  | { kind: 'chargeDeclared'; unit: string; target: string; targets?: string[] }
  /** 돌격 거리 주사위를 굴린 뒤 */
  | { kind: 'chargeRolled'; roll: ChargeRoll }
  /** 돌격 성공 직후 */
  | { kind: 'chargeDone'; unit: string; target: string; targets?: string[] }
  /** 다중 대상 돌격: 여러 대상과 교전한 모형의 충격을 나눈다 (8.7.7). 반응이 아니라 돌격한 쪽의 선택 (flow.ts가 직접 묻는다) */
  | { kind: 'impactSplit'; unit: string; targets: string[] }
  /** 약화 효과를 받을 때 */
  | { kind: 'debuffed'; unit: string }
  /** 유닛이 활성화를 마쳤을 때 */
  | { kind: 'activationEnded'; unit: string }
  /** 활성화 밖에서 예비 병력의 유닛이 전장에 들어왔을 때 (라운드 종료 시 표지·수송선 전개, 까꿍!) */
  | { kind: 'entered'; unit: string }
  /** 대표 모형이 이동·이탈·질주를 마쳤을 때 */
  | { kind: 'moveEnded'; unit: string }
  /** 배치(PLACE) 효과를 마쳤을 때 */
  | { kind: 'placed'; unit: string }
  /** 라운드 시작 (이동 단계 첫 활성화 전): '게임당 1회'처럼 라운드 처음에 쓸지 정하는 카드 능력 */
  | { kind: 'roundStart' }
  /** 은신 상태를 잃었을 때 */
  | { kind: 'hiddenLost'; unit: string }

export interface ReactionEffect {
  /** 흡수(파멸충): 비용 1을 이 아군 유닛 모형 1기로 낸다 */
  consume?: string
  /** 고급 훈련 과정·선조의 지혜: 지원 유닛 반응의 비용 -1 (라운드에 한 번, 카드는 소모하지 않음) */
  cardCut?: true
  /** 선공 마커를 가져온다 (테란의 끈기) */
  firstClaim?: Side
  /** 공격 계산에 더할 것 */
  mods?: AttackMods
  /** 공격 대상을 바꾼다 (영웅의 결의) */
  redirect?: string
  /** 돌격 거리 */
  charge?: { bonus?: number; extraDie?: true }
  /** 유닛에 강화·약화를 붙인다 */
  addMod?: { unit: string; mod: UnitMod }
  /** 약화를 모두 지운다 */
  cleanse?: string
  /** 다중 대상 돌격의 충격 나누기: 대상 uid → 모형 수 */
  impactSplit?: Record<string, number>
  /** 충격 굴림을 한 번 더 */
  impact?: { unit: string; target: string; impact: ImpactAbility }
  /** 다른 유닛이 바로 피해를 받는다 (희생) */
  directDamage?: { unit: string; amount: number }
  /** 광전사 열성의 원으로 직접 피해 2를 0으로 (활성화 처리) */
  zealousRound?: string
  /** 소모한 비고유 카드 한 장을 준비 상태로 */
  readyCard?: true
  /** 이 유닛을 활성화한 것으로 친다 (광신의 일격) */
  activate?: string
  /** 바로 원거리 공격 (경계 사격) */
  attack?: { attacker: string; target: string; weapon: WeaponProfile }
  /** 상태를 준다 (감염: 약화로 친다) */
  status?: { unit: string; add: string }
  /** 공격한 적 쪽으로 이동 (돌진) */
  lunge?: { unit: string; toward: string }
  /** 주변 적에게 명중 X(1) (자폭) */
  blast?: { unit: string; n: number }
  /** 예비 병력으로 복귀 (오메가 망) */
  toReserves?: string
  /** 표시를 붙인다 (번개 질주: 두 번째 돌격 준비) */
  flags?: { unit: string; add: string[] }
  /** 명중 X(Y) (광자 과충전) */
  hits?: { unit: string; n: number; dmg: number }
  /** 잠복을 얻거나 잃는다 (야수의 본능) */
  burrow?: { unit: string; on: boolean }
  /** 치유(X) (그림자 장막) */
  heal?: { unit: string; x: number }
  /** 무기 강화 (네라짐의 힘: 첫 무기 치명타) */
  boost?: { unit: string; boost: WeaponBoost }
  /** 이 유닛을 전장에서 없앤다 (점 방어 레이저) */
  vanish?: string
  /** 붙어서 근접 공격한 뒤 사라진다 (근접 폭발) */
  explode?: { unit: string; target: string }
}

export interface ReactionOption {
  /** 같은 목록 안에서 고유 */
  id: string
  side: Side
  ability: RuleAbility
  /** 능력이 적힌 유닛(uid) 또는 카드(key) */
  unit?: string
  card?: string
  sourceName: Rule
  /** 자원 비용 (카드 능력은 그 카드를 소모) */
  cost: number
  /** 효과를 받는 유닛 (화면 안내) */
  about?: string
  /** 한 줄 설명 */
  summary: Rule
  effect: ReactionEffect
  /** 자동 상대의 가중치 (전술적 이득) */
  weight: number
  /** 사람이 고른, 비용을 낼 카드 */
  payWith?: string[]
}

const pAtLeast = (t: number) => (t >= 7 ? 0 : t <= 1 ? 1 : (7 - t) / 6)
const repeatable = (a: RuleAbility) => /REPEATABLE/.test(a.rule.en)

/** 트리거가 공격이면 공격하는 쪽 */
function attackerSide(game: Game, trig: Trigger): Side | null {
  switch (trig.kind) {
    case 'targeted':
      return getUnit(game, trig.attacker).side
    case 'beforeArmour':
    case 'beforeEvade':
    case 'damage':
    case 'attackDone':
      return game.units.find((u) => u.uid === trig.roll.attacker)?.side ?? null
    default:
      return null
  }
}

function weaponOf(trig: Trigger): WeaponProfile | null {
  if (trig.kind === 'targeted') return trig.weapon
  if (trig.kind === 'beforeArmour' || trig.kind === 'beforeEvade' || trig.kind === 'damage') return trig.roll.weapon
  return null
}

/** 준비된 카드의 자원 합 (카드 능력을 쓰는 그 카드는 뺀다) */
export function resourcesReady(game: Game, side: Side, except?: string): number {
  return (game.cards?.[side] ?? []).filter((c) => c.ready && c.key !== except).reduce((n, c) => n + c.card.resource, 0)
}

/**
 * 남은 자원을 이번 라운드 안에 쓰라는 압력 (사용자 요청 2026-12-17: 전술 카드는 라운드마다 적절한 곳에 최대한 다 쓴다).
 * 준비된 자원 ÷ 이번 라운드에 남은 활성화 기회. 1이면 남은 기회마다 1씩 써야 다 쓴다. 카드는 라운드 끝에 다시 준비되므로
 * 남긴 자원은 그냥 버린 것이다.
 */
export function cardPressure(game: Game, side: Side): number {
  const r = resourcesReady(game, side)
  if (r <= 0) return 0
  const own = game.units.filter((u) => u.side === side && alive(u) && !isStructure(u) && (u.onField || game.phase === 'movement'))
  const waiting = own.filter((u) => !u.activated).length
  const later = game.phase === 'movement' ? 1.5 : game.phase === 'assault' ? 0.3 : 0
  return r / Math.max(1, waiting + own.length * later)
}

/**
 * 비용을 낼 카드를 고른다 (10.5.1): 남는 자원이 가장 적게. 같으면 반응·능력이 적힌 카드를 아낀다.
 * 낼 수 없으면 null
 */
/** 비용을 낼 수 있는 준비된 자원 카드 (사람이 고를 후보) */
export function payableCards(game: Game, side: Side, except?: string): CardState[] {
  return (game.cards?.[side] ?? []).filter((c) => c.ready && c.key !== except && c.card.resource > 0)
}

/**
 * 사람에게 낼 카드를 물어볼지: 비용이 있고 낼 수 있으면 언제나 묻는다. 낼 수 있는 카드가 딱 맞게 남아 있어도
 * 어떤 카드가 소모되는지 보고 쓰지 않기로 할 수 있어야 한다 (사용자 2026-12-18)
 */
export function hasPayChoice(game: Game, side: Side, cost: number, except?: string): boolean {
  if (cost <= 0) return false
  return !!chooseCards(game, side, cost, except)
}

/**
 * 비용을 낼 카드. 사람이 고른 카드(payWith)가 준비 상태이고 비용을 채우면 그대로, 아니면 남는 자원이 가장 적게
 * 자동으로 고른다 (10.5)
 */
export function chooseCards(game: Game, side: Side, cost: number, except?: string, payWith?: string[]): CardState[] | null {
  if (cost <= 0) return []
  if (payWith) {
    const set = payableCards(game, side, except).filter((c) => payWith.includes(c.key))
    const sum = set.reduce((a, c) => a + c.card.resource, 0)
    // 한 장을 빼도 모자라지 않으면 필요 이상으로 고른 것: 받지 않고 자동으로 고른다
    if (set.length === payWith.length && sum >= cost && !set.some((c) => sum - c.card.resource >= cost)) return set
  }
  const ready = (game.cards?.[side] ?? []).filter((c) => c.ready && c.key !== except && c.card.resource > 0)
  let best: { set: CardState[]; waste: number; keep: number } | null = null
  const n = Math.min(ready.length, 12)
  for (let mask = 1; mask < 1 << n; mask++) {
    const set = ready.filter((_, i) => mask & (1 << i))
    const sum = set.reduce((a, c) => a + c.card.resource, 0)
    if (sum < cost) continue
    const waste = sum - cost
    // 능력이 적힌 카드는 아낀다. 공짜 활성 능력(그리핀 지원 등)이 있는 카드는 더 아낀다: 내면 이번 라운드에 그 능력을 못 쓴다
    const keep = set.reduce((a, c) => a + (c.card.cardAbilities.some((x) => x.type === 'Active' && x.cost === 0) ? 3 : c.card.cardAbilities.length > 0 ? 1 : 0), 0)
    if (!best || waste < best.waste || (waste === best.waste && (set.length < best.set.length || (set.length === best.set.length && keep < best.keep))))
      best = { set, waste, keep }
  }
  return best?.set ?? null
}

/** 카드 상태를 바꾼다 */
function setCards(game: Game, side: Side, keys: string[], ready: boolean): Game {
  if (!game.cards) return game
  return { ...game, cards: { ...game.cards, [side]: game.cards[side].map((c) => (keys.includes(c.key) ? { ...c, ready } : c)) } }
}

const friendlies = (game: Game, side: Side) => game.units.filter((u) => u.side === side && u.onField && alive(u))

/** 유닛의 반응형 능력 (사용 가능 여부는 따로 본다) */
function unitReactions(unit: Unit): RuleAbility[] {
  return unit.card.abilities.filter((a): a is RuleAbility => a.kind === 'rule' && (a.type === 'Reaction' || PASSIVE_PROMPTS.includes(a.id)))
}
/** '~할 수 있다'인 지속 능력: 반응처럼 그 순간 쓸지 묻는다 (반응 횟수에는 세지 않는다) */
const PASSIVE_PROMPTS = ['Omega Network', 'Bloodshard Monument', 'Proximity Detonation', 'Point Defense Laser']
/** 반응은 아니지만 정해진 순간에 쓸지 묻는 카드 능력 (반응 횟수에는 세지 않는다) */
const CARD_PROMPTS = ['Terran Tenacity']
function cardReactions(card: TacticalCard): RuleAbility[] {
  return card.cardAbilities.filter((a) => a.type === 'Reaction' || CARD_PROMPTS.includes(a.id))
}

const PHASE_OF: Record<string, string> = { movement: 'Movement', assault: 'Assault', combat: 'Combat' }

/** 능력 하나가 이 트리거에 쓸 수 있는 선택지 (조건이 맞지 않으면 빈 목록) */
type Handler = (ctx: { game: Game; side: Side; trig: Trigger; unit?: Unit; card?: CardState; ability: RuleAbility }) => Omit<ReactionOption, 'id' | 'side' | 'ability' | 'unit' | 'card' | 'sourceName' | 'cost'>[]

const nm = (u: Unit) => u.card.name

/** 원거리·근접 공격의 기대 피해 (가중치용) */
function attackExpect(game: Game, trig: Extract<Trigger, { kind: 'targeted' }>): number {
  return expectedDamage(game, getUnit(game, trig.attacker), getUnit(game, trig.target), trig.weapon, trig.attack)
}

/** 방어 굴림 앞 반응: 강인함·경감 카드 */
function armourCard(test: (u: Unit) => boolean, tough: number, dodge: number, needShield = false): Handler {
  return ({ game, side, trig }) => {
    if (trig.kind !== 'beforeArmour') return []
    const target = getUnit(game, trig.roll.target)
    if (target.side !== side || !test(target) || (needShield && !target.shielded)) return []
    const toArmour = trig.roll.hits - trig.roll.surged
    const useful = (tough > 0 && toArmour > 0) || (dodge > 0 && trig.roll.surged > 0)
    if (!useful) return []
    const pFail = 1 - pAtLeast(trig.roll.armTarget)
    const saved = Math.min(tough, toArmour * pFail) + Math.min(dodge, trig.roll.surged) * (1 - pFail)
    const parts: string[] = []
    const partsEn: string[] = []
    if (tough) {
      parts.push(`강인함(${tough})`)
      partsEn.push(`TOUGH (${tough})`)
    }
    if (dodge) {
      parts.push(`경감(${dodge})`)
      partsEn.push(`DODGE (${dodge})`)
    }
    return [
      {
        about: target.uid,
        summary: { ko: `${target.card.name.ko}: 이번 방어 굴림에 ${parts.join('·')}`, en: `${target.card.name.en}: ${partsEn.join(' and ')} for this Armour Roll` },
        effect: { mods: { tough: tough || undefined, dodge: dodge || undefined } },
        weight: saved * trig.roll.damagePer,
      },
    ]
  }
}

/** 피해 감소 반응 */
function damageReduce(roll: AttackRoll, reduce: number): number {
  return Math.min(reduce, roll.totalDamage)
}

const HANDLERS: Record<string, Handler> = {
  /* ── 공격 대상이 될 때 ── */
  'Improved Barrier': ({ game, trig, unit }) => {
    if (trig.kind !== 'targeted' || !unit || trig.target !== unit.uid || !unit.shielded || trig.weapon.stat.dmg <= 1) return []
    const exp = attackExpect(game, trig)
    return [
      {
        about: unit.uid,
        summary: { ko: `이번 공격의 무기 피해를 최대 1로`, en: 'Attacking weapon Damage counts as at most 1' },
        effect: { mods: { damageCap: 1 } },
        weight: exp * (1 - 1 / trig.weapon.stat.dmg),
      },
    ]
  },
  'Prophetic Vision': ({ game, trig, unit }) => {
    if (trig.kind !== 'targeted' || !unit || trig.target !== unit.uid) return []
    // 회피 굴림을 할 때만 의미가 있다: 교전 중인 대상에 원거리 공격, 또는 은신 같은 능력·상태로 회피 굴림을 할 수 있을 때
    if (!((trig.attack === 'ranged' && engagedNow(game, unit)) || passiveEvade(game, getUnit(game, trig.attacker), unit, trig.attack))) return []
    const base = parseTarget(unit.card.stat.eva) ?? 7
    if (base <= 4) return []
    return [
      {
        about: unit.uid,
        summary: { ko: '이번 공격에 회피 4+ (보정 없음)', en: 'Evade 4+ against this attack (unmodified)' },
        effect: { mods: { evade: { fixed: 4 } } },
        weight: attackExpect(game, trig) * (pAtLeast(4) - pAtLeast(base)),
      },
    ]
  },
  Hallucination: ({ game, side, trig, unit }) => {
    if (trig.kind !== 'targeted' || !unit || trig.attack !== 'ranged') return []
    const target = getUnit(game, trig.target)
    if (target.side !== side || unitDist(unit, target) > 4 + 1e-6 || engagedNow(game, target)) return []
    return [
      {
        about: target.uid,
        summary: { ko: `${target.card.name.ko}: 이번 공격에 회피 굴림`, en: `${target.card.name.en} may Evade this attack` },
        effect: { mods: { evade: { allowed: true } } },
        weight: attackExpect(game, trig) * pAtLeast(parseTarget(target.card.stat.eva) ?? 7),
      },
    ]
  },
  "Hierarch's Stand": ({ game, side, trig, unit }) => {
    if (trig.kind !== 'targeted' || !unit || trig.attack !== 'ranged') return []
    const target = getUnit(game, trig.target)
    if (target.side !== side || target.uid === unit.uid || unitDist(unit, target) > 8 + 1e-6) return []
    const attacker = getUnit(game, trig.attacker)
    if (rangedTargetProblem(game, attacker, unit, trig.weapon)) return []
    const before = attackExpect(game, trig)
    const after = expectedDamage(game, attacker, unit, trig.weapon, 'ranged') * (1 - pAtLeast(parseTarget(unit.card.stat.eva) ?? 7))
    return [
      {
        about: target.uid,
        summary: { ko: `공격을 ${unit.card.name.ko}에게 돌리고 회피 굴림`, en: `Redirect to ${unit.card.name.en}, who may Evade` },
        effect: { redirect: unit.uid, mods: { evade: { allowed: true } } },
        weight: Math.max(0, before / Math.max(1, target.card.stat.hp) - after / Math.max(1, unit.card.stat.hp)),
      },
    ]
  },
  'Debilitating Saliva': ({ game, side, trig, unit }) => {
    if (trig.kind !== 'targeted' || !unit || trig.attack !== 'ranged') return []
    const attacker = getUnit(game, trig.attacker)
    if (attacker.side === side || unitDist(unit, attacker) > 8 + 1e-6) return []
    return [
      {
        about: attacker.uid,
        summary: { ko: `${attacker.card.name.ko}의 원거리 무기에 명중(1) 약화`, en: `DEBUFF Hit (1) on ${attacker.card.name.en}'s Ranged Weapons` },
        effect: { addMod: { unit: attacker.uid, mod: { stat: 'hit', x: 1, debuff: true, name: { ko: '쇠약 타액', en: 'Debilitating Saliva' } } } },
        weight: attackExpect(game, trig) * 0.3 + 0.5,
      },
    ]
  },
  'Instinctive Reaction': ({ game, side, trig }) => {
    if (trig.kind !== 'targeted' || trig.attack !== 'melee') return []
    const target = getUnit(game, trig.target)
    if (target.side !== side) return []
    return [
      {
        about: target.uid,
        summary: { ko: `${target.card.name.ko}: 이번 근접 공격에 회피 굴림`, en: `${target.card.name.en} may Evade this Close Combat Attack` },
        effect: { mods: { evade: { allowed: true } } },
        weight: attackExpect(game, trig) * pAtLeast(parseTarget(target.card.stat.eva) ?? 7),
      },
    ]
  },

  /* ── 방어 굴림 직전 ── */
  'Infantry Armor': armourCard((u) => hasTag(u, 'Biological'), 1, 0),
  'Vehicle Plating': armourCard((u) => hasTag(u, 'Mechanical'), 1, 0),
  Carapace: armourCard(() => true, 1, 0),
  'Ground Armor': armourCard((u) => hasTag(u, 'Ground'), 1, 0),
  'Crystalline Alloy': armourCard((u) => hasTag(u, 'Mechanical'), 0, 2),
  'Guardian Shell': armourCard((u) => hasTag(u, 'Ground'), 0, 2),
  'Plasma Shields': armourCard((u) => hasTag(u, 'Mechanical') && hasTag(u, 'Ground'), 1, 1, true),
  'Shield Overcharge': ({ game, trig, unit }) => {
    if (trig.kind !== 'beforeArmour' || !unit || trig.roll.target !== unit.uid || !unit.shielded) return []
    return armourCard(() => true, 2, 0)({ game, side: unit.side, trig, unit, ability: undefined as never })
  },

  /* ── 회피 굴림 직전 ── */
  'Brood Instinct': ({ game, side, trig }) => {
    if (trig.kind !== 'beforeEvade' || !trig.roll.evade || trig.roll.evade.target >= 7 || trig.roll.evade.target <= 2) return []
    const target = getUnit(game, trig.roll.target)
    if (target.side !== side || trig.roll.mods?.evade?.fixed !== undefined) return []
    return [
      {
        about: target.uid,
        summary: { ko: `${target.card.name.ko}: 회피 굴림 +1`, en: `${target.card.name.en}: +1 to the Evade Roll` },
        effect: { mods: { evade: { mod: 1 } } },
        weight: (trig.roll.evade.dice.length * trig.roll.damagePer) / 6,
      },
    ]
  },

  /* ── 피해를 받을 때 (배분 전) ── */
  'Life Support': ({ game, side, trig, unit }) => {
    if (trig.kind !== 'damage' || !unit || trig.roll.totalDamage <= 0) return []
    const target = getUnit(game, trig.roll.target)
    if (target.side !== side || target.uid === unit.uid || !hasTag(target, 'Biological')) return []
    const near = unit.models.filter((m) => target.models.some((n) => baseDist(m, unit.base, n, target.base) <= 4 + 1e-6)).length
    if (!near) return []
    return [
      {
        about: target.uid,
        summary: { ko: `${target.card.name.ko}의 최종 피해 -${near}`, en: `Reduce ${target.card.name.en}'s Total Damage by ${near}` },
        effect: { mods: { reduce: near } },
        weight: damageReduce(trig.roll, near),
      },
    ]
  },
  Transfusion: ({ game, side, trig, unit }) => {
    if (trig.kind !== 'damage' || !unit || trig.roll.totalDamage <= 0) return []
    const target = getUnit(game, trig.roll.target)
    if (target.side !== side || target.uid === unit.uid || !(hasTag(target, 'Biological') || hasTag(target, 'Structure'))) return []
    if (unitDist(unit, target) > 4 + 1e-6) return []
    return [
      {
        about: target.uid,
        summary: { ko: `${target.card.name.ko}의 최종 피해 -2`, en: `Reduce ${target.card.name.en}'s Total Damage by 2` },
        effect: { mods: { reduce: 2 } },
        weight: damageReduce(trig.roll, 2),
      },
    ]
  },
  'Zealous Round': ({ trig, unit }) => {
    if (trig.kind !== 'damage' || !unit || trig.roll.target !== unit.uid || unit.activated || trig.roll.totalDamage <= 0) return []
    return [
      {
        about: unit.uid,
        summary: { ko: '이번 단계에 활성화한 것으로 치고 최종 피해 -2', en: 'Count as Activated this Phase; reduce Total Damage by 2' },
        effect: { mods: { reduce: 2 }, activate: unit.uid },
        weight: Math.max(0, damageReduce(trig.roll, 2) - 0.8),
      },
    ]
  },
  Sacrifice: ({ game, side, trig, unit }) => {
    if (trig.kind !== 'damage' || !unit || trig.roll.target !== unit.uid || trig.roll.totalDamage <= 0) return []
    return friendlies(game, side)
      .filter((o) => o.uid !== unit.uid && hasTag(o, 'Biological') && !isStructure(o) && unitDist(unit, o) <= 8 + 1e-6)
      .map((o) => ({
        about: o.uid,
        summary: { ko: `${o.card.name.ko}가 피해 2를 받고, 받는 피해 -${empowered(game, unit) ? 3 : 2}`, en: `${o.card.name.en} suffers 2 Damage; reduce Damage received by ${empowered(game, unit) ? 3 : 2}` },
        effect: { mods: { reduce: empowered(game, unit) ? 3 : 2 }, directDamage: { unit: o.uid, amount: 2 } },
        weight: Math.max(0, damageReduce(trig.roll, empowered(game, unit) ? 3 : 2) * 1.5 - 2 / Math.max(1, o.card.stat.hp)),
      }))
      .flatMap((x) => {
        // 광전사 '열성의 원': 그 피해 2를 0으로 줄이고 활성화한 것으로 친다
        const o = getUnit(game, x.about)
        if (!zealousRoundOk(game, o)) return [x]
        return [
          x,
          {
            ...x,
            summary: { ko: `${o.card.name.ko} 피해 2 → 열성의 원으로 0 (활성화 처리), 받는 피해 -${empowered(game, unit) ? 3 : 2}`, en: `${o.card.name.en}: 2 Damage → 0 via Zealous Round (counts as Activated); reduce Damage received by ${empowered(game, unit) ? 3 : 2}` },
            effect: { mods: x.effect.mods, zealousRound: o.uid },
            weight: x.weight + 2 / Math.max(1, o.card.stat.hp) - 0.4,
          },
        ]
      })
  },

  /* ── 공격을 마친 직후 ── */
  'Corrode Armor': ({ game, trig, unit }) => {
    if (trig.kind !== 'attackDone' || !unit || trig.roll.attacker !== unit.uid || trig.roll.kind !== 'ranged') return []
    const target = getUnit(game, trig.roll.target)
    if (!target.onField || !alive(target)) return []
    return [
      {
        about: target.uid,
        summary: { ko: `${target.card.name.ko}에 방어(1) 약화`, en: `DEBUFF Armour (1) on ${target.card.name.en}` },
        effect: { addMod: { unit: target.uid, mod: { stat: 'arm', x: 1, debuff: true, name: { ko: '방어구 부식', en: 'Corrode Armor' } } } },
        weight: 1,
      },
    ]
  },

  /* ── 인구수가 줄었을 때 ── */
  'Bound by the Khala': ({ game, side, trig, unit }) => {
    if (trig.kind !== 'supplyReduced' || trig.destroyedOnly || !unit) return []
    const hit = getUnit(game, trig.unit)
    if (hit.side !== side || hit.uid === unit.uid || distFrom(unit, hit) > 8 + 1e-6) return []
    if (!(game.cards?.[side] ?? []).some((c) => !c.ready && !c.card.isUnique)) return []
    return [
      {
        about: hit.uid,
        summary: { ko: '소모한 비고유 전술 카드 한 장을 준비 상태로', en: 'Return one Non-Unique Exhausted Tactical Card to Ready' },
        effect: { readyCard: true },
        weight: 2,
      },
    ]
  },

  'Bloodshard Monument': ({ game, side, trig, unit }) => {
    if (trig.kind !== 'supplyReduced' || trig.destroyedOnly || !unit) return []
    const hit = getUnit(game, trig.unit)
    if (distFrom(unit, hit) > 8 + 1e-6 || !(game.cards?.[side] ?? []).some((c) => !c.ready && !c.card.isUnique)) return []
    return [{ about: hit.uid, summary: { ko: '소모한 비고유 전술 카드 한 장을 준비 상태로', en: 'Return one Non-Unique Exhausted Tactical Card to Ready' }, effect: { readyCard: true }, weight: 2 }]
  },
  'Seek Bloodshed': ({ game, side, trig, unit }) => {
    if (trig.kind !== 'supplyReduced' || trig.destroyedOnly || !unit) return []
    const hit = getUnit(game, trig.unit)
    if (hit.side !== side || hit.uid === unit.uid || !hit.onField || unitDist(unit, hit) > 12 + 1e-6 || engagedNow(game, unit)) return []
    const near = game.units.some((e) => e.side !== side && e.onField && alive(e) && unitDist(hit, e) <= 8)
    return [{ about: hit.uid, summary: { ko: `${hit.card.name.ko} 쪽으로 이동`, en: `Move towards ${hit.card.name.en}` }, effect: { lunge: { unit: unit.uid, toward: hit.uid } }, weight: near ? 1.2 : 0.3 }]
  },

  "Dae'Uhl": ({ side, trig, game }) => {
    if (trig.kind !== 'damage' || getUnit(game, trig.roll.target).side !== side || trig.roll.totalDamage <= 1) return []
    return [{ about: trig.roll.target, summary: { ko: '받는 피해 -2 (최소 1)', en: 'Reduce Total Damage by 2 (min 1)' }, effect: { mods: { reduce: Math.min(2, trig.roll.totalDamage - 1) } }, weight: damageReduce(trig.roll, Math.min(2, trig.roll.totalDamage - 1)) * 1.2 }]
  },

  /* ── 돌격 ── */
  'Lightning Dash': ({ game, side, trig }) => {
    if (trig.kind !== 'chargeDone') return []
    const unit = getUnit(game, trig.unit)
    if (unit.side !== side || !unit.card.abilities.some((a) => a.kind === 'rule' && a.id === 'Lightning Dash') || (unit.flags ?? []).includes('dashing')) return []
    const was = trig.targets ?? [trig.target]
    const others = game.units.filter((e) => e.side !== side && !was.includes(e.uid) && e.onField && alive(e) && hasTag(e, 'Ground') && unitDist(unit, e) <= speedOf(unit, game) + 6)
    if (!others.length) return []
    return [
      {
        about: unit.uid,
        summary: { ko: '다른 적에게 한 번 더 돌격', en: 'Declare a second Charge against a different Enemy Unit' },
        effect: { flags: { unit: unit.uid, add: ['dashReady', ...was.map((t) => `dashFrom:${t}`)] } },
        weight: 1.5,
      },
    ]
  },
  'Concussive Shells': chargeSlow(2),
  'Suppression Shells': chargeSlow(3),
  'Gravitic Boosters': ({ game, side, trig }) => {
    if (trig.kind !== 'chargeRolled' || trig.roll.success) return []
    const unit = getUnit(game, trig.roll.unit)
    if (unit.side !== side) return []
    // +1로 닿을 때(1″ 이하 모자랄 때)만 묻는다: 더 모자라면 써도 실패한다
    if (trig.roll.distance + 1 + 1e-6 < trig.roll.need) return []
    return [
      {
        about: unit.uid,
        summary: { ko: '돌격 거리 +1 → 돌격 성공', en: '+1 Charge Distance → Charge succeeds' },
        effect: { charge: { bonus: 1 } },
        weight: 20,
      },
    ]
  },
  'Pneumatized Carapace': ({ game, side, trig }) => {
    if (trig.kind !== 'chargeRolled' || trig.roll.success || trig.roll.extraDie !== undefined) return []
    const unit = getUnit(game, trig.roll.unit)
    if (unit.side !== side) return []
    const gap = trig.roll.need - (trig.roll.distance - trig.roll.die)
    const p = gap > 6 ? 0 : pAtLeast(Math.ceil(gap - 1e-6))
    return [
      {
        about: unit.uid,
        summary: { ko: 'D6을 하나 더 굴려 높은 값으로', en: 'Roll another D6 and use the higher' },
        effect: { charge: { extraDie: true } },
        weight: p * 4,
      },
    ]
  },
  'Terran Charge': ({ game, side, trig }) => {
    if (trig.kind !== 'chargeDone') return []
    const unit = getUnit(game, trig.unit)
    if (unit.side !== side || !hasTag(unit, 'Biological')) return []
    return [
      {
        about: unit.uid,
        summary: { ko: '충격(1) 4+', en: 'IMPACT (1) 4+' },
        effect: { impact: { unit: unit.uid, target: trig.target, impact: { name: { ko: '테란 돌격', en: 'Terran Charge' }, x: 1, y: 4 } } },
        weight: unit.models.length * 0.25,
      },
    ]
  },

  /* ── 활성화를 마쳤을 때 ── */
  Overwatch: overwatch(8, false),
  'Photon Overcharge': ({ game, side, trig }) => {
    // 자기 진입 경계가 아닌 곳으로 들어온 즉시: 잠복 기습·옆 경계·신속 증원 전개 (commands.ts deploy), 라운드 종료 시 표지·수송선
    if (trig.kind !== 'entered') return []
    const e = getUnit(game, trig.unit)
    if (e.side === side || !e.onField || !alive(e)) return []
    return [{ about: e.uid, summary: { ko: `${e.card.name.ko}에 명중 3(1)`, en: `HITS 3 (1) on ${e.card.name.en}` }, effect: { hits: { unit: e.uid, n: 3, dmg: 1 } }, weight: 1.5 }]
  },
  'Brutal Instinct': ({ game, side, trig }) => {
    if (trig.kind !== 'activationEnded') return []
    const e = getUnit(game, trig.unit)
    if (e.side === side || !e.onField || !alive(e)) return []
    // 12″ 안의 아군 지상 유닛 하나가 잠복하거나 잠복을 푼다 (고를 수 있다)
    return game.units
      .filter((x) => x.side === side && x.onField && alive(x) && hasTag(x, 'Ground') && unitDist(x, e) <= 12 + 1e-6 && (hasStatus(x, 'BURROWED') || canBurrow(x)))
      .map((f) => {
        const on = !hasStatus(f, 'BURROWED')
        return {
          about: f.uid,
          summary: on ? { ko: `${f.card.name.ko} 잠복`, en: `${f.card.name.en} gains BURROWED` } : { ko: `${f.card.name.ko} 잠복 해제`, en: `${f.card.name.en} loses BURROWED` },
          effect: { burrow: { unit: f.uid, on } },
          weight: on ? (unitDist(f, e) <= 8 ? 0.8 : 0.2) : 0.05,
        }
      })
  },
  'Parasitic Bio-Toxins': ({ game, side, trig }) => {
    if (trig.kind !== 'activationEnded') return []
    const f = getUnit(game, trig.unit)
    if (f.side !== side || !f.onField || !hasTag(f, 'Infested')) return []
    // 8″ 안의 적 하나 (고를 수 있다)
    return game.units
      .filter((x) => x.side !== side && x.onField && alive(x) && !hasStatus(x, 'INFESTATION') && unitDist(f, x) <= 8 + 1e-6)
      .map((e, i) => ({ about: e.uid, summary: { ko: `${e.card.name.ko}에 감염 상태 (약화)`, en: `INFESTATION on ${e.card.name.en} (DEBUFF)` }, effect: { status: { unit: e.uid, add: 'INFESTATION' } }, weight: 1 + e.models.length * 0.02 - i * 0.001 }))
  },
  'Proximity Detonation': ({ game, side, trig, unit }) => {
    if (trig.kind !== 'activationEnded' || !unit || !unit.onField || !alive(unit)) return []
    const e = getUnit(game, trig.unit)
    if (e.side === side || !e.onField || !alive(e) || !hasTag(e, 'Ground') || unitDist(unit, e) > 2 + 1e-6) return []
    const w = unit.card.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng === 'E')
    if (!w) return []
    return [{ about: e.uid, summary: { ko: `${e.card.name.ko}에게 근접 공격 후 제거`, en: `Close Combat Attack against ${e.card.name.en}, then removed` }, effect: { explode: { unit: unit.uid, target: e.uid } }, weight: expectedDamage(game, unit, e, w, 'melee') + 0.5 }]
  },
  'Ocular Overwatch': overwatch(14, true),

  /* ── 약화를 받을 때 ── */
  Restoration: ({ game, side, trig, unit }) => {
    if (trig.kind !== 'debuffed' || !unit) return []
    const hit = getUnit(game, trig.unit)
    if (hit.side !== side || unitDist(unit, hit) > 4 + 1e-6 || !((hit.mods ?? []).some((m) => m.debuff) || hasStatus(hit, 'INFESTATION'))) return []
    return [
      {
        about: hit.uid,
        summary: { ko: `${hit.card.name.ko}의 약화 효과를 모두 제거`, en: `Remove all DEBUFFs from ${hit.card.name.en}` },
        effect: { cleanse: hit.uid },
        weight: ((hit.mods ?? []).filter((m) => m.debuff).length + (hasStatus(hit, 'INFESTATION') ? 1 : 0)) * 1.2,
      },
    ]
  },

  /* ── 저그 ── */
  'Dark Swarm': ({ game, side, trig, unit }) => {
    if (trig.kind !== 'targeted' || !unit) return []
    const target = getUnit(game, trig.target)
    if (target.side !== side) return []
    const tk = (game.tokens ?? []).find((t) => t.kind === 'darkSwarm' && t.side === side && tokenDist(target, t) <= 4 + 1e-6 && tokenDist(unit, t) <= 4 + 1e-6)
    if (!tk) return []
    const small = sizeOf(target) === 1
    const ev = parseTarget(target.card.stat.eva) ?? 7
    return [
      {
        about: target.uid,
        summary: { ko: `${target.card.name.ko}: 이번 공격에 회피 굴림${small ? ' +1' : ''}`, en: `${target.card.name.en} may Evade this attack${small ? ' (+1)' : ''}` },
        effect: { mods: { evade: { allowed: true, mod: small ? 1 : undefined } } },
        weight: attackExpect(game, trig) * pAtLeast(Math.max(2, ev - (small ? 1 : 0))),
      },
    ]
  },
  Lunge: ({ game, side, trig, unit }) => {
    if (trig.kind !== 'attackDone' || !unit || trig.roll.kind !== 'ranged') return []
    const target = getUnit(game, trig.roll.target)
    const attacker = getUnit(game, trig.roll.attacker)
    if (target.side !== side || target.uid === unit.uid || distFrom(unit, target) > 10 + 1e-6 || engagedNow(game, unit) || !attacker.onField || !alive(attacker)) return []
    return [
      {
        about: unit.uid,
        summary: { ko: `${unit.card.name.ko}가 ${attacker.card.name.ko} 쪽으로 이동`, en: `${unit.card.name.en} moves towards ${attacker.card.name.en}` },
        effect: { lunge: { unit: unit.uid, toward: attacker.uid } },
        weight: unitDist(unit, attacker) > 6 ? 1 : 0.3,
      },
    ]
  },
  Detonation: ({ game, side, trig, unit }) => {
    if (trig.kind !== 'damage' || !unit || trig.roll.target !== unit.uid || trig.roll.removed <= 0) return []
    const near = game.units.filter((e) => e.side !== side && e.onField && alive(e) && unitDist(unit, e) <= 2 + 1e-6)
    if (!near.length) return []
    const n = trig.roll.removed
    return [
      {
        about: unit.uid,
        summary: { ko: `2″ 안의 적 ${near.length}개 유닛에 명중 ${n}(1)`, en: `Enemy units within 2″ suffer HITS ${n} (1)` },
        effect: { blast: { unit: unit.uid, n } },
        weight: near.reduce((w, e) => w + n * (1 - pAtLeast(parseTarget(e.card.stat.arm) ?? 7)), 0),
      },
    ]
  },
  'Omega Network': ({ game, side, trig, unit }) => {
    if (trig.kind !== 'moveEnded' || !unit) return []
    const mover = getUnit(game, trig.unit)
    if (mover.side !== side || mover.uid === unit.uid || !mover.onField) return []
    const lead = mover.models[0]
    if (!unit.models.some((m) => baseDist(lead, mover.base, m, unit.base) <= 0.1)) return []
    const hurt = mover.damage > 0 || mover.models.length < (mover.maxModels ?? mover.models.length)
    return [
      {
        about: mover.uid,
        summary: { ko: `${mover.card.name.ko}를 예비 병력으로 복귀`, en: `Return ${mover.card.name.en} to Reserves` },
        effect: { toReserves: mover.uid },
        weight: hurt && game.round < game.config.mission.side.length ? 0.4 : 0,
      },
    ]
  },
  // 점 방어 드론: 4″ 안의 다른 아군이 원거리 공격 대상이 되면 공격 주사위 2개를 빼고 사라진다 (반응 불가 무기 제외)
  'Point Defense Laser': ({ game, side, trig, unit }) => {
    if (trig.kind !== 'targeted' || !unit || trig.attack !== 'ranged' || hasKeyword(trig.weapon, 'INSTANT')) return []
    const target = getUnit(game, trig.target)
    if (target.side !== side || target.uid === unit.uid || unitDist(unit, target) > 4 + 1e-6) return []
    const att = getUnit(game, trig.attacker)
    const dice = att.models.length * (typeof trig.weapon.stat.roa === 'number' ? trig.weapon.stat.roa : 1)
    if (dice <= 0) return []
    return [
      {
        about: target.uid,
        summary: { ko: `${target.card.name.ko}을 노리는 공격 주사위 2개 빼기 (드론 제거)`, en: `Remove 2 dice from the attack on ${target.card.name.en} (drone removed)` },
        effect: { mods: { fewerDice: 2 }, vanish: unit.uid },
        weight: attackExpect(game, trig) * Math.min(1, 2 / dice),
      },
    ]
  },
  // 그림자 장막 (황혼 의회): 아군이 배치(PLACE)를 마치면 치유(2)
  // 테란의 끈기 (게임당 1회): 라운드 시작에 선공 마커를 가져와 이번 이동 단계에는 넘기지 않는다
  'Terran Tenacity': ({ game, side, trig }) => {
    if (trig.kind !== 'roundStart' || game.phase !== 'movement' || game.passed.length) return []
    if ((game.onceUsed ?? []).includes(`${side}:Terran Tenacity`)) return []
    // 이미 선공 마커를 가졌으면 가져올 게 없다
    if (game.firstPlayer === side) return []
    return [{ summary: { ko: '선공 마커를 바로 가져오고 이번 이동 단계에는 넘기지 않음 (게임당 1회)', en: 'Claim the First Player Marker for this Movement Phase (once per game)' }, effect: { firstClaim: side }, weight: game.round >= 2 ? 0.5 : 0.25 }]
  },
  'Veil of Shadows': ({ game, side, trig }) => {
    if (trig.kind !== 'placed') return []
    const u = getUnit(game, trig.unit)
    if (u.side !== side || !u.onField || !alive(u)) return []
    return [{ about: u.uid, summary: { ko: `${u.card.name.ko} 치유(2)`, en: `HEAL (2) on ${u.card.name.en}` }, effect: { heal: { unit: u.uid, x: 2 } }, weight: Math.min(2, u.damage) * 0.8 }]
  },
  // 네라짐의 힘: 아군이 은신을 잃으면 속도(2) 강화, 첫 무기 치명타(2)
  'Might of the Nerazim': ({ game, side, trig, ability }) => {
    if (trig.kind !== 'hiddenLost') return []
    const u = getUnit(game, trig.unit)
    if (u.side !== side || !u.onField || !alive(u)) return []
    const near = game.units.some((e) => e.side !== side && e.onField && alive(e) && unitDist(u, e) <= 12)
    return [
      {
        about: u.uid,
        summary: { ko: `${u.card.name.ko}: 속도(2) 강화, 첫 무기 치명타(2)`, en: `${u.card.name.en}: BUFF Speed (2), first weapon CRITICAL HIT (2)` },
        effect: { addMod: { unit: u.uid, mod: { stat: 'spd', x: 2, debuff: false, name: ability.name } }, boost: { unit: u.uid, boost: { name: ability.name, weapons: 'all', keyword: { name: 'CRITICAL HIT', suffix: '(2)' }, once: true } } },
        weight: near ? 1.2 : 0.4,
      },
    ]
  },
  Infestation: ({ game, side, trig, unit }) => {
    if (trig.kind !== 'supplyReduced' || !unit) return []
    const hit = getUnit(game, trig.unit)
    if (hit.side === side || !hasStatus(hit, 'INFESTATION') || (alive(hit) && currentSupply(hit) > 0)) return []
    return game.units
      .filter((e) => e.side !== side && e.uid !== hit.uid && e.onField && alive(e) && !hasStatus(e, 'INFESTATION') && distFrom(hit, e) <= 8 + 1e-6)
      .map((e) => ({
        about: e.uid,
        summary: { ko: `${e.card.name.ko}에 감염 상태 (약화)`, en: `INFESTATION on ${e.card.name.en} (DEBUFF)` },
        effect: { status: { unit: e.uid, add: 'INFESTATION' } },
        weight: 1 + e.models.length * 0.05,
      }))
  },
}

/** 경계 사격: 적이 X″ 안에서 활성화를 마치면 바로 원거리 공격 */
function overwatch(range: number, flyingOnly: boolean): Handler {
  return ({ game, side, trig, unit }) => {
    if (trig.kind !== 'activationEnded' || !unit) return []
    const e = getUnit(game, trig.unit)
    if (e.side === side || !e.onField || !alive(e) || (flyingOnly && !hasTag(e, 'Flying')) || unitDist(unit, e) > range + 1e-6) return []
    const w = unit.card.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng !== 'E' && !rangedTargetProblem(game, unit, e, a))
    if (!w) return []
    return [
      {
        about: e.uid,
        summary: { ko: `${e.card.name.ko}에게 바로 사격 (${w.name.ko})`, en: `Shoot ${e.card.name.en} now (${w.name.en})` },
        effect: { attack: { attacker: unit.uid, target: e.uid, weapon: w } },
        weight: expectedDamage(game, unit, e, w, 'ranged') + 0.5,
      },
    ]
  }
}

function chargeSlow(x: number): Handler {
  return ({ game, side, trig, unit }) => {
    if (trig.kind !== 'chargeDeclared' || !unit) return []
    const charger = getUnit(game, trig.unit)
    // 다중 대상 돌격: 8″ 안의 대상이 하나라도 있으면
    const targets = (trig.targets ?? [trig.target]).map((t) => getUnit(game, t))
    // 거리·시야는 돌격 대상인 아군 유닛만 본다 (돌격하는 적은 안 보여도 된다, FAQ abilities-5)
    if (charger.side === side || !targets.some((target) => target.side === side && unitDist(unit, target) <= 8 + 1e-6 && unitSees(game, unit, target))) return []
    // 속도가 줄면 돌격이 닿을 확률이 준다
    const need = chargeNeed(game, charger, targets.length > 1 ? targets : targets[0], speedOf(charger, game) + 6)
    const pNow = pAtLeast(Math.ceil(need - speedOf(charger, game) - 1e-6))
    const pAfter = pAtLeast(Math.ceil(need - Math.max(0, speedOf(charger, game) - x) - 1e-6))
    return [
      {
        about: charger.uid,
        summary: { ko: `${charger.card.name.ko}에 속도(${x}) 약화`, en: `DEBUFF Speed (${x}) on ${charger.card.name.en}` },
        effect: { addMod: { unit: charger.uid, mod: { stat: 'spd', x, debuff: true, name: unit.card.abilities.find((a) => a.id === (x === 2 ? 'Concussive Shells' : 'Suppression Shells'))?.name ?? nm(unit) } } },
        weight: (pNow - pAfter) * 5 + 0.3,
      },
    ]
  }
}

/** 반응 선택지 id: 같은 능력·대상의 둘째부터 #순번 (첫째는 예전 기록과 같은 id) */
function reactionId(key: string, seen: Map<string, number>): string {
  const n = seen.get(key) ?? 0
  seen.set(key, n + 1)
  return n ? `${key}#${n}` : key
}

function engagedNow(game: Game, unit: Unit): boolean {
  return game.units.some((e) => e.side !== unit.side && e.onField && alive(e) && unitDist(unit, e) <= 1 + 1e-6 && !hasTag(e, 'Flying') && !hasTag(unit, 'Flying'))
}

/** 이 반응을 이 트리거에 처리할 수 있는지 (코드로 옮긴 능력 id) */
export const SUPPORTED_REACTIONS = Object.keys(HANDLERS)

/** side가 이 트리거에 쓸 수 있는 반응 */
/** 이 플레이어가 이번 활성화에 이미 반응형 능력을 썼는지 (10.4 반응 제한: 활성화당 플레이어별 1회) */
export const reactionSpent = (game: Game, side: Side) => (game.reactedAt?.[side] ?? -1) === (game.actSeq ?? 0)

/** 반응 불가(INSTANT) 무기에 막혀 이 공격에 쓰지 못한 반응 (막히지 않았으면 빈 목록). 능력·쓰는 유닛(카드)마다 하나 */
export function instantBlocked(game: Game, side: Side, trig: Trigger): ReactionOption[] {
  if (!instantAgainst(game, side, trig)) return []
  const seen = new Set<string>()
  return reactionOptions(game, side, trig, true).filter((o) => {
    const k = `${o.unit ?? o.card}:${o.ability.id}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}
/** 이번 활성화에 이미 반응을 써서 이 트리거에 쓰지 못한 반응 (10.4 반응 제한). 안 썼다면 나왔을 선택지, 능력·유닛(카드)마다 하나 */
export function spentBlocked(game: Game, side: Side, trig: Trigger): ReactionOption[] {
  if (!reactionSpent(game, side)) return []
  const seen = new Set<string>()
  return reactionOptions({ ...game, reactedAt: { ...game.reactedAt, [side]: -1 } }, side, trig).filter((o) => {
    if (o.ability.type !== 'Reaction') return false
    const k = `${o.unit ?? o.card}:${o.ability.id}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}
/** 반응 불가: 공격받는 쪽은 반응할 수 없다 */
function instantAgainst(game: Game, side: Side, trig: Trigger): boolean {
  const atk = attackerSide(game, trig)
  const weapon = weaponOf(trig)
  return !!atk && atk !== side && !!weapon && hasKeyword(weapon, 'INSTANT')
}

/**
 * 감사용 엿보기 (scripts/ai-target-audit.ts): 반응을 쓴 순간('used')과, 이번 활성화에 이미 반응을 써서
 * 못 쓰게 된 반응('blocked', 안 썼다면 나왔을 선택지)을 알린다. 평소에는 비어 있어 아무 일도 안 한다
 */
type ReactionProbe = (kind: 'used' | 'blocked', game: Game, side: Side, opts: ReactionOption[]) => void
let probe: ReactionProbe | null = null
export function setReactionProbe(fn: ReactionProbe | null): void {
  probe = fn
}

export function reactionOptions(game: Game, side: Side, trig: Trigger, ignoreInstant = false): ReactionOption[] {
  const spent = (game.reactedAt?.[side] ?? -1) === (game.actSeq ?? 0)
  if (spent && probe) {
    const p = probe
    probe = null
    try {
      const free = reactionOptions({ ...game, reactedAt: { ...game.reactedAt, [side]: -1 } }, side, trig, ignoreInstant).filter((o) => o.ability.type === 'Reaction' && o.weight > 0)
      if (free.length) p('blocked', game, side, free)
    } finally {
      probe = p
    }
  }
  if (!ignoreInstant && instantAgainst(game, side, trig)) return []
  const phase = PHASE_OF[game.phase]
  const phaseOk = (a: RuleAbility) => a.phase === 'Any' || a.phase === phase
  const out: ReactionOption[] = []
  const budget = resourcesReady(game, side)
  // 퍼져가는 감염: 감염된 유닛은 반응을 쓰거나 아군 반응의 대상이 될 수 없다 (회복 제외)
  const smothered = (uid: string | undefined, a: RuleAbility) => !!uid && a.id !== 'Restoration' && game.units.some((x) => x.uid === uid && infestedBy(game, x, 'Growing Infestation'))
  // 역겨운 손길: 감염된 유닛은 예비 병력으로 돌아갈 수 없다
  const stuck = (uid: string | undefined) => !!uid && game.units.some((x) => x.uid === uid && cantReturnToReserves(game, x))
  const blocked = (o: { about?: string; effect: ReactionEffect }, a: RuleAbility, src?: string) =>
    (a.type === 'Reaction' && (smothered(src, a) || smothered(o.about, a))) || (!!o.effect.toReserves && stuck(o.effect.toReserves))
  for (const unit of friendlies(game, side)) {
    // 이번 라운드에 카드로 놓인 구조물: 경계 사격·혈석 구조물 같은 능력도 못 쓴다
    if (abilitiesOff(unit)) continue
    for (const ability of unitReactions(unit)) {
      if (spent && ability.type === 'Reaction') continue
      const h = HANDLERS[ability.id]
      if (!h || !phaseOk(ability)) continue
      if (!repeatable(ability) && unit.reactionsUsed?.includes(ability.id)) continue
      const printed = typeof ability.cost === 'number' ? ability.cost : 0
      // 사관학교 고급 훈련 과정 등: 지원 유닛의 CP 특수 능력은 반응도 비용 -1 (커뮤니티 제보 2026-12-25: 의무관 생명 유지에 할인 대신 사관학교 카드를 비용으로 소모)
      const cut = printed > 0 && ability.type === 'Reaction' ? cardDiscount(game, unit) : null
      const cost = cut ? printed - 1 : printed
      // 흡수(파멸충): BM이 드는 특수 능력이면 4″ 안 아군 모형 1기로 BM 1 (공격 대상 유닛이라도 먹을 수 있다)
      const fodder = cost > 0 ? consumeFodder(game, unit) : null
      const eat = fodder
      if (cost > budget && !(eat && cost - 1 <= budget)) continue
      const seen = new Map<string, number>()
      for (const o of h({ game, side, trig, unit, ability })) {
        if (blocked(o, ability, unit.uid)) continue
        const rid = reactionId(`${unit.uid}:${ability.id}:${o.about ?? ''}`, seen)
        if (cost <= budget) out.push({ ...o, ...(cut ? { effect: { ...o.effect, cardCut: true as const } } : {}), id: rid, side, ability, unit: unit.uid, sourceName: unit.card.name, cost })
        if (eat)
          out.push({
            ...o,
            id: `${rid}:consume`,
            summary: { ko: `${o.summary.ko} (흡수: ${eat.card.name.ko} 1기)`, en: `${o.summary.en} (Consume: 1 ${eat.card.name.en})` },
            effect: { ...o.effect, consume: eat.uid, ...(cut ? { cardCut: true as const } : {}) },
            // 모형 1기가 BM 1개보다 싼 먹이면 늘 흡수한다 (사용자 2026-12-18)
            weight: !isStructure(eat) && modelPts(eat) <= CHEAP_FODDER_PTS ? o.weight + 0.5 : o.weight - 0.3,
            side,
            ability,
            unit: unit.uid,
            sourceName: unit.card.name,
            cost: cost - 1,
          })
      }
    }
  }
  for (const card of game.cards?.[side] ?? []) {
    if (!card.ready || spent) continue
    for (const ability of cardReactions(card.card)) {
      const h = HANDLERS[ability.id]
      if (!h || !phaseOk(ability)) continue
      const cost = typeof ability.cost === 'number' ? ability.cost : 0
      if (cost > resourcesReady(game, side, card.key)) continue
      const seen = new Map<string, number>()
      for (const o of h({ game, side, trig, card, ability }))
        if (!blocked(o, ability))
          out.push({ ...o, id: reactionId(`${card.key}:${ability.id}:${o.about ?? ''}`, seen), side, ability, card: card.key, sourceName: card.card.name, cost })
    }
  }
  return out
}

/** 반응을 쓴다: 비용을 내고, 사용 기록을 남기고, 게임 상태에 바로 반영되는 효과를 적용한다 */
/**
 * 기록용: 고른 반응의 비용을 낼 카드를 고른 순간에 정해 둔다. 자동으로 고르는 규칙(chooseCards)이 나중에 바뀌어도
 * 기록을 다시 돌리면 같은 카드를 쓴다.
 */
export function pinReactionPay(game: Game, opt: ReactionOption): ReactionOption {
  if (opt.payWith || !(opt.cost > 0)) return opt
  const g = opt.card ? setCards(game, opt.side, [opt.card], false) : game
  const pay = chooseCards(g, opt.side, opt.cost)
  return pay ? { ...opt, payWith: pay.map((c) => c.key) } : opt
}

export function applyReaction(game: Game, opt: ReactionOption): Game {
  return withDamageSource(opt.unit ?? null, () => applyReaction0(game, opt))
}
function applyReaction0(game: Game, opt: ReactionOption): Game {
  let g = game
  if (opt.card) g = setCards(g, opt.side, [opt.card], false)
  const pay = chooseCards(g, opt.side, opt.cost, undefined, opt.payWith)
  if (pay === null) return game
  g = setCards(g, opt.side, pay.map((c) => c.key), false)
  const passive = opt.ability.type !== 'Reaction'
  if (opt.unit && !passive) {
    const u = getUnit(g, opt.unit)
    g = updateUnit(g, u.uid, { reactionsUsed: [...(u.reactionsUsed ?? []), opt.ability.id] })
  }
  if (!passive) {
    g = { ...g, reactedAt: { ...g.reactedAt, [opt.side]: g.actSeq ?? 0 } }
    probe?.('used', game, opt.side, [opt])
  }
  if (/Once per Game/i.test(opt.ability.rule.en)) g = { ...g, onceUsed: [...(g.onceUsed ?? []), `${opt.side}:${opt.ability.id}`] }
  const e = opt.effect
  if (e.consume) g = removeOneModel(g, e.consume)
  // 할인은 비용을 내기 전 판으로 잰다 (사관학교를 비용으로 내도 이번 할인은 이미 받았다)
  if (e.cardCut && opt.unit) {
    const d = cardDiscount(game, getUnit(game, opt.unit))
    if (d) g = d.apply(g)
  }
  // 테란의 끈기: 선공 마커를 바로 가져온다. 아직 아무도 활성화하지 않았으면 이 단계도 먼저 활성화한다
  if (e.firstClaim) g = { ...g, firstClaim: e.firstClaim, firstPlayer: e.firstClaim, ...(g.units.some((u) => u.activated) ? {} : { turn: e.firstClaim }) }
  if (e.addMod) {
    const u = getUnit(g, e.addMod.unit)
    g = updateUnit(g, u.uid, { mods: [...(u.mods ?? []).filter((m) => m.name.en !== e.addMod!.mod.name.en), e.addMod.mod] })
  }
  if (e.cleanse) g = updateUnit(g, e.cleanse, { mods: (getUnit(g, e.cleanse).mods ?? []).filter((m) => !m.debuff), statuses: withStatus(getUnit(g, e.cleanse), 'INFESTATION', false) })
  if (e.status) g = updateUnit(g, e.status.unit, { statuses: withStatus(getUnit(g, e.status.unit), e.status.add, true) })
  if (e.toReserves) g = returnToReserves(g, e.toReserves)
  if (e.lunge) g = lungeMove(g, e.lunge.unit, e.lunge.toward)
  if (e.flags) for (const f of e.flags.add) g = addFlag(g, e.flags.unit, f)
  if (e.hits) {
    g = hitsLogged(g, e.hits.unit, e.hits.n, e.hits.dmg, false, opt.ability.name, opt.side)
  }
  if (e.burrow) g = setBurrowed(g, e.burrow.unit, e.burrow.on)
  if (e.explode) {
    // 붙일 자리가 있으면 붙이고, 없어도 그 자리에서 터진다 (근접 폭발은 2″ 안이면 근접 공격을 한다)
    g = addFlag(contactFor(g, e.explode.unit, e.explode.target) ?? g, e.explode.unit, 'explode')
  }
  if (e.blast) {
    const src = getUnit(g, e.blast.unit)
    for (const t of g.units.filter((x) => x.side !== src.side && x.onField && alive(x) && unitDist(src, x) <= 2 + 1e-6)) {
      g = hitsLogged(g, t.uid, e.blast.n, 1, false, opt.ability.name, src.side)
    }
  }
  if (e.activate) g = updateUnit(g, e.activate, { activated: true })
  if (e.heal) g = heal(g, e.heal.unit, e.heal.x)
  if (e.boost) g = addBoost(g, e.boost.unit, e.boost.boost)
  if (e.vanish) g = { ...g, units: g.units.filter((x) => x.uid !== e.vanish) }
  if (e.directDamage) g = applyDirectDamage(g, e.directDamage.unit, e.directDamage.amount).game
  if (e.zealousRound) g = applyZealousRound(g, e.zealousRound)
  if (e.readyCard) {
    const c = (g.cards?.[opt.side] ?? []).find((x) => !x.ready && !x.card.isUnique && x.key !== opt.card)
    if (c) g = setCards(g, opt.side, [c.key], true)
  }
  const paid = pay.length ? ` (${pay.map((c) => c.card.name.ko).join(', ')} 소모)` : opt.card ? ' (카드 소모)' : ''
  const paidEn = pay.length ? ` (exhausts ${pay.map((c) => c.card.name.en).join(', ')})` : opt.card ? ' (card exhausted)' : ''
  // 되먹임: 유닛 자신의 반응을 쓰면 비살상 피해(3) (카드 능력은 제외)
  if (opt.unit && !opt.card && !passive) g = feedbackAfter(g, opt.unit)
  return addLog(g, opt.side, `반응: ${opt.sourceName.ko} · ${opt.ability.name.ko} — ${opt.summary.ko}${paid}`, `Reaction: ${opt.sourceName.en} · ${opt.ability.name.en} — ${opt.summary.en}${paidEn}`, opt.card ? 'card' : 'reaction')
}

/** 공격 계산에 반응 효과를 더한다 */
export function mergeMods(a: AttackMods | undefined, b: AttackMods | undefined, used?: NonNullable<AttackMods['used']>[number]): AttackMods {
  const m: AttackMods = { ...(a ?? {}) }
  if (b?.evade) m.evade = { ...(m.evade ?? {}), ...b.evade, mod: (m.evade?.mod ?? 0) + (b.evade.mod ?? 0) || undefined }
  if (b?.evade && used) m.evade = { ...m.evade, by: { ko: `${used.source.ko} · ${used.name.ko}`, en: `${used.source.en} · ${used.name.en}` } }
  if (b?.damageCap !== undefined) m.damageCap = Math.min(m.damageCap ?? Infinity, b.damageCap)
  if (b?.damageCap !== undefined && used) m.damageCapBy = { ko: `${used.source.ko} · ${used.name.ko}`, en: `${used.source.en} · ${used.name.en}` }
  if (b?.tough) m.tough = (m.tough ?? 0) + b.tough
  if (b?.dodge) m.dodge = (m.dodge ?? 0) + b.dodge
  if (b?.reduce) m.reduce = (m.reduce ?? 0) + b.reduce
  if (b?.fewerDice) m.fewerDice = (m.fewerDice ?? 0) + b.fewerDice
  if (used) m.used = [...(m.used ?? []), used]
  return m
}

/** 트리거가 공격의 어느 단계인지 (주사위 화면 안내) */
export function stepOf(trig: Trigger): 'target' | 'defense' | 'evade' | 'damage' {
  return trig.kind === 'beforeArmour' ? 'defense' : trig.kind === 'beforeEvade' ? 'evade' : trig.kind === 'damage' ? 'damage' : 'target'
}

/** 자동 상대: 가중치대로 무작위 (쓰지 않기 = 자원을 아끼는 값). 이득이 0이면 고르지 않는다 */
export function aiReaction(options: ReactionOption[], rng: Rng = decisionRng, pressure = 0): ReactionOption | null {
  const useful = options.filter((o) => o.weight > 0)
  if (!useful.length) return null
  // 라운드 안에 못 쓸 자원이 남으면 반응에 쓰는 비용 부담이 줄어든다
  const skip = (0.6 + 0.6 * Math.max(...useful.map((o) => o.cost))) * (1 - 0.7 * Math.min(1, pressure))
  const total = useful.reduce((n, o) => n + o.weight, 0) + skip
  let r = rng() * total
  for (const o of useful) {
    r -= o.weight
    if (r < 0) return o
  }
  return null
}

/** 반응을 물을 순서: 활성 플레이어 먼저 (10.4) */
export function reactionOrder(game: Game): Side[] {
  // 활성화 밖이면 선공 마커를 가진 플레이어부터 (FAQ abilities-16)
  const first = game.outside ? game.firstPlayer : game.turn
  return [first, other(first)]
}

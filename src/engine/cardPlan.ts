/**
 * 전술 카드 분배 계획 (사용자 2026-12-22: AI가 전술 카드를 어디에 어떻게 쓸지 라운드 시작점에 미리 정해 둔다).
 *
 * 카드 한 장은 능력을 쓰거나 비용을 내면 소모된다. 먼저 활성화한 유닛이 아무렇게나 쓰거나 비용으로 내 버리면
 * 그 카드가 정말 빛날 유닛이 쓸 수 없다. 그래서 라운드에 남은 단계 전체를 내다보고 카드마다 주인을 정한다.
 *
 * - 능력 카드: 아직 활성화할 아군마다, 그 능력을 쓸 단계(이동·공세·전투)에 쓴다고 보고 가치를 잰다.
 *   첫 무기 강화는 그 유닛이 쏠 수 있는 가장 좋은 공격이 늘어나는 만큼을 더한다.
 *   공세 단계 능력을 이동 단계에서 잴 때는 지금 쏠 각이 나온(사거리 안 적이 있는) 원거리형, 공성 모드, 움직이지 못하는 유닛이
 *   정지 상태를 지킨다고 본다 (예: 군수 공장의 '납작하게 만들어 주마!'는 정지 상태로 사격각을 재는 공성전차 몫)
 * - 할인 카드 (사관학교 고급 훈련 과정, 선조의 지혜): 전장의 지원 유닛이 이번 라운드에 CP 능력을 쓸 생각이면 할인을 받을 때까지
 *   준비 상태로 둔다. 할인을 받은 뒤, 또는 전개한 지원 유닛이 없거나 쓸 CP 능력이 없으면 아무나 비용으로 내도 된다
 * - 주인이 아닌 유닛이 그 카드의 능력을 쓰는 가중치는 낮추고, 비용을 낼 때도 맡겨 둔 카드는 마지막에 낸다.
 *   주인이 죽거나, 이미 그 단계 활성화를 마쳤거나, 조건(정지 상태 등)을 잃으면 다시 나눈다
 *
 * 계산은 판을 바꾸지 않고, 효과를 걸어 볼 때도 엔진 주사위를 건드리지 않는다. aiParam 'cardPlan' (0 = 끔)
 */
import { damageValue, expectedDamage, prefersRanged } from './ai'
import { aiParam } from './aiParams'
import { CARD_ACTIVES } from './cards'
import { weaponsFor } from './game'
import { alive, immobile, isEngaged, speedOf, unitDist } from './geometry'
import { chooseCards, type ReactionOption } from './reactions'
import { seeded, setEngineRng } from './rng'
import { activeOptions, type ActiveOption } from './abilities'
import type { CardState, Game, Side, Unit } from './types'
import { NEED_TRI } from './protoss'

type Phase = 'movement' | 'assault' | 'combat'
const ORDER: Phase[] = ['movement', 'assault', 'combat']
const PHASE_NAME: Record<Phase, string> = { movement: 'Movement', assault: 'Assault', combat: 'Combat' }
const DISCOUNTS = ['Advanced Training', 'Ancestral Wisdom']
/** 할인 카드는 지원 유닛이 할인을 받은 뒤에도 비용으로 낼 수 있으니, 먼저 내 버리면 CP 1을 그냥 잃는다: 웬만한 능력 카드보다 늦게 낸다 */
const DISCOUNT_VALUE = 3

/** 카드 한 장의 주인 */
export interface CardClaim {
  /** 카드 key */
  card: string
  cardName: { ko: string; en: string }
  /** 쓸 능력 id (할인 카드는 그 반응 id) */
  ability: string
  abilityName: { ko: string; en: string }
  /** 주인 유닛 uid (할인 카드는 받을 수 있는 지원 유닛 모두) */
  units: string[]
  /** 그 능력을 쓸 단계 */
  phase: Phase
  /** 주인이 쓸 때의 가치 */
  value: number
  discount?: boolean
  /** 주인의 비용 능력에 쓸 자원으로 남겨 둔 카드 (공성 측량). 주인은 이 카드로 비용을 내도 잃는 게 없다 */
  reserve?: boolean
}

/** 공성 측량을 믿고 쏜 갑충탄이 있으면 PE 1을 공세 단계까지 남겨 두는 값: 웬만한 능력 카드보다 위 (게임당 1회 갑충탄이 걸렸다) */
const TRI_VALUE = 4

/** 공성 측량(PE 1)을 남겨 둘 파괴자: 공성 측량을 믿고 쏜 갑충탄이 전장에 있고 (이동 단계에 소환하며 움직여 활성화됨으로 남는다), 파괴자가 이번 라운드 공세 단계에 아직 쓸 수 있다 */
function triReserve(g: Game, own: Unit[]): Unit[] {
  if (g.phase === 'combat') return []
  return own.filter(
    (r) =>
      r.card.abilities.some((a) => a.kind === 'rule' && a.id === 'Siege Triangulation') &&
      !(g.phase === 'assault' && r.activated) &&
      !(r.activesUsed ?? []).includes('Siege Triangulation') &&
      g.units.some((s) => s.onField && alive(s) && !(g.phase === 'assault' && s.activated) && (s.flags ?? []).includes(`parent:${r.uid}`) && (s.flags ?? []).includes(NEED_TRI)),
  )
}

const hasStatus = (u: Unit, s: string) => (u.statuses ?? []).includes(s)
const supportCp = (u: Unit) => u.card.type === 'Support' && u.card.abilities.some((a) => a.kind === 'rule' && a.type === 'Active' && typeof a.cost === 'number' && a.cost > 0)

/**
 * 이 지원 유닛이 그 단계에 CP를 쓰는 능력을 쓸 생각이 있는지: 비용이 적힌 자기 능력 후보가 쓸 만한 가중치로 나온다.
 * 지원 유닛이 있어도 쓸 일이 없으면(치유할 아군이 없는 의무관 등) 할인 카드를 아무나 낸다 (사용자 2026-12-22)
 */
function plansCp(g: Game, u: Unit, p: Phase): boolean {
  const { g: g1, u: u1 } = projected(g, u, p)
  try {
    return activeOptions(g1, u1.uid).some((o) => !o.card && typeof o.ability.cost === 'number' && o.ability.cost > 0 && o.weight >= CP_USE_MIN)
  } catch {
    return false
  }
}
const CP_USE_MIN = 0.3

/** 이번 라운드에 아직 남은 단계 (지금 단계 포함) */
function phasesLeft(g: Game): Phase[] {
  const i = ORDER.indexOf(g.phase as Phase)
  return i < 0 ? [] : ORDER.slice(i)
}

/** 그 단계에 아직 활성화할 수 있는 유닛인지 */
function stillActs(g: Game, u: Unit, p: Phase): boolean {
  if (!u.onField || !alive(u)) return false
  if (p === g.phase) return !u.activated
  return true
}

/** 지금 쏠 각이 나와 정지 상태를 지킬 유닛인지 (공세 단계 능력을 이동 단계에서 잴 때) */
function staysStill(g: Game, u: Unit): boolean {
  if (!hasStatus(u, 'STATIONARY')) return false
  if (hasStatus(u, 'SIEGE MODE') || immobile(u)) return true
  if (!prefersRanged(u) || isEngaged(g, u)) return false
  const rng = Math.max(0, ...weaponsFor(u, 'Assault').map((w) => (typeof w.stat.rng === 'number' ? w.stat.rng : 0)))
  return g.units.some((e) => e.side !== u.side && e.onField && alive(e) && unitDist(u, e) <= rng + 1e-6)
}

/** 그 단계에 이 유닛이 쓴다고 본 판 */
function projected(g: Game, u: Unit, p: Phase): { g: Game; u: Unit } {
  if (p === g.phase) return { g, u }
  const still = staysStill(g, u)
  const u1: Unit = { ...u, activated: false, statuses: still ? u.statuses : (u.statuses ?? []).filter((s) => s !== 'STATIONARY') }
  return { g: { ...g, phase: p, units: g.units.map((x) => (x.uid === u.uid ? u1 : x)) }, u: u1 }
}

/** 이 유닛이 쏠 수 있는 가장 좋은 원거리 공격 가치 (사거리 + 정지하지 않으면 속도 안) */
function bestShot(g: Game, u: Unit): number {
  const move = hasStatus(u, 'STATIONARY') || g.phase !== 'movement' ? 0 : (speedOf(u, g) ?? 0)
  let best = 0
  for (const w of weaponsFor(u, 'Assault')) {
    if (typeof w.stat.rng !== 'number') continue
    for (const e of g.units) {
      if (e.side === u.side || !e.onField || !alive(e) || unitDist(u, e) > w.stat.rng + move + 1e-6) continue
      best = Math.max(best, damageValue(e, expectedDamage(g, u, e, w, 'ranged')))
    }
  }
  return best
}

/** 능력을 걸어 본 뒤 이 유닛의 사격 가치가 늘어난 만큼 (강화가 바뀌지 않으면 0) */
function shotGain(g: Game, u: Unit, apply: (g: Game) => Game): number {
  let g1: Game
  const prev = setEngineRng(seeded(1))
  try {
    g1 = apply(g)
  } catch {
    return 0
  } finally {
    setEngineRng(prev)
  }
  const u1 = g1.units.find((x) => x.uid === u.uid)
  if (!u1 || (u1.boosts === u.boosts && u1.mods === u.mods)) return 0
  return Math.max(0, bestShot(g1, u1) - bestShot(g, u))
}

/** 카드 능력 하나를 이 유닛이 그 단계에 쓸 때의 가치 (쓸 수 없으면 0) */
function claimValue(g: Game, u: Unit, card: CardState, abilityId: string, p: Phase): number {
  const a = card.card.cardAbilities.find((x) => x.id === abilityId)
  const h = a && CARD_ACTIVES[a.id]
  if (!a || !h) return 0
  const { g: g1, u: u1 } = projected(g, u, p)
  let opts
  try {
    opts = h(g1, u1, a)
  } catch {
    return 0
  }
  let best = 0
  for (const o of opts) {
    if (!(o.weight > 0)) continue
    best = Math.max(best, o.weight + 2 * shotGain(g1, u1, o.apply))
  }
  return best
}

const plans = new WeakMap<Game, Map<Side, CardClaim[]>>()

/**
 * side 쪽 전술 카드 분배 계획. 라운드 시작(이동 단계 첫 활성화 전)에 부르면 그 라운드 전체를 내다본 계획이고,
 * 라운드 중에는 남은 단계와 남은 유닛으로 다시 잰다 (주인이 그대로 쓸 수 있으면 같은 답)
 */
export function cardPlan(g: Game, side: Side): CardClaim[] {
  let bySide = plans.get(g)
  if (!bySide) plans.set(g, (bySide = new Map()))
  const hit = bySide.get(side)
  if (hit) return hit
  const out: CardClaim[] = []
  const left = phasesLeft(g)
  const own = g.units.filter((u) => u.side === side && alive(u) && u.onField)
  for (const c of g.cards?.[side] ?? []) {
    if (!c.ready) continue
    // 할인 카드: 이번 라운드에 아직 할인을 받지 않았고, CP 능력이 있는 지원 유닛이 아직 활성화할 수 있으면 남겨 둔다
    const disc = c.card.cardAbilities.find((a) => DISCOUNTS.includes(a.id))
    if (disc && !(g.onceUsed ?? []).includes(`${side}:${disc.id}:${g.round}`)) {
      const users = own.filter((u) => supportCp(u) && left.some((p) => stillActs(g, u, p) && plansCp(g, u, p)))
      if (users.length) {
        out.push({ card: c.key, cardName: c.card.name, ability: disc.id, abilityName: disc.name, units: users.map((u) => u.uid), phase: left[0], value: DISCOUNT_VALUE, discount: true })
        continue
      }
    }
    let best: { u: Unit; a: string; name: { ko: string; en: string }; p: Phase; v: number } | null = null
    for (const a of c.card.cardAbilities) {
      if (a.type !== 'Active' || !CARD_ACTIVES[a.id]) continue
      // 다른 카드 비용을 내야 하는 능력은 그 자원과 엮이니 계획에서 뺀다
      if (typeof a.cost === 'number' && a.cost > 0) continue
      for (const p of left) {
        if (!(a.phase === 'Any' ? p === g.phase : a.phase === PHASE_NAME[p])) continue
        for (const u of own) {
          if (!stillActs(g, u, p)) continue
          const v = claimValue(g, u, c, a.id, p)
          if (v > 0 && (!best || v > best.v + 1e-9)) best = { u, a: a.id, name: a.name, p, v }
        }
      }
    }
    if (best) out.push({ card: c.key, cardName: c.card.name, ability: best.a, abilityName: best.name, units: [best.u.uid], phase: best.p, value: best.v })
  }
  // 공성 측량 PE 1 남겨 두기 (사용자 2026-12-28: 80%를 보장할 때만 갑충탄, 공성 측량은 필요하면 적극적으로).
  // 맡긴 카드가 없는 자원 카드부터, 모자라면 주인 몫이 가장 작은 카드를 넘겨받는다
  for (const r of triReserve(g, own)) {
    const res = (g.cards?.[side] ?? []).filter((c) => c.ready && c.card.resource > 0).sort((a, b) => a.card.resource - b.card.resource)
    const free = res.find((c) => !out.some((x) => x.card === c.key))
    const take = free ?? res.map((c) => out.find((x) => x.card === c.key)!).filter((x) => !x.reserve && x.value < TRI_VALUE).sort((a, b) => a.value - b.value).map((x) => res.find((c) => c.key === x.card)!)[0]
    if (!take) continue
    const i = out.findIndex((x) => x.card === take.key)
    if (i >= 0) out.splice(i, 1)
    out.push({ card: take.key, cardName: take.card.name, ability: 'Siege Triangulation', abilityName: { ko: '공성 측량', en: 'Siege Triangulation' }, units: [r.uid], phase: 'assault', value: TRI_VALUE, reserve: true })
  }
  bySide.set(side, out)
  return out
}

const on = (side: Side) => aiParam(side, 'cardPlan') > 0

/**
 * 계획을 따른 카드 능력 가중치 배율: 주인이 계획한 능력을 쓰면 키우고, 주인이 아닌 유닛(또는 주인이 다른 능력)이 쓰면
 * 그 쓰임이 주인 몫만큼 값지지 않은 한 낮춘다
 */
export function claimScale(g: Game, o: ActiveOption): number {
  if (!o.card) return 1
  const side = g.units.find((u) => u.uid === o.unit)?.side
  if (!side || !on(side)) return 1
  const cl = cardPlan(g, side).find((c) => c.card === o.card)
  if (!cl || cl.discount) return 1
  const mine = cl.units.includes(o.unit) && cl.ability === o.ability.id
  if (mine) return 1.3
  // 지금 쓰는 쪽의 값이 주인 몫에 가까우면 그대로 둔다
  const u = g.units.find((x) => x.uid === o.unit)!
  const card = g.cards?.[side]?.find((c) => c.key === o.card)
  const here = card ? claimValue(g, u, card, o.ability.id, g.phase as Phase) : 0
  if (here >= 0.9 * cl.value) return 1
  return 0.15
}

/**
 * 비용을 낼 카드 (AI): 맡겨 둔 카드는 될 수 있으면 내지 않는다. 내야 하면 주인 몫이 가장 작은 카드부터.
 * 같으면 남는 자원이 가장 적게 (chooseCards와 같은 기준). 고른 카드 key 목록 (낼 수 없으면 undefined)
 */
export function aiPayWith(g: Game, side: Side, cost: number, except?: string): string[] | undefined {
  if (!(cost > 0)) return undefined
  const auto = chooseCards(g, side, cost, except)
  if (!auto || !on(side)) return auto?.map((c) => c.key)
  const held = new Map(cardPlan(g, side).map((c) => [c.card, c.value] as const))
  const lossOf = (set: CardState[]) => set.reduce((n, c) => n + (held.get(c.key) ?? 0), 0)
  if (lossOf(auto) === 0) return auto.map((c) => c.key)
  const ready = (g.cards?.[side] ?? []).filter((c) => c.ready && c.key !== except && c.card.resource > 0)
  const n = Math.min(ready.length, 12)
  let best: { set: CardState[]; loss: number; waste: number } | null = null
  for (let mask = 1; mask < 1 << n; mask++) {
    const set = ready.filter((_, i) => mask & (1 << i))
    const sum = set.reduce((a, c) => a + c.card.resource, 0)
    if (sum < cost || set.some((c) => sum - c.card.resource >= cost)) continue
    const loss = lossOf(set)
    const waste = sum - cost
    if (!best || loss < best.loss - 1e-9 || (Math.abs(loss - best.loss) <= 1e-9 && waste < best.waste)) best = { set, loss, waste }
  }
  return (best?.set ?? auto).map((c) => c.key)
}

/** 비용을 내면서 맡겨 둔 카드를 쓰면 잃는 주인 몫의 가치 합 (맡긴 카드가 없으면 0) */
export function spendsClaim(g: Game, side: Side, pay: string[] | undefined, except?: string, by?: { unit: string; ability: string }): number {
  if (!pay?.length || !on(side)) return 0
  const own = (c: CardClaim) => !!by && c.reserve && c.units.includes(by.unit) && c.ability === by.ability
  return cardPlan(g, side).reduce((n, c) => n + (c.card !== except && pay.includes(c.card) && !own(c) ? c.value : 0), 0)
}

/**
 * 자동 상대 반응 후보에 계획을 입힌다: 비용은 맡긴 카드를 피해서 내고, 맡긴 카드를 소모하는 반응(카드에 적힌 반응·맡긴 카드로 내는 비용)은
 * 가중치를 낮춘다
 */
export function planReactions(g: Game, side: Side, options: ReactionOption[]): ReactionOption[] {
  if (!on(side)) return options
  const plan = cardPlan(g, side)
  if (!plan.length) return options
  return options.map((o) => {
    let x = o
    if (o.cost > 0 && !o.payWith) {
      const g1 = o.card && g.cards ? { ...g, cards: { ...g.cards, [side]: g.cards[side].map((c) => (c.key === o.card ? { ...c, ready: false } : c)) } } : g
      const pay = aiPayWith(g1, side, o.cost)
      if (pay) x = { ...x, payWith: pay }
    }
    const own = o.card ? plan.find((c) => c.card === o.card && !c.discount && !(o.unit && c.units.includes(o.unit))) : undefined
    const lost = (own?.value ?? 0) + spendsClaim(g, side, x.payWith, o.card)
    return lost > 0 ? { ...x, weight: Math.max(x.weight * 0.1, x.weight - 0.5 * lost) } : x
  })
}

/** 사람이 읽을 계획 (AI 생각 줄·테스트용) */
export function cardPlanText(g: Game, side: Side): string[] {
  const name = (uid: string) => g.units.find((u) => u.uid === uid)?.card.name.ko ?? uid
  return cardPlan(g, side).map((c) =>
    c.discount ? `${c.cardName.ko}: ${c.units.map(name).join('·')}의 ${c.abilityName.ko} 할인을 받은 뒤 비용으로` : `${c.cardName.ko}: ${name(c.units[0])}의 ${c.abilityName.ko}`,
  )
}

/**
 * 특수 능력 (기본 규칙서 10.1~10.3, 11장). 카드 문장을 능력 id별로 코드로 옮긴다.
 * - 상태: STATIONARY(라운드 시작 시 얻고 움직이면 잃음), SIEGE MODE, HIDDEN
 * - 지속 능력: 무기·방어·회피·대상 지정·인구수에 끼어든다
 * - 활성 능력: 활성화 중인 유닛이 행동 직전에 쓴다 (10.2). 이름별 라운드당 한 번 (REPEATABLE 제외)
 */
import { timed } from './aiTiming'
import { josa } from '../korean'
import { reportDamage, withDamageSource } from './damageLog'
import type { Keyword, Rule, RuleAbility, UnitCard, WeaponProfile } from '../types'
import { terran } from '../data/terran'
import { zerg } from '../data/zerg'
import { protoss } from '../data/protoss'
import { baseOf, boundR, innerR, sdPoint, type Base } from './shape'
import { highGroundCover, modelBlockers, modelSees, routeLength, routeToward, standOn } from './terrain'
import { autoPlaceRest, baseRadius, checkPlacement, cohesionOf, withinCohesion, displaceable, facingOf, inZone } from './geometry'
import { addLog, availableSupply, CONTROL_RANGE, currentSupply, getUnit, MARKER_BASE, other, returnToReserves, updateUnit, weaponCanTarget } from './game'
import { exposure, prismCounter, reactivateValue, seekerHitValue, seekersOn, priorityOf, PTS_REF } from './ai'
import { alive, baseDist, CONTACT, hasTag, immobile, isEngaged, netMod, speedOf, unitDist } from './geometry'
import { cardPressure, chooseCards, resourcesReady } from './reactions'
import { hitsLogged } from './attack'
import { parseTarget } from '../roster/combatCalc'
import { engineRng } from './rng'
import { fireWallSpot, longPickProblem, longToken } from './barrierAi'
import { turretSpot } from './turretAi'
import { aiParam } from './aiParams'
import { LONG_TOKEN, longOutline, longDist, segTokenDist, tokenCircles } from './tokenShape'
import type { Game, Model, Side, Token, Unit, UnitMod, WeaponBoost } from './types'
import { PROTOSS_ACTIVES, scarabSpent, feedbackAfter, protossDiscount, protossEvade, protossWeapon, resolveShuttles, shadeDetects } from './protoss'
import { CARD_ACTIVES, cantReturnToReserves, infestedBy, isKind, cardDiscount, chainOfAscension, resolveDropPoints, resolvePoison, scannedOut } from './cards'
import { CHEAP_FODDER_PTS, DECLARE_REACTIONS, ZERG_ACTIVES, afterBileBomb, bileBombFor, consumeFodder, lungeMove, modelPts, psionicLinkReady, removeOneModel, resolveBile, resolveTunnels, zergControl, zergEvade, zergTough, zergWeapon } from './zerg'

/* ───────── 상태 ───────── */

export const hasStatus = (u: Unit, s: string) => !!u.statuses?.includes(s)
export const withStatus = (u: Unit, s: string, on: boolean): string[] | undefined => {
  const rest = (u.statuses ?? []).filter((x) => x !== s)
  const next = on ? [...rest, s] : rest
  return next.length ? next : undefined
}
export const hasFlag = (u: Unit, f: string) => !!u.flags?.includes(f)
/** 이번 라운드에 카드로 놓인 구조물 (수정탑 소환·전진 수정탑·적대적 배양·오메가 망): 구조물 말고는 특수 능력을 못 쓴다 */
export const abilitiesOff = (u: Unit) => hasFlag(u, 'justSet')
export const hasAbility = (u: Unit, id: string) => (id === 'Structure' || !abilitiesOff(u)) && u.card.abilities.some((a) => a.kind === 'rule' && a.id === id)
/** 라운드 끝에 사라지는 유닛 (시한부 생명: 자동 포탑·파괴 드론, 카드로 잠깐 부른 유닛) */
export const timedLife = (u: Unit) => hasAbility(u, 'Timed Life') || hasFlag(u, 'timedLife')

/** 목표물 고정이 쓸모 있는 적: 전장의 아군 골리앗 유닛 하나라도 자동포로 그 적을 노릴 수 있다 (자동포는 지상 대상) */
function targetLockUseful(g: Game, u: Unit, e: Unit): boolean {
  return g.units.some(
    (f) =>
      f.side === u.side &&
      f.onField &&
      alive(f) &&
      (f.card.id === 'Goliath' || f.card.id === 'Infested Goliath') &&
      f.card.abilities.some((a) => a.kind === 'weapon' && a.id === 'Autocannon' && weaponCanTarget(a, e)),
  )
}

/** 탐지 (Detection, Ghost Visor): 카드에 적힌 거리 안의 적은 은신을 잃는다 (대부분 6″, 감염된 미사일 포탑 8″) */
const DETECTORS = ['Detection', 'Ghost Visor']
function detector(d: Unit): { ability: RuleAbility; range: number } | null {
  for (const id of DETECTORS) {
    if (!hasAbility(d, id)) continue
    const a = d.card.abilities.find((x): x is RuleAbility => x.kind === 'rule' && x.id === id)!
    return { ability: a, range: Number(/Within (\d+)"/.exec(a.rule.en)?.[1] ?? 6) }
  }
  return null
}
/** 이 유닛의 탐지 거리 (탐지가 없거나 꺼졌으면 0) */
export const detectRange = (d: Unit): number => detector(d)?.range ?? 0
export function isHidden(game: Game, u: Unit): boolean {
  if (!hasStatus(u, 'HIDDEN')) return false
  if (shadeDetects(game, u) || scannedOut(game, u)) return false
  return !game.units.some((d) => d.side !== u.side && d.onField && alive(d) && detectRange(d) > 0 && unitDist(d, u) <= detectRange(d) + 1e-6)
}

/** 은신(HIDDEN) 상태인데 지금 탐지돼 풀린 이유 (판 표시용). 은신이 아니거나 풀리지 않았으면 빈 배열 */
export function hiddenRevealedBy(game: Game, u: Unit): { ko: string; en: string }[] {
  if (!hasStatus(u, 'HIDDEN')) return []
  const out: { ko: string; en: string }[] = []
  for (const d of game.units) {
    const det = d.side === u.side || !d.onField || !alive(d) ? null : detector(d)
    if (!det || unitDist(d, u) > det.range + 1e-6) continue
    const a = det.ability
    out.push({ ko: `${d.card.name.ko}의 ${a.name.ko}(${det.range}″)`, en: `${d.card.name.en}'s ${a.name.en} (${det.range}″)` })
  }
  if (scannedOut(game, u)) out.push({ ko: '스캐너 탐색 마커(6″)', en: 'Scanner Sweep marker (6″)' })
  if (shadeDetects(game, u)) out.push({ ko: '네라짐 천리안 그림자(6″)', en: 'Nerazim Farsight shade (6″)' })
  return out
}

/** 은신이 풀린 이유 한 줄: '밤까마귀의 탐지(6″)로 은신이 탐지됨' */
export function hiddenRevealedText(game: Game, u: Unit): { ko: string; en: string } {
  const by = hiddenRevealedBy(game, u)
  return {
    ko: by.length ? `${by.map((b) => b.ko).join(', ')}로 은신이 탐지됨` : '은신이 탐지됨',
    en: by.length ? `HIDDEN revealed by ${by.map((b) => b.en).join(', ')}` : 'HIDDEN revealed',
  }
}

/** 크기 (공성 모드 시전차는 3) */
export const sizeOf = (u: Unit): number => (hasStatus(u, 'BURROWED') ? 0 : hasStatus(u, 'SIEGE MODE') && hasAbility(u, 'Mode Transformation') ? 3 : (u.card.stat.siz ?? 1))

/* ───────── 무기 ───────── */

const isMelee = (w: WeaponProfile) => w.stat.rng === 'E'
const boostHits = (b: WeaponBoost, w: WeaponProfile) =>
  b.weapons === 'all' || (b.weapons === 'melee' ? isMelee(w) : b.weapons === 'ranged' ? !isMelee(w) : b.weapons.includes(w.id))

/** 같은 이름 키워드는 겹치지 않는다 (10.1): 숫자가 큰 쪽 */
function addKeyword(list: Keyword[], k: Keyword): Keyword[] {
  const num = (x?: string) => Number((x ?? '').match(/\d+/)?.[0] ?? 0)
  const old = list.find((x) => x.name === k.name)
  if (old && num(old.suffix) >= num(k.suffix)) return list
  return [...list.filter((x) => x.name !== k.name), k]
}

/** 공성 모드 전용 무기 (11장 SIEGE MODE) */
export const isSiegeWeapon = (w: WeaponProfile) => w.stat.keyword.some((k) => k.name === 'SIEGE MODE')

/** 지금 쓸 수 있는 무기인지: 공성 모드면 공성 무기만, 아니면 공성 무기는 못 쓴다 */
export function weaponUsable(u: Unit, w: WeaponProfile): boolean {
  const siege = hasStatus(u, 'SIEGE MODE')
  if (isSiegeWeapon(w)) return siege
  const hasSiegeWeapon = u.card.abilities.some((a) => a.kind === 'weapon' && isSiegeWeapon(a))
  return !(siege && hasSiegeWeapon)
}

/**
 * 능력·강화를 반영한 무기 (대상에 따라 달라지는 것 포함). notes는 주사위 화면에 보여 줄 안내.
 */
export function effectiveWeapon(_game: Game, att: Unit, tgt: Unit | null, w: WeaponProfile): { weapon: WeaponProfile; notes: Rule[] } {
  let stat = { ...w.stat, keyword: [...w.stat.keyword] }
  const notes: Rule[] = []
  const near = (d: number) => !!tgt && unitDist(att, tgt) <= d + 1e-6
  const note = (ko: string, en: string) => notes.push({ ko, en })
  for (const b of att.boosts ?? []) {
    if (!boostHits(b, w) || (b.vs && b.vs !== tgt?.uid)) continue
    if (b.keyword) stat.keyword = addKeyword(stat.keyword, b.keyword)
    for (const k of b.keywords ?? []) stat.keyword = addKeyword(stat.keyword, k)
    if (b.dmg !== undefined) stat.dmg = b.dmg
    if (b.sDie) stat.sDie = b.sDie
    if (b.surge) stat.surge = [...new Set([...stat.surge, ...b.surge])]
    if (b.roa && typeof stat.roa === 'number') stat.roa = stat.roa + b.roa
    if (b.rng && typeof stat.rng === 'number') stat.rng = stat.rng + b.rng
    const KO: Record<string, string> = { PRECISION: '정밀', 'CRITICAL HIT': '치명타', 'ANTI-EVADE': '회피 억제', 'LONG RANGE': '장거리 사격', PIERCE: '관통', PINPOINT: '핀포인트', 'LOCKED IN': '정지 사격', 'INDIRECT FIRE': '간접 사격' }
    const kws = [...(b.keyword ? [b.keyword] : []), ...(b.keywords ?? [])]
    note(`${b.name.ko}: ${kws.length ? kws.map((k) => `${KO[k.name] ?? k.name}${k.suffix ?? ''}`).join(', ') : b.roa ? `타수 +${b.roa}` : b.rng ? `사거리 +${b.rng}″` : '강화'}`, `${b.name.en}: ${kws.length ? kws.map((k) => `${k.name} ${k.suffix ?? ''}`.trim()).join(', ') : b.roa ? `RoA +${b.roa}` : b.rng ? `Range +${b.rng}″` : 'boost'}`)
  }
  const ab = (id: string) => hasAbility(att, id)
  if (w.id.toLowerCase() === 'c-14 rifle' && near(8)) {
    if (ab('Slugthrower')) {
      stat.keyword = addKeyword(stat.keyword, { name: 'ANTI-EVADE', suffix: '(1)' })
      note('슬러그 탄: 8″ 안이라 회피 억제(1)', 'Slugthrower: ANTI-EVADE (1) within 8″')
    }
    if (ab('Grenades - Frag')) {
      stat.sDie = 'D6'
      note('파편 수류탄: 8″ 안이라 상성 주사위 D6', 'Frag Grenades: S Dice D6 within 8″')
    }
  }
  if (ab('Ares-Class Targeting System') && (w.id === 'Autocannon' || w.id === 'Underbelly Machine Gun')) stat.keyword = addKeyword(stat.keyword, { name: 'PRECISION', suffix: '(1)' })
  if (ab('Laser Targeting Systems') && w.id === 'Quad K12') stat.keyword = addKeyword(stat.keyword, { name: 'LONG RANGE', suffix: '(16")' })
  if (ab('Magrail Munitions') && w.id === 'Quad K12' && !att.gameUsed?.includes('Magrail Munitions')) {
    stat.keyword = addKeyword(stat.keyword, { name: 'PIERCE', suffix: 'Armoured (3)' })
    note('자기 레일 탄약: 게임 첫 공격이라 [중장갑](3) 관통', 'Magrail Munitions: first attack, PIERCE Armoured (3)')
  }
  if (ab('Aftershock Rounds') && hasStatus(att, 'SIEGE MODE') && isSiegeWeapon(w) && tgt) {
    const size = sizeOf(tgt)
    stat.dmg = Math.max(1, size)
    // 잠복하면 크기 0이라 최소값 1이 된다: 카드의 크기와 달라 버그로 보이기 쉬우니 이유를 쓴다 (사용자 2026-12-23)
    if (hasStatus(tgt, 'BURROWED')) note(`여진탄: 잠복 중이라 크기 ${tgt.card.stat.siz ?? 1}→0, 피해 1`, `Aftershock Rounds: BURROWED, Size ${tgt.card.stat.siz ?? 1}→0, Damage 1`)
    else if (size < 1) note(`여진탄: 크기 ${size}, 피해 1`, `Aftershock Rounds: Size ${size}, Damage 1`)
    else note(`여진탄: 피해 = 대상 크기 ${stat.dmg}`, `Aftershock Rounds: Damage = target Size ${stat.dmg}`)
  }
  // 폭발 유산탄: 이 밤까마귀가 놓은 자동 포탑의 가우스 포
  if (w.id === 'Gauss Cannon') {
    const parent = (att.flags ?? []).find((f) => f.startsWith('parent:'))?.slice(7)
    const raven = parent ? _game.units.find((x) => x.uid === parent) : undefined
    if (raven && hasAbility(raven, 'Explosive Shrapnel Shells')) {
      stat.surge = [...new Set([...stat.surge, 'Light'] as const)]
      stat.sDie = 'D3+1'
      note('폭발 유산탄: 상성 경장갑, D3+1', 'Explosive Shrapnel Shells: Surge Light, D3+1')
    }
  }
  // 표적 고정 (골리앗): 표시한 적을 자동포로 노리면 상성 경장갑·중장갑, D3+1
  // '아군 골리앗 유닛': 감염된 골리앗 카드에도 같은 문장이 있으니 감염된 골리앗도 골리앗이다 (이름 = 키워드, 사용자 2026-12-19)
  if (tgt && w.id === 'Autocannon' && (isKind(att, 'Goliath') || att.card.id === 'Infested Goliath') && hasFlag(tgt, `Target Lock:${att.side}`)) {
    stat.surge = [...new Set([...stat.surge, 'Light', 'Armoured'] as const)]
    stat.sDie = 'D3+1'
    note('표적 고정: 상성 경장갑·중장갑, D3+1', 'Target Lock: Surge Light/Armoured, D3+1')
  }
  // 살상용 분신: 홀로그램 분신 4″ 안의 적을 노리는 아군 무기에 정밀(1)
  if (tgt && _game.units.some((d) => d.side === att.side && d.onField && alive(d) && hasAbility(d, 'Lethal Hologram') && unitDist(d, tgt) <= 4 + 1e-6)) {
    stat.keyword = addKeyword(stat.keyword, { name: 'PRECISION', suffix: '(1)' })
    note('살상용 분신: 정밀(1)', 'Lethal Hologram: PRECISION (1)')
  }
  stat = zergWeapon(_game, att, tgt, w, stat, note)
  stat = protossWeapon(_game, att, tgt, w, stat, note)
  // 상승의 사슬 (탈다림): 첫 무기
  const chain = chainOfAscension(_game, att)
  if (chain.length) {
    for (const k of chain) stat.keyword = addKeyword(stat.keyword, k)
    note(`상승의 사슬: ${chain.map((k) => (k.name === 'PRECISION' ? '정밀' : '치명타') + k.suffix).join(', ')}`, `Chain of Ascension: ${chain.map((k) => `${k.name} ${k.suffix}`).join(', ')}`)
  }
  // 사거리 약화 (광학 섬광탄)와 장거리 사격 금지
  if (!isMelee(w)) {
    const rngMod = netMod((att.mods ?? []).filter((m) => m.stat === 'rng'))
    if (rngMod && typeof stat.rng === 'number') stat.rng = Math.max(0, stat.rng + rngMod)
    if (hasFlag(att, 'noLongRange')) stat.keyword = stat.keyword.filter((k) => k.name !== 'LONG RANGE')
  }
  return { weapon: { ...w, stat }, notes }
}

/* ───────── 방어·회피 ───────── */

/** 방어 수치 보정 (목표 수치를 몇 낮추나: + 면 쉬워짐) */
export function armourBonus(game: Game, u: Unit): { x: number; why: Rule[] } {
  const why: Rule[] = []
  let x = 0
  if (hasAbility(u, 'Veteran of Tarsonis') && game.config.markers.some((mk) => u.models.some((m) => baseDist(m, u.base, { x: mk.x, y: mk.y }, MARKER_BASE) <= CONTROL_RANGE + 1e-6))) {
    x += 1
    why.push({ ko: '타소니스의 베테랑: 임무 마커 3″ 안이라 방어 +1', en: 'Veteran of Tarsonis: +1 Armour within 3″ of a Mission Marker' })
  }
  return { x, why }
}

/** 지속 능력의 강인함 (중장갑 장판: 공성 모드가 아닐 때 1, 보조 갑피, 무리 어미) */
export function passiveTough(game: Game, u: Unit): { x: number; why: Rule[] } {
  const z = zergTough(game, u)
  if (hasAbility(u, 'Heavy Plating') && !hasStatus(u, 'SIEGE MODE')) return { x: z.x + 1, why: [{ ko: '중장갑 장판: 방어 굴림에 강인함(1)', en: 'Heavy Plating: TOUGH (1) on Armour Rolls' }, ...z.why] }
  return z
}

/** 회피 굴림을 할 수 있게 해 주는 지속 능력·상태 */
export function passiveEvade(game: Game, att: Unit, tgt: Unit, kind: 'ranged' | 'melee' | 'impact'): (Rule & { mod?: number }) | null {
  const p = protossEvade(game, tgt, kind)
  if (p) return p
  if (kind === 'impact') return null
  const z = zergEvade(game, att, tgt, kind)
  if (z) return z
  if (isHidden(game, tgt)) return { ko: '은신: 모든 공격에 회피 굴림을 해요.', en: 'HIDDEN: may Evade every attack.' }
  if (kind === 'melee' && hasFlag(tgt, 'Combat Shield')) return { ko: '전투 방패: 근접 공격에 회피 굴림을 해요.', en: 'Combat Shield: may Evade Close Combat Attacks.' }
  if (kind === 'ranged' && highGroundCover(game, att, tgt)) return { ko: '고지대 엄폐: 더 낮은 곳에서 쏜 원거리 공격이라 회피 굴림을 해요 (7.1.3).', en: 'High Ground Cover: Ranged Attack from a lower elevation, so the target may Evade (7.1.3).' }
  if (kind === 'ranged') {
    const attEng = isEngaged(game, att)
    const tgtEng = isEngaged(game, tgt)
    if ((attEng && !tgtEng && hasAbility(att, 'Indomitable')) || (!attEng && tgtEng && hasAbility(tgt, 'Indomitable')))
      return { ko: '불굴: 교전 중인 유닛과 교전 중이 아닌 유닛 사이의 공격이라 회피 굴림을 해요.', en: 'Indomitable: attack between an Engaged and an Unengaged unit, so the defender may Evade.' }
  }
  return null
}

/** 원거리 대상 지정에 끼어드는 지속 능력. undefined면 기본 규칙대로 */
export function targetingOverride(game: Game, att: Unit, tgt: Unit, w: WeaponProfile): { ok: boolean; ko: string; en: string } | undefined {
  if (!weaponUsable(att, w)) return { ok: false, ko: hasStatus(att, 'SIEGE MODE') ? '공성 모드에서는 공성 무기만 써요.' : '공성 모드일 때만 쓰는 무기예요.', en: 'Siege Mode weapon rules.' }
  if (isHidden(game, tgt) && !(w.id === 'Bile Bomb' && bileBombFor(game, att, tgt)) && !att.models.some((m) => tgt.models.some((n) => baseDist(m, att.base, n, tgt.base) <= 4 + 1e-6)))
    return hasStatus(tgt, 'BURROWED')
      ? { ok: false, ko: '잠복 중이라 은신 상태예요. 4″ 안에서만 노릴 수 있어요 (탐지 능력 유닛이 6″ 안에 오면 풀려요).', en: 'BURROWED, so HIDDEN: targetable only from within 4″ (a Detection unit within 6″ reveals it).' }
      : { ok: false, ko: '은신 중이라 4″ 안에서만 노릴 수 있어요 (탐지 능력 유닛이 6″ 안에 오면 풀려요).', en: 'HIDDEN: targetable only from within 4″ (a Detection unit within 6″ reveals it).' }
  const engagedWithTgt = game.units.length > 0 && unitDist(att, tgt) <= 1 + 1e-6
  if (hasAbility(att, 'Point Blank') && hasStatus(att, 'SIEGE MODE') && engagedWithTgt) return { ok: false, ko: '영거리 사격: 공성 모드에서는 교전 중인 적을 못 노려요.', en: 'Point Blank: no targeting Engaged enemies in Siege Mode.' }
  const attEng = isEngaged(game, att)
  const tgtEng = isEngaged(game, tgt)
  if (attEng && !tgtEng && hasAbility(att, 'Indomitable')) return { ok: true, ko: '', en: '' }
  if (!attEng && tgtEng && hasAbility(tgt, 'Indomitable')) return { ok: true, ko: '', en: '' }
  return undefined
}

/** 충격(IMPACT)에 면역 (은신) */
export const impactImmune = (game: Game, tgt: Unit) => isHidden(game, tgt) || hasAbility(tgt, 'Biological Structure')

/* ───────── 인구수 ───────── */

/** 마커 경합에 쓰는 인구수 (지휘관 +1, 자유의 투사 최소 1) */
export function controlSupply(game: Game, u: Unit, base: number): number {
  let s = base
  if (hasAbility(u, 'Commander')) s += 1
  if (hasFlag(u, 'supplyDepot')) s += 1
  s = zergControl(game, u, s)
  if (s < 1 && game.units.some((r) => r.side === u.side && r.uid !== u.uid && r.onField && alive(r) && hasAbility(r, 'Freedom Fighters') && unitDist(r, u) <= 8 + 1e-6)) s = 1
  return s
}
/** 보급품 계산에서 0으로 치는 유닛 (첨단 의료 시설) */
export const freeSupply = (u: Unit) => hasAbility(u, 'Advanced Medic Facilities')

/* ───────── 카드에 영구히 붙는 지속 능력 ───────── */

/** 키네틱 폼: 체력 +1 */
export function bakePassives(u: Unit): Unit {
  if (hasAbility(u, 'Kinetic Foam')) return { ...u, card: { ...u.card, stat: { ...u.card.stat, hp: u.card.stat.hp + 1 } } }
  return u
}

/* ───────── 활성 능력 ───────── */

/* ───────── 소환·구조물 ───────── */

const ALL_UNITS: UnitCard[] = [terran, zerg, protoss].flatMap((r) => r.units)
export const cardById = (id: string) => ALL_UNITS.find((c) => c.id === id)

/** 구조물: 활성화할 수 없고 인구수 0, 마커를 점령·경합하지 못한다 */
export const isStructure = (u: Unit) => hasAbility(u, 'Structure')
/** 미끼: 교전하지 않는다 */
export const neverEngaged = (u: Unit) => hasAbility(u, 'Decoy')

/**
 * 유닛을 전장에 새로 놓는다 (소환·설치). near 둘레에서 놓을 수 있는 첫 자리 (교전 범위 밖).
 * at이 있으면 거기서 within″ 안, 적에게 가장 가까운 자리를 고른다.
 */
/** minFoe: 적 모형과 이 거리보다 멀어야 한다 (구조물 카드: 10″) */
export function summonUnit(game: Game, cardId: string, side: Side, near: { x: number; y: number }, within: number, parent?: string, minFoe = 1): Game {
  const card = cardById(cardId)
  if (!card) return game
  // 번호는 게임 안에 둔다: 같은 기록이면 어느 기기에서든 같은 uid (멀티 플레이·리플레이)
  const summonSeq = (game.summons ?? 0) + 1
  const uid = `${side}-${card.id}-s${summonSeq}`
  const base = baseOf(card)
  // 소환 유닛(광물 0)은 카드의 모형 수 전부를 놓는다: 대표 모형은 맞닿게, 나머지는 대형 안에 (11장 SUMMON). 예: 애바퀴 3기
  const count = card.squad[0]?.pts === 0 ? Math.max(1, card.squad[0].modelMax) : 1
  const proto: Unit = {
    uid,
    side,
    card,
    r: baseRadius(card),
    base,
    models: Array.from({ length: count }, (_, i) => ({ id: 900000 + summonSeq * 10 + i, x: near.x, y: near.y, rot: facingOf(side) })),
    onField: true,
    activated: true,
    damage: 0,
    roundStartSupply: 0,
    disengaged: false,
    statuses: undefined,
    flags: parent ? [`parent:${parent}`] : undefined,
  }
  const foes = game.units.filter((e) => e.side !== side && e.onField && alive(e))
  let best: { models: Unit['models']; d: number } | null = null
  for (let r = 0; r <= within + 1e-6; r += 0.5)
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2
      const lead = { id: proto.models[0].id, x: near.x + Math.cos(a) * r, y: near.y + Math.sin(a) * r, rot: facingOf(side) }
      if (lead.x < base.a || lead.y < base.a || lead.x > game.config.board.w - base.a || lead.y > game.config.board.h - base.a) continue
      if (!checkPlacement(game, { ...proto, models: [lead] }, [lead]).ok) continue
      // 나머지 모형: 대형 안에, 적 교전 범위 밖에. 다 못 놓는 자리는 모두 놓이는 자리가 없을 때만 쓴다
      const models = count > 1 ? autoPlaceRest(game, { ...proto, models: [lead, ...proto.models.slice(1)] }, [lead], undefined, minFoe) : [lead]
      const u = { ...proto, models }
      if (!checkPlacement(game, u, models).ok) continue
      const d = foes.length ? Math.min(...foes.map((e) => unitDist(u, e))) : Infinity
      if (d <= minFoe + 1e-6) continue
      if (!best || models.length > best.models.length || (models.length === best.models.length && d < best.d)) best = { models, d }
    }
  if (!best) return game
  // 새로 놓인 유닛도 이번 라운드에 인구수가 줄면 상대가 승점을 얻는다 (FAQ keywords-10/11)
  const placed = { ...proto, models: best.models }
  const unit = { ...placed, roundStartSupply: currentSupply(placed) }
  return addLog({ ...game, units: [...game.units, unit], summons: summonSeq }, side, `${card.name.ko} 소환`, `${card.name.en} summoned`)
}

/**
 * 소환 SUMMON (11장): 대표 모형을 부모 유닛 모형과 베이스를 맞대어 놓는다. 적 교전 범위·상대 영향권 안은 안 되고,
 * 잔여 보급품이 모자라면 소환하지 못한다. 놓을 자리가 없으면 게임을 그대로 돌려준다.
 * 자리는 toward 쪽(없으면 가장 가까운 적 쪽)에 가까운 곳부터.
 */
export function summonNextTo(game: Game, cardId: string, parentUid: string, toward?: { x: number; y: number }): Game {
  const card = cardById(cardId)
  const parent = game.units.find((x) => x.uid === parentUid)
  if (!card || !parent || !parent.onField) return game
  if ((card.squad[0]?.supply ?? 0) > availableSupply(game, parent.side)) return game
  const base = baseOf(card)
  const r = baseRadius(card)
  const foes = game.units.filter((e) => e.side !== parent.side && e.onField && alive(e))
  const aim = toward ?? (foes.length ? [...foes].sort((a, b) => unitDist(parent, a) - unitDist(parent, b))[0].models[0] : undefined)
  const cands: { x: number; y: number; d: number }[] = []
  for (const pm of parent.models)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2
      const R = boundR(parent.base) + r + 0.05
      const p = { x: pm.x + Math.cos(a) * R, y: pm.y + Math.sin(a) * R }
      // 타원 베이스: 맞닿을 때까지 안쪽으로 당긴다
      let q = p
      for (let t = 0; t < 12; t++) {
        const gap = baseDist(q, base, pm, parent.base)
        if (gap <= 0.08) break
        q = { x: q.x - Math.cos(a) * (gap - 0.04), y: q.y - Math.sin(a) * (gap - 0.04) }
      }
      cands.push({ ...q, d: aim ? Math.hypot(q.x - aim.x, q.y - aim.y) : 0 })
    }
  cands.sort((a, b) => a.d - b.d)
  // 모형이 여럿인 소환 유닛(애바퀴)은 모두 놓이는 자리를 먼저 찾는다
  const want = card.squad[0]?.pts === 0 ? Math.max(1, card.squad[0].modelMax) : 1
  let fallback: Game | null = null
  for (const c of cands) {
    const g1 = summonUnit(game, cardId, parent.side, c, 0, parentUid)
    if (g1 === game) continue
    const u = g1.units[g1.units.length - 1]
    if (u.models.some((m) => inZone(game, other(parent.side), m, u.base))) continue
    if (u.models.length >= want) return g1
    if (!fallback || u.models.length > fallback.units[fallback.units.length - 1].models.length) fallback = g1
  }
  return fallback ?? game
}

/** 시한부 생명: 라운드 종료 시 제거 */
export function removeTimedLife(game: Game): Game {
  return { ...game, units: game.units.filter((u) => !((hasAbility(u, 'Timed Life') || hasFlag(u, 'timedLife')) && u.onField)) }
}

/** 고른 자리 (긴 토큰이면 방향 rot도) */
export type PickPt = { x: number; y: number; rot?: number }

/** 소환·설치할 자리 조건과, 고른 자리에 놓는 효과 */
export interface SummonPick {
  /** 놓을 유닛 카드 (베이스 크기). 토큰·표지면 token */
  cardId?: string
  token?: { r: number; name: Rule }
  /** 이 유닛(들) 중 하나에서 within″ 안 (없으면 판 어디든) */
  near?: { units: string[]; within: number; wholly?: boolean; /** 이 모형들에서만 잰다 (모형마다 토큰 하나: 부식성 담즙) */ models?: number[] }
  /** 적 모형에서 이보다 멀리 (기본 1″, 음수면 조건 없음) */
  awayFrom?: number
  /** 지면에만 (지붕 위 금지) */
  groundOnly?: boolean
  /** 이 유닛의 시야 안 (7.1) */
  los?: string
  /** 템플릿: 모형·토큰과 겹쳐도 된다 (역병 등) */
  template?: boolean
  /** 고르는 점은 기준일 뿐 (염동력 밀치기의 방벽 가운데): 겹침은 check가 본다 */
  free?: boolean
  /**
   * check가 허락하는 자리를 그림으로 (놓을 것의 중심이 들어갈 곳): 선분(점이면 a=b)마다 r″ 안을 합친 영역.
   * 판에 밝게 보이고, 밖을 가리키면 그 끝으로 당긴다 (점막 확산: 진입 경계·점막 종양 6″ 안)
   */
  zone?: (g: Game) => PickZone
  /** 템플릿을 이 자리에 놓으면 덮이는 유닛마다 짧은 예상 (판에 꼬리표로) */
  preview?: (g: Game, p: { x: number; y: number }) => { uid: string; ko: string; en: string }[]
  /** 그 밖의 자리 조건 (진입 경계·점막 종양 6″ 안 등). 맞지 않으면 이유 */
  check?: (g: Game, p: { x: number; y: number }) => Rule | null
  /** 안내문에 덧붙일 조건 설명 */
  hint?: Rule
  /** 사람이 고르는 선택지에 보일 능력 효과 한 줄 (자리를 고르므로 대상별 요약 대신) */
  does?: Rule
  /**
   * 긴 토큰 (40×100mm 화염 벽·역장 방벽): 사람이 방향도 고른다 (고른 점의 rot, 긴 변 방향).
   * 자리 조건은 그 직사각형으로 잰다 (near, 판, 겹침, 막는 지형)
   */
  long?: { kind: 'fireWall' | 'forceWall'; owner: string }
  apply: (g: Game, p: PickPt) => Game
  /** 이것을 놓은 판에서 이어서 고를 다음 자리 (모형마다 토큰 하나). 없으면 끝 */
  more?: (g: Game) => SummonPick | null
  /** 여러 개 중 몇 번째인지 (안내용) */
  step?: { i: number; n: number }
}

/** 자리 영역: 선분(점이면 a=b)에서 r″ 안을 합친 곳 */
export type PickZone = { a: { x: number; y: number }; b: { x: number; y: number }; r: number }[]

/** 영역 안 가장 가까운 점 (안이면 그대로) */
export function zoneNearest(zone: PickZone, p: { x: number; y: number }): { x: number; y: number } | null {
  let best: { d: number; q: { x: number; y: number } } | null = null
  for (const c of zone) {
    const dx = c.b.x - c.a.x
    const dy = c.b.y - c.a.y
    const L = dx * dx + dy * dy
    const t = L ? Math.max(0, Math.min(1, ((p.x - c.a.x) * dx + (p.y - c.a.y) * dy) / L)) : 0
    const o = { x: c.a.x + dx * t, y: c.a.y + dy * t }
    const d = Math.hypot(p.x - o.x, p.y - o.y)
    if (d <= c.r) return p
    const k = (c.r - 0.02) / d
    const q = { x: o.x + (p.x - o.x) * k, y: o.y + (p.y - o.y) * k }
    const moved = d - c.r
    if (!best || moved < best.d) best = { d: moved, q }
  }
  return best?.q ?? null
}

/** 유닛의 모형 하나라도 그 자리(반지름 r의 토큰)를 볼 수 있는지 (7.1) */
export function seesPoint(g: Game, u: Unit, p: { x: number; y: number }, r: number): boolean {
  const pt = { ...u, uid: '__point', base: { a: r, b: r }, statuses: [], card: { ...u.card, stat: { ...u.card.stat, siz: 0 } } } as Unit
  const m = { id: 0, x: p.x, y: p.y, rot: 0 }
  return u.models.some((am) => modelSees(g, u, am, pt, m, sizeOf))
}

/** 유닛 a의 모형 하나라도 유닛 b의 모형 하나를 볼 수 있는지 (7.1) */
export function unitSees(g: Game, a: Unit, b: Unit): boolean {
  return a.models.some((am) => b.models.some((bm) => modelSees(g, a, am, b, bm, sizeOf)))
}

/** 이만큼 가까우면 '베이스 접촉' (소환: 대표 모형이 부모 유닛과 닿게) */
export const CONTACT_WITHIN = 0.05
/** 자리 범위 이름: '2″ 안', 아주 가까우면 '베이스 접촉' */
export function nearLabel(near: NonNullable<SummonPick['near']>): Rule {
  if (near.within <= CONTACT_WITHIN) return { ko: '베이스 접촉', en: 'base contact' }
  return near.wholly ? { ko: `${near.within}″ 안에 통째로`, en: `wholly within ${near.within}″` } : { ko: `${near.within}″ 안`, en: `within ${near.within}″` }
}

/** 고른 자리가 조건에 맞지 않는 이유 (맞으면 null) */
export function pickProblem(g: Game, side: Side, pk: SummonPick, p: PickPt): Rule | null {
  if (pk.long) return longPickProblem(g, longToken(pk.long.kind, side, pk.long.owner, p), pk.near) ?? pk.check?.(g, p) ?? null
  const card = pk.cardId ? cardById(pk.cardId) : undefined
  if (!card && !pk.token) return { ko: '카드를 찾을 수 없어요.', en: 'Card not found.' }
  const b = card ? baseOf(card) : { a: pk.token!.r, b: pk.token!.r }
  const m = { id: 0, x: p.x, y: p.y, rot: facingOf(side) }
  if (pk.near) {
    const ok = pk.near.units.some((uid) => {
      const u = g.units.find((x) => x.uid === uid)
      return u?.onField && u.models.some((n) => (!pk.near!.models || pk.near!.models.includes(n.id)) && baseDist(n, u.base, m, b) + (pk.near!.wholly ? 2 * Math.max(b.a, b.b) : 0) <= pk.near!.within + 1e-6)
    })
    if (!ok) {
      if (pk.near.within <= CONTACT_WITHIN) return { ko: '베이스가 닿게 놓아야 해요.', en: 'Must be set in base contact.' }
      return pk.near.wholly ? { ko: `${pk.near.within}″ 안에 통째로 놓아야 해요.`, en: `Must be set wholly within ${pk.near.within}″.` } : { ko: `${pk.near.within}″ 안에 놓아야 해요.`, en: `Must be set within ${pk.near.within}″.` }
    }
  }
  const { w, h } = g.config.board
  if (p.x - b.a < 0 || p.y - b.a < 0 || p.x + b.a > w || p.y + b.a > h) return { ko: '판 안에 놓아야 해요.', en: 'Must be on the table.' }
  // 토큰은 크기 0 지형이라 모형·다른 토큰과 겹치게 놓을 수 없다 (7.3.1)
  if (pk.token && !pk.template && !pk.free) {
    if (g.units.some((o) => o.onField && alive(o) && o.models.some((n) => baseDist(n, o.base, m, b) < -1e-3)))
      return { ko: '모형 베이스와 겹치게 놓을 수 없어요 (토큰은 지형, 7.3.1).', en: "Can't overlap a model's base (tokens are terrain, 7.3.1)." }
    if ((g.tokens ?? []).some((t) => Math.hypot(t.x - p.x, t.y - p.y) < b.a + TOKEN_R - 1e-3))
      return { ko: '다른 토큰과 겹치게 놓을 수 없어요.', en: "Can't overlap another token." }
  }
  if (pk.los) {
    const u = g.units.find((x) => x.uid === pk.los)
    if (u && !seesPoint(g, u, p, b.a)) return { ko: '시야가 닿지 않는 자리예요 (7.1).', en: 'No Line of Sight to that spot (7.1).' }
  }
  const away = pk.awayFrom ?? 1
  if (away >= 0 && g.units.some((e) => e.side !== side && e.onField && alive(e) && e.models.some((n) => baseDist(n, e.base, m, b) <= away + 1e-6)))
    return { ko: `적 모형에서 ${away}″보다 멀리 놓아야 해요.`, en: `Must be more than ${away}″ from enemy models.` }
  // 소환(베이스 접촉): 상대 영향권 안에는 놓지 못한다 (SUMMON)
  if (card && pk.near && pk.near.within <= CONTACT_WITHIN && inZone(g, other(side), m, b)) return { ko: '상대 영향권 안에는 소환할 수 없어요.', en: "Can't be summoned within the opponent's Zone of Influence." }
  if (pk.groundOnly && standOn(g, p)) return { ko: '지면에만 놓을 수 있어요.', en: 'Ground level only.' }
  return pk.check?.(g, p) ?? null
}

/** 고른 자리가 맞지 않으면 그 근처에서 놓을 수 있는 가장 가까운 자리 (범위 밖이면 범위 끝으로 당긴다). 없으면 null */
export function snapPick(g: Game, side: Side, pk: SummonPick, p: PickPt): PickPt | null {
  // 템플릿(역병)은 놓으면 주사위를 굴리니 미리 놓아 보지 않는다
  const tryApply = (q: PickPt) => pk.template || pk.free || pk.apply(g, q) !== g
  const fits = (q: PickPt) => !pickProblem(g, side, pk, q) && tryApply(q)
  if (!pickProblem(g, side, pk, p) && fits(p)) return p
  const card = pk.cardId ? cardById(pk.cardId) : undefined
  const b = card ? baseOf(card) : { a: pk.token!.r, b: pk.token!.r }
  // 긴 토큰: 통째로 안이면 긴 변 절반, 아니면 짧은 변 절반 (방향은 고른 그대로)
  const r = pk.long ? (pk.near?.wholly ? LONG_TOKEN.l / 2 : LONG_TOKEN.w / 2) : Math.max(b.a, b.b)
  // 1) 범위 밖이면 가장 가까운 기준 모형 쪽으로 범위 끝까지 당긴다
  let c: PickPt = p
  if (pk.near) {
    let best: { d: number; q: { x: number; y: number } } | null = null
    for (const uid of pk.near.units) {
      const u = g.units.find((x) => x.uid === uid)
      if (!u?.onField) continue
      const ur = Math.max(u.base.a, u.base.b)
      for (const n of u.models) {
        if (pk.near.models && !pk.near.models.includes(n.id)) continue
        const d = Math.hypot(p.x - n.x, p.y - n.y)
        const reach = ur + r + pk.near.within - (pk.near.wholly ? 2 * r : 0) - 0.02
        const q = d <= reach ? p : { x: n.x + ((p.x - n.x) * reach) / d, y: n.y + ((p.y - n.y) * reach) / d, rot: p.rot }
        const moved = Math.hypot(q.x - p.x, q.y - p.y)
        if (!best || moved < best.d) best = { d: moved, q }
      }
    }
    if (best) c = best.q
  }
  // 영역(점막 확산 등) 밖이면 영역 끝으로 당긴다
  if (pk.zone) {
    const q = zoneNearest(pk.zone(g), c)
    if (q) c = { ...q, ...(p.rot !== undefined ? { rot: p.rot } : {}) }
  }
  const { w, h } = g.config.board
  const clampIn = (q: PickPt): PickPt => ({ x: Math.min(w - b.a - 0.01, Math.max(b.a + 0.01, q.x)), y: Math.min(h - b.b - 0.01, Math.max(b.b + 0.01, q.y)), ...(p.rot !== undefined ? { rot: p.rot } : {}) })
  c = clampIn(c)
  if (fits(c)) return c
  // 적 X″ 밖 (수정탑·표지 등 10″): 아래 둘레 찾기(4″)로는 금지 구역 깊숙한 곳에서 못 나오니, 가까운 적에게서 곧장 밀어낸다
  const away = pk.awayFrom ?? 1
  if (away >= 2 && !pk.long) {
    const enemies = g.units.filter((e) => e.side !== side && e.onField && alive(e))
    for (let k = 0; k < 12; k++) {
      const m = { id: 0, x: c.x, y: c.y, rot: facingOf(side) }
      let worst: { d: number; x: number; y: number } | null = null
      for (const e of enemies)
        for (const n of e.models) {
          const d = baseDist(n, e.base, m, b)
          if (d <= away + 1e-6 && (!worst || d < worst.d)) worst = { d, x: n.x, y: n.y }
        }
      if (!worst) break
      const dx = c.x - worst.x
      const dy = c.y - worst.y
      const L = Math.hypot(dx, dy)
      const [ux, uy] = L > 1e-6 ? [dx / L, dy / L] : [0, -1]
      const push = away - worst.d + 0.05
      const q = clampIn({ x: c.x + ux * push, y: c.y + uy * push })
      // 판 끝에 막혀 더 못 나가면 그만 (아래 둘레 찾기에 맡긴다)
      if (Math.hypot(q.x - c.x, q.y - c.y) < 0.01) break
      c = q
    }
    if (fits(c)) return c
  }
  // 2) 그래도 안 되면 (적·지형·다른 모형) 당긴 자리 둘레를 넓혀 가며 누른 곳에 가장 가까운 빈자리
  const tries: { x: number; y: number; rot?: number; d: number }[] = []
  for (let rad = 0.25; rad <= 4; rad += 0.25) {
    const n = Math.max(8, Math.round((2 * Math.PI * rad) / 0.25))
    for (let i = 0; i < n; i++) {
      const q: PickPt = { x: c.x + rad * Math.cos((2 * Math.PI * i) / n), y: c.y + rad * Math.sin((2 * Math.PI * i) / n), ...(p.rot !== undefined ? { rot: p.rot } : {}) }
      if (!pickProblem(g, side, pk, q)) tries.push({ ...q, d: Math.hypot(q.x - p.x, q.y - p.y) })
    }
  }
  tries.sort((a, z) => a.d - z.d)
  for (const q of tries.slice(0, 40)) if (tryApply(q)) return { x: q.x, y: q.y, ...(q.rot !== undefined ? { rot: q.rot } : {}) }
  return null
}

export interface ActiveOption {
  /** 기록되는 id: 유닛(카드):능력:대상:#순번 */
  id: string
  /** 예전 기록의 id (문구 포함). 다시 찾을 때만 */
  legacyId?: string
  unit: string
  ability: RuleAbility
  /** 실제로 낼 비용 */
  cost: number
  target?: string
  summary: Rule
  /** 비용이 바뀐 까닭 (사이오닉 연결, 우리의 마음은 하나, 흡수 등). 화면은 비용 칸에 따로 보인다 */
  costNote?: Rule
  /** 대상 목록의 그 대상 버튼에 덧붙이는 짧은 말 (예: 연계 타격 '지금 더 노릴 적 2') */
  targetNote?: Rule
  /** 코비드 반응로로 비용을 1 줄였다 (지표·기록용) */
  corvidCut?: boolean
  /** 자동 상대 가중치 */
  weight: number
  apply: (g: Game) => Game
  /** 이 효과로 약화를 받은 유닛 (반응 '회복' 시점) */
  debuffs?: string
  /** 쓴 뒤 배치(PLACE X): 화면이 자리를 고르게 한다. toward가 있으면 그 적 쪽으로 곧장 */
  place?: { unit: string; range: number; toward?: string; at?: { x: number; y: number } }
  /** 쓰면 활성화가 끝난다 */
  ends?: boolean
  /** 소환·설치: 사람이 놓을 자리를 고른다 (AI는 apply가 자리를 정한다) */
  pick?: SummonPick
  /** 행동 수에 안 세는 N″ 이동 (자, 빨리빨리!): 사람은 이동처럼 자리를 고른다 (AI는 apply가 옮긴다) */
  freeMove?: number
  /** freeMove를 이 유닛(이 유닛이 만든 갑충탄 등)이 한다. 없으면 능력을 쓴 유닛. AI는 apply가 옮긴다 */
  moveUnit?: string
  /** 재생성(X): 사람은 되돌릴 모형 자리를 판에서 고른다 (AI는 apply가 자동으로 놓는다) */
  respawn?: { unit: string; x: number }
  /** 카드에 적힌 능력이면 그 카드 (쓰면 소모) */
  card?: string
  /** AI: 공짜에 라운드가 끝나면 사라지는 효과라 좋은 자리가 있을 때 다른 선택보다 먼저 쓴다 (그리핀 지원) */
  eager?: boolean
  /** 사람이 고른, 비용을 낼 카드 */
  payWith?: string[]
  sourceName?: Rule
}

const PHASE_OF: Record<string, string> = { movement: 'Movement', assault: 'Assault', combat: 'Combat' }
const joinNote = (a: Rule | undefined, b: Rule): Rule => (a ? { ko: `${a.ko}, ${b.ko}`, en: `${a.en}, ${b.en}` } : b)
/** 비용 감소 안내: 'OO으로 비용 1 감소'. 카드에서 오면 카드 이름까지 (사관학교 고급 훈련 과정으로 비용 1 감소) */
const cutNote = (src: Rule, extra?: Rule): Rule => ({
  ko: `${josa(src.ko, '으로/로')} 비용 1 감소${extra ? `: ${extra.ko}` : ''}`,
  en: `Cost −1 from ${src.en}${extra ? `: ${extra.en}` : ''}`,
})
const repeatable = (a: RuleAbility) => /REPEATABLE/.test(a.rule.en)

export function addMod(g: Game, uid: string, mod: UnitMod): Game {
  const u = getUnit(g, uid)
  return updateUnit(g, uid, { mods: [...(u.mods ?? []).filter((m) => m.name.en !== mod.name.en), mod] })
}
export function addBoost(g: Game, uid: string, b: WeaponBoost): Game {
  const u = getUnit(g, uid)
  return updateUnit(g, uid, { boosts: [...(u.boosts ?? []).filter((x) => x.name.en !== b.name.en), b] })
}
export function addFlag(g: Game, uid: string, f: string): Game {
  const u = getUnit(g, uid)
  return updateUnit(g, uid, { flags: [...new Set([...(u.flags ?? []), f])] })
}
/** 비살상 피해 (11장): 피해 마커에 더하고 모형은 빼지 않는다 */
export function nonLethal(g: Game, uid: string, x: number): Game {
  const u = getUnit(g, uid)
  const damage = u.damage + x
  // 비살상 피해도 최종 피해에 더해져 보호막 수치를 넘으면 보호막 가동 상태를 잃는다 (FAQ units-3)
  return updateUnit(g, uid, { damage, shielded: u.shielded && damage <= (u.card.stat.shld ?? 0) })
}
/**
 * 자기 능력의 비살상 피해(X) (전투 자극제): '피해를 받는다'(11장 비살상 피해)라서 의무관 생명 유지 같은 피해 배분 전 반응을 쓸 수 있다.
 * 명령을 처리하는 중이면(deferHits) 쌓아 두고 흐름이 반응을 묻는다 (커뮤니티 제보 2026-12-22: 의무관 옆 불곰 자극제에 생명 유지가 안 뜸)
 */
export function selfNonLethal(g: Game, uid: string, x: number, label: Rule): Game {
  if (x <= 0) return g
  if (!g.deferHits) return nonLethal(g, uid, x)
  const u = getUnit(g, uid)
  return { ...g, pendingHits: [...(g.pendingHits ?? []), { uid, dmg: x, src: uid, phase: g.phase, label, side: u.side, nonLethal: true }] }
}
/**
 * 전투 방패·날렵함 (FAQ abilities-21): 적 특수 능력이 주는 피해(비살상 피해·사이오닉 폭풍·역병 포함)에도 회피 굴림을 한다.
 * 피해 1마다 주사위 하나를 굴린다 (가정: 특수 능력 피해는 주사위 묶음이 없다). from: 효과를 낸 쪽 (같은 편이면 회피 없음)
 */
export function abilityEvade(g: Game, uid: string, x: number, from: Side | null): { x: number; ev: number; dice: number[] } {
  const t = getUnit(g, uid)
  if (x <= 0 || from === t.side || !(hasFlag(t, 'Combat Shield') || hasAbility(t, 'Nimble'))) return { x, ev: 0, dice: [] }
  const e = parseTarget(t.card.stat.eva) ?? 7
  const dice = Array.from({ length: x }, () => Math.floor(engineRng() * 6) + 1)
  const ev = dice.filter((v) => v >= e).length
  return { x: x - ev, ev, dice }
}
const evadeNote = (ev: { ev: number; dice: number[] }) => (ev.dice.length ? { ko: ` (회피 ${ev.dice.join(' ')} → ${ev.ev})`, en: ` (evade ${ev.dice.join(' ')} → ${ev.ev})` } : { ko: '', en: '' })
/** 적 특수 능력의 비살상 피해(X): 회피 굴림 뒤 남은 만큼. note는 기록에 붙일 회피 문구 */
export function enemyNonLethal(g: Game, uid: string, x: number, from: Side | null): { game: Game; x: number; note: { ko: string; en: string } } {
  const ev = abilityEvade(g, uid, x, from)
  return { game: ev.x > 0 ? nonLethal(g, uid, ev.x) : g, x: ev.x, note: evadeNote(ev) }
}
/** 치유(X) */
export function heal(g: Game, uid: string, x: number): Game {
  const before = getUnit(g, uid).damage
  const healed = Math.min(before, x)
  if (healed > 0) reportDamage({ kind: 'heal', target: uid, amount: healed, removed: 0 })
  return updateUnit(g, uid, { damage: before - healed })
}

export const enemies = (g: Game, u: Unit) => g.units.filter((e) => e.side !== u.side && e.onField && alive(e))
export const friends = (g: Game, u: Unit) => g.units.filter((e) => e.side === u.side && e.onField && alive(e))
/**
 * 능력으로 고를(대상으로 지정할) 수 있는 적·아군. 구조물은 '별도 언급이 없는 한 능력의 대상이 될 수 없다' (구조물 능력, FAQ abilities-20).
 * 영역이나 '이 범위의 모든 유닛'에 미치는 효과(사이오닉 폭풍, 역병, '좋은 하루 되세요' 등)는 구조물에도 미친다 (FAQ abilities-17): 그런 능력엔 쓰지 않는다
 */
export const pickEnemies = (g: Game, u: Unit) => enemies(g, u).filter((e) => !isStructure(e))
export const pickFriends = (g: Game, u: Unit) => friends(g, u).filter((f) => !isStructure(f))
export const within = (a: Unit, b: Unit, d: number) => unitDist(a, b) <= d + 1e-6

/** 효과(debuff)를 건 뒤 이 유닛에 걸린 추적 미사일이 더 줄 가치 */
/** 추적 미사일 대상의 값: 피해 가치와 최우선 처리 대상 점수(priorityOf)를 seekPriority만큼 섞는다 */
const seekerPick = (g: Game, u: Unit, e: Unit): number => {
  const k = aiParam(u.side, 'seekPriority')
  return (1 - k) * seekerHitValue(g, e) + k * 2 * (priorityOf(e) / PTS_REF)
}
/** 대장갑 미사일: 최우선 처리 대상일수록 (제곱근) */
const armourPick = (u: Unit, e: Unit): number => {
  const k = aiParam(u.side, 'seekPriority')
  return k ? Math.sqrt(Math.max(0.1, priorityOf(e) / PTS_REF)) ** k : 1
}
const seekerGain = (g: Game, e: Unit, debuff: (g: Game) => Game): number => {
  const g1 = debuff(g)
  return Math.max(0, seekerHitValue(g1, getUnit(g1, e.uid)) - seekerHitValue(g, e))
}
/** 적이 공격 거리 안에 있을 것 같은지 (가중치용) */
export const threatNear = (g: Game, u: Unit, d: number) => enemies(g, u).some((e) => within(u, e, d))
/** 4″ 안에 아군을 자원으로 쓰는 영웅 (알라라크: 'Target another Friendly … Unit'): 수호 방패 등 지켜 줄 가치가 크다 */
export const guardsHero = (g: Game, u: Unit) =>
  g.units.some((h) => h.side === u.side && h.uid !== u.uid && h.onField && h.models.length > 0 && within(u, h, 4) && h.card.abilities.some((a) => a.kind === 'rule' && /[Tt]arget another Friendly/.test(a.rule.en)))

export type ActiveHandler = (g: Game, u: Unit, a: RuleAbility) => Omit<ActiveOption, 'id' | 'unit' | 'ability' | 'cost'>[]

function stim(speed: number, prec: number, weapons: WeaponBoost['weapons'], selfDamage: number): ActiveHandler {
  return (g, u, a) => {
    const engaged = isEngaged(g, u)
    const close = threatNear(g, u, 12 + speed)
    const hpLeft = u.models.length * u.card.stat.hp - u.damage
    // 비살상 피해로는 모형이 죽지 않으니 체력이 적어도 쓸 수 있다 (AI는 거의 안 쓴다)
    const fragile = selfDamage > 0 && hpLeft <= selfDamage + 1
    return [
      {
        summary: {
          ko: `${selfDamage ? `비살상 피해(${selfDamage}), ` : ''}속도(${speed}) 강화, 정밀(${prec})`,
          en: `${selfDamage ? `NON-LETHAL DAMAGE (${selfDamage}), ` : ''}BUFF Speed (${speed}), PRECISION (${prec})`,
        },
        weight: fragile ? 0.02 : (close || engaged ? 2.5 : 0.3) - selfDamage * 0.3,
        apply: (g0) => {
          let x = selfDamage ? selfNonLethal(g0, u.uid, selfDamage, a.name) : g0
          x = addMod(x, u.uid, { stat: 'spd', x: speed, debuff: false, name: a.name })
          return addBoost(x, u.uid, { name: a.name, weapons, keyword: { name: 'PRECISION', suffix: `(${prec})` } })
        },
      },
    ]
  }
}

const ACTIVES: Record<string, ActiveHandler> = {
  Stimpack: (g, u, a) => {
    const id = u.card.abilities.find((w) => w.kind === 'weapon' && w.stat.rng !== 'E')?.id
    const prec = /PRECISION \((\d)\)/.exec(a.rule.en)?.[1]
    return stim(3, Number(prec ?? 3), [...(id ? [id] : []), '__melee'], 2)(g, u, a)
  },
  'Commando Stimpack': (g, u, a) => stim(3, 2, ['Quad K12', '__melee'], 0)(g, u, a),
  'Super Stimpack': (g, u, a) => stim(2, 2, 'all', 0)(g, u, a),
  'Combat Shield': (g, u, a) => [
    {
      summary: { ko: '라운드 끝까지 근접 공격에 회피 굴림', en: 'Evade Close Combat Attacks until End of Round' },
      weight: threatNear(g, u, 10) ? 1.2 : 0.1,
      apply: (g0) => addFlag(g0, u.uid, a.id),
    },
  ],
  'Target Lock': (g, u) =>
    pickEnemies(g, u)
      .filter((e) => within(u, e, 12))
      .map((e) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko} 표적 고정`, en: `Target Lock on ${e.card.name.en}` },
        // 자동포(지상 대상)로 노릴 수 없는 적(공중 유닛 등)엔 아무 소용 없다 (사용자 AI 평가 2026-12-21)
        weight: !targetLockUseful(g, u, e) ? 0 : (hasTag(e, 'Light') || hasTag(e, 'Armoured') ? 1.5 : 0.2) + e.models.length * 0.05,
        apply: (g0) => addFlag(g0, e.uid, `Target Lock:${u.side}`),
      })),
  Orders: (g, u, a) => {
    const out: ReturnType<ActiveHandler> = []
    for (const f of pickFriends(g, u).filter((f) => f.uid !== u.uid && hasTag(f, 'Biological') && within(u, f, 8))) {
      out.push({
        target: f.uid,
        summary: { ko: `${f.card.name.ko}: 처음 쓰는 무기에 치명타(2)`, en: `${f.card.name.en}: first weapon gains CRITICAL HIT (2)` },
        weight: f.activated ? 0 : 1.2,
        apply: (g0: Game) => addBoost(g0, f.uid, { name: a.name, weapons: 'all', keyword: { name: 'CRITICAL HIT', suffix: '(2)' }, once: true }),
        cost1: 1,
      } as never)
      // 이탈 불이익 무시: 이미 이탈했으면 불이익을 지우고, 아니면 이번 라운드 남은 동안 (나중에 이탈해도 불이익 없음)
      out.push({
        target: f.uid,
        summary: { ko: `${f.card.name.ko}: 이번 라운드 이탈 불이익 무시`, en: `${f.card.name.en}: ignore the Disengage penalty this Round` },
        weight: f.disengaged ? 1.5 : isEngaged(g, f) ? 0.3 : 0.02,
        apply: (g0: Game) => addFlag(updateUnit(g0, f.uid, { disengaged: false }), f.uid, 'noDisengagePenalty'),
        cost1: 1,
      } as never)
      if (f.activated)
        out.push({
          target: f.uid,
          summary: { ko: `${f.card.name.ko}의 활성화 마커 제거`, en: `Remove ${f.card.name.en}'s Activation Marker` },
          // 다시 활성화해서 할 수 있는 것만큼 (이동 단계면 한 번 더 나아가 중앙 마커 선점, 사용자 2026-12-20)
          weight: Math.max(0.3, reactivateValue(g, f.uid)),
          apply: (g0: Game) => updateUnit(g0, f.uid, { activated: false }),
          cost1: 2,
        } as never)
    }
    void a
    return out
  },
  Medpack: (g, u) => {
    const bonus = hasAbility(u, 'Stabilizer Medpacks') ? 1 : 0
    return pickFriends(g, u)
      .filter((f) => f.uid !== u.uid && hasTag(f, 'Biological') && f.damage > 0 && within(u, f, 4))
      .map((f) => {
        const x = u.models.filter((m) => f.models.some((n) => baseDist(m, u.base, n, f.base) <= 4 + 1e-6)).length + bonus
        return {
          target: f.uid,
          summary: { ko: `${f.card.name.ko} 치유(${x})`, en: `HEAL (${x}) on ${f.card.name.en}` },
          weight: Math.min(x, f.damage),
          apply: (g0: Game) => heal(g0, f.uid, x),
        }
      })
  },
  'Optical Flare': (g, u, a) => {
    const range = hasAbility(u, 'A-13 Flash Grenade Launcher') ? 16 : 12
    return pickEnemies(g, u)
      .filter((e) => within(u, e, range) && e.card.abilities.some((w) => w.kind === 'weapon' && w.stat.rng !== 'E'))
      .map((e) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko} 원거리 무기 사거리(4) 약화, 장거리 사격 불가`, en: `DEBUFF Range (4) on ${e.card.name.en}; no LONG RANGE` },
        weight: e.activated ? 0.2 : 1 + e.models.length * 0.1,
        debuffs: e.uid,
        apply: (g0: Game) => addFlag(addMod(g0, e.uid, { stat: 'rng', x: 4, debuff: true, name: a.name }), e.uid, 'noLongRange'),
      }))
  },
  'Anti-Armour Missile': (g, u, a) =>
    pickEnemies(g, u)
      .filter((e) => within(u, e, 12))
      .map((e) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko} 방어(1) 약화`, en: `DEBUFF Armour (1) on ${e.card.name.en}` },
        // 내가 쏴 둔 추적 미사일 대상이면 방어를 깎은 만큼 미사일이 더 박힌다 (사용자 테스트 판: 대장갑 → 추적 미사일 연계)
        weight: (0.6 + e.models.length * e.card.stat.hp * 0.05) * armourPick(u, e) + (seekersOn(g, e.uid).some((r) => r.side === u.side) ? seekerGain(g, e, (g1) => addMod(g1, e.uid, { stat: 'arm', x: 1, debuff: true, name: a.name })) : 0),
        debuffs: e.uid,
        apply: (g0: Game) => addMod(g0, e.uid, { stat: 'arm', x: 1, debuff: true, name: a.name }),
      })),
  'Seeker Missile': (g, u) =>
    pickEnemies(g, u)
      .filter((e) => within(u, e, 12))
      .map((e) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko}: 공세 단계 종료 시 정지 상태이거나 8″ 안이면 명중 4(2)`, en: `${e.card.name.en}: at End of Assault, HITS 4 (2) if Stationary or within 8″` },
        // 명중 4(2)의 기대 가치 × 공세 단계 끝에 조건(정지 상태 또는 8″ 안)을 지킬 가능성. 이미 활성화한 적은 거의 그대로 남는다
        weight: 0.3 + seekerPick(g, u, e) * (hasStatus(e, 'STATIONARY') || !e.card.stat.spd || hasStatus(e, 'SIEGE MODE') ? 0.9 : within(u, e, 8) ? (e.activated ? 0.85 : 0.6) : within(u, e, 8 + speedOf(u, g)) ? 0.45 : 0.2),
        apply: (g0: Game) => ({ ...g0, delayed: [...(g0.delayed ?? []), { at: 'assaultEnd' as const, kind: 'seekerMissile' as const, source: u.uid, target: e.uid }] }),
      })),
  'Mode Transformation': (g, u) => {
    const siege = hasStatus(u, 'SIEGE MODE')
    // 공성 전차는 자리를 잡으면 게임 끝까지 공성 모드로 버티며 멀리서 견제한다 (사용자 2026-12-19).
    // 붙들렸을 때(영거리 사격: 교전 중인 적은 못 노림)만 푼다. 자원 소모 압박으로 풀지 않게 아예 선택지에서 뺀다
    if (siege && !isEngaged(g, u)) return []
    // 공성 무기 사거리(+6) 안에 적이 있으면 바로 자리 잡는다
    const siegeRange = Math.max(0, ...u.card.abilities.filter((a): a is WeaponProfile => a.kind === 'weapon' && isSiegeWeapon(a) && typeof a.stat.rng === 'number').map((a) => a.stat.rng as number))
    const inReach = siegeRange > 0 && threatNear(g, u, siegeRange + 6)
    return [
      {
        summary: siege ? { ko: '공성 모드 해제', en: 'Leave Siege Mode' } : { ko: '공성 모드 전환 (이동·질주·돌격 불가, 크기 3)', en: 'Enter Siege Mode (no Move/Run/Charge, Size 3)' },
        weight: siege ? 1 : inReach ? 6 : 2.5,
        apply: (g0: Game) => updateUnit(g0, u.uid, { statuses: withStatus(getUnit(g0, u.uid), 'SIEGE MODE', !siege) }),
      },
    ]
  },
  'Phase Reactor Suit': (g, u) =>
    isEngaged(g, u)
      ? []
      : [
          {
            summary: { ko: '배치(6): 6″ 안으로 순간 이동', en: 'PLACE (6)' },
            weight: threatNear(g, u, 14) ? 1 : 0.4,
            apply: (g0: Game) => g0,
            place: { unit: u.uid, range: 6 },
          },
        ],
  // 홀로그램 분신: 소환(베이스 접촉, 상대 영향권 밖)한 뒤 분신이 곧바로 이동 행동을 할 수 있다.
  // 사람은 놓은 뒤 이동할 자리를 판에서 고르고, AI는 가장 가까운 적 쪽으로 붙여 살상용 분신(4″) 안에 넣는다
  'Holo Decoy': (g, u) => {
    if (summonNextTo(g, 'Holo Decoy', u.uid) === g) return []
    const foeOf = (g0: Game, d: Unit) => [...g0.units.filter((e) => e.side !== d.side && e.onField && alive(e))].sort((p, q) => unitDist(d, p) - unitDist(d, q))[0]
    const newOne = (before: Game, after: Game) => after.units.find((x) => !before.units.some((y) => y.uid === x.uid))
    return [
      {
        summary: { ko: '홀로그램 분신 소환 후 곧바로 이동 (4″ 안의 적을 노리는 아군 무기에 정밀(1))', en: 'SUMMON (Holo Decoy), then it may Move' },
        weight: threatNear(g, u, 16) ? 1.3 : 0.3,
        apply: (g0: Game) => {
          const g1 = summonNextTo(g0, 'Holo Decoy', u.uid)
          const d = newOne(g0, g1)
          if (!d) return g0
          const foe = foeOf(g1, d)
          if (!foe) return g1
          const g2 = lungeMove(g1, d.uid, foe.uid)
          return g2 === g1 ? g1 : addLog(g2, u.side, `홀로그램 분신: 곧바로 이동 (${foe.card.name.ko} 쪽으로)`, `Holo Decoy moves toward ${foe.card.name.en}`)
        },
        pick: {
          does: { ko: '홀로그램 분신 소환 후 바로 이동 (4″ 안 적을 노리는 아군 무기 정밀(1))', en: 'SUMMON (Holo Decoy), then it may Move' },
          cardId: 'Holo Decoy',
          // 소환: 노바와 베이스가 닿게 (SUMMON). 떨어진 곳을 눌러도 닿는 자리로 당긴다
          near: { units: [u.uid], within: CONTACT_WITHIN },
          apply: (g0: Game, p: { x: number; y: number }) => {
            const g1 = summonUnit(g0, 'Holo Decoy', u.side, p, 0, u.uid)
            const d = newOne(g0, g1)
            // 사람이 둔다: 이어지는 이동도 사람이 판에서 고른다 (자리는 다음 'move' free 명령, 속도만큼)
            return d ? updateUnit(g1, d.uid, { freeMove: speedOf(d, g1) }) : g0
          },
        },
      },
    ]
  },
  'Deploy Auto-Turret': (g, u) => {
    // 돌격을 막을 자리가 있으면 거기 (지킬 유닛 옆·길목, turretAi.ts). 없으면 적에게 가까운 자리 (사격용)
    const spot = aiParam(u.side, 'turretBlock') > 0 ? turretSpot(g, u, 6) : null
    return [
      {
        summary: { ko: '6″ 안에 자동 포탑 설치', en: 'Set an Auto-Turret within 6″' },
        weight: Math.max(threatNear(g, u, 14) ? 1.4 : 0.3, spot ? Math.min(5, (0.8 + spot.gain * 1.5) * aiParam(u.side, 'turretBlock')) : 0),
        apply: (g0: Game) => {
          const at = spot ? (turretSpot(g0, getUnit(g0, u.uid), 6)?.at ?? spot.at) : undefined
          const g1 = at ? summonUnit(g0, 'Auto-Turret', u.side, at, 0, u.uid) : g0
          return g1 !== g0 ? g1 : summonUnit(g0, 'Auto-Turret', u.side, u.models[0], 6, u.uid)
        },
        pick: { does: { ko: '6″ 안에 자동 포탑 설치 (적을 쏘는 구조물)', en: 'Set an Auto-Turret within 6″' }, cardId: 'Auto-Turret', near: { units: [u.uid], within: 6 }, apply: (g0: Game, p: { x: number; y: number }) => summonUnit(g0, 'Auto-Turret', u.side, p, 0, u.uid) },
      },
    ]
  },
  'Incinerator Gauntlets': (g, u) => {
    // 상대가 지나갈 길을 가로지르는 자리·방향 (barrierAi.ts). 막을 길이 없으면 아껴 둔다
    const spot = fireWallSpot(g, u, 4)
    return [
      {
        summary: { ko: '4″ 안에 화염 벽 토큰 (지나가거나 1″ 안에 끝나면 명중 5(1))', en: 'Set a Fire Wall token within 4″' },
        weight: spot ? Math.min(2, 0.2 + spot.score * 0.3) : 0.02,
        apply: (g0: Game) => {
          const tk = fireWallSpot(g0, getUnit(g0, u.uid), 4)?.tk ?? spot?.tk
          return tk ? { ...g0, tokens: [...(g0.tokens ?? []), tk] } : g0
        },
        // 사람은 자리와 방향을 직접 고른다 (타원형 베이스처럼 누른 채 끌어 돌리기)
        pick: {
          does: { ko: '4″ 안에 화염 벽: 지나가거나 1″ 안에서 멈춘 유닛은 명중 5(1)', en: 'Fire Wall within 4″: a Unit passing it or ending within 1″ suffers HITS 5 (1)' },
          token: { r: LONG_TOKEN.w / 2, name: { ko: '화염 벽', en: 'Fire Wall' } },
          long: { kind: 'fireWall', owner: u.uid },
          near: { units: [u.uid], within: 4 },
          awayFrom: -1,
          apply: (g0: Game, p: PickPt) => (longPickProblem(g0, longToken('fireWall', u.side, u.uid, p), { units: [u.uid], within: 4 }) ? g0 : { ...g0, tokens: [...(g0.tokens ?? []), longToken('fireWall', u.side, u.uid, p)] }),
        },
      },
    ]
  },
  'Spec Ops Armour': (g, u) =>
    hasStatus(u, 'HIDDEN')
      ? []
      : [
          {
            summary: { ko: '다른 행동을 할 때까지 은신', en: 'HIDDEN until it performs another action' },
            weight: threatNear(g, u, 16) ? 1.3 : 0.3,
            // 지금 활성화의 행동으로는 풀리지 않고, 다음 행동에 풀린다
            apply: (g0: Game) => addFlag(updateUnit(g0, u.uid, { statuses: withStatus(getUnit(g0, u.uid), 'HIDDEN', true) }), u.uid, 'hiddenFresh'),
          },
        ],
}

/** 위상 분광기로 놓을 자리: 그 유닛 대표 모형 자리부터 가까운 곳 */
/**
 * 위상 분광기 배치(0): 아르타니스를 고른 아군 유닛 모형 하나와 베이스 접촉하게 놓는다 (FAQ abilities-9).
 * g에는 그 아군이 아직 전장에 있다 (그 모형과 겹치지 않게 맞닿는 자리). 그 아군은 놓은 뒤에 예비 병력으로 간다
 */
function phaseSpot(g: Game, u: Unit, f: Unit): Unit['models'][number] | null {
  const gone = returnToReserves(g, f.uid)
  for (const fm of f.models)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2
      // 안쪽 반지름 합에서 시작해 베이스가 막 떨어질 때까지 민다 (타원 베이스도 맞닿게)
      let d = innerR(u.base) + innerR(f.base)
      let m = { ...u.models[0], x: fm.x + Math.cos(a) * d, y: fm.y + Math.sin(a) * d, rot: facingOf(u.side) }
      while (baseDist(m, u.base, fm, f.base) < 0.01 && d < boundR(u.base) + boundR(f.base) + 0.1) {
        d += 0.02
        m = { ...m, x: fm.x + Math.cos(a) * d, y: fm.y + Math.sin(a) * d }
      }
      if (baseDist(m, u.base, fm, f.base) > CONTACT) continue
      const test = { ...u, onField: true, models: [m] }
      if (checkPlacement(g, test, [m]).ok && checkPlacement(gone, test, [m]).ok) return m
    }
  return null
}

/**
 * 선택지 id: 능력·대상과 같은 대상 안에서의 순번 (문구가 바뀌어도 기록·이어 하기·대전 기록이 그대로 맞는다).
 * legacyId는 예전 기록(문구가 들어간 id)을 다시 찾을 때만 쓴다
 */
function optionIds(key: string, seen: Map<string, number>, summary: string): { id: string; legacyId: string } {
  const n = seen.get(key) ?? 0
  seen.set(key, n + 1)
  return { id: `${key}:#${n}`, legacyId: `${key}:${summary}` }
}

const CORVID = { label: { ko: '코비드 반응로', en: 'Corvid Reactor' }, apply: (g: Game) => g }
/** AI: 코비드 반응로로 CP 1을 아끼는 선택지에 더 주는 가중치 (흡수로 BM 1을 아낄 때와 비슷하게). 안 주면 자동 포탑부터 깔아 반응로를 버리곤 했다 */
const CORVID_WEIGHT = 0.4
/** 이번 라운드에 처음 쓰는 특수 능력이 코비드 반응로 조건(가장 가까운 적 대상)을 못 채우면 반응로가 그냥 사라진다는 안내 */
const CORVID_LOST = (closest?: Rule): Rule =>
  closest
    ? { ko: `이번 라운드 코비드 반응로 사라짐: 가장 가까운 적 ${josa(closest.ko, '을/를')} 노려야 비용 1 감소`, en: `Corvid Reactor lost this Round: target the closest enemy, ${closest.en}, for cost −1` }
    : { ko: '이번 라운드 코비드 반응로 사라짐', en: 'Corvid Reactor lost this Round' }
const RAIDERS = { label: { ko: '레이너 특공대 출격', en: 'Raiders Roll!' }, apply: (g: Game) => g }

/** 이 유닛이 지금 쓸 수 있는 활성 능력 (활성화 중, 행동하기 전) */
/** 지금 쓸 수 없는 특수 능력과 그 까닭 (화면에 흐리게 보여 주기용) */
export type BlockedActive = { ability: RuleAbility; why: 'phase' | 'used' | 'usedGame' | 'cost' | 'noCharge' | 'other'; cost: number }

export function blockedActives(game: Game, uid: string): BlockedActive[] {
  const u = getUnit(game, uid)
  if (!u.onField || !alive(u)) return []
  const avail = new Set(activeOptions(game, uid).map((o) => o.ability.id))
  const phase = PHASE_OF[game.phase]
  const ready = resourcesReady(game, u.side)
  const out: BlockedActive[] = []
  for (const a of u.card.abilities) {
    if (a.kind !== 'rule' || a.type !== 'Active' || avail.has(a.id)) continue
    if (!(ACTIVES[a.id] ?? ZERG_ACTIVES[a.id] ?? PROTOSS_ACTIVES[a.id])) continue
    const cost = typeof a.cost === 'number' ? a.cost : 0
    const why: BlockedActive['why'] = !(a.phase === 'Any' || a.phase === phase)
      ? 'phase'
      : u.gameUsed?.includes(a.id)
        ? 'usedGame'
        : !repeatable(a) && (u.activesUsed?.includes(a.id) || u.reactionsUsed?.includes(a.id))
        ? 'used'
        : cost > ready
          ? 'cost'
          : CHARGE_ONLY.has(a.id) && chargeUseless(u, false)
            ? 'noCharge'
            : 'other'
    out.push({ ability: a, why, cost })
  }
  return out
}

/**
 * 예비 병력에서 전개하려는 유닛이 아직 못 쓰지만 전개한 뒤(행동 직후)에는 쓸 수 있는 활성 능력·카드 능력 이름.
 * 예비 병력에서는 능력이 꺼진다 (10.2, FAQ deployment-7). 전개 전에 카드를 쓰려다 못 쓴다는 제보 (2026-12-24)
 */
export type AfterDeployActive = { ability: RuleAbility; cost: number; card?: { ko: string; en: string } }
export function afterDeployActives(game: Game, uid: string): AfterDeployActive[] {
  const u = getUnit(game, uid)
  if (u.onField || !alive(u) || !u.models.length || game.phase !== 'movement') return []
  const phase = PHASE_OF[game.phase]
  const now = new Set(activeOptions(game, uid).map((o) => o.ability.id))
  const costOf = (a: RuleAbility) => (typeof a.cost === 'number' ? a.cost : 0)
  const out: AfterDeployActive[] = []
  for (const a of u.card.abilities) {
    if (a.kind !== 'rule' || a.type !== 'Active' || now.has(a.id) || !(a.phase === 'Any' || a.phase === phase)) continue
    if (!(ACTIVES[a.id] ?? ZERG_ACTIVES[a.id] ?? PROTOSS_ACTIVES[a.id])) continue
    if (INSTEAD_OF_ACTION.test(a.rule.en) || CHARGE_ONLY.has(a.id) || u.gameUsed?.includes(a.id)) continue
    if (!repeatable(a) && u.activesUsed?.includes(a.id)) continue
    out.push({ ability: a, cost: costOf(a) })
  }
  // 전술 카드·진영 카드의 활성 능력 (카드 이름과 함께)
  for (const c of game.cards?.[u.side] ?? []) {
    if (!c.ready) continue
    for (const a of c.card.cardAbilities) {
      if (a.type !== 'Active' || !CARD_ACTIVES[a.id] || !(a.phase === 'Any' || a.phase === phase)) continue
      if (INSTEAD_OF_ACTION.test(a.rule.en) || (/Once per Game/i.test(a.rule.en) && (game.onceUsed ?? []).includes(`${u.side}:${a.id}`))) continue
      out.push({ ability: a, cost: costOf(a), card: c.card.name })
    }
  }
  return out
}

/** 돌격 거리·충격 굴림만 돕는 능력: 행동을 마친 뒤나 돌격할 수 없을 때는 쓸모가 없다 */
export const CHARGE_ONLY = new Set(['Charge', 'Metabolic Boost', 'Leap', 'Adrenal Overload', 'Extended Claws'])

/** 원거리 무기만 강화하는 능력: 원거리 공격은 공세 단계에만 하므로 전투 단계에는, 공세 단계에 행동을 마친 뒤에는 쓸모없다 */
export const RANGED_ONLY = new Set(['Vehicle Weapons', 'Infantry Weapons', "Let's Have a Blast!", "Pound 'Em Flat!", 'Missile Attacks', 'Ground Weapons', 'Weapons of the Firstborn'])

/** 자기 무기만 강화하는 능력: 전투 단계에 행동(근접 공격)을 마친 뒤에는 이번 라운드에 더 공격할 일이 없다 */
export const ATTACK_ONLY = new Set(['Stimpack', 'Commando Stimpack', 'Super Stimpack', 'Ancient Pride', 'Feral Rage', 'Quick Strikes', 'Predation', 'Scourge Queen'])

/** 이 능력이 지금 쓸모없는 '함정 버튼'인지 */
/** '행동 대신' 쓰는 능력 (탑승 준비 됐나요?, 안전띠 매! 등): 이번 활성화의 행동을 이미 마쳤으면 못 쓴다 */
const INSTEAD_OF_ACTION = /instead of (performing )?an? (standard |normal )?action|instead of performing an action/i

function pointless(game: Game, u: Unit, id: string, after: boolean, rule?: string): boolean {
  if (after && rule && INSTEAD_OF_ACTION.test(rule)) return true
  if (CHARGE_ONLY.has(id) && chargeUseless(u, after)) return true
  if (RANGED_ONLY.has(id)) return game.phase === 'combat' || (after && game.phase === 'assault')
  // 공세 단계에 행동을 마친 뒤: 교전 중이 아니면 전투 단계에 근접 공격할 일도 없다
  return ATTACK_ONLY.has(id) && after && (game.phase === 'combat' || (game.phase === 'assault' && !isEngaged(game, u)))
}

/** 돌격을 도울 뿐인 능력을 이번 활성화에 더 쓸 데가 없는지 (행동을 마쳤거나 이탈해서 돌격 불가, 8.5.4) */
export function chargeUseless(u: Unit, after: boolean): boolean {
  return after || u.disengaged || hasStatus(u, 'SIEGE MODE') || hasStatus(u, 'BURROWED')
}

/** after: 이 유닛이 이번 활성화의 행동을 이미 마쳤다 (10.2 행동 직후) */
export function activeOptions(game: Game, uid: string, after = false): ActiveOption[] {
  const u = getUnit(game, uid)
  // 셔틀: 예비 병력에서 쓰는 능력
  const fromReserves = !u.onField && u.models.length > 0 && game.phase === 'movement'
  if ((!u.onField && !fromReserves) || !alive(u)) return []
  // 신속 증원 등: 활성화가 끝났다
  if (after && hasFlag(u, 'activationOver')) return []
  const phase = PHASE_OF[game.phase]
  const out: ActiveOption[] = []
  const ready = resourcesReady(game, u.side)
  const link = psionicLinkReady(game, u)
  const discount = protossDiscount(game, u) ?? cardDiscount(game, u)
  const fodder = consumeFodder(game, u)
  const fetid = infestedBy(game, u, 'Fetid Touch')
  // 코비드 반응로: 라운드마다 처음 쓰는 특수 능력에 (사용자 2026-12-24, 커뮤니티 해석. 깃발은 라운드 끝에 지워진다)
  const corvidOk = hasAbility(u, 'Corvid Reactor') && !hasFlag(u, 'Corvid Reactor')
  const foes = game.units.filter((e) => e.side !== u.side && e.onField && alive(e))
  const closestUnit = corvidOk && foes.length ? foes.reduce((a, b) => (unitDist(u, b) < unitDist(u, a) ? b : a)) : undefined
  const closest = closestUnit?.uid
  const closestName = closestUnit?.card.name
  for (const a of u.card.abilities) {
    if (a.kind !== 'rule') continue
    const h = a.type === 'Active' ? (ACTIVES[a.id] ?? ZERG_ACTIVES[a.id] ?? PROTOSS_ACTIVES[a.id]) : a.type === 'Reaction' ? DECLARE_REACTIONS[a.id] : undefined
    if (!h || !(a.phase === 'Any' || a.phase === phase)) continue
    // 레이너 특공대 출격: 예비 병력에서 전개 대상이 되면 흥분제를 CP 1 싸게
    const raiders = fromReserves && a.id === 'Stimpack' && hasAbility(u, 'Raiders Roll!')
    if (fromReserves && a.id !== 'Shuttle' && !raiders) continue
    // 역겨운 손길: 감염된 유닛은 배치(PLACE)·놓기(set) 효과를 쓸 수 없다
    if (fetid && /PLACE|\bset\b/i.test(a.rule.en)) continue
    // 이번 라운드에 놓인 구조물은 특수 능력을 못 쓴다
    if (abilitiesOff(u)) continue
    if (pointless(game, u, a.id, after, a.rule.en)) continue
    if (!repeatable(a) && (u.activesUsed?.includes(a.id) || u.reactionsUsed?.includes(a.id))) continue
    const seen = new Map<string, number>()
    for (const o of timed(`능력: ${a.id}`, () => h(game, u, a))) {
      const printed = (o as { cost1?: number }).cost1 ?? (typeof a.cost === 'number' ? a.cost : 0)
      // 사이오닉 연결: 비용 -1 (라운드에 한 번)
      const linked = link && printed > 0
      // 코비드 반응로: 라운드마다 처음 쓰는 특수 능력이 가장 가까운 적을 노리면 CP -1
      const corvid = !linked && printed > 0 && corvidOk && !!o.target && o.target === closest ? CORVID : null
      const disc = !linked && printed > 0 ? (raiders ? RAIDERS : (corvid ?? discount)) : null
      const cost = linked || disc ? printed - 1 : printed
      // 코비드 반응로는 라운드마다 '처음' 쓰는 특수 능력에만: 가장 가까운 적이 아닌 대상(또는 대상 없는 능력)에 먼저 쓰면 감소 없이 사라진다
      const corvidLost = corvidOk && !corvid ? CORVID_LOST(closestName) : undefined
      const base = { ...o, ...optionIds(`${u.uid}:${a.id}:${o.target ?? ''}`, seen, o.summary.en), unit: u.uid, ability: a, cost, ...(corvidLost ? { costNote: joinNote(o.costNote, corvidLost) } : {}), ...(disc === CORVID ? { corvidCut: true, weight: o.weight + CORVID_WEIGHT } : {}) }
      const withLink = (x: ActiveOption): ActiveOption =>
        linked
          ? { ...x, costNote: joinNote(x.costNote, cutNote({ ko: '사이오닉 연결', en: 'Psionic Link' })), apply: (g0) => addFlag(x.apply(g0), u.uid, 'Psionic Link') }
          : disc
            ? { ...x, costNote: joinNote(x.costNote, cutNote(disc.label)), apply: (g0) => disc.apply(x.apply(g0)) }
            : x
      if (cost <= ready) out.push(withLink(base))
      // 흡수: 4″ 안 아군 모형 1기로 BM 1
      if (fodder && cost > 0 && cost - 1 <= ready)
        out.push(
          withLink({
            ...base,
            id: `${base.id}:consume`,
            legacyId: `${base.legacyId}:consume`,
            cost: cost - 1,
            costNote: cutNote({ ko: '흡수', en: 'Consume' }, { ko: `${fodder.card.name.ko} 1기 제거`, en: `remove 1 ${fodder.card.name.en}` }),
            // 모형 1기가 BM 1개보다 싼 먹이(저글링·군단충 등, 사용자 2026-12-18)면 늘 흡수한다: 아낀 BM을 다른 능력에 쓴다
            weight: !isStructure(fodder) && modelPts(fodder) <= CHEAP_FODDER_PTS ? o.weight + 0.5 : o.weight - 0.3 - fodder.card.stat.hp * 0.2,
            apply: (g0) => o.apply(removeOneModel(g0, fodder.uid)),
          }),
        )
    }
  }
  // 위상 분광기 (아르타니스): 예비 병력에서 전개 대상이 되면 다른 아군 유닛 자리에 배치(0), 그 유닛은 예비 병력으로. 활성화 끝
  if (fromReserves && hasAbility(u, 'Phase Prism')) {
    const prism = u.card.abilities.find((a): a is RuleAbility => a.kind === 'rule' && a.id === 'Phase Prism')!
    for (const f of game.units.filter((x) => x.side === u.side && x.uid !== u.uid && x.onField && alive(x) && !cantReturnToReserves(game, x))) {
      if (currentSupply(u) > availableSupply(game, u.side) + currentSupply(f)) continue
      const spot = phaseSpot(game, u, f)
      if (!spot) continue
      // 진가는 죽어 가는 아군을 빼내고 단단한 아르타니스가 그 자리를 맡을 때 (사용자 2026-12-19):
      // 그 아군이 맞을 기대 피해 가치(노출)만큼 쳐주고, 이미 다쳤으면 더. 안전한 아군과는 거의 바꾸지 않는다
      const risk = exposure(game, f, f.models)
      // 상성 역전: 그 자리 적들에게 덜 맞고 더 때리는 만큼
      const counter = Math.max(0, prismCounter(game, u, f, spot))
      out.push({
        id: `${u.uid}:Phase Prism:${f.uid}`,
        unit: u.uid,
        ability: prism,
        cost: 0,
        target: f.uid,
        summary: { ko: `${f.card.name.ko} 자리에 배치(0), ${f.card.name.ko}는 예비 병력으로`, en: `PLACE (0) at ${f.card.name.en}; it returns to Reserves` },
        // 아케이드 리버: 갑충탄을 날린 리버를 빼 주면 공세 단계에 맞지 않는다 (갑충탄은 혼자 활성화)
        weight: 0.1 + 1.2 * risk + 0.8 * counter + (f.damage > 0 && risk > 0.3 ? 0.5 : 0) + (aiParam(u.side, 'arcade') && risk > 0.3 && scarabSpent(game, f) ? 0.4 : 0),
        ends: true,
        apply: (g0: Game) => {
          const at = phaseSpot(g0, getUnit(g0, u.uid), getUnit(g0, f.uid))
          const g1 = returnToReserves(g0, f.uid)
          if (!at) return g0
          const g2 = updateUnit(g1, u.uid, { models: [at], onField: true, flags: [...new Set([...(getUnit(g1, u.uid).flags ?? []), 'deployed'])] })
          return addLog(g2, u.side, `위상 분광기: ${u.card.name.ko}가 ${f.card.name.ko} 자리로, ${f.card.name.ko}는 예비 병력으로`, `Phase Prism: ${u.card.name.en} takes ${f.card.name.en}'s place; ${f.card.name.en} returns to Reserves`)
        },
      })
    }
  }
  // 카드에 적힌 활성 능력 (10.5): 그 카드를 소모해서 쓴다. 활성 유닛은 이 유닛
  if (u.onField)
    for (const c of game.cards?.[u.side] ?? []) {
      if (!c.ready) continue
      for (const a of c.card.cardAbilities) {
        const h = a.type === 'Active' ? CARD_ACTIVES[a.id] : undefined
        if (!h || !(a.phase === 'Any' || a.phase === phase)) continue
        if (pointless(game, u, a.id, after, a.rule.en)) continue
        if (/Once per Game/i.test(a.rule.en) && (game.onceUsed ?? []).includes(`${u.side}:${a.id}`)) continue
        const cost = typeof a.cost === 'number' ? a.cost : 0
        if (cost > resourcesReady(game, u.side, c.key)) continue
        const seen = new Map<string, number>()
        for (const o of h(game, u, a))
          if (!(fetid && (o.place || /PLACE|\bset\b/i.test(a.rule.en))))
            out.push({
            ...o,
            ...optionIds(`${c.key}:${a.id}:${o.target ?? ''}`, seen, o.summary.en),
            unit: u.uid,
            ability: a,
            cost,
            card: c.key,
            sourceName: c.card.name,
            // 카드를 소모하면 그 자원도 못 쓴다 (이번 라운드에 어차피 다 못 쓸 자원이면 부담이 줄어든다)
            weight: o.weight - 0.25 * c.card.resource * Math.max(0, 1 - cardPressure(game, u.side)),
          })
      }
    }
  return out.filter((o) => !movesImmobile(game, o))
}

/**
 * 속도가 '-'인 유닛(부패주둥이 같은 생체 구조물, 포탑 등)은 어떤 방법으로도 움직이거나 다시 놓을 수 없다 (5.1, 배치·비자발적 이동 포함).
 * 그 유닛을 옮기는 짧은 이동·배치 선택지는 내놓지 않는다 (사용자 제보 2026-12-25: 감염된 병영 '군단을 위하여!'가 부패주둥이에 떠서 카드만 소모)
 */
function movesImmobile(game: Game, o: ActiveOption): boolean {
  const mover = o.freeMove !== undefined ? (o.moveUnit ?? o.unit) : o.place?.unit
  if (!mover) return false
  const m = game.units.find((x) => x.uid === mover)
  return !!m && immobile(m)
}

/** 활성 능력을 쓴다: 비용을 내고 효과를 적용한다 */
export function applyActive(game: Game, o: ActiveOption): Game {
  return withDamageSource(o.unit, () => applyActive0(game, o))
}
function applyActive0(game: Game, o: ActiveOption): Game {
  const side0 = getUnit(game, o.unit).side
  const pay = chooseCards(game, side0, o.cost, o.card, o.payWith)
  if (pay === null) return game
  let g = game
  if (o.card && g.cards) {
    g = { ...g, cards: { ...g.cards, [side0]: g.cards[side0].map((c) => (c.key === o.card ? { ...c, ready: false } : c)) } }
    if (/Once per Game/i.test(o.ability.rule.en)) g = { ...g, onceUsed: [...(g.onceUsed ?? []), `${side0}:${o.ability.id}`] }
  }
  if (g.cards && pay.length) {
    const side = getUnit(g, o.unit).side
    g = { ...g, cards: { ...g.cards, [side]: g.cards[side].map((c) => (pay.some((p) => p.key === c.key) ? { ...c, ready: false } : c)) } }
  }
  const u = getUnit(g, o.unit)
  if (!o.card) g = o.ability.type === 'Reaction' ? updateUnit(g, o.unit, { reactionsUsed: [...(u.reactionsUsed ?? []), o.ability.id] }) : updateUnit(g, o.unit, { activesUsed: [...(u.activesUsed ?? []), o.ability.id] })
  // 코비드 반응로는 라운드마다 처음 쓰는 특수 능력에만
  if (!o.card && hasAbility(u, 'Corvid Reactor') && !hasFlag(u, 'Corvid Reactor')) {
    g = addFlag(g, o.unit, 'Corvid Reactor')
    // 실제로 CP 1을 아낀 라운드 기록 (자동 대전 지표용)
    if (o.corvidCut) g = updateUnit(g, o.unit, { gameUsed: [...(getUnit(g, o.unit).gameUsed ?? []), `Corvid Reactor:cut:${g.round}`] })
  }
  g = o.apply(g)
  // '__melee'를 이 유닛의 근접 무기 id로 바꾼다
  g = {
    ...g,
    units: g.units.map((x) =>
      x.boosts?.some((b) => Array.isArray(b.weapons) && b.weapons.includes('__melee'))
        ? {
            ...x,
            boosts: x.boosts.map((b) =>
              Array.isArray(b.weapons) && b.weapons.includes('__melee')
                ? { ...b, weapons: [...b.weapons.filter((w) => w !== '__melee'), ...x.card.abilities.filter((w) => w.kind === 'weapon' && w.stat.rng === 'E').map((w) => w.id)] }
                : b,
            ),
          }
        : x,
    ),
  }
  const paid = pay.length ? ` (${pay.map((c) => c.card.name.ko).join(', ')} 소모)` : ''
  const paidEn = pay.length ? ` (exhausts ${pay.map((c) => c.card.name.en).join(', ')})` : ''
  if (o.card && o.sourceName)
    return addLog(g, u.side, `카드: ${o.sourceName.ko} · ${o.ability.name.ko} (${u.card.name.ko}) — ${o.summary.ko} (카드 소모${paid ? `, ${paid.slice(2, -4)} 소모` : ''})`, `Card: ${o.sourceName.en} · ${o.ability.name.en} (${u.card.name.en}) — ${o.summary.en}${paidEn}`, 'card')
  const note = o.costNote ? ` (${o.costNote.ko})` : ''
  const noteEn = o.costNote ? ` (${o.costNote.en})` : ''
  return feedbackAfter(addLog(g, u.side, `능력: ${u.card.name.ko} · ${o.ability.name.ko} — ${o.summary.ko}${note}${paid}`, `Ability: ${u.card.name.en} · ${o.ability.name.en} — ${o.summary.en}${noteEn}${paidEn}`, 'ability'), o.unit)
}

/** 운영 효율 (노바 은폐 모드): C-20A 소총 공격으로 대상이 파괴되거나 인구수가 줄면 소모한 비고유 전술 카드 한 장을 준비 상태로 */
export function operationalEfficiency(game: Game, uid: string, weaponId: string | undefined, reduced: boolean): Game {
  const u = getUnit(game, uid)
  if (!reduced || weaponId !== 'C-20A Canister Rifle' || !hasAbility(u, 'Operational Efficiency') || !game.cards) return game
  const spent = game.cards[u.side].filter((c) => !c.ready && !c.card.isUnique)
  if (!spent.length) return game
  // 자원이 가장 큰 카드를 되살린다
  const c = spent.reduce((a, b) => (b.card.resource > a.card.resource ? b : a))
  const g = { ...game, cards: { ...game.cards, [u.side]: game.cards[u.side].map((x) => (x.key === c.key ? { ...x, ready: true } : x)) } }
  return addLog(g, u.side, `운영 효율: ${c.card.name.ko} 준비 상태로`, `Operational Efficiency: ${c.card.name.en} readied`)
}

/** 공격을 마친 뒤: 한 번만 쓰는 강화를 지우고, 게임당 한 번 기록 */
export function afterWeaponUsed(game: Game, uid: string, w: WeaponProfile): Game {
  const u = getUnit(game, uid)
  const boosts = (u.boosts ?? []).filter((b) => !(b.once && boostHits(b, w)))
  const gameUsed = [...(u.gameUsed ?? [])]
  if (w.id === 'Quad K12' && hasAbility(u, 'Magrail Munitions') && !gameUsed.includes('Magrail Munitions')) gameUsed.push('Magrail Munitions')
  const flags = [...new Set([...(u.flags ?? []), 'fired'])]
  return afterBileBomb(updateUnit(game, uid, { boosts: boosts.length ? boosts : undefined, gameUsed: gameUsed.length ? gameUsed : undefined, flags }), uid, w)
}

/** 행동을 마친 뒤의 지속 능력 (전술 은폐복: 은신, 특수작전 장갑: 다른 행동이면 은신 해제) */
export function afterAction(game: Game, uid: string): Game {
  let u = getUnit(game, uid)
  let g = game
  if (hasFlag(u, 'hiddenFresh')) {
    g = updateUnit(g, uid, { flags: [...(u.flags ?? []).filter((f) => f !== 'hiddenFresh'), 'hiddenUntilAction'] })
    u = getUnit(g, uid)
  } else if (hasFlag(u, 'hiddenUntilAction') && hasStatus(u, 'HIDDEN')) {
    g = updateUnit(g, uid, { statuses: withStatus(u, 'HIDDEN', false), flags: u.flags?.filter((f) => f !== 'hiddenUntilAction') })
    u = getUnit(g, uid)
  }
  if ((hasAbility(u, 'Tactical Stealth Suit') || hasAbility(u, 'One with the Shadows')) && u.onField) g = updateUnit(g, uid, { statuses: withStatus(u, 'HIDDEN', true) })
  return g
}

export type { Side }

/** 좋은 하루 되세요 (사보타주 드론): 공세 단계 종료 시 3″ 안의 모든 유닛 명중 5(1), 구조물은 한 번 더 */
function haveANiceDay(game: Game): Game {
  let g = game
  for (const d of game.units.filter((u) => u.onField && alive(u) && hasAbility(u, 'Have a Nice Day'))) {
    for (const t of g.units.filter((x) => x.uid !== d.uid && x.onField && alive(x) && unitDist(d, x) <= 3 + 1e-6)) {
      for (let k = 0; k < (isStructure(t) ? 2 : 1); k++) {
        g = withDamageSource(d.uid, () => hitsLogged(g, t.uid, 5, 1, false, { ko: '좋은 하루 되세요', en: 'Have a Nice Day' }, d.side))
      }
    }
    // 터져도 드론은 라운드 끝까지 남는다 (그리핀 지원: 라운드 종료 시 제거). 공세 끝에 사라진다고 오해하지 않게 (제보 2026-12-27)
    g = addLog(g, d.side, `${d.card.name.ko}: 터진 뒤에도 라운드 종료 시까지 전장에 남음`, `${d.card.name.en} stays on the battlefield until the End of the Round`)
  }
  return g
}

/**
 * 까꿍! (홀로그램 분신): 라운드 종료 시 아군 노바를 분신과 대형 유지 상태(분신 3″ 안)로 놓을 수 있다.
 * 사람이 두는 쪽은 화면이 먼저 묻는다 (분신에 'surpriseDone'). 여기서는 아직 정하지 않은 분신만 자동으로:
 * 노바가 예비 병력에 있거나 교전 중일 때만 꺼낸다 (AI 판단)
 */
function holoSurprise(game: Game): Game {
  let g = game
  for (const d of game.units.filter((u) => u.onField && alive(u) && hasAbility(u, 'Surprise!') && !(u.flags ?? []).includes('surpriseDone'))) {
    const nova = g.units.find((u) => u.side === d.side && alive(u) && (u.card.id === 'Nova Stealth Mode' || u.card.id === 'Nova Assault Mode') && (!u.onField || isEngaged(g, u)))
    if (!nova) continue
    const at = d.models[0]
    const r = d.r + nova.r + 0.4
    let spot: Game['units'][number]['models'][number] | null = null
    for (let k = 0; k < 16 && !spot; k++) {
      const a = (k / 16) * Math.PI * 2
      const m = { ...nova.models[0], x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r, rot: facingOf(nova.side) }
      const test = { ...nova, onField: true, models: [m] }
      if (checkPlacement({ ...g, units: g.units.map((u) => (u.uid === nova.uid ? test : u)) }, test, [m]).ok && !isEngaged({ ...g, units: g.units.map((u) => (u.uid === nova.uid ? test : u)) }, test)) spot = m
    }
    if (!spot) continue
    g = updateUnit(g, nova.uid, { models: [spot], onField: true, statuses: withStatus(nova, 'STATIONARY', false) })
    g = addLog(g, d.side, `까꿍!: ${nova.card.name.ko}를 홀로그램 분신 옆에 놓음`, `Surprise!: ${nova.card.name.en} set next to the Holo Decoy`)
  }
  return g
}

/** 나중에 터지는 효과를 처리한다 (추적 미사일: 공세 단계 종료 시) */
export function resolveDelayed(game: Game, at: 'assaultEnd' | 'roundEnd'): Game {
  let g: Game = { ...game, delayed: (game.delayed ?? []).filter((d) => d.at !== at) }
  if (at === 'assaultEnd') g = resolvePoison(resolveBile(g))
  if (at === 'assaultEnd') g = haveANiceDay(g)
  if (at === 'roundEnd') g = holoSurprise(resolveDropPoints(resolveShuttles(resolveTunnels(g))))
  for (const d of (game.delayed ?? []).filter((x) => x.at === at)) {
    if (d.kind !== 'seekerMissile') continue
    const src = g.units.find((u) => u.uid === d.source)
    const tgt = g.units.find((u) => u.uid === d.target)
    if (!src || !tgt || !tgt.onField || !alive(tgt)) continue
    if (!(hasStatus(tgt, 'STATIONARY') || (src.onField && alive(src) && within(src, tgt, 8)))) {
      g = addLog(g, src.side, `추적 미사일: ${tgt.card.name.ko}이 조건을 벗어나 빗나감`, `Seeker Missile misses ${tgt.card.name.en}`)
      continue
    }
    g = withDamageSource(src.uid, () => hitsLogged(g, tgt.uid, 4, 2, isEngaged(g, tgt), { ko: '추적 미사일', en: 'Seeker Missile' }, src.side))
  }
  return g
}

/* ───────── 토큰 (7.3.1) ───────── */

export const TOKEN_R = 0.6

/** 화염 벽 토큰 실측 40×100mm 타원 (인치): 짧은 지름 w, 긴 지름 l */
export const FIRE_WALL = LONG_TOKEN

/** 화염 벽 토큰 테두리 위의 점들 (긴 축이 rot 방향) */
export const fireWallOutline = longOutline

/** 모형 베이스 가장자리에서 화염 벽 토큰까지 거리 (겹치면 0 이하). 토큰 둘레를 촘촘히 재서 근사 */
export function fireWallDist(m: Model, base: Base, t: { x: number; y: number; rot?: number }): number {
  if (longDist(t, m) <= 0) return -1
  const c = fireWallOutline(t, 48)
  let d = Infinity
  for (let i = 0; i < c.length; i++) {
    const p = c[i]
    const q = c[(i + 1) % c.length]
    const n = Math.max(2, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 0.1))
    for (let k = 0; k <= n; k++) d = Math.min(d, sdPoint(p.x + ((q.x - p.x) * k) / n, p.y + ((q.y - p.y) * k) / n, m, base))
  }
  return d
}

/**
 * 위치 변환 (DISPLACEMENT): 모형이 이동을 그 토큰과 겹친 채 끝내면, 토큰을 대표 모형과 베이스 접촉하게 옮긴다.
 * 접촉시킬 수 없으면 가능한 한 가까이. 토큰은 다른 베이스와 겹치지 않는 자리로.
 * 자리는 대표 모형 쪽 플레이어가 정한다: 여기서는 자동 자리에 두고 Game.displaced에 적어 두면, 사람은 'displace' 명령으로 옮긴다 (사용자 2026-12-23)
 */
export function displaceTokens(g: Game, uid: string): Game {
  const u = g.units.find((x) => x.uid === uid)
  if (!u || !u.onField || !u.models.length || !g.tokens?.length) return g
  const tb = { a: TOKEN_R, b: TOKEN_R }
  let tokens = g.tokens
  const moved: number[] = []
  tokens = tokens.map((t, i) => {
    if (!displaceable(g, t) || !u.models.some((m) => baseDist(m, u.base, t, tb) < -1e-3)) return t
    const p = displaceSpot(g, u, tokens, i, null)
    if (!p) return t
    moved.push(i)
    return { ...t, x: p.x, y: p.y }
  })
  if (!moved.length) return g
  const keep = (g.displaced ?? []).filter((d) => d.by !== u.side)
  return { ...g, tokens, displaced: [...keep, ...moved.map((i) => ({ i, kind: tokens[i].kind, by: u.side, unit: uid }))] }
}

/**
 * 위치 변환 토큰 i가 갈 자리: toward 쪽(없으면 원래 자리 쪽) 방향부터 돌아가며 대표 모형과 베이스 접촉하는 빈자리,
 * 없으면 대표 모형에서 조금씩 멀어진다. 판 밖·다른 베이스·다른 토큰과 겹치는 자리는 안 된다
 */
export function displaceSpot(g: Game, u: Unit, tokens: Token[], i: number, toward: { x: number; y: number } | null): { x: number; y: number } | null {
  const t = tokens[i]
  const lead = u.models[0]
  if (!t || !lead) return null
  const tb = { a: TOKEN_R, b: TOKEN_R }
  const free = (p: { x: number; y: number }) =>
    p.x >= TOKEN_R && p.y >= TOKEN_R && p.x <= g.config.board.w - TOKEN_R && p.y <= g.config.board.h - TOKEN_R &&
    !g.units.some((o) => o.onField && o.models.some((m) => baseDist(m, o.base, p, tb) < -1e-3)) &&
    !tokens.some((o, j) => j !== i && Math.hypot(o.x - p.x, o.y - p.y) < TOKEN_R * 2 - 1e-3)
  const aim = toward ?? t
  const a0 = Math.atan2(aim.y - lead.y, aim.x - lead.x)
  const r0 = Math.max(u.base.a, u.base.b) + TOKEN_R
  // 고른 방향이 있으면 더 촘촘히 (5°), 자동은 15°
  const step = toward ? Math.PI / 36 : Math.PI / 12
  const n = Math.round((2 * Math.PI) / step)
  for (let dr = 0; dr <= 6; dr += 0.25)
    for (let k = 0; k < n; k++) {
      const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step
      // 타원 베이스는 방향마다 반지름이 달라 접촉 거리까지 줄여 본다
      let p = { x: lead.x + Math.cos(a) * (r0 + dr), y: lead.y + Math.sin(a) * (r0 + dr) }
      if (dr === 0) {
        for (let r = r0; r > TOKEN_R; r -= 0.05) {
          const q = { x: lead.x + Math.cos(a) * r, y: lead.y + Math.sin(a) * r }
          if (baseDist(lead, u.base, q, tb) < 0) break
          p = q
        }
      }
      if (free(p)) return p
    }
  return null
}

/** 사람이 옮길 차례인 위치 변환 토큰 (Game.displaced 한 줄). 토큰이 그새 없어졌으면 null */
export function displacedPick(g: Game, d: NonNullable<Game['displaced']>[number]): { token: Token; unit: Unit } | null {
  const token = g.tokens?.[d.i]
  const unit = g.units.find((x) => x.uid === d.unit && x.onField && x.models.length)
  return token && token.kind === d.kind && unit ? { token, unit } : null
}

/** 위치 변환 토큰 i를 at 쪽 가장 가까운 접촉 자리로 옮기고 기다림에서 뺀다 (at이 없으면 자동 자리 그대로) */
export function placeDisplaced(g: Game, i: number, at?: { x: number; y: number }): Game {
  const d = (g.displaced ?? []).find((x) => x.i === i)
  const rest = (g.displaced ?? []).filter((x) => x !== d)
  const x0 = { ...g, displaced: rest.length ? rest : undefined }
  const pick = d ? displacedPick(g, d) : null
  if (!pick || !at || !g.tokens) return x0
  const p = displaceSpot(g, pick.unit, g.tokens, i, at)
  if (!p) return x0
  return { ...x0, tokens: g.tokens.map((t, j) => (j === i ? { ...t, x: p.x, y: p.y } : t)) }
}

/**
 * 화염 벽: 유닛이 이동·전개·질주·돌격·이탈을 끝냈을 때 모형이 토큰 1″ 안이면 토큰을 치우고 명중 5(1).
 * (대표 모형 경로가 지나간 경우도 같다: 이전 자리와 새 자리 사이 선분이 토큰에 닿으면)
 */
/** 화염 벽을 피해서 갈 수 있으면 그 길, 아니면 보통 길 (지형·모형을 돌아가는 길). AI 이동도 이 길을 쓴다 */
export function fireWallRoute(g: Game, u: Unit, from: { x: number; y: number }, to: { x: number; y: number }): { x: number; y: number }[] {
  const normal = routeToward(g, u, from, to)
  const walls = (g.tokens ?? []).filter((t) => t.kind === 'fireWall')
  if (!walls.length) return normal
  const own = innerR(u.base)
  const bl = [...modelBlockers(g, u, from), ...walls.flatMap((t) => tokenCircles(t, own + 0.05)).filter((c) => Math.hypot(from.x - c.x, from.y - c.y) >= c.r)]
  const avoid = routeToward(g, u, from, to, bl)
  const end = avoid[avoid.length - 1]
  const reaches = Math.hypot(end.x - to.x, end.y - to.y) < 0.05
  return reaches && routeLength(avoid) <= Math.max(routeLength(normal), speedOf(u, g)) + 1e-6 ? avoid : normal
}

/**
 * 이 화염 벽에 걸리는지: 모형이 토큰 1″ 안에 있거나, 대표 모형이 before[0]에서 지금 자리로 간 길이 토큰을 지나갔으면.
 * u는 옮긴 뒤 유닛 (game 안의 자리와 달라도 된다: 이동 미리 보기)
 */
export function fireWallTouched(game: Game, u: Unit, tk: Token, before: { x: number; y: number }[]): boolean {
  if (u.models.some((m) => fireWallDist(m, u.base, tk) <= 1 + 1e-6)) return true
  const from = before[0]
  const to = u.models[0]
  if (!from || !to || Math.hypot(to.x - from.x, to.y - from.y) <= 1e-6) return false
  // 대표 모형이 간 길 (화면에 그리는 길과 같다). 화염 벽을 돌아가는 길로도 갈 수 있었으면 그 길로 간 것으로 본다
  const route = fireWallRoute(game, u, from, to)
  const r = boundR(u.base)
  return route.slice(1).some((b, k) => segTokenDist(tk, route[k], b) < r - 1e-3)
}

export function triggerTokens(game: Game, uid: string, before: { x: number; y: number }[]): { game: Game; lines: Rule[]; noImpact: boolean } {
  const u = getUnit(game, uid)
  const lines: Rule[] = []
  let g = game
  let noImpact = false
  for (const tk of game.tokens ?? []) {
    if (tk.kind !== 'fireWall' || !fireWallTouched(game, u, tk, before)) continue
    g = { ...g, tokens: (g.tokens ?? []).filter((x) => x !== tk) }
    g = withDamageSource(tk.owner, () => hitsLogged(g, uid, 5, 1, false, { ko: '화염 벽', en: 'Fire Wall' }, tk.side))
    noImpact = true
  }
  return { game: g, lines, noImpact }
}

/**
 * 배치 PLACE (X) (11장): 대표 모형을 처음 자리에서 X″ 안에 내려놓고 나머지는 대형 안에 다시 놓는다. 경로는 보지 않는다.
 * 공세 단계가 아니면 적 교전 범위 안에 놓을 수 없다. (x, y)는 원하는 자리. 못 놓으면 null
 */
/** 배치(PLACE)는 공세 단계에 적 교전 범위 안에 놓을 수 있다 (11장 PLACE). 배치로 처리하는 질주(대군주의 분노)는 안 된다 */
function placeAllow(game: Game, u: Unit): Unit[] {
  return game.phase === 'assault' && !hasFlag(u, 'runPlace') ? game.units.filter((e) => e.side !== u.side) : []
}

export function placeTo(game: Game, uid: string, x: number, y: number, range: number): Unit['models'] | null {
  const u = getUnit(game, uid)
  const start = u.models[0]
  const d = Math.hypot(x - start.x, y - start.y)
  const k = d > range ? range / d : 1
  const allow = placeAllow(game, u)
  for (let f = k; f > 0.05; f -= 0.1) {
    const lead = { ...start, x: start.x + (x - start.x) * f, y: start.y + (y - start.y) * f }
    const rest = u.models.length > 1 ? autoPlaceRest(game, { ...u, models: [lead, ...u.models.slice(1)] }, [lead]) : [lead]
    if (rest.length < u.models.length) continue
    if (checkPlacement(game, u, rest, allow).ok) return rest
  }
  return null
}

/**
 * 배치(PLACE) 2단계 (11장): 대표 모형을 놓은 뒤 나머지 모형은 대형을 유지하는 한 원하는 자리에 다시 놓는다.
 * staged는 지금 놓아 둔 자리(0번이 대표 모형), i번 모형을 (x, y)로 옮긴다. 대표 모형의 대형 거리 밖을 누르면 그쪽 끝으로 당기고,
 * 그 자리가 막히면 가장 가까운 빈자리로. 못 놓으면 null
 */
export function placeModelAt(game: Game, uid: string, staged: Unit['models'], i: number, x: number, y: number): Unit['models'] | null {
  const u = getUnit(game, uid)
  if (i <= 0 || i >= staged.length) return null
  const lead = staged[0]
  const allow = placeAllow(game, u)
  const ok = (m: Unit['models'][number]) => {
    const next = staged.map((o, k) => (k === i ? m : o))
    return checkPlacement(game, u, next, allow).ok ? next : null
  }
  const d = Math.hypot(x - lead.x, y - lead.y)
  for (let k = 1; k > 0.02; k -= 0.02) {
    const m = { ...staged[i], x: lead.x + (x - lead.x) * k, y: lead.y + (y - lead.y) * k }
    if (d * k > 0 && !withinCohesion(u, lead, m)) continue
    const r = ok(m)
    if (r) return r
    break
  }
  // 막힌 자리: 누른 쪽에서 가장 가까운 빈자리
  const others = staged.filter((_, k) => k !== i)
  const near = autoPlaceRest(game, { ...u, models: [...others, staged[i]] }, others, { x, y })[others.length]
  if (!near || Math.hypot(near.x - x, near.y - y) > cohesionOf(u) + 2 * Math.max(u.base.a, u.base.b)) return null
  return ok({ ...staged[i], x: near.x, y: near.y })
}

/** 자동 상대의 배치 목적지: 가장 가까운 적 쪽 (교전 범위 밖) */
export function aiPlaceTarget(game: Game, uid: string, range: number, toward?: string): Unit['models'] | null {
  const u = getUnit(game, uid)
  const foes = game.units.filter((e) => e.side !== u.side && e.onField && alive(e) && (!toward || e.uid === toward))
  if (!foes.length) return null
  const lead = u.models[0]
  const f = [...foes].sort((a, b) => Math.hypot(a.models[0].x - lead.x, a.models[0].y - lead.y) - Math.hypot(b.models[0].x - lead.x, b.models[0].y - lead.y))[0]
  const dx = f.models[0].x - lead.x
  const dy = f.models[0].y - lead.y
  const dist = Math.hypot(dx, dy)
  const stop = Math.max(0, dist - 3)
  return placeTo(game, uid, lead.x + (dx / (dist || 1)) * Math.min(range, stop), lead.y + (dy / (dist || 1)) * Math.min(range, stop), range)
}

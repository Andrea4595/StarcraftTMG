/**
 * 특수 능력 (기본 규칙서 10.1~10.3, 11장). 카드 문장을 능력 id별로 코드로 옮긴다.
 * - 상태: STATIONARY(라운드 시작 시 얻고 움직이면 잃음), SIEGE MODE, HIDDEN
 * - 지속 능력: 무기·방어·회피·대상 지정·인구수에 끼어든다
 * - 활성 능력: 활성화 중인 유닛이 행동 직전에 쓴다 (10.2). 이름별 라운드당 한 번 (REPEATABLE 제외)
 */
import type { Keyword, Rule, RuleAbility, WeaponProfile } from '../types'
import { addLog, CONTROL_RANGE, getUnit, MARKER_BASE, updateUnit } from './game'
import { alive, baseDist, hasTag, isEngaged, unitDist } from './geometry'
import { chooseCards, resourcesReady } from './reactions'
import { resolveHits } from './attack'
import type { Game, Side, Unit, UnitMod, WeaponBoost } from './types'

/* ───────── 상태 ───────── */

export const hasStatus = (u: Unit, s: string) => !!u.statuses?.includes(s)
export const withStatus = (u: Unit, s: string, on: boolean): string[] | undefined => {
  const rest = (u.statuses ?? []).filter((x) => x !== s)
  const next = on ? [...rest, s] : rest
  return next.length ? next : undefined
}
export const hasFlag = (u: Unit, f: string) => !!u.flags?.includes(f)
export const hasAbility = (u: Unit, id: string) => u.card.abilities.some((a) => a.kind === 'rule' && a.id === id)

/** 탐지 (Detection, Ghost Visor): 6″ 안의 적은 은신을 잃는다 */
const DETECTORS = ['Detection', 'Ghost Visor']
export function isHidden(game: Game, u: Unit): boolean {
  if (!hasStatus(u, 'HIDDEN')) return false
  return !game.units.some((d) => d.side !== u.side && d.onField && alive(d) && DETECTORS.some((id) => hasAbility(d, id)) && unitDist(d, u) <= 6 + 1e-6)
}

/** 크기 (공성 모드 시전차는 3) */
export const sizeOf = (u: Unit): number => (hasStatus(u, 'SIEGE MODE') && hasAbility(u, 'Mode Transformation') ? 3 : (u.card.stat.siz ?? 1))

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
    if (b.dmg !== undefined) stat.dmg = b.dmg
    if (b.sDie) stat.sDie = b.sDie
    if (b.surge) stat.surge = [...new Set([...stat.surge, ...b.surge])]
    note(`${b.name.ko}: ${b.keyword ? `${b.keyword.name} ${b.keyword.suffix ?? ''}`.trim() : '강화'}`, `${b.name.en}: ${b.keyword ? `${b.keyword.name} ${b.keyword.suffix ?? ''}`.trim() : 'boost'}`)
  }
  const ab = (id: string) => hasAbility(att, id)
  if (w.id === 'C-14 Rifle' && near(8)) {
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
    stat.dmg = Math.max(1, sizeOf(tgt))
    note(`여진탄: 피해 = 대상 크기 ${stat.dmg}`, `Aftershock Rounds: Damage = target Size ${stat.dmg}`)
  }
  if (ab('Head Shot') && w.id === 'C-20A Canister Rifle' && hasFlag(att, 'Head Shot')) {
    stat.dmg = 3
    stat.keyword = addKeyword(stat.keyword, { name: 'CONCENTRATED FIRE', suffix: '(1)' })
  }
  // 표적 고정 (골리앗): 표시한 적을 자동포로 노리면 상성 경장갑·중장갑, D3+1
  if (tgt && w.id === 'Autocannon' && att.card.id === 'Goliath' && hasFlag(tgt, `Target Lock:${att.side}`)) {
    stat.surge = [...new Set([...stat.surge, 'Light', 'Armoured'] as const)]
    stat.sDie = 'D3+1'
    note('표적 고정: 상성 경장갑·중장갑, D3+1', 'Target Lock: Surge Light/Armoured, D3+1')
  }
  // 사거리 약화 (광학 섬광탄)와 장거리 사격 금지
  if (!isMelee(w)) {
    const rngMod = (att.mods ?? []).filter((m) => m.stat === 'rng').reduce((n, m) => n + (m.debuff ? -m.x : m.x), 0)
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

/** 지속 능력의 강인함 (중장갑 장판: 공성 모드가 아닐 때 1) */
export function passiveTough(u: Unit): number {
  if (hasAbility(u, 'Heavy Plating') && !hasStatus(u, 'SIEGE MODE')) return 1
  return 0
}

/** 회피 굴림을 할 수 있게 해 주는 지속 능력·상태 */
export function passiveEvade(game: Game, att: Unit, tgt: Unit, kind: 'ranged' | 'melee' | 'impact'): Rule | null {
  if (kind === 'impact') return null
  if (isHidden(game, tgt)) return { ko: '은신: 모든 공격에 회피 굴림을 해요.', en: 'HIDDEN: may Evade every attack.' }
  if (kind === 'melee' && hasFlag(tgt, 'Combat Shield')) return { ko: '전투 방패: 근접 공격에 회피 굴림을 해요.', en: 'Combat Shield: may Evade Close Combat Attacks.' }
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
  if (isHidden(game, tgt) && !att.models.some((m) => tgt.models.some((n) => baseDist(m, att.base, n, tgt.base) <= 4 + 1e-6)))
    return { ok: false, ko: '은신 중인 유닛은 4″ 안에서만 노릴 수 있어요.', en: 'A HIDDEN unit can only be targeted from within 4″.' }
  const engagedWithTgt = game.units.length > 0 && unitDist(att, tgt) <= 1 + 1e-6
  if (hasAbility(att, 'Point Blank') && hasStatus(att, 'SIEGE MODE') && engagedWithTgt) return { ok: false, ko: '영거리 사격: 공성 모드에서는 교전 중인 적을 못 노려요.', en: 'Point Blank: no targeting Engaged enemies in Siege Mode.' }
  const attEng = isEngaged(game, att)
  const tgtEng = isEngaged(game, tgt)
  if (attEng && !tgtEng && hasAbility(att, 'Indomitable')) return { ok: true, ko: '', en: '' }
  if (!attEng && tgtEng && hasAbility(tgt, 'Indomitable')) return { ok: true, ko: '', en: '' }
  return undefined
}

/** 충격(IMPACT)에 면역 (은신) */
export const impactImmune = (game: Game, tgt: Unit) => isHidden(game, tgt)

/* ───────── 인구수 ───────── */

/** 마커 경합에 쓰는 인구수 (지휘관 +1, 자유의 투사 최소 1) */
export function controlSupply(game: Game, u: Unit, base: number): number {
  let s = base
  if (hasAbility(u, 'Commander')) s += 1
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

export interface ActiveOption {
  id: string
  unit: string
  ability: RuleAbility
  /** 실제로 낼 비용 */
  cost: number
  target?: string
  summary: Rule
  /** 자동 상대 가중치 */
  weight: number
  apply: (g: Game) => Game
  /** 이 효과로 약화를 받은 유닛 (반응 '회복' 시점) */
  debuffs?: string
}

const PHASE_OF: Record<string, string> = { movement: 'Movement', assault: 'Assault', combat: 'Combat' }
const repeatable = (a: RuleAbility) => /REPEATABLE/.test(a.rule.en)

function addMod(g: Game, uid: string, mod: UnitMod): Game {
  const u = getUnit(g, uid)
  return updateUnit(g, uid, { mods: [...(u.mods ?? []).filter((m) => m.name.en !== mod.name.en), mod] })
}
function addBoost(g: Game, uid: string, b: WeaponBoost): Game {
  const u = getUnit(g, uid)
  return updateUnit(g, uid, { boosts: [...(u.boosts ?? []).filter((x) => x.name.en !== b.name.en), b] })
}
function addFlag(g: Game, uid: string, f: string): Game {
  const u = getUnit(g, uid)
  return updateUnit(g, uid, { flags: [...new Set([...(u.flags ?? []), f])] })
}
/** 비살상 피해 (11장): 피해 마커에 더하고 모형은 빼지 않는다 */
function nonLethal(g: Game, uid: string, x: number): Game {
  return updateUnit(g, uid, { damage: getUnit(g, uid).damage + x })
}
/** 치유(X) */
function heal(g: Game, uid: string, x: number): Game {
  return updateUnit(g, uid, { damage: Math.max(0, getUnit(g, uid).damage - x) })
}

const enemies = (g: Game, u: Unit) => g.units.filter((e) => e.side !== u.side && e.onField && alive(e))
const friends = (g: Game, u: Unit) => g.units.filter((e) => e.side === u.side && e.onField && alive(e))
const within = (a: Unit, b: Unit, d: number) => unitDist(a, b) <= d + 1e-6
/** 적이 공격 거리 안에 있을 것 같은지 (가중치용) */
const threatNear = (g: Game, u: Unit, d: number) => enemies(g, u).some((e) => within(u, e, d))

type ActiveHandler = (g: Game, u: Unit, a: RuleAbility) => Omit<ActiveOption, 'id' | 'unit' | 'ability' | 'cost'>[]

function stim(speed: number, prec: number, weapons: WeaponBoost['weapons'], selfDamage: number): ActiveHandler {
  return (g, u, a) => {
    const engaged = isEngaged(g, u)
    const close = threatNear(g, u, 12 + speed)
    const hpLeft = u.models.length * u.card.stat.hp - u.damage
    if (selfDamage && hpLeft <= selfDamage + 1) return []
    return [
      {
        summary: {
          ko: `${selfDamage ? `비살상 피해(${selfDamage}), ` : ''}속도(${speed}) 강화, 정밀(${prec})`,
          en: `${selfDamage ? `NON-LETHAL DAMAGE (${selfDamage}), ` : ''}BUFF Speed (${speed}), PRECISION (${prec})`,
        },
        weight: (close || engaged ? 2.5 : 0.3) - selfDamage * 0.3,
        apply: (g0) => {
          let x = selfDamage ? nonLethal(g0, u.uid, selfDamage) : g0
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
    enemies(g, u)
      .filter((e) => within(u, e, 12))
      .map((e) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko} 표적 고정`, en: `Target Lock on ${e.card.name.en}` },
        weight: (hasTag(e, 'Light') || hasTag(e, 'Armoured') ? 1.5 : 0.2) + e.models.length * 0.05,
        apply: (g0) => addFlag(g0, e.uid, `Target Lock:${u.side}`),
      })),
  Orders: (g, u, a) => {
    const out: ReturnType<ActiveHandler> = []
    for (const f of friends(g, u).filter((f) => f.uid !== u.uid && hasTag(f, 'Biological') && within(u, f, 8))) {
      out.push({
        target: f.uid,
        summary: { ko: `${f.card.name.ko}: 처음 쓰는 무기에 치명타(2)`, en: `${f.card.name.en}: first weapon gains CRITICAL HIT (2)` },
        weight: f.activated ? 0 : 1.2,
        apply: (g0: Game) => addBoost(g0, f.uid, { name: a.name, weapons: 'all', keyword: { name: 'CRITICAL HIT', suffix: '(2)' }, once: true }),
        cost1: 1,
      } as never)
      if (f.disengaged)
        out.push({
          target: f.uid,
          summary: { ko: `${f.card.name.ko}: 이번 라운드 이탈 불이익 무시`, en: `${f.card.name.en}: ignore the Disengage penalty this Round` },
          weight: 1.5,
          apply: (g0: Game) => updateUnit(g0, f.uid, { disengaged: false }),
          cost1: 1,
        } as never)
      if (f.activated)
        out.push({
          target: f.uid,
          summary: { ko: `${f.card.name.ko}의 활성화 마커 제거`, en: `Remove ${f.card.name.en}'s Activation Marker` },
          weight: 2,
          apply: (g0: Game) => updateUnit(g0, f.uid, { activated: false }),
          cost1: 2,
        } as never)
    }
    void a
    return out
  },
  Medpack: (g, u) => {
    const bonus = hasAbility(u, 'Stabilizer Medpacks') ? 1 : 0
    return friends(g, u)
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
    return enemies(g, u)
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
    enemies(g, u)
      .filter((e) => within(u, e, 12))
      .map((e) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko} 방어(1) 약화`, en: `DEBUFF Armour (1) on ${e.card.name.en}` },
        weight: 0.6 + e.models.length * e.card.stat.hp * 0.05,
        debuffs: e.uid,
        apply: (g0: Game) => addMod(g0, e.uid, { stat: 'arm', x: 1, debuff: true, name: a.name }),
      })),
  'Seeker Missile': (g, u) =>
    enemies(g, u)
      .filter((e) => within(u, e, 12))
      .map((e) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko}: 공세 단계 종료 시 정지 상태이거나 8″ 안이면 명중 4(2)`, en: `${e.card.name.en}: at End of Assault, HITS 4 (2) if Stationary or within 8″` },
        weight: hasStatus(e, 'STATIONARY') || within(u, e, 8) ? 1.6 : 0.6,
        apply: (g0: Game) => ({ ...g0, delayed: [...(g0.delayed ?? []), { at: 'assaultEnd' as const, kind: 'seekerMissile' as const, source: u.uid, target: e.uid }] }),
      })),
  'Mode Transformation': (g, u) => {
    const siege = hasStatus(u, 'SIEGE MODE')
    const far = !threatNear(g, u, 12)
    return [
      {
        summary: siege ? { ko: '공성 모드 해제', en: 'Leave Siege Mode' } : { ko: '공성 모드 전환 (이동·질주·돌격 불가, 크기 3)', en: 'Enter Siege Mode (no Move/Run/Charge, Size 3)' },
        weight: siege ? (isEngaged(g, u) ? 1 : 0.1) : far || threatNear(g, u, 18) ? 1.4 : 0.3,
        apply: (g0: Game) => updateUnit(g0, u.uid, { statuses: withStatus(getUnit(g0, u.uid), 'SIEGE MODE', !siege) }),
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

/** 이 유닛이 지금 쓸 수 있는 활성 능력 (활성화 중, 행동하기 전) */
export function activeOptions(game: Game, uid: string): ActiveOption[] {
  const u = getUnit(game, uid)
  if (!u.onField || !alive(u)) return []
  const phase = PHASE_OF[game.phase]
  const out: ActiveOption[] = []
  for (const a of u.card.abilities) {
    if (a.kind !== 'rule' || a.type !== 'Active') continue
    const h = ACTIVES[a.id]
    if (!h || !(a.phase === 'Any' || a.phase === phase)) continue
    if (!repeatable(a) && u.activesUsed?.includes(a.id)) continue
    for (const o of h(game, u, a)) {
      const cost = (o as { cost1?: number }).cost1 ?? (typeof a.cost === 'number' ? a.cost : 0)
      if (cost > resourcesReady(game, u.side)) continue
      out.push({ ...o, id: `${u.uid}:${a.id}:${o.target ?? ''}:${o.summary.en}`, unit: u.uid, ability: a, cost })
    }
  }
  // 근접 무기 전부를 뜻하는 표시를 실제 무기 id로
  return out
}

/** 활성 능력을 쓴다: 비용을 내고 효과를 적용한다 */
export function applyActive(game: Game, o: ActiveOption): Game {
  const pay = chooseCards(game, getUnit(game, o.unit).side, o.cost)
  if (pay === null) return game
  let g = game
  if (g.cards && pay.length) {
    const side = getUnit(g, o.unit).side
    g = { ...g, cards: { ...g.cards, [side]: g.cards[side].map((c) => (pay.some((p) => p.key === c.key) ? { ...c, ready: false } : c)) } }
  }
  const u = getUnit(g, o.unit)
  g = updateUnit(g, o.unit, { activesUsed: [...(u.activesUsed ?? []), o.ability.id] })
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
  return addLog(g, u.side, `능력: ${u.card.name.ko} · ${o.ability.name.ko} — ${o.summary.ko}${paid}`, `Ability: ${u.card.name.en} · ${o.ability.name.en} — ${o.summary.en}${paidEn}`)
}

/** 공격을 마친 뒤: 한 번만 쓰는 강화를 지우고, 게임당 한 번 기록 */
export function afterWeaponUsed(game: Game, uid: string, w: WeaponProfile): Game {
  const u = getUnit(game, uid)
  const boosts = (u.boosts ?? []).filter((b) => !(b.once && boostHits(b, w)))
  const gameUsed = [...(u.gameUsed ?? [])]
  if (w.id === 'Quad K12' && hasAbility(u, 'Magrail Munitions') && !gameUsed.includes('Magrail Munitions')) gameUsed.push('Magrail Munitions')
  return updateUnit(game, uid, { boosts: boosts.length ? boosts : undefined, gameUsed: gameUsed.length ? gameUsed : undefined })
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
  if (hasAbility(u, 'Tactical Stealth Suit') && u.onField) g = updateUnit(g, uid, { statuses: withStatus(u, 'HIDDEN', true) })
  return g
}

export type { Side }

/** 나중에 터지는 효과를 처리한다 (추적 미사일: 공세 단계 종료 시) */
export function resolveDelayed(game: Game, at: 'assaultEnd' | 'roundEnd'): Game {
  let g: Game = { ...game, delayed: (game.delayed ?? []).filter((d) => d.at !== at) }
  for (const d of (game.delayed ?? []).filter((x) => x.at === at)) {
    if (d.kind !== 'seekerMissile') continue
    const src = g.units.find((u) => u.uid === d.source)
    const tgt = g.units.find((u) => u.uid === d.target)
    if (!src || !tgt || !tgt.onField || !alive(tgt)) continue
    if (!(hasStatus(tgt, 'STATIONARY') || (src.onField && alive(src) && within(src, tgt, 8)))) {
      g = addLog(g, src.side, `추적 미사일: ${tgt.card.name.ko}이 조건을 벗어나 빗나감`, `Seeker Missile misses ${tgt.card.name.en}`)
      continue
    }
    const r = resolveHits(g, tgt.uid, 4, 2, isEngaged(g, tgt))
    g = addLog(r.game, src.side, `추적 미사일: ${r.text.ko}`, `Seeker Missile: ${r.text.en}`)
  }
  return g
}

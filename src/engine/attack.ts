/** 원거리 공격·돌격·근접전 공격 (기본 규칙서 8.7.3~8.7.7, 8.8.1, 11장 충격·관통) */
import { engineRng } from './rng'
import { currentDamageSource, reportDamage, withDamageSource } from './damageLog'
import type { Rule, WeaponProfile } from '../types'
import { parseTarget } from '../roster/combatCalc'
import {
  CONTACT,
  ENGAGE,
  alive,
  baseDist,
  chargeNeed,
  chargeShortest,
  chargeTargets,
  type ChargeTarget,
  engagedWith,
  hasTag,
  immobile,
  isEngaged,
  meleeAttackers,
  freshMeleeIds,
  modOf,
  netMod,
  speedOf,
} from './geometry'
import { addLog, currentSupply as currentSupplyOf, d6, getUnit, updateUnit, weaponCanTarget } from './game'
import { placeBlast, placeFlamer, type TemplateShape } from './template'
import { impactBonus } from './zerg'
import { chargePlacementAimed } from './chargeAim'
import { extraImpactDice, guardianShield } from './protoss'
import { cardDodge, cardImpactBonus } from './cards'
import { modelSees, seeingModels } from './terrain'
import { abilityEvade, sizeOf, hasAbility, hasFlag, armourBonus, effectiveWeapon, hasStatus, impactImmune, passiveEvade, passiveTough, targetingOverride } from './abilities'
import type { AttackMods, AttackRoll, ChargeRoll, FlamePick, Game, ImpactAbility, Model, PendingHit, Rng, Side, Unit } from './types'

/** 난수를 기록하는 rng. 반응 뒤 다시 계산할 때 replay로 같은 값을 차례로 돌려준다 */
function recorder(rng: Rng, stream: number[] = []): { rng: Rng; stream: number[] } {
  let i = 0
  const out: number[] = []
  return {
    stream: out,
    rng: () => {
      const v = i < stream.length ? stream[i] : rng()
      i++
      out.push(v)
      return v
    },
  }
}

/** 무기 키워드 (11장). 접미사에서 숫자를 읽는다. 예: LONG RANGE (18″) → [18], BURST FIRE 6″ (2) → [6, 2] */

export function keywordNums(weapon: WeaponProfile, name: string): number[] | null {
  const k = weapon.stat.keyword.find((x) => x.name === name)
  if (!k) return null
  return (k.suffix ?? '').match(/\d+(?:\.\d+)?/g)?.map(Number) ?? []
}
export const hasKeyword = (weapon: WeaponProfile, name: string) => weapon.stat.keyword.some((x) => x.name === name)

/** 장거리 사격 (LONG RANGE X): 최대 사거리 */
export function maxRange(weapon: WeaponProfile): number {
  if (weapon.stat.rng === 'E') return 0
  const lr = keywordNums(weapon, 'LONG RANGE')
  return lr && lr[0] ? Math.max(weapon.stat.rng, lr[0]) : weapon.stat.rng
}

/** 모형에서 대상 유닛까지 가장 가까운 거리 */
function nearestTo(m: Model, attacker: Unit, target: Unit): number {
  let d = Infinity
  for (const n of target.models) d = Math.min(d, baseDist(m, attacker.base, n, target.base))
  return d
}

/** 근접 공격할 수 있는 적: 교전 중이고, 아직 치지 않은 모형(무기를 주면 그 무기를 든 모형) 중 그 적을 칠 수 있는 모형이 있는 유닛 */
export function meleeTargets(game: Game, unit: Unit, weapon?: WeaponProfile): Unit[] {
  const armed = weapon ? armedModels(unit, weapon, unit.models).map((m) => m.id) : undefined
  return engagedWith(game, unit).filter((e) => freshMeleeIds(game, unit, e, armed).length > 0)
}

/** 이 무기를 쓸 수 있는 모형 ('원하는 모형만' 업그레이드 무기는 그 수만큼) */
export function armedModels(attacker: Unit, weapon: WeaponProfile, models: Model[]): Model[] {
  // 전문가 무기 (9.1.7): 맡은 모형만. 그 모형이 바꿔 든 원래 무기는 그 모형만 빼고
  const carrier = attacker.specialists?.[weapon.id]
  if (carrier !== undefined) return models.filter((m) => m.id === carrier)
  // '원하는 모형만' 무기: 맡은 모형들만 (전문가 무기를 든 모형과 겹치지 않는다)
  const carriers = attacker.weaponCarriers?.[weapon.id]
  if (carriers) return models.filter((m) => carriers.includes(m.id))
  const out = attacker.swappedOut?.[weapon.id]
  const left = out ? models.filter((m) => !out.includes(m.id)) : models
  const limit = attacker.weaponModels?.[weapon.id]
  return limit === undefined ? left : left.slice(0, limit)
}

/** 사거리 안에 대상 모형이 하나라도 있는 공격 모형 수 (8.7.3 1단계) */
export function modelsInRange(attacker: Unit, target: Unit, weapon: WeaponProfile, game?: Game): number {
  return firingModels(attacker, target, weapon, game).length
}

/** 실제로 사격하는 모형: 사거리 안 + 시야 (game이 있을 때) + 무기를 든 모형 */
export function firingModels(attacker: Unit, target: Unit, weapon: WeaponProfile, game?: Game): Model[] {
  if (weapon.stat.rng === 'E') return []
  const rng = maxRange(weapon)
  const inRange = attacker.models.filter((m) => nearestTo(m, attacker, target) <= rng + 1e-6)
  return armedModels(attacker, weapon, game ? losModels(game, attacker, target, weapon, inRange) : inRange)
}

/**
 * 연계 타격 (공성 전차): 고른 아군 유닛의 모형 중 대상 8″ 안에 있고 대상을 볼 수 있는 모형이 있으면 그 유닛.
 * 카드: 'Within 8″ of, and Visible to, a model of the selected Friendly Unit, treating that model as the acting model' →
 * 사거리도 시야도 그 아군 모형에서 잰다 (시뮬 제보 2026-12-24: 전에는 시야를 전차에서 쟀다)
 */
export function coordinatedSpotter(game: Game, att: Unit, tgt: Unit): Unit | undefined {
  const spot = (att.flags ?? []).find((f) => f.startsWith('Coordinated Strike:'))?.slice('Coordinated Strike:'.length)
  const f = spot ? game.units.find((x) => x.uid === spot) : undefined
  if (!f || !f.onField || !alive(f) || !tgt.onField) return undefined
  const near = f.models.filter((m) => tgt.models.some((n) => baseDist(m, f.base, n, tgt.base) <= 8 + 1e-6))
  return near.length && seeingModels(game, f, tgt, sizeOf, near).length ? f : undefined
}

/**
 * 연계 타격으로 쏘는 중이면 시야·거리를 잴 아군 유닛과 그 모형 (대상 8″ 안). 아니면 null.
 * 폭발 템플릿 목표점, 보이는 모형(사상자 제한), 판에서 흐리게 보일 모형을 모두 이 모형에서 잰다
 * (시뮬 제보 2026-12-31: 전에는 이 판정만 전차에서 재서 벽 너머 적에게 피해가 들어가지 않았다)
 */
function coordinatedEye(game: Game, att: Unit, tgt: Unit, weapon: WeaponProfile): { unit: Unit; models: Model[] } | null {
  if (weapon.id !== 'Shock Cannon' || weapon.stat.rng !== 999) return null
  const f = coordinatedSpotter(game, att, tgt)
  if (!f) return null
  return { unit: f, models: f.models.filter((m) => tgt.models.some((n) => baseDist(m, f.base, n, tgt.base) <= 8 + 1e-6)) }
}

/** 연계 타격 아군 모형이 볼 수 있고 8″ 안에 있는 대상 모형 */
function coordinatedSeen(game: Game, eye: { unit: Unit; models: Model[] }, tgt: Unit, noLos = false): Model[] {
  return tgt.models.filter((n) => eye.models.some((m) => baseDist(m, eye.unit.base, n, tgt.base) <= 8 + 1e-6 && (noLos || modelSees(game, eye.unit, m, tgt, n, sizeOf))))
}

/** 쏘는 유닛에게 지형에 가려 보이지 않는 대상 모형 id (7.1). 연계 타격이면 고른 아군 모형에서 잰다 */
export function unseenTargetModels(game: Game, attacker: Unit, target: Unit, weapon: WeaponProfile): number[] {
  const eye = coordinatedEye(game, attacker, target, weapon)
  if (eye) {
    const seen = new Set(coordinatedSeen(game, eye, target).map((n) => n.id))
    return target.models.filter((n) => !seen.has(n.id)).map((n) => n.id)
  }
  return target.models.filter((n) => !attacker.models.some((m) => modelSees(game, attacker, m, target, n, sizeOf))).map((n) => n.id)
}

/** 시야 (7.1): 대상 모형 하나라도 볼 수 있는 모형만 공격한다. 간접 사격은 시야가 필요 없다 */
function losModels(game: Game, attacker: Unit, target: Unit, weapon: WeaponProfile, models: Model[]): Model[] {
  if (hasKeyword(weapon, 'INDIRECT FIRE')) return models
  // 연계 타격: 고른 아군 모형을 행동하는 모형으로 본다 (시야도 그 모형에서)
  if (weapon.id === 'Shock Cannon' && weapon.stat.rng === 999 && coordinatedSpotter(game, attacker, target)) return models
  return seeingModels(game, attacker, target, sizeOf, models)
}

/** 폭발 템플릿 목표점이 될 수 있는 대상 모형 (8.7.6 2단계 → 8.7.3 1단계): 무기를 쏘는 모형의 사거리 안에 있고 그 모형이 볼 수 있는 모형.
 *  간접 사격은 시야를 보지 않고, 교전 중인 대상도 시야를 보지 않는다 (8.7.5). 근접·사거리 E는 제한 없음 */
export function templateAimModels(game: Game, attacker: Unit, target: Unit, weapon: WeaponProfile, kind: 'ranged' | 'melee'): number[] {
  if (kind !== 'ranged' || weapon.stat.rng === 'E') return target.models.map((n) => n.id)
  const max = maxRange(weapon)
  const shooters = armedModels(attacker, weapon, attacker.models)
  const noLos = hasKeyword(weapon, 'INDIRECT FIRE') || isEngaged(game, target)
  const eye = coordinatedEye(game, attacker, target, weapon)
  if (eye) return shooters.length ? coordinatedSeen(game, eye, target, noLos).map((n) => n.id) : []
  return target.models
    .filter((n) => shooters.some((m) => baseDist(m, attacker.base, n, target.base) <= max + 1e-6 && (noLos || modelSees(game, attacker, m, target, n, sizeOf))))
    .map((n) => n.id)
}

/** 이 대상 모형이 폭발 템플릿 목표점이 될 수 없는 이유 (templateAimModels와 같은 판정). 될 수 있으면 null */
export function templateAimProblem(game: Game, attacker: Unit, target: Unit, weapon: WeaponProfile, kind: 'ranged' | 'melee', mid: number): { ko: string; en: string } | null {
  if (templateAimModels(game, attacker, target, weapon, kind).includes(mid)) return null
  const n = target.models.find((x) => x.id === mid)
  if (!n) return null
  if (coordinatedEye(game, attacker, target, weapon))
    return { ko: '연계 타격: 이 모형은 고른 아군 모형의 8″ 안에 없거나 그 모형에게 보이지 않아 템플릿 목표점이 될 수 없어요.', en: "Coordinated Strike: this model isn't within 8″ of, or visible to, the chosen friendly model, so it can't be the template's aim point." }
  const max = maxRange(weapon)
  const inRange = armedModels(attacker, weapon, attacker.models).some((m) => baseDist(m, attacker.base, n, target.base) <= max + 1e-6)
  return inRange
    ? { ko: '이 모형은 쏘는 모형에게 보이지 않아 템플릿 목표점이 될 수 없어요.', en: "This model can't be seen by the firing model, so it can't be the template's aim point." }
    : { ko: `이 모형은 사거리(${max}″) 밖이라 템플릿 목표점이 될 수 없어요.`, en: `This model is out of range (${max}″), so it can't be the template's aim point.` }
}

/** 원거리 공격 대상이 될 수 없는 이유. 될 수 있으면 null (8.7.3 1단계) */
export function rangedTargetProblem(game: Game, attacker: Unit, target: Unit, baseWeapon: WeaponProfile): { ko: string; en: string } | null {
  if (!target.onField || !alive(target)) return { ko: '전장에 없어요.', en: 'Not on the battlefield.' }
  if (attacker.disengaged) return { ko: '이번 라운드에 이탈해서 원거리 공격을 할 수 없어요.', en: 'Disengaged this round: no Ranged Attack.' }
  const weapon = effectiveWeapon(game, attacker, target, baseWeapon).weapon
  if (!weaponCanTarget(weapon, target)) return { ko: '무기의 대상 특성과 맞지 않아요.', en: "Doesn't match the weapon's Target." }
  const over = targetingOverride(game, attacker, target, weapon)
  if (over && !over.ok) return over
  if (over?.ok) return modelsInRange(attacker, target, weapon, game) === 0 ? { ko: '사거리 밖이에요.', en: 'Out of range.' } : null
  const engagedEnemies = engagedWith(game, attacker)
  if (engagedEnemies.length > 0 && hasKeyword(weapon, 'BULKY')) return { ko: '중화기 무기는 교전 중에 쏠 수 없어요.', en: 'BULKY: cannot fire while Engaged.' }
  if (engagedEnemies.length > 0 && !engagedEnemies.some((e) => e.uid === target.uid))
    return { ko: '교전 중인 유닛은 자신과 교전 중인 유닛만 노릴 수 있어요.', en: 'An Engaged unit can only target units it is Engaged with.' }
  if (engagedEnemies.length === 0 && isEngaged(game, target) && !hasKeyword(weapon, 'PINPOINT'))
    return { ko: '교전 중이 아닌 유닛은 교전 중인 유닛을 노릴 수 없어요.', en: 'An unengaged unit cannot target an Engaged unit.' }
  if (modelsInRange(attacker, target, weapon) === 0) return { ko: '사거리 밖이에요.', en: 'Out of range.' }
  if (modelsInRange(attacker, target, weapon, game) === 0) return { ko: '지형에 가려 보이지 않아요 (시야 7.1).', en: 'No Line of Sight (7.1): blocked by terrain.' }
  return null
}

/** 돌격할 수 없는 이유. 할 수 있으면 null (8.7.7 1단계) */
export function chargeProblem(game: Game, unit: Unit, target: ChargeTarget): { ko: string; en: string } | null {
  const targets = chargeTargets(target)
  for (const t of targets) {
    const rule = chargeRuleProblem(game, unit, t)
    if (rule) return rule
  }
  if (targets.length > 1 && hasFlag(unit, 'dashing')) return { ko: '번개 질주의 두 번째 돌격은 적 하나에게만 해요.', en: 'Lightning Dash: the second Charge targets one Enemy Unit.' }
  if (targets.length > 1 && chargeNeed(game, unit, targets, speedOf(unit, game) + 6) > speedOf(unit, game) + 6)
    return { ko: '속도 + 6 안에 모든 대상의 교전 범위(1″)에 함께 닿는 자리가 없어요.', en: 'No spot within Speed + 6 that is within 1″ of every target.' }
  if (chargeNeed(game, unit, target, speedOf(unit, game) + 6) > speedOf(unit, game) + 6) return { ko: "속도 + 6 안에 닿는 길이 없어요 (모형은 돌아가야 해요).", en: "No path within Speed + 6 (models must go around)." }
  return null
}

/** 거리 말고 돌격을 막는 이유 (속도 없음, 이탈, 교전 중, 지상 아님 등). 없으면 null */
export function chargeRuleProblem(game: Game, unit: Unit, target: Unit): { ko: string; en: string } | null {
  // 분신 (홀로그램 분신): 돌격 행동을 할 수 없고, 적이 돌격해 교전할 수도 없다
  const decoy = (u: Unit) => u.card.abilities.some((a) => a.id === 'Decoy')
  if (decoy(unit)) return { ko: '분신: 이 유닛은 돌격 행동을 할 수 없어요.', en: 'Decoy: this unit cannot perform a Charge Action.' }
  if (decoy(target)) return { ko: '분신: 이 유닛과는 교전할 수 없어요.', en: 'Decoy: this unit cannot be Engaged.' }
  if (immobile(unit)) return { ko: '속도가 없는 유닛은 돌격할 수 없어요.', en: 'A unit with no Speed cannot Charge.' }
  if (unit.disengaged) return { ko: '이번 라운드에 이탈해서 돌격할 수 없어요.', en: 'Disengaged this round: no Charge.' }
  // 번개 질주: 두 번째 돌격은 교전 중이어도 되고, 처음 대상과는 다른 적에게
  const dashing = hasFlag(unit, 'dashing')
  if (dashing && hasFlag(unit, `dashFrom:${target.uid}`)) return { ko: '번개 질주: 처음 돌격한 적과 다른 적이어야 해요.', en: 'Lightning Dash: a different Enemy Unit.' }
  if (!dashing && isEngaged(game, unit)) return { ko: '교전 중인 유닛은 돌격할 수 없어요.', en: 'An Engaged unit cannot Charge.' }
  if (!hasTag(unit, 'Ground') || !hasTag(target, 'Ground')) return { ko: '돌격은 지상 유닛끼리만 해요.', en: 'Only Ground units charge Ground units.' }
  if (!target.onField || !alive(target)) return { ko: '전장에 없어요.', en: 'Not on the battlefield.' }
  return null
}

/** 대상 미리 보기 한 줄을 짧게: '…회피 굴림을 해요.' → '…회피 굴림', 괄호 설명·뒤 문장은 뺀다 (사용자 2026-12-23: 컴팩트하게) */
const short = (r: Rule): Rule => ({
  ko: r.ko.replace(/\s*\([^)]*\)/g, '').split(/(?<=[.요])\s/)[0].replace(/을 해요\.?$|를 해요\.?$/, '').replace(/[.]$/, ''),
  en: r.en.replace(/\s*\([^)]*\)/g, '').split(/(?<=\.)\s/)[0].replace(/\.$/, ''),
})

/**
 * 대상을 확정하기 전에 보여 줄, 이 대상이라서 달라지는 것 (피해·회피·방어). 없으면 null.
 * tag는 판의 대상 아래 짧은 꼬리표, lines는 마우스를 올리거나 처음 눌렀을 때 뜨는 이유.
 * 사용자 2026-12-23: 잠복한 궤멸충에 여진탄 피해가 1로 들어가 버그로 알았다 → 쏘기 전에 이유를 보여 준다
 */
export function targetPreview(game: Game, att: Unit, tgt: Unit, w: WeaponProfile, kind: 'ranged' | 'melee'): { tag: Rule; lines: Rule[] } | null {
  const eff = effectiveWeapon(game, att, tgt, w)
  const base = new Set(effectiveWeapon(game, att, null, w).notes.map((n) => n.ko))
  const lines: Rule[] = eff.notes.filter((n) => !base.has(n.ko))
  const tagKo: string[] = []
  const tagEn: string[] = []
  const dmg = pierceDamage(eff.weapon, tgt) ?? eff.weapon.stat.dmg
  const baseDmg = effectiveWeapon(game, att, null, w).weapon.stat.dmg
  // 피해가 바뀌었거나 대상에 따라 피해가 정해지는 능력(여진탄)이면 피해 값, 다른 능력은 이름만
  const dmgNote = (n: Rule) => /피해/.test(n.ko)
  if (dmg !== baseDmg || lines.some(dmgNote)) {
    tagKo.push(`피해 ${dmg}`)
    tagEn.push(`Dmg ${dmg}`)
  }
  // 사거리만 바꾸는 능력(연계 타격 등)은 이미 노릴 수 있으니 꼬리표에서 뺀다 (이유 줄에는 남김)
  for (const n of lines.filter((x) => !dmgNote(x) && !/사거리/.test(x.ko))) {
    tagKo.push(n.ko.split(/[:：]/)[0].trim())
    tagEn.push(n.en.split(/[:：]/)[0].trim())
  }
  const arm = armourBonus(game, tgt)
  // 방어 약화는 음수, 강화는 양수 (finish: 목표 수치 = 기본 - mod - 보너스)
  const mod = modOf(tgt, 'arm')
  if (arm.x || mod) {
    const x = arm.x + mod
    if (x) {
      tagKo.push(`방어 ${x > 0 ? '+' : ''}${x}`)
      tagEn.push(`Armour ${x > 0 ? '+' : ''}${x}`)
    }
    lines.push(...arm.why)
    if (mod < 0) lines.push({ ko: `방어 약화: 방어 ${-mod} 낮음`, en: `Armour weakened: -${-mod}` })
    if (mod > 0) lines.push({ ko: `방어 강화: 방어 +${mod}`, en: `Armour boosted: +${mod}` })
  }
  const tough = passiveTough(game, tgt)
  if (tough.x) {
    tagKo.push(`강인함 ${tough.x}`)
    tagEn.push(`TOUGH ${tough.x}`)
    lines.push(...tough.why)
  }
  if (kind === 'ranged' && guardianShield(game, tgt)) {
    tagKo.push('주사위 -1')
    tagEn.push('-1 die')
    lines.push({ ko: '수호 방패: 원거리 공격 주사위 -1', en: 'Guardian Shield: -1 Ranged Attack die' })
  }
  const passive = passiveEvade(game, att, tgt, kind)
  const engaged = kind === 'ranged' && isEngaged(game, tgt)
  if ((passive || engaged) && (parseTarget(tgt.card.stat.eva) ?? 7) < 7) {
    tagKo.push('회피')
    tagEn.push('Evade')
    lines.push(passive ? short(passive) : { ko: '교전 중: 원거리 공격에 회피 굴림', en: 'Engaged: Evades Ranged Attacks' })
  }
  if (!tagKo.length) return null
  return { tag: { ko: tagKo.join(' · '), en: tagEn.join(' · ') }, lines: lines.map(short) }
}

function rollSurge(sDie: string, rng: Rng): { die: string; value: number } | null {
  const m = /^D(\d)(?:\+(\d))?$/.exec(sDie.trim())
  if (!m) return null
  const faces = Number(m[1])
  const plus = m[2] ? Number(m[2]) : 0
  const roll = faces === 3 ? Math.ceil(d6(rng) / 2) : d6(rng)
  return { die: sDie, value: roll + plus }
}

/** [분류](X) 관통: 그 분류를 가진 대상에게 피해를 X로 취급 */
export function pierceDamage(weapon: WeaponProfile, target: Unit): number | null {
  for (const k of weapon.stat.keyword) {
    if (k.name !== 'PIERCE' || !k.suffix) continue
    const m = /^(\w+)\s*\((\d+)\)$/.exec(k.suffix.trim())
    if (m && hasTag(target, m[1])) return Number(m[2])
  }
  return null
}

/**
 * 첫 모형에 더해진 보호막 체력 (11장 SHIELDED). 보호막 가동 상태(shielded)를 잃어도 남은 체력은 없어지지 않고,
 * 첫 모형이 빠져야 없어진다 (FAQ: 체력 4 + 보호막 3 광전사의 첫 모형은 체력 7).
 * AI 평가 2026-12-23 '제라툴이 왜 터짐?': 보호막을 잃은 뒤 피해 6인 제라툴(체력 5+3)이 피해 0 공격에 제거됐다
 */
export const shieldHp = (u: Unit): number => (u.shieldGone ? 0 : (u.card.stat.shld ?? 0))

/** 피해를 모형에 나눠 준다 (8.7.4 5단계) */
export function allocateDamage(target: Unit, total: number, cap = Infinity): { removed: number; marker: number } {
  let left = total + target.damage
  let removed = 0
  // 보호막: 첫 모형 체력에 더한다 (11장 SHIELDED)
  const bonus = shieldHp(target)
  const hpOf = (i: number) => target.card.stat.hp + (i === 0 ? bonus : 0)
  while (removed < target.models.length && left >= hpOf(removed)) {
    if (removed >= cap) return { removed, marker: 0 } // 점사: 남은 피해는 버린다
    left -= hpOf(removed)
    removed++
  }
  if (removed >= cap && left > 0 && removed < target.models.length) return { removed, marker: 0 }
  return { removed, marker: removed >= target.models.length ? 0 : left }
}

type RollHead = Omit<AttackRoll, 'armTarget' | 'defDice' | 'evade' | 'evadeReason' | 'damageDice' | 'totalDamage' | 'priorMarker' | 'removed' | 'newMarker'>

function finish(game: Game, head: RollHead, target: Unit, rng: Rng, mods: AttackMods = {}): AttackRoll {
  // 방어 약화(예: 부식성 산)는 방어 수치를 올린다
  const armBase = parseTarget(target.card.stat.arm) ?? 7
  const armBonus = armourBonus(game, target)
  const armTarget = armBase >= 7 ? 7 : Math.max(2, Math.min(6, armBase - modOf(target, 'arm') - armBonus.x))
  const notes = [...(head.notes ?? []), ...armBonus.why]
  const pt = passiveTough(game, target)
  const tough = (mods.tough ?? 0) + pt.x
  notes.push(...pt.why)
  if (mods.damageCap !== undefined) head = { ...head, damagePer: Math.min(head.damagePer, mods.damageCap) }
  // 치명타 (CRITICAL HIT X): 방어 주사위 풀에서 X개를 바로 피해로
  const crit = head.weapon && !head.splitBatch ? Math.min(head.hits - head.surged, keywordNums(head.weapon, 'CRITICAL HIT')?.[0] ?? 0) : 0
  if (crit) head = { ...head, surged: head.surged + crit, critical: crit }
  // 경감 (DODGE X): 옮긴 주사위 X개를 방어 굴림으로 되돌린다
  const dodgeX = (mods.dodge ?? 0) + cardDodge(game, target)
  const dodged = dodgeX ? Math.min(dodgeX, head.surged) : 0
  if (dodged) head = { ...head, surged: head.surged - dodged }
  const defDice = Array.from({ length: head.hits - head.surged }, () => d6(rng))
  // 강인함 (TOUGH X): 실패 X개를 성공으로
  const toughIdx: number[] = []
  defDice.forEach((v, i) => {
    if (v < armTarget && toughIdx.length < tough) toughIdx.push(i)
  })
  let damageDice = head.surged + defDice.filter((v, i) => v < armTarget && !toughIdx.includes(i)).length
  let evade: AttackRoll['evade'] = null
  let evadeReason: AttackRoll['evadeReason']
  let evadeWhy: AttackRoll['evadeWhy']
  // 회피 (8.7.4 4단계): 원거리 공격에서 대상이 교전 중일 때. 근접전은 능력·키워드가 허용할 때만
  const engagedRanged = head.kind === 'ranged' && isEngaged(game, target)
  const passive =
    passiveEvade(game, getUnit(game, head.attacker), target, head.kind) ??
    (head.indirectUnseen ? { ko: '간접 사격: 대상이 시야 밖이라 회피 굴림을 해요.', en: 'INDIRECT FIRE: target is out of Line of Sight, so it may Evade.' } : null)
  if (engagedRanged || passive || (mods.evade?.allowed && head.kind !== 'impact')) {
    const anti = head.weapon ? (keywordNums(head.weapon, 'ANTI-EVADE')?.[0] ?? 0) : 0
    const base = parseTarget(target.card.stat.eva) ?? 7
    let t = mods.evade?.fixed ?? (base >= 7 ? 7 : Math.min(6, base + anti))
    const evMod = (mods.evade?.mod ?? 0) + (passive?.mod ?? 0)
    if (mods.evade?.fixed === undefined && evMod && t < 7) t = Math.max(2, t - evMod)
    const dice = Array.from({ length: damageDice }, () => d6(rng))
    evade = { target: t, dice }
    damageDice -= dice.filter((v) => v >= t).length
    const ev = target.card.stat.eva
    const head2 = (r: string) => r.split(/[:：]/)[0].trim()
    evadeWhy = engagedRanged
      ? { ko: '교전 중인 대상', en: 'Target Engaged' }
      : passive
        ? { ko: head2(passive.ko), en: head2(passive.en) }
        : mods.evade?.by
          ? { ko: `${mods.evade.by.ko} (반응)`, en: `${mods.evade.by.en} (Reaction)` }
          : { ko: '반응형 능력', en: 'Reaction' }
    evadeReason = engagedRanged
      ? {
          ko: `왜 회피할 수 있나요? 대상이 교전 중인 상태에서 원거리 공격으로 피해를 입으려 하면 회피 굴림을 해요 (8.7.4 4단계). 남은 피해 주사위마다 굴려 ${t >= 7 ? ev : `${t}+`} 이상이면 그 피해를 피해요.`,
          en: `Why Evade? A target that is Engaged and about to take damage from a Ranged Attack makes an Evade Roll (8.7.4 step 4). Roll each damage die; ${t >= 7 ? ev : `${t}+`} or more avoids it.`,
        }
      : passive
        ? { ko: `${passive.ko} 남은 피해 주사위마다 굴려 ${t}+ 이상이면 그 피해를 피해요.`, en: `${passive.en} Roll each damage die; ${t}+ avoids it.` }
        : { ko: `${mods.evade?.by ? `${mods.evade.by.ko}(반응)` : '반응형 능력'}으로 회피 굴림을 해요. 남은 피해 주사위마다 굴려 ${t}+ 이상이면 그 피해를 피해요.`, en: `A Reaction lets it make an Evade Roll. Roll each damage die; ${t}+ avoids it.` }
  } else if (head.kind === 'ranged') {
    evadeReason = { ko: '대상이 교전 중이 아니고 회피를 주는 능력도 없어 회피 굴림을 하지 않아요.', en: 'Not Engaged and no ability grants Evade, so no Evade Roll.' }
  } else {
    evadeReason = { ko: '근접전 공격과 충격은 능력이나 키워드가 허용할 때만 회피해요.', en: 'Close Combat and Impact allow Evade only through an ability or keyword.' }
  }
  const raw = damageDice * head.damagePer
  // 피해 감소는 이미 있던 피해까지 합친 최종 피해에 적용한다 (FAQ abilities-10)
  const reduced = Math.min(raw + target.damage, mods.reduce ?? 0)
  const fromNew = Math.min(raw, reduced)
  const totalDamage = raw - fromNew
  if (reduced > fromNew) target = { ...target, damage: target.damage - (reduced - fromNew) }
  const cap = head.weapon ? keywordNums(head.weapon, 'CONCENTRATED FIRE')?.[0] : undefined
  // 보이는 모형이 다 제거되면 남은 피해는 버린다 (8.7.4 5단계)
  const seeCap = head.visible ? head.visible.length : Infinity
  const { removed, marker } = allocateDamage(target, totalDamage, Math.min(cap ?? Infinity, seeCap))
  const shieldBonus = shieldHp(target)
  return {
    ...head,
    shieldBonus: shieldBonus || undefined,
    concentrated: cap,
    armTarget,
    defDice,
    evade,
    evadeReason,
    evadeWhy,
    damageDice,
    totalDamage,
    priorMarker: target.damage,
    removed,
    newMarker: marker,
    mods: Object.keys(mods).length ? mods : undefined,
    dodged: dodged || undefined,
    toughIdx: toughIdx.length ? toughIdx : undefined,
    reduced: reduced || undefined,
    notes: notes.length ? notes : undefined,
  }
}

/** 반응형 능력을 쓴 뒤 같은 주사위로 다시 계산한다 (아직 보여 주지 않은 주사위만 달라질 수 있다) */
export function rerollWith(game: Game, roll: AttackRoll, mods: AttackMods, target = roll.target): AttackRoll {
  const fresh = engineRng
  const replay = recorder(fresh, target === roll.target ? roll.stream : [])
  if (roll.spill) return rollSpillAttack(game, { ...roll, target: roll.spill.of }, roll.target, roll.spill.n, replay.rng, mods, replay.stream)
  if (roll.kind === 'impact' && roll.impact) return rollImpact(game, roll.attacker, target, roll.impact, replay.rng, mods, replay.stream)
  return rollAttack(game, roll.attacker, target, roll.baseWeapon ?? roll.weapon!, roll.kind as 'ranged' | 'melee', replay.rng, mods, replay.stream)
}

/** 이 무기로 이 공격을 하면 템플릿을 쓰는지 (8.7.6): 폭발 템플릿(타수 BT) 또는 화염 템플릿 능력 */
export function usesTemplate(attacker: Unit, baseWeapon: WeaponProfile, kind: 'ranged' | 'melee'): 'BT' | 'FT' | null {
  if (typeof baseWeapon.stat.roa === 'string' && /^BT/.test(baseWeapon.stat.roa)) return 'BT'
  if ((kind === 'ranged' && hasAbility(attacker, 'Fire it Up') && baseWeapon.id === 'Perdition Flamethrower') || (kind === 'melee' && hasAbility(attacker, 'Need A Light?') && baseWeapon.id === 'Flame Strike')) return 'FT'
  return null
}

/** 화염 템플릿을 한 번에 몇 개까지 쓰는지: 불태우자(원거리)는 현재 인구수 2면 2개, 불 필요하신가요?(근접)는 1개 */
export function flamerLimit(attacker: Unit, kind: 'ranged' | 'melee'): number {
  return kind === 'ranged' && currentSupplyOf(attacker) >= 2 ? 2 : 1
}

/** 이 공격 모형이 화염 템플릿 목표점으로 삼을 수 있는 대상 모형 (8.7.6 1단계 → 8.7.3: 그 모형의 사거리 안, 볼 수 있는 모형) */
export function flamerAims(game: Game, attacker: Unit, from: Model, target: Unit, weapon: WeaponProfile, kind: 'ranged' | 'melee'): number[] {
  if (kind !== 'ranged' || weapon.stat.rng === 'E') return target.models.map((n) => n.id)
  const max = maxRange(weapon)
  const noLos = hasKeyword(weapon, 'INDIRECT FIRE') || isEngaged(game, target)
  return target.models.filter((n) => baseDist(from, attacker.base, n, target.base) <= max + 1e-6 && (noLos || modelSees(game, attacker, from, target, n, sizeOf))).map((n) => n.id)
}

/** 화염 템플릿을 쓸 수 있는 공격 모형 (이번 묶음으로 공격하고 목표점이 하나라도 있는 모형) */
export function flamerModels(game: Game, attacker: Unit, target: Unit, weapon: WeaponProfile, kind: 'ranged' | 'melee', attackers?: Model[]): Model[] {
  const pool = attackers ?? flameAttackers(game, attacker, target, weapon, kind)
  return pool.filter((m) => flamerAims(game, attacker, m, target, weapon, kind).length > 0)
}

function flameAttackers(game: Game, attacker: Unit, target: Unit, weapon: WeaponProfile, kind: 'ranged' | 'melee'): Model[] {
  if (kind === 'melee') {
    const ids = freshMeleeIds(game, attacker, target, armedModels(attacker, weapon, attacker.models).map((m) => m.id))
    return attacker.models.filter((m) => ids.includes(m.id))
  }
  if (weapon.stat.rng === 'E') return armedModels(attacker, weapon, attacker.models)
  const max = maxRange(weapon)
  return armedModels(attacker, weapon, losModels(game, attacker, target, weapon, attacker.models.filter((m) => nearestTo(m, attacker, target) <= max + 1e-6)))
}

/** 사람이 고른 화염 템플릿 자리 중 규칙에 맞는 것만 (모형 중복 없이, 한도까지) */
function validFlames(game: Game, attacker: Unit, target: Unit, weapon: WeaponProfile, kind: 'ranged' | 'melee', flames: FlamePick[], attackers: Model[]): FlamePick[] {
  const out: FlamePick[] = []
  const k = flamerLimit(attacker, kind)
  for (const f of flames) {
    if (out.length >= k || out.some((o) => o.from === f.from)) continue
    const m = attackers.find((x) => x.id === f.from)
    if (m && flamerAims(game, attacker, m, target, weapon, kind).includes(f.aim)) out.push({ from: f.from, aim: f.aim, ...(f.skew ? { skew: Math.max(-1, Math.min(1, f.skew)) } : {}) })
  }
  return out
}

/** 자동 배치가 시험해 보는 방향 틀기 (FlamePick.skew) */
const FLAME_SKEWS = [-0.5, 0.5, -1, 1]

/**
 * 자동 배치 (AI·자리를 고르지 않았을 때): 덮는 대상 모형 수가 타수보다 많은 모형만 템플릿을 쓴다.
 * any면 (사람이 '템플릿 쓰기'를 고름) 한 기라도 덮으면 가장 많이 덮는 자리로 놓는다.
 */
export function autoFlames(game: Game, attacker: Unit, target: Unit, weapon: WeaponProfile, kind: 'ranged' | 'melee', aim?: number, attackers?: Model[], any = false): FlamePick[] {
  const perModel = typeof weapon.stat.roa === 'number' ? weapon.stat.roa : 1
  const groundOnly = weapon.stat.tgt === 'Ground'
  const k = flamerLimit(attacker, kind)
  const picks: { f: FlamePick; n: number }[] = []
  for (const m of flamerModels(game, attacker, target, weapon, kind, attackers)) {
    const allowed = flamerAims(game, attacker, m, target, weapon, kind)
    let best: { f: FlamePick; n: number } | null = null
    for (const id of aim !== undefined && allowed.includes(aim) ? [aim] : allowed) {
      const n = placeFlamer(game, attacker, m, target, groundOnly, id).cover.find((c) => c.unit.uid === target.uid)?.n ?? 0
      if (!best || n > best.n) best = { f: { from: m.id, aim: id }, n }
    }
    // 가장 많이 덮는 목표점에서 좁은 끝을 가장자리 따라 옮겨 보며 더 덮는 방향이 있으면 그쪽으로 (같으면 똑바로)
    if (best)
      for (const skew of FLAME_SKEWS) {
        const n: number = placeFlamer(game, attacker, m, target, groundOnly, best.f.aim, skew).cover.find((c) => c.unit.uid === target.uid)?.n ?? 0
        if (n > best.n) best = { f: { from: m.id, aim: best.f.aim, skew }, n }
      }
    if (best && best.n > (any ? 0 : perModel)) picks.push(best)
  }
  return picks.sort((a, b) => b.n - a.n).slice(0, k).map((p) => p.f)
}

export function rollAttack(
  game: Game,
  attackerId: string,
  targetId: string,
  baseWeapon: WeaponProfile,
  kind: 'ranged' | 'melee',
  baseRng: Rng = engineRng,
  mods: AttackMods = {},
  recorded?: number[],
): AttackRoll {
  const rec = recorded ? { rng: baseRng, stream: recorded } : recorder(baseRng)
  const rng = rec.rng
  const attacker = getUnit(game, attackerId)
  const target = getUnit(game, targetId)
  const eff = effectiveWeapon(game, attacker, target, baseWeapon)
  const weapon = eff.weapon
  // 정지 사격 (LOCKED IN X): 대상이 정지 상태면 타수 +X
  const locked = hasStatus(target, 'STATIONARY') ? (keywordNums(weapon, 'LOCKED IN')?.[0] ?? 0) : 0
  const perModel = (typeof weapon.stat.roa === 'number' ? weapon.stat.roa : 1) + locked
  // 원거리 무기 명중 약화(예: 쇠약 타액)는 명중 수치를 올린다
  const hitBase = parseTarget(weapon.stat.hit) ?? 4
  const hitMod = netMod((attacker.mods ?? []).filter((m) => m.stat === 'hit' && (kind === 'ranged' || m.weapons === 'all')))
  const hitTarget = Math.min(6, Math.max(2, hitBase - hitMod))
  let models: number
  let longRange = 0
  let burst = 0
  let visible: number[] | undefined
  let indirectUnseen = false
  let meleeIds: number[] | undefined
  /** 이번 묶음으로 공격하는 모형 (화염 템플릿을 쓸 모형은 이 중에서) */
  let attackers: Model[] = []
  if (kind === 'ranged' && weapon.stat.rng !== 'E') {
    const normal = weapon.stat.rng
    const max = maxRange(weapon)
    const inReach = attacker.models.filter((m) => nearestTo(m, attacker, target) <= max + 1e-6)
    // 보이는 모형 (8.7.4 5단계): 교전 중인 대상은 시야를 보지 않는다 (8.7.5). 간접 사격은 보이지 않는 모형도 제거 (FAQ keywords-4)
    const eye = coordinatedEye(game, attacker, target, weapon)
    const seen = eye ? coordinatedSeen(game, eye, target) : target.models.filter((n) => inReach.some((m) => modelSees(game, attacker, m, target, n, sizeOf)))
    if (hasKeyword(weapon, 'INDIRECT FIRE')) indirectUnseen = seen.length === 0
    else if (!isEngaged(game, target) && seen.length < target.models.length) visible = seen.map((n) => n.id)
    const shooters = armedModels(attacker, weapon, losModels(game, attacker, target, weapon, attacker.models.filter((m) => nearestTo(m, attacker, target) <= max + 1e-6)))
    models = shooters.length
    attackers = shooters
    longRange = shooters.filter((m) => nearestTo(m, attacker, target) > normal + 1e-6).length * perModel
    // 집중 포화 (BURST FIRE Y″ (X)): 대상이 Y″ 안이면 그 모형의 타수 +X
    const bf = keywordNums(weapon, 'BURST FIRE')
    if (bf && bf.length >= 2) burst = shooters.filter((m) => nearestTo(m, attacker, target) <= bf[0] + 1e-6).length * bf[1]
  } else {
    // 여러 적과 교전 (8.8.1 4단계): 이번 활성화에 이미 친 모형은 빼고, 남은 모형이 이 적을 친다
    meleeIds = freshMeleeIds(game, attacker, target, armedModels(attacker, baseWeapon, attacker.models).map((m) => m.id))
    if (mods.only) meleeIds = meleeIds.filter((id) => mods.only!.includes(id))
    // 근접 폭발·폭발성 돌진 (갑충탄): 능력이 근접 공격을 시킨다. 붙일 자리가 없어 교전 범위 밖이어도 무장한 모형이 그대로 친다
    if (!meleeIds.length && hasFlag(attacker, 'explode')) meleeIds = armedModels(attacker, baseWeapon, attacker.models).map((m) => m.id)
    models = meleeIds.length
    attackers = attacker.models.filter((m) => meleeIds!.includes(m.id))
  }
  if (kind === 'ranged' && weapon.stat.rng === 'E') attackers = armedModels(attacker, baseWeapon, attacker.models)
  const splitBatch = kind === 'melee' && (attacker.meleeDone?.length ?? 0) > 0
  // 템플릿 무기 (8.7.6): 폭발 템플릿은 덮인 대상 모형 수 + 타수 수정치, 화염 템플릿은 모형 대신 덮인 수
  const groundOnly = weapon.stat.tgt === 'Ground'
  let template: AttackRoll['template']
  let templateDice = 0
  const bt = typeof baseWeapon.stat.roa === 'string' ? /^BT(?:\+(\d+))?/.exec(baseWeapon.stat.roa) : null
  if (bt && models > 0) {
    const pl = placeBlast(game, target, groundOnly, mods.aim, templateAimModels(game, attacker, target, weapon, kind))
    const main = pl.cover.find((c) => c.unit.uid === target.uid)?.n ?? 0
    templateDice = main + Number(bt[1] ?? 0)
    models = 0
    template = { kind: 'BT', covered: main, shapes: [pl.shape], spill: pl.cover.filter((c) => c.unit.uid !== target.uid).map((c) => ({ uid: c.unit.uid, n: c.n })) }
  } else if (models > 0 && usesTemplate(attacker, baseWeapon, kind) === 'FT') {
    // 사람이 고른 자리(mods.flames)가 있으면 그대로, 없으면 덮는 수가 타수보다 많은 모형만 자동으로
    const plan = mods.flames ? validFlames(game, attacker, target, weapon, kind, mods.flames, attackers) : autoFlames(game, attacker, target, weapon, kind, mods.aim, attackers)
    const shapes: TemplateShape[] = []
    const spill = new Map<string, number>()
    let covered = 0
    for (const f of plan) {
      const m = attacker.models.find((x) => x.id === f.from)!
      const pl = placeFlamer(game, attacker, m, target, groundOnly, f.aim, f.skew)
      shapes.push(pl.shape)
      covered += pl.cover.find((c) => c.unit.uid === target.uid)?.n ?? 0
      for (const c of pl.cover) if (c.unit.uid !== target.uid) spill.set(c.unit.uid, (spill.get(c.unit.uid) ?? 0) + c.n)
      // 템플릿을 쓴 모형은 장거리·집중 포화 몫도 빠진다
      if (kind === 'ranged' && weapon.stat.rng !== 'E') {
        const d = nearestTo(m, attacker, target)
        if (d > (weapon.stat.rng as number) + 1e-6) longRange -= perModel
        const bf = keywordNums(weapon, 'BURST FIRE')
        if (bf && bf.length >= 2 && d <= bf[0] + 1e-6) burst -= bf[1]
      }
    }
    if (shapes.length) {
      models -= shapes.length
      templateDice = covered
      template = { kind: 'FT', covered, shapes, spill: [...spill].map(([uid, n]) => ({ uid, n })), flames: plan }
    }
  }
  // 수호 방패: 4″ 안의 아군 감시자가 있으면 원거리 공격 주사위 1개 적게
  const shield = kind === 'ranged' ? (guardianShield(game, target) ? 1 : 0) + (mods.fewerDice ?? 0) : 0
  const normalDice = Math.max(0, models * perModel - longRange + burst + templateDice - shield)
  const hitDice = Array.from({ length: normalDice + longRange }, () => d6(rng))
  // 장거리 사격은 명중 -1 (명중 수치 +1)
  const longTarget = Math.min(6, hitTarget + 1)
  const hitTargets = longRange ? hitDice.map((_, i) => (i < normalDice ? hitTarget : longTarget)) : undefined
  // 정밀 (PRECISION X): 실패한 주사위 X개를 명중으로
  const prec = splitBatch ? 0 : (keywordNums(weapon, 'PRECISION')?.[0] ?? 0)
  const precisionIdx: number[] = []
  hitDice.forEach((v, i) => {
    if (v < (hitTargets?.[i] ?? hitTarget) && precisionIdx.length < prec) precisionIdx.push(i)
  })
  const hits = hitDice.filter((v, i) => v >= (hitTargets?.[i] ?? hitTarget)).length + precisionIdx.length
  // 상성 유형이 대상 분류와 맞을 때만 상성 주사위를 굴린다
  const applies = weapon.stat.surge.some((tag) => hasTag(target, tag))
  // 템플릿은 상성 주사위를 굴리지 않고 덮인 대상 모형 수가 상성 결과 (화염 템플릿과 보통 주사위가 섞이면 보통 주사위 몫은 굴린다)
  const rolled = applies && !splitBatch && (!template || (template.kind === 'FT' && models > 0)) ? rollSurge(weapon.stat.sDie, rng) : null
  const s = applies && template ? { die: template.kind, value: template.covered + (rolled?.value ?? 0) } : rolled
  const pierce = pierceDamage(weapon, target)
  const out = finish(
    game,
    {
      kind,
      attacker: attackerId,
      target: targetId,
      weapon,
      models,
      perModel,
      hitTarget,
      hitDice,
      hitTargets,
      longRange: longRange || undefined,
      burst: burst || undefined,
      surge: s ? { ...s, applies } : null,
      hits,
      surged: applies && s ? Math.min(hits, s.value) : 0,
      damagePer: pierce ?? weapon.stat.dmg,
      pierce: pierce !== null,
      precisionIdx: precisionIdx.length ? precisionIdx : undefined,
      baseWeapon,
      template,
      ...(meleeIds ? { meleeModels: meleeIds } : {}),
      ...(splitBatch ? { splitBatch } : {}),
      lockedIn: locked ? locked * models : undefined,
      notes: eff.notes.length ? eff.notes : undefined,
      visible,
      indirectUnseen: indirectUnseen || undefined,
    },
    target,
    rng,
    mods,
  )
  return { ...out, stream: rec.stream }
}

/**
 * 전이 (8.7.6 4·5단계): 덮인 다른 유닛 하나를 따로 굴리는 공격 묶음. 덮인 모형마다 주사위 1개, 무기 명중.
 * 타수 수정치·상성 없음, 무기 키워드도 쓰지 않는다 (FAQ templates-4). 수호 방패는 따로 1개 적게 (FAQ templates-3).
 * 그 밖에는 평소 공격처럼: 방어·회피 굴림, 반응형 능력(방어 굴림 앞·피해를 받을 때)을 쓸 수 있다.
 */
export function rollSpillAttack(
  game: Game,
  parent: Pick<AttackRoll, 'attacker' | 'kind' | 'target' | 'baseWeapon' | 'weapon'>,
  uid: string,
  n: number,
  baseRng: Rng = engineRng,
  mods: AttackMods = {},
  recorded?: number[],
): AttackRoll {
  const rec = recorded ? { rng: baseRng, stream: recorded } : recorder(baseRng)
  const rng = rec.rng
  const u = getUnit(game, uid)
  const src = parent.weapon!
  const weapon: WeaponProfile = { ...src, stat: { ...src.stat, keyword: [] } }
  const shield = parent.kind === 'ranged' && guardianShield(game, u) ? 1 : 0
  const dice = Math.max(0, Math.min(n, u.models.length) - shield)
  const hitTarget = parseTarget(weapon.stat.hit) ?? 4
  const hitDice = Array.from({ length: dice }, () => d6(rng))
  const hits = hitDice.filter((v) => v >= hitTarget).length
  const out = finish(
    game,
    {
      kind: parent.kind,
      attacker: parent.attacker,
      target: uid,
      weapon,
      models: dice,
      perModel: 1,
      hitTarget,
      hitDice,
      surge: null,
      hits,
      surged: 0,
      damagePer: weapon.stat.dmg,
      pierce: false,
      baseWeapon: parent.baseWeapon,
      spill: { of: parent.target, n, shield: shield || undefined },
    },
    u,
    rng,
    mods,
  )
  return { ...out, stream: rec.stream }
}

/** 카드 능력 문장에서 충격(X) Y를 읽는다 (예: 저글링·바퀴의 파괴적인 돌진) */
export function impactOf(unit: Unit): ImpactAbility | null {
  for (const a of unit.card.abilities) {
    if (a.kind !== 'rule') continue
    const m = /IMPACT \((\d+)\) (\d)\+/.exec(a.rule.en)
    if (m && /Charge/i.test(a.rule.en)) return { name: a.name, x: Number(m[1]), y: Number(m[2]) }
  }
  return null
}

/** 충격(X) Y (11장): 돌격 성공 직후, 전투열·지원열 모형마다 X개를 굴려 Y 이상이면 방어 주사위. 상성 없음, 피해 1 */
export function rollImpact(
  game: Game,
  attackerId: string,
  targetId: string,
  impact: ImpactAbility,
  baseRng: Rng = engineRng,
  mods: AttackMods = {},
  recorded?: number[],
): AttackRoll {
  const rec = recorded ? { rng: baseRng, stream: recorded } : recorder(baseRng)
  const rng = rec.rng
  const attacker = getUnit(game, attackerId)
  const target = getUnit(game, targetId)
  // 은신한 유닛은 충격에 면역 (11장 HIDDEN)
  // 다중 대상 돌격이면 플레이어가 나눈 몫의 모형만 (8.7.7)
  const split = mods.impactSplit
  const models = impactImmune(game, target) ? 0 : split ? split.models : meleeAttackers(game, attacker, target)
  const extra = extraImpactDice(game, attacker)
  const perModel = impact.x + extra.perModel
  const flat = split?.noFlat ? 0 : extra.flat
  const hitDice = Array.from({ length: models ? models * perModel + flat : 0 }, () => d6(rng))
  // 충격 굴림 보정 (아드레날린 과부하, 무리 어미)
  const hitT = Math.max(2, impact.y - impactBonus(attacker) - cardImpactBonus(game, attacker))
  const out = finish(
    game,
    {
      kind: 'impact',
      attacker: attackerId,
      target: targetId,
      weapon: null,
      impact,
      models,
      perModel,
      hitTarget: hitT,
      hitDice,
      surge: null,
      hits: hitDice.filter((v) => v >= hitT).length,
      surged: 0,
      damagePer: 1,
      pierce: false,
    },
    target,
    rng,
    mods,
  )
  return { ...out, stream: rec.stream }
}

/**
 * 사상자 제거. 교전 중이면 8.7.5 우선순위(교전 범위 밖 → 범위 안 → 베이스 접촉).
 * 교전 중이 아니면 방어자가 고르는데, 엔진은 공격자에게서 먼 모형부터 뺀다. 전문가 무기를 든 모형은 나중에.
 */
function removeCasualties(game: Game, target: Unit, attacker: Unit, n: number, visible?: number[]): Model[] {
  const enemies = engagedWith(game, target)
  if (visible && !enemies.length) {
    // 보이는 모형만 제거한다 (8.7.4 5단계)
    const seen = new Set(visible)
    const pick = removeCasualties(game, { ...target, models: target.models.filter((m) => seen.has(m.id)) }, attacker, n)
    const gone = new Set(target.models.filter((m) => seen.has(m.id) && !pick.some((p) => p.id === m.id)).map((m) => m.id))
    return target.models.filter((m) => !gone.has(m.id))
  }
  const nearest = (m: Model, us: Unit[]) => {
    let d = Infinity
    for (const e of us) for (const a of e.models) d = Math.min(d, baseDist(m, target.base, a, e.base))
    return d
  }
  const rank = (m: Model) => {
    if (enemies.length === 0) return -nearest(m, [attacker])
    const d = nearest(m, enemies)
    if (d > ENGAGE) return -d / 100
    if (d > CONTACT) return 1
    return 2
  }
  // 전문가 무기를 든 모형은 같은 순위 안에서 맨 나중에 뺀다 (방어자가 고르는 몫)
  const carriers = new Set(Object.values(target.specialists ?? {}))
  const keep = (m: Model) => (carriers.has(m.id) ? (enemies.length ? 0.5 : 1000) : 0)
  const order = [...target.models].sort((a, b) => rank(a) + keep(a) - rank(b) - keep(b))
  if (!enemies.length) {
    const gone = new Set(order.slice(0, n).map((m) => m.id))
    return target.models.filter((m) => !gone.has(m.id))
  }
  // 2·3순위에서는 어느 적 유닛과의 교전도 끊지 않는 모형을 먼저 고른다 (8.7.5, FAQ attack-5)
  const inEr = (m: Model, e: Unit) => e.models.some((a) => baseDist(m, target.base, a, e.base) <= ENGAGE + 1e-6)
  let left = order
  for (let k = 0; k < n && left.length; k++) {
    const holds = enemies.filter((e) => left.some((m) => inEr(m, e)))
    const pick = left.find((m) => rank(m) < 1 || holds.every((e) => left.some((o) => o !== m && inEr(o, e)))) ?? left[0]
    left = left.filter((m) => m !== pick)
  }
  const stay = new Set(left.map((m) => m.id))
  return target.models.filter((m) => stay.has(m.id))
}

/**
 * 방어자가 다음에 뺄 수 있는 모형 (8.7.4 5단계, 8.7.5). gone: 이미 고른 모형.
 * 교전 중이 아니면 보이는 모형 중 아무것이나. 교전 중이면 교전 범위 밖 → 범위 안 → 베이스 접촉 순서이고,
 * 2·3순위에서는 어느 적 유닛과의 교전도 끊지 않는 모형만 (그런 모형이 하나도 없으면 그 순위 아무것이나)
 */
export function casualtyOptions(game: Game, roll: AttackRoll, gone: number[]): number[] {
  const target = getUnit(game, roll.target)
  const enemies = engagedWith(game, target)
  const left = target.models.filter((m) => !gone.includes(m.id))
  if (!enemies.length) return left.filter((m) => !roll.visible || roll.visible.includes(m.id)).map((m) => m.id)
  const near = (m: Model) => Math.min(...enemies.flatMap((e) => e.models.map((a) => baseDist(m, target.base, a, e.base))))
  const tier = (m: Model) => (near(m) > ENGAGE ? 0 : near(m) > CONTACT ? 1 : 2)
  const inEr = (m: Model, e: Unit) => e.models.some((a) => baseDist(m, target.base, a, e.base) <= ENGAGE + 1e-6)
  const holds = enemies.filter((e) => left.some((m) => inEr(m, e)))
  const ok = (m: Model) => tier(m) === 0 || holds.every((e) => left.some((o) => o !== m && inEr(o, e)))
  for (const k of [0, 1, 2]) {
    const inTier = left.filter((m) => tier(m) === k)
    const good = inTier.filter(ok)
    if (good.length) return good.map((m) => m.id)
  }
  const low = Math.min(...left.map(tier))
  return left.filter((m) => tier(m) === low).map((m) => m.id)
}

/** 방어자가 뺄 모형을 고를 여지가 있는지 (자동으로 빼도 결과가 하나뿐이면 false) */
export function casualtyChoice(game: Game, roll: AttackRoll): boolean {
  const target = game.units.find((u) => u.uid === roll.target)
  if (!target || roll.removed <= 0 || roll.removed >= target.models.length) return false
  const auto = autoCasualties(game, roll)
  const gone: number[] = []
  for (let k = 0; k < roll.removed; k++) {
    const opts = casualtyOptions(game, roll, gone)
    if (opts.length > roll.removed - k) return true
    gone.push(opts.includes(auto[k]) ? auto[k] : opts[0])
  }
  return false
}

/** 엔진이 자동으로 고르는 사상자 (공격자에게서 먼 모형부터, 교전 중이면 8.7.5 순서). 뺀 차례대로 */
export function autoCasualties(game: Game, roll: AttackRoll): number[] {
  const target = getUnit(game, roll.target)
  const stay = new Set(removeCasualties(game, target, getUnit(game, roll.attacker), roll.removed, roll.visible).map((m) => m.id))
  return target.models.filter((m) => !stay.has(m.id)).map((m) => m.id)
}

/** pick: 방어자가 고른 사상자 (모형 id). 없거나 규칙에 맞지 않으면 자동으로 고른다 */
export function applyAttack(game: Game, roll: AttackRoll, pick?: number[] | null): Game {
  const target = getUnit(game, roll.target)
  const attacker = getUnit(game, roll.attacker)
  const legal = !!pick && pick.length === roll.removed && pick.every((id, k) => casualtyOptions(game, roll, pick.slice(0, k)).includes(id))
  const models = legal ? target.models.filter((m) => !pick!.includes(m.id)) : removeCasualties(game, target, attacker, roll.removed, roll.visible)
  // 친 모형은 이번 활성화에 다시 치지 않는다 (8.8.1 4단계)
  if (roll.meleeModels?.length) game = updateUnit(game, roll.attacker, { meleeDone: [...(attacker.meleeDone ?? []), ...roll.meleeModels] })
  // 보호막은 첫 모형이 빠지거나 받은 피해가 보호막 수치를 넘으면 끝난다
  const shielded = target.shielded && roll.removed === 0 && roll.totalDamage + roll.priorMarker <= (target.card.stat.shld ?? 0)
  return updateUnit(game, roll.target, { models, damage: models.length ? roll.newMarker : 0, onField: models.length > 0, shielded, ...(roll.removed > 0 && shieldHp(target) ? { shieldGone: true as const } : {}), lastModels: models.length ? undefined : target.models })
}

/** 공격이 아닌 피해 (예: 희생): 피해 굴림 없이 바로 배분한다 */
export function applyDirectDamage(game: Game, uid: string, amount: number): { game: Game; removed: number } {
  const target = getUnit(game, uid)
  const { removed, marker } = allocateDamage(target, amount)
  const models = removeCasualties(game, target, target, removed)
  const shielded = target.shielded && removed === 0 && amount + target.damage <= (target.card.stat.shld ?? 0)
  if (amount > 0) reportDamage({ kind: 'damage', target: uid, amount, removed, supplyBefore: currentSupplyOf(target), supplyAfter: currentSupplyOf({ ...target, models }) })
  return { game: updateUnit(game, uid, { models, damage: models.length ? marker : 0, onField: models.length > 0, shielded, ...(removed > 0 && shieldHp(target) ? { shieldGone: true as const } : {}), lastModels: models.length ? undefined : target.models }), removed }
}

/** 전이 (8.7.6): 덮인 다른 유닛마다 따로 굴린다. 타수 수정치·상성 없음 */
export function resolveSpillover(game: Game, roll: AttackRoll, rng: Rng = engineRng): { game: Game; lines: { ko: string; en: string }[] } {
  return withDamageSource(roll.attacker, () => spillover(game, roll, rng))
}
function spillover(game: Game, roll: AttackRoll, rng: Rng): { game: Game; lines: { ko: string; en: string }[] } {
  let g = game
  const lines: { ko: string; en: string }[] = []
  if (!roll.template || !roll.weapon) return { game, lines }
  for (const sp of roll.template.spill) {
    const u = g.units.find((x) => x.uid === sp.uid)
    if (!u || !u.onField || !alive(u)) continue
    const r = rollSpillAttack(g, roll, sp.uid, sp.n, rng)
    g = applyAttack(g, r)
    lines.push(spillLine(g, r))
  }
  return { game: g, lines }
}

/** 전이 묶음 결과 한 줄 (전체 기록) */
export function spillLine(game: Game, r: AttackRoll): { ko: string; en: string } {
  const u = getUnit(game, r.target)
  return {
    ko: `전이 → ${u.card.name.ko}: 주사위 ${r.hitDice.length}, 명중 ${r.hits}, 피해 ${r.totalDamage}, ${r.removed}기 제거`,
    en: `Spillover → ${u.card.name.en}: ${r.hitDice.length} dice, ${r.hits} hits, ${r.totalDamage} damage, ${r.removed} removed`,
  }
}

/** 명중 X(Y) (11장): X개를 바로 방어 주사위 풀로. 피해는 Y. 상성 없음 */
export function resolveHits(game: Game, uid: string, x: number, dmg: number, evade: boolean, rng: Rng = engineRng): { game: Game; text: { ko: string; en: string } } {
  const t = getUnit(game, uid)
  if (!t.onField || !alive(t)) return { game, text: { ko: '', en: '' } }
  const armT = hitsArmTarget(game, t)
  const defDice = Array.from({ length: x }, () => d6(rng))
  let dice = defDice.filter((v) => v < armT).length
  let ev = 0
  let evDice: number[] = []
  const e = parseTarget(t.card.stat.eva) ?? 7
  evade = hitsEvade(game, t, evade)
  if (evade) {
    evDice = Array.from({ length: dice }, () => d6(rng))
    ev = evDice.filter((v) => v >= e).length
    dice -= ev
  }
  const r = applyDirectDamage(game, uid, dice * dmg)
  const roll = hitsRollText(x, dmg, armT, defDice, 0, dice + ev, e, evDice, ev)
  return {
    game: r.game,
    text: {
      ko: `${t.card.name.ko} ${roll.ko} → 피해 ${dice * dmg}, ${r.removed}기 제거`,
      en: `${t.card.name.en} ${roll.en} → ${dice * dmg} damage, ${r.removed} removed`,
    },
  }
}

/**
 * 명중 X(Y)의 굴림 요약 (기록·판 위 안내): 방어 주사위와 회피 주사위를 그대로 보여 준다.
 * 예) 명중 4(2): 방어 5+ [3 5 1 6] → 못 막음 3, 회피 6+ [2 6 1] → 회피 1
 */
export function hitsRollText(x: number, dmg: number, armT: number, defDice: number[], tough: number, unsaved: number, evT: number, evDice: number[], ev: number): { ko: string; en: string } {
  const list = (d: number[]) => `[${d.join(' ')}]`
  const def = defDice.length ? (armT >= 7 ? { ko: ` 방어 불가 ${list(defDice)}`, en: ` no save ${list(defDice)}` } : { ko: ` 방어 ${armT}+ ${list(defDice)}`, en: ` save ${armT}+ ${list(defDice)}` }) : { ko: '', en: '' }
  const tg = tough ? { ko: ` 강인함 -${tough}`, en: ` Tough -${tough}` } : { ko: '', en: '' }
  const evs = evDice.length ? { ko: `, 회피 ${evT}+ ${list(evDice)} → 회피 ${ev}`, en: `, evade ${evT}+ ${list(evDice)} → ${ev} evaded` } : { ko: '', en: '' }
  return {
    ko: `명중 ${x}(${dmg}):${def.ko}${tg.ko} → 못 막음 ${unsaved}${evs.ko}`,
    en: `HITS ${x} (${dmg}):${def.en}${tg.en} → ${unsaved} unsaved${evs.en}`,
  }
}

/** 명중 X(Y)의 방어 굴림 목표 (7이면 못 막는다) */
export function hitsArmTarget(game: Game, t: Unit): number {
  const arm = parseTarget(t.card.stat.arm) ?? 7
  return arm >= 7 ? 7 : Math.max(2, Math.min(6, arm - modOf(t, 'arm') - armourBonus(game, t).x))
}

/** 명중 X(Y)에 회피 굴림을 하는지: 효과가 허락하거나, 전투 방패·민첩함이면 적 특수 능력의 피해에 늘 (효과를 낸 유닛이 아군이면 아님) */
export function hitsEvade(game: Game, t: Unit, evade: boolean, src: string | null = currentDamageSource()): boolean {
  if (evade || !(hasFlag(t, 'Combat Shield') || hasAbility(t, 'Nimble'))) return evade
  const from = src ? game.units.find((u) => u.uid === src) : undefined
  return !from || from.side !== t.side
}

/**
 * 능력·카드·토큰의 명중 X(Y)를 기록과 함께 준다. 명령을 처리하는 중이면(game.deferHits) 바로 굴리지 않고 쌓아 둔다:
 * 흐름이 방어 굴림 전·피해 배분 전 반응을 물은 뒤 굴린다 (flow.ts drainHits)
 */
export function hitsLogged(game: Game, uid: string, x: number, dmg: number, evade: boolean, label: Rule, side: Side | null): Game {
  if (game.deferHits) return { ...game, pendingHits: [...(game.pendingHits ?? []), { uid, x, dmg, evade, src: currentDamageSource(), phase: game.phase, label, side }] }
  const r = resolveHits(game, uid, x, dmg, evade)
  return r.text.ko ? addLog(r.game, side, `${label.ko}: ${r.text.ko}`, `${label.en}: ${r.text.en}`) : r.game
}

/** 능력·토큰의 공격 아닌 피해 (방어 굴림 없음). deferHits면 쌓아 두고 피해 배분 전 반응을 묻는다 */
export function damageLogged(game: Game, uid: string, amount: number, label: Rule, side: Side | null, extra?: Pick<PendingHit, 'uninfest'>): Game {
  if (game.deferHits) return { ...game, pendingHits: [...(game.pendingHits ?? []), { uid, dmg: amount, src: currentDamageSource(), phase: game.phase, label, side, ...extra }] }
  const t = getUnit(game, uid)
  if (!t.onField || !alive(t)) return game
  // 전투 방패·날렵함: 적 특수 능력 피해에도 회피 굴림 (FAQ abilities-21)
  const ev = abilityEvade(game, uid, amount, side)
  const r = applyDirectDamage(game, uid, ev.x)
  const note = ev.dice.length ? { ko: ` (회피 ${ev.dice.join(' ')} → ${ev.ev})`, en: ` (evade ${ev.dice.join(' ')} → ${ev.ev})` } : { ko: '', en: '' }
  return addLog(r.game, side, `${label.ko}: ${t.card.name.ko} 피해 ${ev.x}${note.ko}, ${r.removed}기 제거`, `${label.en}: ${t.card.name.en} ${ev.x} damage${note.en}, ${r.removed} removed`)
}

/** 돌격 굴림 (8.7.7 2~3단계): 속도 + D6. 성공하면 배치까지 계산해 둔다 */
export function rollCharge(game: Game, unitId: string, targetId: string | string[], rng: Rng = engineRng): ChargeRoll {
  const unit = getUnit(game, unitId)
  const ids = Array.isArray(targetId) ? targetId : [targetId]
  const target = ids.length > 1 ? ids.map((t) => getUnit(game, t)) : getUnit(game, ids[0])
  const first = d6(rng)
  // 대사촉진: 2D6 중 높은 값, 도약: 돌격 거리 +2
  // 돌격 (광전사·법무관 경비대, 발동형 능력 PE 1): 쓴 경우에만 2D6 중 높은 값
  const charger = hasFlag(unit, 'Charge')
  const extraDie = hasFlag(unit, 'Metabolic Boost') || charger ? d6(rng) : undefined
  const die = Math.max(first, extraDie ?? 0)
  const bonus = hasFlag(unit, 'Leap') ? 2 : 0
  const spd = speedOf(unit, game)
  const distance = spd + die + bonus
  const need = chargeNeed(game, unit, target, spd + 6 + bonus)
  const aimed = distance + 1e-6 >= need ? chargePlacementAimed(game, unit, target, distance) : null
  const models = aimed?.models ?? null
  const notes = [
    ...(extraDie !== undefined ? [charger && !hasFlag(unit, 'Metabolic Boost') ? { ko: `돌격 (능력): 2D6 (${first}, ${extraDie}) 중 높은 값`, en: `Charge: higher of 2D6 (${first}, ${extraDie})` } : { ko: `대사촉진: 2D6 (${first}, ${extraDie}) 중 높은 값`, en: `Metabolic Boost: higher of 2D6 (${first}, ${extraDie})` }] : []),
    ...(bonus ? [{ ko: '도약: 돌격 거리 +2', en: 'Leap: +2 Charge Distance' }] : []),
  ]
  return { unit: unitId, target: ids[0], ...(ids.length > 1 ? { targets: ids } : {}), die: first, distance, need, success: !!models, models, ...(aimed?.aim ? { aim: aimed.aim } : {}), ...(models && aimed ? { route: aimed.pose.route() } : {}), extraDie, bonus: bonus || undefined, notes: notes.length ? notes : undefined }
}

/** 돌격 전에 보는 성공 가능성: 필요한 거리, 주사위 몇 이상이어야 하는지, 확률 (8.7.7) */
export interface ChargeOdds {
  /** 교전 범위까지 대표 모형이 가야 하는 거리 (돌아가는 길 포함). 길이 없으면 Infinity */
  need: number
  speed: number
  /** 도약 같은 고정 보너스 */
  bonus: number
  /** 굴리는 주사위 수 (대사촉진·돌격 능력이면 2개 중 높은 값) */
  dice: 1 | 2
  /** 이 눈 이상이 나와야 성공. 1이면 무조건 성공, 7이면 불가능 */
  face: number
  /** 성공 확률 0~1 */
  p: number
  /** 가장 짧은 길로 갔을 때 대표 모형이 지나는 길 (우회로) */
  route: { x: number; y: number }[]
  /** 끝 자리에서 대표 모형 방향 (타원형) */
  endRot?: number
}

/**
 * upTo: 주사위 눈을 몇까지 따져 볼지. 6을 넘기면 돌격 거리를 늘리는 능력(케리건 도약 등)을 생각해 볼 수 있게 더 먼 적까지 본다.
 * 그 안에 닿지 않으면 face = upTo + 1
 */
export function chargeOdds(game: Game, unit: Unit, target: ChargeTarget, upTo = 6): ChargeOdds {
  const speed = speedOf(unit, game)
  const bonus = hasFlag(unit, 'Leap') ? 2 : 0
  const dice: 1 | 2 = hasFlag(unit, 'Metabolic Boost') || hasFlag(unit, 'Charge') ? 2 : 1
  // 굴림과 같은 범위(속도 + 6)로 먼저 잰다: 더 넓게 찾으면 미끄러져 붙는 자리가 달라져 필요 거리가 조금 길게 나올 수 있다
  const near = chargeShortest(game, unit, target, speed + 6 + bonus)
  const best = near || upTo <= 6 ? near : chargeShortest(game, unit, target, speed + upTo + bonus)
  const need = best ? best.cost : Infinity
  const face = Number.isFinite(need) ? Math.min(upTo + 1, Math.max(1, Math.ceil(need - speed - bonus - 1e-6))) : upTo + 1
  const one = Math.max(0, (7 - face) / 6)
  return { need, speed, bonus, dice, face, p: dice === 2 ? 1 - (1 - one) ** 2 : one, route: best ? best.route() : [], endRot: best?.lead.rot }
}

/** 돌격 거리 굴림 뒤 반응 (중력 가속기 +1, 기낭 갑피 주사위 하나 더) */
export function adjustCharge(game: Game, roll: ChargeRoll, change: { bonus?: number; extraDie?: number; note?: { ko: string; en: string } }): ChargeRoll {
  const unit = getUnit(game, roll.unit)
  const target = roll.targets ? roll.targets.map((t) => getUnit(game, t)) : getUnit(game, roll.target)
  const bonus = (roll.bonus ?? 0) + (change.bonus ?? 0)
  const extraDie = change.extraDie ?? roll.extraDie
  const die = Math.max(roll.die, extraDie ?? 0)
  const distance = speedOf(unit, game) + die + bonus
  const need = chargeNeed(game, unit, target, speedOf(unit, game) + 6 + bonus)
  const aimed = distance + 1e-6 >= need ? chargePlacementAimed(game, unit, target, distance) : null
  const models = aimed?.models ?? null
  return { ...roll, bonus: bonus || undefined, extraDie, distance, need, success: !!models, models, aim: aimed?.aim, route: models && aimed ? aimed.pose.route() : undefined, notes: [...(roll.notes ?? []), ...(change.note ? [change.note] : [])] }
}

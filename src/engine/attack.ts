/** 원거리 공격·돌격·근접전 공격 (기본 규칙서 8.7.3~8.7.7, 8.8.1, 11장 충격·관통) */
import type { WeaponProfile } from '../types'
import { parseTarget } from '../roster/combatCalc'
import {
  CONTACT,
  ENGAGE,
  alive,
  baseDist,
  chargeNeed,
  chargePlacement,
  engagedWith,
  hasTag,
  isEngaged,
  meleeAttackers,
  speedOf,
} from './geometry'
import { d6, getUnit, updateUnit, weaponCanTarget } from './game'
import type { AttackRoll, ChargeRoll, Game, ImpactAbility, Model, Rng, Unit } from './types'

/** 사거리 안에 대상 모형이 하나라도 있는 공격 모형 수 (8.7.3 1단계) */
export function modelsInRange(attacker: Unit, target: Unit, weapon: WeaponProfile): number {
  const rng = weapon.stat.rng
  if (rng === 'E') return 0
  return attacker.models.filter((m) => target.models.some((n) => baseDist(m, attacker.base, n, target.base) <= rng + 1e-6)).length
}

/** 원거리 공격 대상이 될 수 없는 이유. 될 수 있으면 null (8.7.3 1단계) */
export function rangedTargetProblem(game: Game, attacker: Unit, target: Unit, weapon: WeaponProfile): { ko: string; en: string } | null {
  if (!target.onField || !alive(target)) return { ko: '전장에 없어요.', en: 'Not on the battlefield.' }
  if (attacker.disengaged) return { ko: '이번 라운드에 이탈해서 원거리 공격을 할 수 없어요.', en: 'Disengaged this round: no Ranged Attack.' }
  if (!weaponCanTarget(weapon, target)) return { ko: '무기의 대상 특성과 맞지 않아요.', en: "Doesn't match the weapon's Target." }
  const engagedEnemies = engagedWith(game, attacker)
  if (engagedEnemies.length > 0 && !engagedEnemies.some((e) => e.uid === target.uid))
    return { ko: '교전 중인 유닛은 자신과 교전 중인 유닛만 노릴 수 있어요.', en: 'An Engaged unit can only target units it is Engaged with.' }
  if (engagedEnemies.length === 0 && isEngaged(game, target))
    return { ko: '교전 중이 아닌 유닛은 교전 중인 유닛을 노릴 수 없어요.', en: 'An unengaged unit cannot target an Engaged unit.' }
  if (modelsInRange(attacker, target, weapon) === 0) return { ko: '사거리 밖이에요.', en: 'Out of range.' }
  return null
}

/** 돌격할 수 없는 이유. 할 수 있으면 null (8.7.7 1단계) */
export function chargeProblem(game: Game, unit: Unit, target: Unit): { ko: string; en: string } | null {
  if (unit.disengaged) return { ko: '이번 라운드에 이탈해서 돌격할 수 없어요.', en: 'Disengaged this round: no Charge.' }
  if (isEngaged(game, unit)) return { ko: '교전 중인 유닛은 돌격할 수 없어요.', en: 'An Engaged unit cannot Charge.' }
  if (!hasTag(unit, 'Ground') || !hasTag(target, 'Ground')) return { ko: '돌격은 지상 유닛끼리만 해요.', en: 'Only Ground units charge Ground units.' }
  if (!target.onField || !alive(target)) return { ko: '전장에 없어요.', en: 'Not on the battlefield.' }
  if (chargeNeed(game, unit, target, speedOf(unit) + 6) > speedOf(unit) + 6) return { ko: "속도 + 6 안에 닿는 길이 없어요 (모형은 돌아가야 해요).", en: "No path within Speed + 6 (models must go around)." }
  return null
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

/** 피해를 모형에 나눠 준다 (8.7.4 5단계) */
export function allocateDamage(target: Unit, total: number): { removed: number; marker: number } {
  let left = total + target.damage
  let removed = 0
  while (removed < target.models.length && left >= target.card.stat.hp) {
    left -= target.card.stat.hp
    removed++
  }
  return { removed, marker: removed >= target.models.length ? 0 : left }
}

type RollHead = Omit<AttackRoll, 'armTarget' | 'defDice' | 'evade' | 'evadeReason' | 'damageDice' | 'totalDamage' | 'priorMarker' | 'removed' | 'newMarker'>

function finish(game: Game, head: RollHead, target: Unit, rng: Rng): AttackRoll {
  const armTarget = parseTarget(target.card.stat.arm) ?? 7
  const defDice = Array.from({ length: head.hits - head.surged }, () => d6(rng))
  let damageDice = head.surged + defDice.filter((v) => v < armTarget).length
  let evade: AttackRoll['evade'] = null
  let evadeReason: AttackRoll['evadeReason']
  // 회피 (8.7.4 4단계): 원거리 공격에서 대상이 교전 중일 때. 근접전은 능력·키워드가 허용할 때만
  if (head.kind === 'ranged' && isEngaged(game, target)) {
    const t = parseTarget(target.card.stat.eva) ?? 7
    const dice = Array.from({ length: damageDice }, () => d6(rng))
    evade = { target: t, dice }
    damageDice -= dice.filter((v) => v >= t).length
    evadeReason = {
      ko: `왜 회피할 수 있나요? 대상이 교전 중인 상태에서 원거리 공격으로 피해를 입으려 하면 회피 굴림을 해요 (8.7.4 4단계). 남은 피해 주사위마다 굴려 ${target.card.stat.eva} 이상이면 그 피해를 피해요.`,
      en: `Why Evade? A target that is Engaged and about to take damage from a Ranged Attack makes an Evade Roll (8.7.4 step 4). Roll each damage die; ${target.card.stat.eva} or more avoids it.`,
    }
  } else if (head.kind === 'ranged') {
    evadeReason = { ko: '대상이 교전 중이 아니고 회피를 주는 능력도 없어 회피 굴림을 하지 않아요.', en: 'Not Engaged and no ability grants Evade, so no Evade Roll.' }
  } else {
    evadeReason = { ko: '근접전 공격과 충격은 능력이나 키워드가 허용할 때만 회피해요.', en: 'Close Combat and Impact allow Evade only through an ability or keyword.' }
  }
  const totalDamage = damageDice * head.damagePer
  const { removed, marker } = allocateDamage(target, totalDamage)
  return { ...head, armTarget, defDice, evade, evadeReason, damageDice, totalDamage, priorMarker: target.damage, removed, newMarker: marker }
}

export function rollAttack(game: Game, attackerId: string, targetId: string, weapon: WeaponProfile, kind: 'ranged' | 'melee', rng: Rng = Math.random): AttackRoll {
  const attacker = getUnit(game, attackerId)
  const target = getUnit(game, targetId)
  const models = kind === 'ranged' ? modelsInRange(attacker, target, weapon) : meleeAttackers(game, attacker, target)
  const perModel = typeof weapon.stat.roa === 'number' ? weapon.stat.roa : 1
  const hitTarget = parseTarget(weapon.stat.hit) ?? 4
  const hitDice = Array.from({ length: models * perModel }, () => d6(rng))
  const hits = hitDice.filter((v) => v >= hitTarget).length
  // 상성 유형이 대상 분류와 맞을 때만 상성 주사위를 굴린다
  const applies = weapon.stat.surge.some((tag) => hasTag(target, tag))
  const s = applies ? rollSurge(weapon.stat.sDie, rng) : null
  const pierce = pierceDamage(weapon, target)
  return finish(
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
      surge: s ? { ...s, applies } : null,
      hits,
      surged: applies && s ? Math.min(hits, s.value) : 0,
      damagePer: pierce ?? weapon.stat.dmg,
      pierce: pierce !== null,
    },
    target,
    rng,
  )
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
export function rollImpact(game: Game, attackerId: string, targetId: string, impact: ImpactAbility, rng: Rng = Math.random): AttackRoll {
  const attacker = getUnit(game, attackerId)
  const target = getUnit(game, targetId)
  const models = meleeAttackers(game, attacker, target)
  const hitDice = Array.from({ length: models * impact.x }, () => d6(rng))
  return finish(
    game,
    {
      kind: 'impact',
      attacker: attackerId,
      target: targetId,
      weapon: null,
      impact,
      models,
      perModel: impact.x,
      hitTarget: impact.y,
      hitDice,
      surge: null,
      hits: hitDice.filter((v) => v >= impact.y).length,
      surged: 0,
      damagePer: 1,
      pierce: false,
    },
    target,
    rng,
  )
}

/**
 * 사상자 제거. 교전 중이면 8.7.5 우선순위(교전 범위 밖 → 범위 안 → 베이스 접촉).
 * 교전 중이 아니면 방어자가 고르는데, 엔진은 공격자에게서 먼 모형부터 뺀다.
 */
function removeCasualties(game: Game, target: Unit, attacker: Unit, n: number): Model[] {
  const enemies = engagedWith(game, target)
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
  const order = [...target.models].sort((a, b) => rank(a) - rank(b))
  const gone = new Set(order.slice(0, n).map((m) => m.id))
  return target.models.filter((m) => !gone.has(m.id))
}

export function applyAttack(game: Game, roll: AttackRoll): Game {
  const target = getUnit(game, roll.target)
  const attacker = getUnit(game, roll.attacker)
  const models = removeCasualties(game, target, attacker, roll.removed)
  return updateUnit(game, roll.target, { models, damage: models.length ? roll.newMarker : 0, onField: models.length > 0 })
}

/** 돌격 굴림 (8.7.7 2~3단계): 속도 + D6. 성공하면 배치까지 계산해 둔다 */
export function rollCharge(game: Game, unitId: string, targetId: string, rng: Rng = Math.random): ChargeRoll {
  const unit = getUnit(game, unitId)
  const target = getUnit(game, targetId)
  const die = d6(rng)
  const distance = speedOf(unit) + die
  const need = chargeNeed(game, unit, target, speedOf(unit) + 6)
  const models = distance + 1e-6 >= need ? chargePlacement(game, unit, target, distance) : null
  return { unit: unitId, target: targetId, die, distance, need, success: !!models, models }
}

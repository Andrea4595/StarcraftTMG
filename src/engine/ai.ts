/**
 * 아주 단순한 자동 상대. 튜토리얼과 시뮬레이터에서 한쪽을 맡긴다.
 * 근접 유닛은 들이받고, 원거리 유닛은 쏜다. 규칙을 보여 주는 용도라 전술은 신경 쓰지 않는다.
 */
import type { WeaponProfile } from '../types'
import { alive, chargeNeed, checkPlacement, clampMove, entryEdgeY, formation, isEngaged, engagedWith, speedOf, translate, unitDist } from './geometry'
import { checkDeploy, eligibleUnits, weaponsFor } from './game'
import { chargeProblem, modelsInRange, rangedTargetProblem } from './attack'
import type { Game, Model, Side, Unit } from './types'

export type AiPlan =
  | { kind: 'deploy'; unit: string; models: Model[] }
  | { kind: 'move'; unit: string; models: Model[] }
  | { kind: 'hold'; unit: string }
  | { kind: 'shoot'; unit: string; target: string; weapon: WeaponProfile }
  | { kind: 'charge'; unit: string; target: string }
  | { kind: 'melee'; unit: string; target: string; weapon: WeaponProfile }
  | { kind: 'pass' }

const enemiesOf = (game: Game, side: Side) => game.units.filter((e) => e.side !== side && e.onField && alive(e))

function towards(game: Game, unit: Unit, target: { x: number; y: number }, max: number): Model[] | null {
  const lead = unit.models[0]
  const d = Math.hypot(target.x - lead.x, target.y - lead.y)
  if (d < 0.01) return null
  for (let s = Math.min(max, d); s > 0.2; s -= 0.25) {
    const { dx, dy } = clampMove(unit, lead.x + ((target.x - lead.x) / d) * s, lead.y + ((target.y - lead.y) / d) * s, max)
    const models = translate(unit, dx, dy)
    if (checkPlacement(game, unit, models).ok) return models
  }
  return null
}

/**
 * 이번 차례에 할 일. 할 만한 행동이 있는 유닛부터 고르고, 이동·공세 단계에서 어느 유닛도
 * 할 일이 없으면(위치 사수뿐이면) 하나씩 위치 사수하지 않고 바로 패스해서 다음 단계 선공 마커를 가져간다 (8.2.1).
 * 전투 단계는 교전 중인 유닛이 남아 있으면 패스할 수 없다.
 */
export function aiPlan(game: Game, side: Side): AiPlan {
  const units = eligibleUnits(game, side)
  if (units.length === 0) return { kind: 'pass' }
  // 근접 유닛(원거리 무기가 없는 유닛)을 먼저 움직인다
  const ordered = [...units].sort((a, b) => weaponsFor(a, 'Assault').length - weaponsFor(b, 'Assault').length)
  for (const unit of ordered) {
    const plan = unitPlan(game, side, unit)
    if (plan.kind !== 'hold') return plan
  }
  if (game.phase === 'combat') return { kind: 'hold', unit: ordered[0].uid }
  return { kind: 'pass' }
}

function unitPlan(game: Game, side: Side, unit: Unit): AiPlan {
  const enemies = enemiesOf(game, side)

  if (game.phase === 'movement') {
    if (!unit.onField) {
      const { w, h } = game.config.board
      const xs = enemies.length ? enemies.flatMap((u) => u.models.map((m) => m.x)) : game.config.markers.map((m) => m.x)
      const cx = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : w / 2
      const edge = entryEdgeY(game, side)
      const dir = side === 'A' ? -1 : 1
      for (const dx of [0, 1.5, -1.5, 3, -3, 5, -5, 7, -7, 9, -9]) {
        for (const depth of [speedOf(unit), speedOf(unit) - 0.5, speedOf(unit) - 1, speedOf(unit) - 1.5]) {
          const y = edge + dir * (depth - unit.r)
          const x = Math.min(w - 2, Math.max(2, cx + dx))
          const models = formation(unit, x, y, game.config.board)
          if (y < 0 || y > h) continue
          if (checkDeploy(game, unit, models).ok) return { kind: 'deploy', unit: unit.uid, models }
        }
      }
      return { kind: 'hold', unit: unit.uid }
    }
    if (isEngaged(game, unit)) return { kind: 'hold', unit: unit.uid }
    const target = enemies.sort((a, b) => unitDist(unit, a) - unitDist(unit, b))[0] ?? game.config.markers[0]
    const goal = 'models' in target ? target.models[0] : target
    const models = towards(game, unit, goal, speedOf(unit))
    return models ? { kind: 'move', unit: unit.uid, models } : { kind: 'hold', unit: unit.uid }
  }

  if (game.phase === 'assault') {
    const weapon = weaponsFor(unit, 'Assault')[0]
    if (weapon) {
      const targets = enemies.filter((e) => !rangedTargetProblem(game, unit, e, weapon)).sort((a, b) => modelsInRange(unit, b, weapon) - modelsInRange(unit, a, weapon))
      if (targets.length) return { kind: 'shoot', unit: unit.uid, target: targets[0].uid, weapon }
    }
    const chargeable = enemies.filter((e) => !chargeProblem(game, unit, e)).sort((a, b) => chargeNeed(game, unit, a, speedOf(unit) + 6) - chargeNeed(game, unit, b, speedOf(unit) + 6))
    if (chargeable.length && chargeNeed(game, unit, chargeable[0], speedOf(unit) + 6) <= speedOf(unit) + 4) return { kind: 'charge', unit: unit.uid, target: chargeable[0].uid }
    if (isEngaged(game, unit) || !enemies.length) return { kind: 'hold', unit: unit.uid }
    const nearest = [...enemies].sort((a, b) => unitDist(unit, a) - unitDist(unit, b))[0]
    const models = towards(game, unit, nearest.models[0], speedOf(unit))
    return models ? { kind: 'move', unit: unit.uid, models } : { kind: 'hold', unit: unit.uid }
  }

  if (game.phase === 'combat') {
    const foe = engagedWith(game, unit)[0]
    const weapon = weaponsFor(unit, 'Combat')[0]
    if (foe && weapon) return { kind: 'melee', unit: unit.uid, target: foe.uid, weapon }
    return { kind: 'hold', unit: unit.uid }
  }
  return { kind: 'pass' }
}

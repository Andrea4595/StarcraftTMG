/**
 * 돌격 끝 자리 고르기 (기본 규칙서 8.7.7 3~4단계, 8.9.1).
 * 대표 모형은 돌격 굴림 거리 안에서 실제 경로로 갈 수 있는 적법한 자리 어디에나 놓을 수 있다.
 * 규칙이 정한 것은 "대상과 베이스 접촉 (불가능하면 가능한 한 가깝게)"뿐이고 어느 쪽으로 붙을지는 플레이어가 고른다.
 * 그래서 굴림이 길게 나오면 대상 옆을 돌아 마커 쪽으로 붙어 마커를 경합할 수 있다.
 * 자동 배치(AI·사람 기본값)는 마커 경합이 더 나아지는 자리가 있으면 그쪽으로, 아니면 가장 가깝게 닿는 자리로 간다.
 */
import { chargePoses, chargeTargets, type ChargePose, type ChargeTarget } from './charge'
import { closeIn } from './geometry'
import { CONTROL_RANGE, MARKER_BASE, resolveMarkers } from './game'
import { markerLive } from './missions'
import { baseDist } from './shape'
import type { Game, Model, Unit } from './types'

const CONTACT_GAP = 0.03

/** 규칙상 대표 모형이 끝날 수 있는 자리들: 베이스 접촉이 되면 접촉 자리만, 아니면 가장 가까운 거리의 자리만 (8.7.7 4단계) */
export function chargeLeadPool(game: Game, unit: Unit, target: ChargeTarget, distance: number): ChargePose[] {
  const poses = chargePoses(game, unit, target, distance)
  if (!poses.length) return []
  const best = poses[0].gap
  return best <= CONTACT_GAP ? poses.filter((p) => p.gap <= CONTACT_GAP) : poses.filter((p) => p.gap <= best + 0.05)
}

export interface AimedCharge {
  models: Model[]
  pose: ChargePose
  /** 가장 가까운 자리 대신 이 자리를 고른 까닭이 된 마커 번호들 (경합하게 된 마커). 가장 가까운 자리면 없음 */
  aim?: number[]
  /** 가장 짧게 닿는 자리의 배치 (비교용) */
  nearest?: Model[]
}

/**
 * 이 배치로 마커가 얼마나 나아지는지: 이 유닛이 경합하는 마커마다 점수, 점령이 내 쪽으로 넘어오면 더.
 * 비활성·운반 중인 마커는 뺀다.
 */
function markerValue(game: Game, unit: Unit, models: Model[]): { value: number; markers: number[] } {
  const g: Game = { ...game, units: game.units.map((u) => (u.uid === unit.uid ? { ...u, models } : u)) }
  let value = 0
  const markers: number[] = []
  for (const r of resolveMarkers(g)) {
    if (!markerLive(game, r.n)) continue
    if (!r.contest.some((c) => c.unit.uid === unit.uid)) continue
    markers.push(r.n)
    const held = game.markerControl[r.n] ?? null
    // 빼앗거나 처음 잡으면 가장 크게, 상대 점령을 막기만 해도(동률) 그다음, 이미 내 것인 마커를 지키는 건 조금
    if (r.after === unit.side && held !== unit.side) value += 4
    else if (held !== unit.side) value += r.totals[unit.side] >= r.totals[unit.side === 'A' ? 'B' : 'A'] ? 2 : 1
    else value += 1
  }
  return { value, markers }
}

/** 마커에서 이 정도 안쪽에 대표 모형이 끝나야 유닛이 마커를 경합할 수 있다 (나머지 모형은 대표 모형의 대형 거리 안) */
const reach = (unit: Unit) => CONTROL_RANGE + 3 + 2 * Math.max(unit.base.a, unit.base.b) + 0.5

/**
 * 돌격 성공 뒤 자동 배치 (8.7.7 4단계). 마커 경합이 더 나아지는 적법한 자리가 있으면 그 자리로 (돌아 들어가기),
 * 없으면 규칙 우선순위 그대로 가장 짧게 닿는 자리. 자리가 없으면 null.
 */
const aimCache = new WeakMap<Game, Map<string, AimedCharge | null>>()

export function chargePlacementAimed(game: Game, unit: Unit, target: ChargeTarget, distance: number): AimedCharge | null {
  const targets = chargeTargets(target)
  const key = `${unit.uid}>${targets.map((t) => t.uid).join('+')}@${distance}`
  let byGame = aimCache.get(game)
  if (!byGame) aimCache.set(game, (byGame = new Map()))
  if (byGame.has(key)) return byGame.get(key)!
  const out = aimed(game, unit, targets, distance)
  byGame.set(key, out)
  return out
}

function aimed(game: Game, unit: Unit, targets: Unit[], distance: number): AimedCharge | null {
  const target = targets.length > 1 ? targets : targets[0]
  const pool = chargeLeadPool(game, unit, target, distance)
  if (!pool.length) return null
  const place = (p: ChargePose) => closeIn(game, unit, p.lead, targets, [], 'charge')
  const first = place(pool[0])
  // 공중은 마커를 경합하지 못한다 (돌격도 못 하지만 안전하게)
  const markers = game.config.markers.filter((mk) => markerLive(game, mk.n))
  if (!markers.length) return first ? { models: first, pose: pool[0], nearest: first } : null
  const base = first ? markerValue(game, unit, first).value : -Infinity
  // 마커 가까이 끝나는 자리만, 0.5″ 칸마다 하나씩 (같은 칸이면 덜 움직인 자리)
  const near = (p: ChargePose) => Math.min(...markers.map((mk) => baseDist(p.lead, unit.base, { x: mk.x, y: mk.y }, MARKER_BASE)))
  const cells = new Map<string, { p: ChargePose; d: number }>()
  for (const p of pool) {
    const d = near(p)
    if (d > reach(unit)) continue
    const k = `${Math.round(p.lead.x * 2)},${Math.round(p.lead.y * 2)}`
    const c = cells.get(k)
    if (!c || p.cost < c.p.cost) cells.set(k, { p, d })
  }
  const cands = [...cells.values()].sort((a, b) => a.d - b.d || a.p.cost - b.p.cost).slice(0, 20)
  let best: AimedCharge | null = first ? { models: first, pose: pool[0], nearest: first } : null
  let bestValue = base
  let bestCost = pool[0].cost
  for (const { p } of cands) {
    const models = place(p)
    if (!models) continue
    const mv = markerValue(game, unit, models)
    // 마커가 더 나아질 때만 가장 가까운 자리를 버린다. 같으면 덜 움직인 자리
    if (mv.value > bestValue || (best && best.aim && mv.value === bestValue && p.cost < bestCost)) {
      best = { models, pose: p, aim: mv.markers, ...(first ? { nearest: first } : {}) }
      bestValue = mv.value
      bestCost = p.cost
    }
  }
  return best
}

/** 사람이 돌격 자리를 고칠 때 보여 줄, 대표 모형 중심이 끝날 수 있는 자리들 (step″ 칸마다 하나) */
export function chargeLeadSpots(before: Game, uid: string, target: string | string[], distance: number, step = 0.35): { x: number; y: number }[] {
  const unit = before.units.find((u) => u.uid === uid)
  if (!unit) return []
  const targets = (Array.isArray(target) ? target : [target]).map((t) => before.units.find((u) => u.uid === t)).filter((u): u is Unit => !!u)
  if (!targets.length) return []
  const seen = new Set<string>()
  const out: { x: number; y: number }[] = []
  for (const p of chargeLeadPool(before, unit, targets, distance)) {
    const k = `${Math.round(p.lead.x / step)},${Math.round(p.lead.y / step)}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push({ x: p.lead.x, y: p.lead.y })
  }
  return out
}

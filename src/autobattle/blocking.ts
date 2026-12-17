/**
 * 차단 기여 (사용자와 정함, 2026-12-17): 역장·자동 포탑 같은 막는 것이 적이 하려던 행동을 실제로 막았으면
 * 막은 쪽 점수로 친다. 반사실로 잰다: 막는 것을 판에서 치운 상태(g')에서는 되는데, 지금(g)은 안 되는 행동.
 * - 돌격: g에서는 돌격할 수 없는데 g'에서는 되는 적 → 붙었으면 기대되던 근접 피해 × 닿을 확률 (원거리 위주 유닛은 ×0.1)
 * - 마커: g에서는 이번 이동으로 마커 점령 거리에 못 들어가는데 g'에서는 들어가는 경우 → 승점 0.5
 * - 담즙 폭탄(이번 라운드에 놓인 것): 위협 때문에 AI가 고르는 이동이 마커에 안 들어가게 됐으면 승점 0.5
 * 적이 행동할 차례(이동·공세 단계에서 그 유닛을 고를 때)마다 보고, 같은 라운드·같은 막는 것·같은 유닛·같은 대상은 한 번만 센다.
 */
import {
  aiOptions,
  type AiPlan,
  CONTROL_RANGE,
  MARKER_R,
  alive,
  baseRadius,
  chargeNeed,
  chargeProblem,
  expectedMeleeIfEngaged,
  forceFieldBlocks,
  isFlying,
  isStructure,
  prefersRanged,
  speedOf,
  travel,
  weaponsFor,
  type Game,
  type Model,
  type Side,
  type Unit,
} from '../engine'
import { markerLive } from '../engine/missions'

export interface Blocker {
  /** 역장이면 'ff:<놓은 유닛>', 구조물 유닛이면 uid */
  key: string
  /** 놓은 유닛 (점수를 받을 유닛, 소환물이면 runner가 부른 유닛으로 넘긴다) */
  owner: string
  /** 막는 것의 자리 (역장 여러 개면 각각) */
  points: { x: number; y: number }[]
  /** 길을 막는 게 아니라 위협으로 꺼리게 만드는 것 (담즙 폭탄): AI가 고를 이동을 비교한다 */
  deter?: boolean
  /** 이 막는 것을 치운 판 */
  without: (g: Game) => Game
}

export interface BlockFound {
  blocker: Blocker
  unit: string
  kind: 'charge' | 'marker'
  target: string
  /** 돌격: 막은 근접 피해 기대치 (체력). 광물 가치로는 runner가 대상 비용으로 바꾼다 */
  hp: number
  /** 마커: 막은 승점 */
  vp: number
}

/** side의 적(=막는 쪽)이 깔아 둔 막는 것 */
export function blockersAgainst(g: Game, side: Side): Blocker[] {
  const out: Blocker[] = []
  // 같은 유닛이 놓은 역장은 한 벽으로 본다 (하나만 치우면 옆 역장이 여전히 막는 경우가 많다)
  const byOwner = new Map<string, { x: number; y: number }[]>()
  for (const t of g.tokens ?? []) if (t.kind === 'forceField' && t.side !== side && t.owner) byOwner.set(t.owner, [...(byOwner.get(t.owner) ?? []), t])
  for (const [owner, ts] of byOwner)
    out.push({
      key: `ff:${owner}`,
      owner,
      points: ts,
      without: (h) => ({ ...h, tokens: (h.tokens ?? []).filter((t) => !(t.kind === 'forceField' && t.owner === owner)) }),
    })
  // 담즙 폭탄 (이번 라운드에 놓인 것): 그 3″ 안은 사거리·시야 없이 맞으니 들어오기를 꺼린다 (deter)
  for (const t of g.tokens ?? []) {
    if (t.kind !== 'bileBomb' || t.side === side || !t.owner || t.round !== g.round) continue
    out.push({ key: `bile:${t.owner}`, owner: t.owner, points: [t], deter: true, without: (h) => ({ ...h, tokens: (h.tokens ?? []).filter((x) => !(x.kind === 'bileBomb' && x.owner === t.owner)) }) })
  }
  for (const u of g.units) {
    if (u.side === side || !u.onField || !alive(u) || !isStructure(u)) continue
    const c = u.models[0]
    out.push({ key: u.uid, owner: u.uid, points: [{ x: c.x, y: c.y }], without: (h) => ({ ...h, units: h.units.filter((x) => x.uid !== u.uid) }) })
  }
  return out
}

/** 점 p와 선분 a→b 사이 거리 */
function segDist(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const l2 = dx * dx + dy * dy
  const k = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0
  return Math.hypot(a.x + dx * k - p.x, a.y + dy * k - p.y)
}

const pAtLeast = (t: number) => (t >= 7 ? 0 : t <= 1 ? 1 : (7 - t) / 6)

/** 이번 이동으로 이 유닛의 어느 모형이 마커 점령 거리에 들어갈 수 있는지 */
function canReachMarker(g: Game, u: Unit, mk: { x: number; y: number }): boolean {
  const r = baseRadius(u.card)
  const spd = speedOf(u, g)
  for (const m of u.models) {
    const d = Math.hypot(mk.x - m.x, mk.y - m.y)
    const need = d - r - MARKER_R - CONTROL_RANGE + 0.05
    if (need <= 0) return true
    if (need > spd) continue
    const to: Model = { ...m, x: m.x + ((mk.x - m.x) / d) * need, y: m.y + ((mk.y - m.y) / d) * need }
    if (travel(g, u, m, to) <= spd + 1e-6 && !forceFieldBlocks(g, u, m, to)) return true
  }
  return false
}

/** 유닛 uid가 행동하려는 지금, 적의 막는 것 때문에 못 하게 된 돌격·마커 진입 */
export function findBlocks(g: Game, uid: string): BlockFound[] {
  const u = g.units.find((x) => x.uid === uid)
  if (!u || !u.onField || !alive(u) || isFlying(u)) return []
  if (g.phase !== 'movement' && g.phase !== 'assault') return []
  const blockers = blockersAgainst(g, u.side)
  if (!blockers.length) return []
  const out: BlockFound[] = []
  const lead = u.models[0]
  const reach = speedOf(u, g) + 6 + baseRadius(u.card) + 2
  const melee = g.phase === 'assault' ? weaponsFor(u, 'Combat')[0] : undefined
  const enemies = g.units.filter((e) => e.side !== u.side && e.onField && alive(e) && !isStructure(e))
  for (const b of blockers) {
    // 이 유닛 근처에 있는 것만 본다
    if (!u.models.some((m) => b.points.some((p) => Math.hypot(m.x - p.x, m.y - p.y) <= reach + 3))) continue
    const g2 = b.without(g)
    if (b.deter) {
      if (g.phase !== 'movement') continue
      // 가장 쳐주는 이동이 마커 점령 거리에 들어가는지: 위협이 없었다면 들어갔을 마커
      const best = (h: Game) => aiOptions(h, u.side, uid).filter((o) => o.plan.kind === 'move').sort((a, c) => c.weight - a.weight)[0]
      const into = (h: Game) => {
        const o = best(h)
        const models = o ? (o.plan as Extract<AiPlan, { kind: 'move' }>).models : u.models
        return new Set(h.config.markers.filter((mk) => markerLive(h, mk.n) && models.some((m) => Math.hypot(mk.x - m.x, mk.y - m.y) - baseRadius(u.card) - MARKER_R <= CONTROL_RANGE)).map((mk) => mk.n))
      }
      const now = into(g)
      for (const n of into(g2)) if (!now.has(n)) out.push({ blocker: b, unit: uid, kind: 'marker', target: `marker:${n}`, hp: 0, vp: 0.5 })
      continue
    }
    if (melee) {
      for (const e of enemies) {
        const c = e.models[0]
        if (Math.hypot(c.x - lead.x, c.y - lead.y) > reach + baseRadius(e.card)) continue
        if (b.points.every((p) => segDist(p, lead, c) > 4)) continue
        if (!chargeProblem(g, u, e) || chargeProblem(g2, u, e)) continue
        const need = chargeNeed(g2, u, e, speedOf(u, g2) + 6)
        const p = pAtLeast(Math.ceil(need - speedOf(u, g2) - 1e-6))
        const dmg = expectedMeleeIfEngaged(u, e, melee, g2)
        out.push({ blocker: b, unit: uid, kind: 'charge', target: e.uid, hp: p * dmg * (prefersRanged(u) ? 0.1 : 1), vp: 0 })
      }
    }
    if (g.phase === 'movement') {
      for (const mk of g.config.markers) {
        if (!markerLive(g, mk.n)) continue
        if (b.points.every((p) => segDist(p, lead, mk) > 4)) continue
        if (canReachMarker(g, u, mk) || !canReachMarker(g2, u, mk)) continue
        out.push({ blocker: b, unit: uid, kind: 'marker', target: `marker:${mk.n}`, hp: 0, vp: 0.5 })
      }
    }
  }
  return out
}

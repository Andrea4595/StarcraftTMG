import { entryEdges, extent, fireWallRoute, flankPoint, nearestOnSeg, type DeployRoute, type Game, type Model, type Pt, type Unit } from '../engine'

/**
 * 전개하는 모형이 판에 들어오는 길 (연출용).
 * 대표 모형이 진입한 지점(진입 경계에 닿은 판 밖 자리, 아군 베이스, 표지)에서 나와 지형을 돌아 제 자리로 간다.
 * 나머지 모형도 같은 지점에서 나와 줄지어 들어온다. 잠복 기습은 그 자리에서 솟아나므로 [제 자리]만.
 */
export function entryRoute(game: Game, unit: Unit, route: DeployRoute, lead: Model, m: Model): Pt[] {
  const to = { x: m.x, y: m.y }
  const go = (from: Pt) => {
    try {
      return fireWallRoute(game, unit, from, to)
    } catch {
      return [from, to]
    }
  }
  const { ex, ey } = extent(lead, unit.base)
  if (route.kind === 'ambush' || route.kind === 'surprise') return [to]
  if (route.kind === 'drop') return [{ x: route.x, y: route.y }, to]
  if (route.kind === 'gate') {
    // 아군 베이스가 진입 경계: 그 베이스 한가운데에서 나와 베이스 가장자리를 지나 들어온다
    const gate = game.units.find((u) => u.uid === route.via)
    const c = gate?.models[0]
    if (!gate || !c) return [to]
    const d = Math.hypot(lead.x - c.x, lead.y - c.y) || 1
    const rim = gate.base.a + Math.max(ex, ey)
    const out = { x: c.x + ((lead.x - c.x) / d) * Math.min(rim, d), y: c.y + ((lead.y - c.y) / d) * Math.min(rim, d) }
    return [{ x: c.x, y: c.y }, ...go(out)]
  }
  if (route.kind === 'flank') {
    // 그 변 중 진입 경계가 아닌 조각에서 대표 모형에 가장 가까운 점
    const f = flankPoint(game, route.edge, lead)
    if (!f) return [to]
    const pad = f.seg.n.x ? ex : ey
    return [{ x: f.q.x - f.seg.n.x * pad, y: f.q.y - f.seg.n.y * pad }, ...go(f.q)]
  }
  // 진입 경계: 대표 모형에 가장 가까운 경계 지점, 그 바깥에 베이스가 닿게 서 있다가 들어온다
  let best: { q: Pt; o: Pt; d: number } | null = null
  for (const s of entryEdges(game, unit.side)) {
    const q = nearestOnSeg(lead, s)
    const pad = s.n.x ? ex : ey
    const d = Math.hypot(lead.x - q.x, lead.y - q.y)
    if (!best || d < best.d) best = { q, o: { x: q.x - s.n.x * pad, y: q.y - s.n.y * pad }, d }
  }
  if (!best) return [to]
  return [best.o, ...go(best.q)]
}

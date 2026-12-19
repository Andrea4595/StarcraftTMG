/** 지도 포커스: 판에서 지금 보여 주는 장면이 일어나는 곳 (Board의 focus) */
import { alive, type Game, type Pt, type Side } from '../engine'

/** 판 위(인치 안)의 점만 (판 밖 예비 병력 칸은 빼고) */
const onBoard = (g: Game, p: Pt) => p.x >= 0 && p.y >= 0 && p.x <= g.config.board.w && p.y <= g.config.board.h

/** 유닛들의 모형 자리 */
export function unitPts(g: Game, uids: string[]): Pt[] {
  return g.units.filter((u) => uids.includes(u.uid) && u.onField && alive(u)).flatMap((u) => u.models.map((m) => ({ x: m.x, y: m.y })))
}

/** 앞 상태에서 뒤 상태로 오며 자리가 바뀐(또는 판에 새로 들어온) 유닛과 그 앞뒤 자리 */
export function movedUnits(prev: Game, next: Game): { uid: string; side: Side; pts: Pt[] }[] {
  const out: { uid: string; side: Side; pts: Pt[] }[] = []
  for (const u of next.units) {
    if (!u.onField || !alive(u)) continue
    const before = prev.units.find((v) => v.uid === u.uid)
    const from = before?.onField ? before.models : []
    const moved = u.models.some((m) => {
      const o = from.find((n) => n.id === m.id)
      return !o || Math.hypot(o.x - m.x, o.y - m.y) > 0.05
    })
    if (!moved) continue
    const pts = [...from.filter((m) => u.models.some((n) => n.id === m.id)), ...u.models].map((m) => ({ x: m.x, y: m.y })).filter((p) => onBoard(next, p))
    if (pts.length) out.push({ uid: u.uid, side: u.side, pts })
  }
  return out
}

/** 점마다 r″ 둘레까지 담는 칸의 모서리 점들 (원 범위를 포커스 칸에 담을 때) */
export function aroundPts(pts: Pt[], r: number): Pt[] {
  return pts.flatMap((p) => [
    { x: p.x - r, y: p.y - r },
    { x: p.x + r, y: p.y + r },
  ])
}

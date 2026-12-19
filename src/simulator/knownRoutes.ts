/**
 * 엔진이 실제로 잰 이동 길 (돌격: 대표 모형이 지나간 길).
 * 판 애니메이션과 '방금' 흔적은 이동 앞뒤 자리만 알아서 길을 다시 찾는데, 돌격은 엔진이 거리를 잰 길과 다르게 나올 수 있다
 * (더 촘촘한 격자로 좁은 틈을 지나간 경우 등). 그래서 돌격 길은 여기 적어 두고, 같은 출발·도착이면 그 길을 그대로 쓴다.
 */
import { fireWallRoute, type Game, type Pt, type Unit } from '../engine'

const TOL = 0.05
const KEEP = 24
const known: { uid: string; route: Pt[] }[] = []

export function noteRoute(uid: string, route: Pt[] | undefined) {
  if (!route || route.length < 2) return
  known.push({ uid, route })
  if (known.length > KEEP) known.splice(0, known.length - KEEP)
}

export function clearRoutes() {
  known.length = 0
}

const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < TOL

/** from → to를 이 유닛이 간 길: 엔진이 적어 둔 길이 있으면 그것, 없으면 지형·모형을 돌아가는 길 */
export function moveRoute(game: Game, u: Unit, from: Pt, to: Pt): Pt[] {
  for (let i = known.length - 1; i >= 0; i--) {
    const k = known[i]
    if (k.uid === u.uid && near(k.route[0], from) && near(k.route[k.route.length - 1], to)) return [from, ...k.route.slice(1, -1), to]
  }
  return fireWallRoute(game, u, from, to)
}

/** 한 번 움직인 사이 (자리 s0 → s1)의 꺾임점: 엔진이 적어 둔 길이 어느 모형 것이든 있으면 그것, 없으면 첫 모형이 돌아간 길 */
export function legBends(game: Game, u: Unit, s0: { id: string; x: number; y: number }[], s1: { id: string; x: number; y: number }[]): Pt[] {
  for (let i = known.length - 1; i >= 0; i--) {
    const k = known[i]
    if (k.uid !== u.uid) continue
    for (const b of s1) {
      const a = s0.find((m) => m.id === b.id)
      if (a && near(k.route[0], a) && near(k.route[k.route.length - 1], b)) return k.route.slice(1, -1)
    }
  }
  const b = s1[0]
  const a = b && s0.find((m) => m.id === b.id)
  return a && b ? fireWallRoute(game, u, a, b).slice(1, -1) : []
}

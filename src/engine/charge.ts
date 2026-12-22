/**
 * 돌격 경로와 대표 모형 자리 (기본 규칙서 8.7.7, 8.5.3).
 * 대표 모형은 적 모형이나 다른 유닛 모형을 통과할 수 없어 돌아가야 하고, 실제 이동 경로를 잰다.
 * 끝 자리는 시작 지점에서 돌격 굴림 거리 안에 베이스 전체가 들어와야 한다.
 * 타원형 베이스는 끝에서 몸을 돌릴 수 있고, 돌리면서 베이스 끝이 움직인 거리도 거리에 넣는다.
 * 대상을 여러 개 선언하면 (8.7.7 1단계) 대표 모형은 그 모두의 교전 범위(1″) 안에 끝나야 한다.
 */
import { timed } from './aiTiming'
import { boardCache, boardKey, unitKey } from './boardKey'
import { alive, CONTACT, ENGAGE, isFlying } from './geometry'
import { baseDist, boundR, extent, isRound, maxTravel, type Base } from './shape'
import type { Game, Model, Unit } from './types'
import { overlapsTerrain } from './terrain'
import { sizeOf } from './abilities'
import { tokenEdgeDist } from './tokenShape'

/** 경로 격자 간격(인치) */
const STEP = 0.2
const EPS = 1e-6

export interface ChargePose {
  lead: Model
  /** 이 자리까지 쓴 거리 (경로 길이 + 회전) */
  cost: number
  /** 가장 가까운 대상 모형과의 거리 (0이면 베이스 접촉) */
  gap: number
  /** 대표 모형 중심이 지나는 길 (시작 → 끝 자리). 지형·모형을 돌아가는 우회로 */
  route: () => { x: number; y: number }[]
}

/** 돌격 대상: 유닛 하나 또는 여러 유닛 (다중 대상 돌격) */
export type ChargeTarget = Unit | Unit[]
export const chargeTargets = (t: ChargeTarget): Unit[] => (Array.isArray(t) ? t : [t])

const cache = new WeakMap<Game, Map<string, ChargePose[]>>()
// 경로(route)가 격자 배열을 붙잡고 있어 많이 담지 않는다
const posesByBoard = boardCache<ChargePose[]>(200)

/** 대표 모형이 지나갈 수 없는 모형들: 적 모형, 다른 유닛의 아군 모형 (지상·공중은 서로 무시) */
function blockers(game: Game, unit: Unit) {
  return game.units.filter((o) => o.uid !== unit.uid && o.onField && alive(o) && isFlying(o) === isFlying(unit))
}

/**
 * 대표 모형이 대상의 교전 범위 안에 들 수 있는 적법한 자리를 모두 찾는다 (가까운 거리 maxDist 안에서).
 * 비용이 적은 순서가 아니라 규칙의 우선순위(베이스 접촉 → 교전 범위 → 거리) 순으로 돌려준다.
 */
export function chargePoses(game: Game, unit: Unit, target: ChargeTarget, maxDist: number): ChargePose[] {
  const targets = chargeTargets(target)
  const key = `${unit.uid}>${targets.map((t) => t.uid).join('+')}@${maxDist}`
  let byGame = cache.get(game)
  if (!byGame) cache.set(game, (byGame = new Map()))
  const hit = byGame.get(key)
  if (hit) return hit
  // 판 객체가 달라도 배치가 같으면 (한 수 앞 보기의 판 복사본) 같은 답
  const full = `${key}#${unitKey(unit)}#${boardKey(game)}`
  const same = posesByBoard.get(game, full)
  if (same) {
    byGame.set(key, same)
    return same
  }
  // 대표 모형은 플레이어가 고른다 (1.x Leading Model): 가장 짧게 닿는 모형으로.
  // 직선 거리 - 교전 범위는 실제 길이의 하한이라, 이미 찾은 것보다 하한이 길면 더 볼 필요가 없다
  // 여러 대상이면 가장 먼 대상까지의 거리가 하한이다
  const gapTo = (m: Model) => Math.max(...targets.map((t) => Math.min(...t.models.map((n) => baseDist(m, unit.base, n, t.base)))))
  const order = unit.models.map((m) => ({ m, lb: Math.max(0, gapTo(m) - ENGAGE) })).sort((a, b) => a.lb - b.lb)
  let best: ChargePose[] = []
  let bestCost = Infinity
  for (const { m, lb } of order) {
    if (lb > maxDist + EPS || lb >= bestCost - EPS) break
    const poses = timed('돌격 길 찾기', () => posesFrom(game, unit, targets, maxDist, m))
    const cost = poses.length ? Math.min(...poses.map((p) => p.cost)) : Infinity
    if (cost < bestCost - EPS) {
      bestCost = cost
      best = poses
    }
  }
  byGame.set(key, best)
  posesByBoard.set(game, full, best)
  return best
}

/** 대표 모형 start 하나로 찾은 돌격 자리들 (규칙 우선순위 순) */
function posesFrom(game: Game, unit: Unit, targets: Unit[], maxDist: number, start: Model): ChargePose[] {
  const base = unit.base
  const { w, h } = game.config.board
  const block = blockers(game, unit)
  const nonTargets = game.units.filter((o) => o.side !== unit.side && !targets.some((t) => t.uid === o.uid) && o.onField && alive(o) && !isFlying(o))

  const onBoard = (m: Model) => {
    const { ex, ey } = extent(m, base)
    return m.x - ex >= -EPS && m.x + ex <= w + EPS && m.y - ey >= -EPS && m.y + ey <= h + EPS
  }
  // 지상 유닛은 지나갈 수 없는 지형을 돌아간다 (공중은 끝 자리만)
  // 감싸는 원끼리 이미 떨어져 있으면 정확한 거리를 재지 않는다 (타원 거리 계산이 비싸다)
  const R0 = boundR(base)
  const apart = (m: Model, n: Model, nb: Base, d: number) => Math.hypot(m.x - n.x, m.y - n.y) - R0 - boundR(nb) >= d || baseDist(m, base, n, nb) >= d
  // 역장: 크기 2 이하 지상 유닛은 지나갈 수 없다 (protoss.ts forceFieldBlocks와 같은 기준)
  const fields = isFlying(unit) || sizeOf(unit) >= 3 ? [] : (game.tokens ?? []).filter((t) => t.kind === 'forceField')
  const clear = (m: Model) =>
    onBoard(m) &&
    (isFlying(unit) || !overlapsTerrain(game, unit, m)) &&
    block.every((o) => o.models.every((n) => apart(m, n, o.base, -CONTACT / 2))) &&
    fields.every((t) => tokenEdgeDist(t, m) >= base.a)
  const gapOf = (m: Model, target: Unit) => {
    let best = Infinity
    for (const n of target.models) if (Math.hypot(m.x - n.x, m.y - n.y) - R0 - boundR(target.base) < best) best = Math.min(best, baseDist(m, base, n, target.base))
    return best
  }
  /** 대상까지의 거리 (여러 대상이면 가장 먼 대상까지: 모두의 교전 범위 안이어야 한다) */
  const targetGap = (m: Model) => {
    let worst = -Infinity
    for (const t of targets) worst = Math.max(worst, gapOf(m, t))
    return worst
  }
  /** 가장 먼 대상 (미끄러져 붙을 쪽) */
  const farthest = (m: Model) => {
    let far = targets[0]
    let d = -Infinity
    for (const t of targets) {
      const g = gapOf(m, t)
      if (g > d) {
        d = g
        far = t
      }
    }
    return far
  }
  // 공중·지상은 서로 지나갈 수 있지만 겹친 채 끝낼 수는 없다
  const crossing = game.units.filter((o) => o.uid !== unit.uid && o.onField && alive(o) && isFlying(o) !== isFlying(unit))
  const legalEnd = (m: Model) =>
    clear(m) &&
    !overlapsTerrain(game, unit, m) &&
    nonTargets.every((o) => o.models.every((n) => apart(m, n, o.base, ENGAGE))) &&
    crossing.every((o) => o.models.every((n) => apart(m, n, o.base, -CONTACT / 2)))

  // 1) 격자 위 최단 경로 (대표 모형 방향은 그대로)
  const R = Math.ceil(maxDist / STEP) + 1
  const size = 2 * R + 1
  const idx = (i: number, j: number) => (i + R) * size + (j + R)
  const dist = new Float64Array(size * size).fill(Infinity)
  const free = new Int8Array(size * size) // 0 모름, 1 빈 자리, -1 막힘
  const prev = new Int32Array(size * size).fill(-1)
  const at = (i: number, j: number): Model => ({ ...start, x: start.x + i * STEP, y: start.y + j * STEP })
  const isFree = (i: number, j: number) => {
    const k = idx(i, j)
    if (!free[k]) free[k] = clear(at(i, j)) ? 1 : -1
    return free[k] === 1
  }
  dist[idx(0, 0)] = 0
  free[idx(0, 0)] = 1
  // 간단한 우선순위 큐 (이진 힙)
  const heap: [number, number, number][] = [[0, 0, 0]]
  const push = (d: number, i: number, j: number) => {
    heap.push([d, i, j])
    let c = heap.length - 1
    while (c > 0) {
      const p = (c - 1) >> 1
      if (heap[p][0] <= heap[c][0]) break
      ;[heap[p], heap[c]] = [heap[c], heap[p]]
      c = p
    }
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      let c = 0
      for (;;) {
        const l = 2 * c + 1
        const r = l + 1
        let m = c
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r
        if (m === c) break
        ;[heap[m], heap[c]] = [heap[c], heap[m]]
        c = m
      }
    }
    return top
  }
  const nbrs: [number, number, number][] = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
    [2, 1, Math.hypot(2, 1)], [1, 2, Math.hypot(2, 1)], [-2, 1, Math.hypot(2, 1)], [-1, 2, Math.hypot(2, 1)],
    [2, -1, Math.hypot(2, 1)], [1, -2, Math.hypot(2, 1)], [-2, -1, Math.hypot(2, 1)], [-1, -2, Math.hypot(2, 1)],
  ]
  // 가지치기 (자리는 그대로): 교전 범위 근처 칸(아래 2의 targetGap ≤ near)만 자리가 된다. 남은 길은 직선 거리보다 짧을 수 없으니
  // 여기까지 온 길 + (대상까지 감싸는 원 사이 거리 − near)가 돌격 거리를 넘는 칸은 어떤 자리로도 이어지지 않는다
  const near = ENGAGE + Math.max(base.a, base.b) + STEP
  const tModels = targets.map((t) => ({ ms: t.models, r: R0 + boundR(t.base) }))
  const lowerGap = (x: number, y: number) => {
    let worst = -Infinity
    for (const t of tModels) {
      let g = Infinity
      for (const n of t.ms) g = Math.min(g, Math.hypot(x - n.x, y - n.y) - t.r)
      worst = Math.max(worst, g)
    }
    return worst
  }
  const hopeless = (nd: number, i: number, j: number) => nd + lowerGap(start.x + i * STEP, start.y + j * STEP) - near > maxDist + 0.05
  const reached: [number, number][] = []
  while (heap.length) {
    const [d, i, j] = pop()
    if (d > dist[idx(i, j)] + EPS) continue
    reached.push([i, j])
    for (const [di, dj, c] of nbrs) {
      const ni = i + di
      const nj = j + dj
      if (Math.abs(ni) > R || Math.abs(nj) > R) continue
      const nd = d + c * STEP
      if (nd > maxDist + EPS || nd >= dist[idx(ni, nj)]) continue
      if (hopeless(nd, ni, nj)) continue
      if (!isFree(ni, nj)) continue
      // 대각선 이동은 지나는 두 칸도 비어 있어야 한다 (모서리 뚫기 방지)
      if (Math.abs(di) + Math.abs(dj) > 1 && (!isFree(i + Math.sign(di), j) || !isFree(i, j + Math.sign(dj)))) continue
      dist[idx(ni, nj)] = nd
      prev[idx(ni, nj)] = idx(i, j)
      push(nd, ni, nj)
    }
  }

  // 2) 교전 범위 근처 자리마다 대상 쪽으로 붙여 보고, 타원형은 몸을 돌려 본다
  const rots = isRound(base) ? [0] : Array.from({ length: 25 }, (_, k) => (k - 12) * (Math.PI / 24))
  const poses: ChargePose[] = []
  /** 격자 칸 (i, j)까지의 길: 시작부터 칸 중심들, 방향이 바뀌는 곳만 남긴다 */
  const cellsTo = (i: number, j: number) => {
    const pts: { x: number; y: number }[] = []
    for (let k = idx(i, j); k >= 0; k = prev[k]) {
      const ci = Math.floor(k / size) - R
      const cj = (k % size) - R
      pts.push({ x: start.x + ci * STEP, y: start.y + cj * STEP })
    }
    pts.reverse()
    return pts.filter((q, n) => {
      if (n === 0 || n === pts.length - 1) return true
      const a = pts[n - 1]
      const b = pts[n + 1]
      return Math.abs((q.x - a.x) * (b.y - q.y) - (q.y - a.y) * (b.x - q.x)) > 1e-9
    })
  }
  const routeOf = (i: number, j: number, end: Model) => () => {
    const pts = cellsTo(i, j)
    const last = pts[pts.length - 1]
    if (Math.hypot(end.x - last.x, end.y - last.y) > 1e-6) pts.push({ x: end.x, y: end.y })
    return pts
  }
  for (const [i, j] of reached) {
    const p = at(i, j)
    const pathLen = dist[idx(i, j)]
    if (targetGap(p) > ENGAGE + Math.max(base.a, base.b) + STEP) continue
    // 타원형: 대상에 가장 가까워지는 방향 몇 개만 자세히 본다 (25방향을 다 보면 큰 대상 주변에서 너무 느리다)
    const tryRots = rots.length > 1 ? rots.map((dr) => ({ dr, gap: targetGap({ ...p, rot: (start.rot ?? 0) + dr }) })).sort((a, b) => a.gap - b.gap).slice(0, 3).map((x) => x.dr) : rots
    for (const dr of tryRots) {
      const turned: Model = { ...p, rot: (start.rot ?? 0) + dr }
      const turnCost = dr === 0 ? 0 : maxTravel(p, turned, base)
      const cost0 = pathLen + turnCost
      if (cost0 > maxDist + EPS || !legalEnd(turned)) continue
      const gap0 = targetGap(turned)
      if (gap0 <= ENGAGE + EPS) poses.push({ lead: turned, cost: cost0, gap: Math.max(0, gap0), route: routeOf(i, j, turned) })
      // 가장 가까운 대상 모형 쪽으로 미끄러져 베이스 접촉을 노린다 (여러 대상이면 가장 먼 대상 쪽으로)
      if (gap0 > 0.02) {
        const target = farthest(turned)
        let nearest = target.models[0]
        for (const n of target.models) if (baseDist(turned, base, n, target.base) < baseDist(turned, base, nearest, target.base)) nearest = n
        const dx = nearest.x - turned.x
        const dy = nearest.y - turned.y
        const len = Math.hypot(dx, dy) || 1
        let lo = 0
        let hi = Math.min(gap0 + 0.05, maxDist - cost0)
        const slide = (s: number): Model => ({ ...turned, x: turned.x + (dx / len) * s, y: turned.y + (dy / len) * s })
        if (hi > 0) {
          for (let it = 0; it < 18; it++) {
            const mid = (lo + hi) / 2
            if (clear(slide(mid))) lo = mid
            else hi = mid
          }
          const m = slide(lo)
          const gap = targetGap(m)
          if (lo > 0 && gap <= ENGAGE + EPS && legalEnd(m)) poses.push({ lead: m, cost: cost0 + lo, gap: Math.max(0, gap), route: routeOf(i, j, m) })
        }
      }
    }
  }
  // 규칙 우선순위: 베이스 접촉 → 가능한 한 가깝게 → 덜 움직인 자리
  poses.sort((a, b) => (a.gap <= 0.03 ? 0 : 1) - (b.gap <= 0.03 ? 0 : 1) || a.gap - b.gap || a.cost - b.cost)
  return poses
}

/** 대상의 교전 범위에 들어가는 데 필요한 가장 짧은 돌격 거리. 경로가 없으면 Infinity */
export function chargeNeed(game: Game, unit: Unit, target: ChargeTarget, maxDist = 12): number {
  const poses = chargePoses(game, unit, target, maxDist)
  return poses.length ? Math.min(...poses.map((p) => p.cost)) : Infinity
}

/** 대상의 교전 범위에 가장 짧게 들어가는 자리 (필요 거리와 우회로). 없으면 null */
export function chargeShortest(game: Game, unit: Unit, target: ChargeTarget, maxDist = 12): ChargePose | null {
  let best: ChargePose | null = null
  for (const p of chargePoses(game, unit, target, maxDist)) if (!best || p.cost < best.cost) best = p
  return best
}

/** 굴린 돌격 거리 안에서 규칙 우선순위가 가장 높은 대표 모형 자리 */
export function chargeLead(game: Game, unit: Unit, target: ChargeTarget, distance: number): ChargePose | null {
  return chargePoses(game, unit, target, distance)[0] ?? null
}

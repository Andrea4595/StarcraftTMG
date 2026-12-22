import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { raptorZergling } from '../data/zerg/units/raptorZergling'
import { MISSION_CARDS } from '../data/scenario'
import { applyCommand, chargePlacement, elevationShort, routeToward, checkMove, checkPlacement, linkClear, defaultTerrain, formation, getUnit, newGame, placeUnit, rangedTargetProblem, travel, type Game, type GameConfig, type Terrain } from '.'
import { terrainLayout, edgeDist, polyGap } from './terrain'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const wall: Terrain = { id: 'w', kind: 'wall', size: 2, poly: [{ x: 6, y: 11.5 }, { x: 18, y: 11.5 }, { x: 18, y: 12.5 }, { x: 6, y: 12.5 }] }
const grass: Terrain = { id: 'g', kind: 'grass', size: 2, poly: [{ x: 1, y: 15 }, { x: 4, y: 15 }, { x: 4, y: 18 }, { x: 1, y: 18 }] }
function game(terrain: Terrain[]): Game {
  const config: GameConfig = {
    board: { w: 24, h: 24 },
    markers: [{ n: 5, x: 22, y: 2 }],
    terrain,
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
  }
  let g = newGame(config, [
    { side: 'A', card: marine, models: 1 },
    { side: 'B', card: zergling, models: 1 },
  ])
  g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 16, g.config.board))
  g = placeUnit(g, 'B-Zergling', formation(getUnit(g, 'B-Zergling'), 12, 8, g.config.board))
  return { ...g, phase: 'assault', turn: 'A' }
}
const rifle = marine.abilities.find((a) => a.kind === 'weapon' && a.stat.rng !== 'E')!

describe('지형', () => {
  it('대표 모형은 적 모형을 통과하지 못해 돌아간다 (8.5.3)', () => {
    const g = game([])
    const m = getUnit(g, 'A-Marine')
    const z = getUnit(g, 'B-Zergling').models[0]
    // 저글링(12, 8) 바로 너머로: 곧장 가면 8″, 통과할 수 없으니 그보다 길다
    const to = { ...m.models[0], x: 12, y: 5 }
    const d = travel(g, m, m.models[0], to)
    expect(d).toBeGreaterThan(11 + 0.2)
    const route = routeToward(g, m, m.models[0], to)
    expect(route.length).toBeGreaterThan(2)
    expect(z.x).toBe(12)
  })

  it('7.1·7.1.1: 크기 2 벽은 크기 1·2 모형 사이 시야를 막는다 (완전 엄폐)', () => {
    const g = game([wall])
    expect(rangedTargetProblem(g, getUnit(g, 'A-Marine'), getUnit(g, 'B-Zergling'), rifle as never)?.en).toMatch(/Line of Sight/)
    const open = game([])
    expect(rangedTargetProblem(open, getUnit(open, 'A-Marine'), getUnit(open, 'B-Zergling'), rifle as never)).toBeNull()
  })

  it('8.5.2·8.5.3: 벽 위에는 못 서고, 벽을 돌아가면 거리가 늘어난다', () => {
    const g = game([wall])
    const m = getUnit(g, 'A-Marine')
    expect(checkMove(g, m, [{ ...m.models[0], x: 12, y: 12 }]).ok).toBe(false)
    const d = travel(g, m, m.models[0], { ...m.models[0], x: 12, y: 9.8 })
    expect(d).toBeGreaterThan(6.2)
  })

  it('풀숲은 지나가면 없어진다', () => {
    let g = game([grass])
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 2.5, 20, g.config.board))
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 2.5, 13, g.config.board))
    expect(g.config.terrain).toHaveLength(0)
  })

  it('11장 수풀: 전개도 이동이라 진입 경계에서 들어오며 지나간 수풀은 없어진다', async () => {
    const bush: Terrain = { id: 'b', kind: 'grass', size: 2, poly: [{ x: 10, y: 20 }, { x: 14, y: 20 }, { x: 14, y: 21 }, { x: 10, y: 21 }] }
    const side: Terrain = { id: 's', kind: 'grass', size: 2, poly: [{ x: 1, y: 20 }, { x: 4, y: 20 }, { x: 4, y: 21 }, { x: 1, y: 21 }] }
    const g0 = game([bush, side])
    let g: Game = { ...g0, phase: 'movement', units: g0.units.map((u) => (u.uid === 'A-Marine' ? { ...u, onField: false } : u)) }
    const models = formation(getUnit(g, 'A-Marine'), 12, 18, g.config.board)
    g = await applyCommand({}, g, { t: 'deploy', side: 'A', unit: 'A-Marine', models, route: { kind: 'edge' } })
    expect(getUnit(g, 'A-Marine').onField).toBe(true)
    expect((g.config.terrain ?? []).map((t) => t.id)).toEqual(['s'])
  })

  it('기본 배치는 점대칭이고 진입 경계 6″을 비운다', () => {
    const t = defaultTerrain({ w: 54, h: 36 }, [{ x: 27, y: 18 }])
    expect(t.length).toBeGreaterThan(4)
    expect(t.every((p) => p.poly.every((q) => q.y >= 6 && q.y <= 30))).toBe(true)
  })
})

describe('부쉬 (로스트 템플)', () => {
  it('크기와 상관없이 시야를 가리고, 지형 사이는 3″ 넘게 비운다 (부쉬는 지형에 붙여 깔되 겹치지 않는다)', async () => {
    const { defaultTerrain, polyGap } = await import('./terrain')
    const ts = defaultTerrain({ w: 54, h: 36 }, [{ x: 27, y: 18 }])
    const solid = ts.filter((t) => t.kind !== 'grass')
    for (const a of solid) for (const b of solid) if (a !== b) expect(polyGap(a.poly, b.poly)).toBeGreaterThan(3)
    for (const a of ts.filter((t) => t.kind === 'grass')) for (const b of ts) if (a !== b) expect(polyGap(a.poly, b.poly)).toBeGreaterThan(0.05)
  })
})

describe('지형 테마', { timeout: 30000 }, () => {
  const board = { w: 54, h: 36 }
  const markers = [{ x: 12, y: 12 }, { x: 42, y: 12 }, { x: 27, y: 18 }, { x: 12, y: 24 }, { x: 42, y: 24 }]
  it('테마마다 판이 대칭이고 겹치지 않는다', async () => {
    const { defaultTerrain, polyGap, TERRAIN_THEMES } = await import('./terrain')
    for (const th of TERRAIN_THEMES)
      for (let seed = 1; seed < 40; seed++) {
        const ts = defaultTerrain(board, markers, seed * 31, th.id)
        expect(ts.length).toBeGreaterThan(3)
        // 한 틀 안 조각(고지대에 붙은 건물)끼리는 붙어도 된다
        const tpl = (id: string) => id.replace(/\d+$/, '')
        for (const a of ts) for (const b of ts) if (a !== b && tpl(a.id) !== tpl(b.id)) expect(polyGap(a.poly, b.poly)).toBeGreaterThan(0.05)
      }
  })
  it('코프룰루 폐허: 부쉬 대신 잔해(규칙은 부쉬), 도로 위에는 아무 지형도 없다', async () => {
    const { terrainLayout, polyGap } = await import('./terrain')
    let rubble = 0
    for (let seed = 1; seed < 30; seed++) {
      const { terrain: ts, roads } = terrainLayout(board, markers, seed * 17, 'koprulu')
      expect(ts.some((t) => t.kind === 'grass' && !t.look)).toBe(false)
      rubble += ts.filter((t) => t.kind === 'grass' && t.look === 'rubble').length
      expect(roads.length).toBeGreaterThan(1)
      for (const t of ts) for (const r of roads) expect(polyGap(t.poly, r)).toBeGreaterThan(0.25)
    }
    expect(rubble).toBeGreaterThan(20)
  })
  it('코프룰루 폐허: 비스듬한 도로면 고지대(마커 품은 것 포함)도 도로 방향에 맞춰 돈다', async () => {
    const { terrainLayout } = await import('./terrain')
    const mod90 = (a: number) => ((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2)
    const near = (a: number, b: number) => { const d = Math.abs(mod90(a) - mod90(b)); return Math.min(d, Math.PI / 2 - d) < 0.01 }
    let tilted = 0
    for (let seed = 1; seed < 400 && tilted < 6; seed++) {
      const { terrain: ts, roads } = terrainLayout(board, markers, seed, 'koprulu')
      // 판 테두리에 잘린 변(가로·세로)은 빼고 도로 변의 각도
      const angles = roads.flatMap((rd) => rd.map((p, i) => { const q = rd[(i + 1) % rd.length]; return Math.atan2(q.y - p.y, q.x - p.x) }))
      const a0 = angles.find((a) => !near(a, 0))
      if (a0 === undefined) continue
      tilted++
      for (const t of ts.filter((x) => x.kind === 'building' && x.top)) {
        const edges = t.poly.map((p, i) => { const q = t.poly[(i + 1) % t.poly.length]; return Math.atan2(q.y - p.y, q.x - p.x) })
        expect(edges.some((e) => near(e, a0)), t.id).toBe(true)
      }
    }
    expect(tilted).toBeGreaterThan(0)
  })
  it('정유 기지: 벽이 판을 반으로 가르고 가운데 마커 자리와 대칭 샛길 둘로만 지나간다', async () => {
    const { terrainLayout, segPolyDist } = await import('./terrain')
    for (let seed = 1; seed < 20; seed++) {
      const { terrain: ts } = terrainLayout(board, markers, seed * 31, 'refinery')
      const wall = ts.filter((t) => t.id.startsWith('dw'))
      expect(wall.length).toBeGreaterThan(3)
      const c = { x: board.w / 2, y: board.h / 2 }
      const open: number[] = []
      for (let x = 0.25; x < board.w; x += 0.5) if (!wall.some((t) => segPolyDist({ x, y: 0 }, { x, y: board.h }, t.poly) === 0)) open.push(x)
      // 열린 구간 = 가운데 하나 + 대칭 샛길 둘
      const runs = open.reduce<number[][]>((rs, x) => (rs.length && x - rs[rs.length - 1].at(-1)! < 0.6 ? (rs[rs.length - 1].push(x), rs) : [...rs, [x]]), [])
      expect(runs).toHaveLength(3)
      expect(runs.some((r) => r[0] < c.x && r.at(-1)! > c.x)).toBe(true)
      for (const r of runs) expect(r.at(-1)! - r[0]).toBeGreaterThan(5)
    }
  })
  it('연구 시설: 가운데 외벽·방(크기 2 벽), 문 일부는 금 간 벽, 크기 1 잔해 더미는 안팎에 고르게, 통로 3″ 이상, 대칭', async () => {
    const { terrainLayout, polyGap, polyDist, symmetriesFor, pointInPoly, edgeDist, stairPolys, accessSpan } = await import('./terrain')
    const zones = [
      { side: 'A' as const, poly: [[0, 30], [54, 30], [54, 36], [0, 36]] as [number, number][] },
      { side: 'B' as const, poly: [[0, 0], [54, 0], [54, 6], [0, 6]] as [number, number][] },
    ]
    const sq = { w: 36, h: 36 }
    const sqZones = [
      { side: 'A' as const, poly: [[0, 0], [12, 0], [12, 6], [6, 6], [6, 12], [0, 12]] as [number, number][] },
      { side: 'B' as const, poly: [[36, 24], [36, 36], [24, 36], [24, 30], [30, 30], [30, 24]] as [number, number][] },
    ]
    const sqMarkers = [{ x: 6, y: 18 }, { x: 30, y: 18 }, { x: 18, y: 18 }]
    let cracked = 0
    let spurs = 0
    let posts = 0
    let debrisIn = 0
    let debrisOut = 0
    for (const [b, ms, zs] of [[board, markers, zones], [sq, sqMarkers, sqZones]] as const)
      for (let seed = 1; seed < 15; seed++) {
        const { terrain: ts, roads } = terrainLayout(b, ms, seed * 7, 'lab', zs)
        expect(roads).toHaveLength(0)
        expect(ts.filter((t) => t.kind === 'wall').length).toBeGreaterThan(6)
        cracked += ts.filter((t) => t.look === 'cracked').length
        for (const t of ts) {
          if (t.kind === 'wall') expect(t.size).toBe(2)
          else if (t.kind === 'grass') expect(t.look).toBe('cracked')
          // 초소: 크기 3 고지대, 접근 지점 하나나 둘
          else if (t.kind === 'building') {
            expect([t.size, t.top]).toEqual([3, true])
            expect([1, 2]).toContain(t.access?.length)
            // 마커를 얹으면 점령 범위(마커 둘레 3″)가 지붕 안에 든다
            for (const m of ms) if (pointInPoly(m, t.poly)) expect(edgeDist(m, t.poly)).toBeGreaterThanOrEqual(3 + 20 / 25.4)
            posts++
          }
          else expect([t.kind, t.size, t.look]).toEqual(['rock', 1, 'debris'])
          // 벽·금 간 벽은 바깥 띠(판 가장자리에서 가로·세로 15%)에 없다. 판 가장자리에서 뻗는 엄폐 벽(외벽 두께 1.2″ 곧은 벽)만 예외
          const xs = t.poly.map((p) => p.x)
          const ys = t.poly.map((p) => p.y)
          const inBand = t.poly.some((p) => p.x <= b.w * 0.15 || p.x >= b.w * 0.85 || p.y <= b.h * 0.15 || p.y >= b.h * 0.85)
          const spur = inBand && t.kind === 'wall' && t.poly.length === 4 && Math.abs(Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) - 1.2) < 1e-6
          if (spur) spurs++
          // 마커를 얹은 고지대는 마커를 따라 판 가장자리 2″까지 나갈 수 있다
          const hill = t.kind === 'building' && ms.some((m) => pointInPoly(m, t.poly))
          if (hill) for (const p of t.poly) expect(Math.min(p.x, p.y, b.w - p.x, b.h - p.y)).toBeGreaterThanOrEqual(1.99)
          if (t.look !== 'debris' && !spur && !hill) for (const p of t.poly) {
            expect(p.x).toBeGreaterThan(b.w * 0.15)
            expect(p.x).toBeLessThan(b.w * 0.85)
            expect(p.y).toBeGreaterThan(b.h * 0.15)
            expect(p.y).toBeLessThan(b.h * 0.85)
          }
          for (const m of ms) if (t.kind !== 'building' || !pointInPoly(m, t.poly)) expect(polyDist(m, t.poly)).toBeGreaterThan(0.79)
        }
        // 잔해 더미는 외벽 안과 바깥 모두에
        const isSpur = (t: (typeof ts)[number]) => {
          const xs = t.poly.map((p) => p.x)
          const ys = t.poly.map((p) => p.y)
          return t.poly.some((p) => p.x <= b.w * 0.15 || p.x >= b.w * 0.85 || p.y <= b.h * 0.15 || p.y >= b.h * 0.85) && t.kind === 'wall' && t.poly.length === 4 && Math.abs(Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) - 1.2) < 1e-6
        }
        const wx = ts.filter((t) => t.kind === 'wall' && !isSpur(t)).flatMap((t) => t.poly)
        const [x0, x1, y0, y1] = [Math.min(...wx.map((p) => p.x)), Math.max(...wx.map((p) => p.x)), Math.min(...wx.map((p) => p.y)), Math.max(...wx.map((p) => p.y))]
        for (const t of ts.filter((t) => t.look === 'debris')) {
          const p = t.poly[0]
          if (p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1) debrisIn++
          else debrisOut++
        }
        // 잔해 더미(크기 1)는 지나갈 수 있어 통로 계산에서 빼고, 다른 지형과 1.5″ 이상 떨어졌는지만 본다
        for (const d of ts.filter((t) => t.look === 'debris')) for (const o of ts) if (o !== d) expect(polyGap(d.poly, o.poly)).toBeGreaterThanOrEqual(1.49)
        // 통로 3″: 0.65″ 미만 틈(가장 작은 베이스도 못 지나간다)은 같은 벽으로 본다
        // 고지대 계단 자리도 통로에 넣는다 (계단 폭 3″, 그림과 같은 자리)
        for (const t of ts.filter((t) => t.kind === 'building')) for (const st of stairPolys(t)) for (const o of ts) if (o !== t && o.look !== 'debris') expect(polyGap(st, o.poly)).toBeGreaterThanOrEqual(2.99)
        for (const t of ts.filter((t) => t.kind === 'building')) for (const ap of t.access ?? []) { const { a, b } = accessSpan(t, ap); expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThanOrEqual(2.99) }
        const gaps = new Map<string, number>()
        const gap = (a: (typeof ts)[number], c: (typeof ts)[number]) => {
          const k = a.id < c.id ? `${a.id}|${c.id}` : `${c.id}|${a.id}`
          if (!gaps.has(k)) gaps.set(k, polyGap(a.poly, c.poly))
          return gaps.get(k)!
        }
        // 0.65″ 미만으로 이어진 조각들은 한 벽 덩어리 (외벽·방 하나). 서로 다른 덩어리 사이가 통로다
        const grp = ts.map((_, i) => i)
        const root = (i: number): number => (grp[i] === i ? i : (grp[i] = root(grp[i])))
        ts.forEach((a, i) => ts.forEach((c, j) => { if (i < j && gap(a, c) < 0.65) grp[root(i)] = root(j) }))
        ts.forEach((a, i) =>
          ts.forEach((c, j) => {
            if (i === j || a.look === 'debris' || c.look === 'debris') return
            const g = gap(a, c)
            if (root(i) !== root(j)) expect(g).toBeGreaterThanOrEqual(2.99)
            if (a.kind !== 'wall' || c.kind !== 'wall') expect(g).toBeGreaterThan(0.05)
          }),
        )
        const syms = symmetriesFor(b, zs)
        const key = (ps: { x: number; y: number }[]) => ps.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).sort().join(' ')
        const have = new Set(ts.map((t) => key(t.poly)))
        const map = { rot: (p: { x: number; y: number }) => ({ x: b.w - p.x, y: b.h - p.y }), mirrorY: (p: { x: number; y: number }) => ({ x: p.x, y: b.h - p.y }), mirrorX: (p: { x: number; y: number }) => ({ x: b.w - p.x, y: p.y }), transpose: (p: { x: number; y: number }) => ({ x: p.y, y: p.x }), anti: (p: { x: number; y: number }) => ({ x: b.w - p.y, y: b.h - p.x }) }
        expect(syms.some((s) => ts.every((t) => have.has(key(t.poly.map(map[s])))))).toBe(true)
      }
    expect(cracked).toBeGreaterThan(34)
    expect(spurs).toBeGreaterThan(10)
    expect(posts).toBeGreaterThan(5)
    expect(debrisIn).toBeGreaterThan(28)
    expect(debrisOut).toBeGreaterThan(28)
  })
  it('고지대가 점령지(마커)를 품기도 한다', async () => {
    const { defaultTerrain, pointInPoly } = await import('./terrain')
    let on = 0
    for (let seed = 1; seed < 60; seed++) {
      const ts = defaultTerrain(board, markers, seed * 13, 'koprulu')
      if (ts.some((t) => t.top && markers.some((m) => pointInPoly(m, t.poly)))) on++
    }
    expect(on).toBeGreaterThan(10)
  })
})

describe('대형 연결선 (4.4)', () => {
  const thin: Terrain = { id: 't', kind: 'wall', size: 2, poly: [{ x: 6, y: 11.8 }, { x: 18, y: 11.8 }, { x: 18, y: 12.2 }, { x: 6, y: 12.2 }] }
  it('벽 건너편 모형은 3″ 안이라도 대형이 아니다', () => {
    const g = game([thin])
    const m = getUnit(g, 'A-Marine')
    const unit = { ...m, models: [m.models[0], { ...m.models[0], id: 999 }] }
    const lead = { ...m.models[0], x: 12, y: 13.2 }
    expect(checkPlacement(g, unit, [lead, { id: 999, x: 12, y: 10.8, rot: lead.rot }]).ok).toBe(false)
    expect(checkPlacement(g, unit, [lead, { id: 999, x: 13.4, y: 13.2, rot: lead.rot }]).ok).toBe(true)
    expect(linkClear(g, unit, lead, { id: 999, x: 12, y: 10.8, rot: lead.rot })).toBe(false)
  })
})

describe('고지대 (11장 ELEVATION LEVEL)', () => {
  // 건물 지붕 x 8~16, y 10~14, 사다리는 아래 변 가운데 (12, 14)
  const roof: Terrain = { id: 'h', kind: 'building', size: 3, top: true, poly: [{ x: 8, y: 10 }, { x: 16, y: 10 }, { x: 16, y: 14 }, { x: 8, y: 14 }], access: [{ x: 12, y: 14 }] }
  const onRoof = (g: Game) => placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 12, g.config.board))

  it('지붕 위에 설 수 있고, 높이를 바꾸려면 사다리를 지난다', () => {
    const g = game([roof])
    const m = getUnit(g, 'A-Marine')
    // 사다리 쪽(아래)에서 올라가면 가깝고, 사다리 없는 쪽에서 곧장은 못 간다
    const up = travel(g, m, { ...m.models[0], x: 12, y: 16 }, { ...m.models[0], x: 12, y: 12 })
    expect(up).toBeLessThan(5)
    const fromTop = travel(g, m, { ...m.models[0], x: 12, y: 8 }, { ...m.models[0], x: 12, y: 12 })
    expect(fromTop).toBeGreaterThan(8)
    expect(checkPlacement(g, m, [{ ...m.models[0], x: 12, y: 12 }]).ok).toBe(true)
    // 지붕 가장자리에 걸치면 안 된다
    expect(checkPlacement(g, m, [{ ...m.models[0], x: 8.1, y: 12 }]).ok).toBe(false)
  })

  it('7.1.3 고지대 엄폐: 아래에서 쏘면 회피 굴림', async () => {
    const { passiveEvade } = await import('.')
    let g = onRoof(game([roof]))
    g = placeUnit(g, 'B-Zergling', formation(getUnit(g, 'B-Zergling'), 12, 3, g.config.board))
    expect(passiveEvade(g, getUnit(g, 'B-Zergling'), getUnit(g, 'A-Marine'), 'ranged')?.en).toMatch(/High Ground/)
  })

  it('7.2·7.2.1: 높이가 다르면 붙어 있어도 교전이 아니다', async () => {
    const { isEngaged } = await import('.')
    let g = onRoof(game([roof]))
    // 지붕 위 해병 (12,12)과 건물 바로 옆 지면 저글링
    g = { ...g, units: g.units.map((u) => (u.uid === 'B-Zergling' ? { ...u, models: [{ ...u.models[0], x: 12, y: 9.4 }] } : u)) }
    g = { ...g, units: g.units.map((u) => (u.uid === 'A-Marine' ? { ...u, models: [{ ...u.models[0], x: 12, y: 10.6 }] } : u)) }
    expect(isEngaged(g, getUnit(g, 'A-Marine'))).toBe(false)
  })

  it('7.1.2 고지대 유효 크기: 지붕 위에서는 크기 2 벽 너머를 본다', () => {
    const lowWall: Terrain = { id: 'w2', kind: 'wall', size: 2, poly: [{ x: 6, y: 7 }, { x: 18, y: 7 }, { x: 18, y: 8 }, { x: 6, y: 8 }] }
    let g = onRoof(game([roof, lowWall]))
    g = placeUnit(g, 'B-Zergling', formation(getUnit(g, 'B-Zergling'), 12, 3, g.config.board))
    expect(rangedTargetProblem(g, getUnit(g, 'A-Marine'), getUnit(g, 'B-Zergling'), rifle as never)).toBeNull()
  })

  it('지붕을 오르내리는 길은 사다리를 지난다', () => {
    const g = game([roof])
    const m = getUnit(g, 'A-Marine')
    // 지붕 위에서 위쪽 지면으로: 사다리(아래 변)로 내려가 돌아간다
    const route = routeToward(g, m, { x: 12, y: 12 }, { x: 12, y: 7 })
    expect(route.some((p) => p.y > 14)).toBe(true)
    expect(Math.hypot(route.at(-1)!.x - 12, route.at(-1)!.y - 7)).toBeLessThan(0.01)
    // 위쪽 지면에서 지붕으로도 사다리를 지난다
    expect(routeToward(g, m, { x: 12, y: 7 }, { x: 12, y: 12 }).some((p) => p.y > 14)).toBe(true)
  })

  it('movement-5: 나머지 모형은 접근 지점을 지나는 대형 연결선으로 다른 높이(지붕)에 놓을 수 있다 (4.4, 8.5.3)', () => {
    const g = game([roof])
    const m = getUnit(g, 'A-Marine')
    const r = m.base.a
    const at = (x: number, y: number, id: number) => ({ ...m.models[0], id, x, y })
    // 대표 모형은 사다리 바로 앞 지면, 나머지 하나는 사다리 바로 안쪽 지붕 위
    const lead = at(12, 14 + r + 0.1, 1)
    expect(linkClear(g, m, lead, at(12, 14 - r - 0.1, 2))).toBe(true)
    // 접근 지점은 3″ 너비: 가운데에서 1.2″ 비켜 넘는 선도 된다
    expect(linkClear(g, m, at(13.2, 14 + r + 0.1, 1), at(13.2, 14 - r - 0.1, 2))).toBe(true)
    // 사다리에서 먼 곳으로 지붕 테두리를 넘는 선은 막힌다
    expect(linkClear(g, m, at(9.5, 14 + r + 0.1, 1), at(9.5, 14 - r - 0.1, 2))).toBe(false)
    // 지붕 위 모형끼리는 이어지고, 사다리 안쪽 모형을 거쳐 대표 모형까지 닿는다
    const sq = { ...m, models: [lead, at(12, 14 - r - 0.1, 2), at(12 + 2 * r + 0.1, 14 - r - 0.1, 3)] }
    expect(checkPlacement(g, sq, sq.models).ok).toBe(true)
  })

  it('접근 지점은 3″ 너비라 구간 끝 쪽으로도 오른다', async () => {
    const { accessSpan } = await import('.')
    const sp = accessSpan(roof, roof.access![0])
    expect(Math.hypot(sp.b.x - sp.a.x, sp.b.y - sp.a.y)).toBeCloseTo(3)
    const g = game([roof])
    const m = getUnit(g, 'A-Marine')
    // 사다리 가운데에서 1″ 옆 아래에서 곧장 위로: 가운데로 돌지 않아 짧다
    const up = travel(g, m, { ...m.models[0], x: 13, y: 16 }, { ...m.models[0], x: 13, y: 12 })
    expect(up).toBeLessThan(4.3)
  })

  it('지붕까지 속도가 모자라면 필요한 거리를 알려 준다', () => {
    let g = game([roof])
    g = placeUnit(g, 'A-Marine', [{ ...getUnit(g, 'A-Marine').models[0], x: 12, y: 19 }])
    const m = getUnit(g, 'A-Marine')
    const need = elevationShort(g, m, { ...m.models[0], x: 12, y: 11 })
    expect(need).toBeGreaterThan(6)
    expect(elevationShort(g, m, { ...m.models[0], x: 12, y: 16 })).toBeNull()
  })

  it('크기 1 상자 위에서는 멈출 수 없다', () => {
    const crate: Terrain = { id: 'c', kind: 'crates', size: 1, poly: [{ x: 3, y: 3 }, { x: 5, y: 3 }, { x: 5, y: 5 }, { x: 3, y: 5 }] }
    const g = game([crate])
    const m = getUnit(g, 'A-Marine')
    expect(checkPlacement(g, m, [{ ...m.models[0], x: 4, y: 4 }]).ok).toBe(false)
  })
})

describe('랩터 변종', () => {
  it('벽을 넘어갈 수는 있지만 벽 위에 멈출 수는 없다', () => {
    const config: GameConfig = {
      board: { w: 24, h: 24 },
      markers: [{ n: 5, x: 22, y: 2 }],
      terrain: [wall],
      mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
      players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
    }
    let g = newGame(config, [{ side: 'B', card: raptorZergling, models: 1 }])
    const id = 'B-' + raptorZergling.id
    g = placeUnit(g, id, formation(getUnit(g, id), 12, 9, g.config.board))
    g = { ...g, phase: 'movement', turn: 'B' }
    const r = getUnit(g, id)
    // 벽을 곧장 넘는다
    expect(travel(g, r, r.models[0], { ...r.models[0], x: 12, y: 15 })).toBeCloseTo(6, 1)
    // 벽 위에는 놓을 수 없다
    expect(checkPlacement(g, r, [{ ...r.models[0], x: 12, y: 12 }]).ok).toBe(false)
  })
})

describe('돌격 나머지 모형', () => {
  it('벽 위에 걸쳐 놓지 않는다', async () => {
    const { overlapsTerrain } = await import('.')
    const config: GameConfig = {
      board: { w: 24, h: 24 },
      markers: [{ n: 5, x: 22, y: 2 }],
      terrain: [wall],
      mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
      players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
    }
    let g = newGame(config, [
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: zergling, models: 8 },
    ])
    // 해병은 벽 바로 아래, 저글링은 그 아래에서 돌격
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 13.2, g.config.board))
    g = placeUnit(g, 'B-Zergling', formation(getUnit(g, 'B-Zergling'), 12, 18, g.config.board))
    const z = getUnit(g, 'B-Zergling')
    const out = chargePlacement(g, z, getUnit(g, 'A-Marine'), 8)
    expect(out).not.toBeNull()
    expect(out!.some((m) => overlapsTerrain(g, z, m))).toBe(false)
  })
})

describe('잔해 (코프룰루 폐허)', () => {
  const rubble: Terrain = { id: 'r', kind: 'grass', look: 'rubble', size: 2, poly: [{ x: 10, y: 12 }, { x: 14, y: 12 }, { x: 14, y: 13 }, { x: 10, y: 13 }] }
  it('부쉬와 같다: 시야는 막고 지나갈 수 있으며 부수기 행동은 없다', async () => {
    const { missionActions, blocksMove } = await import('.')
    const g = game([rubble])
    const m = getUnit(g, 'A-Marine')
    expect(rangedTargetProblem(g, m, getUnit(g, 'B-Zergling'), rifle as Parameters<typeof rangedTargetProblem>[3])).not.toBeNull()
    expect(blocksMove(rubble)).toBe(false)
    expect(missionActions(g, m).some((a) => a.id.startsWith('rubble'))).toBe(false)
  })
})

describe('거대 (LARGE)', () => {
  it('지나가거나 위에 끝난 크기 0·1 지형을 없앤다. 다른 유닛은 그대로', async () => {
    const { siegeTank } = await import('../data/terran/units/siegeTank')
    expect(siegeTank.abilities.some((a) => a.id === 'Large')).toBe(true)
    const low: Terrain = { id: 'b', kind: 'barricade', size: 1, poly: [{ x: 4, y: 10 }, { x: 8, y: 10 }, { x: 8, y: 10.6 }, { x: 4, y: 10.6 }] }
    const config: GameConfig = {
      board: { w: 24, h: 24 },
      markers: [{ n: 5, x: 22, y: 2 }],
      terrain: [low],
      mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
      players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
    }
    let g = newGame(config, [{ side: 'A', card: siegeTank, models: 1 }, { side: 'A', card: marine, models: 1 }])
    const tank = g.units.find((u) => u.card.id === siegeTank.id)!.uid
    g = placeUnit(g, tank, formation(getUnit(g, tank), 6, 14, g.config.board))
    expect(checkPlacement(g, getUnit(g, tank), formation(getUnit(g, tank), 6, 10.3, g.config.board)).ok).toBe(true)
    g = placeUnit(g, tank, formation(getUnit(g, tank), 6, 6, g.config.board))
    expect(g.config.terrain).toHaveLength(0)
    expect(g.log.at(-1)?.ko).toMatch(/거대/)
    const g2 = placeUnit(newGame(config, [{ side: 'A', card: marine, models: 1 }]), 'A-Marine', formation(getUnit(newGame(config, [{ side: 'A', card: marine, models: 1 }]), 'A-Marine'), 6, 14, config.board))
    expect(placeUnit(g2, 'A-Marine', formation(getUnit(g2, 'A-Marine'), 6, 6, config.board)).config.terrain).toHaveLength(1)
  })
})

describe('공중 이동 (11장 FLYING)', () => {
  it('대표 모형은 지점에서 지점으로: 사이의 다른 모형(공중 포함)과 지형을 돌아가지 않는다', async () => {
    const { raven } = await import('../data/terran/units/raven')
    const config: GameConfig = {
      board: { w: 24, h: 24 },
      markers: [{ n: 5, x: 22, y: 2 }],
      terrain: [wall],
      mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
      players: { A: { name: 'T', race: 'Terran' }, B: { name: 'T', race: 'Terran' } },
    }
    let g = newGame(config, [
      { side: 'A', card: raven, models: 1 },
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: raven, models: 1 },
    ])
    g = placeUnit(g, 'A-Raven', formation(getUnit(g, 'A-Raven'), 4, 18, g.config.board))
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 4, 14, g.config.board))
    g = placeUnit(g, 'B-Raven', formation(getUnit(g, 'B-Raven'), 9, 18, g.config.board))
    g = { ...g, phase: 'movement', turn: 'A' }
    const r = getUnit(g, 'A-Raven')
    // 아군 지상 모형 위로 곧장
    expect(travel(g, r, r.models[0], { ...r.models[0], x: 4, y: 10 })).toBeCloseTo(8, 5)
    // 다른 공중 모형 위로도 곧장 (끝 자리는 그 모형에서 떨어져 있다)
    const to = { ...r.models[0], x: 4 + 7, y: 18 - 7 }
    expect(travel(g, r, r.models[0], { ...r.models[0], x: 15, y: 18 })).toBeCloseTo(11, 5)
    expect(travel(g, r, r.models[0], to)).toBeCloseTo(Math.hypot(7, 7), 5)
  })
})

describe('공식 로스트 템플 고지대 (사용자 2026-12-21)', () => {
  it('경사로 끝이 접근 지점이고, 경사로 위에는 다른 지형이 없다', { timeout: 20000 }, () => {
    const markers = [{ x: 12, y: 12 }, { x: 42, y: 12 }, { x: 27, y: 18 }, { x: 12, y: 24 }, { x: 42, y: 24 }]
    let seen = 0
    for (let s = 1; s < 40; s++) {
      const ts = terrainLayout({ w: 54, h: 36 }, markers, s, 'lostTemple').terrain
      for (const t of ts.filter((x) => x.ramps)) {
        seen++
        expect(t.access?.length).toBe(t.ramps!.length)
        for (const ap of t.access!) expect(edgeDist(ap, t.poly)).toBeLessThan(1e-6)
        for (const r of t.ramps!) {
          // 경사로 위쪽 변의 가운데가 접근 지점
          const top = { x: (r[0].x + r[1].x) / 2, y: (r[0].y + r[1].y) / 2 }
          expect(Math.min(...t.access!.map((ap) => Math.hypot(ap.x - top.x, ap.y - top.y)))).toBeLessThan(1e-6)
          for (const o of ts) if (o !== t) expect(polyGap(r, o.poly)).toBeGreaterThan(0.1)
        }
      }
    }
    expect(seen).toBeGreaterThan(0)
  })
  it('고지대 조각은 뒤집히지 않는다 (사용자 2026-12-21: 현실에서 반전될 리 없다)', () => {
    const area = (ps: { x: number; y: number }[]) => ps.reduce((s, p, i) => { const q = ps[(i + 1) % ps.length]; return s + p.x * q.y - q.x * p.y }, 0)
    const signs = new Set<number>()
    for (const zones of [undefined, [{ side: 'A' as const, poly: [[0, 0], [54, 0], [54, 6], [0, 6]] as [number, number][] }, { side: 'B' as const, poly: [[0, 30], [54, 30], [54, 36], [0, 36]] as [number, number][] }]])
      for (let s = 1; s < 20; s++)
        for (const t of terrainLayout({ w: 54, h: 36 }, [{ x: 27, y: 18 }], s, 'lostTemple', zones).terrain) if (t.ramps) signs.add(Math.sign(area(t.poly)))
    expect([...signs]).toHaveLength(1)
  }, 30000)
})

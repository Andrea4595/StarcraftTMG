import { it, expect } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { newGame, placeUnit, formation, getUnit, chargePlacement, chargePlacementAimed, chargeLeadSpots, chargeLeadAt, resolveMarkers, baseDist, type GameConfig, type Game, type Model } from '.'
const fl = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const cfg = (mx: number, my: number): GameConfig => ({ board: { w: 24, h: 24 }, markers: [{ n: 1, x: mx, y: my }], mission: { id: 'frontlines', name: fl.name, side: fl.sides.skirmish }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } })
const place = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
/** 저글링(위, y 5)이 해병(가운데, y 11.5)에게 돌격. 마커는 해병 뒤쪽 */
function scene(mx: number, my: number) {
  let g = newGame(cfg(mx, my), [{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 6 }])
  g = place(g, 'A-Marine', 12, 11.5)
  g = place(g, 'B-Zergling', 12, 5)
  return g
}
const contests = (g: Game, ms: Model[]) => resolveMarkers(placeUnit(g, 'B-Zergling', ms)).some((r) => r.contest.some((c) => c.unit.uid === 'B-Zergling'))

it('8.7.7 돌격: 굴림이 길면 대상 옆을 돌아 마커를 경합하는 자리로 붙는다', () => {
  const g = scene(12, 17)
  const zl = getUnit(g, 'B-Zergling')
  const mar = getUnit(g, 'A-Marine')
  const near = chargePlacement(g, zl, mar, 10)!
  const aimed = chargePlacementAimed(g, zl, mar, 10)!
  expect(contests(g, near)).toBe(false)
  expect(contests(g, aimed.models)).toBe(true)
  expect(aimed.aim).toEqual([1])
  // 규칙대로: 굴림 거리 안, 대상과 베이스 접촉 (8.7.7 3~4단계)
  expect(aimed.pose.cost).toBeLessThanOrEqual(10 + 1e-6)
  expect(Math.min(...mar.models.map((n) => baseDist(aimed.models[0], zl.base, n, mar.base)))).toBeLessThan(0.05)
})

it('8.7.7 돌격: 굴림이 짧으면 돌아 들어갈 수 없어 가까운 자리 그대로', () => {
  const g = scene(12, 17)
  const zl = getUnit(g, 'B-Zergling')
  const mar = getUnit(g, 'A-Marine')
  const aimed = chargePlacementAimed(g, zl, mar, 4)!
  expect(aimed.aim).toBeUndefined()
  expect(aimed.models).toEqual(chargePlacement(g, zl, mar, 4))
})

it('8.7.7 돌격: 마커와 상관없으면 가장 짧게 닿는 자리 (기존 자동 배치와 같다)', () => {
  const g = scene(3, 21)
  const zl = getUnit(g, 'B-Zergling')
  const mar = getUnit(g, 'A-Marine')
  const aimed = chargePlacementAimed(g, zl, mar, 10)!
  expect(aimed.aim).toBeUndefined()
  expect(aimed.models).toEqual(chargePlacement(g, zl, mar, 10))
})

it('8.7.7 돌격 자리 고치기: 갈 수 있는 자리 점 중 하나를 누르면 대표 모형이 그리로 간다', () => {
  const g = scene(12, 17)
  const spots = chargeLeadSpots(g, 'B-Zergling', 'A-Marine', 10)
  expect(spots.length).toBeGreaterThan(10)
  // 해병 뒤쪽(아래) 점
  const back = spots.reduce((a, b) => (b.y > a.y ? b : a))
  expect(back.y).toBeGreaterThan(11.5)
  const r = chargeLeadAt(g, 'B-Zergling', 'A-Marine', 10, back)
  expect('models' in r).toBe(true)
  expect((r as { models: Model[] }).models[0].y).toBeGreaterThan(11.5)
  // 굴림이 짧으면 뒤쪽 점이 없다
  expect(Math.max(...chargeLeadSpots(g, 'B-Zergling', 'A-Marine', 4).map((p) => p.y))).toBeLessThan(11.5)
})

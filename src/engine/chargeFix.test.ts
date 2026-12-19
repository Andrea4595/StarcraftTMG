import { it, expect } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { newGame, placeUnit, formation, getUnit, chargePlacement, chargeLeadAt, chargeRestAt, baseDist, ENGAGE, withinCohesion, type GameConfig, type Game, type Model } from '.'
const fl = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = { board: { w: 24, h: 16 }, markers: [], mission: { id: 'frontlines', name: fl.name, side: fl.sides.skirmish }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } }
const place = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))

function charged() {
  let g = newGame(config, [{ side: 'A', card: marine, models: 6 }, { side: 'B', card: zergling, models: 6 }])
  g = place(g, 'A-Marine', 12, 11)
  g = place(g, 'B-Zergling', 12, 4)
  const before = g
  const auto = chargePlacement(g, getUnit(g, 'B-Zergling'), getUnit(g, 'A-Marine'), 10)!
  return { before, after: placeUnit(g, 'B-Zergling', auto), auto }
}

it('돌격 뒤 조정: 대표 모형은 돌격 거리 안 베이스 접촉 자리로만 (8.7.7)', () => {
  const { before, auto } = charged()
  const mar = getUnit(before, 'A-Marine')
  // 다른 해병 옆을 누르면 그 근처 접촉 자리로
  const far = mar.models[mar.models.length - 1]
  const r = chargeLeadAt(before, 'B-Zergling', 'A-Marine', 10, { x: far.x, y: far.y - 0.6 })
  expect('models' in r).toBe(true)
  const ms = (r as { models: Model[] }).models
  expect(ms[0].id).toBe(auto[0].id)
  const zl = getUnit(before, 'B-Zergling')
  expect(Math.min(...mar.models.map((n) => baseDist(ms[0], zl.base, n, mar.base)))).toBeLessThan(0.05)
  // 판 반대편은 안 된다
  const bad = chargeLeadAt(before, 'B-Zergling', 'A-Marine', 10, { x: 2, y: 2 })
  expect('models' in bad).toBe(false)
})

it('돌격 뒤 조정: 나머지 모형은 대형 안 빈자리로, 대형 밖은 거절', () => {
  const { after, auto } = charged()
  const zl = getUnit(after, 'B-Zergling')
  const lead = auto[0]
  const ok = chargeRestAt(after, 'B-Zergling', 'A-Marine', auto, 3, { x: lead.x + 1.6, y: lead.y - 1.2 })
  expect('models' in ok).toBe(true)
  const ms = (ok as { models: Model[] }).models
  expect(withinCohesion(zl, ms[0], ms[3])).toBe(true)
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) expect(baseDist(ms[i], zl.base, ms[j], zl.base)).toBeGreaterThan(-0.02)
  const out = chargeRestAt(after, 'B-Zergling', 'A-Marine', auto, 3, { x: lead.x, y: lead.y - 8 })
  expect('models' in out).toBe(false)
  expect(ENGAGE).toBe(1)
})

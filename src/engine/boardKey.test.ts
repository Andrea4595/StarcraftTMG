import { expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { chargePoses } from './charge'
import { boardKey, formation, getUnit, newGame, placeUnit, type Game, type GameConfig } from '.'

const fl = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const cfg: GameConfig = { board: { w: 24, h: 24 }, markers: [{ n: 1, x: 12, y: 17 }], mission: { id: 'frontlines', name: fl.name, side: fl.sides.skirmish }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } }
const place = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
function scene(zy: number) {
  let g = newGame(cfg, [{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 6 }])
  g = place(g, 'A-Marine', 12, 11.5)
  return place(g, 'B-Zergling', 12, zy)
}

it('배치 지문: 판 객체가 달라도 배치가 같으면 같고, 모형이 움직이면 다르다', () => {
  const a = scene(5)
  const b = { ...a, units: a.units.map((u) => ({ ...u })) }
  expect(boardKey(b)).toBe(boardKey(a))
  expect(boardKey(scene(4))).not.toBe(boardKey(a))
})

it('돌격 자리: 같은 배치의 판 복사본은 같은 자리를 다시 쓰고, 처음 계산한 것과 같다', () => {
  const a = scene(5)
  const first = chargePoses(a, getUnit(a, 'B-Zergling'), getUnit(a, 'A-Marine'), 12)
  expect(first.length).toBeGreaterThan(0)
  const b = { ...a, units: a.units.map((u) => ({ ...u })) }
  expect(chargePoses(b, getUnit(b, 'B-Zergling'), getUnit(b, 'A-Marine'), 12)).toBe(first)
  // 다른 배치면 새로 계산한다
  const c = scene(4)
  expect(chargePoses(c, getUnit(c, 'B-Zergling'), getUnit(c, 'A-Marine'), 12)).not.toBe(first)
})

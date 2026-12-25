import { afterEach, describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { MISSION_CARDS } from '../data/scenario'
import { aiOptions, newGame, type Game } from '.'
import { setAiParams } from './aiParams'

/**
 * 사람 수 비교 (2026-12-25): 공세 단계에 사람이 쏜 자리의 39%에서 AI는 쏘지 않고 마커로 질주했다.
 * 장면: 공세 단계, 아직 쏘지 않은 적 해병 두 부대가 우리 해병을 쏠 수 있다. 앞의 빈 마커로 질주할 수도, 지금 쏠 수도 있다.
 */
const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const place = (g: Game, uid: string, x: number, y: number): Game => ({ ...g, units: g.units.map((u) => (u.uid === uid ? { ...u, onField: true, models: u.models.map((m, i) => ({ ...m, x: x + i * 1.1, y })) } : u)) })
function scene(): Game {
  let g = newGame(
    { board: { w: 54, h: 36 }, markers: [{ n: 1, x: 27, y: 12 }], mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'T2', race: 'Terran' } } },
    [{ side: 'A', card: marine, models: 6 }, { side: 'A', card: marine, models: 6 }, { side: 'B', card: marine, models: 6 }],
  )
  g = place(g, 'A-Marine', 21, 6)
  g = place(g, 'A-Marine-2', 28, 6)
  g = place(g, 'B-Marine', 24, 17)
  return { ...g, phase: 'assault', turn: 'B', round: 2 }
}
const top = (g: Game) => aiOptions(g, 'B', 'B-Marine').sort((a, b) => b.weight - a.weight)[0].plan.kind

describe('공세 단계 마커 몫 (assaultMarker, markerHold)', () => {
  afterEach(() => setAiParams({}))

  it('아직 쏘지 않은 적이 노리는 마커로 질주하기보다 먼저 쏜다', () => {
    setAiParams({ B: { assaultMarker: 1, markerHold: 0 } })
    expect(top(scene())).toBe('move')
    setAiParams({})
    expect(top(scene())).toBe('shoot')
  })
})

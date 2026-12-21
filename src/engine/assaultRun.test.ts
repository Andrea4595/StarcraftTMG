import { describe, expect, it, afterEach } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { marauder } from '../data/terran/units/marauder'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { aiOptions, formation, getUnit, newGame, placeUnit, type Game, type GameConfig, type UnitSetup } from '.'
import { setAiParams } from './aiParams'
import { pinMarker } from './ai'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[], markers = [{ n: 5, x: 15, y: 15 }]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers,
    terrain: [],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
  }
  return { ...newGame(config, units, { A: [], B: [] }), phase: 'assault', turn: 'A', round: 2 }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const weight = (g: Game, uid: string, kind: string) => aiOptions(g, 'A', uid).filter((o) => o.plan.kind === kind).reduce((n, o) => Math.max(n, o.weight), 0)

afterEach(() => setAiParams({}))

describe('공세 단계 판단 (사용자 2026-12-21)', () => {
  it("달리기: 다음 이동으로 닿는 적을 '사거리에 둔다'는 점수로 달리지 않는다", () => {
    // 해병(사거리 12, 속도 4)에서 18″ 떨어진 적: 다음 이동 단계에 걸어서 사거리에 든다. 마커는 멀리
    const g0 = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }], [{ n: 5, x: 2, y: 28 }])
    const g = put(put(g0, 'A-Marine', 15, 26), 'B-Zergling', 15, 8)
    setAiParams({ A: { runRange: 0 } })
    const before = weight(g, 'A-Marine', 'move')
    setAiParams({ A: { runRange: 1 } })
    const after = weight(g, 'A-Marine', 'move')
    expect(before).toBeGreaterThan(2)
    expect(after).toBeLessThan(before - 2)
  })

  it('마커를 다투는 탱커형 사격 유닛(불곰)은 마커 위의 적에게 붙어 사격을 피하는 쪽을 더 쳐준다', () => {
    const g0 = setup([
      { side: 'A', card: marauder, models: 2 },
      { side: 'B', card: zergling, models: 4 },
      { side: 'B', card: marine, models: 4 },
    ])
    // 불곰은 마커 위, 저글링도 마커 곁(교전 아님), 적 해병은 쏠 수 있는 거리
    let g = put(g0, 'A-Marauder', 15, 17.5)
    g = put(g, 'B-Zergling', 15, 11)
    g = put(g, 'B-Marine', 15, 4)
    expect(pinMarker(g, getUnit(g, 'A-Marauder'))?.n).toBe(5)
    setAiParams({ A: { tankPin: 0 } })
    const off = weight(g, 'A-Marauder', 'charge')
    setAiParams({ A: { tankPin: 1 } })
    const on = weight(g, 'A-Marauder', 'charge')
    expect(on).toBeGreaterThan(off + 0.2)
  })

  it('탱커형이 아니거나 마커를 다투지 않으면 그대로', () => {
    const g0 = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }])
    const g = put(put(g0, 'A-Marine', 15, 16), 'B-Zergling', 15, 12.5)
    expect(pinMarker(g, getUnit(g, 'A-Marine'))).toBeUndefined()
  })
})

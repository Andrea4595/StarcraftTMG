/**
 * 소환된 유닛이 기다리는 부모는 공세 단계에 먼저 활성화한다 (2026-12-28 자동 대전: 부패주둥이 바퀴가 늦게 움직여 애바퀴가 돌격도 못 하고 격추)
 */
import { afterEach, describe, expect, it } from 'vitest'
import { corpserRoach } from '../data/zerg/units/corpserRoach'
import { roachling } from '../data/zerg/units/roachling'
import { marine } from '../data/terran/units/marine'
import { MISSION_CARDS } from '../data/scenario'
import { setAiParams } from './aiParams'
import { addFlag, formation, getUnit, newGame, placeUnit, type Game, type GameConfig, type UnitSetup } from '.'
import { aiOptions } from './ai'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'Z', race: 'Zerg' }, B: { name: 'T', race: 'Terran' } },
  }
  return { ...newGame(config, units, { A: [], B: [] }), phase: 'assault', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const best = (g: Game, uid: string) => Math.max(...aiOptions(g, 'A').filter((o) => (o.plan.kind === 'ability' ? o.plan.option.unit : (o.plan as { unit?: string }).unit) === uid).map((o) => o.weight))

describe('소환물이 기다리는 부모 먼저 (kidFirst)', () => {
  afterEach(() => setAiParams({}))
  it('애바퀴가 돌격할 수 있으면 부패주둥이 바퀴의 선택지가 그만큼 무거워진다', () => {
    let g = setup([{ side: 'A', card: corpserRoach, models: 1 }, { side: 'A', card: roachling, models: 3 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(put(g, 'A-Corpser (Roach)', 12, 24), 'A-Roachling', 15, 14), 'B-Marine', 15, 9)
    g = addFlag(g, 'A-Roachling', 'parent:A-Corpser (Roach)')
    const on = best(g, 'A-Corpser (Roach)')
    setAiParams({ A: { kidFirst: 0 } })
    const off = best(g, 'A-Corpser (Roach)')
    expect(on).toBeGreaterThan(off + 0.3)
  })
})

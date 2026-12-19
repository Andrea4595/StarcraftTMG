/** 번개 질주 (아르타니스): 두 번째 돌격도 돌격 굴림을 한다 (8.7.7) */
import { describe, expect, it } from 'vitest'
import { artanis } from '../data/protoss/units/artanis'
import { marine } from '../data/terran/units/marine'
import { goliath } from '../data/terran/units/goliath'
import { MISSION_CARDS } from '../data/scenario'
import { applyCommand, formation, getUnit, newGame, pendingDash, placeUnit, seeded, setEngineRng, type ChargeRoll, type FlowHooks, type Game, type GameConfig } from '.'

const fl = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = { id: 'pay', resource: 1, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
const config: GameConfig = { board: { w: 30, h: 30 }, markers: [], mission: { id: 'frontlines', name: fl.name, side: fl.sides.skirmish }, players: { A: { name: 'P', race: 'Protoss' }, B: { name: 'T', race: 'Terran' } } }
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))

describe('번개 질주', () => {
  it('두 번째 돌격도 주사위를 굴려 보여 준다', async () => {
    let g = newGame(config, [{ side: 'A', card: artanis, models: 1 }, { side: 'B', card: marine, models: 2 }, { side: 'B', card: goliath, models: 1 }], { A: [PAY, PAY, PAY], B: [PAY] })
    g = { ...put(put(put(g, 'A-Artanis', 15, 22), 'B-Marine', 15, 19), 'B-Goliath', 20, 18), phase: 'assault', turn: 'A', passed: [] }
    const shown: ChargeRoll[] = []
    const h: FlowHooks = {
      ask: (_s, trig, options) => (trig.kind === 'chargeDone' ? (options.find((o) => o.ability.id === 'Lightning Dash') ?? null) : null),
      showCharge: async (_g, roll) => {
        shown.push(roll)
      },
    }
    const prev = setEngineRng(seeded(3))
    let x = await applyCommand(h, g, { t: 'charge', side: 'A', unit: 'A-Artanis', target: 'B-Marine' })
    expect(pendingDash(x, 'A-Artanis')).toContain('B-Goliath')
    x = await applyCommand(h, x, { t: 'charge', side: 'A', unit: 'A-Artanis', target: 'B-Goliath' })
    setEngineRng(prev)
    expect(shown.map((r) => r.target)).toEqual(['B-Marine', 'B-Goliath'])
    expect(shown[1].die).toBeGreaterThanOrEqual(1)
  })
})

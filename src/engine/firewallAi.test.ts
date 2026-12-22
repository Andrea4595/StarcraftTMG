/**
 * AI 화염 벽 (화염 증폭기): 전개·이동한 뒤 돌격해 올 근접형 앞에 깐다 (사용자 2026-12-22: 광전사 막기·아군 보호).
 * 예비대에 있는 근접형도 진입 경계에서 나와 돌격할 길로 본다.
 */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { firebat } from '../data/terran/units/firebat'
import { zealot } from '../data/protoss/units/zealot'
import { stalker } from '../data/protoss/units/stalker'
import { MISSION_CARDS } from '../data/scenario'
import { formation, getUnit, newGame, placeUnit, type Game, type GameConfig, type UnitSetup } from '.'
import { aiAfterAction } from './ai'
import { fireWallSpot } from './barrierAi'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = { id: 'pay', resource: 1, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
function setup(units: UnitSetup[]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 28 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: 'Terran' }, B: { name: 'B', race: 'Protoss' } },
  }
  return { ...newGame(config, units, { A: [PAY, PAY, PAY], B: [PAY, PAY, PAY] }), phase: 'movement', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const gauntlets = { ability: firebat.upgrades.find((u) => u.ability.id === 'Incinerator Gauntlets')!.ability }

describe('AI 화염 벽', () => {
  it('예비대 광전사가 나와 돌격할 길 앞에, 전개한 뒤 깐다', () => {
    let g = setup([{ side: 'A', card: firebat, models: 1, upgrades: [gauntlets] }, { side: 'A', card: marine, models: 3 }, { side: 'B', card: zealot, models: 2 }])
    g = put(put(g, 'A-Firebat', 15, 11), 'A-Marine', 15, 16)
    const o = aiAfterAction(g, 'A-Firebat')
    expect(o?.ability.id).toBe('Incinerator Gauntlets')
    // 광전사가 들어올 위쪽 (y=0 진입 경계와 해병 사이)
    const tk = fireWallSpot(g, getUnit(g, 'A-Firebat'), 4)!.tk
    expect(tk.y).toBeLessThan(11)
  })
  it('돌격해 올 근접형이 없으면 아낀다', () => {
    let g = setup([{ side: 'A', card: firebat, models: 1, upgrades: [gauntlets] }, { side: 'A', card: marine, models: 3 }, { side: 'B', card: stalker, models: 1 }])
    g = put(put(put(g, 'A-Firebat', 15, 25), 'A-Marine', 15, 27), 'B-Stalker', 15, 2)
    expect(aiAfterAction(g, 'A-Firebat')?.ability.id).not.toBe('Incinerator Gauntlets')
  })
})

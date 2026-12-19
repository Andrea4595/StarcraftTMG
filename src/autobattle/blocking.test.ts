import { describe, expect, it } from 'vitest'
import { zergling } from '../data/zerg/units/zergling'
import { zealot } from '../data/protoss/units/zealot'
import { sentry } from '../data/protoss/units/sentry'
import { MISSION_CARDS } from '../data/scenario'
import { formation, getUnit, newGame, placeUnit, type Game, type GameConfig } from '../engine'
import { findBlocks } from './blocking'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 24, h: 24 },
  markers: [{ n: 5, x: 12, y: 2 }],
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
  players: { A: { name: 'Z', race: 'Zerg' }, B: { name: 'P', race: 'Protoss' } },
}

function game(): Game {
  let g = newGame(config, [
    { side: 'A', card: zergling, models: 1 },
    { side: 'B', card: zealot, models: 1 },
    { side: 'B', card: sentry, models: 1 },
  ])
  const put = (uid: string, x: number, y: number) => {
    g = placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
  }
  put('A-Zergling', 12, 18)
  put('B-Zealot', 12, 10)
  put('B-Sentry', 20, 4)
  return { ...g, phase: 'assault', turn: 'A' }
}

describe('차단 기여', () => {
  it('역장이 돌격 길을 막으면 놓은 파수기 몫으로 센다', () => {
    const g0 = game()
    expect(findBlocks(g0, 'A-Zergling')).toEqual([])
    // 저글링과 광전사 사이에 역장 벽
    const tokens = [-3, -1.5, 0, 1.5, 3].map((dx) => ({ kind: 'forceField' as const, side: 'B' as const, x: 12 + dx, y: 14, owner: 'B-Sentry' }))
    const g = { ...g0, tokens }
    const found = findBlocks(g, 'A-Zergling')
    expect(found.length).toBeGreaterThan(0)
    expect(found.every((b) => b.blocker.owner === 'B-Sentry' && b.kind === 'charge' && b.hp > 0)).toBe(true)
  })
})

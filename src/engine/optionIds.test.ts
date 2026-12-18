/**
 * 선택지 id는 능력·대상·순번으로만 정한다: 안내 문구가 바뀌어도 이어 하기·대전 기록·기록 재생이 그대로 맞는다.
 * 예전 기록(문구가 들어간 id)도 legacyId로 찾는다.
 */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { activeOptions, formation, getUnit, newGame, placeUnit, type Game, type GameConfig } from '.'
import { findActive } from './commands'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = { id: 'pay', resource: 3, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
function game(): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: 'Terran' }, B: { name: 'B', race: 'Zerg' } },
  }
  const up = marine.upgrades.find((u) => u.ability.id === 'Combat Shield')!
  let g = newGame(config, [{ side: 'A', card: marine, models: 5, upgrades: [{ ability: up.ability }] }, { side: 'B', card: zergling, models: 4 }], { A: [PAY], B: [PAY] })
  g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 15, 24, g.config.board))
  g = placeUnit(g, 'B-Zergling', formation(getUnit(g, 'B-Zergling'), 15, 14, g.config.board))
  return { ...g, phase: 'movement', turn: 'A' }
}

describe('선택지 id', () => {
  it('능력 id에는 안내 문구가 들어가지 않고, 같은 능력·대상이면 순번으로 나뉜다', () => {
    const g = game()
    const os = activeOptions(g, 'A-Marine')
    expect(os.length).toBeGreaterThan(0)
    for (const o of os) {
      expect(o.id).not.toContain(o.summary.en)
      expect(o.id).toMatch(/:#\d+(:consume)?$/)
    }
    expect(new Set(os.map((o) => o.id)).size).toBe(os.length)
  })

  it('예전 기록의 id(문구 포함)로도 같은 선택지를 찾는다', () => {
    const g = game()
    const o = activeOptions(g, 'A-Marine')[0]
    expect(findActive(g, 'A-Marine', `A-Marine:${o.ability.id}:${o.target ?? ''}:${o.summary.en}`).id).toBe(o.id)
    expect(findActive(g, 'A-Marine', o.id).id).toBe(o.id)
  })
})

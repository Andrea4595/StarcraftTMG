import { describe, expect, it } from 'vitest'
import { raven } from '../data/terran/units/raven'
import { artanis } from '../data/protoss/units/artanis'
import { zealot } from '../data/protoss/units/zealot'
import { MISSION_CARDS } from '../data/scenario'
import type { UnitCard } from '../types'
import { activeOptions, formation, getUnit, newGame, placeUnit, type Game, type GameConfig, type UnitSetup } from '.'
import { setAiParams } from './aiParams'

// 사용자 2026-12-25: 추적 미사일 대상 = 사실상 최우선 처리 대상. 광물을 많이 쓴 유닛이 핵심이고, 영웅은 그 이상이다
const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    terrain: [],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'P', race: 'Protoss' } },
  }
  const cards = { A: Array.from({ length: 4 }, (_, i) => ({ key: 'pay' + i, card: { resource: 3, isUnique: false, cardAbilities: [], name: { ko: 'x', en: 'x' } } as never, ready: true })), B: [] }
  return { ...newGame(config, units), phase: 'movement', turn: 'A', cards }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const up = (card: UnitCard, id: string) => ({ ability: card.upgrades.find((u) => u.ability.id === id)!.ability })

describe('추적 미사일: 최우선 처리 대상 (사용자 2026-12-25)', () => {
  const scene = () => {
    const g = setup([
      { side: 'A', card: raven, models: 1, upgrades: [up(raven, 'Seeker Missile')] },
      { side: 'B', card: artanis, models: 1 },
      { side: 'B', card: zealot, models: 4 },
    ])
    return put(put(put(g, 'A-Raven', 15, 20), 'B-Artanis', 12, 14), 'B-Zealot', 18, 14)
  }
  const weightOn = (g: Game, t: string) => activeOptions(g, 'A-Raven').find((x) => x.ability.id === 'Seeker Missile' && x.target === t)!.weight

  it('영웅을 광전사 무리보다 먼저 노린다', () => {
    const g = scene()
    expect(weightOn(g, 'B-Artanis')).toBeGreaterThan(weightOn(g, 'B-Zealot'))
  })
  it('seekPriority 0이면 예전 피해 가치로 고른다 (광전사 무리)', () => {
    setAiParams({ A: { seekPriority: 0 } })
    try {
      const g = scene()
      expect(weightOn(g, 'B-Zealot')).toBeGreaterThan(weightOn(g, 'B-Artanis'))
    } finally {
      setAiParams({})
    }
  })
})

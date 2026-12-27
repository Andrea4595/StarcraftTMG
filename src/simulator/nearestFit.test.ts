import { describe, expect, it } from 'vitest'
import { marauder } from '../data/terran/units/marauder'
import { raven } from '../data/terran/units/raven'
import { MISSION_CARDS } from '../data/scenario'
import { checkLead, getUnit, newGame, placeUnit, type GameConfig } from '../engine'
import { nearestFit } from './nearestFit'

const fl = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 36, h: 36 },
  markers: [],
  terrain: [],
  mission: { id: 'frontlines', name: fl.name, side: fl.sides.skirmish },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
}

function setup(terrain: GameConfig['terrain'] = [], my = 22.2) {
  let g = newGame({ ...config, terrain }, [
    { side: 'A', card: raven, models: 1 },
    { side: 'A', card: marauder, models: 2 },
  ])
  g = placeUnit(g, 'A-Raven', [{ ...getUnit(g, 'A-Raven').models[0], x: 18, y: 26, rot: 0 }], 'place')
  const mu = getUnit(g, 'A-Marauder')
  g = placeUnit(g, mu.uid, mu.models.map((m, i) => ({ ...m, x: 20.2 + i * 2.2, y: my })), 'place')
  g = { ...g, phase: 'movement', turn: 'A' }
  return { g, u: getUnit(g, 'A-Raven') }
}

describe('돌린 밤까마귀를 막힌 자리에 누르면 바로 옆 빈자리로 (사용자 제보 2026-12-27)', () => {
  it('0°면 불곰이 막대 사이 귀퉁이에 들어가 그 자리에 놓이고, 15°면 막대가 걸리지만 0.3″ 옆이 비어 있다', () => {
    const { g, u } = setup()
    const at = { ...u.models[0], x: 19.1, y: 23.4 }
    expect(checkLead(g, u, { ...at, rot: 0 }, 'move').ok).toBe(true)
    const turned = { ...at, rot: Math.PI / 12 }
    expect(checkLead(g, u, turned, 'move').ok).toBe(false)
    const near = nearestFit(turned, (m) => checkLead(g, u, m, 'move'))
    expect(near).not.toBeNull()
    expect(Math.hypot(near!.m.x - at.x, near!.m.y - at.y)).toBeLessThan(0.45)
    expect(near!.m.rot).toBe(turned.rot)
  })

  it('벽 바로 옆을 누르면 막대 끝이 벽에 닿는 자리까지만 비켜 붙는다', () => {
    const { g, u } = setup([{ id: 'w', kind: 'wall', size: 2, poly: [{ x: 20, y: 17 }, { x: 20.6, y: 17 }, { x: 20.6, y: 25 }, { x: 20, y: 25 }] }], 32)
    for (const deg of [0, 15, 30]) {
      const at = { ...u.models[0], x: 19.3, y: 21.5, rot: (deg * Math.PI) / 180 }
      expect(checkLead(g, u, at, 'move').ok).toBe(false)
      const near = nearestFit(at, (m) => checkLead(g, u, m, 'move'))
      expect(near).not.toBeNull()
      // 벽에서 막대 끝까지 0.3″도 안 떨어진다 (예전엔 온 길을 따라 한참 물러났다)
      expect(near!.m.x).toBeGreaterThan(20 - 1.97 - 0.3)
    }
  })

  it('둘레에 빈자리가 없으면 null', () => {
    const { u } = setup()
    expect(nearestFit({ ...u.models[0], x: 21.3, y: 22.2, rot: 0.3 }, () => ({ ok: false, ko: '', en: '' }))).toBeNull()
  })
})

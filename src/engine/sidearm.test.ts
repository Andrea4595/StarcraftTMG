import { describe, expect, it } from 'vitest'
import { goliath } from '../data/terran/units/goliath'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { aiFollowUpAttack, getUnit, newGame, remainingWeapons, weaponsFor, type Game } from '.'

const markers = [{ n: 5, x: 27, y: 18 }]
const place = (g: Game, uid: string, x: number, y: number): Game => ({ ...g, units: g.units.map((u) => (u.uid === uid ? { ...u, onField: true, models: u.models.map((m, i) => ({ ...m, x: x + i * 1.1, y })) } : u)) })

describe('보조 무기 (SIDEARM)', () => {
  it('주 무기를 쓴 뒤에도 보조 무기는 남고, 자동 상대는 이어서 쏜다', () => {
    const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
    let g = newGame(
      { board: { w: 54, h: 36 }, markers, mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } },
      [{ side: 'A', card: goliath, models: 1 }, { side: 'B', card: zergling, models: 6 }],
    )
    g = { ...place(place(g, 'A-Goliath', 10, 10), 'B-Zergling', 10, 15), phase: 'assault' }
    const u = getUnit(g, 'A-Goliath')
    const all = weaponsFor(u, 'Assault').map((w) => w.id)
    const side = weaponsFor(u, 'Assault').filter((w) => w.stat.keyword.some((k) => k.name === 'SIDEARM')).map((w) => w.id)
    const main = all.find((id) => !side.includes(id))
    expect(side.length).toBeGreaterThan(0)
    if (main) {
      const left = remainingWeapons(g, u, [main]).map((w) => w.id)
      expect(left).toEqual(side)
    }
    const plan = aiFollowUpAttack(g, 'A-Goliath', main ? [main] : [], () => 0)
    expect(plan?.kind).toBe('shoot')
  })
})

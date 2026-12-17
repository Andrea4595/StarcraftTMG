import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { firingModels, getUnit, newGame, type Game } from '.'

const markers = [{ n: 5, x: 27, y: 18 }]
const place = (g: Game, uid: string, x: number, y: number): Game => ({ ...g, units: g.units.map((u) => (u.uid === uid ? { ...u, onField: true, models: u.models.map((m, i) => ({ ...m, x: x + i * 1.1, y })) } : u)) })
const up = (id: string) => {
  const u = marine.upgrades.find((x) => x.ability.id === id)!
  return { ability: u.ability, forId: u.forId }
}

describe('전문가 무기 (SPECIALIST, 9.1.7)', () => {
  it('AGG-12·로켓 발사기는 모형 하나씩만 쓰고, AGG-12를 든 모형은 소총을 쓰지 않는다', () => {
    const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
    let g = newGame(
      { board: { w: 54, h: 36 }, markers, mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } },
      [{ side: 'A', card: marine, models: 6, upgrades: [up('AGG-12'), up('Rocket Launcher')] }, { side: 'B', card: zergling, models: 6 }],
    )
    g = { ...place(place(g, 'A-Marine', 10, 10), 'B-Zergling', 10, 15), phase: 'assault' }
    const m = getUnit(g, 'A-Marine')
    const z = getUnit(g, 'B-Zergling')
    const w = (id: string) => m.card.abilities.find((a) => a.id === id)! as Parameters<typeof firingModels>[2]
    const agg = firingModels(m, z, w('AGG-12'))
    const rocket = firingModels(m, z, w('Rocket Launcher'))
    const rifle = firingModels(m, z, w('C-14 Rifle'))
    expect(agg.length).toBe(1)
    expect(rocket.length).toBe(1)
    expect(rocket[0].id).not.toBe(agg[0].id)
    expect(rifle.length).toBe(5)
    expect(rifle.some((x) => x.id === agg[0].id)).toBe(false)
    // 로켓 발사기 (보조 무기)를 든 모형은 소총도 쓴다
    expect(rifle.some((x) => x.id === rocket[0].id)).toBe(true)
    // AGG-12를 든 모형이 파괴되면 AGG-12는 없다
    const lost = { ...m, models: m.models.filter((x) => x.id !== agg[0].id) }
    expect(firingModels(lost, z, w('AGG-12')).length).toBe(0)
    expect(firingModels(lost, z, w('C-14 Rifle')).length).toBe(5)
  })
})

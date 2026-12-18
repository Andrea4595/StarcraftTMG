import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { armedModels, carriersForward, firingModels, getUnit, newGame, remainingWeapons, type Game } from '.'

const markers = [{ n: 5, x: 27, y: 18 }]
const place = (g: Game, uid: string, x: number, y: number): Game => ({ ...g, units: g.units.map((u) => (u.uid === uid ? { ...u, onField: true, models: u.models.map((m, i) => ({ ...m, x: x + i * 1.1, y })) } : u)) })
const up = (id: string) => {
  const u = marine.upgrades.find((x) => x.ability.id === id)!
  return { ability: u.ability, forId: u.forId }
}

/** 9.1.7: 전문가 무기는 모형 하나만 들고, 따로 묶음(Batch)으로 쏜다. 모형마다 주 무기는 하나 (8.7.3) */
describe('전문가 무기 (SPECIALIST)', () => {
  const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
  const make = () => {
    let g = newGame(
      { board: { w: 54, h: 36 }, markers, mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } },
      [{ side: 'A', card: marine, models: 6, upgrades: [up('Rocket Launcher'), up('AGG-12')] }, { side: 'B', card: zergling, models: 6 }],
    )
    g = { ...place(place(g, 'A-Marine', 10, 10), 'B-Zergling', 10, 16), phase: 'assault' }
    return g
  }
  it('AGG-12 모형은 소총을 내려놓고, 로켓 모형은 소총도 든다 (예시: 4 + AGG 1 + 로켓 1)', () => {
    const g = make()
    const u = getUnit(g, 'A-Marine')
    const rifle = u.card.abilities.find((a) => a.id === 'C-14 Rifle')!
    const agg = u.card.abilities.find((a) => a.id === 'AGG-12')!
    const rocket = u.card.abilities.find((a) => a.id === 'Rocket Launcher')!
    if (rifle.kind !== 'weapon' || agg.kind !== 'weapon' || rocket.kind !== 'weapon') throw new Error()
    expect(armedModels(u, rifle, u.models)).toHaveLength(5)
    expect(armedModels(u, agg, u.models)).toHaveLength(1)
    expect(armedModels(u, rocket, u.models)).toHaveLength(1)
    // AGG-12와 로켓은 서로 다른 모형
    expect(armedModels(u, agg, u.models)[0].id).not.toBe(armedModels(u, rocket, u.models)[0].id)
    // 소총은 AGG-12 모형을 뺀 5기 (로켓 모형 포함)
    expect(armedModels(u, rifle, u.models).map((m) => m.id)).not.toContain(armedModels(u, agg, u.models)[0].id)
    const z = getUnit(g, 'B-Zergling')
    expect(firingModels(u, z, agg, g)).toHaveLength(1)
  })
  it('소총을 쏜 뒤에도 AGG-12 모형은 따로 쏠 수 있고, AGG-12 뒤에도 소총을 쏜다', () => {
    const g = make()
    const u = getUnit(g, 'A-Marine')
    expect(remainingWeapons(g, u, ['C-14 Rifle']).map((w) => w.id)).toEqual(expect.arrayContaining(['AGG-12', 'Rocket Launcher']))
    expect(remainingWeapons(g, u, ['AGG-12']).map((w) => w.id)).toEqual(expect.arrayContaining(['C-14 Rifle', 'Rocket Launcher']))
    expect(remainingWeapons(g, u, ['C-14 Rifle', 'AGG-12']).map((w) => w.id)).toEqual(['Rocket Launcher'])
  })
  it('keywords-12: 전문가 모형이 제거되면 다른 모형이 그 무기를 이어 받지 않는다', () => {
    const g = make()
    const u = getUnit(g, 'A-Marine')
    const agg = u.card.abilities.find((a) => a.id === 'AGG-12')!
    if (agg.kind !== 'weapon') throw new Error()
    const carrier = armedModels(u, agg, u.models)[0].id
    const left = { ...u, models: u.models.filter((m) => m.id !== carrier) }
    expect(armedModels(left, agg, left.models)).toHaveLength(0)
    const g2 = { ...g, units: g.units.map((x) => (x.uid === u.uid ? left : x)) }
    expect(remainingWeapons(g2, left, []).map((w) => w.id)).not.toContain('AGG-12')
  })
  it('AI는 전문가 모형을 적에게 가장 가까운 자리에 세운다 (사거리 짧은 무기부터)', () => {
    const g = make()
    const u = getUnit(g, 'A-Marine')
    const out = carriersForward(g, u, u.models)
    const z = getUnit(g, 'B-Zergling').models[0]
    const d = (m: { x: number; y: number }) => Math.hypot(m.x - z.x, m.y - z.y)
    const order = [...out].sort((a, b) => d(a) - d(b)).map((m) => m.id)
    const carriers = Object.values(u.specialists ?? {})
    expect(order.slice(0, carriers.length).sort()).toEqual([...carriers].sort())
    // 자리 집합은 그대로
    expect(out.map((m) => `${m.x},${m.y}`).sort()).toEqual(u.models.map((m) => `${m.x},${m.y}`).sort())
  })
})

import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { roach } from '../data/zerg/units/roach'
import { MISSION_CARDS } from '../data/scenario'
import { aiOptions, getUnit, newGame, prefersRanged, type Game } from '.'

const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const place = (g: Game, uid: string, x: number, y: number): Game => ({ ...g, units: g.units.map((u) => (u.uid === uid ? { ...u, onField: true, models: u.models.map((m, i) => ({ ...m, x: x + i * 1.1, y })) } : u)) })
function setup(): Game {
  let g = newGame(
    { board: { w: 54, h: 36 }, markers: [{ n: 5, x: 50, y: 34 }], mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } },
    [{ side: 'A', card: marine, models: 5 }, { side: 'B', card: zergling, models: 6 }, { side: 'B', card: roach, models: 2 }],
  )
  g = place(g, 'A-Marine', 10, 10)
  g = place(g, 'B-Zergling', 6, 16)
  g = place(g, 'B-Roach', 14, 16)
  return { ...g, phase: 'assault', turn: 'A' }
}

describe('AI 운용', () => {
  it('해병은 원거리형, 저글링은 근접형', () => {
    const g = setup()
    expect(prefersRanged(getUnit(g, 'A-Marine'))).toBe(true)
    expect(prefersRanged(getUnit(g, 'B-Zergling'))).toBe(false)
  })

  it('해병은 사격할 수 있으면 돌격 가중치가 아주 낮고, 경장갑(저글링)을 먼저 쏜다', () => {
    const g = setup()
    const opts = aiOptions(g, 'A')
    const w = (pred: (o: (typeof opts)[number]) => boolean) => opts.filter(pred).reduce((n, o) => n + o.weight, 0)
    const shootLing = w((o) => o.plan.kind === 'shoot' && o.plan.target === 'B-Zergling')
    const shootRoach = w((o) => o.plan.kind === 'shoot' && o.plan.target === 'B-Roach')
    const charge = w((o) => o.plan.kind === 'charge')
    expect(shootLing).toBeGreaterThan(shootRoach * 3)
    expect(charge).toBeLessThan((shootLing + shootRoach) * 0.1)
  })
})

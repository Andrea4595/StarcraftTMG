import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { aiOptions, aiPlan, newGame, passFirst, type Game } from '.'
import { setAiParams } from './aiParams'

// 사용자 2026-12-24: 가치 없는 행동(능력 없는 위치 사수, 마커 안에서 조금 움직이기)은 하지 않고 먼저 패스해 다음 단계 선공을 가져온다
const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const place = (g: Game, uid: string, x: number, y: number): Game => ({ ...g, units: g.units.map((u) => (u.uid === uid ? { ...u, onField: true, models: u.models.map((m, i) => ({ ...m, x: x + (i % 3) * 1.1, y: y + Math.floor(i / 3) * 1.1 })) } : u)) })
function setup(phase: Game['phase']): Game {
  let g = newGame(
    { board: { w: 54, h: 36 }, markers: [{ n: 1, x: 10, y: 10 }], mission: { id: 'frontlines', name: card.name, side: card.sides.standard }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } },
    [{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 6 }],
  )
  // 해병은 마커 위에, 저글링은 멀리 (서로 닿지 않는다)
  g = place(g, 'A-Marine', 9, 9.5)
  g = place(g, 'B-Zergling', 48, 30)
  return { ...g, phase, turn: 'A', roundAsked: g.round }
}

describe('먼저 패스', () => {
  it('마커를 잡고 할 일이 없는 해병: 조금 움직이거나 위치 사수하는 대신 패스한다', () => {
    const g = setup('movement')
    const opts = aiOptions(g, 'A').filter((o) => o.weight > 0)
    expect(passFirst(g, 'A', opts)).toBe(true)
    expect(aiPlan(g, 'A', () => 0.5).kind).toBe('pass')
  })

  it('상대가 먼저 패스했으면 얻을 게 없으니 하던 대로', () => {
    const g = { ...setup('movement'), passed: ['B' as const] }
    expect(passFirst(g, 'A', aiOptions(g, 'A').filter((o) => o.weight > 0))).toBe(false)
  })

  it('전투 단계는 먼저 패스해도 얻는 게 없다', () => {
    const g = setup('combat')
    expect(passFirst(g, 'A', [{ plan: { kind: 'hold', unit: 'A-Marine' }, weight: 0.1 }])).toBe(false)
  })

  it('쏠 수 있는 적이 있으면 패스하지 않는다', () => {
    const g = place(setup('assault'), 'B-Zergling', 16, 10)
    expect(aiPlan(g, 'A', () => 0.5).kind).not.toBe('pass')
  })

  it('능력(잠복 등)은 가치 있는 행동으로 본다', () => {
    const g = setup('movement')
    const ability = { plan: { kind: 'ability', option: { unit: 'A-Marine' } }, weight: 0.1 } as unknown as Parameters<typeof passFirst>[2][number]
    expect(passFirst(g, 'A', [ability, { plan: { kind: 'hold', unit: 'A-Marine' }, weight: 0.05 }])).toBe(false)
  })

  it('passFirst 0이면 끈다', () => {
    setAiParams({ A: { passFirst: 0 } })
    try {
      const g = setup('movement')
      expect(passFirst(g, 'A', [{ plan: { kind: 'hold', unit: 'A-Marine' }, weight: 0.05 }])).toBe(false)
    } finally {
      setAiParams({})
    }
  })
})

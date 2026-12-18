import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { engineeringBay } from '../data/terran/tactical/engineeringBay'
import { barracksProxy } from '../data/terran/tactical/barracksProxy'
import { kerrigan } from '../data/zerg/units/kerrigan'
import { evolutionChamber } from '../data/zerg/tactical/evolutionChamber'
import { MISSION_CARDS } from '../data/scenario'
import { activeOptions, aiOptions, addFlag, chooseCards, formation, getUnit, newGame, placeUnit, type Game, type GameConfig } from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 30, h: 30 },
  markers: [{ n: 5, x: 15, y: 15 }],
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
}

function game(kerriganY: number): Game {
  let g = newGame(
    config,
    [
      { side: 'A', card: marine, models: 5 },
      { side: 'B', card: kerrigan, models: 1 },
    ],
    { A: [engineeringBay, barracksProxy], B: [evolutionChamber] },
  )
  g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 15, 24, g.config.board))
  g = placeUnit(g, `B-${kerrigan.id}`, formation(getUnit(g, `B-${kerrigan.id}`), 15, kerriganY, g.config.board))
  return { ...g, phase: 'assault', turn: 'B' }
}
const K = `B-${kerrigan.id}`

describe('카드·능력 사용 시점', () => {
  it('공세 단계에 행동을 마친 뒤에는 원거리 강화 카드가 나오지 않는다', () => {
    const g = { ...game(4), turn: 'A' as const }
    expect(activeOptions(g, 'A-Marine').some((o) => o.ability.id === 'Infantry Weapons')).toBe(true)
    expect(activeOptions(g, 'A-Marine', true).some((o) => o.ability.id === 'Infantry Weapons')).toBe(false)
    // 전투 단계에는 원거리 공격이 없다
    expect(activeOptions({ ...g, phase: 'combat' }, 'A-Marine').some((o) => o.ability.id === 'Infantry Weapons')).toBe(false)
  })

  it('AI: 돌격할 만할 때만 펼쳐진 발톱을 쓴다', () => {
    let offered = 0
    for (let y = 2; y <= 20; y++) {
      const opts = aiOptions(game(y), 'B', K)
      const claws = opts.some((o) => o.plan.kind === 'ability' && o.plan.option.ability.id === 'Extended Claws')
      const acts = opts.filter((o) => o.plan.kind !== 'ability')
      const best = Math.max(...acts.map((o) => o.weight))
      const charge = Math.max(0, ...acts.filter((o) => o.plan.kind === 'charge').map((o) => o.weight))
      if (claws) {
        offered++
        expect(charge).toBeGreaterThanOrEqual(best * 0.5)
      } else if (y >= 11) expect(charge).toBeLessThan(best * 0.5)
    }
    expect(offered).toBeGreaterThan(0)
  })

  it('AI: 펼쳐진 발톱을 썼으면 돌격할 수 있는 한 돌격만 고른다', () => {
    const g = addFlag(game(14), K, 'Extended Claws')
    const opts = aiOptions(g, 'B', K)
    const acts = opts.filter((o) => o.plan.kind !== 'ability')
    expect(acts.some((o) => o.plan.kind === 'charge')).toBe(true)
    expect(acts.every((o) => o.plan.kind === 'charge')).toBe(true)
  })

  it('1 자원 비용에 카드 두 장을 고르면 받지 않는다', () => {
    const g = game(4)
    const ready = g.cards!.A.filter((c) => c.card.resource > 0)
    expect(ready.length).toBeGreaterThan(1)
    const keys = ready.map((c) => c.key)
    const picked = chooseCards(g, 'A', 1, undefined, keys)!
    expect(picked.length).toBe(1)
  })
})

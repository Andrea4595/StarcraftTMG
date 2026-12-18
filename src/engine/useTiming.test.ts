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

describe('자, 빨리빨리!', () => {
  it('대상 없이 2″ 안 아무 데나 옮기고, 활성화는 이어 간다', async () => {
    const { barracks } = await import('../data/terran/tactical/barracks')
    const { applyCommand, speedOf, checkMove } = await import('.')
    let g = newGame(config, [{ side: 'A', card: marine, models: 5 }, { side: 'B', card: kerrigan, models: 1 }], { A: [barracks] })
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 15, 24, g.config.board))
    g = placeUnit(g, K, formation(getUnit(g, K), 15, 4, g.config.board))
    g = { ...g, phase: 'movement', turn: 'A' }
    const o = activeOptions(g, 'A-Marine').find((x) => x.ability.id === 'Go! Go! Go!')!
    expect(o.target).toBeUndefined()
    g = await applyCommand({}, g, { t: 'ability', side: 'A', unit: 'A-Marine', id: o.id, manual: true })
    const u = getUnit(g, 'A-Marine')
    expect(speedOf(u, g)).toBe(2)
    // 적과 반대쪽(옆)으로 2″
    const models = u.models.map((m) => ({ ...m, x: m.x + 2 }))
    expect(checkMove(g, u, models).ok).toBe(true)
    expect(checkMove(g, u, u.models.map((m) => ({ ...m, x: m.x + 3 }))).ok).toBe(false)
    g = await applyCommand({}, g, { t: 'move', side: 'A', unit: 'A-Marine', models, how: 'free' })
    const after = getUnit(g, 'A-Marine')
    expect(after.freeMove).toBeUndefined()
    expect(after.models[0].x).toBeCloseTo(u.models[0].x + 2)
    expect(after.activated).toBeFalsy()
    expect(g.turn).toBe('A')
  })
})

describe('자, 빨리빨리! 대형 재배치', () => {
  async function setup() {
    const { barracks } = await import('../data/terran/tactical/barracks')
    let g = newGame(config, [{ side: 'A', card: marine, models: 5 }, { side: 'B', card: kerrigan, models: 1 }], { A: [barracks] })
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 15, 24, g.config.board))
    g = placeUnit(g, K, formation(getUnit(g, K), 15, 4, g.config.board))
    return { ...g, phase: 'movement' as const, turn: 'A' as const }
  }

  it('사람: 대표 모형 2″, 나머지는 대표 모형 앞 대형 거리까지 갈 수 있다', async () => {
    const { applyCommand, checkMove, autoPlaceRest } = await import('.')
    let g: Game = await setup()
    const o = activeOptions(g, 'A-Marine').find((x) => x.ability.id === 'Go! Go! Go!')!
    g = await applyCommand({}, g, { t: 'ability', side: 'A', unit: 'A-Marine', id: o.id, manual: true })
    const u = getUnit(g, 'A-Marine')
    const lead = { ...u.models[0], y: u.models[0].y - 2 }
    // 먼 곳을 누른 것처럼 나머지를 앞쪽으로
    const all = autoPlaceRest(g, u, [lead], { x: lead.x, y: lead.y - 6 })
    expect(all.length).toBe(5)
    expect(checkMove(g, u, all).ok).toBe(true)
    // 맨 뒤 모형은 2″보다 더 나간다
    const far = Math.max(...all.map((m) => Math.hypot(m.x - u.models.find((x) => x.id === m.id)!.x, m.y - u.models.find((x) => x.id === m.id)!.y)))
    expect(far).toBeGreaterThan(3)
  })

  it('AI: 모형마다 2″가 아니라 대표 모형 2″ + 대형 재배치', async () => {
    const { applyCommand, abilityCmd } = await import('.')
    const g = await setup()
    const o = activeOptions(g, 'A-Marine').find((x) => x.ability.id === 'Go! Go! Go!')!
    const before = getUnit(g, 'A-Marine').models
    const g2 = await applyCommand({}, g, abilityCmd('A', o))
    const after = getUnit(g2, 'A-Marine').models
    const moved = after.map((m) => {
      const b = before.find((x) => x.id === m.id)!
      return Math.hypot(m.x - b.x, m.y - b.y)
    })
    expect(Math.max(...moved)).toBeGreaterThan(2.2)
    expect(getUnit(g2, 'A-Marine').freeMove).toBeUndefined()
    expect(getUnit(g2, 'A-Marine').activated).toBeFalsy()
  })
})

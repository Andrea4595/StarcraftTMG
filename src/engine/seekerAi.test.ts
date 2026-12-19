import { describe, expect, it } from 'vitest'
import { raven } from '../data/terran/units/raven'
import { immortal } from '../data/protoss/units/immortal'
import { zealot } from '../data/protoss/units/zealot'
import { MISSION_CARDS } from '../data/scenario'
import type { UnitCard } from '../types'
import { activeOptions, aiOptions, formation, getUnit, newGame, placeUnit, resolveDelayed, seekerHitValue, seeded, setEngineRng, type Game, type GameConfig, type UnitSetup } from '.'

// 사용자 테스트 판 (2026-12-19, 웨이브4 테란 vs 문형님): 대공이 약한 상대에 밤까마귀를 최전방까지 보내
// 대장갑 미사일 → 추적 미사일로 불멸자를 잡았다. AI가 같은 판단을 하게 한다.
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
const ravenUp = [up(raven, 'Seeker Missile')]

describe('추적 미사일 AI (사용자 테스트 판 2026-12-19)', () => {
  const base = () => {
    let g = setup([
      { side: 'A', card: raven, models: 1, upgrades: ravenUp },
      { side: 'B', card: immortal, models: 1 },
      { side: 'B', card: zealot, models: 2 },
    ])
    return put(put(put(g, 'A-Raven', 15, 20), 'B-Immortal', 12, 14), 'B-Zealot', 18, 14)
  }

  it('추적 미사일 기록에 방어 주사위가 보인다', () => {
    let g = base()
    const opt = activeOptions(g, 'A-Raven').find((x) => x.ability.id === 'Seeker Missile' && x.target === 'B-Immortal')!
    g = opt.apply(g)
    setEngineRng(seeded(3))
    const g2 = resolveDelayed({ ...g, phase: 'assault' }, 'assaultEnd')
    expect(g2.log[g2.log.length - 1].ko).toMatch(/추적 미사일: .*명중 4\(2\): 방어 \d\+ \[\d \d \d \d\]/)
  })

  it('고비용 불멸자를 광전사보다 먼저 노린다', () => {
    const g = base()
    const seek = activeOptions(g, 'A-Raven').filter((x) => x.ability.id === 'Seeker Missile')
    const w = (uid: string) => seek.find((x) => x.target === uid)!.weight
    expect(w('B-Immortal')).toBeGreaterThan(w('B-Zealot'))
  })

  it('추적 미사일을 걸어 둔 대상에 대장갑 미사일을 더 쳐준다', () => {
    let g = base()
    const before = activeOptions(g, 'A-Raven').find((x) => x.ability.id === 'Anti-Armour Missile' && x.target === 'B-Immortal')!.weight
    g = activeOptions(g, 'A-Raven').find((x) => x.ability.id === 'Seeker Missile' && x.target === 'B-Immortal')!.apply(g)
    const after = activeOptions(g, 'A-Raven').find((x) => x.ability.id === 'Anti-Armour Missile' && x.target === 'B-Immortal')!.weight
    expect(after).toBeGreaterThan(before)
    expect(seekerHitValue(g, getUnit(g, 'B-Immortal'))).toBeGreaterThan(0)
  })

  it('미사일이 걸린 불멸자는 밤까마귀 8″ 밖으로 피한다', () => {
    let g = base()
    g = activeOptions(g, 'A-Raven').find((x) => x.ability.id === 'Seeker Missile' && x.target === 'B-Immortal')!.apply(g)
    g = { ...g, turn: 'B', units: g.units.map((u) => (u.uid === 'A-Raven' ? { ...u, activated: true } : u)) }
    const moves = aiOptions(g, 'B', 'B-Immortal').filter((o) => o.plan.kind === 'move')
    expect(moves.length).toBeGreaterThan(0)
    const r = getUnit(g, 'A-Raven').models[0]
    const best = [...moves].sort((a, b) => b.weight - a.weight)[0]
    const m = (best.plan as { models: { x: number; y: number }[] }).models[0]
    expect(Math.hypot(m.x - r.x, m.y - r.y)).toBeGreaterThan(8)
  })

  it('대상이 8″ 밖으로 도망가면 밤까마귀가 따라붙는다 (사용자 2026-12-20: 대공 위협이 없으면 붙여서 도망을 무용지물로)', () => {
    let g = base()
    g = activeOptions(g, 'A-Raven').find((x) => x.ability.id === 'Seeker Missile' && x.target === 'B-Immortal')!.apply(g)
    g = put(g, 'B-Immortal', 12, 6)
    g = { ...g, phase: 'assault', turn: 'A' }
    const moves = aiOptions(g, 'A', 'A-Raven').filter((o) => o.plan.kind === 'move')
    expect(moves.length).toBeGreaterThan(0)
    const best = [...moves].sort((a, b) => b.weight - a.weight)[0]
    const m = (best.plan as { models: { x: number; y: number }[] }).models[0]
    const t = getUnit(g, 'B-Immortal').models[0]
    expect(Math.hypot(m.x - t.x, m.y - t.y)).toBeLessThanOrEqual(8 + 3)
  })
})

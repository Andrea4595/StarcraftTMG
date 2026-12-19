import { describe, expect, it } from 'vitest'
import { raven } from '../data/terran/units/raven'
import { siegeTank } from '../data/terran/units/siegeTank'
import { zergling } from '../data/zerg/units/zergling'
import { novaStealthMode } from '../data/terran/units/novaStealthMode'
import { MISSION_CARDS } from '../data/scenario'
import { activeOptions, chargeOdds, formation, getUnit, newGame, placeUnit, turretSpot, type Game, type GameConfig, type UnitSetup } from '.'

// 사용자 (2026-12-19): 자동 포탑으로 노바를 둘러 돌격을 막았다. 공성 전차에 다가오는 저글링을 막는 데도 쓴다.
const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    terrain: [],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
  }
  const cards = { A: Array.from({ length: 4 }, (_, i) => ({ key: 'pay' + i, card: { resource: 3, isUnique: false, cardAbilities: [], name: { ko: 'x', en: 'x' } } as never, ready: true })), B: [] }
  return { ...newGame(config, units), phase: 'movement', turn: 'A', cards }
}
const novaUid = (g: Game) => g.units.find((u) => u.card.id === novaStealthMode.id)!.uid
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))

describe('자동 포탑으로 돌격 막기 AI', () => {
  const base = () => {
    const g = setup([
      { side: 'A', card: raven, models: 1 },
      { side: 'A', card: siegeTank, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    return put(put(put(g, 'A-Raven', 15, 22), 'A-Siege Tank', 15, 20), 'B-Zergling', 15, 6)
  }

  it('저글링이 공성 전차에 돌격할 확률을 줄이는 자리에 놓는다', () => {
    const g = base()
    const before = chargeOdds(g, getUnit(g, 'B-Zergling'), getUnit(g, 'A-Siege Tank')).p
    expect(before).toBeGreaterThan(0)
    const spot = turretSpot(g, getUnit(g, 'A-Raven'))
    expect(spot).not.toBeNull()
    const opt = activeOptions(g, 'A-Raven').find((x) => x.ability.id === 'Deploy Auto-Turret')!
    const g2 = opt.apply(g)
    const turret = g2.units.find((u) => u.card.id === 'Auto-Turret')!
    expect(turret).toBeTruthy()
    const after = chargeOdds(g2, getUnit(g2, 'B-Zergling'), getUnit(g2, 'A-Siege Tank')).p
    expect(after).toBeLessThan(before)
    // 막을 돌격이 있으면 그냥 위협이 있을 때보다 더 쳐준다
    expect(opt.weight).toBeGreaterThan(1.4)
  })

  it('돌격해 올 적이 없으면 막을 자리를 찾지 않는다', () => {
    const g = put(base(), 'B-Zergling', 2, 2)
    expect(turretSpot(g, getUnit(g, 'A-Raven'))).toBeNull()
  })
})

describe('노바 둘레에 포탑 (사용자 테스트 판)', () => {
  it('노바에 붙으려는 저글링의 돌격 확률을 줄인다', () => {
    let g = setup([
      { side: 'A', card: raven, models: 1 },
      { side: 'A', card: novaStealthMode, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(put(put(g, 'A-Raven', 15, 24), novaUid(g), 15, 20), 'B-Zergling', 15, 10)
    const nova = getUnit(g, novaUid(g))
    const before = chargeOdds(g, getUnit(g, 'B-Zergling'), nova).p
    const g2 = activeOptions(g, 'A-Raven').find((x) => x.ability.id === 'Deploy Auto-Turret')!.apply(g)
    const after = chargeOdds(g2, getUnit(g2, 'B-Zergling'), getUnit(g2, nova.uid)).p
    expect(after).toBeLessThan(before)
  })
})

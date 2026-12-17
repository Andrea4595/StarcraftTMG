import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zealot } from '../data/protoss/units/zealot'
import { engineeringBay } from '../data/terran/tactical/engineeringBay'
import { barracksProxy } from '../data/terran/tactical/barracksProxy'
import { novaCovertOps } from '../data/terran/tactical/novaCovertOps'
import { MISSION_CARDS } from '../data/scenario'
import { activeOptions, afterDeploy, applyActive, checkDeploy, deployRoutes, effectiveWeapon, formation, getUnit, newGame, placeUnit, type Game, type GameConfig } from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 24, h: 24 },
  markers: [{ n: 5, x: 12, y: 12 }],
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'P', race: 'Protoss' } },
}

function game(): Game {
  let g = newGame(
    config,
    [
      { side: 'A', card: marine, models: 5 },
      { side: 'A', card: { ...marine, id: 'Marine' }, models: 4 },
      { side: 'B', card: zealot, models: 2 },
    ],
    { A: [novaCovertOps, engineeringBay, barracksProxy] },
  )
  g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 20, g.config.board))
  g = placeUnit(g, 'B-Zealot', formation(getUnit(g, 'B-Zealot'), 12, 8, g.config.board))
  return { ...g, phase: 'movement', turn: 'A' }
}

describe('전술 카드 능력', () => {
  it('카드 활성 능력: 그 카드를 소모하고, 첫 무기에 효과', () => {
    let g: Game = { ...game(), phase: 'assault' }
    const o = activeOptions(g, 'A-Marine').find((x) => x.ability.id === 'Infantry Weapons')
    expect(o?.card).toBeTruthy()
    g = applyActive(g, o!)
    expect(g.cards!.A.find((c) => c.key === o!.card)!.ready).toBe(false)
    const w = getUnit(g, 'A-Marine').card.abilities.find((a) => a.kind === 'weapon' && a.stat.rng !== 'E')!
    const eff = effectiveWeapon(g, getUnit(g, 'A-Marine'), getUnit(g, 'B-Zealot'), w as never)
    expect(eff.weapon.stat.keyword.some((k) => k.name === 'CRITICAL HIT')).toBe(true)
    // 소모한 카드의 능력은 다시 나오지 않는다
    expect(activeOptions(g, 'A-Marine').some((x) => x.ability.id === 'Infantry Weapons')).toBe(false)
  })

  it('죽음의 표식: 표식이 붙은 적을 노리면 치명타·정밀', () => {
    let g = game()
    const o = activeOptions(g, 'A-Marine').find((x) => x.ability.id === 'Mark for Death')!
    g = applyActive(g, o)
    const w = getUnit(g, 'A-Marine').card.abilities.find((a) => a.kind === 'weapon' && a.stat.rng !== 'E')!
    const kws = effectiveWeapon(g, getUnit(g, 'A-Marine'), getUnit(g, 'B-Zealot'), w as never).weapon.stat.keyword.map((k) => k.name)
    expect(kws).toContain('PRECISION')
    expect(kws).toContain('CRITICAL HIT')
  })

  it('무장 완료: 옆 경계로 전개하고 카드를 소모, 적 10″ 안은 안 됨', () => {
    const g = game()
    const u = getUnit(g, 'A-Marine-2') ?? g.units.find((x) => x.side === 'A' && !x.onField)!
    const routes = deployRoutes(g, u)
    const flank = routes.find((r) => r.kind === 'flank' && r.edge === 'L')
    expect(flank).toBeTruthy()
    const models = formation(u, 2, 20, g.config.board)
    expect(checkDeploy(g, u, models, flank).ok).toBe(true)
    const near = formation(u, 2, 9, g.config.board)
    expect(checkDeploy(g, u, near, flank).ok).toBe(false)
    const g2 = afterDeploy(placeUnit(g, u.uid, models), u.uid, flank!)
    expect(g2.cards!.A.some((c) => c.card.id === 'Barracks (Proxy)' && !c.ready)).toBe(true)
  })
})

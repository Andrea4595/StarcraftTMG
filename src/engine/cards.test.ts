import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zealot } from '../data/protoss/units/zealot'
import { engineeringBay } from '../data/terran/tactical/engineeringBay'
import { barracksProxy } from '../data/terran/tactical/barracksProxy'
import { novaCovertOps } from '../data/terran/tactical/novaCovertOps'
import { MISSION_CARDS } from '../data/scenario'
import { orbitalCommand } from '../data/terran/tactical/orbitalCommand'
import { DROP_R, indicatorDeploy, updateUnit } from './game'
import { withStatus } from './abilities'
import { baseDist } from './geometry'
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
  it('5.3 카드 활성 능력: 그 카드를 소모하고, 첫 무기에 효과', () => {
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

describe('진영 표시 마커는 모형과 겹치지 않는다', () => {
  it('표지 옆 전개: 대표 모형은 표지에 닿되 표지 위에 올라서지 않는다', () => {
    const g = game()
    const u = g.units.find((x) => x.side === 'A' && !x.onField)!
    const p = { x: 6, y: 18 }
    const models = indicatorDeploy(g, u, p)!
    expect(models).toBeTruthy()
    const d = baseDist(models[0], u.base, { x: p.x, y: p.y, rot: 0 }, { a: DROP_R, b: DROP_R })
    expect(d).toBeGreaterThanOrEqual(0)
    expect(d).toBeLessThanOrEqual(0.15)
    // 표지 위에 올린 자리는 거부
    const on = formation(u, p.x, p.y, g.config.board)
    expect(checkDeploy(g, u, on, { kind: 'drop', x: p.x, y: p.y }).ok).toBe(false)
  })

  it('표지가 모형으로 막히면 그 옆에 전개하지 못한다', () => {
    const g = game()
    const u = g.units.find((x) => x.side === 'A' && !x.onField)!
    // 적 질럿 바로 옆 표지: 대표 모형을 교전 범위 밖에 둘 수 없다
    const z = getUnit(g, 'B-Zealot').models[0]
    expect(indicatorDeploy(g, u, { x: z.x, y: z.y + 1.2 })).toBeNull()
  })
})

describe('스캐너 탐색 표지', () => {
  it('은신한 적 모형 위가 아니라 옆 빈자리에 놓는다', () => {
    let g = newGame(config, [{ side: 'A', card: marine, models: 5 }, { side: 'B', card: zealot, models: 2 }], { A: [orbitalCommand] })
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 12, 20, g.config.board))
    g = placeUnit(g, 'B-Zealot', formation(getUnit(g, 'B-Zealot'), 12, 8, g.config.board))
    g = { ...g, phase: 'movement', turn: 'A' }
    const z = getUnit(g, 'B-Zealot')
    g = updateUnit(g, z.uid, { statuses: withStatus(z, 'HIDDEN', true) })
    const o = activeOptions(g, 'A-Marine').find((x) => x.ability.id === 'Scanner Sweep')!
    expect(o).toBeTruthy()
    g = applyActive(g, o)
    const t = g.tokens!.find((k) => k.kind === 'scan')!
    for (const u of g.units.filter((x) => x.onField)) for (const m of u.models) expect(baseDist(m, u.base, { x: t.x, y: t.y, rot: 0 }, { a: 0.5, b: 0.5 })).toBeGreaterThanOrEqual(0)
  })
})

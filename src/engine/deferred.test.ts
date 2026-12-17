import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { raynorsRaiderMarine } from '../data/terran/units/raynorsRaiderMarine'
import { raven } from '../data/terran/units/raven'
import { siegeTank } from '../data/terran/units/siegeTank'
import { autoTurret } from '../data/terran/units/autoTurret'
import { sabotageDrone } from '../data/terran/units/sabotageDrone'
import { pointDefenseDrone } from '../data/terran/units/pointDefenseDrone'
import { holoDecoy } from '../data/terran/units/holoDecoy'
import { novaStealthMode } from '../data/terran/units/novaStealthMode'
import { zergling } from '../data/zerg/units/zergling'
import { raptorZergling } from '../data/zerg/units/raptorZergling'
import { MISSION_CARDS } from '../data/scenario'
import type { UnitCard } from '../types'
import {
  activeOptions,
  deployRoutes,
  effectiveWeapon,
  formation,
  getUnit,
  newGame,
  placeUnit,
  reactionOptions,
  resolveDelayed,
  rollAttack,
  seeded,
  travel,
  type Game,
  type GameConfig,
  type Terrain,
  type UnitSetup,
} from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[], terrain: Terrain[] = []): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    terrain,
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
  }
  return { ...newGame(config, units), phase: 'assault', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const up = (card: UnitCard, id: string) => ({ ability: card.upgrades.find((u) => u.ability.id === id)!.ability })
const weapon = (card: UnitCard, id: string) => card.abilities.find((a) => a.kind === 'weapon' && a.id.toLowerCase() === id.toLowerCase())! as never

describe('테란 미뤄 둔 능력', () => {
  it('신속 증원: 8″ 안 C-14 소총에 회피 억제(1)', () => {
    let g = setup([
      { side: 'A', card: raynorsRaiderMarine, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(put(g, 'A-' + raynorsRaiderMarine.id, 10, 20), 'B-Zergling', 10, 14)
    const w = effectiveWeapon(g, getUnit(g, 'A-' + raynorsRaiderMarine.id), getUnit(g, 'B-Zergling'), weapon(raynorsRaiderMarine, 'C-14 rifle')).weapon
    expect(w.stat.keyword.some((k) => k.name === 'ANTI-EVADE')).toBe(true)
  })

  it('폭발 유산탄: 밤까마귀가 놓은 자동 포탑 가우스 포는 상성 경장갑 D3+1', () => {
    let g = setup([
      { side: 'A', card: raven, models: 1, upgrades: [up(raven, 'Explosive Shrapnel Shells')] },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(put(g, 'A-Raven', 10, 20), 'B-Zergling', 10, 12)
    const o = activeOptions({ ...g, phase: 'movement', cards: { A: [{ key: 'x', card: { resource: 3, isUnique: false, cardAbilities: [], name: { ko: 'x', en: 'x' } } as never, ready: true }], B: [] } }, 'A-Raven').find((x) => x.ability.id === 'Deploy Auto-Turret')
    expect(o).toBeTruthy()
    const g2 = o!.apply(g)
    const turret = g2.units.find((u) => u.card.id === 'Auto-Turret')!
    const w = effectiveWeapon(g2, turret, getUnit(g2, 'B-Zergling'), weapon(autoTurret, 'Gauss Cannon')).weapon
    expect(w.stat.sDie).toBe('D3+1')
    expect(w.stat.surge).toContain('Light')
  })

  it('코비드 반응로: 가장 가까운 적을 노리는 첫 특수 능력은 CP -1', () => {
    let g = setup([
      { side: 'A', card: raven, models: 1, upgrades: [up(raven, 'Corvid Reactor'), up(raven, 'Seeker Missile')] },
      { side: 'B', card: zergling, models: 1 },
      { side: 'B', card: marine, models: 1 },
    ])
    g = put(put(put(g, 'A-Raven', 10, 20), 'B-Zergling', 10, 14), 'B-Marine', 16, 12)
    g = { ...g, phase: 'movement', cards: { A: [{ key: 'x', card: { resource: 2, isUnique: false, cardAbilities: [], name: { ko: 'x', en: 'x' } } as never, ready: true }], B: [] } }
    const seek = activeOptions(g, 'A-Raven').filter((x) => x.ability.id === 'Seeker Missile')
    expect(seek.find((x) => x.target === 'B-Zergling')!.cost).toBe(0)
    expect(seek.find((x) => x.target === 'B-Marine')!.cost).toBe(1)
  })

  it('점 방어 레이저: 4″ 안 아군이 사격 대상이면 주사위 2개 빼고 드론이 사라진다', () => {
    let g = setup([
      { side: 'A', card: marine, models: 2 },
      { side: 'A', card: pointDefenseDrone, models: 1 },
      { side: 'B', card: marine, models: 3 },
    ])
    g = put(put(put(g, 'A-Marine', 10, 20), 'A-' + pointDefenseDrone.id, 13, 20), 'B-Marine', 10, 12)
    const trig = { kind: 'targeted' as const, attack: 'ranged' as const, attacker: 'B-Marine', target: 'A-Marine', weapon: weapon(marine, 'C-14 Rifle') }
    const opts = reactionOptions(g, 'A', trig)
    const pdl = opts.find((o) => o.ability.id === 'Point Defense Laser')!
    expect(pdl.effect.mods?.fewerDice).toBe(2)
    const full = rollAttack(g, 'B-Marine', 'A-Marine', weapon(marine, 'C-14 Rifle'), 'ranged', seeded(1))
    const less = rollAttack(g, 'B-Marine', 'A-Marine', weapon(marine, 'C-14 Rifle'), 'ranged', seeded(1), { fewerDice: 2 })
    expect(less.hitDice.length).toBe(full.hitDice.length - 2)
  })

  it('좋은 하루 되세요: 공세 단계 종료 시 3″ 안 유닛에 명중 5(1)', () => {
    let g = setup([
      { side: 'A', card: sabotageDrone, models: 1 },
      { side: 'B', card: zergling, models: 4 },
    ])
    g = put(put(g, 'A-' + sabotageDrone.id, 10, 15), 'B-Zergling', 10, 13)
    const g2 = resolveDelayed(g, 'assaultEnd')
    expect(g2.log.some((l) => /좋은 하루/.test(l.ko))).toBe(true)
  })

  it('깜짝이야!: 라운드 종료 시 예비 병력의 노바를 홀로 미끼 옆에 놓는다', () => {
    let g = setup([
      { side: 'A', card: holoDecoy, models: 1 },
      { side: 'A', card: novaStealthMode, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(put(g, 'A-' + holoDecoy.id, 10, 15), 'B-Zergling', 25, 5)
    const g2 = resolveDelayed(g, 'roundEnd')
    const nova = getUnit(g2, 'A-' + novaStealthMode.id)
    expect(nova.onField).toBe(true)
    expect(Math.hypot(nova.models[0].x - 10, nova.models[0].y - 15)).toBeLessThan(4)
  })

  it('내부 탑재 기술 모듈: 옆 경계 전개 (적 8″ 밖)', () => {
    const g = setup([
      { side: 'A', card: raven, models: 1, upgrades: [up(raven, 'Internal Tech Module')] },
      { side: 'B', card: zergling, models: 1 },
    ])
    const routes = deployRoutes(g, getUnit(g, 'A-Raven'))
    expect(routes.filter((r) => r.kind === 'flank')).toHaveLength(2)
  })
})

describe('대형·랩터 변종', () => {
  const left: Terrain = { id: 'l', kind: 'building', size: 3, poly: [{ x: 0, y: 14 }, { x: 13.75, y: 14 }, { x: 13.75, y: 16 }, { x: 0, y: 16 }] }
  const right: Terrain = { id: 'r', kind: 'building', size: 3, poly: [{ x: 16.25, y: 14 }, { x: 30, y: 14 }, { x: 30, y: 16 }, { x: 16.25, y: 16 }] }

  it('대형은 3″보다 좁은 틈을 지나가지 못하고 돌아간다', () => {
    let g = setup([
      { side: 'A', card: siegeTank, models: 1 },
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ], [left, right])
    g = put(put(put(g, 'A-Siege Tank', 15, 20), 'A-Marine', 25, 25), 'B-Zergling', 28, 28)
    const tank = getUnit(g, 'A-Siege Tank')
    expect(travel(g, tank, tank.models[0], { ...tank.models[0], x: 15, y: 12 })).toBe(Infinity)
    const g2 = put(g, 'A-Marine', 15, 18)
    const m = getUnit(g2, 'A-Marine')
    expect(travel(g2, m, m.models[0], { ...m.models[0], x: 15, y: 12 })).toBeLessThan(7)
  })

  it('랩터 변종은 크기 4 이하 지형을 지나간다', () => {
    let g = setup([
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: raptorZergling, models: 1 },
    ], [{ id: 'b', kind: 'building', size: 3, poly: [{ x: 5, y: 14 }, { x: 25, y: 14 }, { x: 25, y: 16 }, { x: 5, y: 16 }] }])
    g = put(put(g, 'A-Marine', 3, 25), 'B-' + raptorZergling.id, 15, 12)
    const r = getUnit(g, 'B-' + raptorZergling.id)
    expect(travel(g, r, r.models[0], { ...r.models[0], x: 15, y: 18 })).toBeLessThan(7)
  })
})

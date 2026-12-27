import { corpserRoach } from '../data/zerg/units/corpserRoach'
import { roachling } from '../data/zerg/units/roachling'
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
import { kerriganSwarmRaptorZergling } from '../data/zerg/units/kerriganSwarmRaptorZergling'
import { roach } from '../data/zerg/units/roach'
import { cocoon } from '../data/zerg/tactical/cocoon'
import { hungeringInfestation } from '../data/zerg/tactical/hungeringInfestation'
import { weightedPustule } from '../data/zerg/tactical/weightedPustule'
import { healingPathogen } from '../data/zerg/tactical/healingPathogen'
import { artanis } from '../data/protoss/units/artanis'
import { zealot } from '../data/protoss/units/zealot'
import { alarak } from '../data/protoss/units/alarak'
import { stalker } from '../data/protoss/units/stalker'
import { twilightCouncil } from '../data/protoss/tactical/twilightCouncil'
import { nerazim } from '../data/protoss/tactical/nerazim'
import { terranArmedForces } from '../data/terran/tactical/terranArmedForces'
import { MISSION_CARDS } from '../data/scenario'
import type { UnitCard } from '../types'
import {
  activeOptions,
  applyActive,
  deployRoutes,
  effectiveWeapon,
  formation,
  getUnit,
  newGame,
  placeUnit,
  reactionOptions,
  resolveDelayed,
  removeTimedLife,
  rollAttack,
  universalCarrier,
  updateUnit,
  addFlag,
  nextRound,
  withStatus,
  applyReaction,
  seeded,
  travel,
  type Game,
  type GameConfig,
  type Terrain,
  type UnitSetup,
} from '.'
import { baseDist } from './geometry'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[], terrain: Terrain[] = [], cards?: Parameters<typeof newGame>[2]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    terrain,
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
  }
  return { ...newGame(config, units, cards), phase: 'assault', turn: 'A' }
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

  it('코비드 반응로: 가장 가까운 적을 노리는 첫 특수 능력은 CP -1 (다른 능력을 먼저 써도 남는다)', () => {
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
    expect(seek.find((x) => x.target === 'B-Marine')!.costNote).toBeUndefined()
    // 가장 가까운 적이 아닌 대상에 먼저 써도 반응로는 남는다: 다음 능력이 가장 가까운 적을 노리면 CP -1
    const gm = applyActive(g, seek.find((x) => x.target === 'B-Marine')!)
    expect(getUnit(gm, 'A-Raven').flags ?? []).not.toContain('Corvid Reactor')
    const aamM = activeOptions(gm, 'A-Raven').filter((x) => x.ability.id === 'Anti-Armour Missile')
    expect(aamM.find((x) => x.target === 'B-Zergling')!.cost).toBe(0)
    // 실제로 쓰면 비용 0, 기록에 남고, 다음 능력은 정가
    const g2 = applyActive(g, seek.find((x) => x.target === 'B-Zergling')!)
    expect(g2.cards!.A[0].ready).toBe(true)
    expect(getUnit(g2, 'A-Raven').flags).toContain('Corvid Reactor')
    expect(getUnit(g2, 'A-Raven').gameUsed).toEqual([`Corvid Reactor:cut:${g.round}`])
    expect(g2.log.at(-1)!.ko).toMatch(/코비드 반응로로 비용 1 감소/)
    const aam = activeOptions(g2, 'A-Raven').filter((x) => x.ability.id === 'Anti-Armour Missile')
    expect(aam.length).toBeGreaterThan(0)
    expect(aam.every((x) => x.cost === 1 && !x.costNote)).toBe(true)
    // 라운드마다 다시: 라운드 끝에 깃발이 지워지면 다시 CP -1
    const g3 = updateUnit(g2, 'A-Raven', { flags: undefined, activesUsed: undefined })
    expect(activeOptions(g3, 'A-Raven').find((x) => x.ability.id === 'Seeker Missile' && x.target === 'B-Zergling')!.cost).toBe(0)
  })

  it('코비드 반응로는 라운드마다 다시 쓸 수 있다 (라운드 종료 정리)', () => {
    let g = setup([
      { side: 'A', card: raven, models: 1, upgrades: [up(raven, 'Corvid Reactor'), up(raven, 'Seeker Missile')] },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(put(g, 'A-Raven', 10, 20), 'B-Zergling', 10, 14)
    g = addFlag(g, 'A-Raven', 'Corvid Reactor')
    const next = nextRound(g, seeded(1)).game
    expect(getUnit(next, 'A-Raven').flags ?? []).not.toContain('Corvid Reactor')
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

  it('그리핀 지원 파괴 드론: 공세 끝에 터진 뒤에도 전장에 남고, 라운드 종료 시 제거 (제보 2026-12-27)', () => {
    let g = setup([
      { side: 'A', card: sabotageDrone, models: 1 },
      { side: 'B', card: zergling, models: 4 },
    ])
    g = put(put(g, 'A-' + sabotageDrone.id, 10, 15), 'B-Zergling', 10, 13)
    g = { ...g, units: g.units.map((u) => (u.card.id === sabotageDrone.id ? { ...u, flags: [...(u.flags ?? []), 'timedLife'] } : u)) }
    const g2 = resolveDelayed(g, 'assaultEnd')
    expect(getUnit(g2, 'A-' + sabotageDrone.id).onField).toBe(true)
    expect(g2.log.some((l) => /라운드 종료 시까지 전장에 남음/.test(l.ko))).toBe(true)
    expect(removeTimedLife(g2).units.some((u) => u.card.id === sabotageDrone.id)).toBe(false)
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

describe('거대·랩터 변종', () => {
  const left: Terrain = { id: 'l', kind: 'building', size: 3, poly: [{ x: 0, y: 14 }, { x: 13.75, y: 14 }, { x: 13.75, y: 16 }, { x: 0, y: 16 }] }
  const right: Terrain = { id: 'r', kind: 'building', size: 3, poly: [{ x: 16.25, y: 14 }, { x: 30, y: 14 }, { x: 30, y: 16 }, { x: 16.25, y: 16 }] }

  it('거대는 3″보다 좁은 틈을 지나가지 못하고 돌아간다', () => {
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
    expect(raptorZergling.abilities.some((a) => a.id === 'Raptor Strain') && kerriganSwarmRaptorZergling.abilities.some((a) => a.id === 'Raptor Strain')).toBe(true)
    let g = setup([
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: raptorZergling, models: 1 },
    ], [{ id: 'b', kind: 'building', size: 3, poly: [{ x: 5, y: 14 }, { x: 25, y: 14 }, { x: 25, y: 16 }, { x: 5, y: 16 }] }])
    g = put(put(g, 'A-Marine', 3, 25), 'B-' + raptorZergling.id, 15, 12)
    const r = getUnit(g, 'B-' + raptorZergling.id)
    expect(travel(g, r, r.models[0], { ...r.models[0], x: 15, y: 18 })).toBeLessThan(7)
  })
})

describe('저그 카드', () => {
  it('궤멸충 변태: 바퀴 1기가 궤멸충 새 유닛이 된다 (이번 라운드 활성화 불가)', () => {
    let g = setup([
      { side: 'B', card: roach, models: 2 },
      { side: 'A', card: marine, models: 1 },
    ], [], { B: [cocoon] })
    g = put(put(g, 'B-Roach', 15, 8), 'A-Marine', 15, 24)
    g = { ...g, phase: 'movement', turn: 'B' }
    const o = activeOptions(g, 'B-Roach').find((x) => x.ability.id === 'Ravager Morph')!
    expect(o).toBeTruthy()
    const g2 = o.apply(g)
    expect(getUnit(g2, 'B-Roach').models).toHaveLength(1)
    const rav = g2.units.find((u) => u.card.id === 'Ravager')!
    expect(rav.onField && rav.activated).toBe(true)
  })

  it('궤멸충 변태: 변종 바퀴(시체·독성 바퀴)도 바퀴 유닛, 애바퀴는 아니다 (사용자 2026-12-19)', () => {
    let g = setup([
      { side: 'B', card: corpserRoach, models: 2 },
      { side: 'B', card: roachling, models: 1 },
      { side: 'A', card: marine, models: 1 },
    ], [], { B: [cocoon] })
    g = put(put(put(g, 'B-Corpser (Roach)', 15, 8), 'B-Roachling', 5, 5), 'A-Marine', 15, 24)
    g = { ...g, phase: 'movement', turn: 'B' }
    expect(activeOptions(g, 'B-Corpser (Roach)').some((x) => x.ability.id === 'Ravager Morph')).toBe(true)
    expect(activeOptions(g, 'B-Roachling').some((x) => x.ability.id === 'Ravager Morph')).toBe(false)
  })

  it('퍼져가는 감염: 감염된 적은 반응을 쓸 수 없다', () => {
    let g = setup([
      { side: 'A', card: stalker, models: 2 },
      { side: 'B', card: zergling, models: 2 },
    ], [], { B: [hungeringInfestation] })
    g = put(put(g, 'A-Stalker', 10, 20), 'B-Zergling', 10, 10)
    const before = reactionOptions(g, 'A', { kind: 'targeted', attack: 'ranged', attacker: 'B-Zergling', target: 'A-Stalker', weapon: weapon(stalker, stalker.abilities.find((a) => a.kind === 'weapon')!.id) })
    const inf = updateUnit(g, 'A-Stalker', { statuses: withStatus(getUnit(g, 'A-Stalker'), 'INFESTATION', true) })
    const after = reactionOptions(inf, 'A', { kind: 'targeted', attack: 'ranged', attacker: 'B-Zergling', target: 'A-Stalker', weapon: weapon(stalker, stalker.abilities.find((a) => a.kind === 'weapon')!.id) })
    expect(after.filter((o) => o.ability.type === 'Reaction').length).toBeLessThanOrEqual(before.filter((o) => o.ability.type === 'Reaction').length)
    expect(after.some((o) => o.unit === 'A-Stalker' && o.ability.type === 'Reaction')).toBe(false)
  })

  it('역겨운 손길: 감염된 적은 점멸(PLACE)을 쓸 수 없다', () => {
    let g = setup([
      { side: 'A', card: stalker, models: 2 },
      { side: 'B', card: zergling, models: 2 },
    ], [], { B: [weightedPustule] })
    g = put(put(g, 'A-Stalker', 10, 20), 'B-Zergling', 10, 10)
    g = { ...g, phase: 'movement', cards: { ...g.cards!, A: [{ key: 'x', card: { resource: 3, isUnique: false, cardAbilities: [], name: { ko: 'x', en: 'x' } } as never, ready: true }] } }
    expect(activeOptions(g, 'A-Stalker').some((o) => o.ability.id === 'Blink')).toBe(true)
    const inf = updateUnit(g, 'A-Stalker', { statuses: withStatus(getUnit(g, 'A-Stalker'), 'INFESTATION', true) })
    expect(activeOptions(inf, 'A-Stalker').some((o) => o.ability.id === 'Blink')).toBe(false)
  })

  it('돌림병: 감염된 적의 인구수가 줄면 12″ 안 아군 생체 유닛 치유(2)', () => {
    let g = setup([
      { side: 'A', card: marine, models: 2 },
      { side: 'B', card: zergling, models: 4 },
    ], [], { B: [healingPathogen] })
    g = put(put(g, 'A-Marine', 10, 20), 'B-Zergling', 10, 12)
    g = updateUnit(g, 'B-Zergling', { damage: 1 })
    g = updateUnit(g, 'A-Marine', { statuses: withStatus(getUnit(g, 'A-Marine'), 'INFESTATION', true) })
    const g2 = universalCarrier(g, 'A-Marine')
    expect(getUnit(g2, 'B-Zergling').damage).toBe(0)
  })
})

describe('프로토스 미뤄 둔 능력', () => {
  it('abilities-9 / 위상 분광기: 예비 병력의 아르타니스가 아군 자리로, 그 아군은 예비 병력으로', () => {
    let g = setup([
      { side: 'A', card: artanis, models: 1 },
      { side: 'A', card: zealot, models: 2 },
      { side: 'B', card: zergling, models: 2 },
    ])
    g = put(put(g, 'A-Zealot', 15, 12), 'B-Zergling', 15, 4)
    g = { ...g, phase: 'movement' }
    const o = activeOptions(g, 'A-Artanis').find((x) => x.ability.id === 'Phase Prism')!
    expect(o).toBeTruthy()
    const g2 = o.apply(g)
    expect(getUnit(g2, 'A-Artanis').onField).toBe(true)
    expect(getUnit(g2, 'A-Zealot').onField).toBe(false)
    // 배치(0): 그 유닛 모형 하나와 베이스 접촉 (FAQ abilities-9)
    const art = getUnit(g2, 'A-Artanis')
    const z = getUnit(g, 'A-Zealot')
    const gap = Math.min(...z.models.map((m) => baseDist(art.models[0], art.base, m, z.base)))
    expect(gap).toBeGreaterThanOrEqual(-0.01)
    expect(gap).toBeLessThanOrEqual(0.05)
  })

  it('함정 버튼: 행동을 마쳤거나 이탈한 광전사에게는 돌진을 내놓지 않는다', () => {
    let g = setup([
      { side: 'A', card: zealot, models: 2 },
      { side: 'B', card: zergling, models: 2 },
    ], [], { A: [nerazim, twilightCouncil] })
    g = put(put(g, 'A-Zealot', 15, 14), 'B-Zergling', 15, 4)
    g = { ...g, phase: 'assault' }
    const has = (x: typeof g, after: boolean) => activeOptions(x, 'A-Zealot', after).some((o) => o.ability.id === 'Charge')
    expect(has(g, false)).toBe(true)
    expect(has(g, true)).toBe(false)
    expect(has(updateUnit(g, 'A-Zealot', { disengaged: true }), false)).toBe(false)
  })

  it('제물: 알라라크가 피해를 받을 때 8″ 안 광전사에게 넘기고, 열성의 원이면 그 피해 2를 0으로', () => {
    let g = setup([
      { side: 'A', card: alarak, models: 1 },
      { side: 'A', card: zealot, models: 2, upgrades: [up(zealot, 'Zealous Round')] },
      { side: 'B', card: roach, models: 2 },
    ], [], { A: [nerazim, twilightCouncil] })
    g = put(put(put(g, 'A-Alarak', 15, 14), 'A-Zealot', 15, 18), 'B-Roach', 15, 6)
    g = { ...g, phase: 'assault', turn: 'B' }
    const f = [0.9, 0.9, 0.9, 0.9, 0.05, 0.05, 0.05, 0.05]
    let i = 0
    const roll = rollAttack(g, 'B-Roach', 'A-Alarak', weapon(roach, 'Acid Saliva'), 'ranged', () => f[i++ % f.length])
    const opts = reactionOptions(g, 'A', { kind: 'damage', roll }).filter((o) => o.ability.id === 'Sacrifice')
    expect(opts.length).toBe(2)
    expect(opts.some((o) => o.effect.zealousRound === 'A-Zealot')).toBe(true)
  })

  it('그림자 장막: 배치를 마친 아군 치유(2)', () => {
    let g = setup([
      { side: 'A', card: stalker, models: 2 },
      { side: 'B', card: zergling, models: 2 },
    ], [], { A: [twilightCouncil] })
    g = put(put(g, 'A-Stalker', 10, 20), 'B-Zergling', 10, 10)
    g = updateUnit(g, 'A-Stalker', { damage: 2 })
    const o = reactionOptions(g, 'A', { kind: 'placed', unit: 'A-Stalker' }).find((x) => x.ability.id === 'Veil of Shadows')!
    expect(o).toBeTruthy()
    expect(getUnit(applyReaction(g, o), 'A-Stalker').damage).toBe(0)
  })

  it('네라짐의 힘: 은신을 잃은 아군에 속도(2)와 첫 무기 치명타(2)', () => {
    let g = setup([
      { side: 'A', card: zealot, models: 2 },
      { side: 'B', card: zergling, models: 2 },
    ], [], { A: [nerazim] })
    g = put(put(g, 'A-Zealot', 10, 20), 'B-Zergling', 10, 12)
    const o = reactionOptions(g, 'A', { kind: 'hiddenLost', unit: 'A-Zealot' }).find((x) => x.ability.id === 'Might of the Nerazim')
    expect(o).toBeTruthy()
    const g2 = applyReaction(g, o!)
    expect(getUnit(g2, 'A-Zealot').boosts?.some((b) => b.keyword?.name === 'CRITICAL HIT')).toBe(true)
  })

  it('테란의 끈기: 라운드 시작에 묻고, 쓰면 선공 마커를 가져오며 게임당 1회', () => {
    let g = setup([
      { side: 'A', card: marine, models: 2 },
      { side: 'B', card: zergling, models: 2 },
    ], [], { A: [terranArmedForces] })
    g = { ...g, phase: 'movement', passed: [], firstPlayer: 'B', turn: 'B' }
    const o = reactionOptions(g, 'A', { kind: 'roundStart' }).find((x) => x.ability.id === 'Terran Tenacity')
    expect(o).toBeTruthy()
    const g2 = applyReaction(g, o!)
    expect(g2.firstClaim).toBe('A')
    expect(g2.firstPlayer).toBe('A')
    expect(g2.turn).toBe('A')
    expect(reactionOptions({ ...g2, cards: g.cards }, 'A', { kind: 'roundStart' }).some((x) => x.ability.id === 'Terran Tenacity')).toBe(false)
  })

  it('테란의 끈기: 이미 내가 선공이면 묻지 않는다', () => {
    let g = setup([
      { side: 'A', card: marine, models: 2 },
      { side: 'B', card: zergling, models: 2 },
    ], [], { A: [terranArmedForces] })
    g = { ...g, phase: 'movement', passed: [], firstPlayer: 'A', turn: 'A' }
    expect(reactionOptions(g, 'A', { kind: 'roundStart' }).some((x) => x.ability.id === 'Terran Tenacity')).toBe(false)
  })
})

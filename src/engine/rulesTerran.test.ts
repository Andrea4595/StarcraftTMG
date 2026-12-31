/**
 * 규칙 대조표 빈칸 채우기 (테란): 카드에 적힌 문구대로 엔진이 움직이는지 능력마다 하나씩 본다.
 * 테스트 이름은 카드 문구를 줄여 적는다. 문구와 다르게 구현한 것을 찾으면 엔진을 고친다.
 */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { firebat } from '../data/terran/units/firebat'
import { goliath } from '../data/terran/units/goliath'
import { medic } from '../data/terran/units/medic'
import { marauder } from '../data/terran/units/marauder'
import { siegeTank } from '../data/terran/units/siegeTank'
import { jimRaynor } from '../data/terran/units/jimRaynor'
import { novaAssaultMode } from '../data/terran/units/novaAssaultMode'
import { novaStealthMode } from '../data/terran/units/novaStealthMode'
import { holoDecoy } from '../data/terran/units/holoDecoy'
import { chargeProblem, rangedTargetProblem, templateAimModels, unseenTargetModels } from './attack'
import { raven } from '../data/terran/units/raven'
import { specOpsMarauder } from '../data/terran/units/specOpsMarauder'
import { sabotageDrone } from '../data/terran/units/sabotageDrone'
import { zergling } from '../data/zerg/units/zergling'
import { roach } from '../data/zerg/units/roach'
import { factory } from '../data/terran/tactical/factory'
import { armory } from '../data/terran/tactical/armory'
import { vanadiumPlating } from '../data/terran/tactical/vanadiumPlating'
import { barracksReactor } from '../data/terran/tactical/barracksReactor'
import { barracksTechLab } from '../data/terran/tactical/barracksTechLab'
import { factoryTechLab } from '../data/terran/tactical/factoryTechLab'
import { supplyDepot } from '../data/terran/tactical/supplyDepot'
import { terranArmedForces } from '../data/terran/tactical/terranArmedForces'
import { academy } from '../data/terran/tactical/academy'
import { MISSION_CARDS } from '../data/scenario'
import { raynorsRaiderMarine } from '../data/terran/units/raynorsRaiderMarine'
import { raynorsRaiders } from '../data/terran/tactical/raynorsRaiders'
import { novaCovertOps } from '../data/terran/tactical/novaCovertOps'
import { dropship } from '../data/terran/tactical/dropship'
import { orbitalCommand } from '../data/terran/tactical/orbitalCommand'
import { barracksProxy } from '../data/terran/tactical/barracksProxy'
import { rosterExclusionViolations } from '../roster/rosterCalc'
import { terran } from '../data/terran'
import { flamerAims, flamerLimit, flamerModels, flamerSpot, afterDeploy, checkDeploy, deployRoutes, impactOf, operationalEfficiency, flankCards, surpriseChoices } from '.'
import { checkPileInLead, pileInMovable } from './geometry'
import type { UnitCard, WeaponProfile } from '../types'
import {
  activeOptions,
  afterAction,
  applyActive,
  applyReaction,
  armourBonus,
  availableSupply,
  cardDiscount,
  controlSupply,
  currentSupply,
  disengagePenaltyApplies,
  effectiveWeapon,
  targetPreview,
  formation,
  getUnit,
  isEngaged,
  isHidden,
  aiPlan,
  newGame,
  passiveEvade,
  passiveTough,
  pickProblem,
  placeUnit,
  reactionOptions,
  removeTimedLife,
  resolveDelayed,
  resolveHits,
  resolveMarkers,
  rollAttack,
  seeded,
  snapPick,
  speedOf,
  targetingOverride,
  updateUnit,
  unitDist,
  usesTemplate,
  withStatus,
  type Game,
  type GameConfig,
  type UnitSetup,
} from '.'
import { DECLARE_REACTIONS } from './zerg'
import { markGain } from './cards'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
/** 비용을 낼 자원 카드 (능력 없음) */
const PAY = { id: 'pay', resource: 5, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
function setup(units: UnitSetup[], cards: Parameters<typeof newGame>[2] = {}, markers = [{ n: 5, x: 28, y: 2 }]): Game {
  cards = { A: [...(cards.A ?? []), PAY], B: [...(cards.B ?? []), PAY] }
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers,
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
  }
  return { ...newGame(config, units, cards), phase: 'movement', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const up = (card: UnitCard, id: string) => ({ ability: card.upgrades.find((u) => u.ability.id === id)!.ability })
const weapon = (card: UnitCard, id: string) => card.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.id.toLowerCase() === id.toLowerCase())!
const kws = (g: Game, att: string, tgt: string, w: WeaponProfile) => effectiveWeapon(g, getUnit(g, att), getUnit(g, tgt), w).weapon.stat.keyword.map((k) => `${k.name}${k.suffix ?? ''}`)
const opt = (g: Game, uid: string, id: string) => activeOptions(g, uid).filter((o) => o.ability.id === id)
const status = (g: Game, uid: string, s: string, on = true) => updateUnit(g, uid, { statuses: withStatus(getUnit(g, uid), s, on) })
/** 이 카드가 그 능력을 가졌는지 (기본·업그레이드) */
const has = (c: UnitCard, id: string) => [...c.abilities, ...c.upgrades.map((u) => u.ability)].some((a) => a.id === id)

describe('테란 해병·불곰·의무관', () => {
  it('전투 방패: 근접 공격과 적 특수 능력 피해에 회피 굴림', () => {
    let g = setup([
      { side: 'A', card: marine, models: 5, upgrades: [up(marine, 'Combat Shield')] },
      { side: 'B', card: zergling, models: 4 },
      { side: 'B', card: sabotageDrone, models: 1 },
    ])
    g = put(put(g, 'A-Marine', 10, 20), 'B-Zergling', 10, 14)
    g = applyActive(g, opt(g, 'A-Marine', 'Combat Shield')[0])
    const m = getUnit(g, 'A-Marine')
    expect(passiveEvade(g, getUnit(g, 'B-Zergling'), m, 'melee')).toBeTruthy()
    // 적 특수 능력의 명중 X: 회피 굴림이 붙는다
    const r = resolveHits(g, 'A-Marine', 6, 1, false, seeded(3))
    expect(r.text.ko).toMatch(/회피/)
  })

  it('슬러그 탄·파편 수류탄: 8″ 안 C-14 소총만 회피 억제(1)·상성 D6', () => {
    let g = setup([
      { side: 'A', card: marine, models: 1, upgrades: [up(marine, 'Slugthrower'), up(marine, 'Grenades - Frag')] },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(put(g, 'A-Marine', 10, 20), 'B-Zergling', 10, 13)
    const near = effectiveWeapon(g, getUnit(g, 'A-Marine'), getUnit(g, 'B-Zergling'), weapon(marine, 'C-14 Rifle')).weapon
    expect(near.stat.sDie).toBe('D6')
    expect(near.stat.keyword.some((k) => k.name === 'ANTI-EVADE')).toBe(true)
    g = put(g, 'B-Zergling', 10, 8)
    const far = effectiveWeapon(g, getUnit(g, 'A-Marine'), getUnit(g, 'B-Zergling'), weapon(marine, 'C-14 Rifle')).weapon
    expect(far.stat.sDie).toBe(weapon(marine, 'C-14 Rifle').stat.sDie)
    expect(far.stat.keyword.some((k) => k.name === 'ANTI-EVADE')).toBe(false)
  })

  it('화염방사기 (불붙여 볼까): 원거리는 인구수 2면 2기, 근접 (불 좀 빌려줄까?)은 1기만 화염 템플릿', () => {
    expect(has(firebat, 'Fire it Up')).toBe(true)
    expect(usesTemplate({ card: firebat } as never, weapon(firebat, 'Perdition Flamethrower'), 'ranged')).toBe('FT')
    let g = setup([
      { side: 'A', card: firebat, models: 6, upgrades: [up(firebat, 'Need A Light?')] },
      { side: 'B', card: zergling, models: 10 },
    ])
    g = put(g, 'B-Zergling', 15, 14)
    // 저글링 사이에 바짝 붙인다
    const z = getUnit(g, 'B-Zergling')
    g = placeUnit(g, 'A-Firebat', getUnit(g, 'A-Firebat').models.map((m, i) => ({ ...m, x: z.models[0].x - 3 + i * 1.2, y: z.models[0].y + 1.6, rot: 0 })))
    expect(currentSupply(getUnit(g, 'A-Firebat'))).toBe(2)
    const r = rollAttack({ ...g, phase: 'combat' }, 'A-Firebat', 'B-Zergling', weapon(firebat, 'Flame Strike'), 'melee', seeded(1))
    if (r.template) expect(r.template.shapes.length).toBeLessThanOrEqual(1)
  })

  it('8.7.6 화염 템플릿 직접 놓기: 고른 모형·목표점대로, 한도까지, 빈 목록이면 템플릿 없이', () => {
    let g = setup([
      { side: 'A', card: firebat, models: 2 },
      { side: 'B', card: zergling, models: 10 },
    ])
    g = put(put(g, 'B-Zergling', 15, 12), 'A-Firebat', 15, 18)
    const fb = getUnit(g, 'A-Firebat')
    const zl = getUnit(g, 'B-Zergling')
    const w = weapon(firebat, 'Perdition Flamethrower')
    const k = flamerLimit(fb, 'ranged')
    const fms = flamerModels(g, fb, zl, w, 'ranged')
    expect(fms.length).toBeGreaterThan(0)
    const aim = flamerAims(g, fb, fms[0], zl, w, 'ranged')[0]
    const one = rollAttack(g, 'A-Firebat', 'B-Zergling', w, 'ranged', seeded(1), { flames: [{ from: fms[0].id, aim }] })
    expect(one.template?.shapes).toHaveLength(1)
    expect(one.template?.flames).toEqual([{ from: fms[0].id, aim }])
    // 같은 모형 둘, 한도 넘는 수, 사거리 밖 목표점은 버린다
    const many = rollAttack(g, 'A-Firebat', 'B-Zergling', w, 'ranged', seeded(1), { flames: [...fms, ...fms].map((m) => ({ from: m.id, aim })) })
    expect(many.template!.shapes.length).toBeLessThanOrEqual(k)
    const none = rollAttack(g, 'A-Firebat', 'B-Zergling', w, 'ranged', seeded(1), { flames: [] })
    expect(none.template).toBeUndefined()
    expect(none.models).toBe(fms.length)
  })

  it('8.7.6 화염 템플릿 방향 틀기: 좁은 끝은 베이스 가장자리, 축은 늘 목표점을 지나고, 끝까지 틀면 베이스에 접한다', () => {
    const c = { x: 10, y: 10 }
    const at = { x: 10, y: 6 }
    const r = 0.6
    for (const skew of [0, 0.5, -0.5, 1, -1]) {
      const sp = flamerSpot(c, r, at, skew)
      expect(Math.hypot(sp.x - c.x, sp.y - c.y)).toBeCloseTo(r, 5)
      // 축이 목표점을 지난다: 좁은 끝 → 목표점 방향 = dir
      expect(Math.atan2(at.y - sp.y, at.x - sp.x)).toBeCloseTo(sp.dir, 5)
      // 축은 베이스 밖으로 나간다
      expect((sp.x - c.x) * Math.cos(sp.dir) + (sp.y - c.y) * Math.sin(sp.dir)).toBeGreaterThanOrEqual(-1e-6)
    }
    expect(flamerSpot(c, r, at, 0).dir).toBeCloseTo(-Math.PI / 2, 5)
    expect(flamerSpot(c, r, at, 1).dir - flamerSpot(c, r, at, 0).dir).toBeCloseTo(Math.asin(r / 4) * 0.999, 4)
    expect(flamerSpot(c, r, at, 3).dir).toBeCloseTo(flamerSpot(c, r, at, 1).dir, 6)
    let g = setup([
      { side: 'A', card: firebat, models: 2 },
      { side: 'B', card: zergling, models: 10 },
    ])
    g = put(put(g, 'B-Zergling', 15, 12), 'A-Firebat', 15, 18)
    const fb = getUnit(g, 'A-Firebat')
    const zl = getUnit(g, 'B-Zergling')
    const w = weapon(firebat, 'Perdition Flamethrower')
    const m = flamerModels(g, fb, zl, w, 'ranged')[0]
    const aim = flamerAims(g, fb, m, zl, w, 'ranged')[0]
    const straight = rollAttack(g, 'A-Firebat', 'B-Zergling', w, 'ranged', seeded(1), { flames: [{ from: m.id, aim }] })
    const turned = rollAttack(g, 'A-Firebat', 'B-Zergling', w, 'ranged', seeded(1), { flames: [{ from: m.id, aim, skew: 1 }] })
    expect(turned.template?.flames).toEqual([{ from: m.id, aim, skew: 1 }])
    expect(turned.template!.shapes[0].dir).not.toBeCloseTo(straight.template!.shapes[0].dir!, 3)
  })

  it('의료 팩: 4″ 안 다른 생체 아군, 치유 = 4″ 안 의무관 수 (+1 안정화 의료 팩)', () => {
    let g = setup([
      { side: 'A', card: medic, models: 2, upgrades: [up(medic, 'Stabilizer Medpacks')] },
      { side: 'A', card: marine, models: 5 },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(put(put(g, 'A-Medic', 10, 22), 'A-Marine', 10, 19), 'B-Zergling', 25, 5)
    g = updateUnit(g, 'A-Marine', { damage: 3 })
    const o = opt(g, 'A-Medic', 'Medpack')
    expect(o).toHaveLength(1)
    expect(getUnit(o[0].apply(g), 'A-Marine').damage).toBe(0)
    expect(o[0].summary.en).toMatch(/HEAL \(3\)/)
    // 4″ 밖이면 못 쓴다
    const far = put(g, 'A-Marine', 10, 10)
    expect(opt(far, 'A-Medic', 'Medpack')).toHaveLength(0)
  })

  it('광학 섬광탄: 12″ (섬광 수류탄 발사기 16″), 원거리 무기 사거리(4) 약화, 장거리 사격 불가', () => {
    let g = setup([
      { side: 'A', card: medic, models: 1 },
      { side: 'B', card: roach, models: 1 },
    ])
    g = put(put(g, 'A-Medic', 10, 24), 'B-Roach', 10, 10)
    expect(opt(g, 'A-Medic', 'Optical Flare')).toHaveLength(0)
    let g2 = setup([
      { side: 'A', card: medic, models: 1, upgrades: [up(medic, 'A-13 Flash Grenade Launcher')] },
      { side: 'B', card: roach, models: 1 },
      { side: 'A', card: marine, models: 1 },
    ])
    g2 = put(put(put(g2, 'A-Medic', 10, 24), 'B-Roach', 10, 10), 'A-Marine', 20, 20)
    const o = opt(g2, 'A-Medic', 'Optical Flare')
    expect(o).toHaveLength(1)
    g2 = applyActive(g2, o[0])
    const acid = getUnit(g2, 'B-Roach').card.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng !== 'E')!
    const w = effectiveWeapon(g2, getUnit(g2, 'B-Roach'), getUnit(g2, 'A-Marine'), acid).weapon
    expect(w.stat.rng).toBe((acid.stat.rng as number) - 4)
    expect(w.stat.keyword.some((k) => k.name === 'LONG RANGE')).toBe(false)
  })

  it('첨단 의료 시설: 보급품 계산에서 0', () => {
    let g = setup([
      { side: 'A', card: medic, models: 2, upgrades: [up(medic, 'Advanced Medic Facilities')] },
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    const before = availableSupply(g, 'A')
    g = put(g, 'A-Medic', 10, 24)
    expect(availableSupply(g, 'A')).toBe(before)
  })

  it('타소니스의 베테랑: 마커 3″ 안이면 방어 +1', () => {
    let g = setup([
      { side: 'A', card: marauder, models: 1, upgrades: [up(marauder, 'Veteran of Tarsonis')] },
      { side: 'B', card: zergling, models: 1 },
    ], undefined, [{ n: 5, x: 15, y: 15 }])
    g = put(put(g, 'A-Marauder', 15, 17.5), 'B-Zergling', 2, 2)
    expect(armourBonus(g, getUnit(g, 'A-Marauder')).x).toBe(1)
    g = put(g, 'A-Marauder', 15, 25)
    expect(armourBonus(g, getUnit(g, 'A-Marauder')).x).toBe(0)
  })

  it('레이저 조준 장치: 쿼드 K12 장거리 사격(16″)', () => {
    let g = setup([
      { side: 'A', card: marauder, models: 1, upgrades: [up(marauder, 'Laser Targeting Systems')] },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(put(g, 'A-Marauder', 10, 24), 'B-Zergling', 10, 4)
    expect(kws(g, 'A-Marauder', 'B-Zergling', weapon(marauder, 'Quad K12'))).toContain('LONG RANGE(16")')
  })
})

describe('테란 기계·영웅', () => {
  it('표적 고정: 12″ 안 적, 골리앗 자동포가 그 적을 노리면 상성 경장갑·중장갑, D3+1', () => {
    let g = setup([
      { side: 'A', card: goliath, models: 1 },
      { side: 'B', card: roach, models: 1 },
    ])
    g = put(put(g, 'A-Goliath', 10, 24), 'B-Roach', 10, 14)
    const o = opt(g, 'A-Goliath', 'Target Lock')
    expect(o).toHaveLength(1)
    g = applyActive(g, o[0])
    const w = effectiveWeapon(g, getUnit(g, 'A-Goliath'), getUnit(g, 'B-Roach'), weapon(goliath, 'Autocannon')).weapon
    expect(w.stat.sDie).toBe('D3+1')
    expect(w.stat.surge).toEqual(expect.arrayContaining(['Light', 'Armoured']))
    g = put(g, 'B-Roach', 10, 4)
    expect(opt(g, 'A-Goliath', 'Target Lock')).toHaveLength(0)
  })

  it('아레스급 조준 장치: 자동포·하부 기관총에 정밀(1)', () => {
    let g = setup([
      { side: 'A', card: goliath, models: 1, upgrades: [up(goliath, 'Ares-Class Targeting System')] },
      { side: 'B', card: roach, models: 1 },
    ])
    g = put(put(g, 'A-Goliath', 10, 24), 'B-Roach', 10, 14)
    expect(kws(g, 'A-Goliath', 'B-Roach', weapon(goliath, 'Autocannon'))).toContain('PRECISION(1)')
    expect(kws(g, 'A-Goliath', 'B-Roach', weapon(goliath, 'Underbelly Machine Gun'))).toContain('PRECISION(1)')
  })

  it('불굴: 교전 중에도 교전 안 한 적을 노리고, 그 적은 회피 굴림', () => {
    expect(has(goliath, 'Indomitable')).toBe(true)
    let g = setup([
      { side: 'A', card: goliath, models: 1 },
      { side: 'B', card: zergling, models: 2 },
      { side: 'B', card: roach, models: 1 },
    ])
    g = put(put(put(g, 'A-Goliath', 10, 20), 'B-Roach', 10, 10), 'B-Zergling', 10, 20)
    const gol = getUnit(g, 'A-Goliath')
    const z = getUnit(g, 'B-Zergling')
    g = placeUnit(g, 'B-Zergling', z.models.map((m, i) => ({ ...m, x: gol.models[0].x - 0.6 + i * 1.2, y: gol.models[0].y - gol.r - z.r - 0.3 })))
    expect(isEngaged(g, getUnit(g, 'A-Goliath'))).toBe(true)
    expect(targetingOverride(g, getUnit(g, 'A-Goliath'), getUnit(g, 'B-Roach'), weapon(goliath, 'Autocannon'))?.ok).toBe(true)
    expect(passiveEvade(g, getUnit(g, 'A-Goliath'), getUnit(g, 'B-Roach'), 'ranged')).toBeTruthy()
    expect(passiveEvade(g, getUnit(g, 'B-Roach'), getUnit(g, 'A-Goliath'), 'ranged')).toBeTruthy()
  })

  it('지휘관: 마커 점령과 이탈 판정에서 인구수 +1', () => {
    expect(has(jimRaynor, 'Commander')).toBe(true)
    let g = setup([
      { side: 'A', card: jimRaynor, models: 1 },
      { side: 'B', card: zergling, models: 2 },
    ], undefined, [{ n: 5, x: 15, y: 15 }])
    g = put(g, 'A-Jim Raynor', 15, 17)
    const r = getUnit(g, 'A-Jim Raynor')
    expect(controlSupply(g, r, currentSupply(r))).toBe(currentSupply(r) + 1)
    // 이탈: 레이너 인구수(+1)가 교전한 적보다 크면 불이익 없음
    const z = getUnit(g, 'B-Zergling')
    g = placeUnit(g, 'B-Zergling', z.models.map((m, i) => ({ ...m, x: r.models[0].x - 0.6 + i * 1.2, y: r.models[0].y + r.r + z.r + 0.3 })))
    const foe = currentSupply(getUnit(g, 'B-Zergling'))
    const mine = currentSupply(getUnit(g, 'A-Jim Raynor')) + 1
    expect(disengagePenaltyApplies(g, getUnit(g, 'A-Jim Raynor'))).toBe(mine <= foe)
  })

  it('자유의 투사: 레이너 8″ 안 아군의 경합 인구수는 1 밑으로 안 내려간다', () => {
    expect(has(jimRaynor, 'Freedom Fighters')).toBe(true)
    let g = setup([
      { side: 'A', card: jimRaynor, models: 1 },
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(put(g, 'A-Jim Raynor', 15, 20), 'A-Marine', 15, 15)
    expect(controlSupply(g, getUnit(g, 'A-Marine'), 0)).toBe(1)
    g = put(g, 'A-Marine', 15, 5)
    expect(controlSupply(g, getUnit(g, 'A-Marine'), 0)).toBe(0)
  })

  it('명령: 8″ 안 다른 생체 아군, 1 CP 첫 무기 치명타(2), 2 CP 활성화 마커 제거', () => {
    let g = setup([
      { side: 'A', card: jimRaynor, models: 1 },
      { side: 'A', card: marine, models: 5 },
      { side: 'A', card: goliath, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ], { A: [factory, armory] })
    g = put(put(put(put(g, 'A-Jim Raynor', 15, 20), 'A-Marine', 15, 15), 'A-Goliath', 18, 22), 'B-Zergling', 2, 2)
    g = updateUnit(g, 'A-Marine', { activated: true })
    const o = opt(g, 'A-Jim Raynor', 'Orders')
    expect(o.every((x) => x.target === 'A-Marine')).toBe(true)
    const crit = o.find((x) => /CRITICAL/.test(x.summary.en))!
    expect(crit.cost).toBe(1)
    const reset = o.find((x) => /Activation Marker/.test(x.summary.en))!
    expect(reset.cost).toBe(2)
    expect(getUnit(applyActive(g, reset), 'A-Marine').activated).toBe(false)
  })

  it('중장갑 장판: 공성 모드가 아닐 때 방어 굴림에 강인함(1)', () => {
    expect(has(siegeTank, 'Heavy Plating')).toBe(true)
    let g = setup([
      { side: 'A', card: siegeTank, models: 1, upgrades: [up(siegeTank, 'Mode Transformation')] },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(g, 'A-Siege Tank', 15, 20)
    expect(passiveTough(g, getUnit(g, 'A-Siege Tank')).x).toBe(1)
    g = status(g, 'A-Siege Tank', 'SIEGE MODE')
    expect(passiveTough(g, getUnit(g, 'A-Siege Tank')).x).toBe(0)
  })

  it('영거리 사격: 공성 모드에서 교전 중인 적은 못 노린다', () => {
    expect(has(siegeTank, 'Point Blank')).toBe(true)
    let g = setup([
      { side: 'A', card: siegeTank, models: 1, upgrades: [up(siegeTank, 'Mode Transformation')] },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(g, 'A-Siege Tank', 15, 20)
    const t = getUnit(g, 'A-Siege Tank')
    const z = getUnit(g, 'B-Zergling')
    g = placeUnit(g, 'B-Zergling', [{ ...z.models[0], x: t.models[0].x, y: t.models[0].y - t.r - z.r - 0.2 }])
    g = status(g, 'A-Siege Tank', 'SIEGE MODE')
    expect(targetingOverride(g, getUnit(g, 'A-Siege Tank'), getUnit(g, 'B-Zergling'), weapon(siegeTank, 'Shock Cannon'))?.ok).toBe(false)
  })

  it('11장 공성 모드: 대열 정비 불가', () => {
    let g = setup([
      { side: 'A', card: siegeTank, models: 1, upgrades: [up(siegeTank, 'Mode Transformation')] },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(g, 'A-Siege Tank', 15, 20)
    const t = getUnit(g, 'A-Siege Tank')
    const z = getUnit(g, 'B-Zergling')
    g = placeUnit(g, 'B-Zergling', [{ ...z.models[0], x: t.models[0].x, y: t.models[0].y - t.r - z.r - 1 }])
    expect(pileInMovable(g, getUnit(g, 'A-Siege Tank'), t.models[0])).toBe(true)
    g = status(g, 'A-Siege Tank', 'SIEGE MODE')
    const s = getUnit(g, 'A-Siege Tank')
    expect(pileInMovable(g, s, s.models[0])).toBe(false)
    expect(checkPileInLead(g, s, { ...s.models[0], y: s.models[0].y - 0.5 }).ok).toBe(false)
  })

  it('여진탄: 공성 모드 피해 = 대상 크기 (최소 1)', () => {
    expect(has(siegeTank, 'Aftershock Rounds')).toBe(true)
    let g = setup([
      { side: 'A', card: siegeTank, models: 1, upgrades: [up(siegeTank, 'Mode Transformation')] },
      { side: 'B', card: zergling, models: 1 },
      { side: 'B', card: roach, models: 1 },
    ])
    g = status(put(put(put(g, 'A-Siege Tank', 15, 24), 'B-Zergling', 10, 10), 'B-Roach', 20, 10), 'A-Siege Tank', 'SIEGE MODE')
    const sc = weapon(siegeTank, 'Shock Cannon')
    expect(effectiveWeapon(g, getUnit(g, 'A-Siege Tank'), getUnit(g, 'B-Zergling'), sc).weapon.stat.dmg).toBe(Math.max(1, zergling.stat.siz ?? 1))
    expect(effectiveWeapon(g, getUnit(g, 'A-Siege Tank'), getUnit(g, 'B-Roach'), sc).weapon.stat.dmg).toBe(Math.max(1, roach.stat.siz ?? 1))
    // 대상 고르기 전 꼬리표: 피해 값
    expect(targetPreview(g, getUnit(g, 'A-Siege Tank'), getUnit(g, 'B-Roach'), sc, 'ranged')?.tag.ko).toBe(`피해 ${roach.stat.siz}`)
    // 잠복하면 크기 0 → 최소 피해 1, 이유를 쓴다 (사용자 2026-12-23)
    g = status(g, 'B-Roach', 'BURROWED')
    const eb = effectiveWeapon(g, getUnit(g, 'A-Siege Tank'), getUnit(g, 'B-Roach'), sc)
    expect(eb.weapon.stat.dmg).toBe(1)
    expect(eb.notes.map((n) => n.ko).join()).toContain(`잠복 중이라 크기 ${roach.stat.siz}→0, 피해 1`)
    const pv = targetPreview(g, getUnit(g, 'A-Siege Tank'), getUnit(g, 'B-Roach'), sc, 'ranged')
    expect(pv?.tag.ko).toBe('피해 1 · 회피')
    expect(pv?.lines.map((n) => n.ko)).toContain('잠복: 모든 공격에 회피 굴림')
  })

  it('성형 폭발·지능형 포탄: 공성 모드 사격 선언 때, 게임당 1회', () => {
    let g = setup([
      { side: 'A', card: siegeTank, models: 1, upgrades: [up(siegeTank, 'Mode Transformation'), up(siegeTank, 'Shaped Blast'), up(siegeTank, 'Smart Shells')] },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = { ...put(put(g, 'A-Siege Tank', 15, 24), 'B-Zergling', 15, 5), phase: 'assault' }
    const ab = (id: string) => getUnit(g, 'A-Siege Tank').card.abilities.find((a) => a.id === id) as never
    expect(DECLARE_REACTIONS['Shaped Blast'](g, getUnit(g, 'A-Siege Tank'), ab('Shaped Blast'))).toHaveLength(0)
    g = status(g, 'A-Siege Tank', 'SIEGE MODE')
    const sb = DECLARE_REACTIONS['Shaped Blast'](g, getUnit(g, 'A-Siege Tank'), ab('Shaped Blast'))
    expect(sb).toHaveLength(1)
    const g2 = sb[0].apply(g)
    const k = kws(g2, 'A-Siege Tank', 'B-Zergling', weapon(siegeTank, 'Shock Cannon'))
    expect(k).toContain('PINPOINT')
    expect(k).toContain('LOCKED IN(4)')
    expect(DECLARE_REACTIONS['Shaped Blast'](g2, getUnit(g2, 'A-Siege Tank'), ab('Shaped Blast'))).toHaveLength(0)
    const ss = DECLARE_REACTIONS['Smart Shells'](g, getUnit(g, 'A-Siege Tank'), ab('Smart Shells'))[0].apply(g)
    const k2 = kws(ss, 'A-Siege Tank', 'B-Zergling', weapon(siegeTank, 'Shock Cannon'))
    expect(k2).toContain('INDIRECT FIRE')
    expect(k2).toContain('LONG RANGE(24")')
  })

  it('협공: 교전 안 한 아군 8″ 안의 적을 충격포로 노릴 수 있다', () => {
    let g = setup([
      { side: 'A', card: siegeTank, models: 1, upgrades: [up(siegeTank, 'Coordinated Strike')] },
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    const rng = weapon(siegeTank, 'Shock Cannon').stat.rng as number
    g = put(put(put(g, 'A-Siege Tank', 2, 28), 'A-Marine', 26, 6), 'B-Zergling', 28, 2)
    expect(Math.hypot(26, 26)).toBeGreaterThan(rng)
    const o = opt(g, 'A-Siege Tank', 'Coordinated Strike')
    expect(o.map((x) => x.target)).toEqual(['A-Marine'])
  })

  it('협공: 이미 활성화한 아군도, 지금 8″ 안에 적이 없는 아군도 고를 수 있다 (교전 중이 아닌 아군 아무나, 시뮬 제보 2026-12-24)', () => {
    let g = setup([
      { side: 'A', card: siegeTank, models: 1, upgrades: [up(siegeTank, 'Coordinated Strike')] },
      { side: 'A', card: marine, models: 1 },
      { side: 'A', card: marauder, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    // 해병은 이미 활성화했고 8″ 안에 적이 있다. 불곰은 8″ 안에 적이 아직 없다 (적이 나중에 다가올 수 있다)
    g = put(put(put(put(g, 'A-Siege Tank', 2, 28), 'A-Marine', 26, 6), 'A-Marauder', 40, 40), 'B-Zergling', 28, 2)
    g = updateUnit(g, 'A-Marine', { activated: true })
    const o = opt(g, 'A-Siege Tank', 'Coordinated Strike')
    expect(o.map((x) => x.target).sort()).toEqual(['A-Marauder', 'A-Marine'])
    // AI는 지금 노릴 적이 있는 아군을 더 높게 본다
    expect(o.find((x) => x.target === 'A-Marine')!.weight).toBeGreaterThan(o.find((x) => x.target === 'A-Marauder')!.weight)
  })

  it('협공: 구조물(파괴 드론)은 고를 수 없다 (구조물: 별도 언급이 없는 한 능력의 대상이 될 수 없다)', () => {
    let g = setup([
      { side: 'A', card: siegeTank, models: 1, upgrades: [up(siegeTank, 'Coordinated Strike')] },
      { side: 'A', card: marine, models: 1 },
      { side: 'A', card: sabotageDrone, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(put(put(put(g, 'A-Siege Tank', 2, 28), 'A-Marine', 26, 6), 'A-Sabotage Drone', 30, 6), 'B-Zergling', 28, 2)
    const o = opt(g, 'A-Siege Tank', 'Coordinated Strike')
    expect(o.map((x) => x.target)).toEqual(['A-Marine'])
  })

  it('협공: 시야도 고른 아군 모형에서 잰다 (그 모형을 행동하는 모형으로), 그 아군이 없어지면 못 쓴다 (시뮬 제보 2026-12-24)', () => {
    let g = setup([
      { side: 'A', card: siegeTank, models: 1, upgrades: [up(siegeTank, 'Coordinated Strike')] },
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = status(put(put(put(g, 'A-Siege Tank', 15, 28), 'A-Marine', 20, 6), 'B-Zergling', 15, 4), 'A-Siege Tank', 'SIEGE MODE')
    // 전차와 저글링 사이 높은 벽: 전차에서는 안 보이지만 해병에서는 보인다
    const wall = { id: 'w', kind: 'wall', size: 3, poly: [{ x: 10, y: 14 }, { x: 20, y: 14 }, { x: 20, y: 15 }, { x: 10, y: 15 }] }
    g = { ...g, config: { ...g.config, terrain: [wall as never] } }
    const cannon = weapon(siegeTank, 'Shock Cannon')
    expect(rangedTargetProblem(g, getUnit(g, 'A-Siege Tank'), getUnit(g, 'B-Zergling'), cannon)).not.toBeNull()
    g = applyActive(g, opt(g, 'A-Siege Tank', 'Coordinated Strike').find((x) => x.target === 'A-Marine')!)
    expect(JSON.stringify(rangedTargetProblem(g, getUnit(g, 'A-Siege Tank'), getUnit(g, 'B-Zergling'), cannon))).toBe('null')
    // 폭발 템플릿 목표점·보이는 모형도 해병 기준 (전에는 전차에서 재서 벽 너머 적이 목표점이 안 되고 피해가 0이었다)
    const tank = getUnit(g, 'A-Siege Tank')
    const zl = getUnit(g, 'B-Zergling')
    const eff = effectiveWeapon(g, tank, zl, cannon).weapon
    expect(templateAimModels(g, tank, zl, eff, 'ranged')).toEqual(zl.models.map((m) => m.id))
    expect(unseenTargetModels(g, tank, zl, eff)).toEqual([])
    const roll = rollAttack(g, 'A-Siege Tank', 'B-Zergling', cannon, 'ranged', () => 0.99)
    expect(roll.visible).toBeUndefined()
    expect(roll.removed).toBe(1)
    // 해병이 없어지면 원래 사거리·시야로만
    const gone = updateUnit(g, 'A-Marine', { models: [], onField: false })
    expect(rangedTargetProblem(gone, getUnit(gone, 'A-Siege Tank'), getUnit(gone, 'B-Zergling'), cannon)).not.toBeNull()
  })
})

describe('테란 노바·밤까마귀·특수작전 불곰', () => {
  it('keywords-5 / 유령 시야경·탐지: 6″ 안의 적은 은신을 잃는다', () => {
    expect(has(novaAssaultMode, 'Ghost Visor') && has(raven, 'Detection')).toBe(true)
    let g = setup([
      { side: 'A', card: novaAssaultMode, models: 1 },
      { side: 'A', card: raven, models: 1 },
      { side: 'B', card: roach, models: 1 },
    ])
    g = status(put(put(put(g, 'A-Nova Assault Mode', 2, 28), 'A-Raven', 28, 28), 'B-Roach', 15, 10), 'B-Roach', 'HIDDEN')
    expect(isHidden(g, getUnit(g, 'B-Roach'))).toBe(true)
    expect(isHidden(put(g, 'A-Nova Assault Mode', 15, 15), getUnit(g, 'B-Roach'))).toBe(false)
    expect(isHidden(put(g, 'A-Raven', 15, 15), getUnit(g, 'B-Roach'))).toBe(false)
  })

  it('초강력 자극제: 속도(2) 강화, 모든 무기 정밀(2)', () => {
    let g = setup([
      { side: 'A', card: novaAssaultMode, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(put(g, 'A-Nova Assault Mode', 15, 20), 'B-Zergling', 15, 12)
    const before = speedOf(getUnit(g, 'A-Nova Assault Mode'))
    g = applyActive(g, opt(g, 'A-Nova Assault Mode', 'Super Stimpack')[0])
    expect(speedOf(getUnit(g, 'A-Nova Assault Mode'))).toBe(before + 2)
    for (const w of novaAssaultMode.abilities.filter((a): a is WeaponProfile => a.kind === 'weapon')) expect(kws(g, 'A-Nova Assault Mode', 'B-Zergling', w)).toContain('PRECISION(2)')
  })

  it('위상 반응로 전투복: 교전 중이 아니면 배치(6)', () => {
    let g = setup([
      { side: 'A', card: novaAssaultMode, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = { ...put(put(g, 'A-Nova Assault Mode', 15, 20), 'B-Zergling', 15, 10), phase: 'assault' }
    expect(opt(g, 'A-Nova Assault Mode', 'Phase Reactor Suit')[0].place?.range).toBe(6)
    const n = getUnit(g, 'A-Nova Assault Mode')
    const z = getUnit(g, 'B-Zergling')
    g = placeUnit(g, 'B-Zergling', [{ ...z.models[0], x: n.models[0].x, y: n.models[0].y - n.r - z.r - 0.2 }])
    expect(opt(g, 'A-Nova Assault Mode', 'Phase Reactor Suit')).toHaveLength(0)
  })

  it('전술 은폐복: 행동을 마치면 은신', () => {
    expect(has(novaStealthMode, 'Tactical Stealth Suit')).toBe(true)
    let g = setup([
      { side: 'A', card: novaStealthMode, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(g, 'A-Nova Stealth Mode', 15, 20)
    g = afterAction(g, 'A-Nova Stealth Mode')
    expect(getUnit(g, 'A-Nova Stealth Mode').statuses).toContain('HIDDEN')
  })

  it('헤드샷: 정지·교전 안 함일 때 캐니스터 소총 피해 3, 집중 사격(1)', () => {
    let g = setup([
      { side: 'A', card: novaStealthMode, models: 1 },
      { side: 'B', card: roach, models: 1 },
    ])
    g = { ...put(put(g, 'A-Nova Stealth Mode', 15, 24), 'B-Roach', 15, 8), phase: 'assault' }
    // 움직였거나 교전 중이면 못 쓴다
    expect(opt(status(g, 'A-Nova Stealth Mode', 'STATIONARY', false), 'A-Nova Stealth Mode', 'Head Shot')).toHaveLength(0)
    g = status(g, 'A-Nova Stealth Mode', 'STATIONARY')
    const o = opt(g, 'A-Nova Stealth Mode', 'Head Shot')
    expect(o).toHaveLength(1)
    g = applyActive(g, o[0])
    // 게임당 1회
    expect(opt(updateUnit(g, 'A-Nova Stealth Mode', { reactionsUsed: undefined, activesUsed: undefined }), 'A-Nova Stealth Mode', 'Head Shot')).toHaveLength(0)
    const w = effectiveWeapon(g, getUnit(g, 'A-Nova Stealth Mode'), getUnit(g, 'B-Roach'), weapon(novaStealthMode, 'C-20A Canister Rifle')).weapon
    expect(w.stat.dmg).toBe(3)
    expect(w.stat.keyword.some((k) => k.name === 'CONCENTRATED FIRE')).toBe(true)
  })

  it('홀로 미끼: 시한부 (라운드 끝에 제거), 미끼는 교전하지 않고 마커를 경합하지 못한다', () => {
    expect(has(holoDecoy, 'Timed Life') && has(holoDecoy, 'Decoy')).toBe(true)
    let g = setup([
      { side: 'A', card: holoDecoy, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ], undefined, [{ n: 5, x: 15, y: 15 }])
    g = put(put(g, 'A-' + holoDecoy.id, 15, 15), 'B-Zergling', 2, 2)
    const res = resolveMarkers(g)
    expect(res[0].contest.some((c) => c.unit.uid === 'A-' + holoDecoy.id)).toBe(false)
    const d = getUnit(g, 'A-' + holoDecoy.id)
    const z = getUnit(g, 'B-Zergling')
    g = placeUnit(g, 'B-Zergling', [{ ...z.models[0], x: d.models[0].x, y: d.models[0].y - d.r - z.r - 0.1 }])
    expect(isEngaged(g, getUnit(g, 'B-Zergling'))).toBe(false)
    // 분신은 돌격 행동을 할 수 없고, 적도 분신에게 돌격할 수 없다
    expect(chargeProblem(g, getUnit(g, 'A-' + holoDecoy.id), getUnit(g, 'B-Zergling'))).not.toBeNull()
    expect(chargeProblem(g, getUnit(g, 'B-Zergling'), getUnit(g, 'A-' + holoDecoy.id))).not.toBeNull()
    expect(removeTimedLife(g).units.some((u) => u.uid === 'A-' + holoDecoy.id)).toBe(false)
  })

  it('대장갑 미사일: 12″ 안 적에 방어(1) 약화', () => {
    let g = setup([
      { side: 'A', card: raven, models: 1 },
      { side: 'B', card: roach, models: 1 },
    ])
    g = put(put(g, 'A-Raven', 15, 24), 'B-Roach', 15, 14)
    g = applyActive(g, opt(g, 'A-Raven', 'Anti-Armour Missile')[0])
    expect(getUnit(g, 'B-Roach').mods?.some((m) => m.stat === 'arm' && m.debuff && m.x === 1)).toBe(true)
  })

  it('특공 자극제: 속도(3), 쿼드 K12와 근접 무기 정밀(2)', () => {
    let g = setup([
      { side: 'A', card: specOpsMarauder, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    const uid = 'A-' + specOpsMarauder.id
    g = put(put(g, uid, 15, 20), 'B-Zergling', 15, 12)
    const before = speedOf(getUnit(g, uid))
    g = applyActive(g, opt(g, uid, 'Commando Stimpack')[0])
    expect(speedOf(getUnit(g, uid))).toBe(before + 3)
    expect(kws(g, uid, 'B-Zergling', weapon(specOpsMarauder, 'Quad K12'))).toContain('PRECISION(2)')
  })

  it('자기 레일 탄약: 게임 첫 쿼드 K12 공격만 [중장갑](3) 관통', () => {
    let g = setup([
      { side: 'A', card: specOpsMarauder, models: 1 },
      { side: 'B', card: roach, models: 1 },
    ])
    const uid = 'A-' + specOpsMarauder.id
    g = put(put(g, uid, 15, 20), 'B-Roach', 15, 12)
    expect(kws(g, uid, 'B-Roach', weapon(specOpsMarauder, 'Quad K12'))).toContain('PIERCEArmoured (3)')
    g = updateUnit(g, uid, { gameUsed: ['Magrail Munitions'] })
    expect(kws(g, uid, 'B-Roach', weapon(specOpsMarauder, 'Quad K12'))).not.toContain('PIERCEArmoured (3)')
  })

  it('제압탄: 8″ 안 아군에게 돌격 선언한 적에 속도(3) 약화', () => {
    let g = setup([
      { side: 'A', card: specOpsMarauder, models: 1 },
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    const uid = 'A-' + specOpsMarauder.id
    g = { ...put(put(put(g, uid, 15, 22), 'A-Marine', 15, 16), 'B-Zergling', 15, 10), phase: 'assault', turn: 'B' }
    const o = reactionOptions(g, 'A', { kind: 'chargeDeclared', unit: 'B-Zergling', target: 'A-Marine' }).find((x) => x.ability.id === 'Suppression Shells')
    expect(o?.effect.addMod?.mod.x).toBe(3)
    const far = put(g, uid, 2, 28)
    expect(reactionOptions(far, 'A', { kind: 'chargeDeclared', unit: 'B-Zergling', target: 'A-Marine' }).some((x) => x.ability.id === 'Suppression Shells')).toBe(false)
  })
})

describe('테란 전술 카드', () => {
  it('차량 장갑·결정 합금: 기계 유닛 방어 굴림 전에 강인함(1)·경감(2)', () => {
    let g = setup([
      { side: 'A', card: goliath, models: 1 },
      { side: 'B', card: roach, models: 2 },
    ], { A: [armory, vanadiumPlating] })
    g = { ...put(put(g, 'A-Goliath', 15, 22), 'B-Roach', 15, 12), phase: 'assault', turn: 'B' }
    const roll = rollAttack(g, 'B-Roach', 'A-Goliath', weapon(roach, 'Acid Saliva') ?? (roach.abilities.find((a) => a.kind === 'weapon' && a.stat.rng !== 'E') as WeaponProfile), 'ranged', seeded(4))
    const r = { ...roll, hits: Math.max(roll.hits, 2), surged: Math.max(roll.surged, 1) }
    const o = reactionOptions(g, 'A', { kind: 'beforeArmour', roll: r })
    expect(o.find((x) => x.ability.id === 'Vehicle Plating')?.effect.mods?.tough).toBe(1)
    expect(o.find((x) => x.ability.id === 'Crystalline Alloy')?.effect.mods?.dodge).toBe(2)
  })

  it('차량 무기·폭발 좀 해 볼까: 기계·생체 첫 원거리 무기 치명타(1)·회피 억제(1)', () => {
    let g = setup([
      { side: 'A', card: goliath, models: 1 },
      { side: 'A', card: marine, models: 2 },
      { side: 'B', card: roach, models: 1 },
    ], { A: [armory, barracksTechLab] })
    g = { ...put(put(put(g, 'A-Goliath', 10, 22), 'A-Marine', 20, 22), 'B-Roach', 15, 12), phase: 'assault' }
    expect(opt(g, 'A-Marine', 'Vehicle Weapons')).toHaveLength(0)
    const g1 = applyActive(g, opt(g, 'A-Goliath', 'Vehicle Weapons')[0])
    expect(kws(g1, 'A-Goliath', 'B-Roach', weapon(goliath, 'Autocannon'))).toContain('CRITICAL HIT(1)')
    expect(opt(g, 'A-Goliath', "Let's Have a Blast!")).toHaveLength(0)
    const g2 = applyActive(g, opt(g, 'A-Marine', "Let's Have a Blast!")[0])
    expect(kws(g2, 'A-Marine', 'B-Roach', weapon(marine, 'C-14 Rifle'))).toContain('ANTI-EVADE(1)')
  })

  it('납작하게 만들어!: 정지 상태 기계 유닛만 첫 원거리 무기 정밀(2)', () => {
    let g = setup([
      { side: 'A', card: goliath, models: 1 },
      { side: 'B', card: roach, models: 1 },
    ], { A: [factoryTechLab] })
    g = { ...put(put(g, 'A-Goliath', 10, 22), 'B-Roach', 15, 12), phase: 'assault' }
    expect(opt(g, 'A-Goliath', "Pound 'Em Flat!")).toHaveLength(0)
    g = status(g, 'A-Goliath', 'STATIONARY')
    const g1 = applyActive(g, opt(g, 'A-Goliath', "Pound 'Em Flat!")[0])
    expect(kws(g1, 'A-Goliath', 'B-Roach', weapon(goliath, 'Autocannon'))).toContain('PRECISION(2)')
  })

  it('현장 수리: 기계 유닛 치유(2)', () => {
    let g = setup([
      { side: 'A', card: goliath, models: 1 },
      { side: 'B', card: roach, models: 1 },
    ], { A: [factory] })
    g = updateUnit(put(put(g, 'A-Goliath', 10, 22), 'B-Roach', 15, 12), 'A-Goliath', { damage: 3 })
    expect(getUnit(applyActive(g, opt(g, 'A-Goliath', 'Field Repair')[0]), 'A-Goliath').damage).toBe(1)
  })

  it('테란 돌격: 생체 아군 돌격 성공 직후 충격(1) 4+', () => {
    let g = setup([
      { side: 'A', card: marine, models: 3 },
      { side: 'B', card: zergling, models: 2 },
    ], { A: [barracksReactor] })
    g = { ...put(put(g, 'A-Marine', 10, 22), 'B-Zergling', 10, 20), phase: 'assault' }
    const o = reactionOptions(g, 'A', { kind: 'chargeDone', unit: 'A-Marine', target: 'B-Zergling' }).find((x) => x.ability.id === 'Terran Charge')!
    expect(o.effect.impact?.impact).toMatchObject({ x: 1, y: 4 })
  })

  it('보급고 추가: 마커 점령·경합 인구수 +1', () => {
    let g = setup([
      { side: 'A', card: marine, models: 3 },
      { side: 'B', card: zergling, models: 2 },
    ], { A: [supplyDepot] }, [{ n: 5, x: 15, y: 15 }])
    g = put(put(g, 'A-Marine', 15, 18), 'B-Zergling', 2, 2)
    const o = opt(g, 'A-Marine', 'Additional Supply Depots')
    expect(o).toHaveLength(1)
    const g1 = applyActive(g, o[0])
    const m = getUnit(g1, 'A-Marine')
    expect(controlSupply(g1, m, currentSupply(m))).toBe(currentSupply(m) + 1)
  })

  it('전술적 후퇴: 이번 라운드 이탈 불이익 무시', () => {
    let g = setup([
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: zergling, models: 6 },
    ], { A: [terranArmedForces] })
    g = put(g, 'B-Zergling', 15, 14)
    const z = getUnit(g, 'B-Zergling')
    g = placeUnit(g, 'A-Marine', [{ ...getUnit(g, 'A-Marine').models[0], x: z.models[0].x, y: z.models[0].y + 1.3 }])
    expect(disengagePenaltyApplies(g, getUnit(g, 'A-Marine'))).toBe(true)
    const g1 = applyActive(g, opt(g, 'A-Marine', 'Tactical Retreat')[0])
    expect(disengagePenaltyApplies(g1, getUnit(g1, 'A-Marine'))).toBe(false)
    expect(opt(g1, 'A-Marine', 'Tactical Retreat')).toHaveLength(0)
  })

  it('전술적 후퇴: 교전 중이 아닌 유닛에는 뜨지 않는다', () => {
    let g = setup([
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: zergling, models: 6 },
    ], { A: [terranArmedForces] })
    g = put(put(g, 'B-Zergling', 15, 4), 'A-Marine', 15, 24)
    expect(opt(g, 'A-Marine', 'Tactical Retreat')).toHaveLength(0)
  })

  it('고등 훈련: 지원 유닛의 CP 능력 비용 -1, 라운드에 한 번', () => {
    expect(academy.cardAbilities.some((a) => a.id === 'Advanced Training')).toBe(true)
    let g = setup([
      { side: 'A', card: medic, models: 1 },
      { side: 'A', card: marine, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ], { A: [academy] })
    expect(medic.type).toBe('Support')
    const d = cardDiscount(g, getUnit(g, 'A-Medic'))
    expect(d).toBeTruthy()
    g = d!.apply(g)
    expect(cardDiscount(g, getUnit(g, 'A-Medic'))).toBeNull()
    expect(cardDiscount(g, getUnit(g, 'A-Marine'))).toBeNull()
  })

  it('사관학교가 소모 상태면 고급 훈련 과정 할인이 없다', () => {
    const g = setup([
      { side: 'A', card: medic, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ], { A: [academy] })
    const spent: Game = { ...g, cards: { A: g.cards!.A.map((c) => (c.card.id === 'Academy' ? { ...c, ready: false } : c)), B: g.cards!.B } }
    expect(cardDiscount(spent, getUnit(spent, 'A-Medic'))).toBeNull()
  })

  it('좋은 하루 되세요 (아군 드론)는 전투 방패 회피를 주지 않는다', () => {
    let g = setup([
      { side: 'A', card: marine, models: 5, upgrades: [up(marine, 'Combat Shield')] },
      { side: 'A', card: sabotageDrone, models: 1 },
      { side: 'B', card: zergling, models: 1 },
    ])
    g = put(put(put(g, 'A-Marine', 15, 15), 'A-' + sabotageDrone.id, 15, 17.5), 'B-Zergling', 2, 2)
    g = applyActive(g, opt(g, 'A-Marine', 'Combat Shield')[0])
    const g2 = resolveDelayed(g, 'assaultEnd')
    const line = g2.log.find((l) => /좋은 하루/.test(l.ko) && /해병|Marine/.test(l.ko + l.en))
    expect(line?.ko).not.toMatch(/회피/)
    void applyReaction
  })
})

describe('테란 나머지 능력 (규칙 대조표 빈칸)', () => {
  it('소각 건틀릿: 4″ 안에 화염 벽 토큰', () => {
    let g = setup([{ side: 'A', card: firebat, models: 2, upgrades: [up(firebat, 'Incinerator Gauntlets')] }, { side: 'B', card: zergling, models: 4 }])
    g = put(put(g, 'A-Firebat', 15, 22), 'B-Zergling', 15, 10)
    const o = opt(g, 'A-Firebat', 'Incinerator Gauntlets')
    expect(o).toHaveLength(1)
    g = applyActive(g, o[0])
    const tk = (g.tokens ?? []).find((t) => t.kind === 'fireWall')
    expect(tk).toBeTruthy()
    const f = getUnit(g, 'A-Firebat')
    expect(Math.min(...f.models.map((m) => Math.hypot(m.x - tk!.x, m.y - tk!.y)))).toBeLessThanOrEqual(4 + f.r + 2.5)
  })

  it('파괴적인 돌격: 돌격 성공 직후 충격(4) 3+', () => {
    expect(has(goliath, 'Devastating Charge')).toBe(true)
    const g = setup([{ side: 'A', card: goliath, models: 1 }])
    expect(impactOf(getUnit(g, 'A-Goliath'))).toMatchObject({ x: 4, y: 3 })
  })

  it('치명적인 홀로그램: 미끼 4″ 안 적을 노리는 아군 무기 정밀(1)', () => {
    expect(has(holoDecoy, 'Lethal Hologram')).toBe(true)
    let g = setup([{ side: 'A', card: holoDecoy, models: 1 }, { side: 'A', card: marine, models: 3 }, { side: 'B', card: roach, models: 1 }])
    g = put(put(put(g, 'A-' + holoDecoy.id, 15, 15), 'A-Marine', 15, 25), 'B-Roach', 15, 12)
    expect(kws(g, 'A-Marine', 'B-Roach', weapon(marine, 'C-14 Rifle'))).toContain('PRECISION(1)')
    g = put(g, 'B-Roach', 2, 2)
    expect(kws(g, 'A-Marine', 'B-Roach', weapon(marine, 'C-14 Rifle'))).not.toContain('PRECISION(1)')
  })

  it('까꿍! (홀로그램 분신): 라운드 끝에 예비 병력의 노바를 미끼와 대형 거리 안에', () => {
    expect(has(holoDecoy, 'Surprise!')).toBe(true)
    let g = setup([{ side: 'A', card: holoDecoy, models: 1 }, { side: 'A', card: novaStealthMode, models: 1 }, { side: 'B', card: zergling, models: 1 }])
    g = put(put(g, 'A-' + holoDecoy.id, 15, 15), 'B-Zergling', 2, 2)
    g = resolveDelayed(g, 'roundEnd')
    const nova = getUnit(g, 'A-Nova Stealth Mode')
    expect(nova.onField).toBe(true)
    const d = getUnit(g, 'A-' + holoDecoy.id)
    expect(Math.hypot(nova.models[0].x - d.models[0].x, nova.models[0].y - d.models[0].y)).toBeLessThanOrEqual(d.r + nova.r + 2)
  })

  it('전투 준비: 노바 돌격 모드와 은폐 모드는 한 병력에 같이 못 넣는다', () => {
    expect(has(novaAssaultMode, 'Battle Preparation')).toBe(true)
    const roster = { units: [{ id: '1', unitId: 'Nova Assault Mode', upgradeIndexes: [] }, { id: '2', unitId: 'Nova Stealth Mode', upgradeIndexes: [] }] } as never
    expect(rosterExclusionViolations(terran, roster)).toHaveLength(1)
  })

  it('홀로그램 분신 (노바 돌격 모드): 소환 (노바와 베이스 접촉) 뒤 AI는 곧바로 적 쪽으로 이동', () => {
    let g = setup([{ side: 'A', card: novaAssaultMode, models: 1 }, { side: 'B', card: zergling, models: 1 }])
    g = put(put(g, 'A-Nova Assault Mode', 15, 20), 'B-Zergling', 15, 5)
    const o = opt(g, 'A-Nova Assault Mode', 'Holo Decoy')
    expect(o).toHaveLength(1)
    g = applyActive(g, o[0])
    const d = g.units.find((u) => u.card.id === 'Holo Decoy' && u.onField)!
    expect(d).toBeTruthy()
    // 소환된 단계에는 활성화하지 않는다 (활성화 마커)
    expect(d.activated).toBe(true)
    // 이동 행동(속도 7″): 노바 옆이 아니라 적 쪽으로 나아가 있다
    const nova = getUnit(g, 'A-Nova Assault Mode')
    expect(unitDist(d, nova)).toBeGreaterThan(3)
    // 단일 모형 속도 = 7 + 3 (5.1)
    expect(unitDist(d, nova)).toBeLessThanOrEqual(speedOf(d, g) + 0.1)
  })

  it('홀로그램 분신: 이미 분신이 판에 있어도 또 쓸 수 있다 (카드에 제한 없음)', () => {
    let g = setup([{ side: 'A', card: novaAssaultMode, models: 1 }, { side: 'B', card: zergling, models: 1 }])
    g = put(put(g, 'A-Nova Assault Mode', 15, 20), 'B-Zergling', 15, 5)
    g = applyActive(g, opt(g, 'A-Nova Assault Mode', 'Holo Decoy')[0])
    // 다음 활성화 (같은 활성화에 한 번 쓰는 제한은 따로)
    g = updateUnit(g, 'A-Nova Assault Mode', { activesUsed: undefined })
    g = { ...g, cards: g.cards && { ...g.cards, A: g.cards.A.map((c) => ({ ...c, ready: true })) } }
    expect(opt(g, 'A-Nova Assault Mode', 'Holo Decoy')).toHaveLength(1)
  })

  it('홀로그램 분신 자리 고르기 (사람): 베이스 접촉으로 당겨 놓고, 놓은 뒤 속도만큼 이동이 남는다', () => {
    let g = setup([{ side: 'A', card: novaAssaultMode, models: 1 }, { side: 'B', card: zergling, models: 1 }])
    g = put(put(g, 'A-Nova Assault Mode', 15, 20), 'B-Zergling', 2, 2)
    const pk = opt(g, 'A-Nova Assault Mode', 'Holo Decoy')[0].pick!
    expect(pk.near!.within).toBeLessThan(0.1)
    // 3″ 떨어진 곳은 이제 안 된다 (소환 = 베이스 접촉)
    expect(pickProblem(g, 'A', pk, { x: 15, y: 15.5 })).not.toBeNull()
    const at = snapPick(g, 'A', pk, { x: 15, y: 8 })!
    expect(at).toBeTruthy()
    expect(pickProblem(g, 'A', pk, at)).toBeNull()
    const g1 = pk.apply(g, at)
    const d = g1.units.find((u) => u.card.id === 'Holo Decoy')!
    // 이동 행동 한 번: 그 유닛의 속도만큼 (늘 한 기인 유닛이라 카드 수치 7 그대로, 커뮤니티 제보 2026-12-22)
    expect(d.freeMove).toBe(7)
  })

  it('홀로그램 분신: 마커를 점령하지 못하니 AI·추천 이동이 마커로 가지 않고 적 4″ 안을 노린다', () => {
    let g = setup([{ side: 'A', card: holoDecoy, models: 1 }, { side: 'B', card: zergling, models: 1 }], {}, [{ n: 5, x: 15, y: 9 }])
    g = put(put(g, 'A-' + holoDecoy.id, 15, 15), 'B-Zergling', 24, 15)
    const plan = aiPlan(g, 'A', seeded(3), 'A-' + holoDecoy.id)
    expect(plan.kind).toBe('move')
    const lead = (plan as { models: { x: number; y: number }[] }).models[0]
    expect(Math.hypot(lead.x - 15, lead.y - 9)).toBeGreaterThan(4)
    expect(Math.hypot(lead.x - 24, lead.y - 15)).toBeLessThan(6)
  })

  it('까꿍!: 전장의 노바도 분신 3″ 안(대형 유지)으로 다시 놓을 수 있다, 3″ 밖은 안 된다', () => {
    let g = setup([{ side: 'A', card: holoDecoy, models: 1 }, { side: 'A', card: novaStealthMode, models: 1 }, { side: 'B', card: zergling, models: 1 }])
    g = put(put(put(g, 'A-' + holoDecoy.id, 15, 15), 'A-Nova Stealth Mode', 25, 25), 'B-Zergling', 2, 2)
    const ch = surpriseChoices(g, 'A')
    expect(ch).toHaveLength(1)
    expect(ch[0].units).toEqual(['A-Nova Stealth Mode'])
    const nova = getUnit(g, 'A-Nova Stealth Mode')
    const route = { kind: 'surprise' as const, via: 'A-' + holoDecoy.id }
    expect(checkDeploy(g, nova, [{ ...nova.models[0], x: 15, y: 17.2 }], route).ok).toBe(true)
    expect(checkDeploy(g, nova, [{ ...nova.models[0], x: 15, y: 20 }], route).ok).toBe(false)
    // 정하면 (놓거나 넘기거나) 다시 묻지 않고, 라운드 종료 자동 처리도 건너뛴다
    const done = updateUnit(g, 'A-' + holoDecoy.id, { flags: ['surpriseDone'] })
    expect(surpriseChoices(done, 'A')).toHaveLength(0)
    const reserve = updateUnit(done, 'A-Nova Stealth Mode', { onField: false })
    expect(getUnit(resolveDelayed(reserve, 'roundEnd'), 'A-Nova Stealth Mode').onField).toBe(false)
  })

  it('운영 효율: 캐니스터 소총으로 인구수를 줄이면 소모한 비유일 전술 카드 하나를 준비', () => {
    let g = setup([{ side: 'A', card: novaStealthMode, models: 1 }, { side: 'B', card: zergling, models: 1 }], { A: [factory] })
    expect(has(novaStealthMode, 'Operational Efficiency')).toBe(true)
    g = { ...g, cards: { ...g.cards!, A: g.cards!.A.map((c) => ({ ...c, ready: false })) } }
    expect(operationalEfficiency(g, 'A-Nova Stealth Mode', 'C-20A Canister Rifle', false)).toBe(g)
    const g2 = operationalEfficiency(g, 'A-Nova Stealth Mode', 'C-20A Canister Rifle', true)
    expect(g2.cards!.A.filter((c) => c.ready)).toHaveLength(1)
  })

  it('특공대 나가신다!: 예비 병력에서 전개 대상이 되면 흥분제 CP -1', () => {
    expect(has(raynorsRaiderMarine, 'Raiders Roll!')).toBe(true)
    const g = setup([{ side: 'A', card: raynorsRaiderMarine, models: 4 }, { side: 'B', card: zergling, models: 1 }])
    const o = opt(g, 'A-' + raynorsRaiderMarine.id, 'Stimpack')
    expect(o).toHaveLength(1)
    const printed = raynorsRaiderMarine.abilities.find((a) => a.id === 'Stimpack')!
    expect(o[0].cost).toBe(Math.max(0, (printed as { cost: number }).cost - 1))
  })

  it('abilities-20 / 신속 증원: 다른 아군에서 배치(10), 적 8″ 밖, 구조물은 안 됨, 활성화 종료', () => {
    expect(has(raynorsRaiderMarine, 'Rapid Reinforcements')).toBe(true)
    let g = setup([{ side: 'A', card: raynorsRaiderMarine, models: 3 }, { side: 'A', card: goliath, models: 1 }, { side: 'B', card: zergling, models: 2 }])
    const uid = 'A-' + raynorsRaiderMarine.id
    g = put(put(g, 'A-Goliath', 15, 15), 'B-Zergling', 15, 2)
    const route = deployRoutes(g, getUnit(g, uid)).find((r) => r.kind === 'reinforce')
    expect(route).toEqual({ kind: 'reinforce', via: 'A-Goliath' })
    const near = formation(getUnit(g, uid), 15, 21, g.config.board)
    expect(checkDeploy(g, getUnit(g, uid), near, route!).ok).toBe(true)
    const far = formation(getUnit(g, uid), 15, 28, g.config.board)
    expect(checkDeploy(g, getUnit(g, uid), far, route!).ok).toBe(false)
    const close = formation(getUnit(g, uid), 15, 9, g.config.board)
    expect(checkDeploy(g, getUnit(g, uid), close, route!).ok).toBe(false)
    g = afterDeploy(placeUnit(g, uid, near), uid, route!)
    expect(activeOptions(g, uid, true)).toHaveLength(0)
  })

  it('신속 투입: 적 1″ 밖 어디든 점 방어 드론 (위협 없어도 고를 수 있다)', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 1 }], { A: [raynorsRaiders] })
    g = put(put(g, 'A-Marine', 15, 25), 'B-Zergling', 2, 2)
    const o = opt(g, 'A-Marine', 'Rapid Ingress')
    expect(o).toHaveLength(1)
    g = o[0].pick!.apply(g, { x: 20, y: 15 })
    const d = g.units.find((u) => u.card.id === 'Point Defense Drone' && u.onField)
    expect(d?.flags).toContain('timedLife')
  })

  it('그리핀 지원: 아군 12″ 안에 사보타주 드론, 라운드 끝에 제거', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 1 }], { A: [novaCovertOps] })
    g = put(put(g, 'A-Marine', 15, 25), 'B-Zergling', 2, 2)
    const o = opt(g, 'A-Marine', 'Griffin Support')
    expect(o).toHaveLength(1)
    expect(o[0].pick?.near?.within).toBe(12)
  })

  it('죽음의 표식 AI: 한 발 피해가 큰 무기(노바 산탄 소총 2)가 노릴 적이 해병(1)이 노릴 적보다 이득이 크다', () => {
    let g = setup([{ side: 'A', card: novaStealthMode, models: 1 }, { side: 'B', card: roach, models: 2 }], { A: [novaCovertOps] })
    g = put(put(g, 'A-Nova Stealth Mode', 15, 25), 'B-Roach', 15, 15)
    let h = setup([{ side: 'A', card: marine, models: 5 }, { side: 'B', card: roach, models: 2 }], { A: [novaCovertOps] })
    h = put(put(h, 'A-Marine', 15, 25), 'B-Roach', 15, 15)
    expect(markGain(g, 'A', getUnit(g, 'B-Roach'))).toBeGreaterThan(markGain(h, 'A', getUnit(h, 'B-Roach')))
  })

  it('그리핀 지원 AI: 적 옆(1″ 밖·3″ 안)에, 아군은 3″ 밖에 놓고, 같은 카드의 죽음의 표식보다 먼저 쓴다', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 6 }], { A: [novaCovertOps] })
    g = put(put(g, 'A-Marine', 15, 25), 'B-Zergling', 15, 13)
    const o = opt(g, 'A-Marine', 'Griffin Support')[0]
    expect(o.eager).toBe(true)
    const mark = opt(g, 'A-Marine', 'Mark for Death')
    expect(Math.max(...mark.map((m) => m.weight))).toBeLessThan(o.weight)
    const g1 = applyActive(g, o)
    const d = g1.units.find((u) => u.card.id === 'Sabotage Drone' && u.onField)!
    expect(d).toBeTruthy()
    const dist = (uid: string) => unitDist(d, getUnit(g1, uid))
    expect(dist('B-Zergling')).toBeGreaterThan(1)
    expect(dist('B-Zergling')).toBeLessThanOrEqual(3)
    expect(dist('A-Marine')).toBeGreaterThan(3)
  })

  it('그리핀 지원 AI: 이번 단계에 이미 움직인 적 옆에 놓고, 그런 적이 없으면 뒤 활성화로 미룬다 (사용자 2026-12-19)', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'A', card: firebat, models: 2 }, { side: 'A', card: goliath, models: 1 }, { side: 'B', card: zergling, models: 6 }, { side: 'B', card: roach, models: 2 }], { A: [novaCovertOps] })
    g = put(put(put(put(put(g, 'A-Marine', 10, 25), 'A-Firebat', 20, 25), 'A-Goliath', 15, 27), 'B-Zergling', 5, 10), 'B-Roach', 24, 14)
    // 아무도 안 움직였다: 아직 쓸 활성화가 남았으니 아껴 둔다
    const wait = opt(g, 'A-Marine', 'Griffin Support')[0]
    expect(wait.eager).toBe(false)
    expect(wait.weight).toBeLessThan(0.5)
    // 바퀴가 이미 움직였다: 바퀴 옆에 지금 놓는다
    g = updateUnit(g, 'B-Roach', { activated: true })
    const o = opt(g, 'A-Marine', 'Griffin Support')[0]
    expect(o.eager).toBe(true)
    const d = applyActive(g, o).units.find((u) => u.card.id === 'Sabotage Drone' && u.onField)!
    expect(unitDist(d, getUnit(g, 'B-Roach'))).toBeLessThanOrEqual(3)
    expect(unitDist(d, getUnit(g, 'B-Zergling'))).toBeGreaterThan(3)
  })

  it('태우러 왔다고?: 교전 중이 아니면 행동 대신 배치(12)', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 1 }], { A: [raynorsRaiders] })
    g = put(put(g, 'A-Marine', 15, 25), 'B-Zergling', 2, 2)
    const o = opt(g, 'A-Marine', 'Ready for Pickup?')
    expect(o[0].place?.range).toBe(12)
    expect(o[0].ends).toBe(true)
  })

  it('무장 완료: 생체 유닛은 옆 경계로 전개, 이번 라운드 다른 생체 아군이 이미 그렇게 했으면 불가', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'A', card: goliath, models: 1 }, { side: 'A', card: medic, models: 1 }], { A: [barracksProxy] })
    expect(flankCards(g, getUnit(g, 'A-Marine')).map((c) => c.id)).toContain('Armed and Ready')
    expect(flankCards(g, getUnit(g, 'A-Goliath')).map((c) => c.id)).not.toContain('Armed and Ready')
    g = updateUnit(g, 'A-Medic', { flags: ['deployed'] })
    expect(flankCards(g, getUnit(g, 'A-Marine')).map((c) => c.id)).not.toContain('Armed and Ready')
  })

  it('안전띠 매!: 교전 안 한 지상 유닛을 행동 대신 예비 병력으로', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 1 }], { A: [dropship] })
    g = put(put(g, 'A-Marine', 15, 25), 'B-Zergling', 2, 2)
    const o = opt(g, 'A-Marine', 'Strap in!')
    expect(o[0].ends).toBe(true)
    expect(getUnit(applyActive(g, o[0]), 'A-Marine').onField).toBe(false)
  })

  it('강하 준비: 적 10″ 밖에 표지', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'A', card: goliath, models: 1 }, { side: 'B', card: zergling, models: 1 }], { A: [dropship] })
    g = put(put(g, 'A-Marine', 15, 25), 'B-Zergling', 15, 5)
    const o = opt(g, 'A-Marine', 'Ready For Dust-off')
    g = applyActive(g, o[0])
    const tk = (g.tokens ?? []).find((t) => t.kind === 'dropPoint')
    expect(tk).toBeTruthy()
    const z = getUnit(g, 'B-Zergling').models[0]
    expect(Math.hypot(tk!.x - z.x, tk!.y - z.y)).toBeGreaterThan(10)
  })

  it('콤샛 스테이션: 이번 라운드 적은 옆 경계로 전개 못 함', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 1 }], { A: [orbitalCommand], B: [] })
    g = { ...g, comsat: ['A'] }
    const z = getUnit(g, 'B-Zergling')
    expect(flankCards(g, z)).toHaveLength(0)
    expect(orbitalCommand.cardAbilities.some((a) => a.id === 'ComSat Station')).toBe(true)
  })
})

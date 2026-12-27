/**
 * 규칙 대조표 빈칸 채우기 (저그): 카드에 적힌 문구대로 엔진이 움직이는지 능력마다 하나씩 본다.
 */
import { describe, expect, it } from 'vitest'
import { creepSpreadProblem } from './cards'
import { zergling } from '../data/zerg/units/zergling'
import { roach } from '../data/zerg/units/roach'
import { infestedGoliath } from '../data/zerg/units/infestedGoliath'
import { bileLauncher } from '../data/zerg/units/bileLauncher'
import { corpserRoach } from '../data/zerg/units/corpserRoach'
import { hydralisk } from '../data/zerg/units/hydralisk'
import { infestedMarine } from '../data/zerg/units/infestedMarine'
import { kerrigan } from '../data/zerg/units/kerrigan'
import { kerriganSwarmRaptorZergling } from '../data/zerg/units/kerriganSwarmRaptorZergling'
import { queen } from '../data/zerg/units/queen'
import { ravager } from '../data/zerg/units/ravager'
import { roachling } from '../data/zerg/units/roachling'
import { stukov } from '../data/zerg/units/stukov'
import { vileRoach } from '../data/zerg/units/vileRoach'
import { vilelingZergling } from '../data/zerg/units/vilelingZergling'
import { zagara } from '../data/zerg/units/zagara'
import { infestedTrooper } from '../data/zerg/units/infestedTrooper'
import { marine } from '../data/terran/units/marine'
import { goliath } from '../data/terran/units/goliath'
import { evolutionChamber } from '../data/zerg/tactical/evolutionChamber'
import { zergSwarm } from '../data/zerg/tactical/zergSwarm'
import { zagarasSwarm } from '../data/zerg/tactical/zagarasSwarm'
import { hive } from '../data/zerg/tactical/hive'
import { infestedCommandCenter } from '../data/zerg/tactical/infestedCommandCenter'
import { acceleratingCreep } from '../data/zerg/tactical/acceleratingCreep'
import { malignantCreep } from '../data/zerg/tactical/malignantCreep'
import { reactiveCreep } from '../data/zerg/tactical/reactiveCreep'
import { overseer } from '../data/zerg/tactical/overseer'
import { hydraliskDen } from '../data/zerg/tactical/hydraliskDen'
import { MISSION_CARDS } from '../data/scenario'
import { kerrigansSwarm } from '../data/zerg/tactical/kerrigansSwarm'
import { stukovsForces } from '../data/zerg/tactical/stukovsForces'
import { cocoon } from '../data/zerg/tactical/cocoon'
import { defilerMound } from '../data/zerg/tactical/defilerMound'
import { defiler } from '../data/zerg/units/defiler'
import { hatchery } from '../data/zerg/tactical/hatchery'
import { healingPathogen } from '../data/zerg/tactical/healingPathogen'
import { hungeringInfestation } from '../data/zerg/tactical/hungeringInfestation'
import { infestedBarracks } from '../data/zerg/tactical/infestedBarracks'
import { lair } from '../data/zerg/tactical/lair'
import { overlord } from '../data/zerg/tactical/overlord'
import { roachWarren } from '../data/zerg/tactical/roachWarren'
import { spawningPool } from '../data/zerg/tactical/spawningPool'
import { spawningPoolSixPool } from '../data/zerg/tactical/spawningPoolSixPool'
import { weightedPustule } from '../data/zerg/tactical/weightedPustule'
import { infestedSiegeTank } from '../data/zerg/units/infestedSiegeTank'
import { infestedMissileTurret } from '../data/zerg/units/infestedMissileTurret'
import { marauder } from '../data/terran/units/marauder'
import { zerg } from '../data/zerg'
import { requiredCardGroupOf } from '../roster/rosterCalc'
import { creepRemoval, flankCards, resolvePoison, tumorsStay, universalCarrier } from './cards'
import { canBurrow } from './zerg'
import { checkPlacement } from './geometry'
import { applyReaction, deployRoutes, resolveDelayed } from '.'
import type { UnitCard, WeaponProfile } from '../types'
import {
  activeOptions,
  addFlag,
  applyActive,
  cardDodge,
  cardImpactBonus,
  cardSpeedBonus,
  cohesionOf,
  controlSupply,
  currentSupply,
  disengagePenaltyApplies,
  effectiveWeapon,
  formation,
  getUnit,
  impactImmune,
  isHidden,
  newGame,
  onCreep,
  passiveEvade,
  passiveTough,
  placeUnit,
  psionicLinkReady,
  reactionOptions,
  rollAttack,
  rollCharge,
  seeded,
  setBurrowed,
  setInfested,
  speedOf,
  updateUnit,
  zergAfterAttack,
  beginActivation,
  type Game,
  type GameConfig,
  type UnitSetup,
} from '.'
import { impactBonus } from './zerg'
import { weaponsFor } from './game'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = { id: 'pay', resource: 1, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
function setup(units: UnitSetup[], cards: Parameters<typeof newGame>[2] = {}, markers = [{ n: 5, x: 28, y: 2 }]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers,
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'Z', race: 'Zerg' }, B: { name: 'T', race: 'Terran' } },
  }
  return { ...newGame(config, units, { A: [...(cards.A ?? []), PAY, PAY, PAY], B: [...(cards.B ?? []), PAY, PAY, PAY] }), phase: 'movement', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const up = (card: UnitCard, id: string) => ({ ability: card.upgrades.find((u) => u.ability.id === id)!.ability })
const weapon = (card: UnitCard, id: string) => card.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.id.toLowerCase() === id.toLowerCase())!
const kws = (g: Game, att: string, tgt: string, w: WeaponProfile) => effectiveWeapon(g, getUnit(g, att), getUnit(g, tgt), w).weapon.stat.keyword.map((k) => `${k.name}${k.suffix ?? ''}`)
const opt = (g: Game, uid: string, id: string) => activeOptions(g, uid).filter((o) => o.ability.id === id)
/** 이 카드가 그 능력을 가졌는지 (기본·업그레이드) */
const has = (c: UnitCard, id: string) => [...c.abilities, ...c.upgrades.map((u) => u.ability)].some((a) => a.id === id)
const melee = (c: UnitCard) => c.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng === 'E')!
const cardHas = (c: { cardAbilities: { id: string }[] }, id: string) => c.cardAbilities.some((a) => a.id === id)
const tumor = (g: Game, x: number, y: number, side: 'A' | 'B' = 'A'): Game => ({ ...g, tokens: [...(g.tokens ?? []), { kind: 'creepTumor', side, x, y }] })
/** 붙여 놓기: b 유닛 모형을 a 대표 모형 앞(위쪽)에 베이스가 닿게 */
const touch = (g: Game, a: string, b: string): Game => {
  const ua = getUnit(g, a)
  const ub = getUnit(g, b)
  return placeUnit(g, b, ub.models.map((m, i) => ({ ...m, x: ua.models[0].x + (i - (ub.models.length - 1) / 2) * (ub.r * 2 + 0.1), y: ua.models[0].y - ua.r - ub.r - 0.2 })))
}

describe('저그 저글링·바퀴·히드라', () => {
  it('분대: 수평 대형 거리 4″', () => {
    expect(has(zergling, 'Squadron')).toBe(true)
    const g = setup([{ side: 'A', card: zergling, models: 6 }])
    expect(cohesionOf(getUnit(g, 'A-Zergling'))).toBe(4)
  })

  it('대사촉진: 돌격 거리 2D6 중 높은 값', () => {
    let g = setup([
      { side: 'A', card: zergling, models: 2 },
      { side: 'B', card: marine, models: 1 },
    ])
    g = { ...put(put(g, 'A-Zergling', 15, 20), 'B-Marine', 15, 10), phase: 'assault' }
    g = applyActive(g, opt(g, 'A-Zergling', 'Metabolic Boost')[0])
    const r = rollCharge(g, 'A-Zergling', 'B-Marine', seeded(2))
    expect(r.extraDie).toBeDefined()
    expect(r.distance).toBe(speedOf(getUnit(g, 'A-Zergling'), g) + Math.max(r.die, r.extraDie!))
  })

  it('아드레날린 분비샘: 발톱·찢는 발톱 정밀(2)', () => {
    let g = setup([
      { side: 'A', card: zergling, models: 2, upgrades: [up(zergling, 'Adrenal Glands')] },
      { side: 'B', card: marine, models: 1 },
    ])
    g = put(put(g, 'A-Zergling', 15, 20), 'B-Marine', 15, 10)
    expect(kws(g, 'A-Zergling', 'B-Marine', weapon(zergling, 'Claws'))).toContain('PRECISION(2)')
  })

  it('재생력: 잠복한 채 활성화되면 치유(2)', () => {
    expect(has(corpserRoach, 'Regeneration')).toBe(true)
    let g = setup([{ side: 'A', card: roach, models: 2 }, { side: 'B', card: marine, models: 1 }])
    g = updateUnit(setBurrowed(put(g, 'A-Roach', 15, 20), 'A-Roach', true), 'A-Roach', { damage: 3 })
    expect(getUnit(beginActivation(g, 'A-Roach'), 'A-Roach').damage).toBe(1)
  })

  it('신경 재구성: 속도(1), 점막 위면 속도(2)', () => {
    let g = setup([{ side: 'A', card: roach, models: 1, upgrades: [up(roach, 'Glial Reconstitution')] }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Roach', 15, 20), 'B-Marine', 15, 5)
    expect(opt(g, 'A-Roach', 'Glial Reconstitution')[0].summary.en).toMatch(/\(1\)/)
    g = tumor(g, 15, 22)
    expect(onCreep(g, getUnit(g, 'A-Roach'))).toBe(true)
    expect(opt(g, 'A-Roach', 'Glial Reconstitution')[0].summary.en).toMatch(/\(2\)/)
  })

  it('요오드화 담즙: 산성 타액 상성 경장갑, D3+1', () => {
    let g = setup([{ side: 'A', card: roach, models: 1, upgrades: [up(roach, 'Hydriodic Bile')] }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Roach', 15, 20), 'B-Marine', 15, 12)
    const w = effectiveWeapon(g, getUnit(g, 'A-Roach'), getUnit(g, 'B-Marine'), weapon(roach, 'Acid Saliva')).weapon
    expect(w.stat.sDie).toBe('D3+1')
    expect(w.stat.surge).toContain('Light')
  })

  it('애바퀴 감염 (시체술사): 게임당 1회 애바퀴 소환', () => {
    let g = setup([{ side: 'A', card: corpserRoach, models: 1 }, { side: 'B', card: marine, models: 1 }])
    const uid = 'A-' + corpserRoach.id
    g = put(put(g, uid, 15, 20), 'B-Marine', 15, 8)
    const o = opt(g, uid, 'Roachling Infestation')
    expect(o).toHaveLength(1)
    g = o[0].apply(g)
    const rl = g.units.find((u) => u.card.id === 'Roachling' && u.onField)
    expect(rl).toBeTruthy()
    // 카드의 모형 수(3) 전부가 놓인다: 대표 모형은 시체술사와 맞닿고 나머지는 대형 안 (11장 SUMMON)
    expect(rl!.models).toHaveLength(3)
    expect(new Set(rl!.models.map((m) => m.id)).size).toBe(3)
    expect(opt(g, uid, 'Roachling Infestation')).toHaveLength(0)
  })

  it('애바퀴 감염: 직접 고른 자리에서도 모형 3기', () => {
    let g = setup([{ side: 'A', card: corpserRoach, models: 1 }, { side: 'B', card: marine, models: 1 }])
    const uid = 'A-' + corpserRoach.id
    g = put(put(g, uid, 15, 20), 'B-Marine', 15, 8)
    const o = opt(g, uid, 'Roachling Infestation')[0]
    const c = getUnit(g, uid).models[0]
    const r = getUnit(g, uid).r + 32 / 25.4 / 2 + 0.02
    g = o.pick!.apply(g, { x: c.x, y: c.y + r })
    expect(g.units.find((u) => u.card.id === 'Roachling' && u.onField)!.models).toHaveLength(3)
  })

  it('미발달 발톱 (애바퀴): 잠복 못 함', () => {
    expect(has(roachling, 'Underdeveloped Claws')).toBe(true)
    let g = setup([{ side: 'A', card: roachling, models: 1 }])
    g = put(g, 'A-Roachling', 15, 20)
    expect(getUnit(setBurrowed(g, 'A-Roachling', true), 'A-Roachling').statuses ?? []).not.toContain('BURROWED')
  })

  it('보조 갑피: 활성화마다 첫 방어 굴림에 강인함(1)', () => {
    let g = setup([{ side: 'A', card: hydralisk, models: 2, upgrades: [up(hydralisk, 'Ancillary Carapace')] }, { side: 'B', card: marine, models: 3 }])
    g = { ...put(put(g, 'A-Hydralisk', 15, 20), 'B-Marine', 15, 12), phase: 'assault', turn: 'B' }
    expect(passiveTough(g, getUnit(g, 'A-Hydralisk')).x).toBe(1)
    const roll = rollAttack(g, 'B-Marine', 'A-Hydralisk', weapon(marine, 'C-14 Rifle'), 'ranged', seeded(1))
    const g2 = zergAfterAttack(g, { ...roll, defDice: roll.defDice.length ? roll.defDice : [3] }).game
    expect(passiveTough(g2, getUnit(g2, 'A-Hydralisk')).x).toBe(0)
    expect(passiveTough({ ...g2, actSeq: (g2.actSeq ?? 0) + 1 }, getUnit(g2, 'A-Hydralisk')).x).toBe(1)
  })

  it('홈 파인 가시: 바늘 가시 장거리 사격(16″)', () => {
    let g = setup([{ side: 'A', card: hydralisk, models: 2, upgrades: [up(hydralisk, 'Grooved Spines')] }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Hydralisk', 15, 20), 'B-Marine', 15, 5)
    expect(kws(g, 'A-Hydralisk', 'B-Marine', weapon(hydralisk, 'Needle Spines'))).toContain('LONG RANGE(16")')
  })

  it('돌진: 10″ 안 다른 아군이 원거리 공격을 받은 뒤, 교전 안 한 히드라가 공격자 쪽으로 이동', () => {
    let g = setup([{ side: 'A', card: hydralisk, models: 2 }, { side: 'A', card: zergling, models: 4 }, { side: 'B', card: marine, models: 3 }])
    g = { ...put(put(put(g, 'A-Hydralisk', 15, 26), 'A-Zergling', 15, 20), 'B-Marine', 15, 8), phase: 'assault', turn: 'B' }
    const roll = rollAttack(g, 'B-Marine', 'A-Zergling', weapon(marine, 'C-14 Rifle'), 'ranged', seeded(1))
    const o = reactionOptions(g, 'A', { kind: 'attackDone', roll, removed: 0 }).find((x) => x.ability.id === 'Lunge')
    expect(o?.effect.lunge).toMatchObject({ unit: 'A-Hydralisk', toward: 'B-Marine' })
  })
})

describe('저그 감염된 해병·담즙 발사기·여왕', () => {
  it('살아남은 군단을 위해!: 감염된 적 또는 점막 종양 6″ 안 적에게 정밀(2)', () => {
    expect(has(infestedMarine, 'Live for the Swarm!')).toBe(true)
    let g = setup([{ side: 'A', card: infestedMarine, models: 2 }, { side: 'B', card: marine, models: 1 }])
    const uid = 'A-' + infestedMarine.id
    g = put(put(g, uid, 15, 22), 'B-Marine', 15, 10)
    const rifle = weapon(infestedMarine, 'Infested C-14 Rifle')
    expect(kws(g, uid, 'B-Marine', rifle)).not.toContain('PRECISION(2)')
    expect(kws(setInfested(g, 'B-Marine', true), uid, 'B-Marine', rifle)).toContain('PRECISION(2)')
    expect(kws(tumor(g, 15, 6), uid, 'B-Marine', rifle)).toContain('PRECISION(2)')
  })

  it('자폭: 모형이 죽기 직전 2″ 안 적에게 죽는 수만큼 명중', () => {
    let g = setup([{ side: 'A', card: infestedMarine, models: 3 }, { side: 'B', card: marine, models: 3 }])
    const uid = 'A-' + infestedMarine.id
    g = touch(put(g, uid, 15, 20), uid, 'B-Marine')
    g = { ...g, phase: 'combat', turn: 'B' }
    const roll = rollAttack(g, 'B-Marine', uid, weapon(marine, 'Strike') ?? (marine.abilities.find((a) => a.kind === 'weapon' && a.stat.rng === 'E') as WeaponProfile), 'melee', seeded(1))
    const o = reactionOptions(g, 'A', { kind: 'damage', roll: { ...roll, removed: 2, totalDamage: 4 } }).find((x) => x.ability.id === 'Detonation')
    expect(o?.effect.blast).toMatchObject({ unit: uid, n: 2 })
  })

  it('역병 탄약: 감염된 소총으로 피해를 주면 비살상 피해(1) 추가', () => {
    let g = setup([{ side: 'A', card: infestedMarine, models: 3, upgrades: [up(infestedMarine, 'Plagued Munitions')] }, { side: 'B', card: goliath, models: 1 }])
    const uid = 'A-' + infestedMarine.id
    g = { ...put(put(g, uid, 15, 22), 'B-Goliath', 15, 12), phase: 'assault' }
    const roll = rollAttack(g, uid, 'B-Goliath', weapon(infestedMarine, 'Infested C-14 Rifle'), 'ranged', seeded(1))
    const after = zergAfterAttack(g, { ...roll, totalDamage: 1 }).game
    expect(getUnit(after, 'B-Goliath').damage).toBe(getUnit(g, 'B-Goliath').damage + 1)
  })

  it('생체 구조물 (담즙 발사기): 잠복 못 하고 충격에 면역, 6″ 안 저그 지상 유닛은 점막 위', () => {
    expect(has(bileLauncher, 'Biological Structure') && has(bileLauncher, 'Source of Creep')).toBe(true)
    let g = setup([{ side: 'A', card: bileLauncher, models: 1 }, { side: 'A', card: zergling, models: 2 }, { side: 'B', card: marine, models: 1 }])
    const uid = 'A-' + bileLauncher.id
    g = put(put(g, uid, 15, 22), 'A-Zergling', 15, 18)
    expect(impactImmune(g, getUnit(g, uid))).toBe(true)
    expect(getUnit(setBurrowed(g, uid, true), uid).statuses ?? []).not.toContain('BURROWED')
    expect(onCreep(g, getUnit(g, 'A-Zergling'))).toBe(true)
    expect(onCreep(put(g, 'A-Zergling', 15, 5), getUnit(put(g, 'A-Zergling', 15, 5), 'A-Zergling'))).toBe(false)
  })

  it('수혈: 4″ 안 다른 생체 아군이 피해를 받으면 최종 피해 -2', () => {
    let g = setup([{ side: 'A', card: queen, models: 1 }, { side: 'A', card: zergling, models: 4 }, { side: 'B', card: marine, models: 3 }])
    g = { ...put(put(put(g, 'A-Queen', 15, 24), 'A-Zergling', 15, 21), 'B-Marine', 15, 10), phase: 'assault', turn: 'B' }
    const roll = rollAttack(g, 'B-Marine', 'A-Zergling', weapon(marine, 'C-14 Rifle'), 'ranged', seeded(1))
    const o = reactionOptions(g, 'A', { kind: 'damage', roll: { ...roll, totalDamage: 3 } }).find((x) => x.ability.id === 'Transfusion')
    expect(o?.effect.mods?.reduce).toBe(2)
  })

  it('사이오닉 연결: 6″ 안 아군 모형 7기 이상이면 라운드에 한 번 BM -1', () => {
    let g = setup([{ side: 'A', card: queen, models: 1 }, { side: 'A', card: zergling, models: 6 }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Queen', 15, 24), 'A-Zergling', 15, 20)
    expect(psionicLinkReady(g, getUnit(g, 'A-Queen'))).toBe(false)
    let g2 = setup([{ side: 'A', card: queen, models: 1 }, { side: 'A', card: zergling, models: 8 }, { side: 'B', card: marine, models: 1 }])
    g2 = put(put(g2, 'A-Queen', 15, 24), 'A-Zergling', 15, 20)
    expect(psionicLinkReady(g2, getUnit(g2, 'A-Queen'))).toBe(true)
    expect(psionicLinkReady(addFlag(g2, 'A-Queen', 'Psionic Link'), getUnit(addFlag(g2, 'A-Queen', 'Psionic Link'), 'A-Queen'))).toBe(false)
  })

  it('위압적인 존재: 6″ 안 다른 아군의 점령 인구수 +1', () => {
    let g = setup([{ side: 'A', card: queen, models: 1, upgrades: [up(queen, 'Domineering Presence')] }, { side: 'A', card: zergling, models: 4 }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Queen', 15, 24), 'A-Zergling', 15, 20)
    const o = opt(g, 'A-Queen', 'Domineering Presence')
    expect(o.map((x) => x.target)).toEqual(['A-Zergling'])
    g = applyActive(g, o[0])
    const z = getUnit(g, 'A-Zergling')
    expect(controlSupply(g, z, currentSupply(z))).toBe(currentSupply(z) + 1)
  })
})

describe('저그 궤멸충', () => {
  it('부푼 담즙관·강력한 담즙: 부식성 담즙 범위 2″, 방어(1) 약화 표시', () => {
    let g = setup([{ side: 'A', card: ravager, models: 1, upgrades: [up(ravager, 'Bloated Bile Ducts'), up(ravager, 'Potent Bile')] }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Ravager', 15, 24), 'B-Marine', 15, 14)
    const g2 = applyActive(g, opt(g, 'A-Ravager', 'Corrosive Bile')[0])
    const t = (g2.tokens ?? []).find((x) => x.kind === 'corrosiveBile')!
    expect(t).toMatchObject({ aoe: 2, potent: true })
  })
})

describe('저그 영웅', () => {
  it('지휘관 (케리건): 이탈 판정 인구수 +1', () => {
    let g = setup([{ side: 'A', card: kerrigan, models: 1 }, { side: 'B', card: marine, models: 5 }])
    g = touch(put(g, 'A-Kerrigan', 15, 20), 'A-Kerrigan', 'B-Marine')
    const k = currentSupply(getUnit(g, 'A-Kerrigan')) + 1
    expect(disengagePenaltyApplies(g, getUnit(g, 'A-Kerrigan'))).toBe(k <= currentSupply(getUnit(g, 'B-Marine')))
  })

  it('으스러뜨리는 손아귀: 12″ 안 적을 이번 단계 활성화한 것으로', () => {
    let g = setup([{ side: 'A', card: kerrigan, models: 1 }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Kerrigan', 15, 24), 'B-Marine', 15, 14)
    expect(getUnit(applyActive(g, opt(g, 'A-Kerrigan', 'Crushing Grip')[0]), 'B-Marine').activated).toBe(true)
    expect(opt(put(g, 'B-Marine', 15, 2), 'A-Kerrigan', 'Crushing Grip')).toHaveLength(0)
  })

  it('변이 갑피: 18″ 안 적 하나의 모든 공격에 회피 +2', () => {
    let g = setup([{ side: 'A', card: kerrigan, models: 1 }, { side: 'B', card: marine, models: 1 }, { side: 'B', card: goliath, models: 1 }])
    g = put(put(put(g, 'A-Kerrigan', 15, 24), 'B-Marine', 15, 10), 'B-Goliath', 5, 10)
    g = applyActive(g, opt(g, 'A-Kerrigan', 'Mutating Carapace').find((o) => o.target === 'B-Marine')!)
    expect(passiveEvade(g, getUnit(g, 'B-Marine'), getUnit(g, 'A-Kerrigan'), 'ranged')?.mod).toBe(2)
    expect(passiveEvade(g, getUnit(g, 'B-Goliath'), getUnit(g, 'A-Kerrigan'), 'ranged')).toBeNull()
  })

  it('도약 공격: 교전 안 했을 때 배치(6)', () => {
    let g = setup([{ side: 'A', card: kerrigan, models: 1 }, { side: 'B', card: marine, models: 1 }])
    g = { ...put(put(g, 'A-Kerrigan', 15, 24), 'B-Marine', 15, 10), phase: 'assault' }
    expect(opt(g, 'A-Kerrigan', 'Leaping Strike')[0].place?.range).toBe(6)
    expect(opt(touch(g, 'A-Kerrigan', 'B-Marine'), 'A-Kerrigan', 'Leaping Strike')).toHaveLength(0)
  })

  it('도약·아드레날린 과부하 (케리건의 랩터): 돌격 거리 +2, 충격 명중 +1', () => {
    let g = setup([{ side: 'A', card: kerriganSwarmRaptorZergling, models: 2 }, { side: 'B', card: marine, models: 1 }])
    const uid = 'A-' + kerriganSwarmRaptorZergling.id
    g = { ...put(put(g, uid, 15, 22), 'B-Marine', 15, 12), phase: 'assault' }
    g = applyActive(g, opt(g, uid, 'Leap')[0])
    const r = rollCharge(g, uid, 'B-Marine', seeded(1))
    expect(r.distance).toBe(speedOf(getUnit(g, uid), g) + r.die + 2)
    g = applyActive(g, opt(g, uid, 'Adrenal Overload')[0])
    expect(impactBonus(getUnit(g, uid))).toBe(1)
  })

  it('역병 감시자: 6″ 안 감염된 적의 점령 인구수 -1', () => {
    expect(has(stukov, 'Plague Warden')).toBe(true)
    let g = setup([{ side: 'A', card: stukov, models: 1 }, { side: 'B', card: marine, models: 5 }])
    g = setInfested(put(put(g, 'A-Stukov', 15, 22), 'B-Marine', 15, 18), 'B-Marine', true)
    const m = getUnit(g, 'B-Marine')
    expect(controlSupply(g, m, currentSupply(m))).toBe(currentSupply(m) - 1)
  })

  it('감염체의 제독: 감염된 적을 활성화 처리·감염 제거, 감염 태그 아군 하나의 활성화 마커 제거', () => {
    let g = setup([{ side: 'A', card: stukov, models: 1 }, { side: 'A', card: infestedTrooper, models: 3 }, { side: 'B', card: marine, models: 5 }])
    const tr = 'A-' + infestedTrooper.id
    g = setInfested(put(put(put(g, 'A-Stukov', 15, 24), tr, 18, 20), 'B-Marine', 15, 17), 'B-Marine', true)
    g = updateUnit(g, tr, { activated: true })
    const o = opt(g, 'A-Stukov', 'Admiral of the Infested')
    const both = o.find((x) => /Activation Marker/.test(x.summary.en))!
    expect(both).toBeTruthy()
    const g2 = applyActive(g, both)
    expect(getUnit(g2, 'B-Marine').activated).toBe(true)
    expect(getUnit(g2, 'B-Marine').statuses ?? []).not.toContain('INFESTATION')
    expect(getUnit(g2, tr).activated).toBe(false)
  })

  it('생체 자폭 스위치: 감염된 적 모두 피해(2), 그 뒤 감염 제거', () => {
    let g = setup([{ side: 'A', card: stukov, models: 1 }, { side: 'B', card: marine, models: 5 }, { side: 'B', card: goliath, models: 1 }])
    g = { ...setInfested(put(put(put(g, 'A-Stukov', 15, 26), 'B-Marine', 5, 5), 'B-Goliath', 25, 5), 'B-Goliath', true), phase: 'assault' }
    const g2 = applyActive(g, opt(g, 'A-Stukov', 'Bio-Kill Switch')[0])
    expect(getUnit(g2, 'B-Goliath').damage).toBe(2)
    expect(getUnit(g2, 'B-Goliath').statuses ?? []).not.toContain('INFESTATION')
    expect(getUnit(g2, 'B-Marine').damage).toBe(0)
  })

  it('방어구 부식: 원거리 공격을 마친 뒤 대상에 방어(1) 약화', () => {
    let g = setup([{ side: 'A', card: stukov, models: 1 }, { side: 'B', card: goliath, models: 1 }])
    g = { ...put(put(g, 'A-Stukov', 15, 24), 'B-Goliath', 15, 16), phase: 'assault' }
    const w = stukov.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng !== 'E')!
    const roll = rollAttack(g, 'A-Stukov', 'B-Goliath', w, 'ranged', seeded(1))
    const o = reactionOptions(g, 'A', { kind: 'attackDone', roll, removed: 0 }).find((x) => x.ability.id === 'Corrode Armor')
    expect(o?.effect.addMod?.mod).toMatchObject({ stat: 'arm', x: 1, debuff: true })
  })

  it('쇠약 타액: 8″ 안 적이 원거리 공격을 선언하면 원거리 무기 명중(1) 약화', () => {
    let g = setup([{ side: 'A', card: vileRoach, models: 1 }, { side: 'A', card: zergling, models: 4 }, { side: 'B', card: marine, models: 3 }])
    const v = 'A-' + vileRoach.id
    g = { ...put(put(put(g, v, 15, 18), 'A-Zergling', 5, 20), 'B-Marine', 15, 12), phase: 'assault', turn: 'B' }
    const trig = { kind: 'targeted' as const, attack: 'ranged' as const, attacker: 'B-Marine', target: 'A-Zergling', weapon: weapon(marine, 'C-14 Rifle') }
    expect(reactionOptions(g, 'A', trig).find((x) => x.ability.id === 'Debilitating Saliva')?.effect.addMod?.mod).toMatchObject({ stat: 'hit', x: 1, debuff: true })
    expect(reactionOptions(put(g, v, 25, 28), 'A', trig).some((x) => x.ability.id === 'Debilitating Saliva')).toBe(false)
  })

  it('쇠약 발톱: 피해를 받은 적의 모든 무기 명중(1) 약화', () => {
    expect(has(vilelingZergling, 'Debilitating Claws')).toBe(true)
    let g = setup([{ side: 'A', card: vilelingZergling, models: 4 }, { side: 'B', card: marine, models: 3 }])
    const v = 'A-' + vilelingZergling.id
    g = { ...touch(put(g, 'B-Marine', 15, 12), 'B-Marine', v), phase: 'combat' }
    const roll = rollAttack(g, v, 'B-Marine', weapon(vilelingZergling, 'Claws'), 'melee', seeded(1))
    const r = zergAfterAttack(g, { ...roll, totalDamage: 1 })
    expect(getUnit(r.game, 'B-Marine').mods?.some((m) => m.stat === 'hit' && m.debuff && m.weapons === 'all')).toBe(true)
  })

  it('무리 어미: 지난 라운드에 고른 효과는 다시 못 고른다', () => {
    let g = setup([{ side: 'A', card: zagara, models: 1 }, { side: 'B', card: marine, models: 1 }])
    g = put(g, 'A-Zagara', 15, 24)
    const o = opt(g, 'A-Zagara', 'Broodmother')
    expect(o).toHaveLength(3)
    const g2 = { ...applyActive(g, o[2]), round: g.round + 1 }
    const o2 = opt({ ...g2, units: g2.units.map((u) => ({ ...u, activesUsed: undefined })) }, 'A-Zagara', 'Broodmother')
    expect(o2).toHaveLength(2)
    expect(o2.some((x) => /TOUGH/.test(x.summary.en))).toBe(false)
  })

  it('자가라: 전투 단계에 근접 무기 발톱(E, 4타 3+, 피해 1)으로 싸운다', () => {
    let g = setup([{ side: 'A', card: zagara, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = { ...touch(put(g, 'B-Marine', 15, 12), 'B-Marine', 'A-Zagara'), phase: 'combat' }
    const w = weaponsFor(getUnit(g, 'A-Zagara'), 'Combat')
    expect(w.map((x) => x.id)).toEqual(['Talons'])
    const roll = rollAttack(g, 'A-Zagara', 'B-Marine', w[0], 'melee', seeded(1))
    expect(roll.hitDice).toHaveLength(4)
    expect(roll.hitTarget).toBe(3)
  })
})

describe('저그 전술 카드', () => {
  it('갑피 (진화장): 방어 굴림 전에 강인함(1)', () => {
    let g = setup([{ side: 'A', card: roach, models: 2 }, { side: 'B', card: marine, models: 3 }], { A: [evolutionChamber] })
    g = { ...put(put(g, 'A-Roach', 15, 20), 'B-Marine', 15, 12), phase: 'assault', turn: 'B' }
    const roll = rollAttack(g, 'B-Marine', 'A-Roach', weapon(marine, 'C-14 Rifle'), 'ranged', seeded(1))
    const o = reactionOptions(g, 'A', { kind: 'beforeArmour', roll: { ...roll, hits: 3, surged: 0 } }).find((x) => x.ability.id === 'Carapace')
    expect(o?.effect.mods?.tough).toBe(1)
  })

  it('무리 본능·본능적 반응: 회피 +1, 근접 공격에 회피 굴림', () => {
    let g = setup([{ side: 'A', card: zergling, models: 4 }, { side: 'B', card: marine, models: 3 }], { A: [zergSwarm, zagarasSwarm] })
    g = { ...touch(put(g, 'B-Marine', 15, 12), 'B-Marine', 'A-Zergling'), phase: 'combat', turn: 'B' }
    const melee = marine.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng === 'E')!
    const ir = reactionOptions(g, 'A', { kind: 'targeted', attack: 'melee', attacker: 'B-Marine', target: 'A-Zergling', weapon: melee }).find((x) => x.ability.id === 'Instinctive Reaction')
    expect(ir?.effect.mods?.evade?.allowed).toBe(true)
    const roll = rollAttack(g, 'B-Marine', 'A-Zergling', melee, 'melee', seeded(1), { evade: { allowed: true } })
    const bi = reactionOptions(g, 'A', { kind: 'beforeEvade', roll: { ...roll, evade: { target: 5, dice: [1, 2] } as never } }).find((x) => x.ability.id === 'Brood Instinct')
    expect(bi?.effect.mods?.evade?.mod).toBe(1)
  })

  it('야수의 본능 (군락): 적이 12″ 안에서 활성화를 마치면 지상 아군이 잠복하거나 잠복을 푼다', () => {
    let g = setup([{ side: 'A', card: roach, models: 1 }, { side: 'A', card: zergling, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [hive] })
    g = put(put(put(g, 'A-Roach', 15, 22), 'A-Zergling', 20, 22), 'B-Marine', 15, 12)
    const o = reactionOptions(g, 'A', { kind: 'activationEnded', unit: 'B-Marine' }).filter((x) => x.ability.id === 'Brutal Instinct')
    // 12″ 안의 지상 아군 둘 다 고를 수 있다
    expect(new Set(o.map((x) => x.about))).toEqual(new Set(['A-Roach', 'A-Zergling']))
    const g2 = setBurrowed(g, 'A-Roach', true)
    const off = reactionOptions(g2, 'A', { kind: 'activationEnded', unit: 'B-Marine' }).find((x) => x.ability.id === 'Brutal Instinct' && x.about === 'A-Roach')
    expect(off?.effect.burrow).toMatchObject({ unit: 'A-Roach', on: false })
  })

  it('기생 생체 독소: 감염 아군이 행동을 마치면 8″ 안 적 하나에 감염 (고를 수 있다)', () => {
    let g = setup([{ side: 'A', card: infestedTrooper, models: 3 }, { side: 'B', card: marine, models: 1 }, { side: 'B', card: goliath, models: 1 }], { A: [infestedCommandCenter] })
    const tr = 'A-' + infestedTrooper.id
    g = put(put(put(g, tr, 15, 22), 'B-Marine', 12, 16), 'B-Goliath', 18, 16)
    const o = reactionOptions(g, 'A', { kind: 'activationEnded', unit: tr }).filter((x) => x.ability.id === 'Parasitic Bio-Toxins')
    expect(new Set(o.map((x) => x.about))).toEqual(new Set(['B-Marine', 'B-Goliath']))
  })

  it('가속 점막·반응성 점막: 점막 위 아군 저그 속도 +1, 회피(1)', () => {
    expect(cardHas(acceleratingCreep, 'Speed on Creep') && cardHas(reactiveCreep, 'Reactive Tissue')).toBe(true)
    let g = setup([{ side: 'A', card: zergling, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [acceleratingCreep] })
    g = tumor(put(g, 'A-Zergling', 15, 22), 15, 24)
    expect(cardSpeedBonus(g, getUnit(g, 'A-Zergling'))).toBe(1)
    let g2 = setup([{ side: 'A', card: zergling, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [reactiveCreep] })
    g2 = tumor(put(g2, 'A-Zergling', 15, 22), 15, 24)
    expect(cardDodge(g2, getUnit(g2, 'A-Zergling'))).toBe(1)
  })

  it('사악한 여군주 (악성 점막): 점막 위에서 돌격을 선언했을 때만 충격 +1', () => {
    expect(cardHas(malignantCreep, 'Malevolent Matriarch')).toBe(true)
    let g = setup([{ side: 'A', card: zergling, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [malignantCreep] })
    g = tumor(put(g, 'A-Zergling', 15, 22), 15, 26)
    // 보너스는 돌격을 선언한 자리(점막 위인지)로 정한다: 충격을 굴리는 자리와 상관없다
    expect(cardImpactBonus(g, getUnit(g, 'A-Zergling'))).toBe(0)
    const declared = put(addFlag(g, 'A-Zergling', 'creepCharge'), 'A-Zergling', 15, 10)
    expect(cardImpactBonus(declared, getUnit(declared, 'A-Zergling'))).toBe(1)
  })

  it('감시 모드 (감시군주): 표지 6″ 안 적은 은신을 잃는다', () => {
    let g = setup([{ side: 'A', card: zergling, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [overseer] })
    g = updateUnit(put(put(g, 'A-Zergling', 5, 25), 'B-Marine', 15, 10), 'B-Marine', { statuses: ['HIDDEN'] })
    expect(isHidden(g, getUnit(g, 'B-Marine'))).toBe(true)
    const o = opt(g, 'A-Zergling', 'Oversight Mode')
    expect(o.length).toBeGreaterThan(0)
    const g2 = applyActive(g, o[0])
    expect(isHidden(g2, getUnit(g2, 'B-Marine'))).toBe(false)
  })

  it('미사일 공격 (히드라 굴): 첫 원거리 무기 정밀(1)', () => {
    let g = setup([{ side: 'A', card: hydralisk, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [hydraliskDen] })
    g = { ...put(put(g, 'A-Hydralisk', 15, 22), 'B-Marine', 15, 12), phase: 'assault' }
    g = applyActive(g, opt(g, 'A-Hydralisk', 'Missile Attacks')[0])
    expect(kws(g, 'A-Hydralisk', 'B-Marine', weapon(hydralisk, 'Needle Spines'))).toContain('PRECISION(1)')
  })
})

describe('저그 나머지 능력 (규칙 대조표 빈칸)', () => {
  it('깊은 땅굴 (궤멸충): 12″ 안에 땅굴 토큰, 라운드 끝에 그 자리로', () => {
    let g = setup([{ side: 'A', card: ravager, models: 1 }, { side: 'B', card: marine, models: 1 }], {}, [{ n: 5, x: 15, y: 5 }])
    g = put(put(g, 'A-Ravager', 15, 25), 'B-Marine', 2, 2)
    const o = opt(g, 'A-Ravager', 'Deep Tunnel')
    expect(o).toHaveLength(1)
    g = applyActive(g, o[0])
    const tk = (g.tokens ?? []).find((t) => t.kind === 'ravagerBurrow')!
    expect(Math.hypot(tk.x - 15, tk.y - 25)).toBeLessThanOrEqual(12)
    g = resolveDelayed(g, 'roundEnd')
    const r = getUnit(g, 'A-Ravager').models[0]
    expect(Math.hypot(r.x - tk.x, r.y - tk.y)).toBeLessThan(2)
  })

  it('감염 투하 (자가라): 자가라 베이스가 진입 경계, 라운드에 인구수 1까지', () => {
    let g = setup([{ side: 'A', card: zagara, models: 1 }, { side: 'A', card: zergling, models: 2 }, { side: 'A', card: roach, models: 2 }])
    expect(has(zagara, 'Infested Drop')).toBe(true)
    g = put(g, 'A-Zagara', 15, 15)
    expect(deployRoutes(g, getUnit(g, 'A-Zergling')).some((r) => r.kind === 'gate')).toBe(currentSupply(getUnit(g, 'A-Zergling')) <= 1)
    expect(deployRoutes(g, getUnit(g, 'A-Roach')).some((r) => r.kind === 'gate')).toBe(currentSupply(getUnit(g, 'A-Roach')) <= 1)
    expect(currentSupply(getUnit(g, 'A-Zergling')) <= 1 || currentSupply(getUnit(g, 'A-Roach')) <= 1).toBe(true)
  })

  it('적대적 배양: 감염된 미사일 포탑은 놓은 라운드엔 탐지·점막이 꺼지고, 다음 라운드부터 탐지 8″·점막 6″', () => {
    let g = setup([{ side: 'A', card: zergling, models: 4 }, { side: 'B', card: marine, models: 1 }], { A: [stukovsForces, PAY] })
    g = put(put(g, 'A-Zergling', 15, 25), 'B-Marine', 15, 3)
    g = applyActive(g, opt(g, 'A-Zergling', 'Hostile Incubation')[0])
    const t = g.units.find((u) => u.card.id === 'Infested Missile Turret' && u.onField)!
    const p = t.models[0]
    // 포탑 베이스 끝에서 7″ (8″ 안, 6″ 밖)에 은신한 해병, 5″에 저글링
    g = put(g, 'B-Marine', p.x + t.r + 7 + getUnit(g, 'B-Marine').r, p.y)
    g = updateUnit(g, 'B-Marine', { statuses: ['HIDDEN'] })
    g = put(g, 'A-Zergling', p.x - t.r - 3 - getUnit(g, 'A-Zergling').r, p.y)
    expect(isHidden(g, getUnit(g, 'B-Marine'))).toBe(true)
    expect(onCreep(g, getUnit(g, 'A-Zergling'))).toBe(false)
    const next = updateUnit(g, t.uid, { flags: [] })
    expect(isHidden(next, getUnit(next, 'B-Marine'))).toBe(false)
    expect(onCreep(next, getUnit(next, 'A-Zergling'))).toBe(true)
  })

  it('야생 변이: 점막 위면 속도(1)·첫 무기 정밀(1)', () => {
    let g = setup([{ side: 'A', card: zergling, models: 4 }, { side: 'B', card: marine, models: 1 }], { A: [kerrigansSwarm] })
    g = put(put(g, 'A-Zergling', 15, 20), 'B-Marine', 15, 10)
    expect(opt(g, 'A-Zergling', 'Wild Mutation')).toHaveLength(0)
    g = tumor(g, 15, 21)
    const o = opt(g, 'A-Zergling', 'Wild Mutation')
    expect(o).toHaveLength(1)
    const before = speedOf(getUnit(g, 'A-Zergling'), g)
    g = applyActive(g, o[0])
    expect(speedOf(getUnit(g, 'A-Zergling'), g)).toBe(before + 1)
    expect(kws(g, 'A-Zergling', 'B-Marine', melee(zergling))).toContain('PRECISION(1)')
  })

  it('5.4 저그 점막·감염: 군단 진영 카드가 점막·바이러스 카드 한 장을 요구', () => {
    expect(cardHas(kerrigansSwarm, 'Zerg Creep') && cardHas(stukovsForces, 'Infestation')).toBe(true)
    expect(requiredCardGroupOf(zerg, { factionCardId: kerrigansSwarm.id } as never)).toBeTruthy()
    expect(requiredCardGroupOf(zerg, { factionCardId: stukovsForces.id } as never)).toBeTruthy()
  })

  it('오메가 망 (케리건의 군단): 아군 오메가 벌레가 없으면 적 10″ 밖 지면에 놓는다', () => {
    let g = setup([{ side: 'A', card: zergling, models: 4 }, { side: 'B', card: marine, models: 1 }], { A: [kerrigansSwarm] })
    g = put(put(g, 'A-Zergling', 15, 25), 'B-Marine', 15, 3)
    const o = opt(g, 'A-Zergling', 'Omega Network')
    expect(o).toHaveLength(1)
    g = applyActive(g, o[0])
    const w = g.units.find((u) => u.card.id === 'Omega Worm' && u.onField)!
    expect(w).toBeTruthy()
    expect(Math.hypot(w.models[0].x - 15, w.models[0].y - 3)).toBeGreaterThan(10)
    expect(opt(g, 'A-Zergling', 'Omega Network')).toHaveLength(0)
  })

  it('적대적 배양 (스투코프 군): 감염된 미사일 포탑을 적 10″ 밖에', () => {
    let g = setup([{ side: 'A', card: zergling, models: 4 }, { side: 'B', card: marine, models: 1 }], { A: [stukovsForces] })
    g = put(put(g, 'A-Zergling', 15, 25), 'B-Marine', 15, 3)
    const o = opt(g, 'A-Zergling', 'Hostile Incubation')
    expect(o).toHaveLength(1)
    g = applyActive(g, o[0])
    expect(g.units.some((u) => u.card.id === 'Infested Missile Turret' && u.onField)).toBe(true)
  })

  it('UED의 잔해: 감염된 테란 기계 유닛은 잠복 못 함', () => {
    expect(cardHas(stukovsForces, 'Ashes of the UED')).toBe(true)
    const g = setup([{ side: 'A', card: infestedSiegeTank, models: 1 }])
    expect(canBurrow(getUnit(g, 'A-' + infestedSiegeTank.id))).toBe(false)
  })

  it('구조물 (감염된 미사일 포탑)은 잠복할 수 없다: 야수의 본능·신속한 잠복 대상 아님', () => {
    let g = setup([{ side: 'A', card: infestedMissileTurret, models: 1 }, { side: 'A', card: zergling, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [hive, zergSwarm] })
    g = put(put(put(g, 'A-' + infestedMissileTurret.id, 15, 22), 'A-Zergling', 20, 22), 'B-Marine', 15, 12)
    const tid = 'A-' + infestedMissileTurret.id
    expect(canBurrow(getUnit(g, tid))).toBe(false)
    const bi = reactionOptions(g, 'A', { kind: 'activationEnded', unit: 'B-Marine' }).filter((x) => x.ability.id === 'Brutal Instinct')
    expect(bi.map((x) => x.about)).not.toContain(tid)
    expect(opt(g, 'A-Zergling', 'Rapid Burrowing').map((x) => x.target)).not.toContain(tid)
    expect(setBurrowed(g, tid, true)).toBe(g)
  })

  it('신속한 잠복: 이미 활성화했어도 교전 안 한 지상 저그 아군 아무나 잠복', () => {
    let g = setup([{ side: 'A', card: zergling, models: 4 }, { side: 'A', card: roach, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [zergSwarm] })
    g = put(put(put(g, 'A-Zergling', 10, 25), 'A-Roach', 20, 25), 'B-Marine', 2, 2)
    const o = opt(g, 'A-Zergling', 'Rapid Burrowing')
    expect(o.map((x) => x.target).sort()).toEqual(['A-Roach', 'A-Zergling'])
    g = applyActive(g, o.find((x) => x.target === 'A-Roach')!)
    expect(getUnit(g, 'A-Roach').statuses).toContain('BURROWED')
  })

  it('잠복 태세·깜짝 선물: 교전 안 한 지상 유닛 잠복, 잠복 해제', () => {
    let g = setup([{ side: 'A', card: roach, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [hatchery, roachWarren] })
    g = put(put(g, 'A-Roach', 15, 25), 'B-Marine', 2, 2)
    g = applyActive(g, opt(g, 'A-Roach', 'Lie in Wait')[0])
    expect(getUnit(g, 'A-Roach').statuses).toContain('BURROWED')
    g = { ...g, phase: 'assault' }
    g = applyActive(g, opt(g, 'A-Roach', 'Nasty Surprise')[0])
    expect(getUnit(g, 'A-Roach').statuses ?? []).not.toContain('BURROWED')
  })

  it('칼날 여왕의 무리: 교전 중인 적 모형 수보다 많으면 근접 무기 반응 불가·정밀(4)', () => {
    let g = setup([{ side: 'A', card: zergling, models: 4 }, { side: 'B', card: marine, models: 2 }], { A: [zagarasSwarm] })
    g = { ...put(put(g, 'B-Marine', 15, 15), 'A-Zergling', 15, 25), phase: 'combat' }
    g = touch(g, 'B-Marine', 'A-Zergling')
    const o = opt(g, 'A-Zergling', 'Scourge Queen')
    expect(o).toHaveLength(1)
    g = applyActive(g, o[0])
    const k = kws(g, 'A-Zergling', 'B-Marine', melee(zergling))
    expect(k).toContain('INSTANT')
    expect(k).toContain('PRECISION(4)')
  })

  it('살아 있는 조직 덩어리·점막 제거·스투코프의 점막: 종양 유지, 적이 1″ 안에서 행동을 마치면 종양 제거', () => {
    let g = setup([{ side: 'A', card: zergling, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [acceleratingCreep] })
    expect(cardHas(acceleratingCreep, 'Living Glob of Tissue') && cardHas(acceleratingCreep, 'Creep Removal') && cardHas(healingPathogen, "Stukov's Creep")).toBe(true)
    expect(tumorsStay(g, 'A')).toBe(true)
    g = tumor(put(g, 'B-Marine', 15, 15), 15, 16)
    expect((creepRemoval(g, 'B-Marine').tokens ?? []).filter((t) => t.kind === 'creepTumor')).toHaveLength(0)
  })

  it('7.3.1·위치 변환: 점막 종양 위로 이동을 끝낼 수 있고, 끝나면 종양이 치워진다', () => {
    let g = setup([{ side: 'A', card: zergling, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [acceleratingCreep] })
    g = tumor(put(g, 'B-Marine', 5, 5), 15, 16)
    const on = [{ ...getUnit(g, 'B-Marine').models[0], x: 15, y: 16 }]
    expect(checkPlacement(g, getUnit(g, 'B-Marine'), on).ok).toBe(true)
    g = placeUnit(g, 'B-Marine', on)
    expect((g.tokens ?? []).filter((t) => t.kind === 'creepTumor')).toHaveLength(0)
    // 아군 종양: 치워지지 않고 대표 모형 옆으로 밀려난다. 카드가 없으면 위치 변환도 없다
    let h = tumor(put(g, 'A-Zergling', 5, 25), 20, 25)
    const lead = { ...getUnit(h, 'A-Zergling').models[0], x: 20, y: 25 }
    expect(checkPlacement(h, getUnit(h, 'A-Zergling'), [lead]).ok).toBe(true)
    h = placeUnit(h, 'A-Zergling', [lead, ...getUnit(h, 'A-Zergling').models.slice(1).map((m) => ({ ...m, x: 20, y: 26.2 }))])
    const tt = (h.tokens ?? []).find((t) => t.kind === 'creepTumor')!
    expect(Math.hypot(tt.x - 20, tt.y - 25)).toBeGreaterThan(0.5)
    const bare = tumor(setup([{ side: 'B', card: marine, models: 1 }]), 15, 16)
    expect(checkPlacement(bare, getUnit(bare, 'B-Marine'), [{ ...getUnit(bare, 'B-Marine').models[0], x: 15, y: 16 }]).ok).toBe(false)
  })

  it('애벌레 생성 (고치): 비유일 생체 크기 1 유닛 재생성(2)', () => {
    let g = setup([{ side: 'A', card: zergling, models: 6 }, { side: 'A', card: zagara, models: 1 }, { side: 'B', card: marine, models: 1 }], { A: [cocoon] })
    g = put(put(put(g, 'A-Zergling', 15, 25), 'A-Zagara', 5, 25), 'B-Marine', 2, 2)
    g = updateUnit(g, 'A-Zergling', { maxModels: 6, models: getUnit(g, 'A-Zergling').models.slice(0, 3) })
    const o = opt(g, 'A-Zergling', 'Spawn Larva')
    expect(o[0].respawn?.x).toBe(2)
    expect(opt(g, 'A-Zagara', 'Spawn Larva')).toHaveLength(0)
  })

  it('독성 정수: 표시한 유닛과 교전 중인 생체 적이 공세 단계 끝에 비살상 피해(2)', () => {
    let g = setup([{ side: 'A', card: roach, models: 2 }, { side: 'B', card: marine, models: 3 }], { A: [defilerMound] })
    g = put(put(g, 'A-Roach', 15, 25), 'B-Marine', 15, 15)
    g = applyActive(g, opt(g, 'A-Roach', 'Poisonous Essence')[0])
    g = touch(g, 'A-Roach', 'B-Marine')
    const before = getUnit(g, 'B-Marine')
    const after = getUnit(resolvePoison(g), 'B-Marine')
    expect(after.damage + (before.models.length - after.models.length) * 10).toBeGreaterThan(before.damage)
  })

  it('땅굴망: 교전 안 한 지상 유닛을 행동 대신 예비 병력으로', () => {
    let g = setup([{ side: 'A', card: roach, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [defilerMound] })
    g = put(put(g, 'A-Roach', 15, 25), 'B-Marine', 2, 2)
    const o = opt(g, 'A-Roach', 'Tunnel Network')
    expect(o[0].ends).toBe(true)
    expect(getUnit(applyActive(g, o[0]), 'A-Roach').onField).toBe(false)
  })

  it('생체 구조물: 부패주둥이는 땅굴망으로 예비 병력에 복귀하지 못한다', () => {
    let g = setup([{ side: 'A', card: bileLauncher, models: 1 }, { side: 'B', card: marine, models: 1 }], { A: [defilerMound] })
    g = put(put(g, 'A-' + bileLauncher.id, 15, 25), 'B-Marine', 2, 2)
    expect(opt(g, 'A-' + bileLauncher.id, 'Tunnel Network')).toHaveLength(0)
  })

  it('점막 확장·점막 배출: 진입 경계나 종양 6″ 안에 점막 종양', () => {
    let g = setup([{ side: 'A', card: roach, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [hatchery, overlord] })
    g = put(put(g, 'A-Roach', 15, 15), 'B-Marine', 2, 2)
    g = applyActive(g, opt(g, 'A-Roach', 'Creep Spread')[0])
    const t1 = (g.tokens ?? []).filter((t) => t.kind === 'creepTumor')
    expect(t1).toHaveLength(1)
    expect(30 - t1[0].y).toBeLessThanOrEqual(6 + 1e-6)
    g = { ...g, phase: 'assault' }
    g = applyActive(g, opt(g, 'A-Roach', 'Excrete Creep')[0])
    const t2 = (g.tokens ?? []).filter((t) => t.kind === 'creepTumor')
    expect(t2).toHaveLength(2)
    // 진입 경계나 첫 종양 6″ 안 (AI는 새로 덮는 점막이 넓은 쪽을 고른다)
    expect(creepSpreadProblem(g, 'A', t2[1])).toBeNull()
  })

  it('돌림병: 감염된 적의 인구수가 줄면 12″ 안 생체 아군 치유(2)', () => {
    expect(cardHas(healingPathogen, 'Universal Carrier')).toBe(true)
    let g = setup([{ side: 'A', card: roach, models: 2 }, { side: 'B', card: marine, models: 3 }], { A: [healingPathogen] })
    g = put(put(g, 'A-Roach', 15, 20), 'B-Marine', 15, 12)
    g = updateUnit(setInfested(g, 'B-Marine', true), 'A-Roach', { damage: 3 })
    expect(getUnit(universalCarrier(g, 'B-Marine'), 'A-Roach').damage).toBe(1)
  })

  it('퍼져가는 감염: 감염된 적은 반응을 쓸 수 없다', () => {
    const units: UnitSetup[] = [{ side: 'A', card: zergling, models: 4 }, { side: 'B', card: marauder, models: 2 }]
    let g = setup(units, { A: [hungeringInfestation] })
    g = { ...put(put(g, 'B-Marauder', 15, 10), 'A-Zergling', 15, 18), phase: 'assault' }
    const trig = { kind: 'chargeDeclared' as const, unit: 'A-Zergling', target: 'B-Marauder' }
    expect(reactionOptions(g, 'B', trig).some((o) => o.ability.id === 'Concussive Shells')).toBe(true)
    g = setInfested(g, 'B-Marauder', true)
    expect(reactionOptions(g, 'B', trig).some((o) => o.ability.id === 'Concussive Shells')).toBe(false)
    expect(cardHas(hungeringInfestation, 'Growing Infestation')).toBe(true)
  })

  it('군단을 위하여!: 생체 지상 유닛 2″ 이동 (행동 수에 안 셈)', () => {
    let g = setup([{ side: 'A', card: roach, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [infestedBarracks] })
    g = put(put(g, 'A-Roach', 15, 25), 'B-Marine', 2, 2)
    expect(opt(g, 'A-Roach', 'For the Swarm!')[0].freeMove).toBe(2)
  })

  it('5.1 속도 없음: 군단을 위하여!는 부패주둥이(속도 -)에 뜨지 않는다', () => {
    let g = setup([{ side: 'A', card: bileLauncher, models: 1 }, { side: 'B', card: marine, models: 1 }], { A: [infestedBarracks] })
    g = put(put(g, 'A-Bile Launcher', 15, 25), 'B-Marine', 2, 2)
    expect(opt(g, 'A-Bile Launcher', 'For the Swarm!')).toHaveLength(0)
  })

  it('포식·야생의 분노: 근접 무기 반응 불가, 첫 근접 무기 정밀(2)', () => {
    let g = setup([{ side: 'A', card: zergling, models: 2 }, { side: 'B', card: marine, models: 2 }], { A: [lair, spawningPool] })
    g = { ...put(put(g, 'B-Marine', 15, 15), 'A-Zergling', 15, 25), phase: 'combat' }
    g = touch(g, 'B-Marine', 'A-Zergling')
    g = applyActive(g, opt(g, 'A-Zergling', 'Predation')[0])
    g = applyActive(g, opt(g, 'A-Zergling', 'Feral Rage')[0])
    const k = kws(g, 'A-Zergling', 'B-Marine', melee(zergling))
    expect(k).toContain('INSTANT')
    expect(k).toContain('PRECISION(2)')
  })

  it('배주머니 (대군주): 적 10″ 밖 표지, 라운드 끝에 지상 유닛 전개', () => {
    let g = setup([{ side: 'A', card: roach, models: 2 }, { side: 'A', card: zergling, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [overlord] })
    g = put(put(g, 'A-Roach', 15, 25), 'B-Marine', 15, 5)
    g = applyActive(g, opt(g, 'A-Roach', 'Ventral Sacs')[0])
    const tk = (g.tokens ?? []).find((t) => t.kind === 'dropPoint')!
    expect(Math.hypot(tk.x - 15, tk.y - 5)).toBeGreaterThan(10)
  })

  it('기낭 갑피 (감시군주): 돌격 주사위 D6 하나 더, 높은 값', () => {
    let g = setup([{ side: 'A', card: zergling, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [overseer] })
    g = { ...put(put(g, 'A-Zergling', 15, 25), 'B-Marine', 15, 14), phase: 'assault' }
    const roll = { unit: 'A-Zergling', target: 'B-Marine', die: 2, distance: 8, need: 10, success: false, models: null }
    const o = reactionOptions(g, 'A', { kind: 'chargeRolled', roll: roll as never }).find((x) => x.ability.id === 'Pneumatized Carapace')
    expect(o?.effect.charge?.extraDie).toBe(true)
    void applyReaction
  })

  it('타이밍 러시 (6못): 저글링만 옆 경계로 전개', () => {
    const g = setup([{ side: 'A', card: zergling, models: 4 }, { side: 'A', card: roach, models: 2 }], { A: [spawningPoolSixPool] })
    expect(flankCards(g, getUnit(g, 'A-Zergling')).map((c) => c.id)).toContain('Timing Push')
    expect(flankCards(g, getUnit(g, 'A-Roach'))).toHaveLength(0)
  })

  it('역겨운 손길: 감염된 적은 배치(PLACE)·놓기를 못 하고 예비 병력으로 못 돌아간다', () => {
    let g = setup([{ side: 'A', card: zergling, models: 4 }, { side: 'B', card: goliath, models: 1 }], { A: [weightedPustule] })
    expect(cardHas(weightedPustule, 'Fetid Touch')).toBe(true)
    g = put(put(g, 'B-Goliath', 15, 10), 'A-Zergling', 15, 25)
    g = setInfested(g, 'B-Goliath', true)
    expect(activeOptions(g, 'B-Goliath').filter((o) => /PLACE|\bset\b/i.test(o.ability.rule.en))).toHaveLength(0)
  })
})

describe('이름 키워드 (사용자 2026-12-19: 유닛 이름은 키워드처럼)', () => {
  it('표적 고정 (감염된 골리앗): \'아군 골리앗 유닛\'에 감염된 골리앗 자신도 든다', () => {
    const uid = 'A-' + infestedGoliath.id
    let g = setup([{ side: 'A', card: infestedGoliath, models: 1 }, { side: 'B', card: roach, models: 1 }])
    g = put(put(g, uid, 10, 24), 'B-Roach', 10, 14)
    const o = opt(g, uid, 'Target Lock')
    expect(o).toHaveLength(1)
    g = applyActive(g, o[0])
    const w = effectiveWeapon(g, getUnit(g, uid), getUnit(g, 'B-Roach'), weapon(infestedGoliath, 'Autocannon')).weapon
    expect(w.stat.sDie).toBe('D3+1')
  })
  it('역병 템플릿 미리 보기: 덮인 유닛마다 예상 비살상 피해 (2 + 덮인 수) × 확률', () => {
    let g = setup([{ side: 'A', card: defiler, models: 1, upgrades: [up(defiler, 'Plague')] }, { side: 'B', card: marine, models: 3 }])
    g = { ...g, phase: 'assault' }
    g = put(put(g, 'A-Defiler', 15, 20), 'B-Marine', 15, 14)
    const o = opt(g, 'A-Defiler', 'Plague').find((x) => (x as { cost1?: number }).cost1 === 2) as unknown as { pick: { preview: (g: Game, p: { x: number; y: number }) => { uid: string; ko: string }[] } }
    const m = getUnit(g, 'B-Marine').models[0]
    const pv = o.pick.preview(g, { x: m.x, y: m.y })
    expect(pv.map((x) => x.uid)).toContain('B-Marine')
    expect(pv.find((x) => x.uid === 'B-Marine')!.ko).toMatch(/^비살상 약 \d/)
  })
})

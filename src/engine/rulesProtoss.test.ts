/**
 * 규칙 대조표 빈칸 채우기 (프로토스): 카드에 적힌 문구대로 엔진이 움직이는지 능력마다 하나씩 본다.
 */
import { describe, expect, it } from 'vitest'
import { adept } from '../data/protoss/units/adept'
import { alarak } from '../data/protoss/units/alarak'
import { artanis } from '../data/protoss/units/artanis'
import { highTemplar } from '../data/protoss/units/highTemplar'
import { immortal } from '../data/protoss/units/immortal'
import { nerazimWatchersAdept } from '../data/protoss/units/nerazimWatchersAdept'
import { praetorGuardZealot } from '../data/protoss/units/praetorGuardZealot'
import { reaver } from '../data/protoss/units/reaver'
import { scarab } from '../data/protoss/units/scarabs'
import { sentry } from '../data/protoss/units/sentry'
import { stalker } from '../data/protoss/units/stalker'
import { slayer } from '../data/protoss/units/slayer'
import { tassadar } from '../data/protoss/units/tassadar'
import { zealot } from '../data/protoss/units/zealot'
import { zeratul } from '../data/protoss/units/zeratul'
import { marine } from '../data/terran/units/marine'
import { goliath } from '../data/terran/units/goliath'
import { siegeTank } from '../data/terran/units/siegeTank'
import { raven } from '../data/terran/units/raven'
import { forge } from '../data/protoss/tactical/forge'
import { powerField } from '../data/protoss/tactical/powerField'
import { roboticsFacility } from '../data/protoss/tactical/roboticsFacility'
import { daelaam } from '../data/protoss/tactical/daelaam'
import { nerazim } from '../data/protoss/tactical/nerazim'
import { templarCaste } from '../data/protoss/tactical/templarCaste'
import { observer } from '../data/protoss/tactical/observer'
import { twilightCouncil } from '../data/protoss/tactical/twilightCouncil'
import { MISSION_CARDS } from '../data/scenario'
import { twilightTemplar } from '../data/protoss/units/twilightTemplar'
import { daelaam as daelaamCard } from '../data/protoss/tactical/daelaam'
import { khalai } from '../data/protoss/tactical/khalai'
import { taldarim } from '../data/protoss/tactical/taldarim'
import { gateChronoboosted } from '../data/protoss/tactical/gateChronoboosted'
import { nexus } from '../data/protoss/tactical/nexus'
import { overchargedNexus } from '../data/protoss/tactical/overchargedNexus'
import { roboticsSupportBay } from '../data/protoss/tactical/roboticsSupportBay'
import { templarArchives } from '../data/protoss/tactical/templarArchives'
import { voidSeeker } from '../data/protoss/tactical/voidSeeker'
import { warpGate } from '../data/protoss/tactical/warpGate'
import { warpPrism } from '../data/protoss/tactical/warpPrism'
import { gateway } from '../data/protoss/tactical/gateway'
import { cardDiscount, chainOfAscension, flankCards } from './cards'
import { afterAction, resolveDelayed } from '.'
import { aiOptions } from './ai'
import type { UnitCard, WeaponProfile } from '../types'
import {
  activeOptions,
  addFlag,
  applyActive,
  applyReaction,
  cohesionOf,
  currentSupply,
  disengagePenaltyApplies,
  effectiveWeapon,
  formation,
  getUnit,
  isHidden,
  newGame,
  nextRound,
  passiveEvade,
  placeUnit,
  afterDeploy,
  type Model,
  reactionOptions,
  resolveHits,
  rollAttack,
  seeded,
  updateUnit,
  withStatus,
  type Game,
  type GameConfig,
  type UnitSetup,
} from '.'
import { extraImpactDice, lostSupply } from './protoss'
import { afterWeaponUsed, blockedActives, isStructure, pickProblem, snapPick, summonNextTo } from './abilities'
import { hazardsFor } from './hazards'
import { chargeProblem } from './attack'
import { speedOf, unitDist } from './geometry'
import { eligibleUnits, finishActivation, gateLeft, travel, waitingParent } from './game'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = { id: 'pay', resource: 1, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
function setup(units: UnitSetup[], cards: Parameters<typeof newGame>[2] = {}, markers = [{ n: 5, x: 28, y: 2 }]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers,
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'P', race: 'Protoss' }, B: { name: 'T', race: 'Terran' } },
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
const cardHas = (c: { cardAbilities: { id: string }[] }, id: string) => c.cardAbilities.some((a) => a.id === id)
const melee = (c: UnitCard) => c.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng === 'E')!
const ranged = (c: UnitCard) => c.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng !== 'E')!
const touch = (g: Game, a: string, b: string): Game => {
  const ua = getUnit(g, a)
  const ub = getUnit(g, b)
  return placeUnit(g, b, ub.models.map((m, i) => ({ ...m, x: ua.models[0].x + (i - (ub.models.length - 1) / 2) * (ub.r * 2 + 0.1), y: ua.models[0].y - ua.r - ub.r - 0.2 })))
}
/** 모형 n기를 잃은 상태 (처음 모형 수는 그대로) */
const lose = (g: Game, uid: string, n: number) => {
  const u = getUnit(g, uid)
  return updateUnit(g, uid, { maxModels: u.maxModels ?? u.models.length, models: u.models.slice(0, u.models.length - n) })
}

describe('프로토스 사도·광전사·추적자', () => {
  it('사이오닉 존재감·네라짐 원시안: 그림자 토큰 4″ 안 적에 정밀(1), 6″ 안 적은 은신을 잃는다', () => {
    expect(has(adept, 'Psionic Presence') && has(nerazimWatchersAdept, 'Nerazim Farsight')).toBe(true)
    let g = setup([{ side: 'A', card: adept, models: 2 }, { side: 'A', card: nerazimWatchersAdept, models: 2 }, { side: 'B', card: marine, models: 2 }])
    g = put(put(put(g, 'A-Adept', 10, 26), 'A-' + nerazimWatchersAdept.id, 20, 26), 'B-Marine', 15, 8)
    g = { ...g, tokens: [{ kind: 'shade', side: 'A', x: 15, y: 11, owner: 'A-Adept' }, { kind: 'shade', side: 'A', x: 15, y: 13, owner: 'A-' + nerazimWatchersAdept.id }] }
    expect(kws(g, 'A-Adept', 'B-Marine', weapon(adept, 'Glaive Cannon'))).toContain('PRECISION(1)')
    const hid = updateUnit(g, 'B-Marine', { statuses: ['HIDDEN'] })
    expect(isHidden(hid, getUnit(hid, 'B-Marine'))).toBe(false)
  })

  it('파동 글레이브·유도: 글레이브 포 타수 +1, 회피 억제(2)', () => {
    let g = setup([{ side: 'A', card: adept, models: 2, upgrades: [up(adept, 'Resonating Glaives'), up(adept, 'Guidance')] }, { side: 'B', card: marine, models: 2 }])
    g = { ...put(put(g, 'A-Adept', 15, 24), 'B-Marine', 15, 14), phase: 'assault' }
    expect(kws(g, 'A-Adept', 'B-Marine', weapon(adept, 'Glaive Cannon'))).toContain('ANTI-EVADE(2)')
    g = applyActive(g, opt(g, 'A-Adept', 'Resonating Glaives')[0])
    const w = effectiveWeapon(g, getUnit(g, 'A-Adept'), getUnit(g, 'B-Marine'), weapon(adept, 'Glaive Cannon')).weapon
    expect(w.stat.roa).toBe((weapon(adept, 'Glaive Cannon').stat.roa as number) + 1)
  })

  it('AI: 쏠 대상이 없으면 공명 파열포를 쓰지 않고, 쓴 뒤 쏠 수 있으면 사격한다 (사용자 2026-12-19)', () => {
    let g = setup([{ side: 'A', card: adept, models: 2, upgrades: [up(adept, 'Resonating Glaives')] }, { side: 'B', card: marine, models: 2 }], { A: [twilightCouncil] })
    // 14″ 안이지만 쐐기포 사거리(8″) 밖: 쏠 수 없다
    g = { ...put(put(g, 'A-Adept', 15, 24), 'B-Marine', 15, 12), phase: 'assault', turn: 'A' }
    expect(opt(g, 'A-Adept', 'Resonating Glaives').length).toBeGreaterThan(0)
    const far = aiOptions(g, 'A', 'A-Adept')
    expect(far.some((o) => o.plan.kind === 'shoot')).toBe(false)
    expect(far.some((o) => o.plan.kind === 'ability' && o.plan.option.ability.id === 'Resonating Glaives')).toBe(false)
    // 사거리 안: 쓸 수 있고, 쓴 뒤에는 사격만 남는다
    g = put(g, 'B-Marine', 15, 19)
    expect(aiOptions(g, 'A', 'A-Adept').some((o) => o.plan.kind === 'ability' && o.plan.option.ability.id === 'Resonating Glaives')).toBe(true)
    g = applyActive(g, opt(g, 'A-Adept', 'Resonating Glaives')[0])
    const after = aiOptions(g, 'A', 'A-Adept')
    expect(after.length).toBeGreaterThan(0)
    expect(after.every((o) => o.plan.kind === 'shoot' || o.plan.kind === 'ability')).toBe(true)
    expect(after.some((o) => o.plan.kind === 'shoot')).toBe(true)
  })

  it('우리는 하나: 다른 아군과도 교전 중인 대상에 정밀(2)', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2, upgrades: [up(zealot, 'We Stand as One')] }, { side: 'A', card: adept, models: 2 }, { side: 'B', card: marine, models: 2 }])
    g = touch(put(g, 'B-Marine', 15, 14), 'B-Marine', 'A-Zealot')
    expect(kws(g, 'A-Zealot', 'B-Marine', melee(zealot))).not.toContain('PRECISION(2)')
    const m = getUnit(g, 'B-Marine')
    g = placeUnit(g, 'A-Adept', getUnit(g, 'A-Adept').models.map((x, i) => ({ ...x, x: m.models[0].x + (i - 0.5) * 1.4, y: m.models[0].y + m.r + getUnit(g, 'A-Adept').r + 0.2 })))
    expect(kws(g, 'A-Zealot', 'B-Marine', melee(zealot))).toContain('PRECISION(2)')
  })

  it('거인 사냥꾼·예지 (법무관 경비대): 크기 3 이상에 피해 2, 전투 단계에 모든 공격 회피', () => {
    expect(has(praetorGuardZealot, 'Titan Killers') && has(praetorGuardZealot, 'Precognition')).toBe(true)
    let g = setup([{ side: 'A', card: praetorGuardZealot, models: 2 }, { side: 'B', card: siegeTank, models: 1 }, { side: 'B', card: marine, models: 1 }])
    const pg = 'A-' + praetorGuardZealot.id
    g = put(put(put(g, pg, 15, 24), 'B-Siege Tank', 15, 14), 'B-Marine', 5, 14)
    const w = melee(praetorGuardZealot)
    expect(effectiveWeapon(g, getUnit(g, pg), getUnit(g, 'B-Siege Tank'), w).weapon.stat.dmg).toBe((siegeTank.stat.siz ?? 1) >= 3 ? 2 : w.stat.dmg)
    expect(effectiveWeapon(g, getUnit(g, pg), getUnit(g, 'B-Marine'), w).weapon.stat.dmg).toBe(w.stat.dmg)
    expect(passiveEvade({ ...g, phase: 'combat' }, getUnit(g, 'B-Marine'), getUnit(g, pg), 'melee')).toBeTruthy()
  })

  it('네라짐의 분노: 이번 단계에 이미 활성화한 적을 노리면 입자 분열기 반응 불가', () => {
    let g = setup([{ side: 'A', card: stalker, models: 2, upgrades: [up(stalker, 'Fury of the Nerazim')] }, { side: 'B', card: marine, models: 2 }])
    g = put(put(g, 'A-Stalker', 15, 24), 'B-Marine', 15, 14)
    expect(kws(g, 'A-Stalker', 'B-Marine', weapon(stalker, 'Particle Disruptors'))).not.toContain('INSTANT')
    g = updateUnit(g, 'B-Marine', { activated: true })
    expect(kws(g, 'A-Stalker', 'B-Marine', weapon(stalker, 'Particle Disruptors'))).toContain('INSTANT')
  })

  it('분대 (학살자): 대형 거리 4″, 피의 갈망: 12″ 안 아군 인구수가 줄면 그쪽으로 이동', () => {
    let g = setup([{ side: 'A', card: slayer, models: 2 }, { side: 'A', card: zealot, models: 4 }, { side: 'B', card: marine, models: 2 }])
    const s = 'A-' + slayer.id
    expect(cohesionOf(getUnit(g, s))).toBe(4)
    g = put(put(put(g, s, 15, 26), 'A-Zealot', 15, 18), 'B-Marine', 15, 10)
    const o = reactionOptions(g, 'A', { kind: 'supplyReduced', unit: 'A-Zealot' }).find((x) => x.ability.id === 'Seek Bloodshed')
    expect(o?.effect.lunge).toMatchObject({ unit: s, toward: 'A-Zealot' })
  })

  it('핏빛 파편 점멸: 점멸 전에 적을 고르면 그 적에게 타수 +1, 그 적 쪽으로 배치', () => {
    expect(has(slayer, 'Bloodshard Blink')).toBe(true)
    let g = setup([{ side: 'A', card: slayer, models: 2 }, { side: 'B', card: marine, models: 2 }])
    const s = 'A-' + slayer.id
    g = { ...put(put(g, s, 15, 24), 'B-Marine', 15, 12), phase: 'movement' }
    const o = opt(g, s, 'Blink').find((x) => x.target === 'B-Marine')
    expect(o?.place).toMatchObject({ range: 6, toward: 'B-Marine' })
    const g2 = applyActive(g, o!)
    const w = effectiveWeapon(g2, getUnit(g2, s), getUnit(g2, 'B-Marine'), weapon(slayer, 'Particle Disruptors')).weapon
    expect(w.stat.roa).toBe((weapon(slayer, 'Particle Disruptors').stat.roa as number) + 1)
  })
})

describe('프로토스 기사·불멸자·파수기', () => {
  it('우리의 마음은 하나: 인구수 2면 라운드 첫 능력 비용 -1, 폭풍 주사위 +1', () => {
    expect(has(highTemplar, 'Our Minds as One')).toBe(true)
    let g = setup([{ side: 'A', card: highTemplar, models: 3, upgrades: [up(highTemplar, 'Psionic Storm')] }, { side: 'B', card: marine, models: 4 }])
    g = put(put(g, 'A-High Templar', 15, 24), 'B-Marine', 15, 16)
    expect(currentSupply(getUnit(g, 'A-High Templar'))).toBe(2)
    const storm = opt(g, 'A-High Templar', 'Psionic Storm')
    expect(storm[0].summary.en).toMatch(/4\+/)
    expect(storm[0].cost).toBe(1)
  })

  it('되먹임: 8″ 안 기계·사이오닉 적, 그 적이 능력(카드 능력 제외)·반응을 쓰면 비살상 피해(3)', () => {
    let g = setup([{ side: 'A', card: highTemplar, models: 1 }, { side: 'B', card: raven, models: 1 }, { side: 'B', card: marine, models: 2 }])
    g = put(put(put(g, 'A-High Templar', 15, 24), 'B-Raven', 15, 18), 'B-Marine', 5, 5)
    const o = opt(g, 'A-High Templar', 'Feedback')
    expect(o.map((x) => x.target)).toEqual(['B-Raven'])
    g = applyActive(g, o[0])
    const before = getUnit(g, 'B-Raven').damage
    const g2 = applyActive({ ...g, turn: 'B' }, activeOptions({ ...g, turn: 'B' }, 'B-Raven').find((x) => x.ability.id === 'Anti-Armour Missile')!)
    expect(getUnit(g2, 'B-Raven').damage).toBe(before + 3)
  })

  it('원시안: 12″ 안 아군 하나가 이번 라운드 모든 공격에 회피 굴림', () => {
    let g = setup([{ side: 'A', card: highTemplar, models: 1, upgrades: [up(highTemplar, 'Farsight')] }, { side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 2 }])
    g = put(put(put(g, 'A-High Templar', 15, 24), 'A-Zealot', 15, 18), 'B-Marine', 15, 8)
    g = applyActive(g, opt(g, 'A-High Templar', 'Farsight').find((x) => x.target === 'A-Zealot')!)
    expect(passiveEvade(g, getUnit(g, 'B-Marine'), getUnit(g, 'A-Zealot'), 'ranged')).toBeTruthy()
  })

  it('강화 방벽·보호막 과충전: 보호막이 있을 때 무기 피해 최대 1, 강인함(2)', () => {
    let g = setup([{ side: 'A', card: immortal, models: 1, upgrades: [up(immortal, 'Shield Overcharge')] }, { side: 'B', card: siegeTank, models: 1 }])
    g = { ...put(put(g, 'A-Immortal', 15, 24), 'B-Siege Tank', 15, 12), phase: 'assault', turn: 'B' }
    expect(getUnit(g, 'A-Immortal').shielded).toBe(true)
    const w = weapon(siegeTank, 'Twin Cannon')
    const ib = reactionOptions(g, 'A', { kind: 'targeted', attack: 'ranged', attacker: 'B-Siege Tank', target: 'A-Immortal', weapon: w }).find((x) => x.ability.id === 'Improved Barrier')
    if (w.stat.dmg > 1) expect(ib?.effect.mods?.damageCap).toBe(1)
    const roll = rollAttack(g, 'B-Siege Tank', 'A-Immortal', w, 'ranged', seeded(1))
    const so = reactionOptions(g, 'A', { kind: 'beforeArmour', roll: { ...roll, hits: 3, surged: 0 } }).find((x) => x.ability.id === 'Shield Overcharge')
    expect(so?.effect.mods?.tough).toBe(2)
  })

  it('굽히지 않는 분노·고대인을 위하여: 같은 마커 3″ 안 적에 치명타(1), 8″ 밖 적에 정밀(1)', () => {
    let g = setup([{ side: 'A', card: immortal, models: 1, upgrades: [up(immortal, 'Fury Unyielding'), up(immortal, 'For the Ancients')] }, { side: 'B', card: marine, models: 2 }], {}, [{ n: 5, x: 15, y: 15 }])
    const w = ranged(immortal)
    g = put(put(g, 'A-Immortal', 15, 17.5), 'B-Marine', 15, 12.5)
    expect(kws(g, 'A-Immortal', 'B-Marine', w)).toContain('CRITICAL HIT(1)')
    expect(kws(g, 'A-Immortal', 'B-Marine', w)).not.toContain('PRECISION(1)')
    g = put(g, 'B-Marine', 15, 3)
    expect(kws(g, 'A-Immortal', 'B-Marine', w)).toContain('PRECISION(1)')
    expect(kws(g, 'A-Immortal', 'B-Marine', w)).not.toContain('CRITICAL HIT(1)')
  })

  it('환각: 4″ 안 아군이 원거리 공격을 받으면 회피 굴림', () => {
    let g = setup([{ side: 'A', card: sentry, models: 1, upgrades: [up(sentry, 'Hallucination')] }, { side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 2 }])
    g = { ...put(put(put(g, 'A-Sentry', 15, 24), 'A-Zealot', 15, 21), 'B-Marine', 15, 10), phase: 'assault', turn: 'B' }
    const o = reactionOptions(g, 'A', { kind: 'targeted', attack: 'ranged', attacker: 'B-Marine', target: 'A-Zealot', weapon: weapon(marine, 'C-14 Rifle') }).find((x) => x.ability.id === 'Hallucination')
    expect(o?.effect.mods?.evade?.allowed).toBe(true)
  })
})

describe('프로토스 영웅', () => {
  it('탈다림의 대군주: 잃은 인구수 2+ 충격 주사위 3개 더, 4+ 무기 반응 불가', () => {
    expect(has(alarak, "Highlord of the Tal'darim")).toBe(true)
    let g = setup([{ side: 'A', card: alarak, models: 1 }, { side: 'A', card: highTemplar, models: 4 }, { side: 'B', card: marine, models: 2 }])
    g = put(put(put(g, 'A-Alarak', 15, 24), 'A-High Templar', 5, 24), 'B-Marine', 15, 14)
    expect(extraImpactDice(g, getUnit(g, 'A-Alarak')).flat).toBe(0)
    g = lose(g, 'A-High Templar', 3)
    const lost = lostSupply(g, 'A')
    expect(lost).toBe(2)
    expect(extraImpactDice(g, getUnit(g, 'A-Alarak')).flat).toBe(lost >= 2 ? 3 : 0)
    expect(kws(g, 'A-Alarak', 'B-Marine', melee(alarak)).includes('INSTANT')).toBe(lost >= 4)
  })

  it('지휘관 (알라라크): 이탈 판정 인구수 +1', () => {
    let g = setup([{ side: 'A', card: alarak, models: 1 }, { side: 'B', card: marine, models: 5 }])
    g = touch(put(g, 'A-Alarak', 15, 20), 'A-Alarak', 'B-Marine')
    const a = currentSupply(getUnit(g, 'A-Alarak')) + 1
    expect(disengagePenaltyApplies(g, getUnit(g, 'A-Alarak'))).toBe(a <= currentSupply(getUnit(g, 'B-Marine')))
  })

  it('파괴의 파동·내게 힘을: 8″ 안 다른 생체 아군에 피해 2, 그다음 효과', () => {
    let g = setup([{ side: 'A', card: alarak, models: 1 }, { side: 'A', card: zealot, models: 4 }, { side: 'B', card: marine, models: 3 }])
    g = { ...put(put(put(g, 'A-Alarak', 15, 22), 'A-Zealot', 15, 26), 'B-Marine', 15, 16), phase: 'assault' }
    const dw = opt(g, 'A-Alarak', 'Destruction Wave')[0]
    expect(dw.target).toBe('A-Zealot')
    expect(dw.summary.en).toMatch(/HITS 4 \(1\)/)
    const em = opt(g, 'A-Alarak', 'Empower Me')[0]
    const g2 = applyActive(g, em)
    const zl = getUnit(g2, 'A-Zealot')
    expect(zl.damage + (4 - zl.models.length) * zealot.stat.hp).toBeGreaterThanOrEqual(2 - (zealot.stat.shld ?? 0))
    const w = effectiveWeapon(g2, getUnit(g2, 'A-Alarak'), getUnit(g2, 'B-Marine'), weapon(alarak, 'Bane Blades')).weapon
    expect(w.stat.roa).toBe((weapon(alarak, 'Bane Blades').stat.roa as number) + 4)
  })

  it('번개 질주 (아르타니스): 돌격 성공 뒤 다른 적에게 두 번째 돌격', () => {
    let g = setup([{ side: 'A', card: artanis, models: 1 }, { side: 'B', card: marine, models: 2 }, { side: 'B', card: goliath, models: 1 }])
    g = { ...put(put(put(g, 'A-Artanis', 15, 22), 'B-Marine', 15, 20), 'B-Goliath', 19, 18), phase: 'assault' }
    const o = reactionOptions(g, 'A', { kind: 'chargeDone', unit: 'A-Artanis', target: 'B-Marine' }).find((x) => x.ability.id === 'Lightning Dash')
    expect(o?.effect.flags?.add).toContain('dashReady')
  })

  it('예언자의 통찰 (제라툴): 회피 굴림을 할 수 있으면 (은신 포함) 회피 4+', () => {
    let g = setup([{ side: 'A', card: zeratul, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = { ...put(put(g, 'A-Zeratul', 15, 22), 'B-Marine', 15, 19), phase: 'assault', turn: 'B' }
    g = updateUnit(g, 'A-Zeratul', { statuses: withStatus(getUnit(g, 'A-Zeratul'), 'HIDDEN', true) })
    const o = reactionOptions(g, 'A', { kind: 'targeted', attack: 'ranged', attacker: 'B-Marine', target: 'A-Zeratul', weapon: weapon(marine, 'C-14 Rifle') }).find((x) => x.ability.id === 'Prophetic Vision')
    if ((parseInt(String(zeratul.stat.eva)) || 7) > 4) expect(o?.effect.mods?.evade?.fixed).toBe(4)
  })

  it('사형 선고: 고른 적을 노리는 제라툴 근접 공격에 치명타(2)', () => {
    let g = setup([{ side: 'A', card: zeratul, models: 1 }, { side: 'B', card: marine, models: 3 }, { side: 'B', card: goliath, models: 1 }])
    g = put(put(put(g, 'A-Zeratul', 15, 24), 'B-Marine', 15, 14), 'B-Goliath', 5, 5)
    g = applyActive(g, opt(g, 'A-Zeratul', 'Sentenced to Death').find((x) => x.target === 'B-Goliath')!)
    expect(kws(g, 'A-Zeratul', 'B-Goliath', melee(zeratul))).toContain('CRITICAL HIT(2)')
    expect(kws(g, 'A-Zeratul', 'B-Marine', melee(zeratul))).not.toContain('CRITICAL HIT(2)')
  })

  it('그림자 일격: 교전 중인 적 모두 명중 4(1)', () => {
    let g = setup([{ side: 'A', card: zeratul, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = { ...touch(put(g, 'A-Zeratul', 15, 22), 'A-Zeratul', 'B-Marine'), phase: 'combat' }
    const o = opt(g, 'A-Zeratul', 'Shadow Strike')
    expect(o[0].summary.en).toMatch(/HITS 4 \(1\)/)
  })

  it('공허의 감옥: 표지 2″ 안 적은 속도(2) 약화', () => {
    let g = setup([{ side: 'A', card: zeratul, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Zeratul', 15, 24), 'B-Marine', 15, 18)
    const o = opt(g, 'A-Zeratul', 'Void Prison')
    expect(o.length).toBeGreaterThan(0)
    const g2 = applyActive(g, o[0])
    const t = (g2.tokens ?? []).find((x) => x.kind === 'voidPrison')!
    expect(Math.hypot(t.x - 15, t.y - 24)).toBeLessThanOrEqual(8 + 2)
  })

  it('제한된 인공지능·초소형 공장 (리버): 갑충탄이 남아 있으면 또 소환 못 함, 초소형 공장은 다시 쓰게', () => {
    expect(has(reaver, 'Limited Artificial Intelligence') && has(reaver, 'Microfactory')).toBe(true)
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 14)
    const s = opt(g, 'A-Reaver', 'Scarab')
    expect(s).toHaveLength(1)
    g = applyActive(g, s[0])
    expect(g.units.some((u) => u.card.id === scarab.id && u.onField)).toBe(true)
    expect(opt(g, 'A-Reaver', 'Scarab')).toHaveLength(0)
  })

  it('갑충탄 (사람이 둠): 부모와 베이스가 닿게 놓고, 이어지는 이동은 저절로 하지 않고 사람이 고르게 남긴다 (SUMMON, 사용자 2026-12-19)', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 10)
    const o = opt(g, 'A-Reaver', 'Scarab')[0]
    expect(o.pick?.near?.within).toBeLessThan(0.1)
    // 떨어진 곳을 눌러도 베이스가 닿는 자리로 당긴다
    const at = snapPick(g, 'A', o.pick!, { x: 20, y: 24 })!
    expect(at).toBeTruthy()
    g = o.pick!.apply(g, at)
    const sc = g.units.find((u) => u.card.id === scarab.id)!
    expect(unitDist(sc, getUnit(g, 'A-Reaver'))).toBeLessThan(0.1)
    expect(Math.hypot(sc.models[0].x - at.x, sc.models[0].y - at.y)).toBeLessThan(1e-6)
    expect(sc.freeMove).toBe(speedOf({ ...sc, freeMove: undefined }, g))
  })

  it('갑충탄 (자동 상대): 소환 직후 적 쪽으로 이동하고, 벽은 뚫지 않고 돌아간다 (4.6)', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 10)
    const open = applyActive(g, opt(g, 'A-Reaver', 'Scarab')[0])
    const sc0 = open.units.find((u) => u.card.id === scarab.id)!
    // 막힌 데 없으면 속도만큼 곧장 다가간다
    expect(unitDist(sc0, getUnit(open, 'A-Reaver'))).toBeGreaterThan(speedOf(sc0, open) - 0.5)
    // 리버와 해병 사이에 벽: 벽 너머로 순간 이동하지 않고 옆으로 돌아간다
    const wall = { id: 'w', kind: 'wall', size: 3, poly: [{ x: 13, y: 18 }, { x: 17, y: 18 }, { x: 17, y: 18.3 }, { x: 13, y: 18.3 }] }
    g = { ...g, config: { ...g.config, terrain: [wall as never] } }
    const walled = applyActive(g, opt(g, 'A-Reaver', 'Scarab')[0])
    const scu = walled.units.find((u) => u.card.id === scarab.id)!
    const placedAt = summonNextTo(g, scarab.id, 'A-Reaver', getUnit(g, 'B-Marine').models[0]).units.find((u) => u.card.id === scarab.id)!.models[0]
    // 벽을 뚫고 지나가지 않는다: 돌아가는 길이 속도(갑충탄 카드 3″) 안이다
    expect(travel(walled, scu, placedAt, scu.models[0])).toBeLessThanOrEqual(speedOf(scu, walled) + 1e-6)
  })

  it('소환 (11장): 소환된 유닛은 부모 유닛의 활성화가 끝난 직후, 상대 차례 전에 활성화한다', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 10)
    g = applyActive(g, opt(g, 'A-Reaver', 'Scarab')[0])
    const sc = g.units.find((u) => u.card.id === scarab.id)!.uid
    g = { ...g, phase: 'assault', turn: 'A', passed: [], units: g.units.map((u) => ({ ...u, activated: false })) }
    // 부모가 아직 활성화하지 않았으면 기다린다
    expect(eligibleUnits(g, 'A').map((u) => u.uid)).toEqual(['A-Reaver'])
    g = finishActivation(g, 'A-Reaver')
    expect(g.turn).toBe('A')
    expect(eligibleUnits(g, 'A').map((u) => u.uid)).toEqual([sc])
    g = finishActivation(g, sc)
    expect(g.turn).toBe('B')
  })

  it('소환 (11장): 사람이 고르는 자리도 상대 영향권 안은 안 된다', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Reaver', 15, 9.5), 'B-Marine', 4, 20)
    const o = opt(g, 'A-Reaver', 'Scarab')[0]
    // 기본 영향권: B는 판 위쪽 6″. 리버 위쪽에 닿는 자리는 그 안, 옆은 밖
    expect(pickProblem(g, 'A', o.pick!, { x: 15, y: 9.5 - 2.953 - 0.49 })?.ko).toMatch(/영향권/)
    expect(pickProblem(g, 'A', o.pick!, { x: 15 + 2.953 + 0.49, y: 9.5 })).toBeNull()
  })

  it('갑충탄: 가까운 적이 없어도 쓸 수 있고, 다 쓰면 "게임당 1회"로 막힌다', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Reaver', 15, 28), 'B-Marine', 15, 2)
    const o = opt(g, 'A-Reaver', 'Scarab')
    expect(o).toHaveLength(1)
    expect(o[0].weight).toBeLessThan(0.1)
    g = applyActive(g, o[0])
    const b = blockedActives(g, 'A-Reaver').find((x) => x.ability.id === 'Scarab')
    expect(b?.why).toBe('usedGame')
  })

  it('민첩함 (갑충탄): 공격과 특수 능력 모두 회피 굴림', () => {
    expect(has(scarab, 'Nimble')).toBe(true)
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 14)
    g = applyActive(g, opt(g, 'A-Reaver', 'Scarab')[0])
    const sc = g.units.find((u) => u.card.id === scarab.id)!
    expect(passiveEvade(g, getUnit(g, 'B-Marine'), sc, 'ranged')).toBeTruthy()
    const r = resolveHits(g, sc.uid, 3, 1, false, seeded(2))
    expect(r.text.ko).toMatch(/회피/)
  })

  it('칼라의 선물 (태사다르): 12″ 안 다른 생체 아군의 첫 특수 능력 비용 -1', () => {
    let g = setup([{ side: 'A', card: tassadar, models: 1 }, { side: 'A', card: highTemplar, models: 1, upgrades: [up(highTemplar, 'Psionic Storm')] }, { side: 'B', card: marine, models: 3 }])
    g = put(put(put(g, 'A-Tassadar', 15, 24), 'A-High Templar', 15, 18), 'B-Marine', 15, 10)
    const o = opt(g, 'A-Tassadar', "Khala's Gift").find((x) => x.target === 'A-High Templar')
    expect(o).toBeTruthy()
    g = applyActive(g, o!)
    const storm = opt(g, 'A-High Templar', 'Psionic Storm')[0]
    expect(storm.costNote?.en).toMatch(/Khala|Minds/)
  })
})

describe('프로토스 전술 카드', () => {
  it('지상 장갑·수호 껍질·플라스마 보호막: 강인함(1)·경감(2)·보호막일 때 강인함(1)과 경감(1)', () => {
    let g = setup([{ side: 'A', card: immortal, models: 1 }, { side: 'B', card: siegeTank, models: 1 }], { A: [forge, powerField, roboticsFacility] })
    g = { ...put(put(g, 'A-Immortal', 15, 24), 'B-Siege Tank', 15, 12), phase: 'assault', turn: 'B' }
    const roll = rollAttack(g, 'B-Siege Tank', 'A-Immortal', weapon(siegeTank, 'Twin Cannon'), 'ranged', seeded(1))
    const o = reactionOptions(g, 'A', { kind: 'beforeArmour', roll: { ...roll, hits: 3, surged: 1 } })
    expect(o.find((x) => x.ability.id === 'Ground Armor')?.effect.mods?.tough).toBe(1)
    expect(o.find((x) => x.ability.id === 'Guardian Shell')?.effect.mods?.dodge).toBe(2)
    expect(o.find((x) => x.ability.id === 'Plasma Shields')?.effect.mods).toMatchObject({ tough: 1, dodge: 1 })
  })

  it('다엘라암 (Dae\'Uhl): 받는 피해 -2, 최소 1', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 3 }], { A: [daelaam] })
    g = { ...put(put(g, 'A-Zealot', 15, 24), 'B-Marine', 15, 14), phase: 'assault', turn: 'B' }
    const roll = rollAttack(g, 'B-Marine', 'A-Zealot', weapon(marine, 'C-14 Rifle'), 'ranged', seeded(1))
    expect(reactionOptions(g, 'A', { kind: 'damage', roll: { ...roll, totalDamage: 2 } }).find((x) => x.ability.id === "Dae'Uhl")?.effect.mods?.reduce).toBe(1)
    expect(reactionOptions(g, 'A', { kind: 'damage', roll: { ...roll, totalDamage: 5 } }).find((x) => x.ability.id === "Dae'Uhl")?.effect.mods?.reduce).toBe(2)
  })

  it('어둠이 내린다 (네라짐): 라운드 끝까지 은신, 다음 라운드에는 풀린다', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 3 }], { A: [nerazim] })
    g = put(put(g, 'A-Zealot', 15, 24), 'B-Marine', 15, 12)
    const o = opt(g, 'A-Zealot', 'Darkness Descends')
    expect(o).toHaveLength(1)
    g = applyActive(g, o[0])
    expect(getUnit(g, 'A-Zealot').statuses).toContain('HIDDEN')
    const n = nextRound({ ...g, phase: 'vp' }, seeded(1)).game
    expect(getUnit(n, 'A-Zealot').statuses ?? []).not.toContain('HIDDEN')
  })

  it('우리의 의무는 끝나지 않았다: 소모한 전술 카드 최대 두 장 (한 장만 있어도)', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 3 }], { A: [templarCaste, forge] })
    g = put(put(g, 'A-Zealot', 15, 24), 'B-Marine', 15, 12)
    g = { ...g, cards: { ...g.cards!, A: g.cards!.A.map((c) => (c.card.id === forge.id ? { ...c, ready: false } : c)) } }
    const o = opt(g, 'A-Zealot', 'Our Duty is Unending')
    expect(o).toHaveLength(1)
    const g2 = applyActive(g, o[0])
    expect(g2.cards!.A.find((c) => c.card.id === forge.id)!.ready).toBe(true)
    // 이 카드 자신은 소모된 채로 남는다
    expect(g2.cards!.A.find((c) => c.card.id === templarCaste.id)!.ready).toBe(false)
  })

  it('첫 번째 자손의 무기: 처음 쓰는 원거리 무기만 사거리(4) 강화', () => {
    let g = setup([{ side: 'A', card: stalker, models: 2 }, { side: 'B', card: marine, models: 3 }], { A: [twilightCouncil] })
    g = { ...put(put(g, 'A-Stalker', 15, 24), 'B-Marine', 15, 12), phase: 'assault' }
    const w = ranged(stalker)
    const base = effectiveWeapon(g, getUnit(g, 'A-Stalker'), null, w).weapon.stat.rng as number
    const o = opt(g, 'A-Stalker', 'Weapons of the Firstborn')
    expect(o).toHaveLength(1)
    g = applyActive(g, o[0])
    expect(effectiveWeapon(g, getUnit(g, 'A-Stalker'), null, w).weapon.stat.rng).toBe(base + 4)
    g = afterWeaponUsed(g, 'A-Stalker', w)
    expect(effectiveWeapon(g, getUnit(g, 'A-Stalker'), null, w).weapon.stat.rng).toBe(base)
  })

  it('중력 가속기 (관측선): 돌격 주사위 뒤 거리 +1', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 3 }], { A: [observer] })
    g = { ...put(put(g, 'A-Zealot', 15, 24), 'B-Marine', 15, 14), phase: 'assault' }
    const roll = { unit: 'A-Zealot', target: 'B-Marine', die: 3, distance: 9, need: 10, success: false, models: null }
    const o = reactionOptions(g, 'A', { kind: 'chargeRolled', roll: roll as never }).find((x) => x.ability.id === 'Gravitic Boosters')
    expect(o?.effect.charge?.bonus).toBe(1)
    // 2″ 이상 모자라면 +1로도 실패하니 묻지 않는다
    const far = { ...roll, distance: 8 }
    expect(reactionOptions(g, 'A', { kind: 'chargeRolled', roll: far as never }).some((x) => x.ability.id === 'Gravitic Boosters')).toBe(false)
    // 이미 성공했으면 묻지 않는다
    const ok = { ...roll, distance: 10, success: true }
    expect(reactionOptions(g, 'A', { kind: 'chargeRolled', roll: ok as never }).some((x) => x.ability.id === 'Gravitic Boosters')).toBe(false)
    void applyReaction
    void addFlag
  })
})

describe('프로토스 나머지 능력 (규칙 대조표 빈칸)', () => {
  it('사이오닉 전송 (사도): 12″ 안에 그림자 토큰, 라운드 끝에 그 자리로', () => {
    let g = setup([{ side: 'A', card: adept, models: 2 }, { side: 'B', card: marine, models: 2 }], {}, [{ n: 5, x: 15, y: 8 }])
    g = put(put(g, 'A-Adept', 15, 26), 'B-Marine', 2, 2)
    g = applyActive(g, opt(g, 'A-Adept', 'Psionic Transfer')[0])
    const tk = (g.tokens ?? []).find((t) => t.kind === 'shade')!
    expect(Math.hypot(tk.x - 15, tk.y - 26)).toBeLessThanOrEqual(12 + 1)
    g = resolveDelayed(g, 'roundEnd')
    const a = getUnit(g, 'A-Adept').models[0]
    expect(Math.hypot(a.x - tk.x, a.y - tk.y)).toBeLessThan(2)
  })

  it('대군주의 분노: 8″ 안 다른 생체 아군에 피해 2, 알라라크는 4″ 질주 (교전 범위 안에서 끝날 수 없다)', () => {
    let g = setup([{ side: 'A', card: alarak, models: 1 }, { side: 'A', card: zealot, models: 3 }, { side: 'B', card: marine, models: 2 }])
    g = { ...put(put(put(g, 'A-Alarak', 15, 22), 'A-Zealot', 15, 26), 'B-Marine', 15, 10), phase: 'assault' }
    const o = opt(g, 'A-Alarak', 'Wrath of the Highlord')
    expect(o.length).toBeGreaterThan(0)
    expect(o[0].place?.range).toBe(4)
    const g2 = applyActive(g, o[0])
    expect(getUnit(g2, 'A-Zealot').damage + (3 - getUnit(g2, 'A-Zealot').models.length) * 10).toBeGreaterThan(0)
    expect(getUnit(g2, 'A-Alarak').flags).toContain('runPlace')
  })

  it('대군주의 수호 (아르타니스): 8″ 안 다른 아군을 노리는 원거리 공격을 자신에게 돌리고 회피 굴림', () => {
    let g = setup([{ side: 'A', card: artanis, models: 1 }, { side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 3 }])
    g = { ...put(put(put(g, 'A-Artanis', 18, 24), 'A-Zealot', 12, 24), 'B-Marine', 15, 14), phase: 'assault' }
    const w = ranged(marine)
    const o = reactionOptions(g, 'A', { kind: 'targeted', attacker: 'B-Marine', target: 'A-Zealot', weapon: w, attack: 'ranged' } as never).find((x) => x.ability.id === "Hierarch's Stand")
    expect(o?.effect.redirect).toBe('A-Artanis')
    expect(o?.effect.mods?.evade?.allowed).toBe(true)
  })

  it('그림자 길 (네라짐 감시자): 다른 행동을 할 때까지 은신', () => {
    let g = setup([{ side: 'A', card: nerazimWatchersAdept, models: 2 }, { side: 'B', card: marine, models: 2 }])
    const uid = 'A-' + nerazimWatchersAdept.id
    g = put(put(g, uid, 15, 24), 'B-Marine', 15, 10)
    g = applyActive(g, opt(g, uid, 'Path of Shadows')[0])
    expect(getUnit(g, uid).statuses).toContain('HIDDEN')
  })

  it('다리 강화 (법무관 경비대): 배치가 아니라 2″ 이동 (행동 수에 안 셈)', () => {
    let g = setup([{ side: 'A', card: praetorGuardZealot, models: 2 }, { side: 'B', card: marine, models: 2 }])
    const uid = 'A-' + praetorGuardZealot.id
    g = put(put(g, uid, 15, 24), 'B-Marine', 15, 10)
    const o = opt(g, uid, 'Leg Enhancements')
    expect(o[0].freeMove).toBe(2)
    expect(o[0].place).toBeUndefined()
  })

  it('공성 삼각 측량·태양석/위상 갑충탄·초소형 공장 (리버)', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1, upgrades: [up(reaver, 'Solarite Scarab')] }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 4)  // 갑충탄 50mm: 소환 이동만으로 해병 바로 앞까지 가지 않게 멀리 둔다
    expect(has(reaver, 'Phasing Scarab')).toBe(true)
    const sol = opt(g, 'A-Reaver', 'Solarite Scarab')
    expect(sol).toHaveLength(1)
    g = { ...applyActive(g, sol[0]), phase: 'assault' }
    const sc0 = g.units.find((u) => u.card.id === 'Solarite Scarab' && u.onField)!
    expect(sc0).toBeTruthy()
    // 소환 직후 이동으로 이미 해병에 붙었다: 측량으로 옮길 여지가 있게 뒤로 둔다
    g = put(g, sc0.uid, 12, 20)
    // 새 단계: 소환할 때 둔 활성화 마커는 단계가 바뀌면 걷힌다
    g = { ...g, units: g.units.map((u) => ({ ...u, activated: false })) }
    const sc = getUnit(g, sc0.uid)
    const before = sc.models[0]
    const tri = opt(g, 'A-Reaver', 'Siege Triangulation').find((x) => x.target === sc.uid)!
    // 사람은 갑충탄을 판에서 직접 5″까지 옮긴다 (사용자 2026-12-19)
    expect(tri.freeMove).toBe(5)
    expect(tri.moveUnit).toBe(sc.uid)
    const after = getUnit(applyActive(g, tri), sc.uid).models[0]
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThanOrEqual(5 + 1e-6)
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeGreaterThan(0)
    // 초소형 공장은 일반 갑충탄만 다시 쓰게 한다: 태양석 갑충탄만 쓴 판에서는 쓸 일이 없다 (커뮤니티 제보 2026-12-22)
    g = { ...g, phase: 'movement' }
    expect(opt(g, 'A-Reaver', 'Microfactory')).toHaveLength(0)
  })

  it('초소형 공장은 일반 갑충탄만 다시 쓰게 한다 (태양석·위상 갑충탄은 아님, 커뮤니티 제보 2026-12-22)', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1, upgrades: [up(reaver, 'Solarite Scarab'), up(reaver, 'Phasing Scarab')] }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 14)
    // 태양석 갑충탄만 쓴 판: 초소형 공장을 쓸 일이 없다
    g = updateUnit(g, 'A-Reaver', { gameUsed: ['Solarite Scarab'] })
    expect(opt(g, 'A-Reaver', 'Microfactory')).toHaveLength(0)
    // 셋 다 쓴 판: 초소형 공장 뒤에는 일반 갑충탄만 다시
    g = updateUnit(g, 'A-Reaver', { gameUsed: ['Scarab', 'Solarite Scarab', 'Phasing Scarab'] })
    g = applyActive(g, opt(g, 'A-Reaver', 'Microfactory')[0])
    expect(opt(g, 'A-Reaver', 'Scarab').length).toBeGreaterThan(0)
    expect(opt(g, 'A-Reaver', 'Solarite Scarab')).toHaveLength(0)
    expect(opt(g, 'A-Reaver', 'Phasing Scarab')).toHaveLength(0)
  })

  it('갑충탄: 공세 단계에 리버 활성화가 끝난 직후 활성화해 돌격할 수 있고, 그 전에는 기다리는 이유가 있다 (커뮤니티 제보 2026-12-23)', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 12)
    g = applyActive(g, opt(g, 'A-Reaver', 'Scarab')[0])
    const sc = g.units.find((u) => u.card.id === scarab.id)!.uid
    g = { ...g, phase: 'assault', turn: 'A', passed: [], units: g.units.map((u) => ({ ...u, activated: false })) }
    expect(eligibleUnits(g, 'A').map((u) => u.uid)).toEqual(['A-Reaver'])
    expect(waitingParent(g, getUnit(g, sc))?.uid).toBe('A-Reaver')
    g = finishActivation(g, 'A-Reaver')
    expect(g.forcedNext?.uid).toBe(sc)
    expect(eligibleUnits(g, 'A').map((u) => u.uid)).toEqual([sc])
    expect(waitingParent(g, getUnit(g, sc))).toBeNull()
    expect(chargeProblem(g, getUnit(g, sc), getUnit(g, 'B-Marine'))).toBeNull()
  })

  it('수송선 (리버): 예비 병력에서 적 10″ 밖에 표지, 게임당 1회', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1, upgrades: [up(reaver, 'Shuttle')] }, { side: 'B', card: marine, models: 3 }], {}, [{ n: 5, x: 15, y: 25 }])
    g = put(g, 'B-Marine', 15, 5)
    const o = opt(g, 'A-Reaver', 'Shuttle')
    expect(o).toHaveLength(1)
    g = applyActive(g, o[0])
    const tk = (g.tokens ?? []).find((t) => t.kind === 'shuttle')!
    expect(Math.hypot(tk.x - 15, tk.y - 5)).toBeGreaterThan(10)
    expect(opt(g, 'A-Reaver', 'Shuttle')).toHaveLength(0)
  })

  it('근접 폭발·폭발 돌격 (갑충탄): 적 지상 유닛이 2″ 안에서 활성화를 마치면 근접 공격 후 제거', () => {
    expect(has(scarab, 'Explosive Charge')).toBe(true)
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 14)
    g = applyActive(g, opt(g, 'A-Reaver', 'Scarab')[0])
    const sc = g.units.find((u) => u.card.id === scarab.id)!
    g = touch(g, sc.uid, 'B-Marine')
    g = { ...g, phase: 'assault' }
    const o = reactionOptions(g, 'A', { kind: 'activationEnded', unit: 'B-Marine' } as never).find((x) => x.ability.id === 'Proximity Detonation')
    expect(o?.effect.explode).toEqual({ unit: sc.uid, target: 'B-Marine' })
  })

  it('고체 역장 투사기·역장 방벽·염력 밀치기: 역장 토큰, 방벽 둘, 방벽을 6″ 안으로', () => {
    let g = setup([{ side: 'A', card: sentry, models: 1, upgrades: [up(sentry, 'Solid-Field Projectors')] }, { side: 'A', card: tassadar, models: 1 }, { side: 'B', card: zealot, models: 3 }])
    g = put(put(put(g, 'A-Sentry', 10, 24), 'A-Tassadar', 20, 24), 'B-Zealot', 20, 13)
    expect(opt(g, 'A-Sentry', 'Solid-Field Projectors')).toHaveLength(1)
    const fw = opt(g, 'A-Tassadar', 'Force Wall')
    expect(fw).toHaveLength(1)
    g = applyActive(g, fw[0])
    const walls = (g.tokens ?? []).filter((t) => t.kind === 'forceField' && t.wall)
    expect(walls).toHaveLength(2)
    g = { ...g, phase: 'assault' }
    const push = opt(g, 'A-Tassadar', 'Telekinetic Push')
    // 방벽이 있으면 늘 쓸 수 있다 (사람은 가운데를 고른다: 2″ 옮기면 되고, 10″ 옮기면 안 된다)
    expect(push).toHaveLength(1)
    const pk = push[0].pick!
    const c0 = { x: (walls[0].x + walls[1].x) / 2, y: (walls[0].y + walls[1].y) / 2 }
    const clear = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ x: c0.x + Math.cos((k * Math.PI) / 4) * 2, y: c0.y + Math.sin((k * Math.PI) / 4) * 2 })).find((p) => !pickProblem(g, 'A', pk, p))
    expect(clear).toBeDefined()
    const moved = pk.apply(g, clear!).tokens!.filter((t) => t.kind === 'forceField' && t.wall)
    expect(Math.hypot(moved[0].x - walls[0].x, moved[0].y - walls[0].y)).toBeCloseTo(2, 5)
    expect(pickProblem(g, 'A', pk, { x: c0.x, y: c0.y - 10 })).not.toBeNull()
    if (push.length) {
      const g2 = applyActive(g, push[0])
      const w2 = (g2.tokens ?? []).filter((t) => t.kind === 'forceField' && t.wall)
      expect(w2).toHaveLength(2)
      for (const t of w2) expect(Math.min(...walls.map((w) => Math.hypot(w.x - t.x, w.y - t.y)))).toBeLessThanOrEqual(6 + 1e-6)
    }
  })

  it('집행자의 의지 (태사다르): 적 둘에 표지 (이동 단계)', () => {
    let g = setup([{ side: 'A', card: tassadar, models: 1 }, { side: 'B', card: zealot, models: 3 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(put(g, 'A-Tassadar', 15, 24), 'B-Zealot', 10, 10), 'B-Marine', 20, 10)
    const ex = opt(g, 'A-Tassadar', "Executor's Will")
    // 적 둘을 고른다: 적이 둘이면 쌍 하나
    expect(ex).toHaveLength(1)
    g = applyActive(g, ex[0])
    expect(g.units.filter((u) => u.flags?.includes('Executor:A'))).toHaveLength(2)
  })

  it('칼라로 맺어진 (황혼 기사): 8″ 안 다른 아군 인구수가 줄면 소모한 비고유 전술 카드 하나 준비', () => {
    let g = setup([{ side: 'A', card: twilightTemplar, models: 1 }, { side: 'A', card: zealot, models: 3 }, { side: 'B', card: marine, models: 3 }], { A: [khalai] })
    const tt = 'A-' + twilightTemplar.id
    g = put(put(put(g, tt, 15, 24), 'A-Zealot', 15, 20), 'B-Marine', 15, 5)
    g = { ...g, cards: { ...g.cards!, A: g.cards!.A.map((c) => ({ ...c, ready: false })) } }
    const o = reactionOptions(g, 'A', { kind: 'supplyReduced', unit: 'A-Zealot' } as never).find((x) => x.ability.id === 'Bound by the Khala')
    expect(o?.effect.readyCard).toBe(true)
  })

  it('차원 이동·사이오닉 돌풍 (황혼 기사): 배치(6), 10″ 안·시야 안에 폭풍 토큰', () => {
    let g = setup([{ side: 'A', card: twilightTemplar, models: 1 }, { side: 'B', card: marine, models: 3 }])
    const tt = 'A-' + twilightTemplar.id
    g = put(put(g, tt, 15, 22), 'B-Marine', 15, 14)
    expect(opt(g, tt, 'Warp-In')[0].place?.range).toBe(6)
    const gale = opt(g, tt, 'Psionic Gale')
    expect(gale.length).toBeGreaterThan(0)
    expect(gale[0].pick?.near?.within).toBe(10)
  })

  it('그림자와 하나 (제라툴): 행동을 마치면 은신', () => {
    expect(has(zeratul, 'One with the Shadows')).toBe(true)
    let g = setup([{ side: 'A', card: zeratul, models: 1 }, { side: 'B', card: marine, models: 1 }])
    g = afterAction(put(g, 'A-Zeratul', 15, 20), 'A-Zeratul')
    expect(getUnit(g, 'A-Zeratul').statuses).toContain('HIDDEN')
  })

  it('대규모 소환 (다엘라암): 표지 6″ 안 아군 프로토스 모두 예비 병력으로 (어디든 놓을 수 있다)', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'A', card: stalker, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [daelaamCard] })
    g = put(put(put(g, 'A-Zealot', 15, 24), 'A-Stalker', 15, 10), 'B-Marine', 2, 2)
    const o = opt(g, 'A-Zealot', 'Mass Recall')
    expect(o).toHaveLength(1)
    g = o[0].pick!.apply(g, { x: 15, y: 21 })
    expect(getUnit(g, 'A-Zealot').onField).toBe(false)
    expect(getUnit(g, 'A-Stalker').onField).toBe(true)
  })

  it('수정탑 소환·전진 수정탑: 아군 수정탑이 없으면 적 10″ 밖 지면에', () => {
    for (const [card, id, unit] of [[khalai, 'Pylon Warp-In', 'Pylon'], [taldarim, 'Proxy Pylon', "Tal'darim Pylon"]] as const) {
      let g = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [card] })
      g = put(put(g, 'A-Zealot', 15, 25), 'B-Marine', 15, 3)
      g = applyActive(g, opt(g, 'A-Zealot', id)[0])
      const p = g.units.find((u) => u.card.id === unit && u.onField)!
      expect(Math.hypot(p.models[0].x - 15, p.models[0].y - 3)).toBeGreaterThan(10)
      expect(opt(g, 'A-Zealot', id)).toHaveLength(0)
    }
  })

  it('전진 수정탑·수정탑 소환: 놓은 라운드에는 구조물 말고 특수 능력을 못 쓴다 (경계 사격·혈석 구조물·차원로), 다음 라운드부터 쓴다', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [taldarim, PAY, PAY] })
    g = put(put(g, 'A-Zealot', 15, 25), 'B-Marine', 15, 3)
    g = applyActive(g, opt(g, 'A-Zealot', 'Proxy Pylon')[0])
    const pylon = g.units.find((u) => u.card.id === "Tal'darim Pylon" && u.onField)!
    const p = pylon.models[0]
    g = { ...put(g, 'B-Marine', p.x, p.y + 6), phase: 'assault' }
    const trig = { kind: 'activationEnded', unit: 'B-Marine' } as const
    const ow = (x: Game) => reactionOptions(x, 'A', trig).filter((o) => o.ability.id === 'Overwatch')
    expect(ow(g)).toHaveLength(0)
    expect(hazardsFor(g, getUnit(g, 'B-Marine')).some((h) => h.source?.uid === pylon.uid)).toBe(false)
    expect(gateLeft(getUnit(g, pylon.uid))).toBe(0)
    expect(isStructure(getUnit(g, pylon.uid))).toBe(true)
    // 다음 라운드 (라운드 끝에 표시가 지워진다)
    const next = updateUnit(g, pylon.uid, { flags: [] })
    expect(ow(next).length).toBeGreaterThan(0)
    expect(gateLeft(getUnit(next, pylon.uid))).toBeGreaterThan(0)
  })

  it('카사르 데 템플라리: 이미 활성화한 다른 생체 아군이 한 번 더 행동, 그 뒤 비살상 피해(3)', () => {
    let g = setup([{ side: 'A', card: zealot, models: 3 }, { side: 'A', card: stalker, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [templarCaste] })
    g = { ...put(put(put(g, 'A-Zealot', 10, 24), 'A-Stalker', 20, 24), 'B-Marine', 2, 2), phase: 'assault' }
    g = updateUnit(g, 'A-Zealot', { activated: true })
    // AI: 한 번 더 행동해도 칠·쏠 적이 없는 아군에게는 쓰지 않는다 (카드·행동·피해(3)만 버림, 2026-12-26)
    expect(opt(g, 'A-Stalker', 'Khassar de Templari')).toHaveLength(0)
    g = put(g, 'B-Marine', 10, 16)
    const o = opt(g, 'A-Stalker', 'Khassar de Templari')
    expect(o[0].target).toBe('A-Zealot')
    expect(o[0].ends).toBe(true)
    g = applyActive(g, o[0])
    expect(g.forcedNext).toEqual({ uid: 'A-Zealot', nonLethal: 3 })
  })

  it('상승의 사슬 (탈다림): 잃은 인구수 4+ 첫 무기 정밀(1), 6+ 치명타(1)', () => {
    expect(cardHas(taldarim, 'Chain of Ascension')).toBe(true)
    expect(cardHas(taldarim, '4 or more') && cardHas(taldarim, '6 or more')).toBe(true)
    const victims: UnitSetup[] = [zealot, stalker, immortal, highTemplar, slayer].map((card) => ({ side: 'A' as const, card, models: card.squad[card.squad.length - 1].modelMax }))
    let g = setup([{ side: 'A', card: adept, models: 2 }, ...victims, { side: 'B', card: marine, models: 1 }], { A: [taldarim] })
    expect(chainOfAscension(g, getUnit(g, 'A-Adept'))).toHaveLength(0)
    const kill = (x: Game, uid: string) => updateUnit(x, uid, { maxModels: getUnit(x, uid).models.length, models: [] })
    let saw4 = false
    let saw6 = false
    for (const v of victims) {
      g = kill(g, 'A-' + v.card.id)
      const lost = lostSupply(g, 'A')
      const k = chainOfAscension(g, getUnit(g, 'A-Adept')).map((x) => x.name)
      expect(k.includes('PRECISION')).toBe(lost >= 4)
      expect(k.includes('CRITICAL HIT')).toBe(lost >= 6)
      saw4 ||= lost >= 4
      saw6 ||= lost >= 6
    }
    expect(saw4 && saw6).toBe(true)
  })


  it('지상 무기·고대의 자부심·빠른 일격·광신적 돌진: 첫 원거리 치명타(1), 첫 무기 반응 불가, 첫 근접 정밀(2), 속도(2)', () => {
    let g = setup([{ side: 'A', card: stalker, models: 2 }, { side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 2 }], { A: [forge, nexus, gateChronoboosted, gateway] })
    g = { ...put(put(put(g, 'A-Stalker', 10, 24), 'A-Zealot', 20, 24), 'B-Marine', 15, 12), phase: 'assault' }
    g = applyActive(g, opt(g, 'A-Stalker', 'Ground Weapons')[0])
    expect(kws(g, 'A-Stalker', 'B-Marine', ranged(stalker))).toContain('CRITICAL HIT(1)')
    g = applyActive(g, opt(g, 'A-Stalker', 'Ancient Pride')[0])
    expect(kws(g, 'A-Stalker', 'B-Marine', ranged(stalker))).toContain('INSTANT')
    g = { ...g, phase: 'movement' }
    const before = getUnit(g, 'A-Zealot')
    g = applyActive(g, opt(g, 'A-Zealot', 'Zealous Charge')[0])
    expect(getUnit(g, 'A-Zealot').mods?.some((m) => m.stat === 'spd' && m.x === 2)).toBe(true)
    void before
    g = { ...g, phase: 'combat' }
    g = touch(g, 'B-Marine', 'A-Zealot')
    g = applyActive(g, opt(g, 'A-Zealot', 'Quick Strikes')[0])
    expect(kws(g, 'A-Zealot', 'B-Marine', melee(zealot))).toContain('PRECISION(2)')
  })

  it('전략적 귀환·개인 수송: 교전 안 한 지상 유닛을 예비 병력으로', () => {
    let g = setup([{ side: 'A', card: stalker, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [nexus, voidSeeker] })
    g = put(put(g, 'A-Stalker', 15, 24), 'B-Marine', 2, 2)
    const r = opt(g, 'A-Stalker', 'Strategic Recall')
    expect(r[0].ends).toBe(true)
    expect(getUnit(applyActive(g, r[0]), 'A-Stalker').onField).toBe(false)
    const pt = applyActive(g, opt(g, 'A-Stalker', 'Personal Transport')[0])
    expect(getUnit(pt, 'A-Stalker').onField).toBe(false)
    // 그다음 전개 행동: 같은 활성화에서 전개할 수 있다
    // 그다음 전개 행동은 꼭 해야 한다: 같은 활성화에서 전개 말고 다른 선택지가 없다
    const plans = aiOptions(pt, 'A', 'A-Stalker').map((o) => o.plan.kind)
    expect(plans.length).toBeGreaterThan(0)
    expect(plans.every((k) => k === 'deploy')).toBe(true)
    // 전개하면 표시가 사라진다
    const dep = aiOptions(pt, 'A', 'A-Stalker')[0].plan as { models: Model[] }
    expect(getUnit(afterDeploy(placeUnit(pt, 'A-Stalker', dep.models), 'A-Stalker', { kind: 'edge' }), 'A-Stalker').flags ?? []).not.toContain('transport')
  })

  it('감시 (관측선): 표지 6″ 안 적은 은신을 잃는다', () => {
    let g = setup([{ side: 'A', card: stalker, models: 2 }, { side: 'B', card: marine, models: 2 }], { A: [observer] })
    g = put(put(g, 'A-Stalker', 15, 24), 'B-Marine', 15, 10)
    g = updateUnit(g, 'B-Marine', { statuses: withStatus(getUnit(g, 'B-Marine'), 'HIDDEN', true) })
    g = applyActive(g, opt(g, 'A-Stalker', 'Surveillance')[0])
    expect(isHidden(g, getUnit(g, 'B-Marine'))).toBe(false)
  })

  it('광자 과충전: 자기 진입 경계가 아닌 곳으로 들어온 적에 명중 3(1)', () => {
    let g = setup([{ side: 'A', card: stalker, models: 2 }, { side: 'B', card: marine, models: 2 }], { A: [overchargedNexus] })
    g = put(put(g, 'A-Stalker', 15, 24), 'B-Marine', 15, 10)
    // 활성화를 마칠 때가 아니라 들어온 즉시 (commands.ts deploy가 offEdge 전개 직후 'entered'로 묻는다)
    g = updateUnit(g, 'B-Marine', { flags: ['offEdge'] })
    expect(reactionOptions(g, 'A', { kind: 'activationEnded', unit: 'B-Marine' }).some((o) => o.ability.id === 'Photon Overcharge')).toBe(false)
    const o = reactionOptions(g, 'A', { kind: 'entered', unit: 'B-Marine' }).find((x) => x.ability.id === 'Photon Overcharge')
    expect(o?.effect.hits).toEqual({ unit: 'B-Marine', n: 3, dmg: 1 })
    // 라운드 종료 시 표지로 들어온 유닛도 (들어온 즉시)
    const g2 = { ...updateUnit(g, 'B-Marine', { flags: [] }), phase: 'vp' as const }
    expect(reactionOptions(g2, 'A', { kind: 'entered', unit: 'B-Marine' }).some((x) => x.ability.id === 'Photon Overcharge')).toBe(true)
  })

  it('로봇공학의 대가: 기계 유닛 치유(2)', () => {
    let g = setup([{ side: 'A', card: immortal, models: 1 }, { side: 'B', card: marine, models: 1 }], { A: [roboticsSupportBay] })
    g = updateUnit(put(put(g, 'A-Immortal', 15, 24), 'B-Marine', 2, 2), 'A-Immortal', { damage: 3 })
    g = applyActive(g, opt(g, 'A-Immortal', 'Master of Robotics')[0])
    expect(getUnit(g, 'A-Immortal').damage).toBe(1)
  })

  it('선조의 지혜 (기사단 기록 보관소): 지원 유닛의 PE 능력 비용 -1, 라운드에 한 번', () => {
    expect(cardHas(templarArchives, 'Ancestral Wisdom')).toBe(true)
    let g = setup([{ side: 'A', card: highTemplar, models: 1 }, { side: 'A', card: zealot, models: 1 }], { A: [templarArchives] })
    const d = cardDiscount(g, getUnit(g, 'A-High Templar'))
    expect(d).toBeTruthy()
    g = d!.apply(g)
    expect(cardDiscount(g, getUnit(g, 'A-High Templar'))).toBeNull()
    expect(cardDiscount(g, getUnit(g, 'A-Zealot'))).toBeNull()
  })

  it('아나크 순 (공허 추적자): 다른 행동을 할 때까지 은신', () => {
    let g = setup([{ side: 'A', card: stalker, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [voidSeeker] })
    expect(cardHas(voidSeeker, "Anakh Su'n") || stalker.abilities.some((a) => a.id === "Anakh Su'n")).toBe(true)
    g = put(put(g, 'A-Stalker', 15, 24), 'B-Marine', 2, 2)
    const o = activeOptions(g, 'A-Stalker').filter((x) => x.ability.id === "Anakh Su'n")
    if (o.length) expect(getUnit(applyActive(g, o[0]), 'A-Stalker').statuses).toContain('HIDDEN')
  })

  it('차원 전송 (차원 관문): 지상 유닛 옆 경계 전개, 다른 지상 아군이 이미 전개했으면 불가', () => {
    let g = setup([{ side: 'A', card: stalker, models: 2 }, { side: 'A', card: zealot, models: 2 }], { A: [warpGate] })
    expect(flankCards(g, getUnit(g, 'A-Stalker')).map((c) => c.id)).toContain('Warp In')
    g = updateUnit(g, 'A-Zealot', { flags: ['deployed'] })
    expect(flankCards(g, getUnit(g, 'A-Stalker'))).toHaveLength(0)
  })

  it('위상 변환·차원 관문 (차원 분광기): 배치(3), 적 10″ 밖 표지', () => {
    let g = setup([{ side: 'A', card: stalker, models: 2 }, { side: 'A', card: zealot, models: 2 }, { side: 'B', card: marine, models: 1 }], { A: [warpPrism] })
    g = put(put(g, 'A-Stalker', 15, 24), 'B-Marine', 15, 5)
    expect(opt(g, 'A-Stalker', 'Phase')[0].place?.range).toBe(3)
    g = applyActive(g, opt(g, 'A-Stalker', 'Warp Conduit')[0])
    const tk = (g.tokens ?? []).find((t) => t.kind === 'dropPoint')!
    expect(Math.hypot(tk.x - 15, tk.y - 5)).toBeGreaterThan(10)
  })

  it('위상 (차원 분광기, 11장 PLACE): 대표 모형을 놓은 뒤 나머지 모형은 대형 안 원하는 자리로 다시 놓는다', async () => {
    const { placeTo, placeModelAt } = await import('./abilities')
    const { checkPlacement, withinCohesion } = await import('./geometry')
    let g = setup([{ side: 'A', card: zealot, models: 4 }, { side: 'B', card: marine, models: 1 }], { A: [warpPrism] })
    g = put(put(g, 'A-Zealot', 15, 24), 'B-Marine', 15, 5)
    const staged = placeTo(g, 'A-Zealot', 18, 24, 3)!
    expect(staged).toHaveLength(4)
    const lead = staged[0]
    // 대표 모형 오른쪽 빈자리로 둘째 모형을 옮긴다
    const moved = placeModelAt(g, 'A-Zealot', staged, 1, lead.x + 2, lead.y)!
    expect(moved[0]).toEqual(lead)
    expect(Math.hypot(moved[1].x - (lead.x + 2), moved[1].y - lead.y)).toBeLessThan(0.3)
    // 다른 모형과 겹치는 자리를 누르면 가장 가까운 빈자리로
    const snap = placeModelAt(g, 'A-Zealot', staged, 3, lead.x, lead.y - 2)!
    expect(checkPlacement(g, getUnit(g, 'A-Zealot'), snap).ok).toBe(true)
    // 멀리 눌러도 대형 거리 끝으로 당겨진다
    const far = placeModelAt(g, 'A-Zealot', staged, 2, lead.x, lead.y + 20)!
    const u = getUnit(g, 'A-Zealot')
    expect(withinCohesion(u, lead, far[2])).toBe(true)
    expect(far[2].y).toBeGreaterThan(lead.y)
    expect(checkPlacement(g, u, far).ok).toBe(true)
    // 대표 모형은 이 단계에서 옮기지 않는다
    expect(placeModelAt(g, 'A-Zealot', staged, 0, 1, 1)).toBeNull()
  })
})

describe('같은 이름 키워드 (10.1, FAQ: 큰 쪽만)', () => {
  it('지속 능력 키워드가 카드로 받은 더 높은 키워드를 덮어쓰지 않는다', async () => {
    const { protossWeapon } = await import('./protoss')
    const w = { kind: 'weapon', id: 'Glaive Cannon', stat: { rng: 12, keyword: [{ name: 'ANTI-EVADE', suffix: '(3)' }] } } as never as Parameters<typeof protossWeapon>[3]
    const att = { card: { abilities: [{ kind: 'rule', id: 'Guidance' }] } } as never
    const s = protossWeapon({ tokens: [], config: { markers: [] }, units: [] } as never, att, null, w, w.stat, () => {})
    expect(s.keyword.find((k) => k.name === 'ANTI-EVADE')?.suffix).toBe('(3)')
  })
})

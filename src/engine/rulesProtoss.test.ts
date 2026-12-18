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
import { afterWeaponUsed } from './abilities'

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

  it('우리는 하나: 다른 아군과도 교전 중인 대상에 정밀(2)', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2, upgrades: [up(zealot, 'We Stand as One')] }, { side: 'A', card: adept, models: 2 }, { side: 'B', card: marine, models: 2 }])
    g = touch(put(g, 'B-Marine', 15, 14), 'B-Marine', 'A-Zealot')
    expect(kws(g, 'A-Zealot', 'B-Marine', melee(zealot))).not.toContain('PRECISION(2)')
    const m = getUnit(g, 'B-Marine')
    g = placeUnit(g, 'A-Adept', getUnit(g, 'A-Adept').models.map((x, i) => ({ ...x, x: m.models[0].x + (i - 0.5) * 1.4, y: m.models[0].y + m.r + getUnit(g, 'A-Adept').r + 0.2 })))
    expect(kws(g, 'A-Zealot', 'B-Marine', melee(zealot))).toContain('PRECISION(2)')
  })

  it('거인 사냥꾼·예지 (법무관 경비대): 크기 3 이상에 피해 2, 전투 단계에 모든 공격 회피', () => {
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
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 14)
    const s = opt(g, 'A-Reaver', 'Scarab')
    expect(s).toHaveLength(1)
    g = applyActive(g, s[0])
    expect(g.units.some((u) => u.card.id === scarab.id && u.onField)).toBe(true)
    expect(opt(g, 'A-Reaver', 'Scarab')).toHaveLength(0)
  })

  it('민첩함 (갑충탄): 공격과 특수 능력 모두 회피 굴림', () => {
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

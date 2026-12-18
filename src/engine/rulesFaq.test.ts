/**
 * FAQ 대조: 앱에 있는 FAQ 문답(src/data/faq.ts)마다 엔진도 그렇게 하는지 본다. 테스트 이름 앞의 id가 FAQ 항목.
 */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { marauder } from '../data/terran/units/marauder'
import { academy } from '../data/terran/tactical/academy'
import { zealot } from '../data/protoss/units/zealot'
import { stalker } from '../data/protoss/units/stalker'
import { immortal } from '../data/protoss/units/immortal'
import { pylon } from '../data/protoss/units/pylon'
import { sentry } from '../data/protoss/units/sentry'
import { zergling } from '../data/zerg/units/zergling'
import { omegaWorm } from '../data/zerg/units/omegaWorm'
import { overchargedNexus } from '../data/protoss/tactical/overchargedNexus'
import { acceleratingCreep } from '../data/zerg/tactical/acceleratingCreep'
import { MISSION_CARDS } from '../data/scenario'
import { roach } from '../data/zerg/units/roach'
import { raptorZergling } from '../data/zerg/units/raptorZergling'
import { adept } from '../data/protoss/units/adept'
import { marauder as marauderCard } from '../data/terran/units/marauder'
import {
  activeOptions,
  afterDeploy,
  applyActive,
  cardDiscount,
  chooseCards,
  formation,
  getUnit,
  newGame,
  updateUnit,
  nonLethal,
  placeUnit,
  reactionOptions,
  speedOf,
  type Game,
  type GameConfig,
  type UnitSetup,
} from '.'
import { modelBlockers } from './terrain'
import { resolveTunnels } from './zerg'
import { summonUnit } from './abilities'
import { checkDeploy, currentSupply, eligibleUnits } from './game'
import { pileInMovable } from './geometry'
import { applyReaction } from './reactions'
import { applyDirectDamage, applyAttack, resolveSpillover, rollAttack } from './attack'
import { addMod } from './abilities'
import { cardImpactBonus } from './cards'
import { impactBonus } from './zerg'
import { seeded } from './rng'
import { malignantCreep } from '../data/zerg/tactical/malignantCreep'
import type { AttackRoll } from './types'
import type { Terrain } from './terrain'
import type { WeaponProfile } from '../types'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = (n: number) => ({ id: `pay${n}`, resource: n, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } }) as never
function setup(units: UnitSetup[], cards: Parameters<typeof newGame>[2] = {}): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: 'Protoss' }, B: { name: 'B', race: 'Terran' } },
  }
  return { ...newGame(config, units, { A: [...(cards.A ?? []), PAY(1), PAY(2)], B: [...(cards.B ?? []), PAY(1), PAY(2)] }), phase: 'movement', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const opt = (g: Game, uid: string, id: string) => activeOptions(g, uid).filter((o) => o.ability.id === id)

describe('FAQ: 유닛·보호막', () => {
  it('units-2: 보호막은 피해가 보호막 수치를 넘을 때 꺼진다 (같으면 유지)', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }])
    g = put(g, 'A-Zealot', 15, 20)
    expect(getUnit(applyDirectDamage(g, 'A-Zealot', 3).game, 'A-Zealot').shielded).toBe(true)
    expect(getUnit(applyDirectDamage(g, 'A-Zealot', 4).game, 'A-Zealot').shielded).toBe(false)
  })

  it('units-3: 비살상 피해도 보호막 수치를 넘으면 보호막을 끈다', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }])
    g = put(g, 'A-Zealot', 15, 20)
    expect(getUnit(nonLethal(g, 'A-Zealot', 3), 'A-Zealot').shielded).toBe(true)
    expect(getUnit(nonLethal(g, 'A-Zealot', 4), 'A-Zealot').shielded).toBe(false)
  })
})

describe('FAQ: 전개', () => {
  it('deployment-3: 오메가 벌레·수정탑 베이스는 아군 진입 경계라 광자 과충전에 걸리지 않는다', () => {
    let g = setup([{ side: 'B', card: zergling, models: 2 }, { side: 'B', card: omegaWorm, models: 1 }, { side: 'A', card: stalker, models: 2 }], { A: [overchargedNexus] })
    g = put(put(g, 'B-Omega Worm', 15, 6), 'A-Stalker', 15, 26)
    const z = formation(getUnit(g, 'B-Zergling'), 15, 9, g.config.board)
    g = afterDeploy(placeUnit(g, 'B-Zergling', z), 'B-Zergling', { kind: 'gate', via: 'B-Omega Worm' })
    expect(reactionOptions(g, 'A', { kind: 'activationEnded', unit: 'B-Zergling' }).some((o) => o.ability.id === 'Photon Overcharge')).toBe(false)
  })

  it('deployment-4: 수정탑으로 전개하면 활성화가 바로 끝난다 (행동 뒤 능력 없음)', () => {
    let g = setup([{ side: 'A', card: pylon, models: 1 }, { side: 'A', card: stalker, models: 2 }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Pylon', 15, 20), 'B-Marine', 2, 2)
    g = afterDeploy(placeUnit(g, 'A-Stalker', formation(getUnit(g, 'A-Stalker'), 15, 17, g.config.board)), 'A-Stalker', { kind: 'gate', via: 'A-Pylon' })
    expect(activeOptions(g, 'A-Stalker', true)).toHaveLength(0)
  })

  it('deployment-7: 예비 병력에서는 능력을 못 쓴다 (전투 자극제)', () => {
    const g = setup([{ side: 'B', card: marine, models: 3 }])
    expect(activeOptions({ ...g, turn: 'B' }, 'B-Marine').filter((o) => o.ability.id === 'Stimpack')).toHaveLength(0)
  })

  it('deployment-9: 전개 거리는 기본 속도 (예비 병력은 점막 위가 아니다)', () => {
    const g = setup([{ side: 'A', card: zergling, models: 2 }], { A: [acceleratingCreep] })
    const z = getUnit(g, 'A-Zergling')
    expect(speedOf(z, g)).toBe(z.card.stat.spd!.move)
  })
})

describe('FAQ: 능력·자원', () => {
  it('abilities-1: 남는 자원은 사라진다 (1 CP에 2 CP 카드를 내면 1은 버림)', () => {
    const g = setup([{ side: 'B', card: marine, models: 3 }])
    const only2 = { ...g, cards: { ...g.cards!, B: g.cards!.B.filter((c) => c.card.resource === 2) } }
    const pick = chooseCards(only2, 'B', 1)!
    expect(pick).toHaveLength(1)
    expect(pick[0].card.resource).toBe(2)
  })

  it('abilities-4: 이름 있는 발동형 능력은 유닛당 라운드에 한 번', () => {
    let g = setup([{ side: 'B', card: marine, models: 3, upgrades: [] }, { side: 'A', card: zealot, models: 2 }])
    g = { ...put(put(g, 'B-Marine', 15, 10), 'A-Zealot', 15, 20), phase: 'movement', turn: 'B' }
    const s = opt(g, 'B-Marine', 'Stimpack')
    expect(s).toHaveLength(1)
    g = applyActive(g, s[0])
    expect(opt(g, 'B-Marine', 'Stimpack')).toHaveLength(0)
  })

  it('abilities-12: 배치(PLACE)로 역장 위에 놓아도 역장은 그대로 (크기 3 유닛)', () => {
    let g = setup([{ side: 'A', card: immortal, models: 1 }])
    g = put(g, 'A-Immortal', 15, 24)
    g = { ...g, tokens: [{ kind: 'forceField', side: 'B', x: 15, y: 20, owner: 'x' }] }
    const lead = getUnit(g, 'A-Immortal').models[0]
    const placed = placeUnit(g, 'A-Immortal', [{ ...lead, x: 15, y: 17 }], 'place')
    expect((placed.tokens ?? []).some((t) => t.kind === 'forceField')).toBe(true)
  })

  it('abilities-15: 소모된 전술 카드의 능력은 쓸 수 없다 (고급 훈련 과정)', () => {
    let g = setup([{ side: 'B', card: marine, models: 1 }], { B: [academy] })
    g = { ...g, cards: { ...g.cards!, B: g.cards!.B.map((c) => (c.card.id === academy.id ? { ...c, ready: false } : c)) } }
    expect(cardDiscount(g, getUnit(g, 'B-Marine'))).toBeNull()
  })
})

describe('FAQ: 키워드', () => {
  it('keywords-2: 배치(PLACE)로 끝나도 점막 종양을 치우지 않는다', () => {
    let g = setup([{ side: 'A', card: marauder, models: 1 }, { side: 'B', card: zergling, models: 1 }], { B: [acceleratingCreep] })
    g = put(g, 'A-Marauder', 15, 24)
    g = { ...g, tokens: [{ kind: 'creepTumor', side: 'B', x: 15, y: 18 }] }
    const lead = getUnit(g, 'A-Marauder').models[0]
    const placed = placeUnit(g, 'A-Marauder', [{ ...lead, x: 15, y: 19.2 }], 'place')
    expect((placed.tokens ?? []).some((t) => t.kind === 'creepTumor')).toBe(true)
    const moved = placeUnit(g, 'A-Marauder', [{ ...lead, x: 15, y: 19.2 }])
    expect((moved.tokens ?? []).some((t) => t.kind === 'creepTumor')).toBe(false)
  })
})

const rifle = marine.abilities.find((a) => a.kind === 'weapon' && a.id === 'C-14 Rifle') as WeaponProfile
const withKw = (w: WeaponProfile, ...kw: { name: string; suffix?: string }[]): WeaponProfile => ({ ...w, stat: { ...w.stat, keyword: [...w.stat.keyword, ...kw] } })
/** 해병 9기(A, 아래) → 저글링 6기(B, 위). 오른쪽 저글링 3기는 크기 3 벽 뒤 */
function shootSetup(wall = true): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    terrain: wall ? [{ id: 'w', kind: 'wall', size: 3, poly: [{ x: 16.5, y: 13 }, { x: 23, y: 13 }, { x: 23, y: 14 }, { x: 16.5, y: 14 }] } as Terrain] : [],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: 'Terran' }, B: { name: 'B', race: 'Zerg' } },
  }
  let g = newGame(config, [{ side: 'A', card: marine, models: 9 }, { side: 'B', card: zergling, models: 6 }])
  g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 15, 22, g.config.board))
  const z = getUnit(g, 'B-Zergling')
  const xs = [9, 10.2, 11.4, 19, 20.2, 21.4]
  g = placeUnit(g, 'B-Zergling', z.models.map((m, i) => ({ ...m, x: xs[i], y: 11 })))
  return { ...g, phase: 'assault', turn: 'A' }
}

describe('FAQ: 공격', () => {
  it('attack-2: 수정치로 명중 수치는 6+보다 어려워지지 않는다', () => {
    let g = shootSetup(false)
    g = addMod(g, 'A-Marine', { stat: 'hit', x: 5, debuff: true, name: { ko: '시험', en: 'Test' } })
    expect(rollAttack(g, 'A-Marine', 'B-Zergling', rifle, 'ranged', seeded(1)).hitTarget).toBe(6)
  })

  it('attack-3 / 8.7.4 5단계: 보이는 모형만 제거하고, 다 제거하면 남은 피해는 버린다', () => {
    const g = shootSetup()
    const hidden = getUnit(g, 'B-Zergling').models.filter((m) => m.x > 18).map((m) => m.id)
    let most = 0
    for (let seed = 1; seed <= 30; seed++) {
      const r = rollAttack(g, 'A-Marine', 'B-Zergling', withKw(rifle, { name: 'CRITICAL HIT', suffix: '(9)' }), 'ranged', seeded(seed))
      expect(r.visible).toHaveLength(3)
      expect(r.removed).toBeLessThanOrEqual(3)
      const left = getUnit(applyAttack(g, r), 'B-Zergling').models.map((m) => m.id)
      for (const id of hidden) expect(left).toContain(id)
      most = Math.max(most, r.removed)
    }
    expect(most).toBe(3)
  })

  it('keywords-4 / INDIRECT FIRE: 일부라도 보이면 회피 없고 보이지 않는 모형도 제거, 전혀 안 보이면 회피', () => {
    const g = shootSetup()
    const indirect = withKw(rifle, { name: 'INDIRECT FIRE' })
    const r = rollAttack(g, 'A-Marine', 'B-Zergling', indirect, 'ranged', seeded(3))
    expect(r.visible).toBeUndefined()
    expect(r.evade).toBeNull()
    // 보이는 저글링이 없게 벽을 늘린다
    const hide = { ...g, config: { ...g.config, terrain: [{ id: 'w', kind: 'wall', size: 3, poly: [{ x: 6, y: 13 }, { x: 24, y: 13 }, { x: 24, y: 14 }, { x: 6, y: 14 }] } as Terrain] } }
    const r2 = rollAttack(hide, 'A-Marine', 'B-Zergling', indirect, 'ranged', seeded(3))
    expect(r2.indirectUnseen).toBe(true)
    if (r2.hits > 0 && r2.defDice.some((v) => v < r2.armTarget)) expect(r2.evade).not.toBeNull()
  })
})

describe('FAQ: 사상자', () => {
  it('8.7.5·attack-5: 여러 적과 교전 중이면 어느 적과의 교전도 끊지 않는 모형부터 제거한다', () => {
    let g = setup([{ side: 'B', card: marine, models: 3 }, { side: 'A', card: zealot, models: 1 }, { side: 'A', card: stalker, models: 1 }])
    const m = getUnit(g, 'B-Marine').models
    g = placeUnit(g, 'B-Marine', [{ ...m[0], x: 10, y: 15 }, { ...m[1], x: 13, y: 15 }, { ...m[2], x: 14.3, y: 15 }])
    const r = (u: string) => getUnit(g, u).base
    const touch = (x: number, y: number, uid: string, dx: number, dy: number) => {
      const d = Math.hypot(dx, dy)
      const gap = r('B-Marine').a + r(uid).a + 0.01
      return { x: x + (dx / d) * gap, y: y + (dy / d) * gap }
    }
    const z = getUnit(g, 'A-Zealot').models[0]
    g = placeUnit(g, 'A-Zealot', [{ ...z, ...touch(10, 15, 'A-Zealot', 0, -1) }])
    const st = getUnit(g, 'A-Stalker').models[0]
    // 추적자는 해병 1·2 둘 다와 베이스 접촉
    const gap = r('B-Marine').a + r('A-Stalker').a + 0.01
    g = placeUnit(g, 'A-Stalker', [{ ...st, x: 13.65, y: 15 + Math.sqrt(gap * gap - 0.65 * 0.65) }])
    const after = getUnit(applyDirectDamage(g, 'B-Marine', 2).game, 'B-Marine')
    expect(after.models).toHaveLength(2)
    expect(after.models.some((x) => x.id === m[0].id)).toBe(true)
  })
})

describe('FAQ: 키워드·수정치', () => {
  it('keywords-3: 정지 사격은 대상이 정지 상태일 때 타수를 더한다', () => {
    let g = shootSetup(false)
    const w = withKw(rifle, { name: 'LOCKED IN', suffix: '(2)' })
    const moving = rollAttack(g, 'A-Marine', 'B-Zergling', w, 'ranged', seeded(1))
    expect(moving.lockedIn).toBeUndefined()
    g = updateUnit(g, 'B-Zergling', { statuses: [...(getUnit(g, 'B-Zergling').statuses ?? []), 'STATIONARY'] } as never)
    g = updateUnit(g, 'A-Marine', { statuses: [] } as never)
    expect(rollAttack(g, 'A-Marine', 'B-Zergling', w, 'ranged', seeded(1)).lockedIn).toBeGreaterThan(0)
  })

  it('abilities-7 / 2.6.1: 이름이 달라도 같은 속도 강화 키워드는 가장 큰 값 하나만', () => {
    let g = shootSetup(false)
    const base = speedOf(getUnit(g, 'B-Zergling'), g)
    g = addMod(g, 'B-Zergling', { stat: 'spd', x: 2, debuff: false, name: { ko: '신경 재구성', en: 'Glial Reconstitution' } })
    g = addMod(g, 'B-Zergling', { stat: 'spd', x: 1, debuff: false, name: { ko: '야생 변이', en: 'Wild Mutation' } })
    expect(speedOf(getUnit(g, 'B-Zergling'), g)).toBe(base + 2)
    // 약화는 따로 센다
    g = addMod(g, 'B-Zergling', { stat: 'spd', x: 2, debuff: true, name: { ko: '충격탄', en: 'Concussive Shells' } })
    expect(speedOf(getUnit(g, 'B-Zergling'), g)).toBe(base)
  })

  it('abilities-6: 충격 명중 수정치는 출처가 다르면 +3까지 중첩된다', () => {
    let g = setup([{ side: 'B', card: zergling, models: 2 }], { B: [malignantCreep] })
    g = updateUnit(g, 'B-Zergling', { flags: ['Adrenal Overload', 'Extended Claws', 'creepCharge'] })
    const u = getUnit(g, 'B-Zergling')
    expect(impactBonus(u) + cardImpactBonus(g, u)).toBe(3)
  })
})

describe('FAQ: 템플릿', () => {
  const spillRoll = (_g: Game, w: WeaponProfile, attacker = 'A-Sentry'): AttackRoll => ({ kind: 'ranged', attacker, target: 'B-Zergling', weapon: w, template: { kind: 'BT', covered: 1, shapes: [], spill: [{ uid: 'A-Zealot', n: 3 }] } }) as never

  it('templates-4: 관통 같은 무기 키워드는 전이 묶음에 적용하지 않는다', () => {
    let g = setup([{ side: 'B', card: marine, models: 9 }])
    g = put(g, 'B-Marine', 15, 20)
    const w = { ...rifle, stat: { ...rifle.stat, hit: '2+', dmg: 1, keyword: [{ name: 'PIERCE', suffix: 'Light (5)' }] } } as WeaponProfile
    // 명중 3개는 늘 성공, 방어 3개는 늘 실패
    let i = 0
    const rng = () => (i++ < 3 ? 0.99 : 0.01)
    const roll = { ...spillRoll(g, w, 'B-Marine'), template: { kind: 'BT', covered: 1, shapes: [], spill: [{ uid: 'B-Marine', n: 3 }] } } as never
    const r = resolveSpillover(g, roll, rng)
    // 피해 3 = 주사위 3 × 기본 피해 1 (관통이면 15)
    expect(r.lines[0].ko).toMatch(/피해 3,/)
  })

  it('templates-3: 수호 방패는 전이 묶음에도 주사위 1개를 줄인다', () => {
    let g = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'A', card: sentry, models: 1 }])
    g = put(put(g, 'A-Zealot', 15, 20), 'A-Sentry', 15, 23)
    g = updateUnit(g, 'A-Sentry', { flags: ['Guardian Shield'] })
    const w = { ...rifle, stat: { ...rifle.stat, hit: '2+', dmg: 1 } } as WeaponProfile
    let i = 0
    const rng = () => (i++ < 3 ? 0.99 : 0.01)
    const r = resolveSpillover(g, spillRoll(g, w), rng)
    // 덮인 광전사 2기 → 주사위 2개에서 수호 방패로 1개
    expect(r.lines[0].ko).toMatch(/주사위 1,/)
  })
})

describe('FAQ: 2차', () => {
  it('7.4·units-4: 파괴된 유닛은 돌아올 수 없다 (활성화 후보에서 빠진다)', () => {
    let g = setup([{ side: 'B', card: marine, models: 3 }])
    g = put(g, 'B-Marine', 15, 15)
    g = applyDirectDamage(g, 'B-Marine', 99).game
    expect(eligibleUnits({ ...g, turn: 'B' }, 'B').some((u) => u.uid === 'B-Marine')).toBe(false)
  })

  it('attack-4: 모든 모형이 베이스 접촉이면 대열 정비할 모형이 없다', () => {
    let g = setup([{ side: 'B', card: marine, models: 1 }, { side: 'A', card: zealot, models: 1 }])
    g = put(g, 'B-Marine', 15, 15)
    const mr = getUnit(g, 'B-Marine')
    const z = getUnit(g, 'A-Zealot')
    g = placeUnit(g, 'A-Zealot', [{ ...z.models[0], x: 15, y: 15 + mr.base.a + z.base.a + 0.01 }])
    const u = getUnit(g, 'B-Marine')
    expect(u.models.some((m) => pileInMovable(g, u, m))).toBe(false)
  })

  it('abilities-10: 피해 감소는 이미 있던 피해까지 합친 최종 피해에 적용한다', () => {
    let g = shootSetup(false)
    g = updateUnit(g, 'B-Zergling', { damage: 0 })
    const roll = rollAttack(g, 'A-Marine', 'B-Zergling', rifle, 'ranged', seeded(4), { reduce: 50 })
    expect(roll.totalDamage).toBe(0)
    expect(roll.removed).toBe(0)
  })

  it('abilities-11·abilities-13: 역장은 땅굴 발톱(잠복)·랩터 변종으로도 통과할 수 없다', () => {
    const units: UnitSetup[] = [
      { side: 'B', card: roach, models: 2, upgrades: [{ ability: roach.upgrades.find((x) => x.ability.id === 'Tunneling Claws')!.ability }] },
      { side: 'B', card: raptorZergling, models: 2 },
    ]
    let g = setup(units)
    g = put(put(g, 'B-Roach', 10, 10), 'B-' + raptorZergling.id, 20, 10)
    g = updateUnit(g, 'B-Roach', { statuses: ['BURROWED', 'HIDDEN'] })
    g = { ...g, tokens: [{ kind: 'forceField', side: 'A', x: 15, y: 15, owner: 'x' }] }
    for (const uid of ['B-Roach', 'B-' + raptorZergling.id]) {
      const bl = modelBlockers(g, getUnit(g, uid))
      expect(bl.some((b) => Math.hypot(b.x - 15, b.y - 15) < 1.5)).toBe(true)
    }
  })

  it('11장 BURROWED·땅굴 발톱: 잠복한 유닛 모형은 지나갈 수 있고, 땅굴 발톱은 다른 유닛을 지나간다', () => {
    const units: UnitSetup[] = [
      { side: 'B', card: roach, models: 2, upgrades: [{ ability: roach.upgrades.find((x) => x.ability.id === 'Tunneling Claws')!.ability }] },
      { side: 'A', card: zealot, models: 2 },
    ]
    let g = setup(units)
    g = put(put(g, 'B-Roach', 10, 10), 'A-Zealot', 20, 20)
    expect(modelBlockers(g, getUnit(g, 'A-Zealot')).length).toBeGreaterThan(0)
    g = updateUnit(g, 'B-Roach', { statuses: ['BURROWED', 'HIDDEN'] })
    expect(modelBlockers(g, getUnit(g, 'A-Zealot'))).toHaveLength(0)
    expect(modelBlockers(g, getUnit(g, 'B-Roach'))).toHaveLength(0)
  })

  it('10.4·keywords-7: 반응은 플레이어마다 활성화당 하나', () => {
    let g = setup([{ side: 'B', card: marauderCard, models: 2 }, { side: 'A', card: zealot, models: 2 }])
    g = { ...put(put(g, 'B-Marauder', 15, 10), 'A-Zealot', 15, 16), phase: 'assault', turn: 'A' }
    const trig = { kind: 'chargeDeclared' as const, unit: 'A-Zealot', target: 'B-Marauder' }
    const o = reactionOptions(g, 'B', trig).find((x) => x.ability.id === 'Concussive Shells')!
    g = applyReaction(g, o)
    expect(reactionOptions(g, 'B', trig).filter((x) => x.ability.type === 'Reaction')).toHaveLength(0)
  })

  it('keywords-10·keywords-11: 새로 놓인(변형·소환) 유닛도 같은 라운드에 인구수가 줄면 승점 대상', () => {
    let g = setup([{ side: 'B', card: marine, models: 1 }])
    const n = g.units.length
    g = summonUnit(g, 'Ravager', 'A', { x: 15, y: 15 }, 3)
    expect(g.units.length).toBe(n + 1)
    const rav = g.units[g.units.length - 1]
    expect(rav.roundStartSupply).toBe(currentSupply(rav))
    expect(rav.roundStartSupply).toBeGreaterThan(0)
  })

  it('keywords-13: 사이오닉 이동으로 사도를 적 교전 범위 안에 놓을 수 있다', () => {
    let g = setup([{ side: 'A', card: adept, models: 1 }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Adept', 5, 25), 'B-Marine', 15, 10)
    const m = getUnit(g, 'B-Marine')
    const ad = getUnit(g, 'A-Adept')
    g = { ...g, tokens: [{ kind: 'shade', side: 'A', x: 15, y: 10 + m.base.a + ad.base.a + 0.5, owner: 'A-Adept' }] }
    const after = getUnit(resolveTunnels(g), 'A-Adept').models[0]
    expect(Math.hypot(after.x - 15, after.y - (10 + m.base.a + ad.base.a + 0.5))).toBeLessThan(1e-6)
  })

  it('deployment-2: 관문(수정탑)과 다른 높이에는 전개할 수 없다', () => {
    let g = setup([{ side: 'A', card: pylon, models: 1 }, { side: 'A', card: zealot, models: 1 }])
    const roof: Terrain = { id: 'r', kind: 'building', size: 3, top: true, poly: [{ x: 16, y: 10 }, { x: 24, y: 10 }, { x: 24, y: 18 }, { x: 16, y: 18 }], access: [] } as never
    g = { ...g, config: { ...g.config, terrain: [roof] } }
    g = put(g, 'A-Pylon', 13, 14)
    const z = getUnit(g, 'A-Zealot')
    const ok = checkDeploy(g, z, [{ ...z.models[0], x: 13, y: 17 }], { kind: 'gate', via: 'A-Pylon' })
    const up = checkDeploy(g, z, [{ ...z.models[0], x: 18, y: 14 }], { kind: 'gate', via: 'A-Pylon' })
    expect(ok.ok).toBe(true)
    expect(up.ok).toBe(false)
  })
})

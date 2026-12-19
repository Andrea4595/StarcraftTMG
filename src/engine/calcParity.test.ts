/**
 * 전투 계산기(src/roster/combatCalc.ts, 정확한 확률)와 시뮬레이터 공격 처리(rollAttack, 실제 굴림)가 같은 규칙을 쓰는지
 * 같은 장면을 수천 번 굴려 평균 처치 수·평균 피해를 계산기 기댓값과 맞춰 본다.
 */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { zealot } from '../data/protoss/units/zealot'
import { marauder } from '../data/terran/units/marauder'
import { MISSION_CARDS } from '../data/scenario'
import { computeAttack, type AttackInput, type SurgeRoll } from '../roster/combatCalc'
import { formation, getUnit, newGame, placeUnit, updateUnit, type AttackMods, type Game, type GameConfig, type UnitSetup } from '.'
import { keywordNums, rollAttack } from './attack'
import { seeded } from './rng'
import type { Terrain } from './terrain'
import type { WeaponProfile, UnitCard } from '../types'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const weaponOf = (card: UnitCard, id: string) => card.abilities.find((a) => a.kind === 'weapon' && a.id === id) as WeaponProfile
const rifle = weaponOf(marine, 'C-14 Rifle')
const withKw = (w: WeaponProfile, ...kw: { name: string; suffix?: string }[]): WeaponProfile => ({ ...w, stat: { ...w.stat, keyword: [...w.stat.keyword, ...kw] } })

function scene(attacker: UnitSetup, target: UnitSetup, gap: number, terrain: Terrain[] = []): Game {
  const config: GameConfig = {
    board: { w: 40, h: 40 },
    markers: [{ n: 5, x: 38, y: 2 }],
    terrain,
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: 'Terran' }, B: { name: 'B', race: 'Zerg' } },
  }
  let g = newGame(config, [attacker, target])
  const a = `A-${attacker.card.id}`
  const t = `B-${target.card.id}`
  g = placeUnit(g, a, formation(getUnit(g, a), 20, 34, g.config.board))
  const lead = Math.min(...getUnit(g, a).models.map((m) => m.y))
  g = placeUnit(g, t, formation(getUnit(g, t), 20, lead - gap, g.config.board))
  return { ...g, phase: 'assault', turn: 'A' }
}

function surgeOf(sDie: string): SurgeRoll {
  const m = /^D(\d)(?:\+(\d))?$/.exec(sDie.trim())
  return m ? { kind: 'die', faces: Number(m[1]), plus: m[2] ? Number(m[2]) : 0 } : { kind: 'none' }
}

/** 시뮬레이터 굴림 하나에서 계산기 입력을 만든다 */
function inputFrom(g: Game, w: WeaponProfile, mods: AttackMods): AttackInput {
  const r = rollAttack(g, 'A-' + g.units[0].card.id, 'B-' + g.units[1].card.id, w, 'ranged', seeded(1), mods)
  const t = getUnit(g, r.target)
  const long = r.longRange ?? 0
  const weapon = r.weapon!
  const crit = keywordNums(weapon, 'CRITICAL HIT')?.[0] ?? 0
  return {
    hitGroups: [
      { dice: r.hitDice.length - long, target: r.hitTarget },
      { dice: long, target: Math.min(6, r.hitTarget + 1) },
    ],
    precision: keywordNums(weapon, 'PRECISION')?.[0] ?? 0,
    surge: r.surge?.applies ? surgeOf(weapon.stat.sDie) : { kind: 'none' },
    crit,
    dodge: mods.dodge ?? 0,
    armourTarget: r.armTarget >= 7 ? null : r.armTarget,
    tough: mods.tough ?? 0,
    evadeTarget: r.evade ? r.evade.target : null,
    damage: r.damagePer,
    reduce: mods.reduce ?? 0,
    reduceMin1: false,
    hp: t.card.stat.hp,
    shield: r.shieldBonus ?? 0,
    models: r.visible?.length ?? t.models.length,
    marker: t.damage,
    concentrated: r.concentrated ?? 0,
  }
}

function compare(g: Game, w: WeaponProfile, mods: AttackMods = {}, n = 4000) {
  const calc = computeAttack(inputFrom(g, w, mods))
  let kills = 0
  let k2 = 0
  let dmg = 0
  let d2 = 0
  for (let i = 0; i < n; i++) {
    const r = rollAttack(g, 'A-' + g.units[0].card.id, 'B-' + g.units[1].card.id, w, 'ranged', seeded(1000 + i), mods)
    kills += r.removed
    k2 += r.removed * r.removed
    dmg += r.totalDamage
    d2 += r.totalDamage * r.totalDamage
  }
  const mk = kills / n
  const md = dmg / n
  const sk = Math.sqrt(Math.max(0, k2 / n - mk * mk) / n)
  const sd = Math.sqrt(Math.max(0, d2 / n - md * md) / n)
  expect(Math.abs(mk - calc.expectedKills)).toBeLessThanOrEqual(4 * sk + 0.02)
  expect(Math.abs(md - calc.expectedDamage)).toBeLessThanOrEqual(4 * sd + 0.02)
  return { sim: { kills: mk, dmg: md }, calc: { kills: calc.expectedKills, dmg: calc.expectedDamage } }
}

describe('전투 계산기 = 시뮬레이터 (같은 장면 평균)', () => {
  it('기본: 해병 9 → 저글링 12 (상성 포함)', () => {
    compare(scene({ side: 'A', card: marine, models: 9 }, { side: 'B', card: zergling, models: 12 }, 8), rifle)
  })

  it('장거리 사격 구간 (명중 -1)이 섞인 묶음', () => {
    const g = scene({ side: 'A', card: marine, models: 9 }, { side: 'B', card: zergling, models: 12 }, 13)
    compare(g, withKw(rifle, { name: 'LONG RANGE', suffix: '(18")' }))
  })

  it('정밀·치명타', () => {
    const g = scene({ side: 'A', card: marine, models: 6 }, { side: 'B', card: marauder, models: 3 }, 6)
    compare(g, withKw(rifle, { name: 'PRECISION', suffix: '(2)' }, { name: 'CRITICAL HIT', suffix: '(1)' }))
  })

  it('보호막 + 기존 피해 마커 + 회피 허용', () => {
    let g = scene({ side: 'A', card: marine, models: 9 }, { side: 'B', card: zealot, models: 4 }, 6)
    g = updateUnit(g, 'B-Zealot', { damage: 1 })
    compare(g, rifle, { evade: { allowed: true } })
  })

  it('강인함·경감·피해 감소(기존 마커 포함)', () => {
    let g = scene({ side: 'A', card: marine, models: 9 }, { side: 'B', card: marauder, models: 3 }, 6)
    g = updateUnit(g, 'B-Marauder', { damage: 2 })
    compare(g, withKw(rifle, { name: 'CRITICAL HIT', suffix: '(2)' }), { tough: 1, dodge: 1, reduce: 3 })
  })

  it('점사 상한', () => {
    const g = scene({ side: 'A', card: marine, models: 9 }, { side: 'B', card: zergling, models: 12 }, 6)
    compare(g, withKw(rifle, { name: 'CONCENTRATED FIRE', suffix: '(2)' }))
  })

  it('보이는 모형 상한 (벽 뒤 저글링)', () => {
    const wall: Terrain = { id: 'w', kind: 'wall', size: 3, poly: [{ x: 20, y: 24 }, { x: 30, y: 24 }, { x: 30, y: 25 }, { x: 20, y: 25 }] } as Terrain
    const g = scene({ side: 'A', card: marine, models: 9 }, { side: 'B', card: zergling, models: 12 }, 8, [wall])
    const r = rollAttack(g, 'A-Marine', 'B-Zergling', rifle, 'ranged', seeded(1))
    expect(r.visible?.length ?? 12).toBeLessThan(12)
    compare(g, withKw(rifle, { name: 'CRITICAL HIT', suffix: '(4)' }))
  })
})

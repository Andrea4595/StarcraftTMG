// 커뮤니티(카톡방) 제보 2026-12-22: 시뮬레이터 공개 뒤 나온 규칙 오류
import { describe, expect, it } from 'vitest'
import { marauder } from '../data/terran/units/marauder'
import { medic } from '../data/terran/units/medic'
import { jimRaynor } from '../data/terran/units/jimRaynor'
import { MISSION_CARDS } from '../data/scenario'
import { formation, getUnit, newGame, placeUnit, type Game, type GameConfig, type UnitSetup } from '.'
import { activeOptions } from './abilities'
import { abilityCmd, applyCommand } from './commands'
import { speedOf } from './geometry'
import { allocateDamage, applyDirectDamage } from './attack'
import { zeratul } from '../data/protoss/units/zeratul'
import { zealot } from '../data/protoss/units/zealot'
import { hydrateSnapshot, type RatingPuzzleFile } from '../autobattle/ratingPuzzles'
const files = import.meta.glob('../../scripts/bench/rating-puzzles/*.json', { eager: true, import: 'default' }) as Record<string, RatingPuzzleFile>
const rated = (id: string) => Object.entries(files).find(([k]) => k.endsWith(`${id}.json`))![1]

const PAY = (n: number) => ({ id: `pay${n}`, resource: 5, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } }) as never
function setup(units: UnitSetup[]): Game {
  const card = MISSION_CARDS.find((m) => m.id === 'frontlines')!
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [1, 2, 3, 4, 5].map((n) => ({ n, x: n * 5, y: 15 })),
    terrain: [],
    mission: { id: 'frontlines', name: card.name, side: card.sides.standard },
    players: { A: { name: 'A', race: 'Terran' }, B: { name: 'B', race: 'Terran' } },
  }
  return { ...newGame(config, units, { A: [PAY(1), PAY(2)], B: [PAY(1), PAY(2)] }), phase: 'movement', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))

describe('커뮤니티 제보 2026-12-22', () => {
  it('속도 (5.1): 늘 한 기인 유닛은 카드 수치 하나 (짐 레이너 7″), 분할 수치 유닛만 한 기일 때 두 번째 수치 (불곰 4″/7″)', () => {
    const g = setup([{ side: 'A', card: jimRaynor, models: 1 }, { side: 'A', card: marauder, models: 2 }, { side: 'B', card: marauder, models: 1 }])
    expect(speedOf(getUnit(g, 'A-Jim Raynor'))).toBe(7)
    expect(speedOf(getUnit(g, 'A-Marauder'))).toBe(4)
    expect(speedOf(getUnit(g, 'B-Marauder'))).toBe(7)
  })

  it('전투 자극제의 비살상 피해에도 의무관 생명 유지를 쓸 수 있다 (11장: 비살상 피해도 피해를 받는 것)', async () => {
    let g = setup([{ side: 'A', card: marauder, models: 2 }, { side: 'A', card: medic, models: 2 }, { side: 'B', card: marauder, models: 2 }])
    g = put(put(put(g, 'A-Marauder', 15, 20), 'A-Medic', 15, 23), 'B-Marauder', 15, 8)
    const stim = activeOptions(g, 'A-Marauder').find((o) => o.ability.id === 'Stimpack')!
    expect(stim).toBeTruthy()
    const asked: string[] = []
    const next = await applyCommand(
      {
        ask: (_side, _trig, options) => {
          asked.push(...options.map((o) => o.ability.id))
          return options.find((o) => o.ability.id === 'Life Support') ?? null
        },
      },
      g,
      abilityCmd('A', stim),
    )
    expect(asked).toContain('Life Support')
    // 비살상 피해 2 − 생명 유지 (의무관 2기가 4″ 안) 2 = 0
    expect(getUnit(next, 'A-Marauder').damage).toBe(0)
    expect(getUnit(next, 'A-Medic').reactionsUsed).toEqual(['Life Support'])
  })
})

describe('AI 평가 2026-12-23', () => {
  it("보호막 가동 상태를 잃어도 첫 모형의 보호막 체력은 남는다 (11장 SHIELDED, FAQ) — '제라툴이 왜 터짐?'", () => {
    let g = setup([{ side: 'A', card: zeratul, models: 1 }, { side: 'B', card: marauder, models: 1 }])
    g = put(g, 'A-Zeratul', 10, 10)
    // 체력 5 + 보호막 3 = 8. 피해 6: 보호막 가동 상태는 잃지만 살아 있다
    let r = applyDirectDamage(g, 'A-Zeratul', 6)
    let z = getUnit(r.game, 'A-Zeratul')
    expect(r.removed).toBe(0)
    expect(z.shielded).toBe(false)
    expect(z.damage).toBe(6)
    // 피해 0이면 그대로, 피해 1이면 7로 살아 있고, 2면 제거
    expect(applyDirectDamage(r.game, 'A-Zeratul', 0).removed).toBe(0)
    expect(applyDirectDamage(r.game, 'A-Zeratul', 1).removed).toBe(0)
    expect(applyDirectDamage(r.game, 'A-Zeratul', 2).removed).toBe(1)
    // 여러 기 유닛: 첫 모형이 빠지면 보호막 체력도 없어진다
    g = setup([{ side: 'A', card: zealot, models: 2 }, { side: 'B', card: marauder, models: 1 }])
    g = put(g, 'A-Zealot', 10, 10)
    r = applyDirectDamage(g, 'A-Zealot', zealot.stat.hp + (zealot.stat.shld ?? 0))
    z = getUnit(r.game, 'A-Zealot')
    expect(r.removed).toBe(1)
    expect(z.shieldGone).toBe(true)
    expect(applyDirectDamage(r.game, 'A-Zealot', zealot.stat.hp).removed).toBe(1)
  })

  it('평가 장면: 보호막을 잃은 피해 6 제라툴은 피해 0 근접 공격에 제거되지 않는다', () => {
    const f = rated('DA518yibuwkBe2M1EUON')
    const g = hydrateSnapshot(f.game)
    const z = getUnit(g, 'B-Zeratul')
    expect(z.damage).toBe(6)
    expect(allocateDamage(z, 0).removed).toBe(0)
    expect(allocateDamage(z, 1).removed).toBe(0)
    expect(allocateDamage(z, 2).removed).toBe(1)
  })
})

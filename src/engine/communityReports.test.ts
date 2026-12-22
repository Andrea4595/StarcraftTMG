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

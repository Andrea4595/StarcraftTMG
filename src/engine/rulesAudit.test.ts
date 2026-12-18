/**
 * AI 판단 감사 (scripts/ai-audit.ts)에서 찾은 것: 카드 문구상 쓸 수 있는데 처리기가 AI 조건으로 빈 목록을 돌려주던 능력.
 * 사람도 못 쓰게 되므로, 쓸모가 적으면 가중치만 낮춘다.
 */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { jimRaynor } from '../data/terran/units/jimRaynor'
import { stalker } from '../data/protoss/units/stalker'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import { activeOptions, formation, getUnit, isEngaged, newGame, placeUnit, updateUnit, type Game, type GameConfig, type UnitSetup } from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = { id: 'pay', resource: 1, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
function setup(units: UnitSetup[]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'A', race: 'Protoss' }, B: { name: 'B', race: 'Zerg' } },
  }
  return { ...newGame(config, units, { A: [PAY, PAY, PAY], B: [PAY, PAY, PAY] }), phase: 'movement', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const opt = (g: Game, uid: string, id: string) => activeOptions(g, uid).filter((o) => o.ability.id === id)

describe('AI 조건으로 막혔던 능력', () => {
  it('점멸: 교전 중이어도 쓸 수 있다 (카드에 교전 조건 없음)', () => {
    let g = setup([{ side: 'A', card: stalker, models: 1 }, { side: 'B', card: zergling, models: 2 }])
    g = put(g, 'A-Stalker', 15, 20)
    const s = getUnit(g, 'A-Stalker').models[0]
    g = placeUnit(g, 'B-Zergling', getUnit(g, 'B-Zergling').models.map((m, i) => ({ ...m, x: s.x - 0.6 + i * 1.2, y: s.y - getUnit(g, 'A-Stalker').base.b - 0.55 })))
    expect(isEngaged(g, getUnit(g, 'A-Stalker'))).toBe(true)
    expect(opt(g, 'A-Stalker', 'Blink')).toHaveLength(1)
  })

  it('전투 자극제: 체력이 적어도 쓸 수 있다 (비살상 피해, AI는 거의 안 씀)', () => {
    let g = setup([{ side: 'A', card: marine, models: 1 }, { side: 'B', card: zergling, models: 2 }])
    g = updateUnit(put(put(g, 'A-Marine', 15, 20), 'B-Zergling', 15, 5), 'A-Marine', { damage: getUnit(g, 'A-Marine').card.stat.hp - 1 })
    const o = opt(g, 'A-Marine', 'Stimpack')
    expect(o).toHaveLength(1)
    expect(o[0].weight).toBeLessThan(0.1)
  })

  it('명령: 아직 이탈하지 않은 아군에도 이탈 불이익 무시를 걸 수 있다', () => {
    let g = setup([{ side: 'A', card: jimRaynor, models: 1 }, { side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 2 }])
    g = put(put(put(g, 'A-Jim Raynor', 15, 20), 'A-Marine', 18, 20), 'B-Zergling', 15, 5)
    const o = opt(g, 'A-Jim Raynor', 'Orders').filter((x) => x.target === 'A-Marine' && /Disengage/.test(x.summary.en))
    expect(o).toHaveLength(1)
    const g2 = o[0].apply(g)
    expect(getUnit(g2, 'A-Marine').flags).toContain('noDisengagePenalty')
  })
})

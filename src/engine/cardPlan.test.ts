import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { medic } from '../data/terran/units/medic'
import { goliath } from '../data/terran/units/goliath'
import { siegeTank } from '../data/terran/units/siegeTank'
import { zealot } from '../data/protoss/units/zealot'
import { stalker } from '../data/protoss/units/stalker'
import { factoryTechLab } from '../data/terran/tactical/factoryTechLab'
import { academy } from '../data/terran/tactical/academy'
import { engineeringBay } from '../data/terran/tactical/engineeringBay'
import { MISSION_CARDS } from '../data/scenario'
import { withStatus } from './abilities'
import { activeOptions, aiPayWith, claimScale, cardPlan, cardPlanText, formation, getUnit, newGame, placeUnit, setAiParams, updateUnit, type Game, type GameConfig } from '.'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 36, h: 36 },
  markers: [{ n: 5, x: 18, y: 18 }],
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'P', race: 'Protoss' } },
}

/** 공성 모드 공성전차 + 골리앗 (둘 다 기계), 적 추적자가 둘의 사거리 안 */
function tankGame(): Game {
  let g = newGame(
    config,
    [
      { side: 'A', card: siegeTank, models: 1 },
      { side: 'A', card: goliath, models: 1 },
      { side: 'B', card: stalker, models: 2 },
    ],
    { A: [factoryTechLab] },
  )
  g = placeUnit(g, 'A-Siege Tank', formation(getUnit(g, 'A-Siege Tank'), 10, 30, g.config.board))
  g = placeUnit(g, 'A-Goliath', formation(getUnit(g, 'A-Goliath'), 22, 28, g.config.board))
  g = placeUnit(g, 'B-Stalker', formation(getUnit(g, 'B-Stalker'), 16, 20, g.config.board))
  const t = getUnit(g, 'A-Siege Tank')
  g = updateUnit(g, t.uid, { statuses: withStatus(withStatus(t, 'SIEGE MODE', true) as never, 'STATIONARY', true) })
  const gl = getUnit(g, 'A-Goliath')
  g = updateUnit(g, gl.uid, { statuses: withStatus(gl, 'STATIONARY', true) })
  return { ...g, phase: 'assault', turn: 'A' }
}

describe('전술 카드 분배 계획', () => {
  it("'납작하게 만들어 주마!'는 정지 상태로 사격각을 재는 공성전차 몫", () => {
    const g = tankGame()
    const plan = cardPlan(g, 'A')
    expect(plan).toHaveLength(1)
    expect(plan[0].ability).toBe("Pound 'Em Flat!")
    expect(plan[0].units).toEqual(['A-Siege Tank'])
    expect(cardPlanText(g, 'A')[0]).toContain('공성전차')
  })

  it('라운드 시작(이동 단계)에 미리 정한다: 공세 단계에 쓸 카드도 공성전차 몫', () => {
    const g = { ...tankGame(), phase: 'movement' as const }
    const plan = cardPlan(g, 'A')
    expect(plan[0]?.units).toEqual(['A-Siege Tank'])
    expect(plan[0]?.phase).toBe('assault')
  })

  it('골리앗이 먼저 활성화해도 그 카드는 거의 쓰지 않는다 (끄면 예전처럼)', () => {
    const g = tankGame()
    const o = activeOptions(g, 'A-Goliath').find((x) => x.ability.id === "Pound 'Em Flat!")!
    expect(o).toBeTruthy()
    expect(claimScale(g, o)).toBeLessThan(0.3)
    expect(claimScale(g, activeOptions(g, 'A-Siege Tank').find((x) => x.ability.id === "Pound 'Em Flat!")!)).toBeGreaterThan(1)
    setAiParams({ A: { cardPlan: 0 } })
    try {
      expect(claimScale(g, o)).toBe(1)
    } finally {
      setAiParams({})
    }
  })

  it('공성전차가 활성화를 마치면 맡긴 카드를 풀어 준다', () => {
    const g0 = tankGame()
    const g = updateUnit(g0, 'A-Siege Tank', { activated: true })
    expect(cardPlan(g, 'A')[0]?.units).toEqual(['A-Goliath'])
  })

  it('사관학교: 지원 유닛(의무관)이 CP 능력을 쓸 생각이면 할인을 받을 때까지 비용으로 내지 않는다', () => {
    let g = newGame(
      config,
      [
        { side: 'A', card: marine, models: 5 },
        { side: 'A', card: medic, models: 1 },
        { side: 'B', card: zealot, models: 2 },
      ],
      { A: [academy, engineeringBay] },
    )
    g = placeUnit(g, 'A-Marine', formation(getUnit(g, 'A-Marine'), 18, 28, g.config.board))
    g = placeUnit(g, 'A-Medic', formation(getUnit(g, 'A-Medic'), 18, 31, g.config.board))
    g = placeUnit(g, 'B-Zealot', formation(getUnit(g, 'B-Zealot'), 18, 10, g.config.board))
    g = { ...g, phase: 'movement', turn: 'A' }
    // 다친 아군이 없으면 의무관이 CP를 쓸 일이 없다: 사관학교를 아무나 내도 된다
    expect(cardPlan(g, 'A').some((c) => c.discount)).toBe(false)
    // 의무관을 전개하지 않았으면 마찬가지
    const reserve = updateUnit({ ...g, units: g.units.map((u) => (u.uid === 'A-Marine' ? { ...u, damage: 1 } : u)) }, 'A-Medic', { onField: false })
    expect(cardPlan(reserve, 'A').some((c) => c.discount)).toBe(false)
    // 해병이 다쳐 의료 키트를 쓸 생각이면 할인을 받을 때까지 남겨 둔다
    g = { ...g, units: g.units.map((u) => (u.uid === 'A-Marine' ? { ...u, damage: 1 } : u)) }
    const plan = cardPlan(g, 'A')
    const ac = plan.find((c) => c.discount)
    expect(ac?.units).toEqual(['A-Medic'])
    const acKey = g.cards!.A.find((c) => c.card.id === 'Academy')!.key
    // 비용 1을 낼 때 사관학교(자원 1)와 공학 연구소 중 사관학교를 피한다
    const pay = aiPayWith(g, 'A', 1)
    expect(pay).toBeTruthy()
    expect(pay).not.toContain(acKey)
    // 할인을 받고 나면 아무나 비용으로 낸다
    const used = { ...g, onceUsed: [`A:Advanced Training:${g.round}`] }
    expect(cardPlan(used, 'A').some((c) => c.discount)).toBe(false)
  })
})

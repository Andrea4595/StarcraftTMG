import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { raynorsRaiders } from '../data/terran/tactical/raynorsRaiders'
import { MISSION_CARDS } from '../data/scenario'
import { activeOptions, aiOptions, applyActive, formation, getUnit, isEngaged, newGame, onceLeap, placeTo, placeUnit, type Game, type GameConfig, type UnitSetup } from '.'

// 사용자 2026-12-19: '탑승 준비 됐나요?'는 이미 싸우는 유닛도 12″ 순간 이동시키는 조커 카드. 결정적인 순간에 써야 한다
const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[], markers = [{ n: 5, x: 28, y: 2 }]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers,
    terrain: [],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
  }
  return { ...newGame(config, units, { A: [raynorsRaiders], B: [] }), phase: 'movement', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const pickup = (g: Game) => aiOptions(g, 'A', 'A-Marine').find((o) => o.plan.kind === 'ability' && o.plan.option.ability.id === 'Ready for Pickup?')
const lastRound = (g: Game): Game => ({ ...g, round: g.config.mission.side.length })

describe('탑승 준비 됐나요? (레이너 특공대)', () => {
  const engaged = () => {
    const g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }])
    // 저글링 넷이 해병에 붙어 있다
    return put(put(g, 'A-Marine', 15, 20), 'B-Zergling', 15, 18.2)
  }

  it('교전 중인 유닛도 쓸 수 있고, 놓는 자리는 적 교전 범위 밖', () => {
    const g = engaged()
    expect(isEngaged(g, getUnit(g, 'A-Marine'))).toBe(true)
    const o = activeOptions(g, 'A-Marine').find((x) => x.ability.id === 'Ready for Pickup?')
    expect(o).toBeTruthy()
    const models = placeTo(g, 'A-Marine', 15, 29, 12)!
    expect(models).toBeTruthy()
    const g1 = placeUnit(applyActive(g, o!), 'A-Marine', models)
    expect(isEngaged(g1, getUnit(g1, 'A-Marine'))).toBe(false)
  })

  it('행동을 마친 뒤에는 쓸 수 없다 (행동 대신)', () => {
    const g = put(engaged(), 'B-Zergling', 2, 2)
    expect(activeOptions(g, 'A-Marine', true).some((x) => x.ability.id === 'Ready for Pickup?')).toBe(false)
  })

  it('AI: 저글링에 묶인 해병은 빼내서 쏠 자리로 옮긴다', () => {
    const g = { ...engaged(), round: 2 }
    expect(onceLeap(g, getUnit(g, 'A-Marine'), 12)!.margin).toBeGreaterThan(0)
    const o = pickup(g)
    expect(o).toBeTruthy()
    // 흥분제는 행동이 아니라 쓴 뒤에도 이어서 고를 수 있다 (비교에서 뺀다). 행동 중에서는 이것이 압도적
    const opts = aiOptions(g, 'A', 'A-Marine')
    const total = opts.filter((x) => !(x.plan.kind === 'ability' && x.plan.option.ability.id === 'Stimpack')).reduce((n, x) => n + x.weight, 0)
    expect(o!.weight).toBe(Math.max(...opts.map((x) => x.weight)))
    expect(o!.weight / total).toBeGreaterThan(0.55)
  })

  it('AI: 첫 라운드 빈 판에서는 아껴 둔다', () => {
    const g = put(put(setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }]), 'A-Marine', 15, 26), 'B-Zergling', 15, 4)
    expect(pickup(g)).toBeUndefined()
  })

  it('AI: 같은 판이라도 4라운드(끝에서 두 번째)부터는 사소한 이득에도 쓴다 (끝까지 안 쓰면 낭비)', () => {
    const g0 = put(put(setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 4 }]), 'A-Marine', 15, 26), 'B-Zergling', 15, 4)
    const g = { ...g0, round: g0.config.mission.side.length - 1 }
    const leap = onceLeap(g, getUnit(g, 'A-Marine'), 12)!
    expect(leap.bar).toBeLessThan(1)
    expect(pickup(g)).toBeTruthy()
  })

  it('AI: 마지막 라운드, 걸어서는 못 닿는 마커가 12″ 안이면 순간 이동으로 잡는다', () => {
    let g = setup([{ side: 'A', card: marine, models: 3 }, { side: 'B', card: zergling, models: 1 }], [{ n: 5, x: 15, y: 13 }])
    g = lastRound(put(put(g, 'A-Marine', 15, 27), 'B-Zergling', 2, 28))
    const o = pickup(g)
    expect(o).toBeTruthy()
    const at = (o!.plan as { option: { place?: { at?: { x: number; y: number } } } }).option.place!.at!
    expect(Math.hypot(at.x - 15, at.y - 13)).toBeLessThan(4)
  })
})

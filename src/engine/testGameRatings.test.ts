import { describe, expect, it } from 'vitest'
import { adept } from '../data/protoss/units/adept'
import { zeratul } from '../data/protoss/units/zeratul'
import { marauder } from '../data/terran/units/marauder'
import { marine } from '../data/terran/units/marine'
import { raven } from '../data/terran/units/raven'
import { autoTurret } from '../data/terran/units/autoTurret'
import { goliath } from '../data/terran/units/goliath'
import { MISSION_CARDS } from '../data/scenario'
import { CARD_ACTIVES, PROTOSS_ACTIVES, activeOptions, aiOptions, formation, getUnit, newGame, placeUnit, shadeSpot, spentTimed, updateUnit, type Game, type GameConfig, type UnitSetup } from '.'

// 사용자 테스트 판 2026-12-20 (리플레이 usy64gz9sjhv)에 남긴 AI 👎 평가 6건을 작은 장면으로
const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
function setup(units: UnitSetup[], markers: GameConfig['markers'] = [{ n: 5, x: 50, y: 34 }]): Game {
  const config: GameConfig = {
    board: { w: 54, h: 36 },
    markers,
    terrain: [],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'P', race: 'Protoss' }, B: { name: 'T', race: 'Terran' } },
  }
  return { ...newGame(config, units), phase: 'movement', turn: 'A' }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

describe('그림자 토큰 (사이오닉 이동) 자리', () => {
  it('걸어서도 되는 가까운 적 쪽처럼 의미 있는 자리가 없으면 쓰지 않는다', () => {
    let g = setup(
      [
        { side: 'A', card: adept, models: 2 },
        { side: 'B', card: marauder, models: 2 },
      ],
      [{ n: 5, x: 6, y: 24 }],
    )
    g = { ...put(put(g, 'A-Adept', 3, 22), 'B-Marauder', 10, 17), markerControl: { 5: 'A' } }
    expect(shadeSpot(g, getUnit(g, 'A-Adept'), 12)).toBeNull()
    const opt = PROTOSS_ACTIVES['Psionic Transfer'](g, getUnit(g, 'A-Adept'), adept.abilities.find((x) => x.id === 'Psionic Transfer') as never)
    expect(opt[0].weight).toBe(0)
  })

  it('다친 유닛이 적 위협 안이면 모든 적에게서 멀리 빠지는 자리에', () => {
    let g = setup(
      [
        { side: 'A', card: adept, models: 2 },
        { side: 'B', card: marine, models: 5 },
      ],
      [{ n: 5, x: 30, y: 30 }],
    )
    g = { ...put(put(g, 'A-Adept', 27, 18), 'B-Marine', 35, 18), markerControl: { 5: 'A' } }
    g = updateUnit(g, 'A-Adept', { damage: 1 })
    const spot = shadeSpot(g, getUnit(g, 'A-Adept'), 12)!
    expect(spot?.why).toBe('escape')
    expect(Math.min(...getUnit(g, 'B-Marine').models.map((m) => dist(m, spot)))).toBeGreaterThanOrEqual(14)
  })

  it('가까운 밤까마귀 쪽 몇 걸음보다 아무도 안 지키는 마커 쪽으로', () => {
    let g = setup(
      [
        { side: 'A', card: adept, models: 2 },
        { side: 'B', card: raven, models: 1 },
      ],
      [{ n: 4, x: 42, y: 24 }],
    )
    g = put(put(g, 'A-Adept', 26, 27), 'B-Raven', 20, 23)
    const spot = shadeSpot(g, getUnit(g, 'A-Adept'), 12)!
    expect(spot.why).toBe('marker')
    expect(dist(spot, { x: 42, y: 24 })).toBeLessThan(8)
  })
})

describe('사형 선고 대상', () => {
  it('근접으로 못 치는 공중 유닛(밤까마귀)은 고르지 않고, 돌격해 칠 수 있는 지상 유닛을 고른다', () => {
    let g = setup([
      { side: 'A', card: zeratul, models: 1 },
      { side: 'B', card: raven, models: 1 },
      { side: 'B', card: marauder, models: 2 },
    ])
    g = put(put(put(g, 'A-Zeratul', 20, 18), 'B-Raven', 26, 18), 'B-Marauder', 20, 10)
    const opts = PROTOSS_ACTIVES['Sentenced to Death'](g, getUnit(g, 'A-Zeratul'), zeratul.abilities.find((a) => a.id === 'Sentenced to Death') as never)
    expect(opts.find((o) => o.target === 'B-Raven')!.weight).toBe(0)
    expect(opts.find((o) => o.target === 'B-Marauder')!.weight).toBeGreaterThan(0)
  })
})

describe('공허 감옥 자리', () => {
  // '움직일 예정이며 움직임이 중요한 유닛'에게
  const scene = (activated: boolean) => {
    let g = setup(
      [
        { side: 'A', card: zeratul, models: 1 },
        { side: 'B', card: autoTurret, models: 1 },
        { side: 'B', card: marine, models: 3 },
      ],
      [{ n: 3, x: 20, y: 4 }],
    )
    g = put(put(put(g, 'A-Zeratul', 20, 18), 'B-Auto-Turret', 25, 18), 'B-Marine', 20, 11)
    if (activated) g = updateUnit(g, 'B-Marine', { activated: true })
    return PROTOSS_ACTIVES['Void Prison'](g, getUnit(g, 'A-Zeratul'), zeratul.abilities.find((a) => a.id === 'Void Prison') as never)
  }
  it('움직일 일 없는 자동 포탑 곁에는 쓰지 않고, 마커로 갈 아직 안 움직인 해병 곁이면 쓴다', () => {
    const opts = scene(false)
    expect(opts.find((o) => o.target === 'B-Auto-Turret')!.weight).toBe(0)
    expect(opts.find((o) => o.target === 'B-Marine')!.weight).toBeGreaterThan(0)
  })
  it('이미 움직인 해병 곁에는 쓰지 않는다', () => {
    expect(scene(true).find((o) => o.target === 'B-Marine')!.weight).toBe(0)
  })
})

describe('할 일을 다 한 자동 포탑', () => {
  it('경계 사격을 이미 쓴 시한부 포탑은 다 쓴 유닛으로 본다', () => {
    let g = setup([{ side: 'B', card: autoTurret, models: 1 }])
    g = put(g, 'B-Auto-Turret', 20, 18)
    expect(spentTimed(getUnit(g, 'B-Auto-Turret'))).toBe(false)
    g = updateUnit(g, 'B-Auto-Turret', { reactionsUsed: ['Overwatch'] })
    expect(spentTimed(getUnit(g, 'B-Auto-Turret'))).toBe(true)
  })
})

describe('전략 소환 (예비 병력으로 복귀)', () => {
  it('이번 라운드에 은신 카드를 들인 유닛은 불러들이지 않는다', () => {
    let g = setup([
      { side: 'A', card: adept, models: 2 },
      { side: 'B', card: marine, models: 5 },
    ])
    g = put(put(g, 'A-Adept', 20, 18), 'B-Marine', 20, 12)
    g = updateUnit(g, 'A-Adept', { damage: 1 })
    const u = getUnit(g, 'A-Adept')
    const ab = { id: 'Strategic Recall' } as never
    expect(CARD_ACTIVES['Strategic Recall'](g, u, ab)[0].weight).toBeGreaterThan(0.1)
    const hidden = updateUnit(g, 'A-Adept', { flags: ['hiddenRound'] })
    expect(CARD_ACTIVES['Strategic Recall'](hidden, getUnit(hidden, 'A-Adept'), ab)[0].weight).toBe(0)
  })
})

// 사용자 테스트 판 2026-12-21 저녁 AI 👎 평가 2건
describe('목표물 고정 대상', () => {
  it('자동포(지상 대상)로 노릴 수 없는 밤까마귀에는 쓰지 않는다', () => {
    let g = setup([
      { side: 'A', card: goliath, models: 1 },
      { side: 'B', card: raven, models: 1 },
      { side: 'B', card: marauder, models: 1 },
    ])
    // 비용을 낼 자원 카드 (능력 없음)
    const pay = { id: 'pay', resource: 5, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
    g = { ...g, cards: { ...g.cards, A: [{ key: 'pay', card: pay, ready: true }] } } as Game
    g = { ...put(put(put(g, 'A-Goliath', 10, 24), 'B-Raven', 10, 16), 'B-Marauder', 16, 16), phase: 'movement' }
    const opts = activeOptions(g, 'A-Goliath').filter((o) => o.ability.id === 'Target Lock')
    expect(opts.find((o) => o.target === 'B-Raven')!.weight).toBe(0)
    expect(opts.find((o) => o.target === 'B-Marauder')!.weight).toBeGreaterThan(0)
  })
})

describe('아직 경계 사격이 남은 자동 포탑', () => {
  it('근처에 활성화를 끝낼 우리 유닛이 없으면 포탑보다 밤까마귀를 쏜다', () => {
    let g = setup([
      { side: 'A', card: goliath, models: 1 },
      { side: 'B', card: autoTurret, models: 1 },
      { side: 'B', card: raven, models: 1 },
    ])
    g = { ...put(put(put(g, 'A-Goliath', 10, 24), 'B-Auto-Turret', 10, 13), 'B-Raven', 20, 18), phase: 'assault', turn: 'A' }
    const shots = aiOptions(g, 'A').filter((o) => o.plan.kind === 'shoot' && o.plan.unit === 'A-Goliath')
    const at = (t: string) => Math.max(0, ...shots.filter((o) => (o.plan as { target: string }).target === t).map((o) => o.weight))
    expect(at('B-Raven')).toBeGreaterThan(at('B-Auto-Turret'))
  })
})

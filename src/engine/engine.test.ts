import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { marauder } from '../data/terran/units/marauder'
import { zergling } from '../data/zerg/units/zergling'
import { roach } from '../data/zerg/units/roach'
import { hydralisk } from '../data/zerg/units/hydralisk'
import { MISSION_CARDS } from '../data/scenario'
import {
  roundScore,
  applyMarkerControl,
  chargeNeed,
  chargePlacement,
  cohesionOf,
  baseDist,
  baseOf,
  farthestFrom,
  maxTravel,
  speedOf,
  autoPlaceRest,
  checkLead,
  checkModelSpot,
  inCoherency,
  advance,
  applyAttack,
  checkDeploy,
  checkMove,
  currentSupply,
  destroyedSupply,
  eligibleUnits,
  finishActivation,
  formation,
  getUnit,
  impactOf,
  meleeAttackers,
  scoreRound,
  specialWinLead,
  pathBlocker,
  checkPileInLead,
  pileInPlacement,
  unitDist,
  newGame,
  pass,
  placeUnit,
  rangedTargetProblem,
  resolveMarkers,
  rollAttack,
  rollCharge,
  startFirstRound,
  supplyLimit,
  translate,
  weaponsFor,
  type Game,
  type GameConfig,
  type Model,
  type Rng,
  aiPlan,
  allocateDamage,
  aiOptions,
} from '.'
import type { WeaponProfile } from '../types'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = {
  board: { w: 24, h: 16 },
  markers: [{ n: 5, x: 12, y: 8 }],
  mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
  players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } },
}

/** 정해 둔 주사위 눈을 차례로 돌려주는 난수 */
function dice(...faces: number[]): Rng {
  let i = 0
  return () => {
    const f = faces[i++ % faces.length]
    return (f - 1) / 6 + 0.01
  }
}

function setup(): Game {
  return newGame(config, [
    { side: 'A', card: marine, models: 6 },
    { side: 'A', card: marauder, models: 2 },
    { side: 'B', card: zergling, models: 8 },
    { side: 'B', card: roach, models: 2 },
  ])
}

/** 유닛을 (x, y)에 대형으로 놓은 게임 */
function place(game: Game, uid: string, x: number, y: number): Game {
  return placeUnit(game, uid, formation(getUnit(game, uid), x, y, game.config.board))
}

const withModels = (game: Game, uid: string, models: Model[]) => placeUnit(game, uid, models)

describe('인구수와 보급품 (6.2)', () => {
  it('6.1: 남은 모형 수가 속한 분대 칸의 인구수를 쓴다', () => {
    const g = setup()
    expect(currentSupply(getUnit(g, 'B-Zergling'))).toBe(1)
    const z = { ...getUnit(g, 'B-Zergling'), models: getUnit(g, 'B-Zergling').models.slice(0, 3) }
    expect(currentSupply(z)).toBe(0)
    const m = { ...getUnit(g, 'A-Marine'), models: getUnit(g, 'A-Marine').models.slice(0, 4) }
    expect(currentSupply(m)).toBe(1)
  })
  it('5.5 보급품 한도는 임무 카드 보급품 + 라운드마다 증가, 마지막 라운드는 무제한', () => {
    const g = setup()
    expect(supplyLimit(g)).toBe(3)
    expect(supplyLimit({ ...g, round: 3 })).toBe(5)
    expect(supplyLimit({ ...g, round: 5 })).toBe(Infinity)
  })
})

describe('전개 (8.5.5)', () => {
  it('대표 모형은 진입 경계에서 속도만큼만 들어온다', () => {
    const g = setup()
    const m = getUnit(g, 'A-Marine')
    // 앞쪽 끝이 경계에서 4″ → 허용
    const ok = formation(m, 6, 16 - 4 + m.r)
    expect(ok.every((p) => p.y + m.r <= 16 + 1e-6)).toBe(true)
    expect(checkDeploy(g, m, ok).ok).toBe(true)
    // 4.5″ 들어오면 거부
    expect(checkDeploy(g, m, formation(m, 6, 16 - 4.5 + m.r)).ok).toBe(false)
  })
  it('8.3.1·8.3.2: 잔여 보급품이 모자라면 전개할 수 없다', () => {
    let g = setup()
    g = { ...g, config: { ...g.config, mission: { ...g.config.mission, side: { ...g.config.mission.side, supply: 1 } } } }
    g = place(g, 'A-Marine', 6, 16 - 4 + getUnit(g, 'A-Marine').r)
    const mar = getUnit(g, 'A-Marauder')
    expect(checkDeploy(g, mar, formation(mar, 18, 16 - 4 + mar.r)).ok).toBe(false)
  })
})

describe('대형 (4.4)', () => {
  it('4.1·4.2: 베이스 가장자리끼리 재서 대표 모형의 3″ 안에 완전히 들어와야 한다', () => {
    const g = setup()
    const m = getUnit(g, 'A-Marine')
    const lead = { id: m.models[0].id, x: 12, y: 12 }
    // 중심 거리 3″ = 가장자리 사이 3″ − 반지름: 베이스 전체가 3″ 안
    expect(checkModelSpot(g, m, [lead], { id: 1, x: 15, y: 12 }, lead).ok).toBe(true)
    expect(checkModelSpot(g, m, [lead], { id: 1, x: 15.2, y: 12 }, lead).ok).toBe(false)
    // 같은 유닛 모형끼리 겹치면 안 된다
    expect(checkModelSpot(g, m, [lead], { id: 1, x: 12.3, y: 12 }, lead).ok).toBe(false)
  })
  it('4.3: 대표 모형을 먼저 놓고, 남은 모형은 대형을 지키며 하나씩 채운다', () => {
    const g = setup()
    const m = getUnit(g, 'A-Marine')
    const lead = { id: m.models[0].id, x: 12, y: 16 - 4 + m.r }
    expect(checkLead(g, m, lead, 'deploy').ok).toBe(true)
    expect(checkLead(g, m, { ...lead, y: lead.y - 0.6 }, 'deploy').ok).toBe(false)
    const all = autoPlaceRest(g, m, [lead])
    expect(all).toHaveLength(6)
    expect(inCoherency(m, all)).toBe(true)
    expect(checkDeploy(g, m, all).ok).toBe(true)
  })
})

describe('이동 (8.5.3)', () => {
  it('속도보다 멀리 가거나 적 1″ 안에서 끝날 수 없다', () => {
    let g = setup()
    g = place(g, 'A-Marine', 6, 12)
    g = place(g, 'B-Zergling', 6, 4)
    const m = getUnit(g, 'A-Marine')
    expect(checkMove(g, m, translate(m, 0, -3)).ok).toBe(true)
    expect(checkMove(g, m, translate(m, 0, -4.5)).ok).toBe(false)
    const near = place(g, 'B-Zergling', 6, 7)
    expect(checkMove(near, getUnit(near, 'A-Marine'), translate(getUnit(near, 'A-Marine'), 0, -2)).ok).toBe(false)
  })
})

describe('원거리 공격 처리 (8.7.4)', () => {
  it('명중 → 상성 → 방어 → 피해 순서로 계산한다', () => {
    let g = setup()
    g = place(g, 'A-Marine', 6, 12)
    g = place(g, 'B-Zergling', 6, 4)
    const w = weaponsFor(getUnit(g, 'A-Marine'), 'Assault')[0]
    // 명중 12개: 6,5,5,4,4,3,3,2,2,1,1,1 → 7 명중. 상성 D3: d6 1 → 1. 방어 6개: 6,6,4,3,2,1 → 2 막음
    const rng = dice(6, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1, 1, 1, 6, 6, 4, 3, 2, 1)
    const roll = rollAttack(g, 'A-Marine', 'B-Zergling', w, 'ranged', rng)
    expect(roll.models).toBe(6)
    expect(roll.hitDice).toHaveLength(12)
    expect(roll.hits).toBe(7)
    expect(roll.surge).toEqual({ die: 'D3', value: 1, applies: true })
    expect(roll.surged).toBe(1)
    expect(roll.defDice).toEqual([6, 6, 4, 3, 2, 1])
    expect(roll.evade).toBeNull()
    expect(roll.damageDice).toBe(5)
    expect(roll.removed).toBe(5)
    const after = applyAttack(g, roll)
    expect(getUnit(after, 'B-Zergling').models).toHaveLength(3)
    expect(destroyedSupply(after, 'A')).toEqual([{ unit: getUnit(after, 'B-Zergling'), from: 1, to: 0 }])
  })
  it('마지막 라운드에는 예비 병력에 남은 유닛도 파괴로 친다 (8.10)', () => {
    let g = setup()
    g = place(g, 'B-Zergling', 6, 4)
    const last = { ...g, round: g.config.mission.side.length }
    const lost = destroyedSupply(last, 'A')
    expect(lost.some((x) => x.unit.uid === 'B-Zergling')).toBe(false)
    expect(lost.length).toBeGreaterThan(0)
    expect(lost.every((x) => x.reserve && !x.unit.onField && x.to === 0)).toBe(true)
    expect(destroyedSupply(g, 'A')).toEqual([])
  })
  it('관통: 장갑 대상에게 불곰 유탄은 피해 2, 남은 피해는 피해 마커로', () => {
    let g = setup()
    g = place(g, 'A-Marauder', 12, 12)
    g = place(g, 'B-Roach', 12, 4)
    const w = weaponsFor(getUnit(g, 'A-Marauder'), 'Assault')[0]
    // 명중 6개 전부 6, 상성(장갑) D3: d6 2 → 1, 방어 5개: 1,1,1,6,6 → 3 실패 → 피해 (1+3)×2 = 8 → 바퀴(체력 4) 2기
    const roll = rollAttack(g, 'A-Marauder', 'B-Roach', w, 'ranged', dice(6, 6, 6, 6, 6, 6, 2, 1, 1, 1, 6, 6))
    expect(roll.pierce).toBe(true)
    expect(roll.damagePer).toBe(2)
    expect(roll.totalDamage).toBe(8)
    expect(roll.removed).toBe(2)
  })
  it('남은 피해는 다음 공격에 더해진다', () => {
    let g = setup()
    g = place(g, 'A-Marauder', 12, 12)
    g = place(g, 'B-Roach', 12, 4)
    g = { ...g, units: g.units.map((u) => (u.uid === 'B-Roach' ? { ...u, damage: 3 } : u)) }
    const w = weaponsFor(getUnit(g, 'A-Marauder'), 'Assault')[0]
    // 명중 1개(6), 나머지 실패, 상성 d6 1 → D3 1 → 바로 피해 1 → (1)×2 + 3 = 5 → 1기 제거, 마커 1
    const roll = rollAttack(g, 'A-Marauder', 'B-Roach', w, 'ranged', dice(6, 1, 1, 1, 1, 1, 1))
    expect(roll.totalDamage).toBe(2)
    expect(roll.removed).toBe(1)
    expect(roll.newMarker).toBe(1)
  })
})

describe('공격 대상 (8.7.3)', () => {
  it('교전 중이 아닌 유닛은 교전 중인 유닛을 노릴 수 없다', () => {
    let g = setup()
    const zr = getUnit(g, 'B-Zergling').r
    g = place(g, 'A-Marine', 6, 12)
    g = place(g, 'A-Marauder', 18, 12)
    // 저글링 한 기를 해병 대표 모형에 베이스 접촉
    const lead = getUnit(g, 'A-Marine').models[0]
    g = withModels(g, 'B-Zergling', [{ id: 999, x: lead.x, y: lead.y - getUnit(g, 'A-Marine').r - zr }])
    const w = weaponsFor(getUnit(g, 'A-Marauder'), 'Assault')[0]
    expect(rangedTargetProblem(g, getUnit(g, 'A-Marauder'), getUnit(g, 'B-Zergling'), w)).not.toBeNull()
  })
})

describe('돌격과 근접전 (8.7.7, 8.8.1)', () => {
  it('속도 + D6이 필요한 거리 이상이면 성공하고 대표 모형이 교전 범위에 들어간다', () => {
    let g = setup()
    g = place(g, 'A-Marine', 12, 14)
    g = place(g, 'B-Zergling', 12, 2.5)
    const fail = rollCharge(g, 'B-Zergling', 'A-Marine', dice(1))
    expect(fail.need).toBeGreaterThan(5)
    expect(fail.success).toBe(false)
    const ok = rollCharge(g, 'B-Zergling', 'A-Marine', dice(6))
    expect(ok.success).toBe(true)
    const after = placeUnit(g, 'B-Zergling', ok.models!)
    expect(meleeAttackers(after, getUnit(after, 'B-Zergling'))).toBeGreaterThan(1)
  })
  it('충격(X) Y는 카드 문장에서 읽는다', () => {
    const g = setup()
    expect(impactOf(getUnit(g, 'B-Zergling'))).toMatchObject({ x: 1, y: 5 })
    expect(impactOf(getUnit(g, 'B-Roach'))).toMatchObject({ x: 2, y: 4 })
    expect(impactOf(getUnit(g, 'A-Marine'))).toBeNull()
  })
})

describe('임무 마커 점령 (8.9.1)', () => {
  it('모형 수가 아니라 현재 인구수 합계로 정한다', () => {
    let g = setup()
    g = place(g, 'A-Marine', 12, 10)
    g = withModels(g, 'B-Zergling', [
      { id: 901, x: 10, y: 7 },
      { id: 902, x: 11.4, y: 6.8 },
      { id: 903, x: 10.2, y: 5.6 },
    ])
    const [r] = resolveMarkers(g)
    expect(r.totals).toEqual({ A: 1, B: 0 })
    expect(r.after).toBe('A')
  })
  it('movement-1: 사상자 때문에 대표 모형과 멀어져도 대형 붕괴가 되지 않는다 (4.4)', () => {
    let g = setup()
    // 처음 대표 모형이 빠져 남은 첫 모형과 마커 쪽 모형 사이가 3″를 넘는다
    g = withModels(g, 'A-Marine', [
      { id: 801, x: 5, y: 10 },
      { id: 802, x: 7.4, y: 10 },
      { id: 803, x: 9.8, y: 10 },
    ])
    const [r] = resolveMarkers(g)
    expect(r.contest.map((c) => c.unit.uid)).toContain('A-Marine')
  })
  it('적이 경합하지 않으면 인구수 0인 유닛도 점령한다', () => {
    let g = setup()
    g = withModels(g, 'B-Zergling', [{ id: 901, x: 11, y: 7 }])
    expect(resolveMarkers(g)[0].after).toBe('B')
  })
  it('합계가 같으면 점령권이 바뀌지 않는다', () => {
    let g = setup()
    g = { ...g, markerControl: { 5: 'B' } }
    g = place(g, 'A-Marauder', 12, 10.5)
    g = place(g, 'B-Roach', 12, 5.5)
    const [r] = resolveMarkers(g)
    expect(r.totals).toEqual({ A: 1, B: 1 })
    expect(r.after).toBe('B')
  })
})

describe('교대 활성화와 패스 (8.2, 8.4.2)', () => {
  it('8.4.1·8.6.2: 먼저 패스한 쪽이 다음 단계 선공 마커를 가져간다', () => {
    let g = startFirstRound(setup(), 'B')
    expect(g.phase).toBe('movement')
    expect(g.turn).toBe('B')
    g = place(g, 'B-Zergling', 6, 3)
    g = finishActivation(g, 'B-Zergling')
    expect(g.turn).toBe('A')
    g = pass(g, 'A')
    g = advance(g)
    expect(g.turn).toBe('B')
    g = place(g, 'B-Roach', 18, 3)
    g = finishActivation(g, 'B-Roach')
    // 남은 유닛이 없어도 저그에게 차례가 와서 직접 패스한다
    expect(g.phase).toBe('movement')
    expect(g.turn).toBe('B')
    g = advance(pass(g, 'B'))
    expect(g.phase).toBe('assault')
    expect(g.firstPlayer).toBe('A')
    // 테란은 전장에 유닛이 없어 활성화할 유닛이 없지만 차례는 받는다 (패스만 가능)
    expect(eligibleUnits(g, 'A')).toHaveLength(0)
    expect(g.turn).toBe('A')
  })
})

describe('자동 상대', () => {
  it('저글링 8기도 진입 경계 안쪽 4″ 안에 대형을 갖춰 전개한다', () => {
    const g = startFirstRound(setup(), 'B')
    const plan = aiPlan(g, 'B')
    expect(plan.kind).toBe('deploy')
    if (plan.kind !== 'deploy') return
    expect(checkDeploy(g, getUnit(g, plan.unit), plan.models).ok).toBe(true)
    expect(aiOptions(g, 'B').some((o) => o.plan.kind === 'deploy' && o.plan.unit === 'B-Zergling')).toBe(true)
  })
  it('할 만한 행동이 없으면 위치 사수 대신 패스해서 선공 마커를 노린다 (8.2.1)', () => {
    let g = setup()
    g = place(g, 'B-Zergling', 12, 6.5)
    g = place(g, 'B-Roach', 12, 10)
    // 공세 단계, 이미 마커 위에 있고 전장에 적이 없어 쏘거나 돌격할 대상도, 더 나은 자리도 없다
    g = { ...g, phase: 'assault', turn: 'B', passed: [] }
    expect(aiPlan(g, 'B').kind).toBe('pass')
  })
  it('행동마다 가중치를 주고, 이득이 큰 사격이 더 자주 뽑힌다', () => {
    let g = setup()
    g = place(g, 'A-Marine', 12, 12)
    g = place(g, 'B-Roach', 12, 6)
    g = { ...g, phase: 'assault', turn: 'A', passed: [] }
    const opts = aiOptions(g, 'A')
    expect(opts.some((o) => o.plan.kind === 'shoot' && o.weight > 0)).toBe(true)
    expect(opts.every((o) => o.weight > 0)).toBe(true)
  })
})

describe('타원형 베이스 (2.3, 4.1)', () => {
  const hb = baseOf(hydralisk) // 40×100mm
  const mb = baseOf(marine)
  it('카드의 타원 크기를 긴 쪽·짧은 쪽 절반으로 읽는다', () => {
    expect(hb.a).toBeCloseTo(100 / 25.4 / 2, 5)
    expect(hb.b).toBeCloseTo(40 / 25.4 / 2, 5)
  })
  it('거리는 방향에 따라 달라진다: 긴 쪽 끝과 옆면', () => {
    const h = { x: 0, y: 0, rot: 0 } // 긴 쪽이 x축
    // x축 방향: 중심에서 5″ − 긴 반지름 − 해병 반지름
    expect(baseDist(h, hb, { x: 5, y: 0 }, mb)).toBeCloseTo(5 - hb.a - mb.a, 3)
    // y축 방향: 중심에서 5″ − 짧은 반지름 − 해병 반지름
    expect(baseDist(h, hb, { x: 0, y: 5 }, mb)).toBeCloseTo(5 - hb.b - mb.a, 3)
    // 90° 돌리면 반대가 된다
    expect(baseDist({ ...h, rot: Math.PI / 2 }, hb, { x: 5, y: 0 }, mb)).toBeCloseTo(5 - hb.b - mb.a, 3)
  })
  it('타원끼리도 나란히 놓으면 옆면 사이를 잰다', () => {
    const a = { x: 0, y: 0, rot: Math.PI / 2 }
    const b = { x: 2, y: 0, rot: Math.PI / 2 }
    expect(baseDist(a, hb, b, hb)).toBeCloseTo(2 - 2 * hb.b, 2)
    expect(baseDist(a, hb, { x: 1, y: 0, rot: Math.PI / 2 }, hb)).toBeLessThan(0)
  })
  it('완전히 들어온: 타원의 가장 먼 끝까지 3″ 안이어야 한다', () => {
    const lead = { x: 0, y: 0, rot: Math.PI / 2 }
    // 같은 방향으로 옆에 3″ 떨어진 타원: 가장 먼 점은 옆면에서 3″
    expect(farthestFrom({ x: 3, y: 0, rot: Math.PI / 2 }, hb, lead, hb)).toBeCloseTo(3, 2)
    // 직각으로 돌려 놓으면 긴 쪽 끝이 더 멀어진다
    expect(farthestFrom({ x: 3, y: 0, rot: 0 }, hb, lead, hb)).toBeGreaterThan(3.5)
  })
  it('제자리에서 돌려도 베이스 끝이 움직인 거리만큼 이동으로 친다 (8.5.3)', () => {
    const from = { x: 0, y: 0, rot: 0 }
    expect(maxTravel(from, { x: 0, y: 0, rot: Math.PI / 2 }, hb)).toBeCloseTo(Math.SQRT2 * hb.a, 1)
  })
  it('히드라 2기가 진입 경계로 전개하고 자동으로 대형을 갖춘다', () => {
    const g = newGame(config, [
      { side: 'A', card: marine, models: 6 },
      { side: 'B', card: hydralisk, models: 2 },
    ])
    const h = getUnit(g, 'B-Hydralisk')
    expect(speedOf(h)).toBe(4)
    const lead = { id: h.models[0].id, x: 12, y: 4 - hb.a, rot: Math.PI / 2 }
    expect(checkLead(g, h, lead, 'deploy').ok).toBe(true)
    expect(checkLead(g, h, { ...lead, y: lead.y + 0.3 }, 'deploy').ok).toBe(false)
    const all = autoPlaceRest(g, h, [lead])
    expect(all).toHaveLength(2)
    expect(checkDeploy(g, h, all).ok).toBe(true)
  })
})

describe('대형 거리 (4.4, 분대)', () => {
  it('분대 능력이 있는 저글링은 수평 대형이 4″', () => {
    const g = setup()
    const z = getUnit(g, 'B-Zergling')
    expect(cohesionOf(z)).toBe(4)
    expect(cohesionOf(getUnit(g, 'A-Marine'))).toBe(3)
  })
})

describe('속도 (5.1)', () => {
  it('분할된 속도는 모형이 한 기만 남으면 두 번째 수치를 쓴다', () => {
    const g = setup()
    const m = getUnit(g, 'A-Marine')
    expect(speedOf(m)).toBe(4)
    expect(speedOf({ ...m, models: m.models.slice(0, 1) })).toBe(7)
  })
})

describe('돌격 경로 (8.7.7, 8.5.3)', () => {
  it('대표 모형은 적 모형을 넘어가지 못하고 돌아가며, 실제 경로 길이를 잰다', () => {
    let g = setup()
    const mar = getUnit(g, 'A-Marine')
    // 테란 해병 6기를 가로로 빈틈없이 세워 벽을 만든다 (y = 7)
    g = withModels(g, 'A-Marine', mar.models.map((m, i) => ({ ...m, x: 9.5 + i * 1.0, y: 7 })))
    // 불곰 1기는 벽 바로 뒤 (y = 4)
    const mrd = getUnit(g, 'A-Marauder')
    g = withModels(g, 'A-Marauder', [{ ...mrd.models[0], x: 12, y: 4 }])
    // 저글링 1기는 벽 앞 (y = 10)
    const z = getUnit(g, 'B-Zergling')
    g = withModels(g, 'B-Zergling', [{ ...z.models[0], x: 12, y: 10 }])
    const zl = getUnit(g, 'B-Zergling')
    const target = getUnit(g, 'A-Marauder')
    const straight = Math.hypot(0, 6) - zl.r - target.r - 1
    const need = chargeNeed(g, zl, target, 14)
    expect(need).toBeGreaterThan(straight + 1)
    const placed = chargePlacement(g, zl, target, 14)
    expect(placed).not.toBeNull()
    // 해병 벽의 교전 범위(1″) 안에서 끝나지 않는다
    const wall = getUnit(g, 'A-Marine')
    for (const m of placed!) for (const n of wall.models) expect(Math.hypot(m.x - n.x, m.y - n.y) - zl.r - wall.r).toBeGreaterThanOrEqual(1 - 1e-6)
  })
})

describe('승점 획득 (8.9.2, 최전선)', () => {
  it('1라운드는 파괴한 인구수만, 2라운드부터 점령 마커 1점 + 이번 라운드에 빼앗으면 2점 더', () => {
    let g = setup()
    g = { ...g, round: 1, markerControl: { 5: 'A' } }
    expect(roundScore(g).total).toEqual({ A: 0, B: 0 })
    g = { ...g, round: 2 }
    expect(roundScore(g).total.A).toBe(1)
    // B가 이번 라운드에 A에게서 빼앗음
    g = applyMarkerControl({ ...g, markerControl: { 5: 'A' } }, [{ n: 5, totals: { A: 0, B: 1 }, contest: [], before: 'A', after: 'B' }])
    const s = roundScore(g)
    expect(s.total).toEqual({ A: 0, B: 3 })
    expect(s.manual).toBe(false)
  })
})

describe('돌격 뒤 나머지 모형 (8.7.7 4단계, 8.8.1)', () => {
  it('교전 범위에 못 드는 모형은 전투열 아군에 붙여 지원열을 만든다', () => {
    let g = newGame(config, [
      { side: 'A', card: marine, models: 6 },
      { side: 'B', card: zergling, models: 12 },
    ])
    g = place(g, 'A-Marine', 12, 11)
    g = place(g, 'B-Zergling', 12, 4)
    const ms = chargePlacement(g, getUnit(g, 'B-Zergling'), getUnit(g, 'A-Marine'), 10)
    expect(ms).not.toBeNull()
    const g2 = placeUnit(g, 'B-Zergling', ms!)
    expect(meleeAttackers(g2, getUnit(g2, 'B-Zergling'), getUnit(g2, 'A-Marine'))).toBe(12)
  })
})

describe('대열 정비 (8.8.1 1단계)', () => {
  it('대표 모형은 3″ 안에서 적에게 더 가까워져야 하고, 나머지는 다가붙는다', () => {
    let g = newGame(config, [
      { side: 'A', card: marine, models: 6 },
      { side: 'B', card: zergling, models: 12 },
    ])
    g = place(g, 'A-Marine', 12, 11)
    // 교전 중(1″ 안)이지만 베이스 접촉은 없는 자리
    let y = 4
    for (; y < 11; y += 0.05) {
      const t = place(g, 'B-Zergling', 12, y)
      if (unitDist(getUnit(t, 'B-Zergling'), getUnit(t, 'A-Marine')) <= 0.6) break
    }
    g = place(g, 'B-Zergling', 12, y)
    const z = getUnit(g, 'B-Zergling')
    const before = meleeAttackers(g, z)
    const lead = z.models[0]
    expect(checkPileInLead(g, z, { ...lead, y: lead.y - 1 }).ok).toBe(false)
    const to = { ...lead, y: lead.y + 0.55 }
    expect(checkPileInLead(g, z, to).ok).toBe(true)
    const out = pileInPlacement(g, z, to)
    expect(out).not.toBeNull()
    const g2 = placeUnit(g, 'B-Zergling', out!)
    expect(meleeAttackers(g2, getUnit(g2, 'B-Zergling'))).toBeGreaterThanOrEqual(before)
    expect(checkPileInLead(g, z, { ...lead, y: lead.y + 4 }).ok).toBe(false)
  })
})

describe('게임 종료 확인 (8.9.3)', () => {
  it('임무 카드의 특수 승리 조건: 승점 차이가 기준 이상이면 즉시 끝난다', () => {
    const g = setup()
    expect(specialWinLead(g)).toBe(8)
    expect(scoreRound(g, { A: 7, B: 0 }).phase).not.toBe('gameOver')
    expect(scoreRound(g, { A: 8, B: 0 }).phase).toBe('gameOver')
  })
  it('승점을 어디서 몇 점 얻었는지 라운드별로 남긴다', () => {
    const g = { ...setup(), round: 2 }
    const next = scoreRound(g, { A: 3, B: 1 }, [
      { side: 'A', ko: '파괴한 적 인구수 2', en: 'x', vp: 2 },
      { side: 'A', ko: '마커 5 점령', en: 'y', vp: 1 },
      { side: 'B', ko: '파괴한 적 인구수 0', en: 'z', vp: 0 },
    ])
    expect(next.vpLog).toEqual([
      { round: 2, side: 'A', ko: '파괴한 적 인구수 2', en: 'x', vp: 2 },
      { round: 2, side: 'A', ko: '마커 5 점령', en: 'y', vp: 1 },
      { round: 2, side: 'B', ko: '직접 입력', en: 'Entered by hand', vp: 1 },
    ])
  })
})

describe('대표 모형 경로 (8.5.3 1단계)', () => {
  it('적 모형은 통과할 수 없고, 같은 유닛 모형은 통과할 수 있다', () => {
    let g = newGame(config, [
      { side: 'A', card: marine, models: 6 },
      { side: 'B', card: zergling, models: 12 },
    ])
    g = place(g, 'A-Marine', 12, 11)
    g = place(g, 'B-Zergling', 12, 4)
    const m = getUnit(g, 'A-Marine')
    const z = getUnit(g, 'B-Zergling')
    const lead = m.models[0]
    const zl = z.models[0]
    // 저글링 너머로 곧게 가면 막힌다
    const beyond = { ...lead, x: zl.x + (zl.x - lead.x) * 0.3, y: zl.y + (zl.y - lead.y) * 0.3 }
    expect(pathBlocker(g, m, lead, beyond)).not.toBeNull()
    // 같은 유닛 모형 위로 지나가는 건 된다
    const other = m.models[m.models.length - 1]
    const past = { ...lead, x: other.x + (other.x - lead.x), y: other.y + (other.y - lead.y) }
    expect(pathBlocker(g, m, lead, past)).toBeNull()
  })
})

describe('무기 키워드·보호막·업그레이드 (11장)', () => {
  const kwWeapon = (keyword: { name: string; suffix?: string }[], over: Partial<WeaponProfile['stat']> = {}): WeaponProfile => ({
    kind: 'weapon',
    id: 'test-gun',
    name: { en: 'Test', ko: '테스트' },
    phase: 'Assault',
    stat: { rng: 8, tgt: 'Ground', roa: 1, hit: '4+', surge: [], sDie: '-', dmg: 1, keyword, ...over },
  })
  it('장거리 사격: 기본 사거리 밖 모형은 명중 -1로 따로 굴린다', () => {
    let g = setup()
    g = withModels(g, 'A-Marine', [{ id: 701, x: 2, y: 2 }, { id: 702, x: 2, y: 15 }])
    g = withModels(g, 'B-Roach', [{ id: 703, x: 2, y: 4 }])
    const w = kwWeapon([{ name: 'LONG RANGE', suffix: '(18")' }])
    const r = rollAttack(g, 'A-Marine', 'B-Roach', w, 'ranged', () => 0.5)
    expect(r.models).toBe(2)
    expect(r.longRange).toBe(1)
    expect(r.hitTargets).toEqual([4, 5])
  })
  it('치명타: 방어 주사위 풀에서 X개를 바로 피해로', () => {
    let g = setup()
    g = withModels(g, 'A-Marine', [{ id: 711, x: 2, y: 2 }])
    g = withModels(g, 'B-Roach', [{ id: 712, x: 2, y: 4 }])
    const r = rollAttack(g, 'A-Marine', 'B-Roach', kwWeapon([{ name: 'CRITICAL HIT', suffix: '(2)' }], { roa: 3 }), 'ranged', () => 0.99)
    expect(r.hits).toBe(3)
    expect(r.critical).toBe(2)
    expect(r.surged).toBe(2)
    expect(r.defDice).toHaveLength(1)
  })
  it('점사: 제거 수 상한을 넘는 피해는 버린다', () => {
    const z = getUnit(setup(), 'B-Zergling')
    expect(allocateDamage(z, 5, 2)).toEqual({ removed: 2, marker: 0 })
  })
  it('보호막: 첫 모형 체력에 더한다', () => {
    const z = { ...getUnit(setup(), 'B-Zergling'), shielded: true, card: { ...getUnit(setup(), 'B-Zergling').card, stat: { ...getUnit(setup(), 'B-Zergling').card.stat, shld: 2 } } }
    expect(allocateDamage(z, 2)).toEqual({ removed: 0, marker: 2 })
    expect(allocateDamage(z, 3)).toEqual({ removed: 1, marker: 0 })
  })
  it('keywords-1 / 중화기는 교전 중에 쏠 수 없고, 저격은 교전 중인 적을 노릴 수 있다', () => {
    let g = setup()
    g = withModels(g, 'A-Marine', [{ id: 721, x: 5, y: 5 }])
    g = withModels(g, 'B-Zergling', [{ id: 722, x: 5, y: 6.5 }])
    g = withModels(g, 'A-Marauder', [{ id: 723, x: 12, y: 6 }])
    expect(rangedTargetProblem(g, getUnit(g, 'A-Marine'), getUnit(g, 'B-Zergling'), kwWeapon([{ name: 'BULKY' }]))).not.toBeNull()
    expect(rangedTargetProblem(g, getUnit(g, 'A-Marauder'), getUnit(g, 'B-Zergling'), kwWeapon([]))).not.toBeNull()
    expect(rangedTargetProblem(g, getUnit(g, 'A-Marauder'), getUnit(g, 'B-Zergling'), kwWeapon([{ name: 'PINPOINT' }]))).toBeNull()
  })
  it('5.2 로스터 업그레이드: FOR 무기를 바꿔 끼운다 (전문가 무기 아닌 것)', () => {
    const up = marine.upgrades.find((u) => u.forId && u.ability.kind === 'weapon' && !u.ability.stat.keyword.some((k) => k.name === 'SPECIALIST'))
    expect(up).toBeTruthy()
    if (!up) return
    const g = newGame(config, [{ side: 'A', card: marine, models: 4, upgrades: [{ ability: up.ability, forId: up.forId }] }])
    const ids = getUnit(g, 'A-Marine').card.abilities.map((a) => a.id)
    expect(ids).toContain(up.ability.id)
    expect(ids).not.toContain(up.forId)
  })
})

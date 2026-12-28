/**
 * AI 파괴자·갑충탄 (사용자 2026-12-24: "AI가 파괴자를 너무 못 써서 한 대도 맞은 적이 없다"는 피드백)
 */
import { describe, expect, it } from 'vitest'
import { reaver } from '../data/protoss/units/reaver'
import { scarab } from '../data/protoss/units/scarabs'
import { marine } from '../data/terran/units/marine'
import { zergling } from '../data/zerg/units/zergling'
import { marauder } from '../data/terran/units/marauder'
import { siegeTank } from '../data/terran/units/siegeTank'
import { nexus } from '../data/protoss/tactical/nexus'
import { setAiParams } from './aiParams'
import { MISSION_CARDS } from '../data/scenario'
import type { WeaponProfile } from '../types'
import { activeOptions, addFlag, applyActive, formation, getUnit, newGame, placeUnit, rollAttack, seeded, updateUnit, type Game, type GameConfig, type UnitSetup } from '.'
import { aiAfterAction, aiOptions, scarabDanger } from './ai'
import { cardPlan, spendsClaim } from './cardPlan'
import { NEED_TRI } from './protoss'
import { isEngaged, unitDist } from './geometry'

const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const PAY = { id: 'pay', resource: 1, isUnique: false, cardAbilities: [], name: { ko: '자원', en: 'Resource' } } as never
function setup(units: UnitSetup[]): Game {
  const config: GameConfig = {
    board: { w: 30, h: 30 },
    markers: [{ n: 5, x: 28, y: 2 }],
    mission: { id: 'frontlines', name: frontlines.name, side: frontlines.sides.skirmish },
    players: { A: { name: 'P', race: 'Protoss' }, B: { name: 'T', race: 'Terran' } },
  }
  return { ...newGame(config, units, { A: [PAY, PAY, PAY], B: [PAY, PAY, PAY] }), phase: 'movement', turn: 'A' }
}
/** 연결체(전략 소환) 카드를 든 프로토스 */
function setupWith(units: UnitSetup[]): Game {
  const g = setup(units)
  const n = newGame(g.config, units, { A: [nexus as never, PAY, PAY], B: [PAY, PAY, PAY] })
  return { ...g, cards: n.cards }
}
const put = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const opt = (g: Game, uid: string, id: string) => activeOptions(g, uid).filter((o) => o.ability.id === id)
const newPhase = (g: Game, phase: Game['phase']): Game => ({ ...g, phase, turn: 'A', passed: [], units: g.units.map((u) => ({ ...u, activated: false })) })

describe('AI 갑충탄', () => {
  it('다음 공세에 돌격으로 닿을 만한 적이 있을 때 소환한다 (멀면 아낀다: 게임당 1회)', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = updateUnit(put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 13), 'B-Marine', { activated: true })
    expect(opt(g, 'A-Reaver', 'Scarab')[0].weight).toBeGreaterThan(1)
    const far = put(g, 'B-Marine', 3, 2)
    expect(opt(far, 'A-Reaver', 'Scarab')[0].weight).toBeLessThan(0.1)
  })

  it('교전 중인 파괴자도 공세 단계에 기다리기로 활성화해 갑충탄 차례를 연다 (예전엔 패스해서 갑충탄이 그냥 사라짐)', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: zergling, models: 4 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(put(g, 'A-Reaver', 15, 20), 'B-Zergling', 4, 4), 'B-Marine', 24, 12)
    g = applyActive(g, opt(g, 'A-Reaver', 'Scarab')[0])
    expect(g.units.some((u) => u.card.id === scarab.id && u.onField)).toBe(true)
    // 소환한 뒤 저글링이 파괴자에 붙었다
    g = newPhase(put(g, 'B-Zergling', 15, 15.3), 'assault')
    expect(isEngaged(g, getUnit(g, 'A-Reaver'))).toBe(true)
    const hold = aiOptions(g, 'A').find((o) => o.plan.kind === 'hold' && o.plan.unit === 'A-Reaver')
    expect(hold?.weight).toBeGreaterThan(0)
  })

  it('근접 폭발: 붙일 자리가 없어 교전 범위 밖이어도 그 자리에서 근접 공격한다', () => {
    let g = setup([{ side: 'A', card: scarab, models: 1 }, { side: 'B', card: marine, models: 1 }])
    g = put(put(g, 'A-Scarab', 15, 15), 'B-Marine', 15, 11.6)
    const sc = getUnit(g, 'A-Scarab')
    expect(unitDist(sc, getUnit(g, 'B-Marine'))).toBeGreaterThan(1)
    expect(unitDist(sc, getUnit(g, 'B-Marine'))).toBeLessThanOrEqual(2)
    const w = scarab.abilities.find((a): a is WeaponProfile => a.kind === 'weapon')!
    expect(rollAttack(g, sc.uid, 'B-Marine', w, 'melee', seeded(1)).models).toBe(0)
    const boom = addFlag(g, sc.uid, 'explode')
    expect(rollAttack(boom, sc.uid, 'B-Marine', w, 'melee', seeded(1)).models).toBe(1)
  })
})

describe('아케이드 리버 (사용자 2026-12-27: 전개하자마자 갑충탄, 곧바로 예비 병력으로)', () => {
  const army = () => {
    let g = setupWith([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 6 }, { side: 'B', card: marauder, models: 2 }, { side: 'B', card: siegeTank, models: 1 }])
    g = put(put(put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 13), 'B-Marauder', 10, 14), 'B-Siege Tank', 20, 8)
    // 적은 이번 이동 단계에 이미 움직였다 (아직 안 움직인 적은 갑충탄을 보고 피한다: 80% 보장이 안 된다)
    return { ...g, units: g.units.map((u) => (u.side === 'B' ? { ...u, activated: true } : u)) }
  }
  const recall = (g: Game) => activeOptions(g, 'A-Reaver').find((o) => o.ability.id === 'Strategic Recall')

  it('전개(행동) 직후 닿을 적이 있으면 그 자리에서 갑충탄을 쏜다 (전엔 다음 라운드로 미뤘다)', () => {
    const g = army()
    expect(aiAfterAction(g, 'A-Reaver')?.ability.id).toBe('Scarab')
    // 닿을 적이 없으면 아낀다
    const far = put(put(put(put(g, 'A-Reaver', 3, 27), 'B-Marine', 27, 3), 'B-Marauder', 24, 2), 'B-Siege Tank', 27, 7)
    expect(aiAfterAction(far, 'A-Reaver')?.ability.id).not.toBe('Scarab')
    setAiParams({ A: { arcade: 0 } })
    try {
      expect(aiAfterAction(g, 'A-Reaver')?.ability.id).not.toBe('Scarab')
    } finally {
      setAiParams({})
    }
  })

  it('갑충탄을 날린 리버가 많이 맞을 자리면 전략 소환으로 뺀다. 쏘기 전·안전할 때·마커 곁·마지막 라운드에는 안 뺀다', () => {
    const g = army()
    expect(recall(g)?.weight ?? 0).toBeLessThanOrEqual(0)
    const fired = applyActive(g, opt(g, 'A-Reaver', 'Scarab')[0])
    expect(recall(fired)!.weight).toBeGreaterThan(1)
    // 맞을 적이 멀면 그대로 둔다
    const safe = put(put(put(put(fired, 'A-Reaver', 3, 27), 'B-Marine', 27, 3), 'B-Marauder', 24, 2), 'B-Siege Tank', 27, 7)
    expect(recall(safe)!.weight).toBeLessThanOrEqual(0)
    // 마커를 장악할 수 있으면 남는다
    const fewer = put(put(fired, 'B-Marauder', 2, 2), 'B-Siege Tank', 5, 2)
    const onMarker = { ...fewer, config: { ...fewer.config, markers: [{ n: 5, x: 15, y: 27 }] } }
    expect(recall(fewer)!.weight).toBeGreaterThan(0.5)
    expect(recall(onMarker)!.weight).toBeLessThan(recall(fewer)!.weight)
    // 마지막 라운드
    expect(recall({ ...fired, round: fired.config.mission.side.length })!.weight).toBeLessThanOrEqual(0)
  })

  it('초소형 공장은 다시 쏠 적이 있을 때만 PE를 쓴다', () => {
    let g = army()
    g = updateUnit(g, 'A-Reaver', { gameUsed: ['Scarab'] })
    expect(opt(g, 'A-Reaver', 'Microfactory')[0].weight).toBeGreaterThan(1)
    const far = put(put(put(put(g, 'A-Reaver', 3, 27), 'B-Marine', 27, 3), 'B-Marauder', 24, 2), 'B-Siege Tank', 27, 7)
    expect(opt(far, 'A-Reaver', 'Microfactory')[0].weight).toBeLessThanOrEqual(0)
  })
})

describe('아케이드 리버: 그럴 만한 상황 (사용자 2026-12-27)', () => {
  it('전개 자리: 고가치 적(공성 전차)을 갑충탄으로 노릴 수 있는 자리를 더 쳐준다', () => {
    let g = setupWith([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }, { side: 'B', card: siegeTank, models: 1 }])
    // 해병은 멀리, 공성 전차는 오른쪽 앞
    g = put(put(g, 'B-Marine', 3, 3), 'B-Siege Tank', 24, 15)
    g = updateUnit(g, 'B-Siege Tank', { activated: true })
    const deploys = (x: Game) => aiOptions(x, 'A').filter((o) => o.plan.kind === 'deploy' && o.plan.unit === 'A-Reaver')
    const top = (x: Game) => deploys(x).sort((a, b) => b.weight - a.weight)[0]
    const tankDist = (o: ReturnType<typeof top>) => (o.plan.kind === 'deploy' ? Math.hypot(o.plan.models[0].x - 24, o.plan.models[0].y - 15) : 99)
    setAiParams({ A: { arcade: 0 } })
    let off
    try {
      off = top(g)
    } finally {
      setAiParams({})
    }
    const on = top(g)
    expect(on.weight).toBeGreaterThan(off.weight)
    expect(tankDist(on)).toBeLessThan(13)
    expect(tankDist(off)).toBeGreaterThan(tankDist(on))
  })
})

describe('80%를 보장할 때만 갑충탄 (사용자 2026-12-28: 파괴자가 너무 멍청하다는 피드백)', () => {
  /** 파괴자 (15,24), 이미 움직인 해병 분대가 dist″ 앞. PE 카드 pe장 */
  const at = (dist: number, pe: number, moved = true) => {
    const config = setup([]).config
    let g: Game = { ...newGame(config, [{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }], { A: Array(pe).fill(PAY), B: [] }), phase: 'movement', turn: 'A' }
    g = put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 15, 24 - dist)
    return moved ? updateUnit(g, 'B-Marine', { activated: true }) : g
  }
  const w = (g: Game) => opt(g, 'A-Reaver', 'Scarab')[0]?.weight ?? 0

  it('그냥으로 80%가 안 되는 거리면 쏘지 않는다. PE가 있어 공성 측량으로 80%가 되면 쏜다', () => {
    expect(w(at(12, 0))).toBeGreaterThan(1)
    expect(w(at(17, 0))).toBeLessThan(0.1)
    expect(w(at(17, 1))).toBeGreaterThan(1)
    expect(w(at(21, 1))).toBeLessThan(0.1)
  })

  it('아직 움직이지 않은 적은 피할 수 있어 노리지 않는다. 공성 모드 전차처럼 못 비키는 적은 노린다', () => {
    expect(w(at(10, 1, false))).toBeLessThan(0.1)
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: siegeTank, models: 1 }])
    g = put(put(g, 'A-Reaver', 15, 24), 'B-Siege Tank', 15, 13)
    expect(w(g)).toBeLessThan(0.1)
    g = updateUnit(g, 'B-Siege Tank', { statuses: [...(getUnit(g, 'B-Siege Tank').statuses ?? []), 'SIEGE MODE'] })
    expect(w(g)).toBeGreaterThan(1)
  })

  it('공성 측량을 믿고 쏘면 PE 1을 공세 단계까지 남겨 두고, 공세 단계에 공성 측량을 쓴다', () => {
    let g = applyActive(at(17, 1), opt(at(17, 1), 'A-Reaver', 'Scarab')[0])
    const sc = g.units.find((u) => u.card.id === scarab.id && u.onField)!
    expect(sc.flags).toContain(NEED_TRI)
    const claim = cardPlan(g, 'A').find((c) => c.reserve)
    expect(claim?.units).toEqual(['A-Reaver'])
    // 다른 유닛이 그 PE를 비용으로 내면 잃는 게 크고, 파괴자가 공성 측량에 내면 잃는 게 없다
    expect(spendsClaim(g, 'A', [claim!.card], undefined, { unit: 'A-Other', ability: 'X' })).toBeGreaterThan(1)
    expect(spendsClaim(g, 'A', [claim!.card], undefined, { unit: 'A-Reaver', ability: 'Siege Triangulation' })).toBe(0)
    g = newPhase(g, 'assault')
    expect(opt(g, 'A-Reaver', 'Siege Triangulation')[0].weight).toBeGreaterThan(1.5)
  })

  it('이미 80% 넘게 닿는 갑충탄에는 공성 측량을 아낀다', () => {
    let g = applyActive(at(11, 1), opt(at(11, 1), 'A-Reaver', 'Scarab')[0])
    expect(g.units.find((u) => u.card.id === scarab.id && u.onField)!.flags ?? []).not.toContain(NEED_TRI)
    expect(cardPlan(g, 'A').some((c) => c.reserve)).toBe(false)
    g = newPhase(g, 'assault')
    expect(opt(g, 'A-Reaver', 'Siege Triangulation')[0].weight).toBeLessThan(0.1)
  })
})

describe('적 갑충탄 피하기 (사용자 2026-12-28: 회피 3+라 쏴서 떨구기 어렵다)', () => {
  const field = () => {
    let g = setup([{ side: 'A', card: scarab, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Scarab', 15, 22), 'B-Marine', 15, 14)
    // 마커는 해병 옆쪽: 그냥이면 갑충탄 쪽으로도 가지만 피하면 먼 쪽으로
    return { ...g, turn: 'B' as const, config: { ...g.config, markers: [{ n: 5, x: 9, y: 17 }] } }
  }
  it('닿을 만한 자리일수록 크게 깎고, 닿지 않는 자리는 깎지 않는다', () => {
    const g = field()
    const m = getUnit(g, 'B-Marine')
    const at = (dy: number) => scarabDanger(g, m, m.models.map((x) => ({ ...x, y: x.y + dy })))
    expect(at(0)).toBeGreaterThan(at(-5))
    expect(at(-5)).toBeGreaterThan(0)
    expect(at(-10)).toBe(0)
    // 공세 단계에 이미 돌격한 갑충탄은 위험이 아니다
    const done = updateUnit({ ...g, phase: 'assault' }, 'A-Scarab', { activated: true })
    expect(scarabDanger(done, m, m.models)).toBe(0)
  })
  it('이동 단계: 갑충탄이 닿는 자리에서 비켜서는 수를 크게 쳐준다', () => {
    const g = field()
    const moves = (x: Game) => aiOptions(x, 'B').filter((o) => o.plan.kind === 'move' && o.plan.unit === 'B-Marine')
    const danger = (o: ReturnType<typeof aiOptions>[number]) => (o.plan.kind === 'move' ? scarabDanger(g, getUnit(g, 'B-Marine'), o.plan.models) : 99)
    const safe = (x: Game) => moves(x).filter((o) => danger(o) < 3).reduce((n, o) => Math.max(n, o.weight), 0)
    setAiParams({ B: { dodgeScarab: 0 } })
    let off
    try {
      off = moves(g)
    } finally {
      setAiParams({})
    }
    const offSafe = off.filter((o) => danger(o) < 3).reduce((n, o) => Math.max(n, o.weight), 0)
    expect(safe(g)).toBeGreaterThan(offSafe + 3)
  })
})

describe('두 적 사이로 갑충탄 (사용자 2026-12-28: 하나가 늦게 활성화해 피해도 다른 적을 친다)', () => {
  it('한 적만으로는 80%가 안 되지만 둘 중 하나에는 닿는 자리면 그 사이로 보낸다', () => {
    let g = setup([{ side: 'A', card: reaver, models: 1 }, { side: 'B', card: marine, models: 3 }, { side: 'B', card: marauder, models: 1 }])
    g = put(put(put(g, 'A-Reaver', 15, 24), 'B-Marine', 13, 9), 'B-Marauder', 17, 9)
    g = updateUnit(updateUnit({ ...g, cards: { A: [], B: [] } }, 'B-Marine', { activated: true }), 'B-Marauder', { activated: true })
    const o = opt(g, 'A-Reaver', 'Scarab')[0]
    expect(o.weight).toBeGreaterThan(1)
    expect(o.summary.ko).toContain('사이')
    // 불곰이 멀리 있으면 해병 하나로는 모자라 아낀다
    expect(opt(put(g, 'B-Marauder', 28, 1), 'A-Reaver', 'Scarab')[0].weight).toBeLessThan(0.1)
    // 실제로 소환하면 갑충탄이 둘 사이 쪽에 선다
    const after = applyActive(g, o)
    const sc = after.units.find((u) => u.card.id === scarab.id && u.onField)!
    expect(Math.abs(sc.models[0].x - 15)).toBeLessThan(2)
  })
})

describe('갑충탄은 닿으면 돌격한다 (2026-12-28 기록: 돌격 100%인데 달리기를 골라 격추됨)', () => {
  it('공세 단계에 돌격으로 닿는 적이 있으면 돌격만 고른다', () => {
    let g = setup([{ side: 'A', card: scarab, models: 1 }, { side: 'B', card: marine, models: 3 }])
    g = put(put(g, 'A-Scarab', 15, 15), 'B-Marine', 15, 9)
    g = { ...g, phase: 'assault' }
    const kinds = aiOptions(g, 'A', 'A-Scarab').map((o) => o.plan.kind).filter((k) => k !== 'hold')
    expect(kinds.length).toBeGreaterThan(0)
    expect(kinds.every((k) => k === 'charge')).toBe(true)
  })
})

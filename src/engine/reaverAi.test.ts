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
import { aiAfterAction, aiOptions } from './ai'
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
    return g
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

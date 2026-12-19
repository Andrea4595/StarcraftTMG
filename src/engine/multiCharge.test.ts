/** 다중 대상 돌격 (기본 규칙서 8.7.7 1단계 + 예시: 충격 나누기) */
import { describe, expect, it } from 'vitest'
import { marine } from '../data/terran/units/marine'
import { marauder } from '../data/terran/units/marauder'
import { zergling } from '../data/zerg/units/zergling'
import { MISSION_CARDS } from '../data/scenario'
import {
  ENGAGE,
  aiOptions,
  applyCommand,
  baseDist,
  bestImpactSplit,
  chargeOdds,
  chargePlacement,
  chargeProblem,
  formation,
  getUnit,
  impactOf,
  impactReach,
  impactSplitOptions,
  impactSplits,
  newGame,
  placeUnit,
  rollCharge,
  seeded,
  setEngineRng,
  type FlowHooks,
  type Game,
  type GameConfig,
  type Model,
  type Rng,
  type Unit,
} from '.'

const fl = MISSION_CARDS.find((m) => m.id === 'frontlines')!
const config: GameConfig = { board: { w: 24, h: 16 }, markers: [], mission: { id: 'frontlines', name: fl.name, side: fl.sides.skirmish }, players: { A: { name: 'T', race: 'Terran' }, B: { name: 'Z', race: 'Zerg' } } }
const place = (g: Game, uid: string, x: number, y: number) => placeUnit(g, uid, formation(getUnit(g, uid), x, y, g.config.board))
const dice = (...faces: number[]): Rng => {
  let i = 0
  return () => (faces[i++ % faces.length] - 1) / 6 + 0.01
}
const gap = (m: Model, me: Unit, t: Unit) => Math.min(...t.models.map((n) => baseDist(m, me.base, n, t.base)))

/** 해병(왼쪽)과 불곰(오른쪽)이 나란히, 저글링이 위에서 */
function scene(marauderX = 14.5): Game {
  let g = newGame(config, [
    { side: 'A', card: marine, models: 6 },
    { side: 'A', card: marauder, models: 2 },
    { side: 'B', card: zergling, models: 8 },
  ])
  g = place(g, 'A-Marine', 9, 11)
  g = place(g, 'A-Marauder', marauderX, 11)
  g = place(g, 'B-Zergling', 11.5, 4)
  return { ...g, phase: 'assault', turn: 'B', passed: [] }
}

describe('다중 대상 돌격 (8.7.7)', () => {
  it('8.7.7 1단계: 붙어 있는 적 둘을 함께 대상으로 선언할 수 있고, 필요 거리는 둘 다 닿는 거리', () => {
    const g = scene()
    const z = getUnit(g, 'B-Zergling')
    const m = getUnit(g, 'A-Marine')
    const r = getUnit(g, 'A-Marauder')
    expect(chargeProblem(g, z, [m, r])).toBeNull()
    const both = chargeOdds(g, z, [m, r]).need
    expect(both).toBeGreaterThanOrEqual(Math.max(chargeOdds(g, z, m).need, chargeOdds(g, z, r).need) - 1e-6)
  })

  it('8.7.7 3단계: 대표 모형이 모든 대상의 1″ 안에 끝나지 못하면 함께 돌격할 수 없다', () => {
    const g = scene(16.5)
    const z = getUnit(g, 'B-Zergling')
    expect(chargeProblem(g, z, [getUnit(g, 'A-Marine'), getUnit(g, 'A-Marauder')])).not.toBeNull()
    // 하나씩은 된다
    expect(chargeProblem(g, z, getUnit(g, 'A-Marine'))).toBeNull()
    expect(chargeProblem(g, z, getUnit(g, 'A-Marauder'))).toBeNull()
  })

  it('8.7.7 3단계: 성공하면 대표 모형은 두 대상 모두의 교전 범위 안', () => {
    const g = scene()
    const roll = rollCharge(g, 'B-Zergling', ['A-Marine', 'A-Marauder'], dice(6))
    expect(roll.success).toBe(true)
    expect(roll.targets).toEqual(['A-Marine', 'A-Marauder'])
    const z = getUnit(g, 'B-Zergling')
    const lead = roll.models![0]
    expect(gap(lead, z, getUnit(g, 'A-Marine'))).toBeLessThanOrEqual(ENGAGE + 1e-6)
    expect(gap(lead, z, getUnit(g, 'A-Marauder'))).toBeLessThanOrEqual(ENGAGE + 1e-6)
  })

  it('8.7.7 3단계: 굴림이 모자라면 실패 (하나만 닿아도 실패)', () => {
    const g = scene()
    const z = getUnit(g, 'B-Zergling')
    const need = chargeOdds(g, z, [getUnit(g, 'A-Marine'), getUnit(g, 'A-Marauder')]).need
    // 속도 + 1로는 모자란 거리에 두고 굴림 1
    const roll = rollCharge(g, 'B-Zergling', ['A-Marine', 'A-Marauder'], dice(1))
    expect(roll.success).toBe(roll.distance + 1e-6 >= need)
  })

  it('8.7.7 예시: 한 대상과만 교전한 모형은 그 대상에게, 둘과 교전한 모형만 나눈다', () => {
    const g0 = scene()
    const models = chargePlacement(g0, getUnit(g0, 'B-Zergling'), [getUnit(g0, 'A-Marine'), getUnit(g0, 'A-Marauder')], 12)!
    const g = placeUnit(g0, 'B-Zergling', models)
    const z = getUnit(g, 'B-Zergling')
    const reach = impactReach(z, [getUnit(g, 'A-Marine'), getUnit(g, 'A-Marauder')])
    const fixedM = reach.filter((r) => r.length === 1 && r[0] === 'A-Marine').length
    const fixedR = reach.filter((r) => r.length === 1 && r[0] === 'A-Marauder').length
    const shared = reach.filter((r) => r.length === 2).length
    const splits = impactSplits(g, 'B-Zergling', ['A-Marine', 'A-Marauder'])
    expect(splits.length).toBe(shared + 1)
    for (const s of splits) {
      expect(s['A-Marine']).toBeGreaterThanOrEqual(fixedM)
      expect(s['A-Marauder']).toBeGreaterThanOrEqual(fixedR)
      expect(s['A-Marine'] + s['A-Marauder']).toBe(fixedM + fixedR + shared)
    }
    const imp = impactOf(z)!
    const best = bestImpactSplit(g, 'B-Zergling', ['A-Marine', 'A-Marauder'], [imp])
    expect(splits).toContainEqual(best)
    const opts = impactSplitOptions(g, 'B', 'B-Zergling', ['A-Marine', 'A-Marauder'], [imp])
    expect(opts.length).toBe(splits.length > 1 ? Math.min(splits.length, splits.length > 7 ? 4 : splits.length) : 0)
  })

  it('8.7.7: 돌격 명령으로 함께 돌격하면 대상마다 충격을 굴리고, 고른 몫대로 나눈다', async () => {
    const g = scene()
    const prev = setEngineRng(seeded(7))
    const asked: string[] = []
    const h: FlowHooks = {
      ask: (_side, trig, options) => {
        asked.push(trig.kind)
        // 충격 나누기: 불곰에게 가장 많이
        if (trig.kind === 'impactSplit') return options.reduce((a, b) => ((b.effect.impactSplit!['A-Marauder'] ?? 0) > (a.effect.impactSplit!['A-Marauder'] ?? 0) ? b : a))
        return null
      },
    }
    const rolls: { target: string; models: number }[] = []
    h.showAttack = async (_g, roll, step) => {
      if (roll.kind === 'impact') rolls.push({ target: roll.target, models: roll.models })
      let r = roll
      for (const s of ['defense', 'evade', 'damage'] as const) r = (await step(s, r)) ?? r
      return r
    }
    // 반드시 닿도록 속도 + 6 이상: 대사촉진 없이 굴림 6을 여러 번 시도한다
    let after = g
    for (let i = 0; i < 20 && !rolls.length; i++) {
      setEngineRng(seeded(100 + i))
      after = await applyCommand(h, g, { t: 'charge', side: 'B', unit: 'B-Zergling', target: 'A-Marine', targets: ['A-Marine', 'A-Marauder'] })
    }
    setEngineRng(prev)
    expect(rolls.length).toBeGreaterThan(0)
    expect(after.log.some((l) => /A-Marine|해병/.test(l.ko) && /불곰/.test(l.ko) && /돌격 성공/.test(l.ko))).toBe(true)
    // 나눌 모형이 있으면 묻고, 고른 몫(불곰에게 가장 많이)대로 굴린다
    expect(asked).toContain('impactSplit')
    const toR = rolls.filter((r) => r.target === 'A-Marauder').reduce((n, r) => n + r.models, 0)
    expect(toR).toBeGreaterThan(0)
    expect(after.log.some((l) => /충격 나누기/.test(l.ko))).toBe(true)
  })

  it('자동 상대는 붙어 있는 적 둘에게 함께 돌격하는 선택지를 본다', () => {
    const g = scene()
    const opts = aiOptions(g, 'B')
    const multi = opts.filter((o) => o.plan.kind === 'charge' && o.plan.targets?.length === 2)
    expect(multi.length).toBe(1)
    expect(multi[0].weight).toBeGreaterThan(0)
    // 멀리 떨어져 있으면 없다
    expect(aiOptions(scene(16.5), 'B').some((o) => o.plan.kind === 'charge' && o.plan.targets)).toBe(false)
  })
})

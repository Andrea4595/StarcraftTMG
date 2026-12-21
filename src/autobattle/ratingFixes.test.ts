import { describe, expect, it } from 'vitest'
import '../engine'
import { activeOptions, aiActivation, aiOptions, getUnit, markersInReach, seeded, setDecisionRng, setEngineRng, type AiPlan } from '../engine'
import { CONTROL_RANGE, MARKER_BASE } from '../engine/game'
import { baseDist } from '../engine/geometry'
import { hydrateSnapshot, type RatingPuzzleFile } from './ratingPuzzles'

// 사용자 테스트 판 2026-12-22 (다시보기 d65vk57264yy) AI 👎 평가를 그 판 그대로 다시 둬 본다
const files = import.meta.glob('../../scripts/bench/rating-puzzles/*.json', { eager: true, import: 'default' }) as Record<string, RatingPuzzleFile>
const rated = (id: string) => Object.entries(files).find(([k]) => k.endsWith(`${id}.json`))![1]

describe('평가 2026-12-22', () => {
  it("전개 직후 '위상'(배치 3)으로 카드를 쓰지 않는다 (아직 움직일 적에게서는 몇 인치 비켜도 숨지 못한다)", async () => {
    const f = rated('29ZySrarMAQ8NDO6VNyb')
    const g = hydrateSnapshot(f.game)
    const plans: AiPlan[] = []
    for (let t = 0; t < 3; t++) {
      setEngineRng(seeded(1000 + t))
      setDecisionRng(seeded(2000 + t))
      await aiActivation({ onDecision: (_g, _s, p) => void plans.push(p) }, g, f.side)
    }
    expect(plans.some((p) => p.kind === 'deploy')).toBe(true)
    expect(plans.some((p) => p.kind === 'ability' && p.option.ability.id === 'Phase')).toBe(false)
  }, 60_000)

  it('혈석 점멸은 쏠 수 있는 적 쪽으로, 지키던 마커를 버리지 않을 때만 쓴다', () => {
    const f = rated('gAVt6fSgUYdjStwfkpnG')
    const g = hydrateSnapshot(f.game)
    const opts = activeOptions(g, 'A-Slayer (Stalker)-2').filter((o) => o.ability.id === 'Blink' && o.target)
    // 은신한 노바·사거리 밖 드론: 그 자리에서 쏠 수 없다
    expect(opts.find((o) => o.target === 'B-Nova Stealth Mode')!.weight).toBeLessThan(0.1)
    // 의무관(평가에서 고른 대상)·불곰: 쏠 수는 있지만 지키던 마커 1을 떠난다
    expect(opts.find((o) => o.target === 'B-Medic')!.weight).toBeLessThan(0.5)
    expect(opts.find((o) => o.target === 'B-Marauder-2')!.weight).toBeLessThan(0.5)
  })

  it('거의 닿은 마커는 다음 마커 쪽 가장자리에 걸쳐 선다', () => {
    const f = rated('LHqOkz5qugRqdGDHVyCs')
    const g = hydrateSnapshot(f.game)
    const uid = 'B-Nova Stealth Mode'
    const moves = aiOptions(g, f.side, uid).filter((o) => o.plan.kind === 'move').sort((a, b) => b.weight - a.weight)
    const top = moves[0].plan as Extract<AiPlan, { kind: 'move' }>
    const m = top.models[0]
    const mk5 = { id: -1, x: 27, y: 12 }
    expect(baseDist(m, getUnit(g, uid).base, mk5, MARKER_BASE)).toBeLessThanOrEqual(CONTROL_RANGE)
    // 마커 1 (12, 12) 쪽: 지금 자리보다 가깝다
    const before = getUnit(g, uid).models[0]
    expect(Math.hypot(m.x - 12, m.y - 12)).toBeLessThan(Math.hypot(before.x - 12, before.y - 12) - 2)
  })

  it('이동 미리 보기: 그 자리면 점령 범위에 드는 마커 (노바는 지금 마커 5에서 0.03″ 모자람)', () => {
    const g = hydrateSnapshot(rated('LHqOkz5qugRqdGDHVyCs').game)
    const nova = getUnit(g, 'B-Nova Stealth Mode')
    expect(markersInReach(g, nova, nova.models)).toEqual([])
    expect(markersInReach(g, nova, [{ ...nova.models[0], x: 23.5, y: 12.5 }])).toEqual([5])
    // 공중 유닛은 점령하지 못한다
    expect(markersInReach(g, getUnit(g, 'B-Raven'), [{ ...getUnit(g, 'B-Raven').models[0], x: 27, y: 12 }])).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import type { BattleTrace, TraceUnit } from './trace'
import { buildReport, cardUsage } from './report'

const unit = (uid: string, side: 'A' | 'B', cost: number, actives: string[] = []): TraceUnit => ({
  uid, side, cardId: uid.slice(2), name: { ko: uid.slice(2), en: uid.slice(2) }, models: 4, cost, supply: 1, actives, weapons: ['gun'],
})

/** A-Strong이 매판 B-Weak을 다 잡고, A-Lazy는 능력이 후보에 나와도 안 쓴다 */
function game(i: number): BattleTrace {
  const units = [unit('A-Strong', 'A', 200), unit('A-Lazy', 'A', 210, ['Siege Mode']), unit('A-Mid', 'A', 190), unit('B-Weak', 'B', 200), unit('B-Mid', 'B', 205), unit('B-Mid2', 'B', 195)]
  return {
    id: `g${i}`, seed: i, missionId: 'frontlines', races: { A: 'Terran', B: 'Zerg' }, units,
    attacks: [
      { round: 1, phase: 'assault', kind: 'ranged', attacker: 'A-Strong', target: 'B-Weak', weapon: 'gun', damage: 8, removed: 4 },
      { round: 1, phase: 'assault', kind: 'ranged', attacker: 'B-Mid', target: 'A-Mid', weapon: 'gun', damage: 2, removed: 1 },
      { round: 1, phase: 'assault', kind: 'ranged', attacker: 'A-Mid', target: 'B-Mid', weapon: 'gun', damage: 2, removed: 1 },
      { round: 1, phase: 'assault', kind: 'ranged', attacker: 'B-Mid2', target: 'A-Lazy', weapon: 'gun', damage: 2, removed: 1 },
    ],
    decisions: [{ round: 1, phase: 'movement', side: 'A', kind: 'hold', unit: 'A-Lazy', offered: ['A-Lazy:Siege Mode'] }],
    end: units.map((u) => ({ uid: u.uid, models: u.uid === 'B-Weak' ? 0 : 3, onField: true, deployed: true })),
    vp: { A: 5, B: 2 }, winner: 'A', rounds: 4, finished: true,
  }
}

describe('리포트', () => {
  const r = buildReport(Array.from({ length: 10 }, (_, i) => game(i)))
  it('비용 대비 잘 싸운 유닛과 못 싸운 유닛을 뽑는다', () => {
    expect(r.notables.some((n) => n.cardId === 'Strong' && n.kind === 'unit' && n.ko.includes('기여도가 아주 높아요'))).toBe(true)
    expect(r.notables.some((n) => n.cardId === 'Weak' && n.ko.includes('빨리 죽어요'))).toBe(true)
  })
  it('후보에 나와도 안 쓴 능력은 AI 운용 문제로 따로 적는다', () => {
    const lazy = r.notables.filter((n) => n.cardId === 'Lazy')
    expect(lazy.some((n) => n.kind === 'ai' && n.ko.includes('Siege Mode'))).toBe(true)
    expect(lazy.find((n) => n.ko.includes('기여를 못 해요'))?.kind).toBe('ai')
  })
  it('대표 판에 시드를 단다', () => {
    expect(r.notables.find((n) => n.cardId === 'Strong')?.example?.seed).toBeTypeOf('number')
    expect(r.markdown).toContain('## 유닛별 지표')
  })
})

describe('기여도', () => {
  it('폭풍 같은 효과 처치·치유·마커 승점이 기여도에 들어간다', () => {
    const t = game(0)
    t.effects = [
      { round: 1, kind: 'damage', source: 'A-Mid', target: 'B-Mid2', amount: 4, removed: 2, supplyDelta: 1 },
      { round: 1, kind: 'heal', source: 'A-Lazy', target: 'A-Strong', amount: 2, removed: 0 },
    ]
    t.markers = [{ round: 2, n: 5, after: 'A', units: ['A-Mid'], supply: [1] }]
    t.vpLog = [{ round: 2, side: 'A', vp: 1, en: 'Marker 5 (neutral)' }]
    const r = buildReport([t], { minN: 1 })
    const mid = r.aggregates.find((a) => a.cardId === 'Mid')!
    const lazy = r.aggregates.find((a) => a.cardId === 'Lazy')!
    expect(mid.games[0].valueKilled).toBeCloseTo(205 / 4 + 195 / 2)
    expect(mid.games[0].markerVP).toBe(1)
    expect(mid.parts.marker).toBeGreaterThan(0)
    expect(lazy.parts.support).toBeCloseTo(200 * 2 / (4 * 1))
  })
})

describe('전술 카드 활용', () => {
  it('라운드 끝에 자원을 많이 남기는 종족을 AI 운용 문제로 적는다', () => {
    const traces = Array.from({ length: 6 }, (_, i) => ({
      ...game(i),
      cardRounds: [
        { round: 1, side: 'A' as const, total: 6, unused: 4 },
        { round: 1, side: 'B' as const, total: 6, unused: 0 },
      ],
    }))
    const r = buildReport(traces)
    expect(cardUsage(traces).find((c) => c.race === traces[0].races.B)?.spentAll).toBe(6)
    expect(r.notables.some((n) => n.cardId === `cards:${traces[0].races.A}` && n.kind === 'ai')).toBe(true)
    expect(r.markdown).toContain('전술 카드 활용')
  })
})

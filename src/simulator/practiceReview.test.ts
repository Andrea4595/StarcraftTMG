import { describe, expect, it } from 'vitest'
import type { ChoiceEntry, LogEntry, VpLogEntry } from '../engine'
import { reviewFacts, reviewItems } from './practiceReview'

const log = (round: number, phase: LogEntry['phase'], side: 'A' | 'B' | null, ko: string): LogEntry => ({ round, phase, side, ko, en: ko })

describe('연습 판 돌아보기', () => {
  const logs: LogEntry[] = [
    log(1, 'movement', 'B', '패스'),
    log(1, 'movement', 'A', '패스'),
    log(2, 'movement', 'A', '패스'),
    log(2, 'assault', 'B', '패스'),
    log(3, 'movement', 'A', '패스'),
    log(3, 'assault', 'B', '반응: 바퀴 · 무언가'),
  ]
  const vp: VpLogEntry[] = [
    { round: 2, side: 'A', ko: '', en: '', vp: 2, kind: 'marker' },
    { round: 2, side: 'A', ko: '', en: '', vp: 3, kind: 'kill' },
    { round: 2, side: 'B', ko: '', en: '', vp: 1, kind: 'marker' },
    { round: 3, side: 'B', ko: '', en: '', vp: 4, kind: 'kill' },
  ]
  const entries: ChoiceEntry[] = [{ r: { side: 'A', id: null } }, { r: { side: 'A', id: 'x' } }, { r: { side: 'B', id: 'y' } }]
  const attacks = [
    { attacker: 'a1', surge: { die: 'light', value: 6, applies: true } },
    { attacker: 'a1', surge: { die: 'armoured', value: 6, applies: false } },
    { attacker: 'a2', surge: null },
    { attacker: 'b1', surge: { die: 'light', value: 6, applies: false } },
  ]
  const sideOf = (uid: string) => (uid.startsWith('a') ? 'A' : 'B')

  it('기록에서 선공·상성·마커·반응 숫자를 센다', () => {
    const f = reviewFacts('A', logs, vp, entries, attacks, sideOf)
    expect(f.assaultFirst).toEqual(['B', 'A', 'A'])
    expect([f.surgeAttacks, f.surgeHits]).toEqual([2, 1])
    expect(f.markerVp).toEqual({ A: 2, B: 1 })
    expect(f.killVp).toEqual({ A: 3, B: 4 })
    expect([f.reactOffered, f.reactUsed, f.oppReactions]).toEqual([2, 1, 1])
  })

  it('네 장에 맞춰 짧은 한 줄씩, 못한 것은 다시 해 보기 대상', () => {
    const items = reviewItems('A', reviewFacts('A', logs, vp, entries, attacks, sideOf))
    expect(items.map((i) => i.lesson)).toEqual([0, 1, 2, 3])
    expect(items.map((i) => i.tone)).toEqual(['good', 'good', 'good', 'good'])
    const none = reviewItems('A', reviewFacts('A', [log(1, 'movement', 'B', '패스')], [], [{ r: { side: 'A', id: null } }], [], sideOf))
    expect(none.map((i) => i.tone)).toEqual(['tip', 'none', 'tip', 'tip'])
    expect(none[3].ko).toContain('모두 넘겼어요')
  })
})

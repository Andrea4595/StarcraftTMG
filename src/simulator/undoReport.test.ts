import { describe, expect, it } from 'vitest'
import { classify } from './undoKind'
import type { UndoEntry } from './gameRecord'

const mv = (x: number) => ({ t: 'move' as const, side: 'A' as const, unit: 'A-Marine', how: 'move' as const, models: [{ id: 0, x, y: 5 }] })
const base: Omit<UndoEntry, 'next'> = { round: 1, phase: 'movement', side: 'A', unit: 'A-Marine', card: 'marine', undone: mv(10), ms: 8000, n: 3, left: 0 }

describe('무르기 까닭 나누기', () => {
  it('빨리 무르면 잘못 누름', () => expect(classify({ ...base, ms: 900, next: mv(10.5) }).kind).toBe('잘못 누름'))
  it('조금 옮기면 위치 보정', () => expect(classify({ ...base, next: mv(10.8) }).kind).toBe('위치 보정'))
  it('멀리 옮기면 위치 다시 고름', () => expect(classify({ ...base, next: mv(15) }).kind).toBe('위치 다시 고름'))
  it('같은 그대로면 같은 선택 다시', () => expect(classify({ ...base, next: mv(10) }).kind).toBe('같은 선택 다시'))
  it('다른 명령이면 계획 바꿈', () => expect(classify({ ...base, next: { t: 'hold', side: 'A', unit: 'A-Marine' } }).kind).toBe('계획 바꿈'))
  it('달리기로 바꾸면 계획 바꿈', () => expect(classify({ ...base, next: { ...mv(10), how: 'run' } }).kind).toBe('계획 바꿈'))
  it('다음 명령이 없으면 모름', () => expect(classify(base).kind).toBe('모름'))
})

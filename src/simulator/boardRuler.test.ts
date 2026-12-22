import { describe, expect, it } from 'vitest'
import { fmtInch, nearestPair, shapeDist, type RulerShape } from './boardRuler'

const round = (x: number, y: number, r: number): RulerShape => ({ x, y, base: { a: r, b: r } })
const pt = (x: number, y: number): RulerShape => ({ x, y, base: { a: 0, b: 0 } })

describe('거리 재기 (규칙서 4.1)', () => {
  it('모형끼리는 베이스 가장자리 사이', () => {
    expect(shapeDist(round(0, 0, 0.5), round(5, 0, 0.5))).toBeCloseTo(4)
    const [p, q] = nearestPair(round(0, 0, 0.5), round(5, 0, 0.5))
    expect(p.x).toBeCloseTo(0.5)
    expect(q.x).toBeCloseTo(4.5)
  })
  it('빈 곳까지는 베이스 가장자리에서, 안쪽이면 0', () => {
    expect(shapeDist(round(0, 0, 1), pt(0, 4))).toBeCloseTo(3)
    expect(shapeDist(round(0, 0, 1), pt(0.2, 0))).toBe(0)
  })
  it('타원 베이스는 방향을 따른다', () => {
    const oval: RulerShape = { x: 0, y: 0, rot: 0, base: { a: 2, b: 1 } }
    expect(shapeDist(oval, pt(5, 0))).toBeCloseTo(3, 2)
    expect(shapeDist(oval, pt(0, 5))).toBeCloseTo(4, 2)
    const [p] = nearestPair(oval, pt(5, 0))
    expect(p.x).toBeCloseTo(2, 1)
  })
  it('거리 글씨는 0.1″ 단위로 올려 써서 N″ 이내 판단이 글씨와 같다', () => {
    expect(fmtInch(5.96)).toBe('6.0″')
    expect(fmtInch(6)).toBe('6.0″')
    expect(fmtInch(6.04)).toBe('6.1″')
    expect(fmtInch(0.01)).toBe('0″')
  })
})

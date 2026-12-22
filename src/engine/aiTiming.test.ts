import { describe, expect, it } from 'vitest'
import { measureThink, timed, timedAsync, trimTiming } from './aiTiming'

describe('AI 판단 시간 재기', () => {
  it('재는 중이 아니면 함수만 부른다', () => {
    expect(timed('x', () => 3)).toBe(3)
  })

  it('구간을 이름 경로별로 더하고, 안쪽 판단은 바깥 기록에 들어간다', async () => {
    const { value, timing } = await measureThink(async () => {
      timed('후보 만들기', () => timed('이동 후보', () => 1))
      timed('후보 만들기', () => 1)
      await timedAsync('한 수 앞 보기', async () => {
        const inner = await measureThink(async () => timed('후보 만들기', () => 2))
        expect(inner.timing).toBeNull()
      })
      return 'ok'
    })
    expect(value).toBe('ok')
    const paths = Object.fromEntries(timing!.parts.map((p) => [p.path, p.n]))
    expect(paths).toEqual({ '후보 만들기': 2, '후보 만들기 > 이동 후보': 1, '한 수 앞 보기': 1, '한 수 앞 보기 > 후보 만들기': 1 })
    expect(timing!.ms).toBeGreaterThanOrEqual(0)
    // 끝나면 다시 재지 않는다
    expect(timed('y', () => 5)).toBe(5)
  })

  it('던져도 기록 상태를 정리한다', async () => {
    await expect(measureThink(async () => timed('a', () => { throw new Error('x') }))).rejects.toThrow('x')
    const { timing } = await measureThink(async () => timed('b', () => 0))
    expect(timing!.parts.map((p) => p.path)).toEqual(['b'])
  })

  it('기록용으로 줄인다', () => {
    const t = trimTiming({ ms: 1000.04, parts: [{ path: 'a', ms: 900.06, n: 1 }, { path: 'b', ms: 5, n: 2 }] })
    expect(t).toEqual({ ms: 1000, parts: [{ path: 'a', ms: 900.1, n: 1 }] })
  })
})

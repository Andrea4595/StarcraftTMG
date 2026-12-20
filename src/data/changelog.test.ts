import { describe, expect, it } from 'vitest'
import { CHANGELOG } from './changelog'

describe('앱 업데이트 소식', () => {
  it('시뮬레이터 소식은 앱 업데이트 소식에 넣지 않는다 (시뮬레이터 자체 소식에 적는다)', () => {
    const sim = CHANGELOG.flatMap((e) => e.items).filter((i) => /시뮬레이터|simulator/i.test(i.ko + i.en))
    expect(sim.map((i) => i.ko)).toEqual([])
  })
})

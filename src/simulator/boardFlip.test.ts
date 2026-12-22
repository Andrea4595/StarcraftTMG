import { describe, expect, it } from 'vitest'
import { deploymentPresets } from './SetupScreen'
import { boardFlipFor } from './boardFlip'

const cfg = (id: string, scale: 'skirmish' | 'standard' = 'skirmish') => {
  const p = deploymentPresets(scale).find((d) => d.id === `deploy:${id}`)!
  return { zones: p.zones }
}

describe('친구와 대전 판 방향: 내 영향권이 아래', () => {
  it('영향권이 없으면 예전처럼 적색만 돌린다', () => {
    expect(boardFlipFor({}, 'A')).toBe(false)
    expect(boardFlipFor({}, 'B')).toBe(true)
  })
  it('청색 영향권이 위인 전장(차 평원)은 청색이 돌려 보고 적색은 그대로', () => {
    expect(boardFlipFor(cfg('proving-grounds'), 'A')).toBe(true)
    expect(boardFlipFor(cfg('proving-grounds'), 'B')).toBe(false)
  })
  it('모든 전개 카드에서 두 사람 중 정확히 한 명만 돌린다', () => {
    for (const scale of ['skirmish', 'standard'] as const)
      for (const p of deploymentPresets(scale)) {
        const c = { zones: p.zones }
        expect(boardFlipFor(c, 'A'), p.id).not.toBe(boardFlipFor(c, 'B'))
      }
  })
})

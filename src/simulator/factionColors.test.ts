import { describe, expect, it } from 'vitest'
import { RACE_DATA } from './races'
import { FACTION_COLORS, colorDistance, sideColors } from './factionColors'

describe('진영 카드별 플레이어 색 (협동전 팀 색)', () => {
  it('모든 진영 카드에 색이 있다', () => {
    for (const r of RACE_DATA) for (const f of r.factionCards) expect(FACTION_COLORS[f.id], f.id).toMatch(/^#[0-9a-f]{6}$/)
  })
  it('같은 종족 안의 진영끼리는 색이 구분된다', () => {
    for (const r of RACE_DATA) {
      const ids = r.factionCards.map((f) => f.id)
      for (const a of ids) for (const b of ids) if (a < b) expect(colorDistance(FACTION_COLORS[a], FACTION_COLORS[b]), `${a}/${b}`).toBeGreaterThanOrEqual(0.12)
    }
  })
  it('어떤 두 진영이 붙어도 양쪽 색이 구분된다 (같은 진영끼리도)', () => {
    const all = RACE_DATA.flatMap((r) => r.factionCards.map((f) => ({ race: r.id, f: f.id })))
    for (const x of all)
      for (const y of all) {
        const c = sideColors({ A: x.race, B: y.race }, { A: x.f, B: y.f })
        expect(colorDistance(c.A, c.B), `${x.f} vs ${y.f}`).toBeGreaterThanOrEqual(0.12)
      }
  })
  it('겹치면 적색은 빨강, 이미 빨강이면 청색이 파랑으로', () => {
    expect(sideColors({ A: 'protoss', B: 'protoss' }, { A: 'Daelaam', B: 'Daelaam' }).B).toBe('#f87171')
    expect(sideColors({ A: 'protoss', B: 'protoss' }, { A: "Tal'darim", B: "Tal'darim" })).toEqual({ A: '#4f8dff', B: '#dc2626' })
  })
  it('진영을 모르면 종족 색, 종족끼리 같으면 적색이 바뀐다', () => {
    expect(sideColors({ A: 'terran', B: 'zerg' })).toEqual({ A: '#5b9dff', B: '#c084fc' })
    expect(sideColors({ A: 'terran', B: 'terran' }).B).not.toBe('#5b9dff')
  })
})

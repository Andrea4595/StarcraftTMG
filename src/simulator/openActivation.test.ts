import { describe, expect, it } from 'vitest'
import type { ChoiceEntry } from '../engine'
import { openActivation } from './openActivation'

const c = (x: object) => ({ c: x }) as ChoiceEntry

describe('openActivation (이어 하기: 활성화 한가운데)', () => {
  it('전개 뒤 끝내기 전이면 행동을 한 것으로 본다', () => {
    const o = openActivation([c({ t: 'rollOff' }), c({ t: 'deploy', side: 'A', unit: 'a1', models: [], route: { kind: 'edge' } })])
    expect(o).toEqual({ side: 'A', unit: 'a1', acted: 'deploy', weapons: [] })
  })
  it('끝내기·패스 뒤면 열린 활성화가 없다', () => {
    expect(openActivation([c({ t: 'move', side: 'A', unit: 'a1', models: [], how: 'move' }), c({ t: 'end', side: 'A', unit: 'a1' })])).toBeNull()
    expect(openActivation([c({ t: 'pass', side: 'B' })])).toBeNull()
  })
  it('능력만 쓰고 짧은 이동(카드)은 행동이 아니다', () => {
    const o = openActivation([c({ t: 'ability', side: 'A', unit: 'a1', id: 'x' }), c({ t: 'move', side: 'A', unit: 'a1', models: [], how: 'free' })])
    expect(o?.acted).toBeNull()
  })
  it('쏜 무기를 모은다 (보조 무기)', () => {
    const o = openActivation([c({ t: 'attack', side: 'A', unit: 'a1', target: 'b1', weapon: 'w1', kind: 'ranged' }), { r: { side: 'B', id: null } }])
    expect(o).toMatchObject({ acted: 'attack', weapons: ['w1'] })
  })
  it('라운드 종료 표지 전개는 활성화가 아니다', () => {
    expect(openActivation([c({ t: 'deploy', side: 'A', unit: 'a1', models: [], route: { kind: 'drop', x: 0, y: 0 } })])).toBeNull()
  })
})

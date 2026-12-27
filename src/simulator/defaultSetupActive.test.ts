import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Roster } from '../types'
import { defaultSetup } from './SetupScreen'
import { TUTORIAL_ROSTERS } from './tutorialRosters'

/** 로스터 앱의 저장 상태를 흉내 낸다 (tmg-roster-builder-state) */
function stubStore(rosters: Roster[], activeRosterId: string | null) {
  const data: Record<string, string> = { 'tmg-roster-builder-state': JSON.stringify({ rosters, activeRosterId }) }
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => void (data[k] = v),
    removeItem: (k: string) => void delete data[k],
  })
}

const r = (id: string, base: Roster, updatedAt: number, extra: Partial<Roster> = {}): Roster => ({ ...base, id, name: id, updatedAt, ...extra })
const t1 = r('t1', TUTORIAL_ROSTERS.terran, 3)
const z1 = r('z1', TUTORIAL_ROSTERS.zerg, 2)
const t2 = r('t2', TUTORIAL_ROSTERS.terran, 1)
const shared = r('sh', TUTORIAL_ROSTERS.zerg, 4, { opponentOnly: true })

describe('시뮬레이터 첫 설정: 로스터 앱에서 마지막으로 열어 둔 로스터를 내 쪽(B, 왼쪽)에', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('열어 둔 로스터가 최근에 고친 로스터가 아니어도 내 쪽에 들어가고, 상대는 가장 최근 다른 로스터', () => {
    stubStore([t1, z1, t2], 't2')
    const s = defaultSetup()
    expect(s.rosters?.B?.roster.id).toBe('t2')
    expect(s.rosters?.A?.roster.id).toBe('t1')
  })

  it('열어 둔 로스터가 없으면 예전처럼 가장 최근 로스터가 내 쪽, 두 번째가 상대', () => {
    stubStore([t1, z1, t2], null)
    const s = defaultSetup()
    expect(s.rosters?.B?.roster.id).toBe('t1')
    expect(s.rosters?.A?.roster.id).toBe('z1')
  })

  it('?vs= 로 연 공유 로스터는 그대로 AI 쪽(A), 내 쪽은 열어 둔 로스터', () => {
    stubStore([t1, z1, t2, shared], 'z1')
    const s = defaultSetup('sh')
    expect(s.rosters?.A?.roster.id).toBe('sh')
    expect(s.rosters?.B?.roster.id).toBe('z1')
  })

  it('?vs= 로스터가 열어 둔 로스터와 같으면 내 쪽은 다른 최근 로스터', () => {
    stubStore([t1, z1, t2], 't1')
    const s = defaultSetup('t1')
    expect(s.rosters?.A?.roster.id).toBe('t1')
    expect(s.rosters?.B?.roster.id).toBe('z1')
  })
})

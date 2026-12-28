/**
 * 친구와 대전의 무르기 (사용자 2026-12-27·28): 무를 수 있는 내 선택은 moves에 보내지 않고 쥐고 있다가 고정될 때 보낸다.
 * 쥐고 있는 동안에는 drafts/{내 uid}에 미리 보기로 올려 상대 화면에 보인다. 무르면 미리 보기도 줄고, 보내고 나면 비운다.
 */
import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('window', {})

const writes: { path: string; data: Record<string, unknown> }[] = []
vi.mock('../firebase', () => ({ auth: {}, db: {} }))
vi.mock('firebase/auth', () => ({ signInAnonymously: vi.fn(), signInWithCustomToken: vi.fn() }))
vi.mock('firebase/firestore', () => ({
  addDoc: vi.fn(),
  collection: vi.fn(),
  deleteField: vi.fn(),
  getDoc: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
  runTransaction: vi.fn(),
  updateDoc: vi.fn(),
  serverTimestamp: () => 'now',
  doc: (_db: unknown, ...parts: string[]) => parts.join('/'),
  setDoc: (path: string, data: Record<string, unknown>) => {
    writes.push({ path, data })
    return Promise.resolve()
  },
}))

const { Lockstep } = await import('./net')
const cmd = (unit: string) => ({ c: { t: 'hold' as const, side: 'A' as const, unit } })

describe('친구와 대전: 무를 수 있는 선택 쥐고 있기', () => {
  it('쥐고 있는 줄은 drafts에만, 무르면 줄이고, 보내면 moves에 순서대로 쓰고 drafts를 비운다', () => {
    writes.length = 0
    const L = new Lockstep('room1', 'A', 'uidA')
    L.holding = true
    L.choice(cmd('u1'))
    L.choice(cmd('u2'))
    expect(writes.filter((w) => w.path.includes('/moves/'))).toEqual([])
    const last = () => writes.filter((w) => w.path === 'simRooms/room1/drafts/uidA').at(-1)!.data
    expect(last().base).toBe(0)
    expect(JSON.parse(last().e as string)).toHaveLength(2)
    expect(L.rollback(1)).toBe(true)
    expect(JSON.parse(last().e as string)).toHaveLength(1)
    L.holding = false
    L.flush()
    expect(writes.filter((w) => w.path.includes('/moves/')).map((w) => w.path)).toEqual(['simRooms/room1/moves/000000'])
    expect(last()).toMatchObject({ base: 1, e: '[]' })
    // 이미 보낸 줄은 못 무른다
    expect(L.rollback(0)).toBe(false)
  })

  it('쥐고 있지 않으면 바로 보내고 drafts는 건드리지 않는다', () => {
    writes.length = 0
    const L = new Lockstep('room1', 'A', 'uidA')
    L.choice(cmd('u1'))
    expect(writes.map((w) => w.path)).toEqual(['simRooms/room1/moves/000000'])
  })
})

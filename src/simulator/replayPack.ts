/**
 * 굳힌 다시 보기 (플레이 기록 보관함): 다시 돌려 만든 단계들을 그대로 굳혀 둔다.
 * 선택 기록만 남기면 앱(엔진·카드)이 바뀐 뒤에는 옛 판을 끝까지 다시 돌리지 못할 수 있다.
 * 그래서 첫 단계 판 전체 + 단계마다 앞 단계와 달라진 곳만(JSON 조각) 적어 둔다.
 * 엔진은 판을 바꿀 때 새 객체를 만들고 안 바뀐 곳은 그대로 두므로(같은 참조), 달라진 곳 찾기가 빠르고 조각이 작다.
 */
import type { Game } from '../engine'
import type { Replay, ReplayFrame } from './replay'

type Path = (string | number)[]
/** [0, 길, 값] 넣기 · [1, 길] 지우기 · [2, 길, 길이] 배열 줄이기 */
export type PatchOp = [0, Path, unknown] | [1, Path] | [2, Path, number]

export interface PackedFrame {
  /** 앞 단계 판에서 달라진 곳 */
  d: PatchOp[]
  cmds: ReplayFrame['cmds']
  end: number
  lines: ReplayFrame['lines']
  attacks: ReplayFrame['attacks']
  charges: ReplayFrame['charges']
}

export interface PackedReplay {
  v: 1
  /** 첫 단계 판 (JSON으로 한 번 거친 것) */
  g0: unknown
  frames: PackedFrame[]
  error?: string
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
/** JSON에 담기는 값으로 (undefined·함수는 빠지고 NaN은 null) */
const plain = (x: unknown) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)))

export function diff(a: unknown, b: unknown, path: Path = [], out: PatchOp[] = []): PatchOp[] {
  if (a === b) return out
  if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.min(a.length, b.length)
    for (let k = 0; k < n; k++) diff(a[k], b[k], [...path, k], out)
    for (let k = n; k < b.length; k++) out.push([0, [...path, k], plain(b[k]) ?? null])
    if (b.length < a.length) out.push([2, path, b.length])
    return out
  }
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(b)) {
      const v = b[k]
      if (v === undefined || typeof v === 'function') {
        if (a[k] !== undefined && typeof a[k] !== 'function') out.push([1, [...path, k]])
      } else if (!(k in a) || a[k] === undefined) out.push([0, [...path, k], plain(v)])
      else diff(a[k], v, [...path, k], out)
    }
    for (const k of Object.keys(a)) if (!(k in b) && a[k] !== undefined && typeof a[k] !== 'function') out.push([1, [...path, k]])
    return out
  }
  // 숫자 NaN 같은 값은 JSON에서 null이 되니, 같은 값이면 넘어간다
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) return out
  out.push([0, path, plain(b) ?? null])
  return out
}

/** 조각을 판에 붙인다 (원래 판은 그대로, 바뀐 길만 새로 만든다) */
export function patch<T>(base: T, ops: PatchOp[]): T {
  if (!ops.length) return base
  const fresh = new WeakSet<object>()
  const own = (x: unknown): Record<string | number, unknown> => {
    const c = (Array.isArray(x) ? [...x] : { ...(x as object) }) as Record<string | number, unknown>
    fresh.add(c)
    return c
  }
  let root: unknown = base
  for (const op of ops) {
    const p = op[1]
    if (!p.length) {
      if (op[0] === 0) root = op[2]
      else if (op[0] === 2) root = (root as unknown[]).slice(0, op[2])
      continue
    }
    if (!fresh.has(root as object)) root = own(root)
    let cur = root as Record<string | number, unknown>
    const last = op[0] === 2 ? p.length : p.length - 1
    for (let k = 0; k < last; k++) {
      const key = p[k]
      let next = cur[key]
      if (next === null || typeof next !== 'object') next = typeof p[k + 1] === 'number' ? [] : {}
      if (!fresh.has(next as object)) next = own(next)
      cur[key] = next
      cur = next as Record<string | number, unknown>
    }
    if (op[0] === 0) cur[p[p.length - 1]] = op[2]
    else if (op[0] === 1) delete cur[p[p.length - 1]]
    else (cur as unknown as unknown[]).length = op[2]
  }
  return root as T
}

export function packReplay(rp: Replay): PackedReplay {
  const fs = rp.frames
  const out: PackedReplay = { v: 1, g0: plain(fs[0]?.game) ?? null, frames: [] }
  for (let k = 1; k < fs.length; k++) {
    const f = fs[k]
    out.frames.push({ d: diff(fs[k - 1].game, f.game), cmds: plain(f.cmds), end: f.end, lines: plain(f.lines), attacks: plain(f.attacks), charges: plain(f.charges) })
  }
  if (rp.error) out.error = rp.error
  return out
}

export function unpackReplay(p: PackedReplay): Replay {
  const g0 = p.g0 as Game
  const frames: ReplayFrame[] = [{ game: g0, cmds: [], end: 0, lines: [], attacks: [], charges: [] }]
  let g = g0
  for (const f of p.frames) {
    g = patch(g, f.d)
    frames.push({ game: g, cmds: f.cmds, end: f.end, lines: f.lines, attacks: f.attacks, charges: f.charges })
  }
  return { frames, ...(p.error ? { error: p.error } : {}) }
}

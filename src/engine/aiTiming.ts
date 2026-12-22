/**
 * 자동 상대 판단 시간 재기 (사용자 2026-12-22: 판단하는 동안 시간을 기록하고 어디서 오래 걸리는지).
 * aiThink 한 번을 한 기록으로, 그 안의 구간(후보 만들기 > 이동 후보 등)을 이름 경로별로 더한다.
 * 기록 중이 아닐 때는 함수만 부른다 (자동 대전·테스트 속도는 그대로).
 */

/** 구간 하나: 경로('후보 만들기 > 이동 후보'), 걸린 시간 합(ms), 들어간 횟수 */
export interface AiTimingPart {
  path: string
  ms: number
  n: number
}

/** 판단 한 번의 시간: 전체(ms)와 구간들 (오래 걸린 순) */
export interface AiTiming {
  ms: number
  parts: AiTimingPart[]
  /** 화면에서 잰 왕복 시간 (워커로 보내고 답을 받기까지, 판 복사·전달 포함) */
  wallMs?: number
}

const now: () => number = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now()

let acc: Map<string, AiTimingPart> | null = null
let stack: string[] = []

function add(path: string, ms: number) {
  const p = acc!.get(path)
  if (p) {
    p.ms += ms
    p.n++
  } else acc!.set(path, { path, ms, n: 1 })
}

/** 구간 재기 (동기) */
export function timed<T>(label: string, fn: () => T): T {
  if (!acc) return fn()
  stack.push(label)
  const path = stack.join(' > ')
  const t0 = now()
  try {
    return fn()
  } finally {
    add(path, now() - t0)
    stack.pop()
  }
}

/** 구간 재기 (비동기: 안에서 기다리는 동안 다른 판단이 끼지 않는다고 본다) */
export async function timedAsync<T>(label: string, fn: () => Promise<T>): Promise<T> {
  if (!acc) return fn()
  stack.push(label)
  const path = stack.join(' > ')
  const t0 = now()
  try {
    return await fn()
  } finally {
    add(path, now() - t0)
    stack.pop()
  }
}

/** 판단 한 번을 재며 돌린다. 이미 재는 중이면(한 수 앞 보기 안의 판단) 바깥 기록에 구간으로 들어간다 */
export async function measureThink<T>(fn: () => Promise<T>): Promise<{ value: T; timing: AiTiming | null }> {
  if (acc) return { value: await fn(), timing: null }
  acc = new Map()
  stack = []
  const t0 = now()
  try {
    const value = await fn()
    return { value, timing: { ms: now() - t0, parts: [...acc.values()].sort((a, b) => b.ms - a.ms) } }
  } finally {
    acc = null
    stack = []
  }
}

/** 기록에 남길 만큼 줄인다: 전체의 1% 넘는 구간, 많아야 max개. ms는 소수 첫째 자리까지 */
export function trimTiming(t: AiTiming, max = 30): AiTiming {
  const r = (x: number) => Math.round(x * 10) / 10
  return {
    ms: r(t.ms),
    ...(t.wallMs !== undefined ? { wallMs: r(t.wallMs) } : {}),
    parts: t.parts
      .filter((p) => p.ms >= t.ms * 0.01)
      .slice(0, max)
      .map((p) => ({ path: p.path, ms: r(p.ms), n: p.n })),
  }
}

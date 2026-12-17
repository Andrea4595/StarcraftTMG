/**
 * 엔진의 주사위·무작위 선택은 모두 여기를 거친다. 기본은 Math.random이고,
 * 자동 대전처럼 같은 판을 다시 재생해야 할 때는 withRng(seeded(시드), ...)로 바꿔 끼운다.
 */
import type { Rng } from './types'

let current: Rng = Math.random

/** 지금 쓰는 무작위 함수 (기본값으로 넘기는 용도) */
export const engineRng: Rng = () => current()

/** 무작위 함수를 바꾼다. 이전 것을 돌려준다 */
export function setEngineRng(rng: Rng): Rng {
  const prev = current
  current = rng
  return prev
}

/** 시드로 재현되는 무작위 함수 (mulberry32) */
export function seeded(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

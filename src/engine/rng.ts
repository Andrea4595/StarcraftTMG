/**
 * 엔진의 주사위·무작위 선택은 모두 여기를 거친다. 기본은 Math.random이고,
 * 자동 대전처럼 같은 판을 다시 재생해야 할 때는 withRng(seeded(시드), ...)로 바꿔 끼운다.
 */
import type { Rng } from './types'

let current: Rng = Math.random

/** 지금 쓰는 무작위 함수 (기본값으로 넘기는 용도) */
export const engineRng: Rng = () => current()

let draws = 0

/**
 * 판의 주사위 흐름을 세는 무작위 함수로 감싼다 (화면의 무르기: 주사위를 굴린 뒤로는 무르지 못하게).
 * AI 가늠·가중치 계산이 잠깐 바꿔 끼우는 무작위(seeded(1) 등)는 세지 않는다
 */
export function counted(rng: Rng): Rng {
  return () => {
    draws++
    return rng()
  }
}

/** 판의 주사위 흐름(counted로 감싼 것)에서 지금까지 뽑은 수 */
export const rngDraws = () => draws

/** 무작위 함수를 바꾼다. 이전 것을 돌려준다 */
export function setEngineRng(rng: Rng): Rng {
  const prev = current
  current = rng
  return prev
}

let decider: Rng = Math.random

/**
 * 자동 상대가 고를 때 쓰는 무작위 (가중치 추첨). 주사위(engineRng)와 따로 둔다:
 * 같은 시드 + 같은 선택 기록이면 누가 골랐든(AI·사람·다른 기기) 주사위가 같은 순서로 나와야 하기 때문이다.
 */
export const decisionRng: Rng = () => decider()

/** 자동 상대의 무작위 함수를 바꾼다. 이전 것을 돌려준다 */
export function setDecisionRng(rng: Rng): Rng {
  const prev = decider
  decider = rng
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

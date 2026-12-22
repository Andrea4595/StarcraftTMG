/**
 * 자동 상대의 판단을 Web Worker와 주고받는 꼴.
 * 능력 선택지(ActiveOption)에는 함수(apply, pick)가 있어 그대로는 못 보낸다:
 * 보낼 때 함수를 빼고(toWire), 받은 쪽 판에서 같은 id의 선택지를 다시 찾아 함수를 붙인다(fromWire).
 */
import type { AiOption, AiPlan } from './ai'
import type { AiThinkStep, AiThought } from './flow'
import { findActive } from './commands'
import type { ActiveOption } from './abilities'
import type { Game } from './types'

/** 함수만 뺀 깊은 복사 (나머지 값은 그대로: Infinity·undefined 포함) */
function strip<T>(x: T): T {
  if (typeof x !== 'object' || x === null) return x
  if (Array.isArray(x)) return x.map(strip) as T
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(x)) if (typeof v !== 'function') out[k] = strip(v)
  return out as T
}

export const planToWire = (p: AiPlan): AiPlan => strip(p)
export const optionsToWire = (o: AiOption[]): AiOption[] => o.map((x) => ({ plan: strip(x.plan), weight: x.weight }))
/** '생각 중' 단계를 워커에서 보낼 꼴로 (후보의 함수 빼기). 화면은 이름·이유만 읽으므로 되돌리지 않는다 */
export function stepToWire(s: AiThinkStep): AiThinkStep {
  switch (s.t) {
    case 'options':
      return { ...s, top: s.top.map(strip) }
    case 'try':
    case 'scored':
    case 'done':
      return { ...s, plan: strip(s.plan) }
    case 'close':
      return { ...s, a: strip(s.a), b: strip(s.b) }
    default:
      return s
  }
}
export const thoughtToWire = (t: AiThought): AiThought => ({ sampled: planToWire(t.sampled), picked: planToWire(t.picked), options: optionsToWire(t.options), ...(t.timing ? { timing: t.timing } : {}) })

/** 받은 판단을 이 판의 선택지로 되돌린다. 능력을 이 판에서 못 찾으면 던진다 */
export function planFromWire(g: Game, p: AiPlan, cache = new Map<string, ActiveOption>()): AiPlan {
  if (p.kind !== 'ability') return p
  const o = p.option
  const key = `${o.unit}\u0000${o.id}`
  let base = cache.get(key)
  if (!base) {
    base = findActive(g, o.unit, o.id)
    cache.set(key, base)
  }
  // AI가 바꾼 값(가중치·배치 자리 등)은 받은 것, 함수(효과·소환 자리 고르기)는 이 판의 것
  return { kind: 'ability', option: { ...base, ...o, apply: base.apply, ...(base.pick ? { pick: base.pick } : {}) } }
}

export function thoughtFromWire(g: Game, t: AiThought): AiThought {
  const cache = new Map<string, ActiveOption>()
  const options: AiOption[] = []
  // 후보 목록은 기록·설명용이라 못 찾은 능력은 빼고 간다
  for (const x of t.options) {
    try {
      options.push({ plan: planFromWire(g, x.plan, cache), weight: x.weight })
    } catch {
      /* 빠짐 */
    }
  }
  return { sampled: planFromWire(g, t.sampled, cache), picked: planFromWire(g, t.picked, cache), options, ...(t.timing ? { timing: t.timing } : {}) }
}

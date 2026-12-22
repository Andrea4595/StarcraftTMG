/**
 * 자동 상대 판단을 Web Worker에 맡긴다 (aiWorker.ts). 계산하는 동안에도 화면·애니메이션이 멈추지 않는다.
 * 오래 걸려도 화면에서 다시 계산하지 않는다 (그러면 창이 멈춘다): 한 수 앞 보기에 시간 한도를 두고,
 * 그래도 답이 없으면 새 워커에서 한 수 앞 보기 없이 빠르게 다시 고른다.
 * 워커를 아예 못 쓰면 null: 부르는 쪽이 화면에서 가볍게 계산한다.
 */
import { decisionRng, thoughtFromWire, planFromWire, type AiOption, type AiThinkStep, type AiThought, type Game, type Side } from '../engine'

type Req = { kind: 'think'; game: Game; side: Side; focus?: string; seed: number; budgetMs?: number } | { kind: 'options'; game: Game; side: Side }
export type AiWorkerReq = Req & { id: number }
export type AiWorkerRes = { id: number; ok: true; thought?: AiThought; options?: AiOption[] } | { id: number; ok: false; error: string }
/** 워커가 보내는 것: 답, 또는 생각하는 중간 단계 */
export type AiWorkerMsg = AiWorkerRes | { id: number; step: AiThinkStep }

/** 한 수 앞 보기에 쓸 시간. 넘기면 가중치 낮은 후보와 박빙 더 굴리기를 건너뛴다 */
export const LOOK_BUDGET_MS = 12000
/** 이보다 오래 답이 없으면 워커를 버린다 (한 후보 돌려 보기가 아주 길 때). 그다음은 한 수 앞 보기 없이 다시 */
const TIMEOUT_MS = 40000
/** 한 수 앞 보기 없이 고를 때의 제한 시간 */
const QUICK_TIMEOUT_MS = 20000

let worker: Worker | null | undefined
let seq = 0
const waiting = new Map<number, (r: AiWorkerRes | null) => void>()
const stepping = new Map<number, (s: AiThinkStep) => void>()

function failAll() {
  for (const done of waiting.values()) done(null)
  waiting.clear()
  stepping.clear()
}

function getWorker(): Worker | null {
  if (worker !== undefined) return worker
  try {
    const w = new Worker(new URL('./aiWorker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<AiWorkerMsg>) => {
      if ('step' in e.data) {
        stepping.get(e.data.id)?.(e.data.step)
        return
      }
      stepping.delete(e.data.id)
      const done = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      done?.(e.data)
    }
    w.onerror = (e) => {
      console.warn('ai worker failed', e)
      w.terminate()
      worker = null
      failAll()
    }
    worker = w
  } catch (e) {
    console.warn('ai worker unavailable', e)
    worker = null
  }
  return worker
}

function ask(req: Req, onStep?: (s: AiThinkStep) => void, timeoutMs = TIMEOUT_MS): Promise<AiWorkerRes | null> {
  const w = getWorker()
  if (!w) return Promise.resolve(null)
  const id = ++seq
  if (onStep) stepping.set(id, onStep)
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (!waiting.has(id)) return
      console.warn('ai worker timeout')
      // 멈춘 워커는 버리고 다음에 새로 만든다
      w.terminate()
      if (worker === w) worker = undefined
      failAll()
    }, timeoutMs)
    waiting.set(id, (r) => {
      clearTimeout(timer)
      resolve(r)
    })
    try {
      w.postMessage({ ...req, id } satisfies AiWorkerReq)
    } catch (e) {
      console.warn('ai worker post failed', e)
      waiting.delete(id)
      stepping.delete(id)
      clearTimeout(timer)
      resolve(null)
    }
  })
}

/** FlowHooks.think: 워커에서 판단하고 이 판의 선택지로 되돌린다 */
export async function thinkInWorker(game: Game, side: Side, focus?: string, onStep?: (s: AiThinkStep) => void): Promise<AiThought | null> {
  // 워커의 가중치 추첨 시드도 화면의 판단용 무작위에서 뽑는다 (시드를 정해 둔 판이면 그대로 재현)
  const seed = Math.floor(decisionRng() * 4294967296)
  const t0 = performance.now()
  let r = await ask({ kind: 'think', game, side, focus, seed, budgetMs: LOOK_BUDGET_MS }, onStep)
  // 시간 안에 못 끝냈거나 워커가 죽었다: 새 워커에서 한 수 앞 보기 없이 (화면은 계속 움직인다)
  if (!r || !r.ok) r = await ask({ kind: 'think', game, side, focus, seed, budgetMs: 0 }, onStep, QUICK_TIMEOUT_MS)
  if (!r || !r.ok || !r.thought) {
    if (r && !r.ok) console.warn('ai worker error', r.error)
    return null
  }
  try {
    const th = thoughtFromWire(game, r.thought)
    // 왕복 시간 (판 복사·전달 포함): 워커 안에서 잰 판단 시간과 견주면 전달에 든 몫이 보인다
    return th.timing ? { ...th, timing: { ...th.timing, wallMs: performance.now() - t0 } } : th
  } catch (e) {
    console.warn('ai worker plan mismatch', e)
    return null
  }
}

/** '추천' 후보 (aiOptions)를 워커에서. 실패하면 null */
export async function optionsInWorker(game: Game, side: Side): Promise<AiOption[] | null> {
  const r = await ask({ kind: 'options', game, side })
  if (!r || !r.ok || !r.options) return null
  const out: AiOption[] = []
  const cache = new Map()
  for (const o of r.options) {
    try {
      out.push({ plan: planFromWire(game, o.plan, cache), weight: o.weight })
    } catch {
      /* 이 판에서 못 찾은 능력은 뺀다 */
    }
  }
  return out
}

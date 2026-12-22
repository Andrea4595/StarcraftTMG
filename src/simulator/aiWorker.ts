/// <reference lib="webworker" />
/**
 * 자동 상대의 무거운 판단을 화면 밖에서 계산한다 (화면이 멈추지 않게).
 * 판은 바꾸지 않고 고른 수만 돌려준다: 실제 실행·주사위는 화면 쪽 흐름에서 그대로.
 */
import { aiOptions, aiThink, optionsToWire, seeded, setAiThinkListener, setDecisionRng, stepToWire, thoughtToWire } from '../engine'
import type { AiWorkerMsg, AiWorkerReq, AiWorkerRes } from './aiWorkerClient'

declare const self: DedicatedWorkerGlobalScope

// 한 번에 하나씩 (한 수 앞 보기가 무작위 함수를 잠깐 바꿔 끼우므로 겹치면 안 된다)
let queue: Promise<void> = Promise.resolve()

self.onmessage = (e: MessageEvent<AiWorkerReq>) => {
  const q = e.data
  queue = queue.then(async () => {
    let res: AiWorkerRes
    try {
      if (q.kind === 'think') {
        setDecisionRng(seeded(q.seed))
        // 생각하는 단계를 그때그때 화면에 알린다 ('생각 중' 표시)
        setAiThinkListener((step) => self.postMessage({ id: q.id, step: stepToWire(step) } satisfies AiWorkerMsg))
        try {
          res = { id: q.id, ok: true, thought: thoughtToWire(await aiThink(q.game, q.side, q.focus, q.budgetMs)) }
        } finally {
          setAiThinkListener(null)
        }
      } else {
        res = { id: q.id, ok: true, options: optionsToWire(aiOptions(q.game, q.side)) }
      }
    } catch (err) {
      res = { id: q.id, ok: false, error: String(err) }
    }
    self.postMessage(res)
  })
}

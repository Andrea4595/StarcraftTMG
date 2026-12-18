/**
 * 같은 판 재현 검사 (멀티 플레이 1단계): AI 대 AI 한 판을 돌리며 선택 기록(명령·반응 답)을 모으고,
 * 같은 시드로 기록만 다시 돌려 끝 상태가 똑같은지 본다. 다시 돌릴 때는 AI를 부르지 않는다 (부르면 오류).
 * 엔진을 바꾼 뒤 이 검사가 깨지면 상대 기기에서 판이 갈라진다: 무작위는 engineRng(주사위)·decisionRng(AI 선택)만 쓴다.
 */
import { playGame, replayChoices, seeded, setDecisionRng, setEngineRng, type ChoiceEntry, type Game } from '../engine'
import { decisionSeed, matchupGame, type Matchup } from './runner'

/** 비교용 상태 (카드 객체는 id로) */
export const stableState = (g: Game) => JSON.stringify(g, (k, v) => (k === 'card' && v && typeof v === 'object' && 'id' in v ? v.id : v))

export interface ReplayCheck {
  ok: boolean
  entries: ChoiceEntry[]
  rounds: number
  /** 어긋났으면: 처음 달라진 게임 기록 줄, 또는 오류 */
  problem?: string
}

export async function checkReplay(m: Matchup, seed: number, maxSteps = 4000): Promise<ReplayCheck> {
  const prevE = setEngineRng(seeded(seed))
  const prevD = setDecisionRng(decisionSeed(seed))
  try {
    const g0 = matchupGame(m)
    const entries: ChoiceEntry[] = []
    const end = await playGame({ onChoice: (e) => entries.push(e) }, g0, maxSteps)
    // 다시 돌리기: 같은 시드, 처음 상태도 새로 만든다 (상대 기기처럼). AI 선택 무작위는 쓰면 안 된다
    setEngineRng(seeded(seed))
    setDecisionRng(() => {
      throw new Error('AI decision used during replay')
    })
    const g1 = matchupGame(m)
    if (stableState(g1) !== stableState(g0)) return { ok: false, entries, rounds: end.round, problem: 'initial state differs' }
    let again: Game
    try {
      again = await replayChoices(g1, entries)
    } catch (e) {
      return { ok: false, entries, rounds: end.round, problem: (e as Error).message }
    }
    if (stableState(again) === stableState(end)) return { ok: true, entries, rounds: end.round }
    const i = end.log.findIndex((l, k) => again.log[k]?.en !== l.en)
    return { ok: false, entries, rounds: end.round, problem: i >= 0 ? `log ${i}: "${end.log[i].en}" vs "${again.log[i]?.en}"` : 'state differs (same log)' }
  } finally {
    setEngineRng(prevE)
    setDecisionRng(prevD)
  }
}

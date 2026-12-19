import { describe, expect, it } from 'vitest'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../data/scenario'
import { randomRoster } from '../autobattle/rosterGen'
import { pick, seededRng } from '../autobattle/rng'
import { stableState } from '../autobattle/replayCheck'
import { decisionSeed, matchupGame, type Matchup } from '../autobattle/runner'
import { engineRng, playGame, seeded, setAiParams, setDecisionRng, setEngineRng, type ChoiceEntry } from '../engine'
import { RACE_DATA } from './races'
import { buildReplay, replayText } from './replay'

/** 리플레이·텍스트 기록 (멀티 플레이 4단계): 선택 기록을 다시 돌린 마지막 단계가 실제 끝 상태와 같고, 텍스트에 라운드·주사위·채팅이 들어간다 */
describe('리플레이·텍스트 기록', () => {
  it('테란 대 저그 한 판', async () => {
    const rng = seededRng(21)
    const m: Matchup = {
      rosters: { A: randomRoster(RACE_DATA.find((r) => r.id === 'terran')!, rng, { mineralCap: 1000 }), B: randomRoster(RACE_DATA.find((r) => r.id === 'zerg')!, rng, { mineralCap: 1000 }) },
      missionId: pick(rng, MISSION_CARDS).id,
      deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
      scale: scaleForMineralCap(1000),
      terrainSeed: 77,
    }
    const seed = 21
    const prevE = setEngineRng(seeded(seed))
    const prevD = setDecisionRng(decisionSeed(seed))
    const entries: ChoiceEntry[] = []
    // 한 수 앞 보기는 판이 몇 배 느려진다: 기록·재생 시험에는 상관없으니 끈다
    setAiParams({ A: { look: 0 }, B: { look: 0 } })
    const end = await playGame({ onChoice: (e) => entries.push(e) }, matchupGame(m), 4000)
    // 진행 중인 판의 주사위는 리플레이 뒤에도 그대로여야 한다
    const live = seeded(5)
    setEngineRng(live)
    const want = seeded(5)()
    const rp = await buildReplay(matchupGame(m), seed, entries)
    expect(engineRng()).toBe(want)
    setEngineRng(prevE)
    setDecisionRng(prevD)
    setAiParams({})

    expect(rp.error).toBeUndefined()
    // 자동으로 고른 비용 카드도 기록에 적힌다 (자동 고르기 규칙이 바뀌어도 기록이 그대로 다시 돈다)
    const paid = end.log.filter((l) => l.use && / \(exhausts [^)]*\)$/.test(l.en)).length
    const pinned = entries.filter((e) => ('c' in e && e.c.t === 'ability' && e.c.payWith) || ('r' in e && e.r.payWith)).length
    if (paid) expect(pinned).toBeGreaterThan(0)
    expect(stableState(rp.frames[rp.frames.length - 1].game)).toBe(stableState(end))
    expect(rp.frames[0].game.round).toBe(1)
    const text = replayText(rp, [{ side: 'A', text: '잘 부탁해요', n: 5 }], { lang: 'ko', sideName: (s) => (s === 'A' ? '테란' : '저그'), seed })
    expect(text).toContain('===== 1라운드 =====')
    expect(text).toContain('💬 테란: 잘 부탁해요')
    expect(text).toMatch(/명중 \d\+ \[/)
    expect(text).toContain('===== 결과 =====')
  }, 180000)
})

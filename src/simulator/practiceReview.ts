/**
 * 연습 판 돌아보기: AI와 연습 한 판이 끝나면 튜토리얼 감 잡기 네 장에서 배운 것을 이번 판에서 썼는지 짧게 짚는다.
 * 1 번갈아 하기와 선공 (먼저 패스해 돌격 단계 선공), 2 누구를 쏠까 (상성), 3 무엇으로 이기나 (마커 점수), 4 끼어들기 (반응형 능력).
 * 엄폐처럼 튜토리얼에서 가르치지 않은 것은 짚지 않는다 (사용자 2026-12-19).
 * 주사위·공격은 선택 기록을 처음부터 다시 돌려 모은다 (이어 하기로 연 판도 처음부터 셀 수 있게).
 */
import { replayChoices, seeded, setEngineRng, type AttackRoll, type ChoiceEntry, type Game, type LogEntry, type Side, type VpLogEntry } from '../engine'

export type ReviewTone = 'good' | 'tip' | 'none'

export interface ReviewItem {
  /** 감 잡기 장 순서 (0부터): 그 장을 다시 열 때 */
  lesson: number
  tone: ReviewTone
  ko: string
  en: string
}

export interface ReviewFacts {
  /** 라운드마다 돌격 단계 선공을 가져간 쪽 (이동 단계에서 먼저 패스한 쪽) */
  assaultFirst: Side[]
  /** 내 공격 중 상성 주사위가 있는 무기로 한 것 / 그중 상성이 맞은 것 */
  surgeAttacks: number
  surgeHits: number
  /** 승점 출처 */
  markerVp: Record<Side, number>
  killVp: Record<Side, number>
  /** 내가 반응을 쓸 수 있던 때 / 쓴 때, 상대가 쓴 반응 수 */
  reactOffered: number
  reactUsed: number
  oppReactions: number
}

const other = (s: Side): Side => (s === 'A' ? 'B' : 'A')

/** 기록에서 숫자만 모은다 (화면과 따로 시험할 수 있게 순수 함수) */
export function reviewFacts(me: Side, log: LogEntry[], vpLog: VpLogEntry[], entries: ChoiceEntry[], attacks: Pick<AttackRoll, 'attacker' | 'surge'>[], sideOf: (uid: string) => Side | undefined): ReviewFacts {
  const assaultFirst: Side[] = []
  const seen = new Set<number>()
  for (const e of log) {
    if (e.phase !== 'movement' || e.ko !== '패스' || !e.side || seen.has(e.round)) continue
    seen.add(e.round)
    assaultFirst.push(e.side)
  }
  const mine = attacks.filter((a) => sideOf(a.attacker) === me && a.surge)
  const sum = (side: Side, kind: VpLogEntry['kind']) => vpLog.filter((v) => v.side === side && v.kind === kind).reduce((n, v) => n + v.vp, 0)
  const myAnswers = entries.filter((e): e is { r: { side: Side; id: string | null } } => 'r' in e && e.r.side === me)
  return {
    assaultFirst,
    surgeAttacks: mine.length,
    surgeHits: mine.filter((a) => a.surge!.applies).length,
    markerVp: { A: sum('A', 'marker'), B: sum('B', 'marker') },
    killVp: { A: sum('A', 'kill'), B: sum('B', 'kill') },
    reactOffered: myAnswers.length,
    reactUsed: myAnswers.filter((e) => e.r.id !== null).length,
    oppReactions: log.filter((e) => e.side === other(me) && e.ko.startsWith('반응:')).length,
  }
}

/** 숫자 → 네 줄 (튜토리얼 말투로 짧게) */
export function reviewItems(me: Side, f: ReviewFacts): ReviewItem[] {
  const items: ReviewItem[] = []
  const rounds = f.assaultFirst.length
  const firsts = f.assaultFirst.filter((s) => s === me).length
  items.push(
    rounds === 0
      ? { lesson: 0, tone: 'none', ko: '이동 단계를 마친 라운드가 없어요.', en: 'No Movement Phase was finished.' }
      : firsts * 2 >= rounds
        ? {
            lesson: 0,
            tone: 'good',
            ko: `${rounds}라운드 중 ${firsts}번 먼저 패스해 돌격 단계 선공을 가져왔어요.`,
            en: `You passed first and took the Assault first player in ${firsts} of ${rounds} rounds.`,
          }
        : {
            lesson: 0,
            tone: 'tip',
            ko: `돌격 단계 선공은 ${rounds}라운드 중 ${firsts}번뿐이었어요. 움직일 유닛이 적으면 먼저 패스해 먼저 공격해 보세요.`,
            en: `You had the Assault first player in only ${firsts} of ${rounds} rounds. With little left to move, pass first to attack first.`,
          },
  )
  items.push(
    f.surgeAttacks === 0
      ? { lesson: 1, tone: 'none', ko: '상성 주사위가 있는 무기로 공격하지 않았어요.', en: 'No attacks with a Surge weapon.' }
      : f.surgeHits * 2 >= f.surgeAttacks
        ? {
            lesson: 1,
            tone: 'good',
            ko: `상성이 맞는 적을 ${f.surgeAttacks}번 중 ${f.surgeHits}번 골랐어요. 상성 명중은 방어 굴림 없이 바로 피해예요.`,
            en: `You picked a Surge-matching target in ${f.surgeHits} of ${f.surgeAttacks} attacks. Surge hits skip the armour roll.`,
          }
        : {
            lesson: 1,
            tone: 'tip',
            ko: `상성이 맞은 공격은 ${f.surgeAttacks}번 중 ${f.surgeHits}번이었어요. 쏘기 전에 무기 상성과 맞는 적을 먼저 찾아보세요.`,
            en: `Only ${f.surgeHits} of ${f.surgeAttacks} attacks matched Surge. Look for a target that matches the weapon's Surge first.`,
          },
  )
  const mv = f.markerVp[me]
  const ov = f.markerVp[other(me)]
  const kv = f.killVp[me]
  items.push(
    mv > 0 && mv >= ov
      ? { lesson: 2, tone: 'good', ko: `마커로 ${mv}점, 적 처치로 ${kv}점을 얻었어요. 마커를 잘 지켰어요.`, en: `You scored ${mv} VPs from markers and ${kv} from kills. Well held.` }
      : {
          lesson: 2,
          tone: 'tip',
          ko: `마커 점수는 나 ${mv}점, 상대 ${ov}점. 처치보다 라운드 끝에 마커를 지키는 쪽이 더 큰 점수가 될 때가 많아요.`,
          en: `Marker VPs: you ${mv}, opponent ${ov}. Supply on markers at round end often beats kills.`,
        },
  )
  const opp = f.oppReactions ? ` 상대는 반응을 ${f.oppReactions}번 썼어요.` : ''
  const oppEn = f.oppReactions ? ` The opponent reacted ${f.oppReactions} times.` : ''
  items.push(
    f.reactOffered === 0
      ? { lesson: 3, tone: 'none', ko: `반응을 쓸 수 있는 때가 없었어요.${opp}`, en: `You had no chance to react.${oppEn}` }
      : f.reactUsed > 0
        ? {
            lesson: 3,
            tone: 'good',
            ko: `반응할 기회 ${f.reactOffered}번 중 ${f.reactUsed}번 끼어들었어요.${opp}`,
            en: `You reacted ${f.reactUsed} of ${f.reactOffered} times you could.${oppEn}`,
          }
        : {
            lesson: 3,
            tone: 'tip',
            ko: `반응할 기회 ${f.reactOffered}번을 모두 넘겼어요. 상대가 돌격하거나 쏠 때 자원 카드로 끼어들어 보세요.${opp}`,
            en: `You skipped all ${f.reactOffered} chances to react. Use a resource card when the opponent charges or shoots.${oppEn}`,
          },
  )
  return items
}

/** 끝난 판의 처음 상태·시드·선택 기록으로 돌아보기를 만든다 (공격은 다시 돌려 모은다) */
export async function practiceReview(me: Side, g0: Game, seed: number, entries: ChoiceEntry[], final: Game): Promise<ReviewItem[]> {
  const attacks: AttackRoll[] = []
  const prev = setEngineRng(seeded(seed))
  try {
    await replayChoices(g0, entries, { onAttack: (_e, roll) => attacks.push(roll) })
  } catch (e) {
    // 기록이 어긋나도 (다른 엔진 버전) 나머지 항목은 보여 준다
    console.warn('practice review replay failed', e)
  } finally {
    setEngineRng(prev)
  }
  const sideOf = (uid: string) => g0.units.find((u) => u.uid === uid)?.side ?? final.units.find((u) => u.uid === uid)?.side
  return reviewItems(me, reviewFacts(me, final.log, final.vpLog ?? [], entries, attacks, sideOf))
}

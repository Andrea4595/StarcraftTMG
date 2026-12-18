/**
 * 처음 하는 사람용 단계별 튜토리얼 (프롤로그). 시뮬레이터 엔진 위에서 정해진 작은 판을 한 라운드 돌리며,
 * 지금 단계에 맞는 '지금 할 일' 한 줄과 규칙서 번호를 보여 주고, 정해진 행동만 누를 수 있게 막는다.
 *
 * 1장 기본 동작: 해병·불곰 (나, 청색 A) 대 저글링·바퀴 (AI, 적색 B). 굴림 대결 → 전개 → 패스와 선공 → 사격·돌격 → 전투 → 득점.
 */
import { MISSION_CARDS } from '../../data/scenario'
import { alive, eligibleUnits, type AttackRoll, isEngaged, rangedTargetProblem, weaponsFor, chargeProblem, type Game, type GameConfig, type Side, type Unit, type UnitSetup } from '../../engine'
import { RACE_DATA } from '../races'
import type { TacticalCard, UnitCard } from '../../types'

export type LessonId = 'basics' | 'dice' | 'control' | 'abilities' | 'stealth'
export type DiceStep = 'cards' | 'hit' | 'surge' | 'defense' | 'evade' | 'damage'

export interface Lesson {
  id: LessonId
  /** 몇 장 */
  no: number
  title: { ko: string; en: string }
  summary: { ko: string; en: string }
  /** 이 라운드까지 하고 끝낸다 */
  rounds: number
  /** 주사위 시드 (굴림 대결 결과가 늘 같게) */
  seed: number
  units: UnitSetup[]
  config: GameConfig
  /** 진행 칸 이름 */
  stages: { ko: string; en: string }[]
  /** 처음 상태를 바꾼다 (이미 전장에 놓인 채로 시작하는 장) */
  build?: (g: Game) => Game
  /** 지금 할 일 */
  coach: (g: Game, ui: LessonUi) => CoachLine
  /** 지금 막는 행동이면 그 까닭 */
  block: (g: Game, me: Side, sel: Unit | null, act: LessonAction) => { ko: string; en: string } | null
  /** 전술 카드 (자원) */
  cards?: () => Partial<Record<Side, TacticalCard[]>>
  /** 이 장에서 보여 줄 발동형 능력 '유닛 카드 id:능력 id' (없으면 능력을 숨긴다) */
  abilities?: string[]
  /** 장 끝 화면에 정리해 보여 줄 것 */
  recap: { ko: string; en: string; ref: string }[]
  /** 상대(AI)가 행동하지 않고 패스만 하나 */
  aiPasses?: (g: Game) => boolean
  /** 장이 끝났나 (없으면 rounds 라운드가 끝날 때) */
  over?: (g: Game) => boolean
}

export const card = (race: string, id: string): UnitCard => {
  const c = RACE_DATA.find((r) => r.id === race)!.units.find((u) => u.id === id)
  if (!c) throw new Error(`lesson: no unit ${id}`)
  return c
}

export const frontlines = MISSION_CARDS.find((m) => m.id === 'frontlines')!

/** 1장: 작은 판 24″×12″ (한 라운드 안에 저글링 돌격이 닿게), 지형 없음, 가운데 마커 하나. 임무는 최전선 (국지전) */
/** 테란(A) 대 저그(B) */
export const terranVsZerg = (): GameConfig['players'] => {
  const race = (id: string) => RACE_DATA.find((r) => r.id === id)!.race
  return { A: { name: '테란', race: race('terran') }, B: { name: '저그', race: race('zerg') } }
}

const basicsConfig = (): GameConfig => {
  return {
    board: { w: 24, h: 12 },
    markers: [{ n: 5, x: 12, y: 6 }],
    terrain: [],
    mission: { id: frontlines.id, name: frontlines.name, side: frontlines.sides.skirmish },
    players: terranVsZerg(),
  }
}


/* ───────── 지금 할 일 ───────── */

/** 코치가 읽는 화면 상태 */
export interface LessonUi {
  /** 사람이 두는 쪽 */
  me: Side
  selected: Unit | null
  /** 고른 행동 (deploy, shoot, charge, ...) */
  mode: string | null
  /** 주사위 창 */
  pending: 'attack' | 'charge' | null
  /** 굴림 대결 결과가 나왔나 */
  rolled: boolean
  /** 주사위 창에서 보고 있는 단계와 그 굴림 */
  diceStep?: DiceStep | null
  roll?: AttackRoll | null
  /** 반응형 능력을 묻는 중: 계기와 쓸 수 있는 능력 */
  prompt?: { kind: string; abilities: string[] } | null
}

export interface CoachLine {
  /** 진행 칸: 0 준비 … 5 득점 */
  stage: number
  ko: string
  en: string
  ref?: string
}

const STAGES: { ko: string; en: string }[] = [
  { ko: '굴림 대결', en: 'Roll-off' },
  { ko: '이동', en: 'Movement' },
  { ko: '공세', en: 'Assault' },
  { ko: '전투', en: 'Combat' },
  { ko: '득점', en: 'Scoring' },
]

export const nameKo = (u: Unit) => u.card.name.ko
const mine = (g: Game, me: Side) => g.units.filter((u) => u.side === me)
const foes = (g: Game, me: Side) => g.units.filter((u) => u.side !== me && u.onField && alive(u))

/** 이 유닛이 지금 쏠 수 있는 적이 있나 */
export const canShoot = (g: Game, u: Unit) => weaponsFor(u, 'Assault').some((w) => g.units.some((e) => e.side !== u.side && !rangedTargetProblem(g, u, e, w)))
export const canCharge = (g: Game, u: Unit) => g.units.some((e) => e.side !== u.side && !chargeProblem(g, u, e))

/** 1장 '지금 할 일' */
export function coachBasics(g: Game, ui: LessonUi): CoachLine {
  const me = ui.me
  const myTurn = g.turn === me && !g.passed.includes(me)
  const sel = ui.selected
  if (g.phase === 'rolloff')
    return ui.rolled
      ? {
          stage: 0,
          ko: '이긴 쪽이 선공 마커를 누구에게 줄지 정해요. 선공 마커를 가진 쪽이 이동 단계에서 먼저 유닛을 활성화해요.',
          en: 'The winner decides who takes the First Player Marker. Its holder activates first in the Movement Phase.',
          ref: '8.2',
        }
      : {
          stage: 0,
          ko: '게임은 굴림 대결로 시작해요. 양쪽이 주사위 2개를 굴려 합이 큰 쪽이 이겨요. 아래 버튼을 눌러 보세요.',
          en: 'The game starts with a roll-off: both roll 2D6 and the higher total wins. Press the button below.',
          ref: '3.2',
        }

  if (g.phase === 'movement') {
    if (!myTurn) {
      if (g.passed.includes(me))
        return { stage: 1, ko: '나는 패스했어요. 상대가 남은 유닛을 모두 활성화하면 공세 단계로 넘어가요.', en: 'You passed. The opponent finishes its activations, then the Assault Phase starts.', ref: '8.2.1' }
      return {
        stage: 1,
        ko: '상대 차례예요. 양쪽은 유닛을 하나씩 번갈아 활성화해요. 처음에는 모든 유닛이 예비 병력에 있어서, 판 위쪽 진입 경계로 들어와요.',
        en: "Opponent's turn. Players alternate, activating one unit at a time. Every unit starts in Reserves and enters across its Entry Edge (top for them).",
        ref: '8.2',
      }
    }
    if (ui.mode === 'deploy')
      return {
        stage: 1,
        ko: '대표 모형부터 판 아래쪽, 진입 경계에서 속도만큼 안에 놓아요. 나머지 모형은 대표 모형 가까이 하나씩 놓거나 \'나머지 자동으로 놓기\'로 한 번에 놓아요.',
        en: 'Place the leading model first, within Speed of your bottom Entry Edge. Then place the rest near it one by one, or use Auto-place the rest.',
        ref: '8.5.5',
      }
    if (ui.mode === 'move')
      return { stage: 1, ko: '대표 모형을 속도만큼 옮기고, 나머지 모형을 대형에 맞춰 놓아요.', en: 'Move the leading model up to its Speed, then place the rest in coherency.', ref: '8.5.3' }
    if (sel && !sel.onField)
      return {
        stage: 1,
        ko: `'전개'를 누르세요. 전개는 예비 병력에 있던 유닛이 내 진입 경계(판 아래쪽)에서 들어와 속도만큼 움직이는 행동이에요.`,
        en: 'Press Deploy. A unit in Reserves enters across your Entry Edge (bottom) and moves up to its Speed.',
        ref: '8.5.5',
      }
    const reserves = mine(g, me).filter((u) => !u.onField && alive(u))
    const left = eligibleUnits(g, me)
    if (!left.length)
      return {
        stage: 1,
        ko: '더 활성화할 유닛이 없으면 패스해요. 이동 단계에서 먼저 패스한 쪽이 공세 단계의 선공 마커를 가져가 먼저 쏠 수 있어요.',
        en: 'With nothing left to activate, pass. Whoever passes first in Movement takes the First Player Marker for Assault and may shoot first.',
        ref: '8.4.2',
      }
    const enemy = foes(g, me)
    if (reserves.length && enemy.some((e) => e.card.id === 'Zergling'))
      return {
        stage: 1,
        ko: `저글링이 들어왔어요. 저글링은 공세 단계에 '속도 + 주사위 1개' 거리만큼 돌격해 와요. 해병 사거리는 12″라 먼저 쏠 수도 있어요. ${reserves.map(nameKo).join('·')}을 골라 전개하세요.`,
        en: `Zerglings are in. In Assault they charge Speed + 1D6. Marines reach 12″, so you may shoot first. Pick ${reserves.map((u) => u.card.name.en).join(' / ')} and deploy.`,
        ref: '8.7.7',
      }
    return {
      stage: 1,
      ko: `내 차례예요. ${reserves.length ? `예비 병력에서 ${reserves.map(nameKo).join('이나 ')}을 골라 보세요.` : '유닛을 골라 보세요.'} 한 번에 꺼낼 수 있는 양은 보급품 한도까지예요 (지금 ${g.config.mission.side.supply}).`,
      en: `Your turn. ${reserves.length ? `Pick ${reserves.map((u) => u.card.name.en).join(' or ')} from Reserves.` : 'Pick a unit.'} You may field up to the Supply limit (now ${g.config.mission.side.supply}).`,
      ref: '8.3.1',
    }
  }

  if (g.phase === 'assault') {
    if (ui.pending === 'attack')
      return { stage: 2, ko: '주사위가 명중 → 방어 → 피해 순서로 처리돼요. 자세한 건 2장에서 다뤄요. 지금은 다음을 눌러 결과를 보세요.', en: 'Dice go hit → defence → damage. Chapter 2 covers it in detail; for now step through to the result.', ref: '8.7.4' }
    if (ui.pending === 'charge')
      return { stage: 2, ko: '돌격 굴림: 주사위 1개를 굴려 속도에 더한 거리 안에 닿으면 돌격 성공, 두 유닛은 교전 상태가 돼요.', en: 'Charge roll: 1D6 + Speed. Reach the target and the charge succeeds; both units become Engaged.', ref: '8.7.7' }
    if (!myTurn) {
      if (g.passed.includes(me)) return { stage: 2, ko: '나는 패스했어요. 상대가 남은 유닛을 활성화해요.', en: 'You passed. The opponent finishes its activations.', ref: '8.6.2' }
      return {
        stage: 2,
        ko: `상대 차례예요. 공세 단계에서 유닛은 사격, 돌격, 질주, 위치 사수 중 하나를 해요. 선공은 이동 단계에서 먼저 패스한 쪽(${g.firstPlayer === me ? '나' : '상대'})이에요.`,
        en: `Opponent's turn. In Assault a unit Shoots, Charges, Runs or Holds. First player is whoever passed first in Movement (${g.firstPlayer === me ? 'you' : 'them'}).`,
        ref: '8.6.1',
      }
    }
    if (ui.mode === 'shoot')
      return { stage: 2, ko: '쏠 적 유닛을 판에서 누르세요. 사거리 안에 보이는 적만 고를 수 있어요.', en: 'Tap the enemy unit to shoot. Only visible enemies in range can be picked.', ref: '8.7.3' }
    if (ui.mode === 'charge')
      return { stage: 2, ko: '돌격할 적 유닛을 누르세요.', en: 'Tap the enemy unit to charge.', ref: '8.7.7' }
    if (sel) {
      if (isEngaged(g, sel))
        return canShoot(g, sel)
          ? { stage: 2, ko: "교전 중인 유닛은 자신과 교전 중인 적만 쏠 수 있어요. '사격'을 누르세요.", en: 'An Engaged unit may only shoot the enemies it is Engaged with. Press Shoot.', ref: '8.7.3' }
          : { stage: 2, ko: '교전 중이라 질주도 할 수 없어요. 위치 사수로 활성화를 끝내고 전투 단계에서 싸워요.', en: 'Engaged units cannot Run. Hold now and fight in the Combat Phase.', ref: '8.7.2' }
      if (canShoot(g, sel)) return { stage: 2, ko: `'사격'을 누르세요. ${nameKo(sel)}의 무기 사거리 안에 적이 있어요.`, en: `Press Shoot. An enemy is in range of the ${sel.card.name.en}.`, ref: '8.7.3' }
      return { stage: 2, ko: '쏠 수 있는 적이 없으면 질주로 자리를 옮기거나 위치 사수로 활성화를 끝내요.', en: 'No target: Run to reposition or Hold to end the activation.', ref: '8.7.1' }
    }
    if (!eligibleUnits(g, me).length) return { stage: 2, ko: '모든 유닛이 행동했어요. 패스하면 전투 단계로 넘어가요.', en: 'Every unit has acted. Pass to go on to Combat.', ref: '8.6.2' }
    return { stage: 2, ko: '이제 진짜 피해가 나는 단계예요. 해병이나 불곰을 골라 사격해 보세요.', en: 'This is where damage happens. Pick the Marines or the Marauders and shoot.', ref: '8.6' }
  }

  if (g.phase === 'combat') {
    if (ui.pending === 'attack') return { stage: 3, ko: '근접 공격도 사격과 같은 순서로 주사위를 굴려요.', en: 'Melee attacks roll dice in the same order as shooting.', ref: '8.8.1' }
    if (!myTurn)
      return { stage: 3, ko: '전투 단계: 교전 중인 유닛만, 그리고 반드시 근접 공격을 해요. 지금은 상대 차례예요.', en: 'Combat: only Engaged units act, and they must fight. Opponent’s turn.', ref: '8.8' }
    if (ui.mode === 'pilein')
      return { stage: 3, ko: '대열 정비: 아직 적과 닿지 않은 모형을 3″까지 적 쪽으로 붙여 더 많은 모형이 싸우게 해요. 건너뛰어도 돼요.', en: 'Pile in: move models not yet in contact up to 3″ closer so more of them fight. You may skip.', ref: '8.8.1' }
    if (ui.mode === 'melee') return { stage: 3, ko: '근접 공격할 적 유닛을 누르세요.', en: 'Tap the enemy unit to fight.', ref: '8.8.1' }
    if (sel) return { stage: 3, ko: '대열 정비(선택)로 모형을 붙인 뒤, 근접 무기를 골라 공격해요.', en: 'Optionally pile in, then pick a melee weapon and fight.', ref: '8.8.1' }
    if (!eligibleUnits(g, me).length) return { stage: 3, ko: '교전 중인 내 유닛이 없으면 패스해요. 양쪽 다 패스하면 득점 단계로 넘어가요.', en: 'With no Engaged units left, pass. When both pass, Scoring starts.', ref: '8.8' }
    return { stage: 3, ko: '교전 중인 내 유닛을 골라 근접 공격하세요.', en: 'Pick your Engaged unit and fight.', ref: '8.8' }
  }

  if (g.phase === 'control' || g.phase === 'vp')
    return {
      stage: 4,
      ko:
        g.phase === 'control'
          ? '득점 및 정리 단계: 먼저 마커 3″ 안 인구수가 더 많은 쪽이 마커를 점령해요. 점령과 승점은 달라요 (3장에서 자세히).'
          : '이번 임무 \'최전선\'은 2라운드부터 마커 점수를 줘요. 1라운드에는 파괴한 적 인구수만큼만 승점을 받아요.',
      en:
        g.phase === 'control'
          ? 'Scoring: first, whoever has more Supply within 3″ of a marker Controls it. Control is not VP (chapter 3).'
          : "Frontlines scores markers from round 2. In round 1 you only gain VP for enemy Supply destroyed.",
      ref: g.phase === 'control' ? '8.9.1' : '8.9.2',
    }
  return { stage: 4, ko: '', en: '' }
}

/* ───────── 정해진 행동만 ───────── */

export type LessonAction = 'deploy' | 'move' | 'run' | 'disengage' | 'hold' | 'shoot' | 'charge' | 'melee' | 'pilein' | 'pass' | 'summon' | 'place'

/**
 * 1장에서 지금 막는 행동이면 그 까닭 (짧게), 아니면 null.
 * 이동: 예비 병력을 모두 전개할 때까지 위치 사수·패스를 막는다. 공세: 쏠 수 있으면 사격만, 못 쏘면 돌격, 그것도 안 되면 질주·위치 사수.
 */
export function blockBasics(g: Game, me: Side, sel: Unit | null, act: LessonAction): { ko: string; en: string } | null {
  const left = eligibleUnits(g, me)
  if (g.phase === 'movement') {
    const waiting = left.filter((u) => !u.onField)
    if ((act === 'hold' || act === 'pass') && waiting.length) return { ko: '1장에서는 먼저 모든 유닛을 전개해 봐요', en: 'Deploy every unit first in this chapter' }
    return null
  }
  if (g.phase === 'assault') {
    if (act === 'pass') return left.length ? { ko: '먼저 남은 유닛을 활성화해 봐요', en: 'Activate your remaining units first' } : null
    if (!sel) return null
    if (canShoot(g, sel)) return act === 'shoot' ? null : { ko: '지금은 사격해 봐요', en: 'Shoot this time' }
    if (canCharge(g, sel)) return act === 'charge' ? null : { ko: '지금은 돌격해 봐요', en: 'Charge this time' }
    return null
  }
  return null
}

export const BASICS_LESSON: Lesson = {
  id: 'basics',
  no: 1,
  title: { ko: '기본 동작', en: 'The basics' },
  summary: {
    ko: '해병·불곰으로 저글링·바퀴와 딱 한 라운드. 굴림 대결, 전개, 패스와 선공, 사격·돌격, 전투, 득점 순서를 익혀요.',
    en: 'One round of Marines and Marauders against Zerglings and Roaches: roll-off, deploying, passing, shooting and charging, combat, scoring.',
  },
  rounds: 1,
  stages: STAGES,
  coach: coachBasics,
  block: blockBasics,
  recap: [
    { ko: '굴림 대결(2D6)로 1라운드 선공 마커를 정해요.', en: 'A 2D6 roll-off decides the round 1 First Player Marker.', ref: '3.2' },
    { ko: '모든 유닛은 예비 병력에서 시작해, 보급품 한도 안에서 진입 경계로 전개해요.', en: 'Every unit starts in Reserves and deploys across the Entry Edge within the Supply limit.', ref: '8.5.5' },
    { ko: '양쪽은 유닛을 하나씩 번갈아 활성화하고, 먼저 패스한 쪽이 다음 단계 선공 마커를 가져가요.', en: 'Players alternate one unit at a time; first to pass takes the next First Player Marker.', ref: '8.2.1' },
    { ko: '공세 단계에 사격·돌격, 전투 단계에 교전 중인 유닛끼리 근접 공격해요.', en: 'Shoot and charge in Assault; Engaged units fight in Combat.', ref: '8.6' },
    { ko: '득점 단계에 마커 점령을 정하고 임무 카드대로 승점을 받아요.', en: 'In Scoring, decide marker Control and gain VP as the mission says.', ref: '8.9' },
  ],
  // 굴림 대결에서 저그가 이긴다 (lessons.test.ts)
  seed: 7,
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 6 },
    { side: 'A', card: card('terran', 'Marauder'), models: 2 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
    { side: 'B', card: card('zerg', 'Roach'), models: 2 },
  ],
  config: basicsConfig(),
}


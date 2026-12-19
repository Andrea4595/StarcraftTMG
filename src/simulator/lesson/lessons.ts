/**
 * 처음 하는 사람용 단계별 튜토리얼 (프롤로그). 시뮬레이터 엔진 위에서 정해진 작은 판을 한 라운드 돌리며,
 * 지금 단계에 맞는 '지금 할 일' 한 줄과 규칙서 번호를 보여 주고, 정해진 행동만 누를 수 있게 막는다.
 *
 * 1장 기본 동작: 해병 (나, 청색 A) 대 저글링 (AI, 적색 B). 굴림 대결 → 전개 → 패스와 선공 → 돌격·사격 → 전투 → 득점.
 * 처음 하는 사람이 한 번에 하나만 배우게, 설명은 짧게 하고 할 일은 따로 한 줄로 보여 준다.
 */
import { MISSION_CARDS } from '../../data/scenario'
import { alive, eligibleUnits, type AttackRoll, type Cmd, isEngaged, rangedTargetProblem, weaponsFor, chargeProblem, type Game, type GameConfig, type ReactionOption, type Side, type Trigger, type Unit, type UnitSetup } from '../../engine'
import type { LadderData, LadderStep } from '../diceLadderData'
import { RACE_DATA } from '../races'
import type { TacticalCard, UnitCard } from '../../types'

export type LessonId =
  | 'turns'
  | 'feelSurge'
  | 'feelScore'
  | 'feelReact'
  | 'deploy'
  | 'move'
  | 'shoot'
  | 'dice'
  | 'charge'
  | 'melee'
  | 'evade'
  | 'surge'
  | 'basics'
  | 'control'
  | 'vp'
  | 'abilities'
  | 'stealth'
export type DiceStep = 'cards' | 'hit' | 'surge' | 'defense' | 'evade' | 'damage'

export interface Lesson {
  id: LessonId
  /** 몇 장 (registry가 차례대로 매긴다) */
  no: number
  /** 장 고르기 창에서 묶는 갈래: 1 기초, 2 공격과 주사위, 3 흐름과 점수, 4 심화 */
  part: 1 | 2 | 3 | 4 | 5
  title: { ko: string; en: string }
  summary: { ko: string; en: string }
  /** 이 라운드까지 하고 끝낸다 */
  rounds: number
  /** 주사위 시드 (굴림 대결 결과가 늘 같게) */
  seed: number
  units: UnitSetup[]
  config: GameConfig
  /** 진행 칸 이름 = 지금 배우는 것 */
  stages: { ko: string; en: string }[]
  /** 시작 화면에 보여 줄 '이 장에서 배울 것' (3줄 안팎) */
  goals: { ko: string; en: string }[]
  /** 처음 상태를 바꾼다 (이미 전장에 놓인 채로 시작하는 장) */
  build?: (g: Game) => Game
  /** 지금 할 일 */
  coach: (g: Game, ui: LessonUi) => CoachLine
  /** 지금 막는 행동이면 그 까닭 */
  block: (g: Game, me: Side, sel: Unit | null, act: LessonAction) => { ko: string; en: string } | null
  /** 전술 카드 (자원) */
  cards?: () => Partial<Record<Side, TacticalCard[]>>
  /** 판에 유닛별 현재 인구수와 마커 3″ 안 인구수 합을 보여 준다 */
  supplyView?: boolean
  /** 이 장에서 보여 줄 발동형 능력 '유닛 카드 id:능력 id' (없으면 능력을 숨긴다) */
  abilities?: string[]
  /** 장 끝 화면에 정리해 보여 줄 것 */
  recap: { ko: string; en: string; ref: string }[]
  /** 상대(AI)가 행동하지 않고 패스만 하나 */
  aiPasses?: (g: Game) => boolean
  /** 장이 끝났나 (없으면 rounds 라운드가 끝날 때) */
  over?: (g: Game) => boolean
  /** 주사위 창에서 '결과까지'를 숨긴다 (단계를 하나씩 보게) */
  noSkip?: boolean
  /** 단계가 바뀔 때마다 '○○ 단계 끝 → 다음 단계' 안내를 띄우고 기다린다 */
  phaseNotes?: boolean
  /** 정해 둔 상대 행동 (차례대로 실행할 명령들). null이면 보통 자동 상대 */
  aiCmds?: (g: Game) => Cmd[] | null
  /** 주사위 없이 결과만 보여 주는 정해진 장면: 이게 있으면 고르기 창 대신 코치 상자의 버튼 하나로 넘어간다 */
  auto?: (g: Game) => LessonAuto | null
  /** 사람의 명령을 가로채 주사위 없이 정해 둔 결과로 바꾼다 (game). refuse면 그 명령은 받지 않고 까닭을 보여 준다. null이면 보통대로 */
  intercept?: (g: Game, cmd: Cmd) => { game: Game } | { refuse: { ko: string; en: string } } | null
  /** 승점을 반영한 뒤 다음 라운드로 넘어가지 않고 그 판에 머문다 (점수 내역을 본 다음 auto 장면으로 이어 가게) */
  holdAfterScore?: boolean
  /** 공격·돌격 대상으로 고를 수 있는 적 (없으면 모두). 아닌 적은 판에서 눌리지 않는다 */
  targetOk?: (g: Game, attacker: Unit, target: Unit) => boolean
}

/** 정해진 장면 한 칸 */
export interface LessonAuto {
  line: CoachLine
  button: { ko: string; en: string }
  next: (g: Game) => Game
  /** 카드 버튼 대신 실제 게임의 반응 묻는 창을 띄운다. 고른 것(null = 쓰지 않기)으로 다음 장면, 아니면 까닭 */
  ask?: { trig: Trigger; options: ReactionOption[]; pick: (g: Game, o: ReactionOption | null) => { game: Game } | { refuse: { ko: string; en: string } } }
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

/** 저그(A, 나) 대 테란(B) */
export const zergVsTerran = (): GameConfig['players'] => {
  const race = (id: string) => RACE_DATA.find((r) => r.id === id)!.race
  return { A: { name: '저그', race: race('zerg') }, B: { name: '테란', race: race('terran') } }
}

/** 작은 판 24″×12″, 지형 없음, 가운데 마커 5 하나, 최전선 (국지전) */
export const smallConfig = (players: GameConfig['players'] = terranVsZerg(), marker: { x: number; y: number } = { x: 12, y: 6 }): GameConfig => ({
  board: { w: 24, h: 12 },
  markers: [{ n: 5, x: marker.x, y: marker.y }],
  // 영향권 (8.3.3): 12″ 판을 반씩 나누면 전개한 나머지 모형이 판 가운데를 넘자마자 상대 영향권에 걸린다. 양쪽 4″씩만 두어 가운데를 비운다
  zones: [
    { side: 'A', poly: [[0, 8], [24, 8], [24, 12], [0, 12]] },
    { side: 'B', poly: [[0, 0], [24, 0], [24, 4], [0, 4]] },
  ],
  terrain: [],
  mission: { id: frontlines.id, name: frontlines.name, side: frontlines.sides.skirmish },
  players,
})
const basicsConfig = () => smallConfig()

/**
 * 이미 놓인 판으로 시작: 유닛 차례대로 모형 자리 (null이면 판 밖 예비 병력), 그리고 게임 상태 덧붙임.
 * 라운드 시작 인구수도 지금 모형 수로 맞춘다.
 */
export function placed(g0: Game, spots: ([number, number][] | null)[], patch: Partial<Game>): Game {
  const units = g0.units.map((u, i) => {
    const s = spots[i]
    const models = u.models.map((m, k) => (s && s[k] ? { ...m, x: s[k][0], y: s[k][1] } : { ...m }))
    return { ...u, models, onField: !!s }
  })
  return { ...g0, units, turn: 'A', firstPlayer: 'A', passed: [], roundAsked: patch.round ?? g0.round, ...patch }
}

/** 줄지어 놓기: (x, y)에서 오른쪽으로 n개, 줄마다 cols개 */
export function rows(x: number, y: number, n: number, gap = 1.3, cols = 4, dy = -1.3): [number, number][] {
  return Array.from({ length: n }, (_, i) => [x + (i % cols) * gap + (Math.floor(i / cols) % 2) * (gap / 2), y + Math.floor(i / cols) * dy] as [number, number])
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
  /** 짧은 설명 (없어도 됨) */
  ko: string
  en: string
  /** 지금 누를 것 한 줄 (굵게) */
  do?: { ko: string; en: string }
  ref?: string
  /** 주사위 없이 보여 주는 장면: 대충 몇 개 굴려 몇 개가 어떻게 됐는지 한 줄 (가운데 카드) */
  dice?: DiceSummary
  /** 돌격 굴림 한 줄: 주사위 눈 + 속도 = 돌격 거리, 필요 거리 */
  /** 돌격 굴림: 카드에서 '주사위 굴리기'를 눌러 굴린다. pre = 굴리기 전 설명 (본문은 굴린 뒤에) */
  charge?: { die: number; speed: number; need: number; pre?: { ko: string; en: string } }
}

export interface DiceSummary {
  /** 무엇을 굴렸나 (예: 해병 사격) */
  what: { ko: string; en: string }
  n: number
  hit: number
  /** 상성이 맞아 방어 없이 바로 피해가 된 명중 */
  surge?: number
  blocked: number
  /** blocked 가운데 강인함으로 막은 수 (금색 테두리) */
  tough?: number
  /** 충격 굴림이면 첫 줄 이름을 '충격'으로 */
  impact?: boolean
  /** 이 단계까지만 보여 준다 (반응을 묻기 전: 명중 굴림까지) */
  upTo?: LadderStep
  /** 앞 카드에서 이미 보여 준 단계 (그다음 줄만 새로 굴린다) */
  prev?: LadderStep
  evaded?: number
  dmg: number
  /** 주사위 사다리에 그릴 목표 눈: 명중 n+, 방어 n+, 회피 n+ (회피 굴림이 있을 때) */
  hitOn: number
  armOn: number
  evadeOn?: number
  /** 회피 굴림을 하는 까닭 (작게) */
  why?: { ko: string; en: string }
}

const STAGES: { ko: string; en: string }[] = [
  { ko: '선공 정하기', en: 'Who goes first' },
  { ko: '전개', en: 'Deploying' },
  { ko: '패스와 선공', en: 'Passing' },
  { ko: '돌격과 사격', en: 'Charge and shoot' },
  { ko: '근접 전투', en: 'Close combat' },
  { ko: '점령과 승점', en: 'Control and VP' },
]

export const nameKo = (u: Unit) => u.card.name.ko

/** 이 유닛이 지금 쏠 수 있는 적이 있나 */
export const canShoot = (g: Game, u: Unit) => weaponsFor(u, 'Assault').some((w) => g.units.some((e) => e.side !== u.side && alive(e) && e.onField && !rangedTargetProblem(g, u, e, w)))
export const canCharge = (g: Game, u: Unit) => g.units.some((e) => e.side !== u.side && !chargeProblem(g, u, e))

/** 회피 단계 설명: 왜 회피하는지(또는 왜 못 하는지)를 처음 하는 사람 말로 */
export function evadeText(r: AttackRoll | null | undefined): { ko: string; en: string } {
  if (!r) return { ko: '', en: '' }
  if (r.evade && r.kind === 'ranged' && r.evadeReason.en.startsWith('Why Evade?'))
    return {
      ko: `왜 회피하나요? 맞는 쪽이 내 유닛과 붙어 있어서(교전 중), 사격을 맞을 때 회피 굴림을 해요. 주사위마다 ${r.evade.target}+가 나오면 그 피해는 막혀요.`,
      en: `Why Evade? The target is in contact with your unit (Engaged), so it may Evade shots. Each die of ${r.evade.target}+ cancels that damage.`,
    }
  if (r.evade) return { ko: `회피: ${r.evadeReason.ko}`, en: `Evade: ${r.evadeReason.en}` }
  return { ko: `회피 없음: ${r.evadeReason.ko}`, en: `No Evade: ${r.evadeReason.en}` }
}

/** 주사위 창: 단계마다 한 줄. 회피는 왜 굴리는지(또는 왜 못 굴리는지)를 같이 */
export function diceLine(stage: number, ui: LessonUi): CoachLine {
  const r = ui.roll
  const kind = r?.kind === 'impact' ? { ko: '충격', en: 'Impact' } : r?.kind === 'melee' ? { ko: '근접 공격', en: 'Melee' } : { ko: '사격', en: 'Shooting' }
  const next = { ko: "아래 버튼을 눌러 다음 단계로 가요.", en: 'Press the button below to go on.' }
  switch (ui.diceStep) {
    case 'hit':
      return { stage, ko: `${kind.ko}: 명중 수치${r ? `(${r.hitTarget}+)` : ''} 이상이 나온 주사위만 맞아요.`, en: `${kind.en}: dice at or above the Hit value${r ? ` (${r.hitTarget}+)` : ''} hit.`, do: next, ref: '8.7.4' }
    case 'surge':
      return { stage, ko: '상성: 무기와 대상이 맞으면 일부 명중이 방어를 건너뛰어요. 자세한 건 ‘누구를 쏠까’와 ‘상성’ 장에서 봐요.', en: 'Surge: when weapon and target match, some hits skip armour. See the “Who to shoot” and “Surge” chapters.', do: next, ref: '8.7.4' }
    case 'defense':
      return { stage, ko: `방어: 맞는 쪽이 굴려서 방어 수치${r?.armTarget ? `(${r.armTarget}+)` : ''} 이상이면 그 명중을 막아요.`, en: `Armour: the target rolls; at or above Armour${r?.armTarget ? ` (${r.armTarget}+)` : ''} blocks a hit.`, do: next, ref: '8.7.4' }
    case 'evade':
      return { stage, ...evadeText(r), do: next, ref: '8.7.4' }
    case 'damage':
      return { stage, ko: '피해: 남은 주사위만큼 피해를 주고, 체력이 다 찬 모형을 제거해요.', en: 'Damage: remaining dice deal damage; models whose HP is filled are removed.', do: next, ref: '8.7.4' }
    default:
      return r?.kind === 'impact'
        ? { stage, ko: '돌격이 닿으면 저글링이 먼저 충격 공격을 해요. 근접 공격 전에 들어오는 덤이에요.', en: 'A connecting charge lets the Zerglings make an Impact attack first, a bonus before melee.', do: next, ref: '8.7.7' }
        : { stage, ko: '공격하는 모형 수 × 무기 타수만큼 주사위를 굴려요.', en: 'Roll models × Rate of Attack dice.', do: next, ref: '8.7.4' }
  }
}

/** 1장 '지금 할 일': 설명은 짧게, 할 일은 따로 한 줄 */
export function coachBasics(g: Game, ui: LessonUi): CoachLine {
  const me = ui.me
  const myTurn = g.turn === me && !g.passed.includes(me)
  const sel = ui.selected
  const wait = { ko: '상대가 움직이는 걸 지켜보세요.', en: 'Watch the opponent.' }
  if (g.phase === 'rolloff')
    return ui.rolled
      ? { stage: 0, ko: '이긴 쪽이 먼저 할지 나중에 할지 정해요. 이번엔 저그가 먼저 해요.', en: 'The winner chooses who goes first. Zerg goes first this time.', do: { ko: '아래 버튼을 누르세요.', en: 'Press the button below.' }, ref: '3.2' }
      : { stage: 0, ko: '양쪽이 주사위 2개를 굴려 합이 큰 쪽이 먼저 할지 정해요.', en: 'Both roll 2 dice; the higher total decides who goes first.', do: { ko: '아래 버튼을 눌러 굴려 보세요.', en: 'Press the button below to roll.' }, ref: '3.2' }

  if (g.phase === 'movement') {
    if (!myTurn) {
      if (g.passed.includes(me)) return { stage: 2, ko: '패스하면 이 단계에서는 더 하지 않아요.', en: 'Once you pass, you are done for this phase.', do: wait, ref: '8.2.1' }
      return { stage: 1, ko: '양쪽은 유닛을 하나씩 번갈아 움직여요. 저글링이 판 위쪽 가장자리로 들어와요.', en: 'Players take turns, one unit at a time. The Zerglings enter from the top edge.', do: wait, ref: '8.2' }
    }
    if (ui.mode === 'deploy')
      return { stage: 1, ko: '모든 유닛은 판 밖에서 시작해, 내 가장자리(판 아래쪽)로 들어와요.', en: 'Units start off the board and enter from your edge (bottom).', do: { ko: '판 아래쪽을 눌러 해병을 놓으세요.', en: 'Tap near the bottom edge to place the Marines.' }, ref: '8.5.5' }
    if (sel && !sel.onField) return { stage: 1, ko: '판 밖의 유닛이 들어오는 행동을 전개라고 해요.', en: 'Bringing a unit onto the board is called Deploying.', do: { ko: "'전개'를 누르세요.", en: 'Press Deploy.' }, ref: '8.5.5' }
    if (!eligibleUnits(g, me).length)
      return { stage: 2, ko: '할 게 없으면 패스해요. 먼저 패스한 쪽이 다음 단계(공세)를 먼저 시작해요.', en: 'Nothing left? Pass. Whoever passes first starts the next phase.', do: { ko: "'패스'를 누르세요.", en: 'Press Pass.' }, ref: '8.4.2' }
    return { stage: 1, ko: '내 차례예요. 한 번에 유닛 하나만 움직여요.', en: 'Your turn. You act with one unit at a time.', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.2' }
  }

  if (g.phase === 'assault') {
    if (ui.pending === 'attack') return diceLine(3, ui)
    if (ui.pending === 'charge')
      return { stage: 3, ko: '돌격: 속도 + 주사위 1개만큼 달려가 적에게 붙어요. 붙으면 두 유닛은 교전 상태가 돼요.', en: 'Charge: run Speed + 1 die to reach the enemy. If it reaches, both units are Engaged.', do: { ko: '아래 버튼을 누르세요.', en: 'Press the button below.' }, ref: '8.7.7' }
    if (!myTurn) {
      // 돌격 성공 직후: 판에서 저글링이 달려오는 걸 보여 주는 동안
      if (g.log[g.log.length - 1]?.ko.endsWith('돌격 성공'))
        return { stage: 3, ko: '저글링이 해병에게 달려와 붙었어요. 이제 두 유닛은 교전 중이에요. 곧 충격 공격이 이어져요.', en: 'The Zerglings ran in and are now Engaged with the Marines. An Impact attack follows.', do: { ko: '판에서 저글링이 움직이는 걸 보세요.', en: 'Watch the Zerglings move on the board.' }, ref: '8.7.7' }
      if (g.passed.includes(me)) return { stage: 3, ko: '상대가 남은 유닛으로 행동해요.', en: 'The opponent finishes its activations.', do: wait, ref: '8.6.2' }
      return { stage: 3, ko: '공세 단계: 유닛마다 사격이나 돌격을 해요. 먼저 패스한 저그가 먼저 해요.', en: 'Assault: each unit shoots or charges. Zerg passed first, so it goes first.', do: wait, ref: '8.6.1' }
    }
    if (ui.mode === 'shoot') return { stage: 3, ko: '사거리 안의 적만 고를 수 있어요.', en: 'Only enemies in range can be picked.', do: { ko: '저글링을 누르세요.', en: 'Tap the Zerglings.' }, ref: '8.7.3' }
    if (ui.mode === 'charge') return { stage: 3, ko: '', en: '', do: { ko: '돌격할 저글링을 누르세요.', en: 'Tap the Zerglings to charge.' }, ref: '8.7.7' }
    if (sel) {
      if (isEngaged(g, sel) && canShoot(g, sel))
        return { stage: 3, ko: '저글링과 붙어 있어도 쏠 수 있어요. 대신 저글링은 회피 굴림을 해요.', en: 'You can shoot even while Engaged, but the Zerglings get an Evade roll.', do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' }, ref: '8.7.3' }
      if (canShoot(g, sel)) return { stage: 3, ko: '저글링이 사거리 안에 있어요.', en: 'The Zerglings are in range.', do: { ko: "'사격'을 누르세요.", en: 'Press Shoot.' }, ref: '8.7.3' }
      return { stage: 3, ko: '쏠 적이 없으면 위치 사수로 끝내요.', en: 'No target: Hold.', do: { ko: "'위치 사수'를 누르세요.", en: 'Press Hold.' }, ref: '8.7.1' }
    }
    if (!eligibleUnits(g, me).length) return { stage: 3, ko: '모든 유닛이 행동했어요.', en: 'Every unit has acted.', do: { ko: "'패스'를 누르세요.", en: 'Press Pass.' }, ref: '8.6.2' }
    return { stage: 3, ko: '내 차례예요.', en: 'Your turn.', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.6' }
  }

  if (g.phase === 'combat') {
    if (ui.pending === 'attack') return diceLine(4, ui)
    if (!myTurn) return { stage: 4, ko: '전투 단계: 서로 붙어 있는(교전 중인) 유닛끼리 근접 공격해요.', en: 'Combat: Engaged units fight in melee.', do: wait, ref: '8.8' }
    if (ui.mode === 'pilein') return { stage: 4, ko: '대열 정비: 떨어진 모형을 적에게 더 붙일 수 있어요. 건너뛰어도 돼요.', en: 'Pile in: you may move models closer. You can skip it.', do: { ko: '건너뛰거나 모형을 붙이세요.', en: 'Skip, or move models in.' }, ref: '8.8.1' }
    if (ui.mode === 'melee') return { stage: 4, ko: '', en: '', do: { ko: '저글링을 누르세요.', en: 'Tap the Zerglings.' }, ref: '8.8.1' }
    if (sel) return { stage: 4, ko: '근접 무기로 공격해요.', en: 'Fight with a melee weapon.', do: { ko: '근접 공격을 고르세요.', en: 'Pick the melee attack.' }, ref: '8.8.1' }
    if (!eligibleUnits(g, me).length) return { stage: 4, ko: '', en: '', do: { ko: "'패스'를 누르세요.", en: 'Press Pass.' }, ref: '8.8' }
    return { stage: 4, ko: '전투 단계: 교전 중인 유닛끼리 근접 공격해요.', en: 'Combat: Engaged units fight.', do: { ko: '해병을 고르세요.', en: 'Pick the Marines.' }, ref: '8.8' }
  }

  if (g.phase === 'control')
    return { stage: 5, ko: '라운드 끝: 마커 가까이(3″) 더 많이 있는 쪽이 마커를 점령해요.', en: 'Round end: whoever has more near a marker (3″) Controls it.', do: { ko: '아래 버튼을 누르세요.', en: 'Press the button below.' }, ref: '8.9.1' }
  if (g.phase === 'vp')
    return { stage: 5, ko: '승점은 임무 카드대로 받아요. 1라운드는 쓰러뜨린 적만큼만 받아요. (‘승점’ 장에서 자세히)', en: 'VP follow the mission card. In round 1 you score only for enemies destroyed (chapter 3).', do: { ko: '아래 버튼을 누르세요.', en: 'Press the button below.' }, ref: '8.9.2' }
  return { stage: 5, ko: '', en: '' }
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
    if ((act === 'hold' || act === 'pass') && waiting.length) return { ko: '이 장에서는 먼저 모든 유닛을 전개해 봐요', en: 'Deploy every unit first in this chapter' }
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
  no: 0,
  part: 4,
  phaseNotes: true,
  title: { ko: '한 라운드 흐름', en: 'One round' },
  summary: {
    ko: '해병 대 저글링, 딱 한 라운드. 앞에서 배운 것들이 한 라운드에 어떤 순서로 이어지는지 봐요.',
    en: 'Marines against Zerglings, one round. See how everything so far fits into a round.',
  },
  goals: [
    { ko: '양쪽이 유닛을 하나씩 번갈아 움직여요.', en: 'Players take turns, one unit at a time.' },
    { ko: '한 라운드는 이동 → 공세(사격·돌격) → 전투(근접) → 득점 순서예요.', en: 'A round goes Movement → Assault (shoot, charge) → Combat (melee) → Scoring.' },
    { ko: '먼저 패스한 쪽이 다음 단계를 먼저 시작해요.', en: 'Whoever passes first starts the next phase.' },
  ],
  rounds: 1,
  stages: STAGES,
  coach: coachBasics,
  block: blockBasics,
  recap: [
    { ko: '굴림 대결(주사위 2개)로 누가 먼저 할지 정해요.', en: 'A roll-off (2 dice) decides who goes first.', ref: '3.2' },
    { ko: '유닛은 판 밖에서 시작해 내 가장자리로 들어와요 (전개).', en: 'Units start off the board and enter from your edge (Deploy).', ref: '8.5.5' },
    { ko: '하나씩 번갈아 움직이고, 먼저 패스한 쪽이 다음 단계를 먼저 시작해요.', en: 'Take turns one unit at a time; the first to pass starts the next phase.', ref: '8.2.1' },
    { ko: '공세 단계엔 사격·돌격, 전투 단계엔 붙어 있는 유닛끼리 근접 공격해요.', en: 'Shoot and charge in Assault; units in contact fight in Combat.', ref: '8.6' },
    { ko: '라운드가 끝나면 마커 점령을 정하고 임무 카드대로 승점을 받아요.', en: 'At round end, decide marker Control and score VP by the mission card.', ref: '8.9' },
  ],
  // 굴림 대결에서 저그가 이긴다 (lessons.test.ts)
  seed: 7,
  units: [
    { side: 'A', card: card('terran', 'Marine'), models: 6 },
    { side: 'B', card: card('zerg', 'Zergling'), models: 8 },
  ],
  config: basicsConfig(),
}


/** 요약 숫자 → 주사위 사다리 값 (눈은 정해진 규칙으로 지어낸다: 성공 열은 목표 이상, 실패 열은 목표 미만) */
export function summaryLadder(d: DiceSummary): LadderData {
  // 작은 해시: 줄마다·열마다 다른 값 (주기가 짧으면 두 줄로 나뉠 때 똑같아 보인다)
  const h = (i: number, seed: number) => {
    let x = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(seed + 7, 0x85ebca6b) ^ d.n * 131
    x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d)
    return (x ^ (x >>> 13)) >>> 0
  }
  const roll = (n: number, ok: number, target: number, seed: number) => {
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => h(a, seed) - h(b, seed))
    const good = new Set(order.slice(0, ok))
    const dice = Array.from({ length: n }, (_, i) =>
      good.has(i) ? Math.min(6, target + (h(i, seed + 50) % Math.max(1, 7 - target))) : 1 + (h(i, seed + 90) % Math.max(1, target - 1)),
    )
    return { dice, ok: dice.map((_, i) => good.has(i)), target }
  }
  const surge = d.surge ?? 0
  const hit = roll(d.n, d.hit, d.hitOn, 1)
  const hitCols = hit.ok.flatMap((ok, i) => (ok ? [i] : []))
  const through = d.hit - d.blocked
  const evaded = d.evadeOn ? (d.evaded ?? 0) : 0
  const tough = d.tough ?? 0
  const arm = roll(d.hit - surge, d.blocked - tough, d.armOn, 2)
  // 강인함: 실패한 방어 주사위 몇 개를 성공으로 (금색 테두리)
  const forced = arm.ok.flatMap((ok, i) => (ok ? [] : [i])).slice(0, tough)
  const armour = tough
    ? { ...arm, ok: arm.ok.map((ok, i) => ok || forced.includes(i)), forced, notes: [{ ko: `강인함(${tough}): 금색 테두리 주사위는 눈이 모자라도 막음`, en: `TOUGH (${tough}): gold-framed dice count as saves` }] }
    : arm
  return {
    hit: d.impact ? { ...hit, label: { ko: '충격', en: 'Impact' } } : hit,
    skip: hitCols.slice(d.hit - surge),
    armour,
    evade: d.evadeOn ? { ...roll(through, evaded, d.evadeOn, 3), why: d.why } : undefined,
    damagePer: Math.max(1, Math.round(d.dmg / Math.max(1, through - evaded))),
  }
}

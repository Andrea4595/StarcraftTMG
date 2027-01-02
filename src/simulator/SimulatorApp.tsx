import { Fragment, type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, ChevronRight, Compass, Download, History, Lightbulb, MessageSquareWarning, Pause, Play, Settings } from 'lucide-react'
import { planTarget, planUnit, tipPlans, tipSpotsCached, tipText } from './tip'
import { optionsInWorker, thinkInWorker } from './aiWorkerClient'
import { ThinkingLine } from './ThinkingBox'
import { nearestFit } from './nearestFit'
import { AiRate } from './AiRate'
import { gameSnapshot, topOptions } from './aiRating'
import { sendAiRating } from './aiRatingSend'
import { tipReasons } from './tipReason'
import { GAME_TOUR, Tour, TOUR_KEY } from './Tour'
import { SimFeedbackModal } from './SimFeedback'
import { SimUpdateBar } from './SimUpdates'
import { Modal } from '../components/Modal'
import type { WeaponProfile } from '../types'
import {
  DROP_R,
  baseDist,
  alive,
  unitDist,
  pickBlast,
  availableSupply,
  chargeOdds,
  chargeProblem,
  chargeRuleProblem,
  type ChargeOdds,
  autoPlaceRest,
  stretchRest,
  baseOf,
  extent,
  facingOf,
  isRound,
  isCross,
  checkDeploy,
  deployClear,
  checkLead,
  checkModelSpot,
  cohesionOf,
  withinCohesion,
  checkDisengage,
  checkMove,
  clampMove,
  currentSupply,
  eligibleUnits,
  waitingParent,
  engagedWith,
  getUnit,
  immobile,
  pickProblem,
  snapPick,
  nearLabel,
  respawnAt,
  respawnCap,
  respawnSpotAt,
  cardById,
  type SummonPick,
  type PickPt,
  fireWallRoute,
  hazardHit,
  hazardsFor,
  routeLength,
  alongRoute,
  elevationShort,
  isEngaged,
  modelsInRange,
  newGame,
  other,
  rangedTargetProblem,
  targetPreview,
  expectedDamage,
  shieldHp,
  templateAimProblem,
  unseenTargetModels,
  autoFlames,
  flamerAims,
  flamerLimit,
  flamerModels,
  type FlamePick,
  rollAttack,
  usesTemplate,
  maxRange,
  resolveMarkers,
  markersInReach,
  specialWinLead,
  markerColor,
  firingModels,
  armedModels,
  checkPileInLead,
  pileInMovable,
  pileInPlacement,
  PILE_IN,
  destroyedSupply,
  roundScore,
  speedOf,
  supplyLimit,
  weaponsFor,
  weaponUsable,
  effectiveWeapon,
  aiReaction,
  planReactions,
  activeOptions,
  afterDeployActives,
  blockedActives,
  ATTACK_ONLY,
  CHARGE_ONLY,
  RANGED_ONLY,
  remainingWeapons,
  placeTo,
  placeModelAt,
  entryEdges,
  nearestOnSeg,
  hasPayChoice,
  hasStatus,
  hiddenRevealedBy,
  isHidden,
  onCreep,
  timedLife,
  isBurrowed,
  missionActions,
  aiActivation,
  needsRoundStart,
  type FlowHooks,
  type StepGate,
  type ActiveOption,
  type ReactionOption,
  type Trigger,
  type AttackRoll,
  type ChargeRoll,
  type ChargeFixAsk,
  type CasualtyAsk,
  casualtyOptions,
  updateUnit,
  placeUnit,
  chargeLeadAt,
  chargeLeadSpots,
  chargePlacement,
  chargeRestAt,
  meleeAttackers,
  meleeTargets,
  type Game,
  type Phase,
  type AiPlan,
  type AiOption,
  type LogEntry,
  type AiThinkStep,
  type Model,
  type PlacementCheck,
  type PlaceKind,
  type DeployRoute,
  deployEndsActivation,
  deployRoutes,
  REINFORCE_RANGE,
  dropChoices,
  surpriseChoices,
  SURPRISE_RANGE,
  type Side,
  type Unit,
  relicDropProblem,
  snapRelicDrop,
  displacedPick,
  displaceSpot,
  TOKEN_R,
  MARKER_R,
  relicPickups,
  type RelicPicks,

  abilityCmd,
  applyCommand,
  autoAttackSteps,
  findReaction,
  pendingDash,
  seeded,
  counted,
  rngDraws,
  setEngineRng,
  setDecisionRng,
  replayChoices,
  type Cmd,
  type ChoiceEntry,
  isDivide,
  quarterOf,
  quarterTally,
  freeEdges,
  flankPoint,
  type BoardEdge,
} from '../engine'
import type { HitShow, UseShow } from '../engine'
import { HitCallout, UseCallout } from './UseCallout'
import { useLang, useLocalize, useT } from '../LangContext'
import { localizeTag } from '../components/card/tagLabels'
import { QuarterGrid } from './QuarterGrid'
import { josa } from '../korean'
import { TOKENS } from '../data/tokens'
import { RuleRefButton } from '../components/RuleRefButton'
import { StatBoxes } from '../components/card/StatBoxes'
import { PhaseBadge } from '../components/card/PhaseBadge'
import { SquadTable } from '../components/card/SquadTable'
import { KeywordButton } from '../components/card/KeywordButton'
import { keywordEntryForName } from '../components/card/keywordHighlight'
import type { KeywordEntry } from '../data/keywords'
import { DieFace } from '../components/DieFace'
import { Stepper } from '../components/Stepper'
import { Board, boardSettled, type SpotTag, type BoardFocus, type BoardHighlight, type BoardHazard, type BoardKeepOut, type BoardPreview, type BoardThreat } from './Board'
import { aroundPts, movedUnits, unitPts } from './camera'
import { AttackDice, type AttackDiceAt } from './AttackDice'
import { ReactionPrompt, declaredChargeOdds } from './ReactionPrompt'
import { Recorder, type AiDecision } from './gameRecord'

/** '방금' 띠의 AI 행동 평가에 쓸 것: 행동 전 판, 이번 활성화의 AI 판단들, 보인 기록 줄 */
type NoticeAi = { before: Game; side: Side; decisions: AiDecision[]; lines: LogEntry[] }
import { clearSaved, loadSaved, restoreSetup, saveBase, storeSaved, type SavedGame } from './savedGame'
import { openActivation, type OpenActivation } from './openActivation'
import { Choice, DecisionCard, PassButton, useCostLabel } from './Decision'
import { AiSpeedControl } from './recentAction'
import { AutoFill, DiceOverlay, RoundRollOff } from './DiceOverlay'
import { ScenarioDetailModal, type ScenarioDetail } from '../roster/components/ScenarioCardsSection'
import { ScenarioIntroModal } from './ScenarioIntro'
import { BattlefieldIcon, MissionIcon } from '../roster/components/scenarioIcons'
import { setFeedbackContext } from '../roster/feedback'
import { noteRoute } from './knownRoutes'
import { AI_DELAY, diffActivation, noteStep, snapshot, type ActivationSnapshot, type AiSpeed, type RecentAction } from './recent'
import { SupplyBar } from './SupplyBar'
import { HpGauge } from './HpGauge'
import { SetupScreen, quickSetup, buildConfig, defaultSetup, newTerrainSeed, resolveRandom, inviteSide, sideColorVars, setupFactions, withRoster, type RandomPicks, type SetupState } from './SetupScreen'
import { Lockstep, createNextRoom, createRoom, ensureUid, joinRoom, mySide, readRoom as readRoomOnce, roomFromUrl, rosterWithBring, unpackRoster, watchRoom, type RoomDoc } from './net'
import { NetLobby, type NetView } from './NetLobby'
import { NetChat } from './NetChat'
import { ReplayView } from './ReplayView'
import { buildReplay, downloadText, replayText, type Replay, type ReplayChat } from './replay'
import type { ChatMsg } from './net'
import { loadReplay, replayFromUrl, replayUrl, sharedFrom, uploadReplay } from './replayShare'
import { packReplay, unpackReplay } from './replayPack'
import { saveHistory, type PlayFile } from './playHistory'
import { PlayHistoryModal, downloadPlayFile } from './PlayHistory'
import { importRoster } from './rosterImport'
import { useAuth } from '../AuthContext'
import { useMediaQuery } from '../roster/useMediaQuery'
import { boardFlipFor } from './boardFlip'
import { SimUnitCard } from './RosterView'
import { SideTray } from './SideTray'
import { PayPicker } from './PayPicker'
import { RACE_DATA } from './races'
import { AbilityChipsRow } from '../roster/components/AbilityChipsRow'
import { FIRE_LABEL, MELEE_LABEL } from '../roster/rosterCalc'
import { TermModal, linkTerms, termIndex, type TermHit } from './TermLinks'
import { LessonCard, LessonCoach, LessonEnd, LessonIntro, LessonPicker, PhaseNote, PracticeIntro, PRACTICE_NO } from './lesson/LessonCoach'
import { type DiceStep, type Lesson, type LessonAction } from './lesson/lessons'
import { LESSONS } from './lesson/registry'
import { PracticeReview } from './PracticeReview'
import { practiceReview, type ReviewItem } from './practiceReview'
import { TUTORIAL_ROSTERS } from './tutorialRosters'
import { entryRoute } from './entryPath'
import { setDragPref, useDragPref } from './dragPref'

type Mode = { kind: 'deploy'; route?: DeployRoute } | { kind: 'move' | 'run' | 'disengage' | 'pilein' } | { kind: 'place'; range: number; name?: { ko: string; en: string }; /** 놓은 뒤 활성화가 끝나는 능력 (탑승 준비 됐나요?: 행동 대신 배치) */ ends?: boolean; /** 대표 모형을 놓은 자리 (나머지는 대형 안에서 다시 놓는다, 확정을 눌러야 놓인다) */ staged?: Model[]; /** 다시 집어 든 모형 번호 */ lift?: number | null } | { kind: 'summon'; pick: SummonPick; ends?: boolean; cmd: Extract<Cmd, { t: 'ability' }>; wasActing?: string | null; pts?: { x: number; y: number }[]; partial?: Game; /** 구조물: 고른 자리 (확정을 눌러야 놓인다) */ staged?: PickPt } | { kind: 'respawn'; x: number; max: number; spots: { x: number; y: number }[]; ends?: boolean; after: boolean; cmd: Extract<Cmd, { t: 'ability' }>; wasActing?: string | null } | { kind: 'shoot'; weapon: WeaponProfile } | { kind: 'charge' } | { kind: 'melee'; weapon: WeaponProfile }
type SummonMode = Extract<Mode, { kind: 'summon' }>
/** 구조물(포탑·수정탑 등)을 놓는 자리 고르기: 누르면 자리만 잡고, 확정을 눌러야 놓는다 */
const structurePick = (p: SummonPick) => !!p.cardId && !!cardById(p.cardId)?.abilities.some((a) => a.kind === 'rule' && a.id === 'Structure')
/** 소환·설치할 것을 그 베이스 크기로 그린 고스트 유닛 */
const summonGhost = (sel: Unit, p: SummonPick): Unit => {
  const card = p.cardId ? cardById(p.cardId) : undefined
  const base = card ? baseOf(card) : { a: p.token?.r ?? 0.5, b: p.token?.r ?? 0.5 }
  return { ...sel, card: card ?? sel.card, base, r: Math.max(base.a, base.b), models: [] }
}

type Pending =
  | { kind: 'attack'; id: number; roll: AttackRoll; step: StepGate; done: (roll: AttackRoll) => void; at?: AttackDiceAt }
  | { kind: 'charge'; id: number; roll: ChargeRoll; asked?: boolean; done: () => void }

/** 반응 묻기 창 */
interface Prompt {
  side: Side
  trig: Trigger
  options: ReactionOption[]
  resolve: (o: ReactionOption | null) => void
}

let pendingSeq = 1
let useSeq = 1

/** 시험용: ?askReact=A 면 자동으로 두는 쪽이라도 반응은 사람에게 묻는다 */
/** 돌격 거리를 늘리는 능력까지 생각해 판에 보여 줄 필요 눈의 끝 (케리건 도약 같은 큰 보너스) */
const CHARGE_SHOW_MAX = 13
const ASK_REACT: string[] = (new URLSearchParams(window.location.search).get('askReact') ?? '').split(',')

/** 로스터 앱의 '시뮬레이터에서 AI 상대로'로 열었으면 ?vs=로스터 id. 한 번 읽고 주소에서 지운다 (새로고침하면 평소처럼) */
const VS_ROSTER: string | null = (() => {
  const url = new URL(window.location.href)
  const id = url.searchParams.get('vs')
  if (id) {
    url.searchParams.delete('vs')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
  }
  return id
})()

const PHASE_LABEL: Record<string, [string, string, string]> = {
  movement: ['이동', 'Movement', '8.4'],
  assault: ['공세', 'Assault', '8.6'],
  combat: ['전투', 'Combat', '8.8'],
  control: ['득점·정리', 'Scoring', '8.9'],
  vp: ['득점·정리', 'Scoring', '8.9'],
}

const ACTIVE_PHASES = ['movement', 'assault', 'combat']
/** 활성화 중 무를 수 있는 명령 (주사위·반응이 안 나왔을 때만) */
/** 선택한 뒤 이만큼은 '무르기'를 눌러도 무시한다 (두 번 누름 방지) */
const UNDO_GUARD_MS = 600
const UNDOABLE = new Set<string>(['ability', 'place', 'deploy', 'move', 'pileIn', 'hold', 'mission'])
/** 대표 모형이 닿지 못하는 곳을 이만큼(″) 넘게 누르면 나머지 모형까지 한 번에 놓는다 */
const FAR_TAP = 0.5

/** 사격하는 유닛의 어느 모형에서도 지형에 가려 보이지 않는 적 모형 (7.1). 연계 타격이면 고른 아군 모형에서 잰다 */
function unseenModels(g: Game, sel: Unit, weapon: WeaponProfile): Record<string, number[]> {
  const out: Record<string, number[]> = {}
  for (const e of g.units) {
    if (e.side === sel.side || !e.onField || !alive(e)) continue
    const ids = unseenTargetModels(g, sel, e, effectiveWeapon(g, sel, e, weapon).weapon)
    if (ids.length) out[e.uid] = ids
  }
  return out
}

/** 능력의 사거리 (마우스를 올리면 판에 원으로): 놓을 자리 거리, 배치(X), 카드 문구의 'Within N″' 순 */
function abilityRange(a: { rule: { en: string } }, o?: { pick?: { near?: { within: number } }; place?: { range: number } }): number | null {
  if (o?.pick?.near) return o.pick.near.within
  if (o?.place) return o.place.range
  const m = /Within (\d+)(?:"|″|\s*inch)/i.exec(a.rule.en) ?? /PLACE \((\d+)\)/.exec(a.rule.en)
  return m ? Number(m[1]) : null
}

/** X자 베이스를 돌려 볼 각도(°): 1, -1, 2, -2, … 45 (지금 방향에 가까운 쪽부터) */
const TURN_STEPS: number[] = [45]
for (let d = 44; d >= 1; d--) TURN_STEPS.unshift(d, -d)
/** 빠르게 훑을 때 각도(°): 5, -5, 10, … 45 */
const TURN_COARSE = TURN_STEPS.filter((d) => d % 5 === 0)

export function SimulatorApp() {
  const t = useT()
  const { lang, setLang } = useLang()
  const localize = useLocalize()
  const cardCost = useCostLabel()
  // LangProvider가 로스터 앱 제목을 넣으므로, 그 뒤에 시뮬레이터 제목으로 덮는다
  useEffect(() => {
    const id = setTimeout(() => {
      document.title = lang === 'en' ? 'StarcraftTMG Rules Engine Simulator (Unofficial)' : 'StarcraftTMG 규칙 엔진 시뮬레이터 (비공식)'
    })
    return () => clearTimeout(id)
  }, [lang])
  const [setup, setSetup] = useState<SetupState>(() => defaultSetup(VS_ROSTER))
  /**
   * 지금 판의 정해진 설정: '무작위' 로스터·판을 시작할 때 정한 것. setup은 다음 판을 위해 무작위 그대로 남으니,
   * 게임 화면(로스터 창·색)은 이걸 본다. 다른 길로 setup이 바뀌면(이어 하기·멀티 등) setup 그대로
   */
  const [played, setPlayed] = useState<{ for: SetupState; s: SetupState } | null>(null)
  const gameSetup = played && played.for === setup ? played.s : setup
  const [game, setGame] = useState<Game | null>(null)
  /** 단계별 튜토리얼 중인 장 (lesson/). 끝나면 시작 화면 설정을 되돌린다 */
  const [lesson, setLesson] = useState<Lesson | null>(null)
  const [lessonMenu, setLessonMenu] = useState(false)
  /** 튜토리얼 실전 장: 소개 화면 · 그 판이 실전 장인지 (게임 끝 화면에 룰북 안내) */
  const [practiceIntro, setPracticeIntro] = useState(false)
  const [tutPractice, setTutPractice] = useState(false)
  useEffect(() => {
    if (!game && !practiceIntro) setTutPractice(false)
  }, [game, practiceIntro])
  const lessonPrev = useRef<SetupState | null>(null)
  /** 이어 하기: 이 기기에 저장된 진행 중인 판 (시작 화면에 보인다) */
  const [saved, setSaved] = useState<SavedGame | null>(loadSaved)
  const [resumeError, setResumeError] = useState(false)
  /** 지금 판을 저장할 바탕 (처음 설정·로스터). 튜토리얼·친구와 대전·로스터 없는 판은 null */
  const saveRef = useRef<{ s: SetupState; rosters: SavedGame['rosters']; order: SavedGame['order'] } | null>(null)
  /** 장의 마지막 라운드가 끝났다 (다음 라운드로 넘어가지 않고 장 끝 화면) */
  const lessonOver = !!lesson && !!game && (game.round > lesson.rounds || game.phase === 'gameOver' || !!lesson.over?.(game))
  /** 장 시작 화면 ('이 장에서 배울 것')을 보는 중 */
  const [lessonIntro, setLessonIntro] = useState(false)
  /** 튜토리얼: 단계가 바뀌면 '○○ 단계 끝 → 다음 단계' 안내 (Lesson.phaseNotes) */
  const [phaseNote, setPhaseNote] = useState<{ from: Phase; to: Phase } | null>(null)
  const prevPhase = useRef<Phase | null>(null)
  useEffect(() => {
    const p = prevPhase.current
    const now = game?.phase ?? null
    prevPhase.current = now
    if (!lesson?.phaseNotes || lessonOver || !p || !now || p === now) return
    // 이동 단계로 돌아오는 건 장을 다시 시작할 때뿐 (튜토리얼은 한 라운드 안에서 끝난다)
    if (p === 'rolloff' || p === 'setup' || now === 'vp' || now === 'gameOver' || now === 'movement') return
    setPhaseNote({ from: p, to: now })
  }, [game?.phase])
  /** 튜토리얼: 주사위 없이 정해 둔 장면 (Lesson.auto). 있으면 고르기 창 대신 코치 상자 버튼으로 넘어간다 */
  const lessonAuto = lesson && game && !lessonOver ? (lesson.auto?.(game) ?? null) : null
  /** 튜토리얼 시작 전·끝난 뒤·단계 안내·정해 둔 장면 중에는 상대가 움직이지 않는다 */
  /** 튜토리얼: 가운데 설명 카드가 떠 있다 (본 설명은 cardSeen에 적어 두고 다시 띄우지 않는다) */
  const [cardOpen, setCardOpen] = useState(false)
  const [cardSeen, setCardSeen] = useState<string | null>(null)
  const lessonWait = lessonOver || (!!lesson && (lessonIntro || !!phaseNote || !!lessonAuto || cardOpen))
  /** 튜토리얼: 주사위 창에서 보고 있는 단계 */
  const [diceStep, setDiceStep] = useState<DiceStep | null>(null)
  /** 상대 공격 직전: 공격자·방어자 비추기 */
  /** 상대의 공격·반응·카드 사용 순간: 판에서 그 유닛들만 비춘다 (line: 둘을 잇는 화살표) */
  /** 판 아래 대상 안내 띠 (Board onTip) */
  const [boardTip, setBoardTip] = useState<{ uid: string; text: string; info: boolean; next: boolean } | null>(null)
  const [spotlight, setSpotlight] = useState<{ tags: SpotTag[]; line?: { from: string; to: string; support?: boolean } } | null>(null)
  /** 상대가 반응·카드 능력을 쓴 순간의 알림 (판 위 작은 창, 소모된 카드) */
  const [useCallout, setUseCallout] = useState<{ key: number; use: UseShow; ok?: () => void } | null>(null)
  /** 공격 아닌 명중·피해 (단계 끝 추적 미사일·폭풍·담즙, 능력·카드): 판 위 작은 창 */
  const [hitCallout, setHitCallout] = useState<{ key: number; hit: HitShow; src: string | null; target: string } | null>(null)
  /** 튜토리얼: 이번 판에 교전한 채로 전투 단계를 맞았나 (장 끝 화면 안내) */
  const lessonFought = useRef(false)
  useEffect(() => {
    if (lesson && game?.phase === 'combat' && game.units.some((u) => u.onField && alive(u) && isEngaged(game, u))) lessonFought.current = true
  }, [lesson, game])
  /* ───────── 친구와 대전 (멀티 플레이): 방·링크·선택 기록 주고받기 (net.ts) ───────── */
  const [netView, setNetView] = useState<NetView | null>(() => (roomFromUrl() ? { kind: 'loading' } : null))
  /** 게임 중 선택 기록 (없으면 혼자 하는 판) */
  const lockRef = useRef<Lockstep | null>(null)
  const [netTick, setNetTick] = useState(0)
  /** 상대가 반응을 고르는 중 */
  const [netWait, setNetWait] = useState<false | 'react' | 'charge' | 'casualty'>(false)
  const { signIn } = useAuth()
  const netStarted = useRef<string | null>(null)
  /** 친구와 대전 중인 방 (채팅·판 뒤집기용) */
  const [netRoom, setNetRoom] = useState<{ id: string; uid: string; me: Side; players: RoomDoc['players'] } | null>(null)
  const leaveRoom = () => {
    lockRef.current?.stop()
    lockRef.current = null
    netStarted.current = null
    setNetRoom(null)
    setNetView(null)
    setNetWait(false)
    history.replaceState(null, '', location.pathname)
  }
  /** 이번 판을 시작할 때 무작위로 정해진 판·임무·지형 테마 (선공 정하기 화면에서 알린다) */
  const [randomPicks, setRandomPicks] = useState<RandomPicks | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  /** 행동을 마친 뒤 능력을 고르는 중인 유닛 (2.7.1) */
  const [afterAct, setAfterAct] = useState<string | null>(null)
  /** 판 위 마우스 자리 (이동·전개 고스트) */
  const [hoverAt, setHoverAt] = useState<{ x: number; y: number } | null>(null)
  /** 템플릿 무기 목표점으로 가리킨 대상 모형 (마우스는 올려 둔 모형, 터치는 첫 탭) */
  const [aimRaw, setAim] = useState<{ uid: string; mid: number; key: string } | null>(null)
  /** 템플릿 목표점이 될 수 없는 모형을 가리키거나 눌렀을 때 (사거리·시야 밖): 안내에 이유를 보인다 */
  const [aimBadRaw, setAimBad] = useState<{ uid: string; mid: number; key: string } | null>(null)
  /** 화염 템플릿 놓기 (8.7.6 1단계): 대상 유닛, 놓은 템플릿(어느 모형이 어느 대상 모형 쪽으로), 지금 놓는 모형 */
  const [flamePlanRaw, setFlamePlan] = useState<{ key: string; target: string; picks: FlamePick[]; active: number | null } | null>(null)
  /** 화염 템플릿 놓는 중 누른, 템플릿을 놓을 수 없는 내 모형 (안내만) */
  const [flameBad, setFlameBad] = useState<number | null>(null)
  useEffect(() => setFlameBad(null), [flamePlanRaw])
  /** 카드 자원 줄에서 펼친 쪽 (그 쪽 전술 카드 목록) */
  /** 게임 중 임무·전장 카드 보기 */
  const [scenarioOpen, setScenarioOpen] = useState<ScenarioDetail | null>(null)
  /** 새 판을 시작하면 한 번 임무·전장 카드를 크게 띄운다 */
  const [scenarioIntro, setScenarioIntro] = useState(false)
  /** 사람이 비용을 낼 카드를 고르는 중: 능력(o) 또는 반응(react) */
  const [paying, setPaying] = useState<{ side: Side; cost: number; except?: string; what: string; go: (keys: string[]) => void; cancel?: () => void } | null>(null)
  const [mode, setMode] = useState<Mode | null>(null)
  /** 돌격 뒤 자리 조정 중 (8.7.7 4단계): models는 지금 자리 (첫째가 대표 모형), pick은 옮길 모형 순번 */
  /** 사상자 고르기 (8.7.4 5단계): 내 유닛이 잃을 모형을 판에서 차례로 누른다. gone = 고른 모형 */
  const [casualty, setCasualty] = useState<{ q: CasualtyAsk; gone: number[]; done: (ids: number[] | null) => void } | null>(null)
  const [chargeFix, setChargeFix] = useState<{ q: ChargeFixAsk; models: Model[]; pick: number | null; reason?: string; bad?: Model; done: (m: Model[] | null) => void } | null>(null)
  // 돌격 자리 고치기: 대표 모형이 끝날 수 있는 자리 (돌격 굴림 거리 안, 대상과 베이스 접촉)
  const chargeQ = chargeFix?.q
  const chargeSpots = useMemo(() => (chargeQ ? chargeLeadSpots(chargeQ.before, chargeQ.unit, chargeQ.targets ?? chargeQ.target, chargeQ.distance) : []), [chargeQ])
  /** 놓는 중인 모형들 (8.5.3: 대표 모형 먼저, 나머지는 하나씩). bad는 막 거절된 자리 */
  const [preview, setPreview] = useState<{ models: Model[]; ok: boolean; reason?: string; bad?: Model } | null>(null)
  /** 대표 모형을 고지대 쪽으로 눌렀는데 속도가 모자라 당겨 놓았을 때의 안내 (놓는 동안만 보인다) */
  const [reachNote, setReachNote] = useState<string | null>(null)
  /** 다음에 놓을 모형의 방향 (타원형 베이스: 돌린 뒤 놓는다). null이면 기본 방향 */
  const [nextRot, setNextRot] = useState<number | null>(null)
  /** 긴 토큰(화염 벽·역장 방벽)을 놓을 방향. null이면 가로 (긴 변이 판 좌우로) */
  const [longRot, setLongRot] = useState<number | null>(null)
  /** 이동·질주·이탈 때 사용자가 고른 대표 모형 (8.5.3). null이면 아직 안 고름 */
  const [leadId, setLeadId] = useState<number | null>(null)
  /** 놓기 전에 자기 모형을 눌러 대표 모형을 직접 고른 상태 (자동 선택을 끈다) */
  const [leadManual, setLeadManual] = useState(false)
  /** 다 놓은 뒤 다시 집어 든 모형 (preview.models의 자리). 다음 탭에 그 모형만 다시 놓는다 */
  const [regrab, setRegrab] = useState<number | null>(null)
  useEffect(() => setRegrab(null), [mode?.kind, selected])
  /** 끌어 옮기는 중인 모형 (커뮤니티 요청 2026-12-24): 0 이상은 놓은 모형(preview.models)의 자리, 음수는 아직 안 옮긴 모형 -(id+1) */
  const [dragKey, setDragKey] = useState<number | null>(null)
  useEffect(() => setDragKey(null), [mode?.kind, selected])
  const dragOn = useDragPref()
  useEffect(() => setLeadManual(false), [mode?.kind, selected])
  /** 이번 활성화에 대열 정비를 마친 유닛 (8.8.1 1단계는 한 번만) */
  const [pileDone, setPileDone] = useState<string | null>(null)
  /** 보조 무기(SIDEARM)를 더 쓸 수 있어 활성화를 이어 가는 유닛과 이미 쓴 무기 */
  const [sidearm, setSidearm] = useState<{ uid: string; used: string[] } | null>(null)
  /** 활성 능력을 써서 활성화가 시작된 유닛 (그 유닛이 행동을 마칠 때까지 다른 유닛은 못 고른다) */
  const [acting, setActing] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  /**
   * 아직 끝나지 않은 공격 주사위 창들 (id → 최신 상태). 반응(폭파·광자 과충전 등)이 공격 도중 명중 X(Y)를 내면
   * 그 주사위 창이 원래 창을 덮는다. 덮였던 공격은 여기서 이어 볼 자리를 찾아 다시 띄운다 (안 그러면 끝난 창만 남아 판이 멈춘다)
   */
  const liveAttacks = useRef(new Map<number, Extract<Pending, { kind: 'attack' }>>())
  const [termOpen, setTermOpen] = useState<TermHit | null>(null)
  /** 새 라운드 선공 굴림 대결 창 (승점이 같을 때) */
  const [roundRoll, setRoundRoll] = useState<{ A: [number, number]; B: [number, number]; first: Side; round: number } | null>(null)
  const [rolloff, setRolloff] = useState<{ A: [number, number]; B: [number, number]; rolling: boolean } | null>(null)
  const [vpGain, setVpGain] = useState<Record<Side, number> | null>(null)
  /** 유물 사냥: 사람이 고른 집을 유닛 (마커 번호 → uid, null = 들지 않음) */
  const [relicPicks, setRelicPicks] = useState<RelicPicks>({})
  /** 승점 획득을 나눠 보여 주는 단계: 0 파괴한 인구수, 1 마커 점수, 2 합계 */
  /** 득점 2단계 탭: 처음엔 합계 (반영 버튼이 있는 곳). 파괴한 인구수·마커 점수는 탭으로 자세히 (UI/UX 평가 2026-12-18) */
  const [vpStep, setVpStep] = useState(2)
  /** 라운드 종료 시 표지 옆 전개를 사람에게 묻는 중 (드롭십·대군주·차원 분광기) */
  const [dropStage, setDropStage] = useState(false)
  /** 능력 선택지에 마우스를 올렸을 때 보여 줄 사거리 */
  const [hoverRange, setHoverRange] = useState<number | null>(null)
  /** 잔해 부수기 버튼에 마우스를 올리면 그 잔해를 강조 */
  const [hoverTerrain, setHoverTerrain] = useState<string | null>(null)
  /** 고른 유닛의 무기 줄(또는 사격 버튼)에 마우스를 올리면(터치는 탭) 그 무기의 사거리를 판에 (사용자 요청 2026-12-19) */
  const [hoverWeapon, setHoverWeapon] = useState<WeaponProfile | null>(null)
  /** 대상이 있는 능력 선택지에 마우스를 올리면(터치는 첫 탭) 그 대상 유닛을 판에서 강조 (사용자 요청 2026-12-18) */
  const [hoverTarget, setHoverTarget] = useState<string[] | null>(null)
  const [touchArmed, setTouchArmed] = useState<string | null>(null)
  /** 같은 카드·같은 능력의 대상 고르기 (선택지 하나로 묶고, 판이나 목록에서 대상을 고른다) */
  const [targetPick, setTargetPick] = useState<{ key: string; opts: ActiveOption[] } | null>(null)
  useEffect(() => {
    setHoverTarget(null)
    setTouchArmed(null)
    setTargetPick(null)
  }, [selected, mode, game])
  useEffect(() => setHoverWeapon(null), [selected, mode])
  /** 반응형 능력을 쓸지 묻는 중 */
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  /** 반응을 처리하는 동안 (자동 상대가 끼어들지 않게) */
  const [gating, setGating] = useState(false)
  /** 반응 처리 중에는 화면이 다시 그려지기 전에 다음 판단을 하므로 최신 게임을 따로 들고 있는다 */
  const gameRef = useRef<Game | null>(null)
  gameRef.current = game
  /** 제보하기: 시뮬레이터에서 보낸 것으로 표시하고, 보낸 순간의 게임 상황을 함께 남긴다 (카드 글은 id만) */
  const uiRef = useRef<Record<string, unknown>>({})
  useEffect(() => {
    setFeedbackContext(() => {
      const g0 = gameRef.current
      const snap = g0 ? gameSnapshot(g0) : null
      return { source: 'simulator', context: JSON.stringify({ at: new Date().toISOString(), url: location.href, ui: uiRef.current, game: snap }) }
    })
    return () => setFeedbackContext(null)
  }, [])
  /** 게임 기록 (서버에 JSON으로 올림) */
  const recorder = useRef<Recorder | null>(null)
  /* ───────── 리플레이·텍스트 기록 (멀티 플레이 4단계) ───────── */
  const chatRef = useRef<ChatMsg[]>([])
  const onChatMessages = useCallback((m: ChatMsg[]) => {
    chatRef.current = m
  }, [])
  const [replayOpen, setReplayOpen] = useState<{ replay: Replay | null } | null>(null)
  const replayChat = (): ReplayChat[] => chatRef.current.map((c) => ({ side: c.side, text: c.text, n: c.n }))
  /** 지금까지의 기록을 처음부터 다시 돌린다 (끝난 판이면 판 전체) */
  const makeReplay = async (): Promise<Replay | null> => {
    const r = recorder.current
    const log = r?.rec.choices
    if (!r || !log) return null
    return buildReplay(r.start, log.seed, [...log.entries])
  }
  const openReplay = () => {
    setReplayOpen({ replay: null })
    void makeReplay().then((rp) => (rp ? setReplayOpen((o) => (o ? { replay: rp } : o)) : setReplayOpen(null)))
  }
  const downloadRecord = async (have?: Replay | null, rec?: Recorder, names?: (s: Side) => string) => {
    const rp = have ?? (await makeReplay())
    const r = rec ?? recorder.current
    if (!rp || !r) return
    const L = (x: { ko: string; en: string }) => (lang === 'en' ? x.en : x.ko)
    const text = replayText(rp, rec ? [] : replayChat(), {
      lang: lang === 'en' ? 'en' : 'ko',
      sideName: names ?? sideName,
      rosters: r.rec.setup.rosters,
      upgrades: Object.fromEntries(Object.entries(r.upgrades).map(([k, v]) => [k, v.map(L)])),
      date: new Date(r.rec.startedAt),
      seed: r.rec.choices?.seed,
      error: rp.error,
    })
    const stamp = r.rec.startedAt.slice(0, 16).replace(/[-:]/g, '').replace('T', '-')
    downloadText(`sctmg-game-${stamp}.txt`, text)
  }
  const [recStatus, setRecStatus] = useState<Recorder['status']>('idle')
  /** 다시 보기 링크 공유: 지금 판의 처음 설정·로스터·시드·선택 기록을 올리고 주소를 돌려준다 (replayShare.ts) */
  const shareData = () => {
    const r = recorder.current
    return r ? sharedFrom(r.setup, r.rec.choices?.seed, r.rec.choices?.entries) : null
  }
  const shareReplay = async () => {
    const d = shareData()
    if (!d) throw new Error('not shareable')
    const rp = replayOpen?.replay
    return replayUrl(await uploadReplay(d, rp ? packReplay(rp) : undefined))
  }
  /* ───────── 플레이 기록 보관함 (사용자 2026-12-22): 끝낸 판을 이 기기에 모아 두고 언제든 다시 본다 ───────── */
  const [historyOpen, setHistoryOpen] = useState(false)
  /** 보관함에 넣은 판 (게임 기록 id) */
  const [historySaved, setHistorySaved] = useState<string | null>(null)
  const playFileOf = (rp: Replay, g: Game): PlayFile | null => {
    const r = recorder.current
    if (!r) return null
    const L = lockRef.current
    const ai = r.setup.ai
    const kind: PlayFile['meta']['kind'] = L ? 'net' : ai.A && ai.B ? 'watch' : ai.A || ai.B ? 'ai' : 'local'
    const mine: Side | undefined = L ? L.me : kind === 'ai' ? (ai.A ? 'B' : 'A') : undefined
    const sr = sharedFrom(r.setup, r.rec.choices?.seed, r.rec.choices?.entries)
    return {
      kind: 'sctmg-replay',
      v: 1,
      meta: {
        id: r.rec.id,
        startedAt: r.rec.startedAt,
        savedAt: new Date().toISOString(),
        names: { A: g.config.players.A.name, B: g.config.players.B.name },
        races: r.setup.races,
        factions: setupFactions(r.setup),
        rosters: r.rec.setup.rosters,
        mission: g.config.mission.name,
        vp: g.vp,
        round: g.round,
        ...(mine ? { mine } : {}),
        kind,
        over: g.phase === 'gameOver',
      },
      replay: packReplay(rp),
      chat: replayChat(),
      upgrades: r.upgrades,
      seed: r.rec.choices?.seed,
      ...(sr ? { record: sr } : {}),
      ...(import.meta.env.VITE_COMMIT ? { commit: String(import.meta.env.VITE_COMMIT) } : {}),
    }
  }
  /** 다시 보기 창의 '재생용 파일' 단추 */
  const downloadCurrentFile = async (have?: Replay | null) => {
    const rp = have ?? (await makeReplay())
    const g = gameRef.current
    const f = rp && g && playFileOf(rp, g)
    if (f) downloadPlayFile(f)
  }
  /** 받은 다시 보기 링크(?replay=)로 열었을 때: 설정 화면 대신 그 다시 보기를 화면 가득 바로 재생한다 */
  const [sharedView, setSharedView] = useState<
    | { kind: 'loading' }
    | { kind: 'error' }
    | { kind: 'ready'; replay: Replay; rec: Recorder; names: Record<Side, string>; vars: CSSProperties }
    | null
  >(() => (replayFromUrl() ? { kind: 'loading' } : null))
  useEffect(() => {
    const id = replayFromUrl()
    if (!id) return
    let dead = false
    void (async () => {
      try {
        const sr = await loadReplay(id)
        const s = sr && restoreSetup(sr)
        if (!sr || !s) throw new Error('missing')
        setEngineRng(counted(seeded(sr.seed)))
        const g0 = newGame(buildConfig(s, raceName), s.units, { A: s.rosters?.A?.cards, B: s.rosters?.B?.cards })
        // 굳힌 다시 보기가 있으면 그대로 (앱이 바뀌어도 끝까지 재생), 없으면 선택 기록을 다시 돌린다
        const replay = sr.p ? unpackReplay(sr.p) : await buildReplay(g0, sr.seed, sr.entries)
        const rec = new Recorder(s, g0, sr.seed)
        rec.rec.choices!.entries = [...sr.entries]
        const ps = g0.config.players
        const same = ps.A.name === ps.B.name
        const names = { A: same ? `${ps.A.name} ${t('청색', 'Blue')}` : ps.A.name, B: same ? `${ps.B.name} ${t('적색', 'Red')}` : ps.B.name }
        if (!dead) setSharedView({ kind: 'ready', replay, rec, names, vars: sideColorVars(s.races, setupFactions(s)) })
      } catch (e) {
        console.warn('shared replay load failed', e)
        if (!dead) setSharedView({ kind: 'error' })
      }
    })()
    return () => {
      dead = true
    }
    // 처음 열 때 한 번만
  }, [])
  const closeShared = () => {
    history.replaceState(null, '', location.pathname)
    setSharedView(null)
  }
  useEffect(() => {
    if (game) recorder.current?.update(game)
  }, [game])
  useEffect(() => {
    const save = () => void recorder.current?.flush()
    window.addEventListener('pagehide', save)
    return () => window.removeEventListener('pagehide', save)
  }, [])
  const commit = (g: Game) => {
    gameRef.current = g
    setGame(g)
  }
  /** 위치 변환: 이 기기의 사람이 자리를 정할 토큰 (대표 모형 쪽 플레이어가 정한다). 정하는 동안 활성화 마무리는 displaceCont에 미뤄 둔다 */
  const localDisplace = (x: Game) => {
    for (const d of x.displaced ?? []) {
      if (!isLocal(d.by)) continue
      const p = displacedPick(x, d)
      if (p) return { d, ...p }
    }
    return null
  }
  const displaceCont = useRef<((g: Game) => void) | null>(null)

  const raceName = (id: string) => t({ terran: '테란', zerg: '저그', protoss: '프로토스' }[id] ?? id, id[0].toUpperCase() + id.slice(1))
  // 같은 종족끼리면 이름만으로는 구분이 안 되니 색을 붙인다 (B 적색, A 청색)
  const sideName = (s: Side) => {
    const ps = game?.config.players
    if (!ps) return s
    return ps.A.name === ps.B.name ? `${ps[s].name} ${s === 'B' ? t('적색', 'Red') : t('청색', 'Blue')}` : ps[s].name
  }
  const isAi = (s: Side) => setup.ai[s]
  /** 친구와 대전에서 상대 기기가 두는 쪽 */
  const isRemote = (s: Side) => !!lockRef.current && lockRef.current.me !== s
  /** 이 기기에서 사람이 두는 쪽 */
  const isLocal = (s: Side) => !isAi(s) && !isRemote(s)
  /** 굴림 대결·득점·다음 라운드처럼 고를 것 없는 진행은 한쪽(방을 만든 사람)만 실행해 기록한다. 따라갈 기록이 남았으면 기다린다 */
  const canSys = () => !lockRef.current || (lockRef.current.me === 'A' && !lockRef.current.next)
  const spectate = setup.ai.A && setup.ai.B
  // 친구와 대전에서는 판을 돌려 자기 진입 경계가 아래에 오게 본다 (전개 카드에 따라 청색이 위일 수도 있다)
  const flipBoard = !!netRoom && boardFlipFor(game?.config, netRoom.me)
  /** 판 변 이름 (화면에 보이는 쪽: 판을 돌려 보면 위아래·좌우가 바뀐다) */
  const edgeName = (e: BoardEdge): { ko: string; en: string } => {
    const v = flipBoard ? ({ L: 'R', R: 'L', T: 'B', B: 'T' } as const)[e] : e
    return { L: { ko: '왼쪽', en: 'left' }, R: { ko: '오른쪽', en: 'right' }, T: { ko: '위쪽', en: 'top' }, B: { ko: '아래쪽', en: 'bottom' } }[v]
  }
  /* ───────── AI 대전 일시정지 (사용자 2026-12-18): AI가 새 행동을 시작하지 않고, 하던 행동은 다음 걸음에서 멈추며, 주사위 창도 저절로 넘어가지 않는다 ───────── */
  const [paused, setPaused] = useState(false)
  /** 자동 상대가 지금 따져 보는 단계 ('자동으로 고르는 중…' 자리에 혼잣말로 보인다) */
  const [thinkSteps, setThinkSteps] = useState<AiThinkStep[]>([])
  const pausedRef = useRef(false)
  pausedRef.current = paused
  /** 일시정지가 풀릴 때까지 기다린다 (AI 활성화 안의 걸음 사이) */
  const untilResumed = () =>
    new Promise<void>((r) => {
      const tick = () => (pausedRef.current ? window.setTimeout(tick, 150) : r())
      tick()
    })
  /** 일시정지 버튼을 보일 판: AI가 한쪽이라도 두고, 친구와 대전·따라 하기가 아닐 때 */
  const canPause = !!game && (setup.ai.A || setup.ai.B) && !lockRef.current && !lesson && game.phase !== 'gameOver'
  useEffect(() => {
    if (!canPause) setPaused(false)
  }, [canPause])
  // PC: 스페이스로 일시정지·계속 (입력 칸·버튼에 초점이 있으면 그쪽 동작을 둔다)
  useEffect(() => {
    if (!canPause) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el?.closest('input, textarea, select, button, [contenteditable="true"], [role="dialog"]')) return
      e.preventDefault()
      setPaused((v) => !v)
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [canPause])

  /* ───────── 반응형 능력 (10.4)과 게임 흐름: 흐름은 엔진(flow.ts)이 맡고, 화면은 묻기·주사위 보여 주기만 ───────── */
  const askSide = (side: Side, trig: Trigger, options: ReactionOption[]) =>
    new Promise<ReactionOption | null>((resolve) => setPrompt({ side, trig, options, resolve }))

  // 연습 판 돌아보기: 연습 로스터로 사람(청색) 대 AI(적색) 판이 끝나면 튜토리얼에서 배운 것을 짚는다
  const [review, setReview] = useState<{ rec: string; items: ReviewItem[] | null } | null>(null)
  useEffect(() => {
    const r = recorder.current
    const choices = r?.rec.choices
    if (!game || game.phase !== 'gameOver' || !r || !choices || lesson || lockRef.current) return
    if (review?.rec === r.rec.id) return
    const names = new Set(Object.values(TUTORIAL_ROSTERS).map((x) => x.name))
    const ro = r.rec.setup.rosters
    if (!(r.rec.setup.ai.B && !r.rec.setup.ai.A && ro.A && ro.B && names.has(ro.A) && names.has(ro.B))) return
    const id = r.rec.id
    setReview({ rec: id, items: null })
    void practiceReview('A', r.start, choices.seed, [...choices.entries], game).then((items) => setReview((v) => (v?.rec === id ? { rec: id, items } : v)))
  }, [game, lesson, review])
  /** 흐름이 도는 동안 (자동 상대·입력이 끼어들지 않게) */
  const [running, setRunning] = useState(false)
  /**
   * 정보를 보는 유닛 (사용자 2026-12-22): 판·예비대에서 지금 고를 수 없는 유닛을 누르면 오른쪽(폰은 아래 창)에 짧게.
   * 카드 전문 모달은 그 정보의 '자세히'를 눌렀을 때만 (detailCard)
   */
  const [detailUid, setDetailUid] = useState<string | null>(null)
  const [detailCard, setDetailCard] = useState<string | null>(null)
  /** 판에서 마우스를 올린 유닛: 그 유닛의 모든 사거리·범위 */
  const [hoverUnit, setHoverUnit] = useState<string | null>(null)
  /** 정보 칸을 새로 열면 오른쪽 칸 안에서 보이게 한 번 굴린다 */
  const inspShown = useRef<string | null>(null)
  /** 마우스가 없는 화면 (터치): 올려 보기 대신 누른 유닛 정보로 */
  const noHover = useMediaQuery('(hover: none)')
  /** 넓은 화면은 정보를 오른쪽 칸에, 좁은 화면은 아래에서 올라오는 낮은 창으로 */
  const sideInfo = useMediaQuery('(min-width: 1100px)')
  const inspect = (uid: string | null) => {
    inspShown.current = null
    setDetailUid((cur) => (uid === cur ? null : uid))
  }
  // 끝낸 판은 플레이 기록 보관함에 (튜토리얼 따라 하기는 빼고)
  useEffect(() => {
    const r = recorder.current
    if (!game || game.phase !== 'gameOver' || running || lesson || !r?.rec.choices) return
    const id = r.rec.id
    if (historySaved === id) return
    setHistorySaved(id)
    void makeReplay()
      .then((rp) => {
        const f = rp && playFileOf(rp, game)
        return f ? saveHistory(f) : undefined
      })
      .catch((e) => {
        console.warn('play history save failed', e)
        setHistorySaved((v) => (v === id ? null : v))
      })
    // 판이 끝난 때 한 번
  }, [game, running, lesson])
  // 진행 중인 판 저장: 흐름이 멈춰 선택 기록이 명령 단위로 끝난 때마다 (끝난 판은 지운다)
  useEffect(() => {
    const base = saveRef.current
    const choices = recorder.current?.rec.choices
    if (!game || !base || !choices || running) return
    if (game.phase === 'gameOver') {
      clearSaved()
      setSaved(null)
      saveRef.current = null
      return
    }
    const r = recorder.current!.rec
    storeSaved({
      v: 1,
      savedAt: new Date().toISOString(),
      recId: r.id,
      startedAt: r.startedAt,
      seed: choices.seed,
      entries: choices.entries,
      setup: { presetId: base.s.presetId, missionId: base.s.missionId, scale: base.s.scale, terrainSeed: base.s.terrainSeed, terrainTheme: base.s.terrainTheme, ai: base.s.ai },
      rosters: base.rosters,
      order: base.order,
      info: { round: game.round, vp: game.vp, names: { A: game.config.players.A.name, B: game.config.players.B.name }, mission: game.config.mission.name },
    })
  }, [game, running])
  const hooks = (): FlowHooks => ({
    ask: async (side, trig, options, g) => {
      const L = lockRef.current
      if (L) {
        // 친구와 대전: 기록에 이미 있는 답이면 그대로 (다시 들어와 따라가는 중), 상대 몫이면 상대 답을 기다린다
        const known = L.next
        if (known) {
          if (!('r' in known)) throw new Error('net: expected a reaction')
          return findReaction(options, known.r)
        }
        if (side !== L.me) {
          setNetWait('react')
          const e = await L.waitFor(L.applied)
          setNetWait(false)
          if (!('r' in e)) throw new Error('net: expected a reaction')
          return findReaction(options, e.r)
        }
      }
      // 충격 나누기는 반응이 아니라 돌격한 쪽의 선택: 자동 상대는 가장 나은 몫으로
      if (isAi(side) && trig.kind === 'impactSplit') return options.reduce((a, b) => (b.weight > a.weight ? b : a))
      if (isAi(side) && !ASK_REACT.includes(side)) return aiReaction(planReactions(g, side, options))
      const pick = await askSide(side, trig, options)
      setPrompt(null)
      return pick
    },
    onGame: commit,
    busy: setGating,
    beat: () => new Promise<void>((r) => setTimeout(r, aiSpeed === 'fast' ? 450 : aiSpeed === 'slow' ? 1600 : 1000)).then(boardSettled).then(untilResumed),
    // 다시 들어와 지난 기록을 따라가는 동안은 주사위 창 없이 바로
    showAttack: async (g0, roll, step) => {
      if (lockRef.current?.catchingUp) return autoAttackSteps(roll, step)
      // 상대(AI·친구)가 공격을 시작하면 주사위 전에 공격자·방어자를 판에서 잠깐 비춘다 (충격은 돌격 이동 때 이미 비춤)
      const side = g0.units.find((u) => u.uid === roll.attacker)?.side
      if (side && !isLocal(side) && roll.kind !== 'impact') {
        setSpotlight({ tags: [{ uid: roll.attacker, text: t('공격자', 'Attacker'), cls: 'side' }, { uid: roll.target, text: t('방어자', 'Defender'), cls: 'sim-spot-tag-def' }], line: { from: roll.attacker, to: roll.target } })
        aimAt(unitPts(g0, [roll.attacker, roll.target]), null)
        await new Promise<void>((r) => setTimeout(r, aiSpeed === 'fast' ? 700 : aiSpeed === 'slow' ? 1900 : 1300)).then(boardSettled).then(untilResumed)
      }
      return new Promise<AttackRoll>((done) => {
        setSpotlight(null)
        // 명중 X(Y): 판 위 작은 창(굴리기 전 안내)을 닫고 주사위 창으로
        setHitCallout(null)
        const id = pendingSeq++
        const p: Extract<Pending, { kind: 'attack' }> = {
          kind: 'attack',
          id,
          roll,
          step,
          done: (r) => {
            liveAttacks.current.delete(id)
            done(r)
          },
        }
        liveAttacks.current.set(id, p)
        setPending(p)
      })
    },
    // 상대(AI·친구)가 반응·카드 능력을 쓴 순간: 따로 한 행동처럼 판에서 쓴 유닛·받는 유닛을 비추고, 판 위 작은 창에 효과와 소모된 카드
    showUse: async (g0, use) => {
      if (lockRef.current?.catchingUp || isLocal(use.side)) return
      const uids = [use.unit, use.about].filter((x, i, a): x is string => !!x && a.indexOf(x) === i && !!g0.units.find((u) => u.uid === x && u.onField && u.models.length))
      const name = t(use.name.ko, use.name.en)
      const tags: SpotTag[] = uids.map((uid) => ({ uid, text: uid === use.unit || !use.unit ? name : t('받는 쪽', 'Affected'), cls: uid === use.unit || !use.unit ? 'side' : 'sim-spot-tag-help' }))
      const helps = use.unit && use.about && use.unit !== use.about && uids.length === 2
      const prev = focusRef.current
      setSpotlight(tags.length ? { tags, ...(helps ? { line: { from: use.unit!, to: use.about!, support: getUnit(g0, use.about!).side === use.side } } : {}) } : null)
      if (uids.length) aimAt(unitPts(g0, uids), null)
      if (spectate) {
        // AI끼리 구경: 저절로 넘어간다
        setUseCallout({ key: ++useSeq, use })
        const ms = (aiSpeed === 'fast' ? 900 : aiSpeed === 'slow' ? 2400 : 1600) + (use.spent.length ? 300 : 0)
        await new Promise<void>((r) => setTimeout(r, ms)).then(boardSettled).then(untilResumed)
      } else {
        // 사람이 두는 판: 상대가 무엇을 썼는지 읽고 '확인'을 눌러야 넘어간다 (사용자 2026-12-19)
        await new Promise<void>((r) => setUseCallout({ key: ++useSeq, use, ok: r }))
      }
      setSpotlight(null)
      setUseCallout(null)
      // 공격 중이었으면 원래 비추던 곳으로
      if (prev) setFocus({ ...prev, key: ++focusSeq.current })
      else releaseFocus()
    },
    // 공격 아닌 명중·피해: 주사위 창이 없어 판에서 낸 유닛·맞는 유닛을 비추고, 굴리기 전 → 결과 두 번 보여 준다 (양쪽 모두)
    showHits: async (g0, hit) => {
      if (lockRef.current?.catchingUp) return
      const tgt = g0.units.find((u) => u.uid === hit.target)
      if (!tgt || !tgt.onField || !tgt.models.length) return
      const src = hit.src && hit.src !== hit.target ? g0.units.find((u) => u.uid === hit.src && u.onField && u.models.length) : undefined
      const label = t(hit.label.ko, hit.label.en)
      const res = hit.stage === 'result'
      const tgtText = !res
        ? hit.x !== undefined
          ? t(`명중 ${hit.x}(${hit.dmg})`, `HITS ${hit.x} (${hit.dmg})`)
          : t(`피해 ${hit.dmg}`, `${hit.dmg} damage`)
        : hit.destroyed
          ? t('파괴', 'Destroyed')
          : hit.total
            ? t(`피해 ${hit.total}${hit.removed ? ` · ${hit.removed}기 제거` : ''}`, `${hit.total} dmg${hit.removed ? ` · -${hit.removed}` : ''}`)
            : t('피해 없음', 'No damage')
      const tags: SpotTag[] = [...(src ? [{ uid: src.uid, text: label, cls: 'side' as const }] : []), { uid: tgt.uid, text: tgtText, cls: res && !hit.total ? 'sim-spot-tag-help' : 'sim-spot-tag-def' }]
      const prev = focusRef.current
      setSpotlight({ tags, ...(src ? { line: { from: src.uid, to: tgt.uid } } : {}) })
      setHitCallout({ key: ++useSeq, hit, src: src ? localize(src.card.name) : null, target: localize(tgt.card.name) })
      // 판 아래쪽 작은 창이 유닛 이름표를 가리지 않게 화면 아래로 3″ 더 비운다
      const pts = unitPts(g0, src ? [src.uid, tgt.uid] : [tgt.uid])
      const low = pts.reduce((a, q) => (flipBoard ? Math.min(a, q.y) : Math.max(a, q.y)), flipBoard ? Infinity : -Infinity)
      aimAt([...pts, { x: pts.reduce((n, q) => n + q.x, 0) / pts.length, y: low + (flipBoard ? -4 : 4) }], null)
      const ms = res ? (aiSpeed === 'fast' ? 800 : aiSpeed === 'slow' ? 2000 : 1400) : aiSpeed === 'fast' ? 600 : aiSpeed === 'slow' ? 1700 : 1100
      await new Promise<void>((r) => setTimeout(r, ms)).then(boardSettled).then(untilResumed)
      if (!res) return
      setSpotlight(null)
      setHitCallout(null)
      // 단계 끝 효과는 '방금' 띠에도 남긴다 (다음 소식까지)
      if (hit.phaseEnd) {
        const line = g0.log[g0.log.length - 1]
        if (line) showNotice({ side: hit.side ?? undefined, lines: [t(`${PHASE_LABEL[hit.phaseEnd]?.[0] ?? ''} 단계 끝 · ${line.ko}`, `End of ${PHASE_LABEL[hit.phaseEnd]?.[1] ?? ''} · ${line.en}`)] })
      }
      if (prev) setFocus({ ...prev, key: ++focusSeq.current })
      else releaseFocus()
    },
    // 돌격 성공: 주사위 창을 닫고 모형이 달려가는 모습을 판에서 보여 준 뒤 충격 굴림으로
    afterChargeMove: () => (lockRef.current?.catchingUp ? Promise.resolve() : new Promise<void>((r) => setTimeout(r, 1500)).then(boardSettled).then(untilResumed)),
    showCharge: (_g, roll, again) => {
      // 판 애니메이션·'방금' 흔적이 엔진이 잰 돌격 길을 그대로 따라가게
      if (roll.success) noteRoute(roll.unit, roll.route)
      return lockRef.current?.catchingUp ? Promise.resolve() : new Promise<void>((done) => setPending({ kind: 'charge', id: pendingSeq++, roll, asked: again, done }))
    },
    onAttack: (e, roll) => {
      recorder.current?.attack(gameRef.current ?? game!, roll)
      actStart.current?.attacks.push({ attacker: e.attacker, target: e.target, damage: e.damage, removed: e.removed, kind: e.kind })
    },
    onDecision: (g0, side, plan, options, timing) => recorder.current?.decision(g0, side, plan, options, timing),
    // 자동 상대의 무거운 판단은 Web Worker에서: 생각하는 동안에도 화면·애니메이션이 멈추지 않는다
    think: (g0, side, focus) => thinkInWorker(g0, side, focus, (step) => setThinkSteps((prev) => (step.t === 'plan' ? [step] : [...prev, step]))),
    placeCharge: async (side, q) => {
      const L = lockRef.current
      if (L) {
        // 친구와 대전: 기록에 있으면 그대로, 상대 몫이면 상대 답을 기다린다
        const known = L.next
        if (known) return 'p' in known ? known.p.models : null
        if (side !== L.me) {
          setNetWait('charge')
          const e = await L.waitFor(L.applied)
          setNetWait(false)
          return 'p' in e ? e.p.models : null
        }
      }
      // 단계별 튜토리얼은 안내 흐름이 정해져 있어 자동 자리 그대로
      if (!isLocal(side) || lesson) return null
      const auto = getUnit(q.game, q.unit).models
      return new Promise<Model[] | null>((done) => setChargeFix({ q, models: auto, pick: null, done }))
    },
    pickCasualties: async (side, q) => {
      const L = lockRef.current
      if (L) {
        // 친구와 대전: 기록에 있으면 그대로, 상대 몫이면 상대 답을 기다린다
        const known = L.next
        if (known) return 'k' in known ? known.k.ids : null
        if (side !== L.me) {
          setNetWait('casualty')
          const e = await L.waitFor(L.applied)
          setNetWait(false)
          return 'k' in e ? e.k.ids : null
        }
      }
      // 자동 상대·단계별 튜토리얼은 자동으로 (공격자에게서 먼 모형부터)
      if (!isLocal(side) || lesson) return null
      setPending(null)
      return new Promise<number[] | null>((done) => setCasualty({ q, gone: [], done }))
    },
    onChoice: (e) => {
      // 전개 연출: 어느 길로 들어왔는지 기억해 판에서 진입 지점부터 걸어 들어오게 (고스트로 놓은 내 전개는 그 자리에 그대로)
      if ('c' in e && e.c.t === 'deploy') {
        deployedVia.current.set(e.c.unit, { route: e.c.route, quiet: quietDeploy.current === e.c.unit, t: Date.now() })
        quietDeploy.current = null
      }
      recorder.current?.choice(e)
      lockRef.current?.choice(e)
    },
  })
  /** 흐름 하나를 돌린다 (돌리는 동안 running) */
  const runningRef = useRef(false)
  async function run<T>(f: (h: FlowHooks) => Promise<T>): Promise<T> {
    setRunning(true)
    runningRef.current = true
    try {
      return await f(hooks())
    } finally {
      runningRef.current = false
      setSpotlight(null)
      setUseCallout(null)
      setHitCallout(null)
      setPending(null)
      liveAttacks.current.clear()
      setRunning(false)
    }
  }

  /** 막 전개한 유닛이 들어온 길 (판 연출용). quiet = 고스트로 이미 놓아 보여 줘서 다시 날아오지 않는다 */
  const deployedVia = useRef(new Map<string, { route: DeployRoute; quiet: boolean; t: number }>())
  const quietDeploy = useRef<string | null>(null)
  /** 명령 하나를 실행한다 (선택 기록에 남는다: commands.ts). 화면의 모든 진행은 이것으로 */
  const exec = (g0: Game, cmd: Cmd, fromNet = false): Promise<Game> => {
    // 친구와 대전: 다른 명령이 도는 중이거나 상대 기록을 아직 따라가는 중이면 이 기기의 새 명령은 받지 않는다 (기록 순서가 어긋나지 않게)
    const L = lockRef.current
    if (L && !fromNet && (runningRef.current || L.next)) return new Promise<Game>(() => {})
    // 흐름(추천대로 두기·자동 상대 등)이 도는 중에 누른 버튼은 받지 않는다: 남의 활성화 한가운데 패스·행동이 끼어들지 않게
    if (!L && runningRef.current) return new Promise<Game>(() => {})
    // 튜토리얼: 주사위 없이 정해 둔 결과 (Lesson.intercept)
    const caught = lesson?.intercept?.(g0, cmd)
    if (caught && 'game' in caught) return Promise.resolve({ ...caught.game, actSeq: (caught.game.actSeq ?? 0) + 1 })
    if (caught) {
      showNotice({ lines: [t(caught.refuse.ko, caught.refuse.en)] })
      return Promise.resolve(g0)
    }
    // 활성화 중 무르기: 이 기기 사람의 활성화 안 명령이면 실행 전 판을 남긴다. 그 밖의 명령(끝내기·패스·상대 명령 등)이 오면 고정
    const mine = !fromNet && !lesson && 'side' in cmd && isLocal(cmd.side) && UNDOABLE.has(cmd.t) && 'unit' in cmd && !(cmd.t === 'deploy' && (cmd.route.kind === 'drop' || cmd.route.kind === 'surprise'))
    if (!fromNet && 'side' in cmd && isLocal(cmd.side)) recorder.current?.afterUndo(cmd)
    if (!mine) {
      lockUndo()
      return run((h) => applyCommand(h, g0, cmd))
    }
    const unit = (cmd as { unit: string }).unit
    const u0 = undoRef.current
    const stack = u0 && u0.unit === unit && u0.config === g0.config ? u0 : { unit, config: g0.config, steps: [] }
    const draws0 = rngDraws()
    const n0 = recorder.current?.rec.choices?.entries.length ?? 0
    stack.steps.push({ game: g0, n: n0, net: L?.applied ?? 0, cmd, at: Date.now(), ui: { acting, selected, sidearm, afterAct } })
    undoRef.current = stack
    if (L) L.holding = true
    return run((h) => applyCommand(h, g0, cmd)).then((next) => {
      // 주사위를 굴렸거나 상대·내가 답한 반응·사상자·돌격 자리가 생겼으면 여기까지 고정 (결과를 보고 다시 고르지 못하게)
      const added = recorder.current?.rec.choices?.entries.slice(n0) ?? []
      if (rngDraws() !== draws0 || added.some((e) => !('c' in e))) lockUndo()
      else setUndoN(stack.steps.length)
      return next
    })
  }
  /**
   * 활성화 중 무르기 (사용자 2026-12-27): 한 활성화 안에서 주사위·반응 전까지의 선택은 몇 번이든 무른다.
   * 명령마다 실행 전 판과 기록 길이를 남기고, 무르면 그 판으로 돌아가 기록을 자른다 (주사위를 안 굴렸으니 시드 흐름도 그대로).
   * 친구와 대전: 무를 수 있는 동안은 내 선택을 보내지 않고 쥐고 있다가 고정될 때 보낸다 (Lockstep.holding)
   */
  const undoRef = useRef<{ unit: string; config: Game['config']; steps: { game: Game; n: number; net: number; cmd: Cmd; at: number; ui: { acting: string | null; selected: string | null; sidearm: { uid: string; used: string[] } | null; afterAct: string | null } }[] } | null>(null)
  const [undoN, setUndoN] = useState(0)
  /** 활성화를 다 마치고 끝내기만 남았다 (무를 수 있어서 바로 끝내지 않고 기다린다) */
  const [endWait, setEndWait] = useState<string | null>(null)
  function lockUndo() {
    undoRef.current = null
    setUndoN(0)
    const L = lockRef.current
    if (L) {
      L.holding = false
      L.flush()
    }
  }
  // 새 판(설정이 바뀜)이면 무르기 기록을 버린다
  const gameConfig = game?.config
  useEffect(() => {
    undoRef.current = null
    setUndoN(0)
    setEndWait(null)
  }, [gameConfig])
  const canUndo = (uid: string, g: Game) => undoN > 0 && undoRef.current?.unit === uid && undoRef.current.config === g.config && !runningRef.current
  function undoStep() {
    const st = undoRef.current
    // 고른 바로 뒤의 누름은 무시: '위치 사수'를 두 번 누르면 같은 자리에 생긴 '무르기'가 눌렸다 (무르기 기록 2027-01-02, 0.1~1.8초)
    const last = st?.steps[st.steps.length - 1]
    if (last && Date.now() - last.at < UNDO_GUARD_MS) return
    const step = st?.steps.pop()
    if (!st || !step || runningRef.current) return
    const L = lockRef.current
    if (L && !L.rollback(step.net)) return lockUndo()
    const ch = recorder.current?.rec.choices
    if (ch) ch.entries.length = step.n
    if ('side' in step.cmd) recorder.current?.undo(step.game, { side: step.cmd.side, unit: st.unit, undone: step.cmd, ms: Date.now() - step.at, n: step.n, left: st.steps.length })
    if (!st.steps.length) lockUndo()
    else setUndoN(st.steps.length)
    setEndWait(null)
    setMode(null)
    setPreview(null)
    setNextRot(null)
    setLeadId(null)
    setFlamePlan(null)
    setPileDone(null)
    freePending.current = null
    freeMoving.current = null
    freeMoveBack.current = null
    setActing(step.ui.acting)
    setSelected(step.ui.selected)
    setSidearm(step.ui.sidearm)
    setAfterAct(step.ui.afterAct)
    commit(step.game)
  }
  /** 번개 돌진: 두 번째 돌격을 하지 않기로 한 유닛 */
  const dashSkip = useRef<string | null>(null)
  // 짧은 이동(소환 뒤 이동: 갑충탄)을 고르다 취소하면 제자리 0″ 이동으로 마친다 (원래 속도로 돌아간다)
  const freeMoving = useRef<string | null>(null)
  /** 능력·카드로 하는 짧은 이동 (자, 빨리빨리!): 자리를 확정할 때 비용을 치른다. 취소하면 쓰기 전 판으로 돌아가 카드가 남는다 */
  const freePending = useRef<{ before: Game; cmd: Extract<Cmd, { t: 'ability' }>; uid: string } | null>(null)
  /** 소환한 유닛의 짧은 이동이 끝나면 돌아갈 부모 유닛 (갑충탄) */
  const freeMoveBack = useRef<{ uid: string; ends: boolean } | null>(null)
  /** 짧은 이동을 마친 판: 소환한 유닛이었다면 부모 유닛을 다시 고르고 그 활성화를 이어 간다 */
  function afterFreeMove(next: Game, uid: string) {
    const back = freeMoveBack.current
    freeMoveBack.current = null
    const owner = back?.uid ?? uid
    if (back) setSelected(owner)
    if (back?.ends) return finish(next, owner, true)
    if (afterAct === owner && !activeOptions(next, owner, true).length) return finish(next, owner, true)
    commit(next)
  }
  useEffect(() => {
    const uid = freeMoving.current
    if (!uid || !game || mode?.kind === 'move' || running) return
    freeMoving.current = null
    const pend = freePending.current
    if (pend) {
      // 아직 비용을 치르지 않았다: 쓰기 전 판으로 돌린다 (카드·자원 그대로)
      freePending.current = null
      freeMoveBack.current = null
      setSelected(pend.uid)
      commit(pend.before)
      return
    }
    const u = game.units.find((x) => x.uid === uid)
    if (u?.freeMove !== undefined) void exec(game, { t: 'move', side: u.side, unit: uid, models: u.models, how: 'free' }).then((next) => afterFreeMove(next, uid))
  })

  /** 사람의 공격: 굴림·반응을 처리한 뒤 보조 무기가 남았으면 활성화를 이어 간다 */
  async function startAttack(g0: Game, attacker: string, target: string, weapon: WeaponProfile, kind: 'ranged' | 'melee', aimAt?: number, flames?: FlamePick[]) {
    setFlamePlan(null)
    const next = await exec(g0, { t: 'attack', side: getUnit(g0, attacker).side, unit: attacker, target, weapon: weapon.id, kind, ...(aimAt !== undefined ? { aim: aimAt } : {}), ...(flames ? { flames } : {}) })
    // 튜토리얼이 받지 않은 공격 (같은 판 그대로): 활성화를 끝내지 않고 다시 고르게 한다
    if (next === g0) return
    const used = [...(sidearm?.uid === attacker ? sidearm.used : []), weapon.id]
    const me = getUnit(next, attacker)
    if (me.onField && alive(me) && remainingWeapons(next, me, used).length) {
      commit(next)
      setSidearm({ uid: attacker, used })
      setSelected(attacker)
      setMode(null)
      return
    }
    setSidearm(null)
    finish(next, attacker)
  }

  /** 사람의 돌격 */
  async function startCharge(g0: Game, unit: string, target: string, targets?: string[]) {
    const next = await exec(g0, { t: 'charge', side: getUnit(g0, unit).side, unit, target, ...(targets && targets.length > 1 ? { targets } : {}) })
    if (next === g0) return
    finish(next, unit)
  }

  // 게임 중엔 정해진 로스터의 진영 색, 시작 화면에선 고른 그대로
  const colorSetup = game ? gameSetup : setup
  const colorRaces = colorSetup.races
  const colorFA = colorSetup.rosters?.A?.roster.factionCardId
  const colorFB = colorSetup.rosters?.B?.roster.factionCardId
  const themeVars = useMemo(() => sideColorVars(colorRaces, { A: colorFA, B: colorFB }), [colorRaces, colorFA, colorFB])

  // 사격 중: 사거리 밖이거나 시야(7.1)가 안 나와 쏘지 못하는 공격 모형은 어둡게
  const idleShooters = useMemo(() => {
    if (!game || pending?.kind !== 'attack' || pending.roll.kind !== 'ranged' || !pending.roll.weapon) return undefined
    const a = game.units.find((u) => u.uid === pending.roll.attacker)
    const tg = game.units.find((u) => u.uid === pending.roll.target)
    if (!a || !tg || !tg.models.length) return undefined
    const firing = new Set(firingModels(a, tg, pending.roll.weapon, game).map((m) => m.id))
    const ids = a.models.filter((m) => !firing.has(m.id)).map((m) => m.id)
    return ids.length ? { [a.uid]: ids } : undefined
  }, [game, pending])
  const sideColors = { A: (themeVars as Record<string, string>)['--sim-A'], B: (themeVars as Record<string, string>)['--sim-B'] }

  const clearSelection = () => {
    setSelected(null)
    setMode(null)
    setPreview(null)
    setNextRot(null)
    setLeadId(null)
  }

  /* ───────── 직전 행동 (판의 흔적, '방금' 카드) ───────── */
  const actStart = useRef<ActivationSnapshot | null>(null)
  const [recent, setRecent] = useState<RecentAction | null>(null)
  /** 판 옆(좁으면 아래) '방금' 띠: 상대(AI)의 공격·능력·카드, 새 라운드 선공. 판·머리말·창을 가리지 않고 다음 소식까지 남는다 */
  const [notice, setNotice] = useState<{ seq: number; side?: Side; lines: React.ReactNode[]; loss?: string; ai?: NoticeAi } | null>(null)
  /** 활성화를 시작할 때 판과 그때까지의 AI 판단 수 ('방금' 띠의 AI 평가: 행동 전 판 + 이번에 고른 수) */
  const actStartGame = useRef<{ game: Game; dec: number } | null>(null)
  const [noticeOpen, setNoticeOpen] = useState(false)
  const showNotice = (n: { side?: Side; lines: React.ReactNode[]; loss?: string; ai?: NoticeAi }) => {
    setNotice((o) => ({ seq: (o?.seq ?? 0) + 1, ...n }))
    setNoticeOpen(false)
  }
  /** 판의 흔적('방금' 포함)을 지운다: 새 판을 시작할 때 (튜토리얼 장 넘기기·다시 하기) */
  const clearTrail = () => {
    actStart.current = null
    setRecent(null)
    setNotice(null)
  }
  // AI 속도는 다음 게임에도 그대로 (커뮤니티 제안 2027-01-02: 안내가 너무 빨리 지나감)
  const [aiSpeed, setAiSpeed] = useState<AiSpeed>(() => {
    try {
      const v = localStorage.getItem('sim.aiSpeed')
      return v === 'slow' || v === 'normal' || v === 'fast' || v === 'step' ? v : 'normal'
    } catch {
      return 'normal'
    }
  })
  /** '한 행동씩' 보기: 다음 AI 활성화를 기다리는 중 */
  const [aiWait, setAiWait] = useState(false)
  // '한 행동씩': 스페이스바로 다음 AI 행동 (글자를 입력하는 칸·버튼에 초점이 있으면 그쪽 동작을 둔다)
  useEffect(() => {
    if (aiSpeed !== 'step' || !aiWait) return
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.tagName === 'BUTTON' || el.isContentEditable)) return
      e.preventDefault()
      setAiWait(false)
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [aiSpeed, aiWait])
  useEffect(() => {
    if (!game) {
      actStart.current = null
      setRecent(null)
      setNotice(null)
      return
    }
    const s = actStart.current
    if (!s) {
      actStart.current = snapshot(game)
      actStartGame.current = { game, dec: recorder.current?.rec.decisions.length ?? 0 }
      return
    }
    if ((game.actSeq ?? 0) === s.seq && game.phase === phaseRef.current) noteStep(s, game)
    if ((game.actSeq ?? 0) !== s.seq || game.phase !== phaseRef.current) {
      const r = diffActivation(s, game)
      if (r) {
        setRecent(r)
        // 방금 한 행동은 위쪽 알림으로 (AI 쪽 행동만. 둘 다 사람이면 양쪽 다).
        // 이동·질주·위치 사수처럼 판의 화살표로 보이는 행동은 알리지 않고, 공격·능력·카드·모형 제거만 알린다
        const aiGame = setup.ai.A || setup.ai.B
        const notable = r.attacks.length > 0 || r.lost.length > 0 || r.lines.some((l) => l.use)
        // 템플릿 전이는 내 공격이어도 알린다 (주사위 창에 나오지 않아 맞았는지 모른다)
        const spilled = r.lines.some((l) => l.use === 'spill')
        // 친구와 대전이면 상대 쪽 행동만
        if (notable && r.lines.length && (spilled || (lockRef.current ? r.side && isRemote(r.side) : !aiGame || (r.side && setup.ai[r.side])))) {
          // 능력 이름은 초록 밑줄: 누르면 그 능력의 카드 글
          const terms = termIndex(game, lang)
          const txt = (l: { ko: string; en: string }) => linkTerms(lang === 'en' ? l.en : l.ko, terms, setTermOpen)
          const lines = r.lines.slice(-4)
          // 한 번에 하나만: 새 행동이 오면 앞 소식을 바꾼다 (지난 행동은 전체 기록에)
          // 사람 쪽이 잃은 모형은 따로 빨간 줄로 (UI/UX 평가 2026-12-18: 내 유닛이 죽은 걸 놓치지 않게)
          const lostBy = new Map<string, number>()
          for (const x of r.lost) lostBy.set(x.uid, (lostBy.get(x.uid) ?? 0) + 1)
          const lossParts = [...lostBy]
            .map(([uid, n]) => ({ u: game.units.find((u) => u.uid === uid), n }))
            .filter((x) => x.u && isLocal(x.u.side))
            .map(({ u, n }) => `${localize(u!.card.name)} ${alive(u!) ? t(`${n}기`, `-${n}`) : t('파괴', 'destroyed')}`)
          // AI 행동이면 평가(👍👎)를 받을 수 있게 행동 전 판과 이번에 고른 수를 들고 있는다
          const st = actStartGame.current
          const decs = st ? recorder.current?.rec.decisions.slice(st.dec).filter((d) => d.side === r.side) ?? [] : []
          const ai: NoticeAi | undefined = st && r.side && setup.ai[r.side] && !lockRef.current ? { before: st.game, side: r.side, decisions: decs, lines: r.lines.slice(-12) } : undefined
          showNotice({ side: r.side ?? undefined, lines: lines.map(txt), loss: lossParts.length ? lossParts.join(', ') : undefined, ai })
        }
      }
      actStart.current = snapshot(game)
      actStartGame.current = { game, dec: recorder.current?.rec.decisions.length ?? 0 }
      if (aiSpeed === 'step' && setup.ai[game.turn]) setAiWait(true)
    }
    phaseRef.current = game.phase
  }, [game])
  const phaseRef = useRef<string | null>(null)

  /* ───────── 지도 포커스: 돌격·공격·상대 이동을 판에서 크게 비춘다 ───────── */
  const [focus, setFocus] = useState<BoardFocus | null>(null)
  const focusRef = useRef(focus)
  focusRef.current = focus
  const focusTimer = useRef(0)
  const focusSeq = useRef(0)
  /** 주사위를 굴린 돌격: 이 유닛이 움직이면 돌격 이동으로 보고 대상과 함께 비춘다 */
  const chargeWatch = useRef<{ unit: string; target: string } | null>(null)
  const chargeFixOn = useRef(false)
  chargeFixOn.current = !!chargeFix
  /** pts를 비춘다. holdMs 뒤에 원래 보기로 (null이면 다음 포커스까지 그대로) */
  const aimAt = (pts: { x: number; y: number }[], holdMs: number | null) => {
    window.clearTimeout(focusTimer.current)
    if (!pts.length) return
    setFocus({ key: ++focusSeq.current, pts })
    if (holdMs !== null) focusTimer.current = window.setTimeout(releaseFocus, holdMs)
  }
  const releaseFocus = () => {
    window.clearTimeout(focusTimer.current)
    // 돌격 자리 조정 중에는 그 자리를 계속 비춘다
    if (chargeFixOn.current) return
    setFocus(null)
  }
  useEffect(() => () => window.clearTimeout(focusTimer.current), [])
  const fixing = !!chargeFix
  useEffect(() => {
    if (!fixing) focusTimer.current = window.setTimeout(releaseFocus, 900)
  }, [fixing])
  // 돌격·공격 주사위 창: 누가 누구에게 하는지 비춘다. 창이 닫히면 잠깐 더 (돌격 이동·제거되는 모형)
  useEffect(() => {
    const g0 = gameRef.current
    if (!pending || !g0) return
    if (pending.kind === 'charge') {
      chargeWatch.current = { unit: pending.roll.unit, target: pending.roll.target }
      aimAt(unitPts(g0, [pending.roll.unit, ...(pending.roll.targets ?? [pending.roll.target])]), null)
    } else if (pending.kind === 'attack') {
      chargeWatch.current = null
      aimAt(unitPts(g0, [pending.roll.attacker, pending.roll.target]), null)
    }
    return () => {
      window.clearTimeout(focusTimer.current)
      focusTimer.current = window.setTimeout(releaseFocus, 1400)
    }
  }, [pending?.id])
  // 모형이 움직이면: 돌격 이동은 늘, 상대(AI·친구) 쪽 이동·전개는 빠르게 보기가 아닐 때 비춘다
  const prevGame = useRef<Game | null>(null)
  useEffect(() => {
    const prev = prevGame.current
    prevGame.current = game
    if (!game) {
      chargeWatch.current = null
      releaseFocus()
      return
    }
    if (!prev || prev === game || prev.config !== game.config || lockRef.current?.catchingUp) return
    const moved = movedUnits(prev, game)
    if (!moved.length) return
    const cw = chargeWatch.current
    const charge = cw && moved.find((m) => m.uid === cw.unit)
    if (cw && charge) {
      chargeWatch.current = null
      aimAt([...charge.pts, ...unitPts(game, [cw.target])], 2600)
      return
    }
    if (aiSpeed === 'fast') return
    const theirs = moved.filter((m) => !isLocal(m.side))
    if (theirs.length) aimAt(theirs.flatMap((m) => m.pts), aiSpeed === 'slow' ? 2600 : 1900)
  }, [game])

  /* ───────── 라운드 시작: 테란의 끈기처럼 라운드 처음에 쓰는 능력 ───────── */
  const roundAskedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!game) roundAskedRef.current = null
    // 새 라운드 선공 굴림 대결 창을 닫은 뒤에 묻는다
    if (!game || lessonWait || running || pending || gating || prompt || roundRoll || !needsRoundStart(game)) return
    // 친구와 대전: 방을 만든 쪽만 라운드를 시작한다 (상대 기기는 그 기록을 따라간다)
    if (!canSys()) return
    // 같은 라운드는 한 번만 묻는다. 결과는 run이 끝나기 전에 반영해야 '쓰지 않기' 뒤에 다시 묻지 않는다
    if (roundAskedRef.current === `${game.round}`) return
    roundAskedRef.current = `${game.round}`
    void exec(game, { t: 'roundStart' }).then(commit)
  }, [game, running, pending, gating, prompt, roundRoll, lessonWait])

  /* ───────── 친구와 대전: 상대가 보낸 기록을 차례로 실행한다 (다시 들어오면 처음부터 빨리 따라간다) ───────── */
  const netNext = lockRef.current?.next
  useEffect(() => {
    const L = lockRef.current
    if (!L || !game || running || pending || gating || prompt) return
    // 새 라운드 굴림 대결 창은 닫은 뒤에 (따라가는 중이면 창 없이)
    if (roundRoll && !L.catchingUp) return
    const e = L.next
    if (!e) return
    if (!('c' in e)) {
      // 명령 자리에 반응 답: 기록이 어긋났다. 처음부터 다시 맞춘다
      location.reload()
      return
    }
    const cmd = e.c
    void exec(game, cmd, true).then((next) => afterNetCmd(cmd, next))
  }, [game, running, pending, gating, prompt, roundRoll, netNext])

  /* ───────── 친구와 대전: 주소의 방을 연다 (방장 대기·참가·게임 시작·다시 들어오기) ───────── */
  const roomId = netView ? roomFromUrl() : null
  useEffect(() => {
    if (!roomId) return
    let unsub: (() => void) | null = null
    let alive = true
    void ensureUid()
      .then((uid) => {
        if (!alive) return
        unsub = watchRoom(
          roomId,
          (room) => {
            if (!room) return setNetView({ kind: 'error', code: 'notFound' })
            const me = mySide(room, uid)
            if (me && room.status === 'draft' && room.rosterB) return setNetView({ kind: 'draft', id: roomId, room, me, uid })
            if (me && room.status !== 'waiting' && room.rosterB) return void startNetGame(roomId, room, me, uid)
            if (me === 'A') return setNetView({ kind: 'host', id: roomId, room, uid })
            if (!room.players.B) return setNetView((v) => (v?.kind === 'join' ? { ...v, room } : { kind: 'join', id: roomId, room }))
            setNetView({ kind: 'error', code: 'full' })
          },
          () => setNetView({ kind: 'error', code: 'other' }),
        )
      })
      .catch((e: { code?: string }) => {
        console.warn('net sign-in failed', e)
        setNetView({ kind: 'error', code: e?.code === 'auth/admin-restricted-operation' || e?.code === 'auth/operation-not-allowed' ? 'auth' : 'other' })
      })
    return () => {
      alive = false
      unsub?.()
    }
  }, [roomId])

  /** 두 사람이 앉은 방: 같은 처음 상태·시드로 판을 열고, 지난 기록이 있으면 따라간다 */
  async function startNetGame(id: string, room: RoomDoc, me: Side, uid: string) {
    if (netStarted.current === id) return
    netStarted.current = id
    const ra = importRoster(unpackRoster(room.rosterA), 'A')
    const rb = room.rosterB ? importRoster(unpackRoster(room.rosterB), 'B') : null
    if (!ra || !rb) return setNetView({ kind: 'error', code: 'other' })
    const base: SetupState = { ...defaultSetup(), ...room.setup, units: [], rosters: {}, ai: { A: false, B: false } }
    // 규모는 방을 만들 때 고른 그대로 (로스터 광물 한도로 바꾸지 않는다: 두 기기가 같은 판)
    const s: SetupState = { ...withRoster(withRoster(base, 'A', ra), 'B', rb), scale: room.setup.scale }
    const L = new Lockstep(id, me, uid)
    // 기록이 어긋나면 (같은 번호에 다른 줄) 새로 불러와 처음부터 따라간다
    L.onDesync = () => location.reload()
    L.onChange = () => setNetTick((n) => n + 1)
    await L.start()
    setEngineRng(counted(seeded(room.seed)))
    const g0 = newGame(buildConfig(s, raceName), s.units, { A: ra.cards, B: rb.cards })
    const r = new Recorder(s, g0, room.seed)
    saveRef.current = null
    r.onStatus = setRecStatus
    recorder.current = r
    if (import.meta.env.DEV) (window as unknown as { __sim?: unknown }).__sim = { g0, seed: room.seed, rec: r, game: () => gameRef.current, lock: L }
    lockRef.current = L
    setNetRoom({ id, uid, me, players: room.players })
    setSetup(s)
    setRolloff(null)
    setNetView(null)
    setScenarioIntro(true)
    setGame(g0)
  }

  /* ───────── 친구와 대전: 상대가 아직 무를 수 있는 선택도 판에 미리 보인다 (사용자 2026-12-28) ───────── */
  const [oppDraft, setOppDraft] = useState<{ base: number; entries: ChoiceEntry[] } | null>(null)
  useEffect(() => {
    const L = lockRef.current
    if (!netRoom || !L) return
    const other = netRoom.players[netRoom.me === 'A' ? 'B' : 'A']
    if (!other) return
    const unsub = L.watchDraft(other, setOppDraft)
    return () => {
      unsub()
      setOppDraft(null)
    }
  }, [netRoom])
  /** 상대가 쥐고 있는 선택을 지금 판에 얹은 모습 (기록·주사위 흐름은 건드리지 않는다) */
  const [draftView, setDraftView] = useState<Game | null>(null)
  useEffect(() => {
    const L = lockRef.current
    const d = oppDraft
    if (!L || !d || !game || running || L.next || L.applied !== d.base || !isRemote(game.turn)) return setDraftView(null)
    let gone = false
    void (async () => {
      // 무를 수 있는 선택은 주사위를 안 굴리지만, 혹시 굴려도 판의 주사위 흐름이 밀리지 않게 잠깐 다른 주사위로
      const prev = setEngineRng(seeded(1))
      let v: Game | null = null
      try {
        v = await replayChoices(game, d.entries)
      } catch {
        v = null
      } finally {
        setEngineRng(prev)
      }
      if (!gone) setDraftView(v)
    })()
    return () => {
      gone = true
    }
  }, [oppDraft, game, running, netTick])

  /* ───────── 친구와 대전: 한 판이 끝나면 같은 상대와 다음 게임 준비 ───────── */
  const [nextBusy, setNextBusy] = useState(false)
  const netOver = !!netRoom && game?.phase === 'gameOver'
  useEffect(() => {
    if (!netOver || !netRoom) return
    const { id, uid, me } = netRoom
    let moved = false
    const unsub = watchRoom(id, (room) => {
      if (!room?.next || moved) return
      moved = true
      const next = room.next
      const mine = me === 'A' ? room.rosterA : room.rosterB
      // 상대가 만든 방이면 지난 판 로스터로 바로 앉는다 (준비 화면에서 바꿀 수 있다)
      void (async () => {
        try {
          const nr = await readRoomOnce(next)
          if (nr && nr.players.A !== uid && !nr.players.B && mine) await joinRoom(next, rosterWithBring(unpackRoster(mine), room.draft?.[me]))
        } catch (e) {
          console.warn('next room join failed', e)
        }
        lockRef.current?.stop()
        lockRef.current = null
        netStarted.current = null
        setNetRoom(null)
        setNetWait(false)
        setGame(null)
        clearSelection()
        setNextBusy(false)
        history.replaceState(null, '', `${location.pathname}?room=${next}`)
        setNetView({ kind: 'loading' })
      })()
    })
    return () => unsub()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [netOver, netRoom?.id])

  /** 친구와 대전: 지금 설정(직접 두는 쪽 로스터·판·임무·지형)으로 방을 만들고 링크 화면으로. 방에서는 청색으로 앉는다 */
  async function invite() {
    const a = setup.rosters?.[inviteSide(setup)]
    if (!a) return
    setNetView({ kind: 'loading' })
    try {
      // '무작위'로 둔 판·임무·지형 테마는 방을 만들 때 정한다 (두 기기가 같은 판)
      const r = resolveRandom(setup).setup
      const id = await createRoom(
        { presetId: r.presetId, missionId: r.missionId, scale: r.scale, terrainSeed: r.terrainSeed, terrainTheme: r.terrainTheme ?? 'random' },
        a.roster,
      )
      history.replaceState(null, '', `${location.pathname}?room=${id}`)
      setNetView({ kind: 'loading' })
    } catch (e) {
      const code = (e as { code?: string })?.code
      console.warn('create room failed', e)
      setNetView({ kind: 'error', code: code === 'auth/admin-restricted-operation' || code === 'auth/operation-not-allowed' ? 'auth' : 'other' })
    }
  }

  // 개발 중 시험용: 친구와 대전에서 이 기기 쪽 차례를 AI 판단으로 한 번 둔다 (두 브라우저 자동 시험)
  if (import.meta.env.DEV && lockRef.current)
    (window as unknown as { __simAi?: () => Promise<void> }).__simAi = async () => {
      const g0 = gameRef.current
      if (!g0 || runningRef.current || lockRef.current?.next || !ACTIVE_PHASES.includes(g0.phase) || g0.turn !== lockRef.current?.me || needsRoundStart(g0)) return
      lockUndo()
      commit(await run((h) => aiActivation(h, g0, g0.turn)))
    }

  /* ───────── 자동 상대 ───────── */
  useEffect(() => {
    if (aiSpeed === 'step' && aiWait) return
    if (paused) return
    // 새 라운드 선공 굴림 대결 창이 떠 있는 동안은 기다린다 (창 뒤에서 먼저 움직이지 않게)
    if (!game || lessonWait || running || pending || gating || prompt || roundRoll || needsRoundStart(game) || !ACTIVE_PHASES.includes(game.phase) || !setup.ai[game.turn] || game.passed.includes(game.turn)) return
    // 사람이 떨어진 유물 마커를 놓는 동안은 기다린다
    if (game.mission?.dropped?.some((d) => !setup.ai[d.by])) return
    // 사람이 위치 변환 토큰 자리를 정하는 동안도
    if (game.displaced?.some((d) => !setup.ai[d.by] && displacedPick(game, d))) return
    const aiSide = game.turn
    let gone = false
    const timer = window.setTimeout(async () => {
      // 앞 유닛이 놓이기 직전에 다음 판단(무거운 계산)으로 화면이 멈칫하지 않게, 모형이 다 멈춘 뒤에 생각한다
      await boardSettled()
      if (gone) return
      setActing(null)
      lockUndo()
      // 튜토리얼 장에 따라 상대는 아무것도 하지 않고 패스만 한다 (예: 잠복한 바퀴가 질주해 잠복을 풀지 않게)
      const scripted = lesson?.aiCmds?.(game)
      void run(async (h) => {
        if (scripted) {
          let x = game
          for (const c of scripted) x = await applyCommand(h, x, c)
          return x
        }
        return lesson?.aiPasses?.(game) ? applyCommand(h, game, { t: 'pass', side: aiSide }) : aiActivation(h, game, aiSide)
      }).then((next) => commit(next))
    }, AI_DELAY[aiSpeed])
    return () => {
      gone = true
      window.clearTimeout(timer)
    }
    // run·hooks는 매번 새로 만들어지지만 게임 상태만 읽는다
  }, [game, running, pending, gating, prompt, roundRoll, setup.ai, aiSpeed, aiWait, lessonWait, paused])

  /* AI 대 AI 관전: 주사위·돌격·득점 창의 다음 버튼을 저절로 누른다 */
  const phase = game?.phase
  useEffect(() => {
    if (!spectate || !phase || phase === 'gameOver' || paused || scenarioIntro) return
    const iv = window.setInterval(() => {
      // 게이지 버튼(주사위 창)은 게이지가 다 차야 넘어간다: 여기서 먼저 누르면 게이지와 시간이 어긋난다
      const btn = ':not(.sim-auto-btn):not([disabled])'
      const sel = [`.sim-panel .sim-primary${btn}`, `.sim-center .sim-primary${btn}`]
      // 한 단계씩 보기: 주사위 창에 게이지가 없으니 예전처럼 누른다
      if (aiSpeed === 'step') sel.unshift(`.sim-dice-actions .sim-primary${btn}`)
      document.querySelector<HTMLButtonElement>(sel.join(', '))?.click()
    }, aiSpeed === 'fast' ? 500 : aiSpeed === 'slow' ? 2600 : 1600)
    return () => window.clearInterval(iv)
  }, [spectate, phase, aiSpeed, paused, scenarioIntro])

  /** 지금 쓸 수 있는 회전 도구 (아래에서 매 렌더마다 채운다) */
  const rotateRef = useRef<{ deg: number; onRotate: (delta: number) => void } | null>(null)
  // Q: 왼쪽으로 15°, E: 오른쪽으로 15° (글자를 입력하는 칸에서는 무시)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const r = rotateRef.current
      if (!r || e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
      const k = e.key.toLowerCase()
      if (k !== 'q' && k !== 'e') return
      e.preventDefault()
      r.onRotate(k === 'q' ? -Math.PI / 12 : Math.PI / 12)
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])

  // 추천: 이 게임 상태에서 AI라면 고를 행동 (게임이 바뀌면 사라진다)
  const [tipState, setTipState] = useState<{ g: Game; plans: AiPlan[]; i: number; options?: AiOption[] } | null>(null)
  const [tipBusy, setTipBusy] = useState(false)
  // 화면 둘러보기: 이 기기에서 처음 사람이 차례를 받을 때 한 번 (설정에서 다시 보기)
  const [tour, setTour] = useState(false)
  const humanTurnNow = !!game && ACTIVE_PHASES.includes(game.phase) && !setup.ai[game.turn] && (!lockRef.current || lockRef.current.me === game.turn)
  useEffect(() => {
    if (!humanTurnNow || tour || lesson) return
    try {
      if (localStorage.getItem(TOUR_KEY)) return
    } catch {
      return
    }
    setTour(true)
  }, [humanTurnNow, tour, lesson])
  const endTour = () => {
    setTour(false)
    try {
      localStorage.setItem(TOUR_KEY, '1')
    } catch {
      /* 저장 못 해도 그만 */
    }
  }

  const startGame = (quick?: SetupState) => {
    // 튜토리얼에서 바로 넘어와도 이전 판의 흔적('방금'·쓰러진 모형 X)은 지운다
    clearTrail()
    const chosen = quick ?? setup
    // '무작위'로 둔 판·임무·지형 테마는 지금 정한다. 기록에는 정해진 값이 들어가 다시 돌려도 같은 판이 나온다
    const { setup: s, picks } = resolveRandom(chosen)
    setRandomPicks(Object.keys(picks).length ? picks : null)
    // 판마다 주사위 시드: 같은 처음 상태 + 시드 + 선택 기록이면 판 전체가 다시 나온다 (멀티 플레이·리플레이)
    const seed = Math.floor(Math.random() * 2 ** 31)
    setEngineRng(counted(seeded(seed)))
    const g0 = newGame(buildConfig(s, raceName), s.units, { A: s.rosters?.A?.cards, B: s.rosters?.B?.cards })
    const r = new Recorder(s, g0, seed)
    const base = saveBase(s)
    saveRef.current = base && { s, ...base }
    setResumeError(false)
    // 개발 중 검사용 (브라우저에서 기록을 다시 돌려 같은 판인지 본다)
    if (import.meta.env.DEV) (window as unknown as { __sim?: unknown }).__sim = { g0, seed, rec: r, game: () => gameRef.current, set: (x: Game) => commit(x) }
    r.onStatus = setRecStatus
    recorder.current = r
    setGame(g0)
    setRolloff(null)
    setScenarioIntro(true)
    // 다음 판은 다른 지형으로 (연습 로스터로 시작했으면 그 로스터·AI 설정을 남겨 둔다). 무작위로 둔 칸은 다음 판에도 무작위
    const next = { ...chosen, terrainSeed: newTerrainSeed() }
    setSetup(next)
    setPlayed({ for: next, s })
  }

  /** 저장한 판 이어 하기: 같은 처음 상태를 만들고 선택 기록을 다시 돌린다 (주사위 창 없이) */
  const resumeGame = async (sv: SavedGame) => {
    const s = restoreSetup(sv)
    const fail = () => {
      clearSaved()
      setSaved(null)
      setResumeError(true)
    }
    if (!s) return fail()
    setEngineRng(counted(seeded(sv.seed)))
    const g0 = newGame(buildConfig(s, raceName), s.units, { A: s.rosters?.A?.cards, B: s.rosters?.B?.cards })
    let g: Game
    try {
      g = await replayChoices(g0, sv.entries)
    } catch (e) {
      // 앱이 바뀌어 기록이 맞지 않으면 이어 할 수 없다
      console.warn('resume failed', e)
      return fail()
    }
    const r = new Recorder(s, g0, sv.seed)
    r.rec.id = sv.recId
    r.rec.startedAt = sv.startedAt
    r.rec.choices!.entries = [...sv.entries]
    r.onStatus = setRecStatus
    recorder.current = r
    const base = saveBase(s)
    saveRef.current = base && { s, ...base }
    if (import.meta.env.DEV) (window as unknown as { __sim?: unknown }).__sim = { g0, seed: sv.seed, rec: r, game: () => gameRef.current, set: (x: Game) => commit(x) }
    setRandomPicks(null)
    setRolloff(null)
    setRoundRoll(null)
    setResumeError(false)
    setSetup({ ...s, terrainSeed: newTerrainSeed() })
    commit(g)
    // 화면 상태(설정·AI 여부)가 새 판으로 바뀐 다음에 되살린다
    setResumeAct(openActivation(sv.entries))
  }

  /**
   * 활성화 한가운데서 저장된 판: 화면이 들고 있던 '행동 중' 상태를 되살린다.
   * 전개·이동 뒤 새로고침하면 같은 유닛에 이동을 또 고를 수 있었다 (사용자 2026-12-23)
   */
  const [resumeAct, setResumeAct] = useState<OpenActivation | null>(null)
  useEffect(() => {
    const o = resumeAct
    const g = game
    if (!o || !g) return
    setResumeAct(null)
    const u = g.units.find((x) => x.uid === o.unit)
    if (!u || u.activated || g.turn !== o.side || isAi(o.side) || !ACTIVE_PHASES.includes(g.phase)) return
    if (!o.acted) {
      // 행동 전에 능력만 썼다: 그 유닛의 활성화를 이어 간다
      setActing(o.unit)
      setSelected(o.unit)
      return
    }
    if (o.acted === 'attack' && u.onField && alive(u) && remainingWeapons(g, u, o.weapons).length) {
      setSidearm({ uid: o.unit, used: o.weapons })
      setSelected(o.unit)
      return
    }
    // 행동을 마쳤다: 행동 뒤 능력을 고르게 하거나 (없으면) 활성화를 끝낸다
    finish(g, o.unit)
    // 이어 한 직후 한 번
  }, [resumeAct])

  if (!game && sharedView) {
    const ready = sharedView.kind === 'ready' ? sharedView : null
    return (
      <div className="sim-app" style={ready?.vars ?? themeVars}>
        <Header lang={lang} setLang={setLang} />
        {sharedView.kind === 'error' ? (
          <div className="sim-replay-missing">
            <p>{t('이 다시 보기를 열 수 없어요. 링크가 잘못됐거나 지워진 기록이에요.', 'This replay cannot be opened. The link is wrong or the record was removed.')}</p>
            <button type="button" className="btn sim-primary" onClick={closeShared}>
              {t('시뮬레이터 시작 화면으로', 'Go to the simulator')}
            </button>
          </div>
        ) : (
          <ReplayView
            replay={ready?.replay ?? null}
            chat={[]}
            sideName={(s) => ready?.names[s] ?? s}
            style={ready?.vars}
            full
            autoPlay
            onDownload={() => ready && void downloadRecord(ready.replay, ready.rec, (s) => ready.names[s])}
            onClose={closeShared}
          />
        )}
      </div>
    )
  }

  if (!game && netView) {
    return (
      <div className="sim-app" style={themeVars}>
        <Header lang={lang} setLang={setLang} />
        <NetLobby
          view={netView}
          onLeave={leaveRoom}
          onSignIn={() => void signIn().then(() => location.reload())}
          onJoin={async (roster) => {
            if (netView.kind !== 'join') return
            const ok = await joinRoom(netView.id, roster).catch((e) => {
              console.warn('join failed', e)
              return false
            })
            if (!ok) setNetView({ kind: 'error', code: 'full' })
          }}
        />
      </div>
    )
  }

  /** 단계별 튜토리얼 시작: 정해진 판·유닛·주사위 시드 (기록은 남기지 않는다) */
  const startLesson = (l: Lesson) => {
    if (!lesson) lessonPrev.current = setup
    setLessonMenu(false)
    setEngineRng(counted(seeded(l.seed)))
    recorder.current = null
    saveRef.current = null
    setRecStatus('idle')
    clearSelection()
    setAfterAct(null)
    setActing(null)
    setSidearm(null)
    setPileDone(null)
    setRolloff(null)
    setRoundRoll(null)
    setVpGain(null)
    setRandomPicks(null)
    setSetup((s) => ({ ...s, races: { A: 'terran', B: 'zerg' }, units: l.units, rosters: {}, ai: { A: false, B: true } }))
    setLesson(l)
    setLessonIntro(true)
    setScenarioIntro(false)
    setPhaseNote(null)
    prevPhase.current = null
    lessonFought.current = false
    setDecisionRng(seeded(l.seed + 1))
    clearTrail()
    setCardSeen(null)
    const g1 = newGame(l.config, l.units, l.cards?.())
    const g0 = l.build ? l.build(g1) : g1
    if (import.meta.env.DEV) (window as unknown as { __sim?: unknown }).__sim = { g0, seed: l.seed, game: () => gameRef.current, set: (x: Game) => setGame(x) }
    setGame(g0)
  }
  /** 튜토리얼을 마치면 시작 화면 설정을 되돌린다 */
  const leaveLesson = (then?: (s: SetupState) => void) => {
    const prev = lessonPrev.current ?? defaultSetup()
    lessonPrev.current = null
    setDecisionRng(Math.random)
    setLesson(null)
    setGame(null)
    clearSelection()
    setRoundRoll(null)
    setSetup(prev)
    then?.(prev)
  }
  /** 실전 장 소개 화면으로 (튜토리얼 중이면 빠져나와서) */
  const openPractice = () => {
    if (lesson) leaveLesson()
    setPracticeIntro(true)
  }
  const lessonPicker = lessonMenu && (
    <LessonPicker
      onLesson={startLesson}
      onPractice={() => {
        setLessonMenu(false)
        openPractice()
      }}
      onClose={() => setLessonMenu(false)}
    />
  )

  if (practiceIntro && !game && !lesson)
    return (
      <div className="sim-app" style={themeVars}>
        <Header lang={lang} setLang={setLang} />
        <PracticeIntro
          onStart={() => {
            setPracticeIntro(false)
            setTutPractice(true)
            startGame(quickSetup(setup, 'terran'))
          }}
          onExit={() => setPracticeIntro(false)}
        />
      </div>
    )
  if (!game) {
    return (
      <div className="sim-app" style={themeVars}>
        <Header
          lang={lang}
          setLang={setLang}
          back
          extra={
            <button
              type="button"
              className="btn sim-tutorial-btn"
              title={t('처음 하는 사람용 단계별 튜토리얼, 연습용 로스터로 AI와 한 판', 'Step-by-step tutorial for new players, or a practice game against the AI')}
              onClick={() => setLessonMenu(true)}
            >
              <BookOpen size={15} aria-hidden="true" />
              {t('튜토리얼', 'Tutorial')}
            </button>
          }
        />
        <SimUpdateBar />
        {(saved || resumeError) && (
          <ResumeCard
            saved={saved}
            error={resumeError}
            onResume={() => saved && void resumeGame(saved)}
            onDiscard={() => {
              clearSaved()
              setSaved(null)
              setResumeError(false)
            }}
          />
        )}
        <div className="sim-history-row">
          <button type="button" className="btn" onClick={() => setHistoryOpen(true)}>
            <History size={16} aria-hidden /> {t('플레이 기록', 'Play history')}
          </button>
          <span className="sim-history-row-hint">{t('끝낸 판 다시 보기 · 재생용 파일 불러오기', 'Replay past games · load a replay file')}</span>
        </div>
        {historyOpen && <PlayHistoryModal onClose={() => setHistoryOpen(false)} />}
        <SetupScreen
          value={setup}
          onChange={setSetup}
          onInvite={() => void invite()}
          onStart={startGame}
        />
        {lessonPicker}
      </div>
    )
  }

  // 친구와 대전: 상대 차례에 상대가 아직 무를 수 있는 선택이 있으면 그 모습으로 (보기만, 이 기기에서 둘 일이 없을 때)
  const g = draftView && !running && isRemote(game.turn) ? draftView : game
  /** 유물 사냥: 사람이 놓을 차례인, 떨어진 마커 */
  const relicDrop = g.mission?.dropped?.find((d) => isLocal(d.by)) ?? null
  /** 위치 변환: 사람이 자리를 정할, 밟고 선 토큰 */
  const displacing = !running ? localDisplace(g) : null
  // 이름은 토큰 데이터(카드 한국어 이름)에서: darkSwarm → 'Dark Swarm' → 암흑 구름
  const displaceName = (k: string) => {
    const e = TOKENS.find((x) => x.id.replace(/\s+/g, '').toLowerCase() === k.toLowerCase())
    return e ? localize(e.name) : t('토큰', 'token')
  }
  const sendDisplace = (at?: { x: number; y: number }) => {
    if (!displacing) return
    setPreview(null)
    setHoverAt(null)
    void exec(g, { t: 'displace', side: displacing.d.by, i: displacing.d.i, ...(at ? { at } : {}) }).then((x) => {
      const c = displaceCont.current
      displaceCont.current = null
      if (c) c(x)
      else commit(x)
    })
  }
  // 고른 유닛이 판에서 아예 사라질 수 있다 (시한부 생명 자동 포탑은 라운드 끝에 빠진다): 없으면 고르지 않은 것으로
  const rawSel = selected ? (g.units.find((u) => u.uid === selected) ?? null) : null
  /** 이동·질주·이탈은 대표 모형을 먼저 고른다 (8.5.3) */
  const pickLead = mode?.kind === 'move' || mode?.kind === 'run' || mode?.kind === 'disengage' || mode?.kind === 'pilein'
  // 대표 모형은 기본으로 자동: 이동·질주·대열 정비는 가장 가까운 적 쪽 맨 앞 모형, 이탈은 적에게서 가장 먼 모형. 바꿀 때만 직접 누른다
  const autoLead = (() => {
    if (!rawSel || !pickLead || leadManual || rawSel.models.length < 2 || isAi(rawSel.side)) return undefined
    const foes = (mode?.kind === 'pilein' ? engagedWith(g, rawSel) : g.units.filter((u) => u.side !== rawSel.side && u.onField && alive(u))).flatMap((u) => u.models)
    if (!foes.length) return undefined
    const near = (m: { x: number; y: number }) => Math.min(...foes.map((f) => Math.hypot(f.x - m.x, f.y - m.y)))
    const pool = mode?.kind === 'pilein' ? rawSel.models.filter((m) => pileInMovable(g, rawSel, m)) : rawSel.models
    if (!pool.length) return undefined
    const sign = mode?.kind === 'disengage' ? -1 : 1
    return pool.reduce((best, m) => (sign * near(m) < sign * near(best) ? m : best))
  })()
  /** 마우스(폰은 탭) 자리에서 가장 가까운 모형 (대표 모형을 직접 고르지 않은 이동·질주·이탈) */
  const tapLead = (x: number, y: number): Model | null => {
    if (!rawSel || leadManual || rawSel.models.length < 2) return null
    if (mode?.kind !== 'move' && mode?.kind !== 'run' && mode?.kind !== 'disengage') return null
    const dist = (m: Model) => Math.hypot(m.x - x, m.y - y)
    return rawSel.models.reduce((a, m) => (dist(m) < dist(a) - 1e-6 ? m : a))
  }
  const withLead = (u: Unit, m: Model): Unit => ({ ...u, models: [m, ...u.models.filter((o) => o.id !== m.id)] })
  // 아직 놓기 전이면 마우스 자리로 정한 대표 모형 기준으로 (이동 범위 원·고스트가 같은 모형을 쓴다)
  const hoverLead = !preview?.models.length && hoverAt ? tapLead(hoverAt.x, hoverAt.y) : null
  const leadModel = rawSel && pickLead ? (hoverLead ?? (leadId !== null ? rawSel.models.find((m) => m.id === leadId) : autoLead)) : undefined
  // 고른 대표 모형을 맨 앞에 두면 엔진은 models[0]을 대표 모형으로 본다
  const sel = rawSel && leadModel ? { ...rawSel, models: [leadModel, ...rawSel.models.filter((m) => m.id !== leadModel.id)] } : rawSel
  // 이동·질주·이탈은 직접 고르지 않았으면 누른 쪽에서 정한다 (tapLead). 직접 고를 때와 대열 정비만 먼저 고른다
  const needLead = !!sel && pickLead && !leadModel && sel.models.length > 1 && (leadManual || mode?.kind === 'pilein')
  /** 튜토리얼: 지금 막은 행동이면 그 까닭 */
  const lessonBlock = (act: LessonAction, u: Unit | null = sel) => {
    const why = lesson ? lesson.block(g, 'A', u, act) : null
    return why ? t(why.ko, why.en) : null
  }
  const lessonLine = lesson && !lessonOver ? (lessonAuto ? lessonAuto.line : lesson.coach(g, { me: 'A', selected: sel, mode: mode?.kind ?? null, pending: pending?.kind ?? null, rolled: !!g.rolled && !!rolloff && !rolloff.rolling, diceStep, roll: pending?.kind === 'attack' ? pending.roll : null, prompt: prompt ? { kind: prompt.trig.kind, abilities: prompt.options.map((o) => o.ability.id) } : null })) : null
  const lessonAction = lesson && lessonAuto && !lessonAuto.ask ? { label: t(lessonAuto.button.ko, lessonAuto.button.en), onClick: () => {
            clearSelection()
            const n = lessonAuto.next(g)
            // 같은 판을 처음부터 다시 하면 흔적을 지우고, 아니면 한 장면을 한 행동으로 쳐서 판에 흔적(이동·쓰러진 모형)을 남긴다
            if ((n.phase === 'movement' && g.phase !== 'movement') || n.log.length < g.log.length) {
              clearTrail()
              setGame(n)
            } else setGame({ ...n, actSeq: (n.actSeq ?? 0) + 1 })
          } } : undefined
  // 설명 글은 새로 나올 때마다 판 가운데 카드로 (유닛을 고르거나 행동 중일 때의 짧은 안내·주사위 창 안은 옆 상자에 그대로). 정해 둔 장면은 카드 버튼이 다음 장면
  const cardKey = lessonLine && lessonLine.ko ? `${lessonLine.stage}|${lessonLine.ko}` : null
  const showCard = !!lesson && !!lessonLine && !lessonOver && !lessonIntro && !phaseNote && !pending && !!cardKey && (!!lessonAction || (cardKey !== cardSeen && !sel && !mode))
  if (showCard !== cardOpen) setCardOpen(showCard)
  const lessonCard = showCard && lesson && lessonLine && (
    <LessonCard
      lesson={lesson}
      line={lessonLine}
      button={lessonAction?.label}
      esc={!lessonAction}
      onButton={() => {
        setCardSeen(cardKey)
        lessonAction?.onClick()
      }}
    />
  )
  const lessonCoach = lesson && lessonLine && (
    <LessonCoach lesson={lesson} line={lessonLine} compact={cardKey === cardSeen} onReopen={() => setCardSeen(null)} onExit={() => leaveLesson()} />
  )
  const lessonCoachFull = lesson && lessonLine && <LessonCoach lesson={lesson} line={lessonLine} action={lessonAction} onExit={() => leaveLesson()} />
  if (lesson && lessonIntro && !lessonOver)
    return (
      <div className="sim-app" style={themeVars}>
        <Header lang={lang} setLang={setLang} />
        <LessonIntro lesson={lesson} onStart={() => setLessonIntro(false)} onExit={() => leaveLesson()} />
      </div>
    )
  if (lesson && lessonOver) {
    const i = LESSONS.indexOf(lesson)
    const next = LESSONS[i + 1]
    return (
      <div className="sim-app" style={themeVars}>
        <Header lang={lang} setLang={setLang} />
        <LessonEnd
          lesson={lesson}
          game={g}
          fought={lessonFought.current}
          onNext={next ? () => startLesson(next) : undefined}
          onRetry={() => startLesson(lesson)}
          onPractice={openPractice}
          onExit={() => leaveLesson()}
        />
      </div>
    )
  }
  const myTurn = ACTIVE_PHASES.includes(g.phase) && isLocal(g.turn)
  const turnSide = g.turn
  const tip = tipState && tipState.g === g && myTurn ? tipState : null
  const tipPlan = tip && tip.plans.length ? tip.plans[tip.i % tip.plans.length] : null
  const tipUid = tipPlan && planUnit(tipPlan)
  const tipTarget = tipPlan && planTarget(tipPlan)
  /** 소환·설치·배치 능력 추천: 놓을 자리 (판에 유령으로) */
  const tipSpot = tipPlan ? tipSpotsCached(g, tipPlan) : null
  /** 추천 코멘트: AI가 왜 이 수를 고르는지 (기대 피해·상성·돌격 확률·마커·노출) */
  const tipWhy = tipPlan ? tipReasons(g, tipPlan, localize) : []
  /** 추천 단추: 누를 때마다 다음 추천 (유닛마다 하나, 최대 3개) */
  const tipButton = (
    <button
      type="button"
      className="btn sim-tip-btn"
      disabled={tipBusy}
      onClick={async () => {
        if (tip) return setTipState({ ...tip, i: tip.i + 1 })
        // 후보 계산은 Web Worker에서 (화면이 멈추지 않게). 그사이 판이 바뀌었으면 버린다
        setTipBusy(true)
        const opts = await optionsInWorker(g, turnSide)
        setTipBusy(false)
        if (gameRef.current !== g) return
        setTipState({ g, plans: tipPlans(g, turnSide, opts ?? undefined), i: 0, options: opts ?? undefined })
      }}
    >
      <Lightbulb size={15} aria-hidden /> {tipBusy ? t('생각 중…', 'Thinking…') : tip && tip.plans.length > 1 ? t('다른 추천', 'Another') : t('추천', 'Suggest')}
    </button>
  )
  const tipBox = tip && (
    <div className="sim-tip" role="status">
      <Lightbulb size={16} aria-hidden className="sim-tip-icon" />
      <span className="sim-tip-text">
        <small>{t('AI라면', 'The AI would')}</small>
        {tipPlan ? t(tipText(g, tipPlan, localize, !!tipSpot).ko, tipText(g, tipPlan, localize, !!tipSpot).en) : t('지금은 패스해도 좋아요', 'Passing is fine now')}
      </span>
      {tipWhy.length > 0 && (
        <ul className="sim-tip-why" aria-label={t('추천 이유', 'Why')}>
          {tipWhy.map((r, i) => (
            <li key={i}>{t(r.ko, r.en)}</li>
          ))}
        </ul>
      )}
      {tipPlan && !lesson && (
        <button type="button" className="btn sim-tip-pick sim-tip-do" disabled={running} onClick={() => void playTip(g, tipPlan)}>
          {t('추천대로 두기', 'Do it')}
        </button>
      )}
      {tipUid && selected !== tipUid && (
        <button type="button" className="btn sim-tip-pick" onClick={() => onTapUnit(tipUid)}>
          {t('이 유닛 고르기', 'Pick this unit')}
        </button>
      )}
      <button type="button" className="sim-tip-close" aria-label={t('추천 닫기', 'Close suggestion')} onClick={() => setTipState(null)}>
        ×
      </button>
      {tipPlan && !lesson && (
        <AiRate
          key={`${tip.i}`}
          label={t('이 추천 어때요?', 'Rate this suggestion')}
          onSend={(vote, comment) => {
            const txt = tipText(g, tipPlan, localize, !!tipSpot)
            return sendAiRating({
              kind: 'tip',
              vote,
              comment,
              game: g,
              side: turnSide,
              plan: tipPlan,
              plans: tip.plans,
              options: tip.options ? topOptions(tip.options) : undefined,
              shown: { text: txt.ko, why: tipWhy.map((r) => r.ko) },
              recordId: recorder.current?.rec.id,
            })
          }}
        />
      )}
    </div>
  )
  /** '추천대로 두기': 추천한 수를 그대로 실행하고, 이어지는 선택(능력 다음 행동·보조 무기)도 AI 판단으로 활성화를 끝까지. 주사위 창·반응은 평소대로 */
  async function playTip(g0: Game, plan: AiPlan) {
    const L = lockRef.current
    if (runningRef.current || (L && L.next)) return
    setTipState(null)
    clearSelection()
    // 추천대로 두면 활성화를 끝까지 두므로 무르기는 여기서 고정
    lockUndo()
    commit(await run((h) => aiActivation(h, g0, g0.turn, plan)))
  }
  const tipPreview: BoardPreview | null =
    tipPlan && (tipPlan.kind === 'deploy' || tipPlan.kind === 'move') ? { unit: getUnit(g, tipPlan.unit), models: tipPlan.models, ok: true } : null

  /* ───────── 행동 처리 ───────── */
  const finish = (next0: Game, uid: string, skipAfter = false, force = false) => {
    // 위치 변환 토큰 자리를 먼저 고르게 한다 (고른 뒤 이어서 마무리)
    if (localDisplace(next0)) {
      commit(next0)
      displaceCont.current = (x) => finish(x, uid, skipAfter, force)
      return
    }
    setPileDone(null)
    setAfterAct(null)
    // 번개 질주: 활성화를 끝내지 않고 다른 적에게 두 번째 돌격 (돌격 명령이 'dashing'으로 바꿔 둔다)
    // 두 번째 돌격을 안 하기로 했으면 다시 묻지 않는다
    const dash = { game: next0, targets: dashSkip.current === uid ? [] : pendingDash(next0, uid) }
    if (dash.targets.length) {
      commit(dash.game)
      setActing(uid)
      setSelected(uid)
      setMode({ kind: 'charge' })
      return
    }
    // 행동을 마친 뒤에도 활성 능력을 쓸 수 있다 (2.7.1): 쓸 수 있는 능력이 있으면 활성화를 끝내기 전에 고르게 한다.
    // AI 가중치로 거르지 않는다: 예비 병력에서 전개한 해병은 전개 뒤에야 전투 자극제를 쓸 수 있다 (11, 사용자 보고)
    const me = dash.game.units.find((u) => u.uid === uid)
    if (!skipAfter && !lesson && afterAct !== uid && me && me.onField && alive(me) && !isAi(me.side) && ACTIVE_PHASES.includes(dash.game.phase) && activeOptions(dash.game, uid, true).length > 0) {
      commit(dash.game)
      setAfterAct(uid)
      setActing(uid)
      setSelected(uid)
      setMode(null)
      return
    }
    // 무를 수 있으면 바로 끝내지 않고 '활성화 끝내기'·'무르기'를 보인다 (주사위 굴린 행동은 이미 고정이라 바로 끝난다)
    if (!force && me && isLocal(me.side) && canUndo(uid, dash.game)) {
      commit(dash.game)
      setEndWait(uid)
      setActing(uid)
      setSelected(uid)
      setMode(null)
      return
    }
    setEndWait(null)
    dashSkip.current = null
    setActing(null)
    clearSelection()
    void exec(dash.game, { t: 'end', side: getUnit(dash.game, uid).side, unit: uid }).then(commit)
  }

  /** 활성 능력 사용 (10.2) */
  async function triggerActive(g0: Game, o: ActiveOption) {
    const wasActing = acting
    setActing(o.unit)
    const side = getUnit(g0, o.unit).side
    const human = !isAi(side)
    const after = afterAct === o.unit
    // 소환·설치: 자리를 판에서 고르면 비용을 치르고 바로 놓는다 (명령 하나)
    if (o.pick && human) {
      setSelected(o.unit)
      setMode({ kind: 'summon', pick: o.pick, ends: o.ends, cmd: abilityCmd(side, o, { after }), wasActing })
      setLongRot(null)
      return
    }
    // 재생성: 되돌릴 모형 자리를 판에서 고른다 (확정하면 비용을 치르고 한 번에 놓는다)
    if (o.respawn && human) {
      setSelected(o.unit)
      setPreview(null)
      setMode({ kind: 'respawn', x: o.respawn.x, max: respawnCap(g0, o.respawn.unit, o.respawn.x), spots: [], ends: o.ends, after, cmd: abilityCmd(side, o, { after }), wasActing })
      return
    }
    // 행동 수에 안 세는 짧은 이동 (자, 빨리빨리!): 비용을 치르고 (명령), 이동처럼 판에서 자리를 고른다 (다음 'move' free 명령)
    if (o.freeMove !== undefined && human) {
      // 비용은 자리를 확정할 때 치른다 (취소하면 카드가 남게). 고르는 동안은 거리만 남겨 둔 판을 보여 준다
      const cmd: Extract<Cmd, { t: 'ability' }> = { t: 'ability', side, unit: o.unit, id: o.id, after, manual: true, ...(o.payWith ? { payWith: o.payWith } : {}) }
      freePending.current = { before: g0, cmd, uid: o.unit }
      commit(updateUnit(g0, o.moveUnit ?? o.unit, { freeMove: o.freeMove }))
      // 다른 유닛이 움직이면 (공성 측량: 갑충탄) 그 유닛을 고르고, 다 옮기면 능력을 쓴 유닛으로 돌아온다
      const mover = o.moveUnit ?? o.unit
      if (o.moveUnit) freeMoveBack.current = { uid: o.unit, ends: !!o.ends }
      freeMoving.current = mover
      setSelected(mover)
      setPreview(null)
      setLeadId(null)
      setMode({ kind: 'move' })
      return
    }
    // 사람이 두는 쪽: 자동 상대가 골라 둔 배치 자리(at)는 버리고 판에서 직접 고른다 (다음 'place' 명령)
    const next = await exec(g0, human ? { t: 'ability', side, unit: o.unit, id: o.id, after, manual: true, ...(o.payWith ? { payWith: o.payWith } : {}) } : abilityCmd(side, o, { after }))
    const r = { game: next, needsPlace: human && !!o.place && !o.place.toward }
    commit(r.game)
    if (r.needsPlace) {
      setSelected(o.unit)
      // 행동 대신 하는 배치(탑승 준비 됐나요?)는 자리를 고른 뒤에 활성화를 마친다 (커뮤니티 제보 2026-12-25: 놓기 전에 끝나 버림)
      setMode({ kind: 'place', range: o.place!.range, name: o.ability.name, ends: o.ends })
    }
    // 쓰면 활성화가 끝나는 능력 (셔틀 등)
    if (o.ends && !r.needsPlace) finish(r.game, o.unit, true)
    // 행동 뒤 능력: 더 쓸 능력이 없고 배치도 없으면 활성화를 마친다
    else if (afterAct === o.unit && !r.needsPlace && !activeOptions(r.game, o.unit, true).length) finish(r.game, o.unit, true)
  }

  /** 배치(PLACE) 확정: 놓아 둔 자리로 유닛을 놓는다 */
  function confirmPlace(models: Model[]) {
    if (!sel || mode?.kind !== 'place') return
    setPreview(null)
    setMode(null)
    const ends = mode.ends
    const uid = sel.uid
    void exec(g, { t: 'place', side: sel.side, unit: uid, models, range: mode.range }).then((next) => {
      commit(next)
      if (ends) finish(next, uid, true)
    })
  }

  /** 재생성 자리 고르기: 지금까지 고른 자리까지 놓은 유닛 모형 */
  function respawnModels(m: Extract<Mode, { kind: 'respawn' }>): Model[] {
    const uid = m.cmd.unit
    return getUnit(respawnAt(g, uid, m.x, m.spots).game, uid).models
  }

  /** 재생성 확정: 고른 자리(spots)에, null이면 자동으로 놓는다 */
  function confirmRespawn(spots: { x: number; y: number }[] | null) {
    if (mode?.kind !== 'respawn') return
    const { cmd, ends, after } = mode
    setPreview(null)
    setMode(null)
    void exec(g, spots ? { ...cmd, respawnAt: spots } : cmd).then((next) => {
      if (ends) finish(next, cmd.unit, true)
      else if (after && !activeOptions(next, cmd.unit, true).length) finish(next, cmd.unit, true)
      else commit(next)
    })
  }

  /** 능력 선택지 쓰기: 낼 카드를 고를 수 있으면 먼저 묻는다 */
  const fireOption = (o: ActiveOption) => {
    setTouchArmed(null)
    setHoverTarget(null)
    setTargetPick(null)
    const side = getUnit(g, o.unit).side
    if (hasPayChoice(g, side, o.cost, o.card)) setPaying({ side, cost: o.cost, except: o.card, what: localize(o.ability.name), go: (keys) => void triggerActive(g, { ...o, payWith: keys }) })
    else void triggerActive(g, o)
  }
  const onTapUnit = (uid: string, mid?: number, x?: number, y?: number, touch?: boolean) => {
    if (casualty) {
      // 사상자 고르기: 지금 뺄 수 있는 모형을 누르면 뺀다
      if (uid !== casualty.q.roll.target || mid === undefined || casualty.gone.length >= casualty.q.roll.removed) return
      if (casualtyOptions(casualty.q.game, casualty.q.roll, casualty.gone).includes(mid)) setCasualty({ ...casualty, gone: [...casualty.gone, mid] })
      return
    }
    if (chargeFix) {
      // 돌격 자리 조정: 돌격한 유닛 모형을 눌러 고르고, 고른 뒤에는 어디를 누르든 그 자리로 옮긴다
      // (터치는 가까운 모형으로 잡히기 쉬워 고른 뒤 같은 유닛 모형을 눌러도 옮기기로 본다. 고른 모형을 다시 누르면 풀기)
      const idx = uid === chargeFix.q.unit && mid !== undefined ? chargeFix.models.findIndex((m) => m.id === mid) : -1
      if (chargeFix.pick === null ? idx >= 0 : idx === chargeFix.pick) return setChargeFix({ ...chargeFix, pick: chargeFix.pick === null ? idx : null, reason: undefined, bad: undefined })
      if (x !== undefined && y !== undefined) fixChargeTap(x, y)
      return
    }
    // 고르는 상황이 아니면 (AI 차례 등) 누른 유닛의 상세 정보를 연다
    if (pending || gating || prompt) return
    if (running) return inspect(uid)
    // 능력 대상 고르는 중: 빛나는 대상을 누르면 그 대상으로 쓴다 (다른 유닛은 무시)
    if (targetPick) {
      const o = targetPick.opts.find((x) => x.target === uid)
      if (o) fireOption(o)
      return
    }
    // 보조 무기로 활성화를 이어 가는 동안은 그 유닛과 대상만 고른다
    if (sidearm && !mode && uid !== sidearm.uid) return inspect(uid)
    if (acting && !mode && uid !== acting) return inspect(uid)
    const u = getUnit(g, uid)
    // 화염 템플릿 놓는 중: 자기 모형을 누르면 그 모형의 템플릿을 놓는다 (놓을 수 있는 모형만)
    // 아직 템플릿이 없는 모형을 누르면 바로 그 모형이 가장 많이 덮는 쪽으로 쏜다 (한도가 찼으면 주황 고리 모형 대신)
    if (flamePlan && sel && uid === sel.uid) {
      if (mid === undefined) return
      if (!flamers.some((m) => m.id === mid)) {
        if (sel.models.some((m) => m.id === mid)) setFlameBad(mid)
        return
      }
      if (flamePlan.picks.some((p) => p.from === mid) || !mode || (mode.kind !== 'shoot' && mode.kind !== 'melee')) return setFlamePlan({ ...flamePlan, active: mid })
      const own = autoFlames(g, sel, getUnit(g, flamePlan.target), mode.weapon, flameKind, undefined, sel.models.filter((m) => m.id === mid), true)[0]
      if (!own) return setFlamePlan({ ...flamePlan, active: mid })
      const k = flamerLimit(sel, flameKind)
      const drop = flamePlan.picks.length < k ? -1 : Math.max(0, flamePlan.picks.findIndex((p) => p.from === flamePlan.active))
      setFlamePlan({ ...flamePlan, picks: [...flamePlan.picks.filter((_, i) => i !== drop), own], active: mid })
      return
    }
    // 배치(PLACE)·소환 자리 고르기: 모형 위를 눌러도 그 자리를 고른 것으로 본다 (선택이 풀리지 않게)
    if (sel && (mode?.kind === 'place' || mode?.kind === 'summon' || mode?.kind === 'respawn')) {
      if (x !== undefined && y !== undefined) onTapBoard(x, y)
      return
    }
    // 이동·질주·이탈·전개 중에는 다른 유닛을 눌러도 선택을 바꾸지 않고, 그 자리를 누른 것으로 본다 (멀리 눌러 한 번에 놓기)
    if (sel && placeKind && uid !== sel.uid) {
      if (x !== undefined && y !== undefined) onTapBoard(x, y)
      return
    }
    if (sel && pickLead && uid === sel.uid) {
      // 대표 모형 고르기. 고른 뒤에는 자기 모형 위를 눌러도 그 자리에 놓는 것으로 본다
      if (needLead) {
        if (mid === undefined) return
        const m = sel.models.find((x) => x.id === mid)
        if (mode?.kind === 'pilein' && m && !pileInMovable(g, sel, m))
          return setPreview({ models: [], ok: false, reason: t('적과 베이스가 닿아 있는 모형은 그 자리에 고정돼요. 다른 모형을 고르세요.', 'A model in base contact is locked in place. Pick another.') })
        setPreview(null)
        setLeadId(mid)
        return
      }
      // 아직 놓기 전에 자기 모형을 누르면 그 모형을 대표 모형으로 직접 고른다
      if (mid !== undefined && !preview?.models.length && (mode?.kind !== 'pilein' || (() => { const m = sel.models.find((o) => o.id === mid); return !!m && pileInMovable(g, sel, m) })())) {
        setPreview(null)
        setLeadId(mid)
        setLeadManual(true)
        return
      }
      if (x !== undefined && y !== undefined) onTapBoard(x, y)
      return
    }
    if (mode && sel && (mode.kind === 'shoot' || mode.kind === 'charge' || mode.kind === 'melee') && u.side !== sel.side) {
      if (lesson?.targetOk && !lesson.targetOk(g, sel, u)) return
      // 화염 템플릿: 공격하기 전에 템플릿을 놓는다. 대상을 처음 누르면 자동 자리로 시작하고, 그다음 누른 모형이 지금 화염방사병의 목표점
      if (templateKind === 'FT' && (mode.kind === 'shoot' || mode.kind === 'melee')) {
        const kind = mode.kind === 'shoot' ? 'ranged' : 'melee'
        const ok = mode.kind === 'shoot' ? !rangedTargetProblem(g, sel, u, mode.weapon) : meleeTargets(g, sel, mode.weapon).some((e) => e.uid === uid)
        if (!ok) return
        const fms = flamerModels(g, sel, u, mode.weapon, kind)
        if (fms.length) {
          setAim(null)
          if (flamePlan?.target !== uid) {
            const picks = autoFlames(g, sel, u, mode.weapon, kind, mid)
            setFlamePlan({ key: aimKey, target: uid, picks, active: picks[0]?.from ?? fms[0].id })
            return
          }
          const act = flamePlan.active === null ? undefined : sel.models.find((m) => m.id === flamePlan.active)
          if (mid === undefined || !act || !flamerAims(g, sel, act, u, mode.weapon, kind).includes(mid)) return
          const rest = flamePlan.picks.filter((p) => p.from !== act.id)
          const picks = [...rest.slice(Math.max(0, rest.length - flamerLimit(sel, kind) + 1)), { from: act.id, aim: mid }]
          // 다음으로 놓을 모형: 아직 템플릿이 없는 화염방사병 (한도 안에서)
          const nextUp = picks.length < flamerLimit(sel, kind) ? fms.find((m) => !picks.some((p) => p.from === m.id)) : undefined
          setFlamePlan({ ...flamePlan, picks, active: nextUp?.id ?? act.id })
          return
        }
      }
      // 템플릿 무기: 누른 모형이 목표점. 터치는 첫 탭에 템플릿을 미리 보고, 같은 모형을 한 번 더 누르면 확정
      // 사거리·시야 밖 모형을 누르면 엉뚱한 모형에 템플릿을 놓고 쏘지 않고, 왜 안 되는지 알려 준다 (8.7.6 → 8.7.3)
      if (templateKind === 'BT' && mid !== undefined && targetable.includes(uid) && !aimOk(uid, mid)) {
        setAim(null)
        setAimBad({ uid, mid, key: aimKey })
        return
      }
      const aimAt = templateKind && mid !== undefined && targetable.includes(uid) && aimOk(uid, mid) ? mid : undefined
      if (aimAt !== undefined && touch && !(aim?.uid === uid && aim.mid === aimAt)) {
        setAim({ uid, mid: aimAt, key: aimKey })
        setAimBad(null)
        return
      }
      setAim(null)
      setAimBad(null)
      if (mode.kind === 'shoot') {
        if (rangedTargetProblem(g, sel, u, mode.weapon)) return
        void startAttack(g, sel.uid, uid, mode.weapon, 'ranged', aimAt)
      } else if (mode.kind === 'charge') {
        if (chargeProblem(g, sel, u)) return
        void startCharge(g, sel.uid, uid)
      } else {
        if (!meleeTargets(g, sel, mode.weapon).some((e) => e.uid === uid)) return
        void startAttack(g, sel.uid, uid, mode.weapon, 'melee', aimAt)
      }
      setMode(null)
      return
    }
    if (!myTurn || u.side !== turnSide || u.activated || !eligibleUnits(g, turnSide).some((e) => e.uid === uid)) {
      // 이번에 활성화할 수 없는 유닛(적·활성화를 마친 유닛·상대 차례)은 고르는 상황이 아니니 정보만 본다 (고른 유닛은 그대로)
      if (!mode) return inspect(uid)
      setDetailUid(null)
      setSelected(uid)
      setMode(null)
      setPreview(null)
      setNextRot(null)
      setLeadId(null)
      return
    }
    setDetailUid(null)
    setSelected(uid)
    setMode(null)
    setPreview(null)
    setNextRot(null)
    setLeadId(null)
  }

  const route: DeployRoute = mode?.kind === 'deploy' ? (mode.route ?? { kind: 'edge' }) : { kind: 'edge' }
  const gateUnit = route.kind === 'gate' || route.kind === 'reinforce' || route.kind === 'surprise' ? g.units.find((u) => u.uid === route.via) : undefined
  const reinforce = route.kind === 'reinforce'
  const surprise = route.kind === 'surprise'
  const deployHint =
    surprise
      ? { ko: `까꿍!: 홀로그램 분신에서 ${SURPRISE_RANGE}″ 안(대형 유지)에 놓아요. 적 모형 1″ 안에는 못 놓아요.`, en: `Surprise!: set within ${SURPRISE_RANGE}″ of the Holo Decoy (in Coherency), not within 1″ of an enemy model.` }
      : route.kind === 'drop'
      ? { ko: '대표 모형 베이스를 🎯 표지에 닿게 놓고, 나머지는 대형 안에 놓아요.', en: 'Place the leading model touching the 🎯 indicator, the rest in coherency.' }
      : route.kind === 'ambush'
      ? { ko: '잠복 기습: 진입 경계에서 18″ 안 아무 데나 놓아요. 어떤 모형도 적 모형 10″ 안(빨간 곳)에는 못 놓고, 그 안을 누르면 가장 가까운 바깥 자리로 당겨요.', en: 'Burrow Ambush: anywhere within 18″ of your Entry Edge, no model within 10″ of an enemy model (red area; tapping inside it snaps to the nearest spot outside).' }
      : route.kind === 'flank' && sel
        ? { ko: `${edgeName(route.edge).ko} 판 가장자리 중 진입 경계가 아닌 곳(빛나는 띠)에서 속도 ${speedOf(sel, g)}″만큼 들어와요. 어떤 모형도 적 모형 ${route.clear ?? 10}″ 안(빨간 곳)에는 못 놓고, 그 안을 누르면 가장 가까운 바깥 자리로 당겨요.`, en: `Enter up to Speed ${speedOf(sel, g)}″ from the ${edgeName(route.edge).en} table edge where it is not an Entry Edge (lit strip), no model within ${route.clear ?? 10}″ of an enemy model (red area; tapping inside it snaps to the nearest spot outside).` }
      : gateUnit && sel && reinforce
        ? { ko: `신속 증원: ${localize(gateUnit.card.name)}에서 ${REINFORCE_RANGE}″ 안에 놓아요. 어떤 모형도 적 모형 8″ 안(빨간 곳)에는 못 놓고(그 안을 누르면 바깥으로 당겨요), 전개하면 활성화가 끝나요.`, en: `Rapid Reinforcements: within ${REINFORCE_RANGE}″ of ${localize(gateUnit.card.name)}, no model within 8″ of an enemy model. The activation then ends.` }
      : gateUnit && sel
        ? { ko: `${localize(gateUnit.card.name)}의 베이스가 진입 경계예요. 그 베이스에 닿게 둔 뒤 속도 ${speedOf(sel, g)}″만큼 들어와요.`, en: `${localize(gateUnit.card.name)}'s base is the Entry Edge. Move up to Speed ${speedOf(sel, g)}″ from it.` }
        : undefined
  const placeKind: PlaceKind | null =
    mode?.kind === 'deploy' ? 'deploy' : mode?.kind === 'disengage' ? 'disengage' : mode?.kind === 'move' || mode?.kind === 'run' ? 'move' : null
  /** 잠복 기습·옆 경계·신속 증원: 나머지 모형도 적 모형 X″ 안에 못 놓는다 */
  const clear = placeKind === 'deploy' ? deployClear(route) : undefined
  const msg = (c: { ko?: string; en?: string }) => (lang === 'en' ? c.en : c.ko)

  /** 놓은 모형이 다 차면 유닛 전체를 다시 검사한다 */
  const setPlaced = (models: Model[], reason?: string, u: Unit | null = sel) => {
    if (!u || !placeKind) return
    setRegrab(null)
    if (models.length < u.models.length) return setPreview({ models, ok: false, reason })
    const check = placeKind === 'deploy' ? checkDeploy(g, u, models, route) : placeKind === 'disengage' ? checkDisengage(g, u, models) : checkMove(g, u, models)
    setPreview({ models, ok: check.ok, reason: check.ok ? undefined : msg(check) })
    // 튜토리얼: 모형이 다 제자리에 놓이면 '확정'을 따로 누르지 않아도 바로 확정
    if (lesson && check.ok && u.uid === sel?.uid) confirmPlacement(models)
  }

  /** 판 가장자리 너머를 누르면 베이스가 판 안에 들어오게 살짝 당긴다 */
  const inBoard = (m: Model): Model => {
    if (!sel) return m
    const { w, h } = g.config.board
    const { ex, ey } = extent(m, sel.base)
    return { ...m, x: Math.min(w - ex, Math.max(ex, m.x)), y: Math.min(h - ey, Math.max(ey, m.y)) }
  }

  /** 이 자리를 누르면 대표 모형이 놓일 곳 (누를 때와 마우스 고스트가 같은 계산) */
  function leadAt(x: number, y: number, u: Unit | null = sel): Model {
    if (!u || !placeKind) return { id: 0, x, y }
    const speed = speedOf(u, g)
    const { w, h } = g.config.board
    let lead: Model
    if (placeKind === 'deploy') {
      // 대표 모형 앞쪽 끝이 진입 경계에서 속도보다 깊이 들어가지 않게 맞춘다
      const rot = nextRot ?? facingOf(u.side)
      const { ex, ey } = extent({ x, y, rot }, u.base)
      if (gateUnit) {
        // 아군 베이스가 진입 경계: 그 베이스에서 속도만큼
        const c = gateUnit.models[0]
        const reach = reinforce ? REINFORCE_RANGE + gateUnit.base.a - Math.max(ex, ey) : speed + gateUnit.base.a + Math.max(ex, ey)
        const d = Math.hypot(x - c.x, y - c.y)
        const k = d > reach ? reach / d : 1
        lead = inBoard({ id: u.models[0].id, x: c.x + (x - c.x) * k, y: c.y + (y - c.y) * k, rot })
      } else if (route.kind === 'drop') {
        // 드롭십·대군주·차원 분광기 표지: 누른 쪽에서 표지에 베이스가 닿게 (진입 경계와는 상관없다, 커뮤니티 제보 2026-12-22)
        const mk = { x: route.x, y: route.y, rot: 0 }
        const dx = x - route.x
        const dy = y - route.y
        const d = Math.hypot(dx, dy)
        const ux = d < 0.01 ? 0 : dx / d
        const uy = d < 0.01 ? -1 : dy / d
        let s = DROP_R
        while (s < DROP_R + 2 * Math.max(u.base.a, u.base.b) + 0.5 && baseDist({ x: route.x + ux * s, y: route.y + uy * s, rot }, u.base, mk, { a: DROP_R, b: DROP_R }) < 0.02) s += 0.02
        lead = { id: u.models[0].id, x: route.x + ux * s, y: route.y + uy * s, rot }
      } else if (route.kind === 'surprise') {
        // 까꿍!: 홀로그램 분신 둘레에 놓는다 (진입 경계가 아니다). 범위 검사는 엔진(routeLead)이 한다
        lead = inBoard({ id: u.models[0].id, x, y, rot })
      } else if (route.kind === 'flank') {
        // 그 변의 진입 경계가 아닌 조각 중 가장 가까운 곳에서 속도만큼 안으로 당긴다
        const p0 = { x: Math.min(w - ex, Math.max(ex, x)), y: Math.min(h - ey, Math.max(ey, y)) }
        const f = flankPoint(g, route.edge, p0)
        if (!f) lead = { id: u.models[0].id, ...p0, rot }
        else {
          const pad = f.seg.n.x ? ex : ey
          const d = Math.hypot(p0.x - f.q.x, p0.y - f.q.y)
          const lim = Math.max(0, speed - pad)
          const k = d > lim && d > 0 ? lim / d : 1
          const px = f.q.x + (p0.x - f.q.x) * k
          const py = f.q.y + (p0.y - f.q.y) * k
          lead = { id: u.models[0].id, x: Math.min(w - ex, Math.max(ex, px)), y: Math.min(h - ey, Math.max(ey, py)), rot }
        }
      } else {
        // 가장 가까운 진입 경계 선분에서 depth 안으로 당긴다 (전개 카드의 진입 경계)
        const depth = route.kind === 'ambush' ? 18 : speed
        const p0 = { x: Math.min(w - ex, Math.max(ex, x)), y: Math.min(h - ey, Math.max(ey, y)) }
        let best: { q: { x: number; y: number }; d: number; pad: number } | null = null
        for (const s of entryEdges(g, u.side)) {
          const q = nearestOnSeg(p0, s)
          const pad = s.n.x ? ex : ey
          const d = Math.hypot(p0.x - q.x, p0.y - q.y)
          if (!best || d + pad < best.d + best.pad) best = { q, d, pad }
        }
        const lim = best ? Math.max(0, depth - best.pad) : Infinity
        // 경계에서 누른 곳까지 지형을 돌아가는 길을 따라 depth만큼 (잠복 기습은 곧장)
        const path = best && route.kind !== 'ambush' ? fireWallRoute(g, u, best.q, p0) : best ? [best.q, p0] : [p0]
        const pp = best && routeLength(path) > lim ? alongRoute(path, lim).p : path[path.length - 1]
        lead = { id: u.models[0].id, x: Math.min(w - ex, Math.max(ex, pp.x)), y: Math.min(h - ey, Math.max(ey, pp.y)), rot }
      }
    } else {
      // 벽에 막히면 돌아가는 길을 따라 속도만큼 (마우스 고스트와 같은 자리)
      const from = u.models[0]
      const path = fireWallRoute(g, u, from, { x, y })
      const p = routeLength(path) > speed ? alongRoute(path, speed).p : path[path.length - 1]
      lead = inBoard({ ...from, x: p.x, y: p.y, rot: nextRot ?? from.rot })
    }
    return lead
  }

  /**
   * 1단계 대표 모형 (누를 때와 고스트가 같은 계산): 직접 고르지 않았으면 누른 쪽 맨 앞 모형이 대표 모형.
   * 이동에서 끝 자리가 막히면(지형·적 1″ 등) 같은 길을 따라 놓을 수 있는 가장 먼 자리까지 물러난다
   */
  function firstLead(x: number, y: number, dragging = false) {
    const tl = tapLead(x, y)
    const u = tl ? withLead(rawSel!, tl) : sel!
    let lead = leadAt(x, y, u)
    let check = checkLead(g, u, lead, placeKind!, route)
    // 고지대(높이가 다른 자리)를 눌렀는데 속도가 모자라면: 접근 지점을 거쳐 누른 자리까지 필요한 거리 (안내용)
    const short = placeKind !== 'deploy' ? elevationShort(g, u, inBoard({ ...u.models[0], x, y })) : null
    // 십자(X자) 베이스(밤까마귀): 방향을 직접 정하지 않았거나 끌어 옮기는 중이면 누른 자리에 맞게 돌려 본다. 지형 옆에서는 막대가 비스듬하면 들어가는 자리가 많다
    // (커뮤니티 제보 2026-12-24). 끄는 중에는 정한 방향으로 못 놓을 때만 잠깐 돌리고, 놓으면 그 방향으로 정한다 (사용자 요청 2026-12-27)
    if (!check.ok && (nextRot === null || dragging) && isCross(u.base)) {
      const turned = turnToFit(lead, (m) => checkLead(g, u, m, placeKind!, route))
      if (turned) {
        lead = turned.m
        check = turned.check
      }
    }
    // 적 X″ 밖 전개 (차원 관문·잠복 기습·신속 증원): 금지 구역 안을 누르면 들어올 수 있는 곳 중 누른 자리에 가장 가까운 바깥 자리로
    if (!check.ok && placeKind === 'deploy' && clear !== undefined) {
      const near = keepOutLead(u, lead, x, y)
      if (near) {
        lead = near.lead
        check = near.check
      }
    }
    // 원형이 아닌 베이스(십자·타원)를 정한 방향 그대로 못 놓으면: 온 길을 따라 한참 물러나기 전에 누른 자리 바로 둘레의 빈자리부터 (사용자 제보 2026-12-27:
    // 밤까마귀를 조금 돌리면 막대 하나만 걸려도 1″ 넘게 뒤로 밀려나, 생긴 것보다 충돌 범위가 넓어 보였다)
    if (!check.ok && !isRound(u.base)) {
      const near = nearestFit(lead, (m) => checkLead(g, u, m, placeKind!, route), inBoard)
      if (near) {
        lead = near.m
        check = near.check
      }
    }
    if (!check.ok && placeKind !== 'deploy') {
      const from = u.models[0]
      const path = fireWallRoute(g, u, from, { x: lead.x, y: lead.y })
      const len = routeLength(path)
      // X자 베이스를 돌려도 되면 물러나는 자리마다 돌려서도 본다: 좁은 벽 틈에 비스듬히 들어가 속도가 닿는 데까지 파고든다
      const turnBack = (nextRot === null || dragging) && isCross(u.base)
      for (let d = len - 0.1; d > 0.05; d -= 0.1) {
        const p = alongRoute(path, d).p
        const m = inBoard({ ...lead, x: p.x, y: p.y })
        const c = checkLead(g, u, m, placeKind!, route)
        const hit = c.ok ? { m, check: c } : turnBack ? turnToFitFast(m, (n) => checkLead(g, u, n, placeKind!, route)) : null
        if (hit) {
          lead = hit.m
          check = hit.check
          break
        }
      }
    }
    return { u, lead, check, tl, short }
  }

  /**
   * 적 X″ 밖이어야 하는 전개에서 대표 모형이 금지 구역에 들면: 누른 자리 둘레를 넓혀 가며 (leadAt으로 들어올 수 있는 곳에 맞춘 뒤)
   * 적과 X″ 넘게 떨어진 자리를 모아 누른 곳에 가까운 순으로 검사한다. 판에 칠한 금지 구역(keepOut)과 같은 거리
   */
  function keepOutLead(u: Unit, lead: Model, x: number, y: number): { lead: Model; check: ReturnType<typeof checkLead> } | null {
    if (clear === undefined) return null
    const enemies = g.units.filter((e) => e.side !== u.side && e.onField && alive(e))
    const far = (m: Model) => enemies.every((e) => e.models.every((n) => baseDist(m, u.base, n, e.base) > clear + 1e-6))
    if (far(lead)) return null
    const cands: { m: Model; d: number }[] = []
    const seen = new Set<string>()
    const maxR = clear + 2 * Math.max(u.base.a, u.base.b) + 4
    for (let rad = 0.5; rad <= maxR; rad += 0.5) {
      const n = Math.max(8, Math.round((2 * Math.PI * rad) / 0.5))
      for (let i = 0; i < n; i++) {
        const m = leadAt(x + rad * Math.cos((2 * Math.PI * i) / n), y + rad * Math.sin((2 * Math.PI * i) / n), u)
        const key = `${Math.round(m.x * 10)},${Math.round(m.y * 10)}`
        if (seen.has(key)) continue
        seen.add(key)
        if (far(m)) cands.push({ m, d: Math.hypot(m.x - x, m.y - y) })
      }
    }
    cands.sort((a, b) => a.d - b.d)
    for (const c of cands.slice(0, 30)) {
      const check = checkLead(g, u, c.m, 'deploy', route)
      if (check.ok) return { lead: c.m, check }
    }
    return null
  }

  /** 다시 집어 든 모형을 (x, y)에 놓을 자리와 검사. 대표 모형이면 이동 거리, 나머지는 대표 모형의 대형 거리 안 */
  function regrabAt(x: number, y: number, placed: Model[], i: number, dragging = false) {
    /** 끄는 중인 X자 베이스: 그 방향으로 못 놓으면 돌려서 들어가는 방향으로 (firstLead 참고) */
    const turn = (m: Model, check: (m: Model) => PlacementCheck) => (dragging && isCross(sel!.base) ? turnToFit(m, check) : null)
    if (i === 0) {
      const m = leadAt(x, y)
      const check = checkLead(g, sel!, m, placeKind!, route)
      return check.ok ? { m, check } : (turn(m, (n) => checkLead(g, sel!, n, placeKind!, route)) ?? { m, check })
    }
    const others = placed.filter((_, k) => k !== i)
    const m = { ...restAt(x, y, placed.slice(0, 1)), id: placed[i].id, rot: nextRot ?? placed[i].rot }
    const check = checkModelSpot(g, sel!, others, m, placed[0], clear)
    if (check.ok) return { m, check }
    const turned = turn(m, (n) => checkModelSpot(g, sel!, others, n, placed[0], clear))
    if (turned) return turned
    // 못 놓는 자리면 그 자리에 가장 가까운 놓을 수 있는 자리로
    const near = autoPlaceRest(g, sel!, others, { x, y }, clear)[others.length]
    if (near && Math.hypot(near.x - m.x, near.y - m.y) <= cohesionOf(sel!)) {
      const n = { ...near, id: placed[i].id }
      const c = checkModelSpot(g, sel!, others, n, placed[0], clear)
      if (c.ok) return { m: n, check: c }
    }
    return { m, check }
  }

  /**
   * X자 베이스를 같은 자리에서 1°씩 돌려 보아 지금 방향에 가장 가까운, 들어가는 방향 (십자는 90°마다 같은 모양이라 ±45°까지만).
   * 1° 단위라 모형과 모형 사이 좁은 틈에도 비스듬히 파고들 수 있다 (사용자 요청 2026-12-28)
   */
  function turnToFit(m: Model, check: (m: Model) => PlacementCheck, steps: number[] = TURN_STEPS): { m: Model; check: PlacementCheck } | null {
    for (const k of steps) {
      const n = inBoard({ ...m, rot: (m.rot ?? 0) + (k * Math.PI) / 180 })
      const c = check(n)
      if (c.ok) return { m: n, check: c }
    }
    return null
  }
  /** turnToFit을 5° 간격으로 먼저 훑고, 찾으면 그보다 덜 돌린 1° 각도를 다시 본다 (자리를 여러 군데 볼 때 빠르게) */
  function turnToFitFast(m: Model, check: (m: Model) => PlacementCheck): { m: Model; check: PlacementCheck } | null {
    const hit = turnToFit(m, check, TURN_COARSE)
    if (!hit) return null
    const k = Math.round((((hit.m.rot ?? 0) - (m.rot ?? 0)) * 180) / Math.PI)
    const sg = Math.sign(k)
    const finer: number[] = []
    for (let j = Math.max(1, Math.abs(k) - 4); j < Math.abs(k); j++) finer.push(sg * j)
    return turnToFit(m, check, finer) ?? hit
  }

  /** 나머지 모형: 대표 모형의 대형 거리 쪽으로 당긴 자리 */
  function restAt(x: number, y: number, placed: Model[]): Model {
    const lead = placed[0]
    // 원 밖을 누르면 원 쪽으로 당긴다 (타원형은 긴 쪽만큼 여유를 두고, 정확한 판정은 검사에 맡긴다)
    const reach = cohesionOf(sel!) + (isRound(sel!.base) ? 0 : sel!.base.a)
    const d = Math.hypot(x - lead.x, y - lead.y)
    let k = d > reach ? reach / d : 1
    const rot = nextRot ?? placed[placed.length - 1].rot
    const at = (k: number) => inBoard({ id: sel!.models[placed.length].id, x: lead.x + (x - lead.x) * k, y: lead.y + (y - lead.y) * k, rot })
    // 타원형은 방향에 따라 닿는 거리가 달라서, 베이스 전체가 대형 거리 안에 들어올 때까지 당긴다
    while (k > 0.02 && !withinCohesion(sel!, lead, at(k))) k -= 0.02
    return at(k)
  }

  /** 판에 흰 테두리로 보일 대표 모형: 아직 안 놓았으면 누를(가리킨) 쪽 맨 앞 모형 */
  const shownLead = leadModel

  /** 여러 개를 차례로 놓는 능력(부식성 담즙): 이미 고른 토큰을 놓은 판에서 다음 자리를 고른다 */
  const pickG = mode?.kind === 'summon' && mode.partial ? mode.partial : g
  /** 템플릿을 놓을 자리 고르기 (역병): 마우스 자리에 템플릿 모양 */
  const pickTemplate = (() => {
    if (!hoverAt || !sel || mode?.kind !== 'summon' || !mode.pick.template || pending) return undefined
    const at = snapPick(pickG, sel.side, mode.pick, hoverAt)
    return at ? [{ kind: 'BT' as const, x: at.x, y: at.y }] : undefined
  })()
  /** 템플릿을 놓는 중 (역병): 덮이는 유닛마다 예상 피해를 작게 */
  const pickPreview = (() => {
    if (!pickTemplate || mode?.kind !== 'summon' || !mode.pick.preview) return undefined
    const out = mode.pick.preview(pickG, pickTemplate[0]).map((x) => ({ uid: x.uid, text: lang === 'en' ? x.en : x.ko }))
    return out.length ? out : undefined
  })()
  /* 마우스 고스트: 누르면 놓일 자리, 대표 모형이면 지나갈 길과 거리 */
  const hoverGhost = (() => {
    // 위치 변환: 가리킨 쪽 대표 모형 접촉 자리에 토큰
    if (hoverAt && displacing && !pending) {
      const p = displaceSpot(g, displacing.unit, g.tokens ?? [], displacing.d.i, hoverAt)
      const ghost: Unit = { ...displacing.unit, uid: `displace-ghost-${displacing.d.i}`, base: { a: TOKEN_R, b: TOKEN_R }, r: TOKEN_R, models: [] }
      return { unit: ghost, m: { id: -1, x: (p ?? hoverAt).x, y: (p ?? hoverAt).y, rot: 0 }, ok: !!p, token: { kind: displacing.d.kind, side: displacing.token.side }, label: p ? displaceName(displacing.d.kind) : t('놓을 수 없어요', "Can't set here") }
    }
    // 유물 사냥: 떨어진 마커가 놓일 자리 (2″ 밖을 가리키면 2″ 끝으로 당겨서)
    if (hoverAt && relicDrop && !pending && !running) {
      const at = snapRelicDrop(g, relicDrop, hoverAt)
      const bad = at ? null : relicDropProblem(g, relicDrop, hoverAt)
      const p = at ?? hoverAt
      const shell = g.units[0]
      const ghost: Unit = { ...shell, uid: `relic-ghost-${relicDrop.n}`, r: MARKER_R, models: [] }
      return { unit: ghost, m: { id: -1, x: p.x, y: p.y, rot: 0 }, ok: !!at, marker: relicDrop.n, label: at ? undefined : bad ? localize(bad) : t('놓을 수 없어요', "Can't set here") }
    }
    // 소환·설치·표지: 놓일 자리에 그 베이스 크기로
    if (hoverAt && sel && mode?.kind === 'summon' && !pending) {
      const card = mode.pick.cardId ? cardById(mode.pick.cardId) : undefined
      const ghost = summonGhost(sel, mode.pick)
      // 범위 밖·겹치는 자리를 가리키면 놓일 수 있는 가장 가까운 자리로 당겨서 보여 준다 (누르면 거기 놓인다)
      const want = mode.pick.long ? { ...hoverAt, rot: longRot ?? 0 } : hoverAt
      const at = snapPick(pickG, sel.side, mode.pick, want)
      const bad = at ? null : pickProblem(pickG, sel.side, mode.pick, want)
      const p = at ?? hoverAt
      // 긴 토큰(화염 벽·역장 방벽): 고른 방향의 타원으로
      if (mode.pick.long)
        return { unit: ghost, m: { id: -1, x: p.x, y: p.y, rot: 0 }, ok: !!at, long: { rot: longRot ?? 0 }, label: at ? `${localize(mode.pick.token?.name ?? { ko: '', en: '' })} ${wallDeg(longRot ?? 0)}°` : bad ? localize(bad) : t('놓을 수 없어요', "Can't set here") }
      // 템플릿(역병): 놓일 자리는 템플릿 모양으로 보여 주고(pickTemplate), 고스트는 놓을 수 없을 때만
      if (mode.pick.template && at) return null
      return { unit: ghost, m: { id: -1, x: p.x, y: p.y, rot: facingOf(sel.side) }, ok: !!at, label: at ? localize(mode.pick.token?.name ?? card?.name ?? { ko: '', en: '' }) : bad ? localize(bad) : t('놓을 수 없어요', "Can't set here") }
    }
    // 재생성: 누르면 되돌릴 모형이 붙을 자리
    if (hoverAt && sel && mode?.kind === 'respawn' && !pending) {
      if (mode.spots.length >= mode.max) return null
      const c = respawnSpotAt(g, sel.uid, respawnModels(mode), hoverAt)
      return { unit: sel, m: c ?? { id: -1, x: hoverAt.x, y: hoverAt.y, rot: facingOf(sel.side) }, ok: !!c, label: c ? t(`복귀 ${mode.spots.length + 1}/${mode.max}`, `Return ${mode.spots.length + 1}/${mode.max}`) : t('놓을 수 없어요', "Can't set here") }
    }
    // 배치(X) (도약 공격 등): 누르면 대표 모형이 놓일 자리와 거리 (멀리 가리키면 X″ 끝으로 당겨진다)
    if (hoverAt && sel && mode?.kind === 'place' && !pending) {
      const st = mode.staged
      if (st && mode.lift != null && mode.lift > 0) {
        const next = placeModelAt(g, sel.uid, st, mode.lift, hoverAt.x, hoverAt.y)
        return { unit: sel, m: next?.[mode.lift] ?? { ...st[mode.lift], x: hoverAt.x, y: hoverAt.y }, ok: !!next }
      }
      // 놓아 둔 모형 위: 집어 들 수 있다는 것만 (고스트 없음)
      if (st && st.some((m, k) => k > 0 && Math.hypot(m.x - hoverAt.x, m.y - hoverAt.y) <= sel.r + 0.2)) return null
      const models = placeTo(g, sel.uid, hoverAt.x, hoverAt.y, mode.range)
      const from = sel.models[0]
      const m = models?.[0] ?? { ...from, x: hoverAt.x, y: hoverAt.y }
      const d = Math.hypot(m.x - from.x, m.y - from.y)
      return { unit: sel, m, ok: !!models, label: models ? `${d.toFixed(1)}″ / ${mode.range}″` : t('놓을 수 없어요', "Can't set here") }
    }
    if (!hoverAt || !sel || !placeKind || pending || needLead || running) return null
    const placed = preview?.models ?? []
    // 놓은 모형을 끄는 중: 그 모형이 놓일 자리 (대표 모형이면 나머지도 같이 따라간다)
    if (dragKey !== null && dragKey >= 0 && placed[dragKey]) {
      const { m, check } = regrabAt(hoverAt.x, hoverAt.y, placed, dragKey, true)
      return { unit: sel, m, ok: check.ok }
    }
    if (placed.length >= sel.models.length) {
      if (regrab === null) return null
      const { m, check } = regrabAt(hoverAt.x, hoverAt.y, placed, regrab)
      return { unit: sel, m, ok: check.ok }
    }
    if (placed.length === 0) {
      const { u, lead, check, short } = firstLead(hoverAt.x, hoverAt.y, dragKey !== null)
      if (placeKind === 'deploy') return { unit: u, m: lead, ok: check.ok }
      const from = u.models[0]
      const path = fireWallRoute(g, u, from, lead)
      // 인치 거리는 보여 주지 않는다 (사용자 요청). 고지대에 못 미치면 그것만 알린다
      return { unit: u, m: lead, ok: check.ok, path, label: short ? t('고지대까지 못 가요', "Can't reach the high ground") : undefined }
    }
    const m = restAt(hoverAt.x, hoverAt.y, placed)
    return { unit: sel, m, ok: checkModelSpot(g, sel, placed, m, placed[0], clear).ok }
  })()

  /** 사보타주 드론·화염 벽을 놓을 때: 놓일 자리의 폭발 범위(3″)·화염 벽 1″와, 지금 자리면 폭발에 걸리는 유닛 */
  const blast = (() => {
    if (!sel || mode?.kind !== 'summon' || !hoverGhost?.ok) return null
    const m = hoverGhost.m
    const b = pickBlast(pickG, hoverGhost.unit, { x: m.x, y: m.y, rot: hoverGhost.long?.rot }, mode.pick.long?.kind === 'fireWall')
    if (!b) return null
    const foes = b.caught.filter((u) => u.side !== sel.side).length
    const own = b.caught.length - foes
    const count = b.h.kind === 'drone' ? (b.caught.length ? ` · ${t(`걸리는 적 ${foes}${own ? ` · 아군 ${own}` : ''}`, `hits ${foes} enemy${own ? ` · ${own} friendly` : ''}`)}` : ` · ${t('걸리는 유닛 없음', 'no one in range')}`) : ''
    return { ...b, label: `${hoverGhost.label ?? ''}${count}` }
  })()

  /** 사람이 두는 쪽의, 라운드 종료 시 까꿍! (아직 정하지 않은 첫 홀로그램 분신). 표지 옆 전개를 먼저 묻는다 */
  const humanSurprise = (x: Game) => {
    if (humanDrop(x)) return null
    for (const s of ['A', 'B'] as Side[]) {
      if (isAi(s)) continue
      const d = surpriseChoices(x, s)[0]
      if (d) return { side: s, ...d }
    }
    return null
  }

  /** 사람이 두는 쪽의, 라운드 종료 시 표지 옆 전개 (아직 정하지 않은 첫 표지) */
  const humanDrop = (x: Game) => {
    for (const s of ['A', 'B'] as Side[]) {
      if (isAi(s)) continue
      const d = dropChoices(x, s)[0]
      if (d) return { side: s, ...d }
    }
    return null
  }

  /** 득점을 마친 뒤 라운드를 닫는다: 표지 옆 전개를 먼저 묻고, 다음 라운드로 */
  async function closeRound(next0: Game) {
    const next = next0
    // 튜토리얼: 점수 내역을 본 뒤 다음 라운드로 가지 않고 장면을 이어 간다
    if (lesson?.holdAfterScore && next.phase !== 'gameOver') return commit(next)
    if (next.phase !== 'gameOver' && (humanDrop(next) || humanSurprise(next))) {
      setDropStage(true)
      commit(next)
      return
    }
    setDropStage(false)
    if (next.phase === 'gameOver') return commit(next)
    // 친구와 대전: 다음 라운드는 방을 만든 쪽이 연다
    if (!canSys()) return commit(next)
    announceRound(await exec(next, { t: 'nextRound' }))
  }

  /** 새 라운드 선공 마커 (8.9.6): 승점이 적은 쪽, 같으면 굴림 대결(2D6). 굴림 대결은 가운데 창으로, 아니면 위쪽 알림 */
  function announceRound(r: Game) {
    const fp = sideName(r.firstPlayer)
    if (r.rolled && !lockRef.current?.catchingUp) setRoundRoll({ A: r.rolled.A, B: r.rolled.B, first: r.firstPlayer, round: r.round })
    else showNotice({ lines: [t(`${r.round}라운드 선공 마커: ${fp}`, `Round ${r.round} First Player: ${fp}`), t('승점이 적은 쪽이 가져가요 (8.9.6)', 'Fewer VPs takes it (8.9.6)')] })
    commit(r)
  }

  /** 상대 기기(또는 다시 들어와 따라간) 명령 뒤 화면 정리: 득점 창·선공 알림 등 */
  function afterNetCmd(cmd: Cmd, next: Game) {
    switch (cmd.t) {
      case 'rollOff':
        commit(next)
        setRolloff(next.rolled ? { A: next.rolled.A, B: next.rolled.B, rolling: false } : null)
        return
      case 'control':
        setVpGain(roundScore(next).total)
        setVpStep(2)
        return commit(next)
      case 'score':
        setVpGain(null)
        setVpStep(2)
        setRelicPicks({})
        return void closeRound(next)
      case 'nextRound':
        return announceRound(next)
      case 'dropSkip':
        return void closeRound(next)
      case 'deploy':
        return cmd.route.kind === 'drop' || cmd.route.kind === 'surprise' ? void closeRound(next) : commit(next)
      case 'surpriseSkip':
        return void closeRound(next)
      default:
        return commit(next)
    }
  }

  /** 돌격 자리 조정: 고른 모형을 누른 자리로 (대표 모형은 적법한 돌격 자리로, 나머지는 대형 안 빈자리로) */
  function fixChargeTap(x: number, y: number) {
    const f = chargeFix
    if (!f) return
    // 아무 모형도 고르지 않고 빈 곳을 누르면 대표 모형을 그 자리로 (돌아 들어가 붙기)
    const pick = f.pick ?? 0
    const r = pick === 0 ? chargeLeadAt(f.q.before, f.q.unit, f.q.targets ?? f.q.target, f.q.distance, { x, y }) : chargeRestAt(f.q.game, f.q.unit, f.q.targets ?? f.q.target, f.models, pick, { x, y })
    if ('models' in r) return setChargeFix({ ...f, models: r.models, pick: null, reason: undefined, bad: undefined })
    setChargeFix({ ...f, reason: msg(r), bad: 'bad' in r ? (r.bad as Model) : { ...f.models[pick], x, y } })
  }
  const endChargeFix = (models: Model[] | null) => {
    if (!chargeFix) return
    chargeFix.done(models)
    setChargeFix(null)
  }

  /** 소환·설치 자리를 놓는다 (구조물은 '이 자리에 설치'를 누른 뒤) */
  function placeSummon(mode: SummonMode, pt: PickPt) {
    if (!sel) return
    // 다음에 놓을 것이 있으면 (모형마다 토큰 하나) 고른 자리를 모아 두고 계속 고른다
    const pts = [...(mode.pts ?? []), pt]
    const partial = mode.pick.apply(pickG, pt)
    const more = mode.pick.more?.(partial)
    if (more) return setMode({ ...mode, pick: more, pts, partial })
    const ends = mode.ends
    const uid = sel.uid
    setMode(null)
    void exec(g, { ...mode.cmd, ...(pts.length > 1 ? { pickAts: pts } : { pickAt: pt }) }).then((next) => {
      // 소환한 뒤 바로 이동하는 유닛 (갑충탄): 그 유닛을 골라 이동처럼 자리를 고르게 한다. 끝나면 부모 유닛으로 돌아온다
      const mover = next.units.find((n) => n.freeMove !== undefined && n.side === sel.side && !g.units.some((o) => o.uid === n.uid))
      if (mover) {
        commit(next)
        freeMoving.current = mover.uid
        freeMoveBack.current = { uid, ends: !!ends }
        setSelected(mover.uid)
        setPreview(null)
        setLeadId(null)
        setMode({ kind: 'move' })
        return
      }
      if (ends) finish(next, uid, true)
      else commit(next)
    })
    return
  }

  function onTapBoard(x: number, y: number) {
    if (chargeFix) return fixChargeTap(x, y)
    if (running && !pending) return
    // 활성화 단계에서는 내 차례에만 판에 놓는다 (상대 차례에 남아 있던 이동·배치 모드로 움직이지 않게)
    if (ACTIVE_PHASES.includes(g.phase) && !myTurn && !relicDrop && !displacing) return
    if (displacing && !pending) {
      // 어디를 눌러도 그쪽 방향의 가장 가까운 접촉 자리로 당겨 놓는다
      if (!displaceSpot(g, displacing.unit, g.tokens ?? [], displacing.d.i, { x, y })) return setPreview({ models: [], ok: false, reason: t('놓을 수 없어요', "Can't set here") })
      return sendDisplace({ x, y })
    }
    if (relicDrop && !pending) {
      // 2″ 밖을 눌러도 고스트처럼 2″ 끝으로 당겨 놓는다
      const at = snapRelicDrop(g, relicDrop, { x, y })
      const bad = at ? null : relicDropProblem(g, relicDrop, { x, y })
      if (!at) return setPreview({ models: [], ok: false, reason: bad ? localize(bad) : t('놓을 수 없어요', "Can't set here") })
      setPreview(null)
      setHoverAt(null)
      return void exec(g, { t: 'relicDrop', side: relicDrop.by, n: relicDrop.n, at }).then(commit)
    }
    if (sel && mode?.kind === 'pilein' && !needLead && !pending) return pileInTap(x, y)
    if (sel && mode?.kind === 'summon' && !pending) {
      // 범위 밖을 눌러도 범위 끝(또는 가장 가까운 빈자리)으로 당겨 놓는다
      const want = mode.pick.long ? { x, y, rot: longRot ?? 0 } : { x, y }
      const at = snapPick(pickG, sel.side, mode.pick, want)
      if (!at) {
        const bad = pickProblem(pickG, sel.side, mode.pick, want)
        return setPreview({ models: [], ok: false, reason: bad ? msg(bad) : t('그 자리에는 놓을 수 없어요 (다른 모형·지형과 겹치거나 적과 너무 가까워요).', "Can't be set there (overlaps a model or terrain, or too close to an enemy).") })
      }
      ;({ x, y } = at)
      setPreview(null)
      const pt = at.rot !== undefined ? { x, y, rot: at.rot } : { x, y }
      // 구조물(포탑·수정탑 등)은 바로 놓지 않고 자리만 잡아 둔다. '이 자리에 설치'를 눌러야 놓이고, 다른 곳을 누르면 자리를 옮긴다 (사용자 2026-12-24)
      if (structurePick(mode.pick)) {
        setHoverAt(null)
        return setMode({ ...mode, staged: pt })
      }
      return placeSummon(mode, pt)
    }
    if (sel && mode?.kind === 'respawn' && !pending) {
      if (mode.spots.length >= mode.max) return setPreview({ models: [], ok: false, reason: t(`최대 ${mode.max}기까지 되돌릴 수 있어요. 확정하거나 마지막 자리를 취소하세요.`, `You can return up to ${mode.max}. Confirm or undo the last spot.`) })
      const c = respawnSpotAt(g, sel.uid, respawnModels(mode), { x, y })
      if (!c) return setPreview({ models: [], ok: false, reason: t('그 자리에는 놓을 수 없어요. 남은 모형과 베이스가 닿고, 적 교전 범위(1″) 밖이어야 해요.', "Can't be set there. It must touch a model in the unit and stay out of enemy Engagement Range (1″).") })
      setPreview(null)
      setMode({ ...mode, spots: [...mode.spots, { x: c.x, y: c.y }] })
      return
    }
    if (sel && mode?.kind === 'place' && !pending) {
      const st = mode.staged
      // 2단계 (11장 PLACE): 놓아 둔 모형을 누르면 집어 들고, 다음 탭에 대형 안에서 다시 놓는다
      if (st && mode.lift != null && mode.lift > 0) {
        const next = placeModelAt(g, sel.uid, st, mode.lift, x, y)
        if (!next) return setPreview({ models: [], ok: false, reason: t(`그 자리에는 놓을 수 없어요. 대표 모형의 ${cohesionOf(sel)}″ 안에서 대형을 유지해야 해요.`, `Can't be set there. Keep Coherency within ${cohesionOf(sel)}″ of the leading model.`) })
        setPreview(null)
        return setMode({ ...mode, staged: next, lift: null })
      }
      if (st && mode.lift == null) {
        const hit = st.findIndex((m) => Math.hypot(m.x - x, m.y - y) <= sel.r + 0.2)
        if (hit > 0) {
          setPreview(null)
          return setMode({ ...mode, lift: hit })
        }
      }
      // 1단계: 대표 모형 자리 (나머지는 우선 자동으로 대형 안에 놓아 둔다)
      const models = placeTo(g, sel.uid, x, y, mode.range)
      if (!models) return setPreview({ models: [], ok: false, reason: t('그 자리에는 놓을 수 없어요.', "Can't be set there.") })
      setPreview(null)
      if (models.length > 1) return setMode({ ...mode, staged: models, lift: null })
      confirmPlace(models)
      return
    }
    if (!sel || !placeKind || pending || needLead) return
    const placed = preview?.models ?? []
    if (placed.length >= sel.models.length) {
      // 다 놓은 뒤: 놓은 모형을 누르면 집어 들고, 다음 탭에 그 모형만 다시 놓는다 (대형 거리 안)
      if (regrab === null) {
        const r = sel.r + 0.2
        let best = -1
        placed.forEach((m, k) => {
          const d = Math.hypot(m.x - x, m.y - y)
          if (d <= r && (best < 0 || d < Math.hypot(placed[best].x - x, placed[best].y - y))) best = k
        })
        if (best >= 0) setRegrab(best)
        return
      }
      const { m, check } = regrabAt(x, y, placed, regrab)
      if (!check.ok) return setPreview({ models: placed, ok: false, reason: msg(check), bad: m })
      setRegrab(null)
      return setPlaced(placed.map((o, k) => (k === regrab ? m : o)))
    }
    if (placed.length === 0) {
      // 1단계: 대표 모형 (8.5.3 / 8.5.5)
      const { u, lead, check, tl, short } = firstLead(x, y)
      setReachNote(
        short
          ? t(
              `고지대는 접근 지점으로만 오르내려요. 누른 자리까지 약 ${short.toFixed(1)}″라 속도 ${speedOf(u, g)}″로는 닿지 않아서, 갈 수 있는 끝까지 옮겼어요. 나머지 모형은 연결선이 접근 지점을 지나면 대표 모형 ${cohesionOf(u)}″ 안의 지붕 위에도 놓을 수 있어요.`,
              `High ground is reached only through an Access Point. That spot is about ${short.toFixed(1)}″ away, beyond Speed ${speedOf(u, g)}″, so the model goes as far as it can. Other models can still be set on the roof within ${cohesionOf(u)}″ if their Coherency Link passes through the Access Point.`,
            )
          : null,
      )
      if (!check.ok) return setPreview({ models: [], ok: false, reason: msg(check), bad: lead })
      if (tl) setLeadId(tl.id)
      // 닿지 못하는 먼 곳을 누르면: 대표 모형은 갈 수 있는 끝까지, 나머지도 그쪽으로 최대한 앞에 한 번에 놓는다
      // 튜토리얼: 대표 모형을 놓으면 나머지도 바로 (모형을 하나씩 놓는 법은 감 잡기에서 다루지 않는다)
      if (u.models.length > 1 && (!!lesson || Math.hypot(x - lead.x, y - lead.y) > FAR_TAP)) {
        // 맨 앞 모형은 대형 거리 끝, 나머지는 둘 사이 가운데부터. 안 되면 그쪽으로 붙여서, 그래도 안 되면 대표 모형 둘레부터
        const stretched = stretchRest(g, u, lead, { x, y }, fireWallRoute(g, u, lead, { x, y }), clear)
        if (stretched) return setPlaced(stretched, undefined, u)
        for (const toward of [{ x, y }, undefined]) {
          const all = autoPlaceRest(g, u, [lead], toward, clear)
          if (all.length >= u.models.length) return setPlaced(all, undefined, u)
        }
      }
      return setPlaced([lead], undefined, u)
    }
    // 2단계: 나머지 모형을 대표 모형의 대형 거리 안에 하나씩 (4.4)
    const lead = placed[0]
    const m = restAt(x, y, placed)
    const check = checkModelSpot(g, sel, placed, m, lead, clear)
    if (!check.ok) {
      // 누른 자리에 못 놓으면 그 자리에 가장 가까운 놓을 수 있는 자리로 (지형·겹침·타원 방향)
      const near = autoPlaceRest(g, sel, placed, { x, y }, clear)[placed.length]
      if (near && Math.hypot(near.x - m.x, near.y - m.y) <= cohesionOf(sel)) return setPlaced([...placed, near])
      return setPreview({ models: placed, ok: false, reason: msg(check), bad: m })
    }
    setPlaced([...placed, m])
  }

  /** 대열 정비 (8.8.1 1단계): 대표 모형 자리를 누르면 나머지는 자동으로 다가붙는다 */
  const pileInTap = (x: number, y: number) => {
    if (!sel) return
    const from = sel.models[0]
    const { dx, dy } = clampMove(sel, x, y, PILE_IN)
    const at = (k: number) => inBoard({ ...from, x: from.x + dx * k, y: from.y + dy * k, rot: nextRot ?? from.rot })
    let to = at(1)
    let check = checkPileInLead(g, sel, to)
    // 누른 자리가 다른 베이스와 겹치면 같은 방향으로 겹치지 않는 데까지만 간다 (보통 적과 베이스 접촉 자리)
    if (!check.ok) {
      for (let k = 0.98; k > 0; k -= 0.02) {
        const c = checkPileInLead(g, sel, at(k))
        if (c.ok) {
          to = at(k)
          check = c
          break
        }
      }
    }
    if (!check.ok) return setPreview({ models: [], ok: false, reason: msg(check), bad: to })
    const out = pileInPlacement(g, sel, to)
    if (!out) return setPreview({ models: [], ok: false, reason: t('나머지 모형을 대형 안에 놓을 자리가 없어요. 다른 자리를 눌러 보세요.', 'No room to set the other models in Coherency. Try another spot.'), bad: to })
    setPreview({ models: out, ok: true })
  }
  const confirmPileIn = () => {
    if (!sel || !preview?.ok) return
    void exec(g, { t: 'pileIn', side: sel.side, unit: sel.uid, models: preview.models }).then(commit)
    setPileDone(sel.uid)
    setMode(null)
    setPreview(null)
    setLeadId(null)
  }

  const autoRest = () => {
    if (!sel || !preview?.models.length) return
    const all = autoPlaceRest(g, sel, preview.models, undefined, clear)
    setPlaced(all, all.length < sel.models.length ? t('남은 모형을 놓을 자리가 없어요. 대표 모형을 다른 곳에 놓아 보세요.', 'No room for the remaining models. Try another spot for the leading model.') : undefined)
  }

  /** 마지막으로 놓은 모형을 제자리에서 돌린다 (타원형 베이스). 이동이면 대표 모형의 회전도 이동 거리에 들어간다 */
  const rotateLast = (delta: number) => {
    if (!sel || !placeKind || !preview?.models.length) return
    const placed = preview.models
    const i = placed.length - 1
    const m = { ...placed[i], rot: (placed[i].rot ?? 0) + delta }
    const check = i === 0 ? checkLead(g, sel, m, placeKind, route) : checkModelSpot(g, sel, placed.slice(0, -1), m, placed[0], clear)
    if (!check.ok) return setPreview({ ...preview, reason: msg(check), bad: m })
    setPlaced([...placed.slice(0, -1), m])
  }

  /** 다음에 놓을 모형의 방향 (지금 기준: 정한 방향 → 마지막 모형 → 기본 방향) */
  const currentRot = (): number => {
    if (nextRot !== null) return nextRot
    const placed = preview?.models ?? []
    if (placed.length) return placed[placed.length - 1].rot ?? 0
    if (!sel) return 0
    return placeKind === 'deploy' ? facingOf(sel.side) : (sel.models[0].rot ?? facingOf(sel.side))
  }
  const rotateNext = (delta: number) => setNextRot(currentRot() + delta)
  /** 타원형 베이스를 놓는 동안 Q·E 키: 다 놓았으면 방금 놓은 모형, 아니면 놓을 모형 방향 */
  /** 긴 토큰(화염 벽·역장 방벽)을 놓는 중: 타원형 베이스처럼 누른 채 끌어 돌리거나 Q·E */
  const longPicking = !!sel && mode?.kind === 'summon' && !!mode.pick.long && !pending
  const rotateTool = longPicking
    ? { deg: wallDeg(longRot ?? 0), onRotate: (d: number) => setLongRot((longRot ?? 0) + d) }
    : sel && placeKind && !isRound(sel.base) && !needLead && !pending
      ? {
          deg: facingDeg(currentRot()),
          onRotate: (preview?.models.length ?? 0) >= sel.models.length ? rotateLast : rotateNext,
        }
      : null
  rotateRef.current = rotateTool
  /**
   * 타원형 베이스: 판을 누른 채 끌면 놓을 모형이 끄는 쪽을 본다. 손을 떼도 놓지 않고, 돌린 방향 그대로 누르는 자리에 놓는다.
   * 정한 방향(nextRot)은 이 이동이 끝날 때까지 다음 모형에도 그대로 쓴다
   */
  const rotateDrag = longPicking
    ? { onTurn: (rot: number) => setLongRot(rot) }
    : rotateTool && sel && (preview?.models.length ?? 0) < sel.models.length
      ? { onTurn: (rot: number) => setNextRot(rot) }
      : null

  /**
   * 모형을 눌러 끌어 옮기기 (이동·질주·이탈·전개). 아직 안 옮긴 모형을 끌면 그 모형이 대표 모형이 되고,
   * 손을 떼면 그 자리에 놓이며 나머지 모형은 지금 대형 그대로 따라온다 (안 되는 모형은 가장 가까운 놓을 수 있는 자리, 그래도 안 되면 하나씩 누른다).
   * 놓은 모형(고스트)을 끌면 그 모형만 다시 놓고, 대표 모형 고스트를 끌면 다 같이 옮긴다
   */
  const dragMove =
    dragOn && sel && placeKind && !pending && !running && !needLead
      ? {
          grab: (p: { x: number; y: number }, tol: number): number | null => {
            const placed = preview?.models ?? []
            const near = (ms: Model[]) => {
              let best = -1
              ms.forEach((m, k) => {
                const d = Math.hypot(m.x - p.x, m.y - p.y)
                if (d <= sel.r + tol && (best < 0 || d < Math.hypot(ms[best].x - p.x, ms[best].y - p.y))) best = k
              })
              return best
            }
            if (placed.length) {
              const k = near(placed)
              return k >= 0 ? k : null
            }
            if (!rawSel?.onField) return null
            const k = near(rawSel.models)
            return k >= 0 ? -(rawSel.models[k].id + 1) : null
          },
          start: (key: number) => {
            setRegrab(null)
            setDragKey(key)
            if (key < 0) {
              setPreview(null)
              setLeadId(-key - 1)
              setLeadManual(true)
            }
          },
          move: (p: { x: number; y: number }) => setHoverAt(p),
          drop: (p: { x: number; y: number }) => {
            const key = dragKey
            setDragKey(null)
            setHoverAt(null)
            if (key !== null) dropDragged(key, p.x, p.y)
          },
          cancel: () => {
            setDragKey(null)
            setHoverAt(null)
          },
        }
      : null

  /** 끌어 옮긴 모형을 놓는다 (dragMove 참고) */
  function dropDragged(key: number, x: number, y: number) {
    if (!sel || !placeKind) return
    /** 끄는 동안 들어가게 돌린 X자 베이스: 놓은 그 방향을 앞으로 정한 방향으로 */
    const keepTurn = (m: Model) => {
      if (isCross(sel.base) && m.rot !== undefined && Math.abs((m.rot ?? 0) - currentRot()) > 1e-6) setNextRot(m.rot)
    }
    const placed = preview?.models ?? []
    /** 나머지 모형을 대표 모형이 움직인 만큼 같은 대형으로 옮긴다 (rest: 옮기기 전 자리) */
    const follow = (u: Unit, lead: Model, from: Model, rest: Model[]): Model[] => {
      const out = [lead]
      for (const o of rest) {
        const want = inBoard({ ...o, x: o.x + lead.x - from.x, y: o.y + lead.y - from.y })
        if (checkModelSpot(g, u, out, want, lead, clear).ok) {
          out.push(want)
          continue
        }
        const nearM = autoPlaceRest(g, u, out, want, clear)[out.length]
        if (!nearM) break
        out.push({ ...nearM, id: o.id })
      }
      return out
    }
    if (key < 0) {
      // 아직 안 옮긴 모형: 대표 모형으로 놓고 나머지는 따라온다
      const { u, lead, check } = firstLead(x, y, true)
      if (!check.ok) return setPreview({ models: [], ok: false, reason: msg(check), bad: lead })
      keepTurn(lead)
      return setPlaced(follow(u, lead, u.models[0], u.models.slice(1)), undefined, u)
    }
    if (!placed[key]) return
    const { m, check } = regrabAt(x, y, placed, key, true)
    if (!check.ok) return setPreview({ models: placed, ok: false, reason: msg(check), bad: m })
    keepTurn(m)
    if (key === 0 && placed.length > 1) return setPlaced(follow(sel, m, placed[0], placed.slice(1)))
    setPlaced(placed.map((o, k) => (k === key ? m : o)))
  }

  const undoPlace = () => {
    const placed = preview?.models ?? []
    if (placed.length <= 1) return setPreview(null)
    setPlaced(placed.slice(0, -1))
  }

  const confirmPlacement = (ready?: Model[]) => {
    if (!sel || !mode || (!ready && (!preview?.ok || preview.models.length < sel.models.length))) return
    const { uid, side } = sel
    const models = ready ?? preview!.models
    if (mode.kind === 'deploy') {
      const drop = route.kind === 'drop' || route.kind === 'surprise'
      if (drop) {
        setMode(null)
        setPreview(null)
        setSelected(null)
      }
      quietDeploy.current = uid
      void exec(g, { t: 'deploy', side, unit: uid, models, route }).then((next) => {
        if (drop && localDisplace(next)) {
          commit(next)
          displaceCont.current = closeRound
          return
        }
        return drop ? closeRound(next) : finish(next, uid)
      })
      return
    }
    // 카드 효과의 짧은 이동: 행동이 아니므로 활성화를 이어 간다
    if (mode.kind === 'move' && sel.freeMove !== undefined) {
      freeMoving.current = null
      setMode(null)
      setPreview(null)
      setLeadId(null)
      setNextRot(null)
      const pend = freePending.current
      freePending.current = null
      // 능력으로 하는 짧은 이동: 이제 비용을 치르고 (능력 명령), 고른 자리로 옮긴다 (free 이동 명령)
      if (pend) void exec(pend.before, pend.cmd).then((paid) => (paid === pend.before ? commit(paid) : exec(paid, { t: 'move', side, unit: uid, models, how: 'free' }).then((next) => afterFreeMove(next, uid))))
      else void exec(g, { t: 'move', side, unit: uid, models, how: 'free' }).then((next) => afterFreeMove(next, uid))
      return
    }
    const how = mode.kind === 'disengage' ? 'disengage' : mode.kind === 'run' ? 'run' : 'move'
    // 이동·질주·이탈 뒤 반응(오메가 망: 예비 병력으로 복귀)까지 명령 안에서
    void exec(g, { t: 'move', side, unit: uid, models, how }).then((next) => finish(next, uid))
  }

  const hold = () => {
    if (!sel) return
    const uid = sel.uid
    void exec(g, { t: 'hold', side: sel.side, unit: uid }).then((next) => finish(next, uid))
  }

  /* ───────── 화면 조각 ───────── */
  const phaseBar = (
    <div className="sim-phasebar">
      <span className="sim-round">
        {/* 튜토리얼은 한 라운드만 보여 주니 전체 라운드 수를 빼고 '몇 라운드'만 */}
        {lesson ? t(`${g.round}라운드`, `Round ${g.round}`) : t(`${g.round}/${g.config.mission.side.length}라운드`, `Round ${g.round}/${g.config.mission.side.length}`)}
      </span>
      {/* 단계: 가운데에 모은 한 줄, > 로 나눈다 (사용자 2026-12-18) */}
      <span className="sim-phase-steps">
        {(['movement', 'assault', 'combat', 'control'] as const).map((p, i) => {
          const order = ['rolloff', 'movement', 'assault', 'combat', 'control', 'vp', 'gameOver']
          const cur = order.indexOf(g.phase === 'vp' ? 'control' : g.phase)
          const idx = order.indexOf(p)
          return (
            <Fragment key={p}>
              {i > 0 && <ChevronRight className="sim-phase-sep" size={16} aria-hidden />}
              {/* 단계가 바뀌면 새 단계가 반짝인다: 켜진 칸은 라운드마다 새로 그려 애니메이션을 다시 튼다 */}
              <span key={cur === idx ? `on-${g.round}` : 'off'} className={`sim-phase ${cur === idx ? 'is-on' : cur > idx ? 'is-done' : ''}`}>
                {p !== 'control' && <PhaseBadge phase={p === 'movement' ? 'Movement' : p === 'assault' ? 'Assault' : 'Combat'} />}
                {t(PHASE_LABEL[p][0], PHASE_LABEL[p][1])}
              </span>
            </Fragment>
          )
        })}
      </span>
      <span className="sim-vp">
        <b className="sim-vp-A">{g.vp.A}</b> : <b className="sim-vp-B">{g.vp.B}</b>
      </span>
      {g.phase !== 'rolloff' && !lesson && (
        <span className="sim-supply-chip" title={t('보급품 한도: 전장에 있는 아군 유닛의 현재 인구수 합이 넘을 수 없어요 (8.3)', 'Supply limit (8.3)')}>
          {t('보급품 한도', 'Supply')} <b>{supplyLimit(g) === Infinity ? '∞' : supplyLimit(g)}</b>
        </span>
      )}
    </div>
  )
  /** 준비된 카드 자원 (10.5) */
  const resAbbr = (s: Side) => RACE_DATA.find((r) => r.race === g.config.players[s].race)?.resourceLabel.abbr ?? 'CP'
  // 상단 한 줄 왼쪽: 임무·전장 카드 보기 (로스터 버튼은 빼고 예비대·카드를 지도 위아래 줄로, 사용자 2026-12-22)
  const topLeft = (
    <>
      {g.config.mission.id && (
        <button
          type="button"
          className="sim-cardbar-side sim-roster-btn sim-scenario-btn"
          title={t('임무 카드', 'Mission card')}
          onClick={() => setScenarioOpen({ kind: 'mission', id: g.config.mission.id! })}
        >
          <MissionIcon id={g.config.mission.id} size={14} />
          <span className="sim-scenario-name">{localize(g.config.mission.name)}</span>
        </button>
      )}
      {g.config.deployment && (
        <button
          type="button"
          className="sim-cardbar-side sim-roster-btn sim-scenario-btn"
          title={t('전장 카드', 'Deployment card')}
          onClick={() => setScenarioOpen({ kind: 'battlefield', id: g.config.deployment!.id.replace(/^deploy:/, '') })}
        >
          <BattlefieldIcon id={g.config.deployment.id.replace(/^deploy:/, '')} scale={setup.scale} size={14} />
          <span className="sim-scenario-name">{localize(g.config.deployment.name)}</span>
        </button>
      )}
    </>
  )
  const detailUnit = detailCard ? g.units.find((u) => u.uid === detailCard && u.models.length > 0) : undefined
  const closeDetail = () => setDetailCard(null)
  // 색이 정해진 판이면 전장 영향권에 나/상대를 붙인다 (청색 = A, 적색 = B)
  const myColor = lockRef.current ? (lockRef.current.me === 'B' ? 'red' : 'blue') : setup.ai.A && !setup.ai.B ? 'red' : !setup.ai.A && setup.ai.B ? 'blue' : undefined
  const cardBar = (
      <>
        {scenarioIntro && !lesson && (
          <ScenarioIntroModal
            missionId={g.config.mission.id}
            battlefieldId={g.config.deployment?.id.replace(/^deploy:/, '')}
            scale={setup.scale}
            myColor={myColor}
            onClose={() => setScenarioIntro(false)}
          />
        )}
        {scenarioOpen && (
          <ScenarioDetailModal
            detail={scenarioOpen}
            scale={setup.scale}
            myColor={myColor}
            onClose={() => setScenarioOpen(null)}
          />
        )}
        {detailUnit && (
          <Modal title={localize(detailUnit.card.name)} onClose={closeDetail}>
            <UnitStateLine unit={detailUnit} game={g} color={sideColors[detailUnit.side]} />
            <SimUnitCard game={g} setup={gameSetup} uid={detailUnit.uid} />
          </Modal>
        )}
      </>
  )

  const targetable: string[] =
    sel && mode
      ? g.units
          .filter((u) => u.side !== sel.side && u.onField && alive(u))
          .filter((u) => !lesson?.targetOk || lesson.targetOk(g, sel, u))
          .filter((u) =>
            mode.kind === 'shoot'
              ? !rangedTargetProblem(g, sel, u, mode.weapon)
              : mode.kind === 'charge'
                ? !chargeProblem(g, sel, u)
                : mode.kind === 'melee'
                  ? meleeTargets(g, sel, mode.weapon).some((e) => e.uid === u.uid)
                  : false,
          )
          .map((u) => u.uid)
      : []
  /** 사격·돌격 대상을 고르는 중: 노릴 수 없는 적마다 이유. 판에서 마우스를 올리거나 누르면 그 자리에 뜬다 (사용자 2026-12-19) */
  const targetTips: Record<string, string> | null = (() => {
    if (!sel || !mode || (mode.kind !== 'shoot' && mode.kind !== 'charge') || pending || !myTurn) return null
    const out: Record<string, string> = {}
    for (const u of g.units) {
      if (u.side === sel.side || !u.onField || !alive(u) || targetable.includes(u.uid)) continue
      if (lesson?.targetOk && !lesson.targetOk(g, sel, u)) continue
      const p = mode.kind === 'shoot' ? rangedTargetProblem(g, sel, u, mode.weapon) : chargeProblem(g, sel, u)
      if (p) out[u.uid] = lang === 'en' ? p.en : p.ko
    }
    return out
  })()
  /**
   * 사격·근접 대상을 고르는 중: 노릴 수 있는 적 가운데 이 대상이라서 피해·회피·방어가 달라지는 적.
   * 판에는 대상 아래 짧은 꼬리표, 마우스를 올리거나 (터치는 처음) 누르면 이유가 뜬다 (사용자 2026-12-23: 잠복한 궤멸충에 여진탄 피해 1)
   */
  const previewInfo: { tags: { uid: string; label?: string; text: string }[]; tips: Record<string, string> } | null = (() => {
    if (!sel || !mode || (mode.kind !== 'shoot' && mode.kind !== 'melee') || pending || !myTurn) return null
    const tags: { uid: string; label?: string; text: string }[] = []
    const tips: Record<string, string> = {}
    const kind = mode.kind === 'shoot' ? 'ranged' : 'melee'
    for (const uid of targetable) {
      const tg = getUnit(g, uid)
      // 가리킨(터치는 처음 누른) 대상에만: 예상 피해와 남은 체력 한 줄 (사용자 2026-12-23 제안, 모든 대상에 늘 띄우면 지저분해서)
      const exp = expectedDamage(g, sel, tg, mode.weapon, kind)
      const hp = tg.models.length * tg.card.stat.hp - tg.damage + shieldHp(tg)
      const num = (x: number) => x.toFixed(1)
      const head = t(`예상 피해 ${num(exp)} · 남은 체력 ${hp}`, `Expected damage ${num(exp)} · HP left ${hp}`)
      const p = targetPreview(g, sel, tg, mode.weapon, kind)
      // 꼬리표: 예상 피해만 (사용자 2026-12-24: 한 발 피해·회피 여부는 뺀다. 이유는 판 아래 띠에)
      tags.push({ uid, label: t('예상 피해', 'Exp. dmg'), text: num(exp) })
      tips[uid] = [head, ...(p?.lines ?? []).map((r) => (lang === 'en' ? r.en : r.ko))].join('\n')
    }
    return targetable.length ? { tags, tips } : null
  })()
  /**
   * 공세 단계에 유닛을 고르기만 한 상태: 사거리 안인데 쏠 수 없는 적마다 무기별 이유.
   * 사격 버튼이 꺼져 대상 고르기에 들어갈 수 없을 때도 왜 못 쏘는지 적 위에서 본다 (사용자 2026-12-19)
   */
  const idleShotTips: Record<string, string> | null = (() => {
    if (targetTips || !sel || mode || pending || !myTurn || g.phase !== 'assault' || !sel.onField || sel.side !== g.turn || sel.activated || isBurrowed(sel)) return null
    const ws = weaponsFor(sel, 'Assault').filter((w) => w.stat.rng !== 'E' && weaponUsable(sel, w))
    if (!ws.length) return null
    const out: Record<string, string> = {}
    for (const u of g.units) {
      if (u.side === sel.side || !u.onField || !alive(u)) continue
      const lines: string[] = []
      for (const w of ws) {
        if (modelsInRange(sel, u, effectiveWeapon(g, sel, u, w).weapon) === 0) continue
        const p = rangedTargetProblem(g, sel, u, w)
        if (p) lines.push(`${ws.length > 1 ? `${localize(w.name)}: ` : ''}${lang === 'en' ? p.en : p.ko}`)
      }
      if (lines.length) out[u.uid] = t(`${localize(sel.card.name)} 사격 불가: `, `${localize(sel.card.name)} can't shoot: `) + lines.join(' / ')
    }
    return Object.keys(out).length ? out : null
  })()
  const boardTipsOn = !!(previewInfo ?? targetTips ?? idleShotTips)
  /** 돌격 대상 고르는 중: 대상마다 필요 눈 (8.7.7). 판에는 돌격 거리를 늘리는 능력(케리건 도약 등)을 생각해 13+까지 */
  const chargeReach: Map<string, ChargeOdds> | null =
    sel && !pending && mode?.kind === 'charge'
      ? new Map(
          g.units
            .filter((u) => u.side !== sel.side && u.onField && alive(u) && !chargeRuleProblem(g, sel, u))
            .map((u) => [u.uid, chargeOdds(g, sel, u, CHARGE_SHOW_MAX)] as const)
            .filter(([, o]) => o.face <= CHARGE_SHOW_MAX),
        )
      : null
  /** 지금 돌격할 수 있는 대상만 (눈 6 이하) */
  const chargeInfo = chargeReach ? new Map([...chargeReach].filter(([uid]) => targetable.includes(uid))) : null
  /**
   * 다중 대상 돌격 (8.7.7 1단계): 서로 붙어 있어 대표 모형 하나가 둘 모두의 1″ 안에 들 수 있는 적 둘.
   * 지금 돌격할 수 있는 대상끼리만, 필요한 눈과 함께
   */
  const chargePairs: { ids: [string, string]; odds: ChargeOdds }[] = (() => {
    if (!chargeInfo || !sel || chargeInfo.size < 2) return []
    const ids = [...chargeInfo.keys()]
    const reach = 2 + 2 * Math.max(sel.base.a, sel.base.b) + 0.05
    const out: { ids: [string, string]; odds: ChargeOdds }[] = []
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const a = getUnit(g, ids[i])
        const b = getUnit(g, ids[j])
        if (unitDist(a, b) > reach || chargeProblem(g, sel, [a, b])) continue
        // 더 가까운 쪽을 첫 대상으로
        const pair: [string, string] = chargeInfo.get(a.uid)!.need <= chargeInfo.get(b.uid)!.need ? [a.uid, b.uid] : [b.uid, a.uid]
        out.push({ ids: pair, odds: chargeOdds(g, sel, [getUnit(g, pair[0]), getUnit(g, pair[1])]) })
      }
    return out.sort((x, y) => x.odds.need - y.odds.need)
  })()
  const oddsTone = (o: ChargeOdds): 'good' | 'mid' | 'hard' | 'far' => (o.face > 6 ? 'far' : o.p >= 0.66 ? 'good' : o.p >= 0.34 ? 'mid' : 'hard')
  const faceText = (o: ChargeOdds) => `${Math.max(1, o.face)}+`
  /** 돌격 선언에 반응을 묻는 중: 누가 누구에게, 몇 이상이면 닿는지 판에 화살표로 */
  const askTrig = !pending ? (prompt?.trig ?? (lessonAuto?.ask && !cardOpen ? lessonAuto.ask.trig : null)) : null
  const declared = askTrig?.kind === 'chargeDeclared' ? declaredChargeOdds(g, askTrig) : null
  const declaredTags =
    declared && askTrig?.kind === 'chargeDeclared'
      ? { from: askTrig.unit, tags: [{ uid: askTrig.target, tone: oddsTone(declared), text: declared.face > 6 ? '✕' : faceText(declared), route: declared.route, endRot: declared.endRot }] }
      : null
  /** 지금 고른 무기가 템플릿 무기면 그 종류 (8.7.6) */
  const templateKind = sel && !pending && (mode?.kind === 'shoot' || mode?.kind === 'melee') ? usesTemplate(sel, mode.weapon, mode.kind === 'shoot' ? 'ranged' : 'melee') : null
  /** 가리킨 모형을 목표점으로 놓았을 때의 템플릿 (실제 공격과 같은 계산, 주사위는 버린다) */
  /** 가리킨 모형은 같은 유닛·같은 무기를 고른 동안만 유효 */
  const aimKey = sel && (mode?.kind === 'shoot' || mode?.kind === 'melee') ? `${sel.uid}|${mode.kind}|${mode.weapon.id}` : ''
  const aim = templateKind && aimRaw?.key === aimKey && targetable.includes(aimRaw.uid) ? aimRaw : null
  const aimPreview = (() => {
    if (!aim || !sel || !mode || (mode.kind !== 'shoot' && mode.kind !== 'melee')) return null
    const r = rollAttack(g, sel.uid, aim.uid, mode.weapon, mode.kind === 'shoot' ? 'ranged' : 'melee', () => 0, { aim: aim.mid })
    return { target: aim.uid, template: r.template ?? null }
  })()
  /** 화염 템플릿 놓는 중 (같은 유닛·같은 무기를 고른 동안만) */
  const FLAME_SKEW_STEP = 0.25
  const flamePlan = templateKind === 'FT' && flamePlanRaw?.key === aimKey && targetable.includes(flamePlanRaw.target) ? flamePlanRaw : null
  const flameKind: 'ranged' | 'melee' = mode?.kind === 'melee' ? 'melee' : 'ranged'
  const flamers = flamePlan && sel && mode && (mode.kind === 'shoot' || mode.kind === 'melee') ? flamerModels(g, sel, getUnit(g, flamePlan.target), mode.weapon, flameKind) : []
  /** 놓은 템플릿 + (마우스) 가리킨 모형 쪽으로 지금 모형 템플릿을 옮겨 본 것 */
  const flamePicks = (() => {
    if (!flamePlan || !sel) return []
    const act = flamePlan.active === null ? undefined : sel.models.find((m) => m.id === flamePlan.active)
    if (!aimRaw || aimRaw.uid !== flamePlan.target || aimRaw.key !== aimKey || !act || !mode || (mode.kind !== 'shoot' && mode.kind !== 'melee')) return flamePlan.picks
    if (!flamerAims(g, sel, act, getUnit(g, flamePlan.target), mode.weapon, flameKind).includes(aimRaw.mid)) return flamePlan.picks
    const rest = flamePlan.picks.filter((p) => p.from !== act.id)
    return [...rest.slice(Math.max(0, rest.length - flamerLimit(sel, flameKind) + 1)), { from: act.id, aim: aimRaw.mid }]
  })()
  const flamePreview = (() => {
    if (!flamePlan || !sel || !mode || (mode.kind !== 'shoot' && mode.kind !== 'melee')) return null
    const r = rollAttack(g, sel.uid, flamePlan.target, mode.weapon, flameKind, () => 0, { flames: flamePicks })
    const plain = rollAttack(g, sel.uid, flamePlan.target, mode.weapon, flameKind, () => 0, { flames: [] })
    return { roll: r, dice: r.hitDice.length, plainDice: plain.hitDice.length, covered: r.template?.covered ?? 0, spill: r.template?.spill.reduce((n, x) => n + x.n, 0) ?? 0 }
  })()
  /** 템플릿 무기 대상 고르기 안내: 가리킨 모형이 있으면 덮이는 수까지 */
  const templateHint = (): { ko: string; en: string } => {
    if (flamePlan && flamePreview && sel) {
      const k = flamerLimit(sel, flameKind)
      const n = flamePicks.length
      const what = n
        ? { ko: `화염 템플릿 ${n}/${k}개가 대상 모형 ${flamePreview.covered}기를 덮어요${flamePreview.spill ? ` · 다른 유닛 ${flamePreview.spill}기는 전이(점선 고리)` : ''}. 공격 주사위 ${flamePreview.dice}개 (템플릿 없이 ${flamePreview.plainDice}개).`, en: `${n}/${k} Flamer Template(s) cover ${flamePreview.covered} target models${flamePreview.spill ? ` · ${flamePreview.spill} other models take Spillover` : ''}. ${flamePreview.dice} attack dice (${flamePreview.plainDice} without).` }
        : { ko: `템플릿을 놓지 않았어요 (최대 ${k}개). 공격 주사위 ${flamePreview.plainDice}개.`, en: `No template placed (up to ${k}). ${flamePreview.plainDice} attack dice.` }
      const bad = flameBad !== null ? { ko: '방금 누른 모형은 사거리·시야 안에 대상 모형이 없어 템플릿을 못 놓아요. ', en: 'The model you tapped has no target model in range and sight. ' } : { ko: '', en: '' }
      return {
        ko: `${bad.ko}${what.ko} 쏠 내 모형을 누르면 그 모형이 쏘고, 대상 모형을 누르면 주황 점선 고리 모형이 그 모형을 향해요. 템플릿은 늘 대상 모형 중심을 향하고, '방향 조금 틀기'로 좁은 끝을 베이스 가장자리 따라 옮길 수 있어요.`,
        en: `${bad.en}${what.en} Tap one of your models to fire from it; tap a target model to aim the ringed model's template at it. Templates always point at a target model's centre; 'Turn a little' slides the narrow end along the base edge.`,
      }
    }
    // 손가락이 주 입력이면 터치 안내, 아니면 마우스 안내
    const how = window.matchMedia?.('(pointer: coarse)').matches
      ? { ko: '목표점으로 삼을 적 모형을 한 번 눌러 템플릿을 미리 보고, 같은 모형을 한 번 더 누르면 공격해요.', en: 'Tap an enemy model to preview the template, tap the same model again to attack.' }
      : { ko: '적 모형 위에 마우스를 올리면 템플릿 자리를 미리 보여 줘요. 누르면 그 모형을 목표점으로 공격해요.', en: 'Hover an enemy model to preview the template, click to attack with it as the aim point.' }
    if (aimBad && !aimPreview) return { ko: `${aimBad.ko} 테두리가 있는 모형만 고를 수 있어요. ${how.ko}`, en: `${aimBad.en} Only outlined models can be picked. ${how.en}` }
    if (!aimPreview) return how
    const tp = aimPreview.template
    if (!tp)
      return {
        ko: `이 모형 쪽으로는 템플릿이 타수보다 많이 덮지 못해 보통 사격으로 굴려요. ${how.ko}`,
        en: `Toward this model the template covers no more than normal attacks, so it rolls normally. ${how.en}`,
      }
    const spill = tp.spill.reduce((n, x) => n + x.n, 0)
    return {
      ko: `대상 모형 ${tp.covered}기를 덮어요${spill ? ` · 다른 유닛 ${spill}기는 전이(점선 고리)` : ''}. ${how.ko}`,
      en: `Covers ${tp.covered} target models${spill ? ` · ${spill} other models take Spillover (dashed rings)` : ''}. ${how.en}`,
    }
  }
  /** 템플릿 목표점이 될 수 있는 모형인가 (사거리·시야 안, 8.7.3/8.7.6) */
  const aimProblem = (uid: string, mid: number) => {
    if (!sel || !mode || (mode.kind !== 'shoot' && mode.kind !== 'melee')) return null
    const u = getUnit(g, uid)
    // 실제 공격과 같은 무기(사거리 수정치 반영)로 판정
    return templateAimProblem(g, sel, u, effectiveWeapon(g, sel, u, mode.weapon).weapon, mode.kind === 'shoot' ? 'ranged' : 'melee', mid)
  }
  const aimOk = (uid: string, mid: number) => !aimProblem(uid, mid)
  /** 판에서 테두리 없이 흐리게 보일 적 모형: 지형에 가려 안 보이는 모형, 폭발 템플릿이면 목표점이 될 수 없는 모형(사거리·시야 밖)까지 */
  const aimUnseen = (() => {
    const base = !pending && sel && mode?.kind === 'shoot' && !mode.weapon.stat.keyword.some((k) => k.name === 'INDIRECT FIRE') ? unseenModels(g, sel, mode.weapon) : undefined
    if (templateKind !== 'BT') return base
    const out: Record<string, number[]> = { ...(base ?? {}) }
    for (const uid of targetable) {
      const ids = getUnit(g, uid).models.filter((m) => !aimOk(uid, m.id)).map((m) => m.id)
      if (ids.length) out[uid] = [...new Set([...(out[uid] ?? []), ...ids])]
    }
    return out
  })()
  /** 가리킨(누른) 모형이 목표점이 될 수 없는 이유 */
  const aimBad = templateKind === 'BT' && aimBadRaw?.key === aimKey && targetable.includes(aimBadRaw.uid) ? aimProblem(aimBadRaw.uid, aimBadRaw.mid) : null
  /** 마우스가 가리키는 대상 모형 (베이스 위) */
  const aimFromPoint = (p: { x: number; y: number } | null) => {
    let next: { uid: string; mid: number; key: string } | null = null
    let bad: { uid: string; mid: number; key: string } | null = null
    if (p && templateKind) {
      let best = Infinity
      for (const uid of targetable) {
        const u = getUnit(g, uid)
        for (const m of u.models) {
          const d = Math.hypot(m.x - p.x, m.y - p.y) - u.r
          if (d <= 0.15 && d < best) {
            best = d
            if (aimOk(uid, m.id)) {
              next = { uid, mid: m.id, key: aimKey }
              bad = null
            } else {
              next = null
              bad = { uid, mid: m.id, key: aimKey }
            }
          }
        }
      }
    }
    setAim((a) => (a?.uid === next?.uid && a?.mid === next?.mid && a?.key === next?.key ? a : next))
    setAimBad((a) => (a?.uid === bad?.uid && a?.mid === bad?.mid && a?.key === bad?.key ? a : bad))
  }

  /** 능력 선택지에서 가리킨 대상 유닛 (판에서 그 유닛만 밝게 테두리) */
  const shownTargets = pending ? [] : (hoverTarget ?? targetPick?.opts.map((o) => o.target!) ?? []).filter((uid) => g.units.some((u) => u.uid === uid && u.onField && alive(u)))
  const inspUnit = detailUid ? g.units.find((u) => u.uid === detailUid && alive(u)) : undefined
  const highlight: BoardHighlight = chargeFix
    ? chargeFix.pick !== null && chargeFix.pick > 0
      ? { kind: 'cohesion', lead: chargeFix.models[0], base: getUnit(g, chargeFix.q.unit).base, dist: cohesionOf(getUnit(g, chargeFix.q.unit)), label: `${t('대형', 'Coherency')} ${cohesionOf(getUnit(g, chargeFix.q.unit))}″` }
      : chargeSpots.length
        ? { kind: 'spots', pts: chargeSpots, r: 0.13 }
        : null
    : displacing
    ? { kind: 'cohesion', lead: displacing.unit.models[0], base: displacing.unit.base, dist: TOKEN_R * 2, label: t('베이스 접촉', 'Base contact') }
    : relicDrop
    ? { kind: 'cohesion', lead: { id: -1, x: relicDrop.near.x, y: relicDrop.near.y }, base: { a: relicDrop.r, b: relicDrop.r }, dist: 2, label: t(`마커 ${relicDrop.n} · 2″ 안`, `Marker ${relicDrop.n} · within 2″`) }
    : sel && placeKind && preview?.models.length && sel.models.length > 1
      ? { kind: 'cohesion', lead: preview.models[0], base: sel.base, dist: cohesionOf(sel), label: `${t('대형', 'Coherency')} ${cohesionOf(sel)}″` }
      : sel && mode?.kind === 'place' && mode.staged && mode.lift != null && mode.lift > 0 && !pending
      ? { kind: 'cohesion', lead: mode.staged[0], base: sel.base, dist: cohesionOf(sel), label: `${t('대형', 'Coherency')} ${cohesionOf(sel)}″` }
      : sel && mode?.kind === 'place' && !pending
      ? // 배치(X): 대표 모형 중심이 X″ 안 → 베이스 가장자리가 닿는 곳까지 테두리
        { kind: 'move', unit: sel, radius: mode.range + Math.max(sel.base.a, sel.base.b) }
      : sel && mode?.kind === 'summon' && mode.pick.zone && !pending
      ? // 점막 확산 등: 놓을 수 있는 영역을 점막 위에 밝게 (점막 위라고 다 되는 게 아니다)
        { kind: 'zone' as const, zone: mode.pick.zone(pickG), pad: mode.pick.token?.r ?? 0.5 }
      : sel && mode?.kind === 'summon' && mode.pick.near && !pending
      ? // 소환 자리 (홀로그램 분신 등): 놓을 베이스가 통째로 들어가는 영역 (기준 베이스 가장자리에서 within″ + 놓을 베이스 지름)
        (() => {
          const near = mode.pick.near!
          const card = mode.pick.cardId ? cardById(mode.pick.cardId) : undefined
          const b = card ? baseOf(card) : { a: mode.pick.token?.r ?? 0.5, b: mode.pick.token?.r ?? 0.5 }
          const units = near.units
            .map((uid) => g.units.find((x) => x.uid === uid))
            .filter((u): u is Unit => !!u?.onField)
            .map((u) => (near.models ? { ...u, models: u.models.filter((m) => near.models!.includes(m.id)) } : u))
          return units.length ? { kind: 'near' as const, units, pad: near.within + (near.wholly ? 0 : 2 * Math.max(b.a, b.b)), label: localize(nearLabel({ ...near, wholly: false })) } : null
        })()
      : sel && mode?.kind === 'deploy'
      ? gateUnit
        ? // 원은 베이스 앞쪽 가장자리가 닿는 곳 (아군 베이스에 붙은 뒤 속도만큼)
          { kind: 'move', unit: gateUnit, radius: Math.max(gateUnit.base.a, gateUnit.base.b) + (surprise ? SURPRISE_RANGE : reinforce ? REINFORCE_RANGE : 2 * Math.max(sel.base.a, sel.base.b) + speedOf(sel, g)) }
        : route.kind === 'flank'
          ? { kind: 'deploy', side: sel.side, depth: speedOf(sel, g), segs: freeEdges(g, route.edge), label: t(`이 가장자리에서 ${speedOf(sel, g)}″`, `${speedOf(sel, g)}″ from this edge`) }
          : route.kind === 'drop'
          ? null
          : { kind: 'deploy', side: sel.side, depth: route.kind === 'ambush' ? 18 : speedOf(sel, g) }
      : sel && pickLead && !needLead
        ? // 원은 대표 모형 베이스 가장자리가 닿는 곳 (중심은 속도만큼 가고, 베이스 반지름만큼 더 나간다)
          { kind: 'move', unit: sel, radius: (mode?.kind === 'pilein' ? PILE_IN : speedOf(sel, g)) + Math.max(sel.base.a, sel.base.b) }
        : sel && mode?.kind === 'shoot' && mode.weapon.stat.rng !== 'E'
          ? // 전문가·일부 모형 무기는 그 무기를 든 모형에서만 잰다 (9.1.7)
            { kind: 'range', unit: { ...sel, models: armedModels(sel, mode.weapon, sel.models) }, range: mode.weapon.stat.rng }
          : sel && !mode && hoverTerrain
            ? { kind: 'terrain', id: hoverTerrain }
            : sel && !mode && hoverRange
              ? { kind: 'range', unit: sel, range: hoverRange }
              : sel && !mode && hoverWeapon && hoverWeapon.stat.rng !== 'E'
                ? { kind: 'range', unit: { ...sel, models: armedModels(sel, hoverWeapon, sel.models) }, range: hoverWeapon.stat.rng }
                : null

  /**
   * 고르기 포커스 (사용자 요청 2026-12-18): 여러 대상 중 하나를 고르거나 범위 안 자리를 고를 때
   * 고를 수 있는 곳(대상 유닛들 + 고르는 유닛, 범위 원)을 판에서 크게 비춘다. 장면 포커스(주사위·상대 이동)가 우선
   */
  const pickFocus: BoardFocus | null = (() => {
    if (pending || running) return null
    if (displacing) return { key: `pick:displace:${displacing.d.i}`, pts: aroundPts([displacing.unit.models[0]], Math.max(displacing.unit.base.a, displacing.unit.base.b) + TOKEN_R * 2 + 1) }
    if (relicDrop) return { key: `pick:relic:${relicDrop.n}`, pts: aroundPts([relicDrop.near], relicDrop.r + 2) }
    if (!myTurn || !sel || !mode || chargeFix) return null
    const own = unitPts(g, [sel.uid])
    const r0 = Math.max(sel.base.a, sel.base.b)
    switch (mode.kind) {
      case 'charge': {
        // 돌격: 지금 고를 수 있는 대상에 더해, 돌격 거리 보너스가 있어야 닿는 적(7+ 이상)도 함께 비춘다 (고르지는 못함)
        const near = chargeReach ? [...chargeReach.keys()] : targetable
        return near.length ? { key: `pick:${sel.uid}:charge`, pts: [...own, ...unitPts(g, near)] } : null
      }
      case 'shoot':
      case 'melee':
        return targetable.length ? { key: `pick:${sel.uid}:${mode.kind}:${'weapon' in mode ? mode.weapon.id : ''}`, pts: [...own, ...unitPts(g, targetable)] } : null
      case 'place':
        return { key: `pick:${sel.uid}:place`, pts: aroundPts(own.slice(0, 1), mode.range + r0) }
      case 'respawn':
        return { key: `pick:${sel.uid}:respawn`, pts: aroundPts(own, r0 * 3) }
      case 'summon': {
        const near = mode.pick.near
        return near ? { key: `pick:${sel.uid}:summon`, pts: aroundPts(unitPts(g, near.units), near.within + 0.5) } : null
      }
      default:
        return null
    }
  })()

  /**
   * 유닛에 마우스를 올리면 그 유닛의 모든 사거리·범위 (사용자 2026-12-22). 터치는 올릴 수 없으니 정보를 연 유닛.
   * 자리·대상을 고르는 중에는 그 표시와 겹치지 않게 그리지 않는다
   */
  const rangesFor = (u: Unit): BoardThreat[] => {
    const out: { range: number; label: string; models: Model[] }[] = []
      const add = (range: number, label: string, models = u.models) => {
        const same = out.find((x) => x.range === range && x.models.length === models.length)
        if (same) {
          if (!same.label.split(' · ').includes(label)) same.label += ` · ${label}`
        } else out.push({ range, label, models })
      }
      for (const w of weaponsFor(u, 'Assault')) if (w.stat.rng !== 'E') add(maxRange(w), localize(w.name), armedModels(u, w, u.models))
      for (const a of u.card.abilities) {
        if (a.kind !== 'rule') continue
        const r = abilityRange(a)
        if (r) add(r, localize(a.name))
      }
      for (const r of u.card.ranges ?? []) if (!out.some((x) => x.range === r.inch)) add(r.inch, t('범위', 'Range'))
      return out
        .filter((x) => x.models.length > 0)
        .sort((a, b) => a.range - b.range)
        .map((x) => ({ unit: { ...u, models: x.models }, range: x.range, label: x.label }))
  }
  const quietBoard = !!pending || !!mode || !!placeKind || !!targetPick || !!casualty || !!chargeFix || !!relicDrop || !!displacing || !!flamePlan
  const rangeUid = quietBoard ? null : (hoverUnit ?? (noHover ? detailUid : null))
  const rangeUnit = rangeUid ? g.units.find((u) => u.uid === rangeUid && u.onField && alive(u)) : undefined
  const unitRanges = rangeUnit ? rangesFor(rangeUnit) : null

  /** 이동·질주·이탈·전개 중: 고스트(마우스 자리, 없으면 놓은 대표 모형)를 칠 수 있는 적 무기마다 사거리 테두리 */
  const ghostLead = placeKind && !pending ? (hoverGhost && !(preview?.models.length) ? hoverGhost.m : preview?.models[0]) : undefined
  const threats: BoardThreat[] = (() => {
    if (!sel || !myTurn || !ghostLead) return []
    const ghost: Unit = { ...sel, onField: true, models: [{ ...ghostLead, id: sel.models[0].id }] }
    const g2 = { ...g, units: g.units.map((u) => (u.uid === sel.uid ? ghost : u)) }
    const out: BoardThreat[] = []
    for (const u of g2.units) {
      if (u.side === sel.side || !u.onField || !alive(u)) continue
      for (const w of weaponsFor(u, 'Assault')) {
        if (w.stat.rng === 'E' || rangedTargetProblem(g2, u, ghost, w)) continue
        out.push({ unit: u, range: maxRange(effectiveWeapon(g2, u, ghost, w).weapon), label: localize(w.name) })
      }
    }
    return out
  })()

  /**
   * 놓을 수 없는 곳 (사용자 제보 2026-12-27: '적 10″ 밖' 배치에서 밝은 띠만 보여 어디가 되는지 몰랐다).
   * 잠복 기습·옆 경계(차원 관문 등)·신속 증원 전개, 적 X″ 밖에 놓는 소환·표지(수정탑, 드롭십 표지 등)에서
   * 적 모형 베이스 둘레 X″를 빨갛게 덮는다. 판정(checkDeploy의 deployClear, pickProblem의 awayFrom)과 같은 거리
   */
  const keepOut: BoardKeepOut | null = (() => {
    if (!sel || !myTurn || pending) return null
    const d = placeKind === 'deploy' ? clear : mode?.kind === 'summon' && !mode.pick.long ? (mode.pick.awayFrom ?? 1) : undefined
    // 1″는 교전 범위와 같아 늘 보이는 규칙이라 따로 칠하지 않는다
    if (d === undefined || d < 2) return null
    const units = g.units.filter((u) => u.side !== sel.side && u.onField && alive(u) && u.models.length)
    return units.length ? { units, pad: d, label: t(`적 ${d}″ 안: 못 놓음`, `Within ${d}″ of enemies: not allowed`) } : null
  })()

  /**
   * 위험 범위 (사용자 2026-12-19): 이동·배치·돌격을 고르는 동안 화염 벽·경계 사격·파괴 드론 범위를 미리 그린다.
   * 고스트(마우스 자리, 없으면 놓은 자리)가 걸리면 그 범위를 강조하고 고스트 위에 경고를 띄운다
   */
  const hazards: BoardHazard[] = (() => {
    if (!sel || !myTurn || pending || !(placeKind || mode?.kind === 'place' || mode?.kind === 'charge')) return []
    const list = hazardsFor(g, sel)
    if (!list.length) return []
    const placed = preview?.models ?? []
    const lead = mode?.kind === 'place' ? hoverGhost?.m : ghostLead
    const models = placed.length >= sel.models.length ? placed : lead ? [{ ...lead, id: sel.models[0].id }] : []
    const from = placeKind === 'deploy' || !sel.onField ? undefined : sel.models[0]
    const toward = models[0] ?? sel.models[0]
    return list.map((h) => ({ h, hit: models.length > 0 && hazardHit(g, sel, h, models, from), toward }))
  })()
  const hazardWarn = (() => {
    const hit = hazards.filter((x) => x.hit)
    const at = mode?.kind === 'place' ? hoverGhost?.m : ghostLead
    if (!hit.length || !at || !sel) return null
    return { x: at.x, y: at.y, r: sel.r, text: hit.map((x) => `⚠ ${localize(x.h.name)}: ${localize(x.h.effect)}`).join(' · ') }
  })()

  /** 옮길 자리가 점령 범위(3″)에 드는 마커 / 지금은 들어 있는데 벗어나는 마커 (사용자 2026-12-22: 마커 안으로 들어가는 이동인지 강조) */
  const markerReach = (() => {
    if (!sel || !placeKind || pending) return null
    const models = preview?.models.length ? preview.models : hoverGhost && mode?.kind !== 'summon' ? [hoverGhost.m] : []
    if (!models.length) return null
    const inside = markersInReach(g, sel, models)
    const out = sel.onField ? markersInReach(g, sel, sel.models).filter((n) => !inside.includes(n)) : []
    if (!inside.length && !out.length) return null
    const list = (ns: number[]) => ns.map((n) => t(`마커 ${n}`, `marker ${n}`)).join(', ')
    return [inside.length ? t(`이 자리면 ${list(inside)} 점령 범위 안이에요.`, `Here it is within control range of ${list(inside)}.`) : '', out.length ? t(`${list(out)} 점령 범위에서 벗어나요.`, `It leaves control range of ${list(out)}.`) : '']
      .filter(Boolean)
      .join(' ')
  })()

  /** 돌격 자리 조정 중이면 고친 자리를 판에 보여 준다 */
  // 기준점만 고르는 능력(염동력 밀치기): 마우스 자리로 옮긴 방벽을 판에 미리 보여 준다
  const freePreview = (() => {
    if (!hoverAt || !sel || mode?.kind !== 'summon' || !mode.pick.free || pending) return null
    const at = snapPick(pickG, sel.side, mode.pick, hoverAt)
    return at ? mode.pick.apply(pickG, at) : null
  })()
  /** 사상자 고르기: 고른 모형은 판에서 빼고 보여 준다. 지금 뺄 수 있는 모형만 밝게 */
  const casualtyView = casualty
    ? (() => {
        const t0 = getUnit(casualty.q.game, casualty.q.roll.target)
        const can = casualty.gone.length < casualty.q.roll.removed ? casualtyOptions(casualty.q.game, casualty.q.roll, casualty.gone) : []
        return {
          game: updateUnit(casualty.q.game, t0.uid, { models: t0.models.filter((m) => !casualty.gone.includes(m.id)) }),
          idle: { [t0.uid]: t0.models.filter((m) => !can.includes(m.id)).map((m) => m.id) },
        }
      })()
    : null
  const fixGame = casualtyView ? casualtyView.game : chargeFix ? placeUnit(g, chargeFix.q.unit, chargeFix.models) : (freePreview ?? pickG)
  const fixUnit = chargeFix ? getUnit(fixGame, chargeFix.q.unit) : null
  const boardPreview: BoardPreview | null = fixUnit
    ? chargeFix?.bad
      ? { unit: fixUnit, models: [], ok: false, bad: chargeFix.bad }
      : null
    : sel && mode?.kind === 'respawn' && !pending
      ? { unit: sel, models: respawnModels(mode).slice(sel.models.length), ok: true }
      : sel && mode?.kind === 'place' && mode.staged && !pending
        ? { unit: sel, models: mode.staged, ok: true, lifted: mode.lift != null ? mode.staged[mode.lift]?.id : undefined }
      : sel && mode?.kind === 'summon' && mode.staged && !pending
        ? { unit: summonGhost(sel, mode.pick), models: [{ id: -2, x: mode.staged.x, y: mode.staged.y, rot: facingOf(sel.side) }], ok: true }
      : sel && preview
        ? { unit: sel, models: preview.models, ok: true, bad: preview.bad, lifted: (dragKey !== null && dragKey >= 0 ? dragKey : regrab) === null ? undefined : preview.models[(dragKey !== null && dragKey >= 0 ? dragKey : regrab)!]?.id }
        : null

  // 활성화 중 무르기: 이번 활성화에 주사위·반응 전까지 한 선택이 있으면 '무르기'를 붙인다
  const actionButtons = () => {
    const list = actionButtons0()
    if (!list || !sel || mode || !isLocal(sel.side) || !canUndo(sel.uid, g)) return list
    return [
      ...list,
      <Choice key="undo" label={t('무르기', 'Undo')} sub={t('방금 한 선택을 취소해요 (주사위·반응 전까지)', 'Take back the last choice (until dice or reactions)')} disabled={gating} onClick={undoStep} />,
    ]
  }
  const actionButtons0 = () => {
    if (!sel || !myTurn || sel.side !== turnSide || sel.activated || !eligibleUnits(g, turnSide).some((e) => e.uid === sel.uid)) return null
    const engaged = isEngaged(g, sel)
    const isOn = (m: Mode | 'hold') =>
      !!mode && m !== 'hold' && mode.kind === m.kind && (!('weapon' in m) || ('weapon' in mode && mode.weapon === m.weapon)) && (!('route' in m) || JSON.stringify(m.route) === JSON.stringify('route' in mode ? mode.route : undefined))
    // 특수 작전 장갑 등 '다른 행동을 할 때까지 은신': 위치 사수도 행동이라 은신이 풀린다 (커뮤니티 제보 2026-12-26: 위치 사수 뒤 은신이 풀려 버그로 앎)
    const unhide = sel && hasStatus(sel, 'HIDDEN') && sel.flags?.includes('hiddenUntilAction') ? t('이 행동을 하면 은신이 풀려요', 'This action ends HIDDEN') : undefined
    const btn = (label: string, m: Mode | 'hold', disabled0 = false, why0?: string, sub?: string, onHover?: (on: boolean) => void) => {
      // 튜토리얼: 정해진 행동만 누를 수 있게
      const blocked = !disabled0 && lessonBlock(m === 'hold' ? 'hold' : (m.kind as LessonAction))
      const disabled = disabled0 || !!blocked
      const why = blocked || why0
      return (
      <Choice
        key={label}
        label={label}
        sub={disabled && why ? why : sub}
        on={isOn(m)}
        disabled={disabled}
        title={why}
        onHover={onHover}
        onClick={() => {
          setPreview(null)
          setNextRot(null)
          setLeadId(null)
          if (m === 'hold') hold()
          else setMode(m)
        }}
      />
      )
    }
    const rangeOf = (w: WeaponProfile) => (w.stat.rng === 'E' ? '' : t(`사거리 ${w.stat.rng}″`, `Range ${w.stat.rng}″`))
    const siege = hasStatus(sel, 'SIEGE MODE')
    const burrowed = isBurrowed(sel)
    const burrowWhy = t('잠복 중에는 이동·질주·이탈·위치 사수만 해요.', 'While BURROWED: only Move, Run, Disengage and Hold.')
    const siegeWhy = t('공성 모드에서는 이동·이탈·질주·돌격을 못 해요.', 'No Move/Disengage/Run/Charge in Siege Mode.')
    const still = immobile(sel)
    const stillWhy = t('속도가 없는 구조물이라 움직일 수 없어요.', 'A structure with no Speed cannot move.')
    // 사람이 자리를 고르는 능력 (토큰·소환)은 대상별로 나누지 않고 하나로
    const pickedOnce = new Set<string>()
    const abilityOpts = (lesson && !lesson.abilities ? [] : activeOptions(g, sel.uid, afterAct === sel.uid).filter((o) => !lesson?.abilities || lesson.abilities.includes(`${sel.card.id}:${o.ability.id}`)))
      // 역병처럼 비용(BM 1~3)마다 효과가 다르면 비용별로 하나씩
      .filter((o) => {
        const key = `${o.ability.id}:${(o as { cost1?: number }).cost1 ?? ''}`
        return !o.pick || isAi(sel.side) || (!pickedOnce.has(key) && !!pickedOnce.add(key))
      })
      // 자리를 고르는 능력은 대상이 없다 (대상별로 묶지 않는다). 역병처럼 비용마다 다르면 그 차이를 적는다
      // 사용자 2026-12-20: '자리 고르기'만으로는 무슨 능력인지 몰라서, 효과 한 줄(does)을 보인다. 자리 조건은 고를 때 안내에 나온다
      .map((o) => (o.pick && !isAi(sel.side) ? { ...o, target: undefined, summary: o.pick.does ?? (o.pick.hint ? { ko: `판에서 자리 고르기 · ${o.pick.hint.ko}`, en: `Pick the spot · ${o.pick.hint.en}` } : { ko: '놓을 자리를 판에서 직접 골라요', en: 'Pick the spot on the board' }) } : o))
    const abilityChoice = (o: ActiveOption) => (
      <Choice
        key={o.id}
        tone="ability"
        ability={o.ability}
        label={localize(o.ability.name)}
        sub={touchArmed === o.id ? <>{localize(o.summary)} · <b>{t('한 번 더 누르면 사용', 'Tap again to use')}</b></> : localize(o.summary)}
        cost={cardCost(o.card ? o.sourceName : undefined, o.cost, resAbbr(sel.side))}
        costNote={o.costNote ? localize(o.costNote) : undefined}
        onHover={(on) => {
          setHoverRange(on ? abilityRange(o.ability, o) : null)
          if (o.target) setHoverTarget(on ? [o.target] : null)
        }}
        on={!!o.target && touchArmed === o.id}
        disabled={gating}
        onClick={(touch) => {
          // 터치: 대상이 있는 능력은 첫 탭에 대상을 판에서 보여 주고, 한 번 더 누르면 쓴다
          if (touch && o.target && touchArmed !== o.id) {
            setTouchArmed(o.id)
            setHoverTarget([o.target])
            return
          }
          fireOption(o)
        }}
      />
    )
    /** 대상만 다른 같은 능력: 효과 글의 대상 이름을 '대상'으로 바꿔 한 줄로 */
    const groupSummary = (o: ActiveOption) => {
      const name = o.target ? getUnit(g, o.target).card.name : null
      if (!name) return localize(o.summary)
      const PART: Record<string, string> = { 을: '을', 를: '을', 이: '이', 가: '이', 은: '은', 는: '은' }
      return localize({
        ko: o.summary.ko.replace(new RegExp(`${name.ko}(을|를|이|가|은|는)?`), (_m, p?: string) => `대상${p ? PART[p] : ''}`),
        en: o.summary.en.replace(name.en, 'the target'),
      })
    }
    const groupChoice = (key: string, gr: ActiveOption[]) => {
      // 대상마다 비용이 다르면 (코비드 반응로: 가장 가까운 적만 -1) 가장 싼 대상의 비용·안내를 보이고, 대상 목록에 대상별 비용을 적는다
      const o = gr.reduce((a, b) => (b.cost < a.cost ? b : a))
      const mixedCost = gr.some((x) => x.cost !== o.cost)
      const open = targetPick?.key === key
      return (
        <Choice
          key={`grp:${key}`}
          tone="ability"
          ability={o.ability}
          label={localize(o.ability.name)}
          sub={
            <>
              {groupSummary(o)}
              {!open && (
                <>
                  <br />
                  <b>{t(`대상 ${gr.length}개 중 하나를 골라요`, `Pick one of ${gr.length} targets`)}</b>
                </>
              )}
            </>
          }
          cost={cardCost(o.card ? o.sourceName : undefined, o.cost, resAbbr(sel.side))}
          costNote={o.costNote ? localize(o.costNote) : undefined}
          onHover={(on) => {
            setHoverRange(on ? abilityRange(o.ability, o) : null)
            if (!open) setHoverTarget(on ? gr.map((x) => x.target!) : null)
          }}
          on={open}
          disabled={gating}
          onClick={() => {
            setHoverTarget(null)
            setTouchArmed(null)
            setTargetPick(open ? null : { key, opts: gr })
          }}
        >
          {open && (
            <div className="sim-target-list">
              {gr.map((x) => {
                const u = getUnit(g, x.target!)
                return (
                  <button
                    key={x.id}
                    type="button"
                    className="sim-target-pick"
                    disabled={gating}
                    onPointerEnter={(e) => e.pointerType === 'mouse' && setHoverTarget([u.uid])}
                    onPointerLeave={(e) => e.pointerType === 'mouse' && setHoverTarget(null)}
                    onClick={() => fireOption(x)}
                  >
                    <b>{localize(u.card.name)}</b> {t(`${u.models.length}기`, `×${u.models.length}`)} · {Math.round(unitDist(sel, u))}″
                    {x.targetNote && <> · {localize(x.targetNote)}</>}
                    {mixedCost && <> · {x.cost} {resAbbr(sel.side)}{x.cost < Math.max(...gr.map((y) => y.cost)) && <> ({t('비용 1 감소', 'cost −1')})</>}</>}
                  </button>
                )
              })}
            </div>
          )}
        </Choice>
      )
    }
    /** 같은 카드의 같은 능력이 대상만 다르면 하나로 묶는다 (사용자 요청 2026-12-19) */
    const abilityList = (opts: ActiveOption[]) => {
      const groups = new Map<string, ActiveOption[]>()
      for (const o of opts) {
        const key = o.target ? `${o.ability.id}|${o.card ?? ''}` : o.id
        groups.set(key, [...(groups.get(key) ?? []), o])
      }
      return [...groups].map(([key, gr]) => (gr.length > 1 ? groupChoice(key, gr) : abilityChoice(gr[0])))
    }
    const abilityBtns = abilityList(abilityOpts)
    const blockedBtns = afterAct === sel.uid || lesson ? [] : blockedActives(g, sel.uid)
      // 다른 단계에 쓰는 능력은 아예 보이지 않는다 (사용자 요청)
      .filter((b) => b.why !== 'phase')
      .map((b) => (
      <Choice
        key={`blocked:${b.ability.id}`}
        tone="ability"
        ability={b.ability}
        label={localize(b.ability.name)}
        sub={
          b.why === 'usedGame'
            ? t('게임당 1회: 이미 썼어요', 'Once per Game: already used')
            : b.why === 'used'
            ? t('이번 라운드에 이미 썼어요', 'Already used this round')
            : b.why === 'cost'
              ? t('자원이 모자라요', 'Not enough resources')
              : b.why === 'noCharge'
                ? t('이번에는 돌격할 수 없어요', 'This unit cannot Charge now')
                : t('지금은 조건이 맞지 않아요', 'Conditions not met now')
        }
        cost={b.cost ? `${b.cost} ${resAbbr(sel.side)}` : t('무료', 'Free')}
        onHover={(on) => setHoverRange(on ? abilityRange(b.ability) : null)}
        disabled
        onClick={() => {}}
      />
    ))
    // 행동(이동·전개·사격 등)을 고른 뒤 진행하는 동안에는 능력 목록을 숨긴다 (행동만 보이게)
    // 단, 공격·돌격에 거는 능력 (오늘 딱 걸렸어!, 전투 자극제, 대사 촉진 등)은 대상을 고르는 동안에도 남긴다
    const forMode = (id: string) =>
      !!mode &&
      ((mode.kind === 'shoot' && (RANGED_ONLY.has(id) || ATTACK_ONLY.has(id))) ||
        (mode.kind === 'melee' && ATTACK_ONLY.has(id)) ||
        (mode.kind === 'charge' && CHARGE_ONLY.has(id)))
    // 능력을 골라 진행하는 동안 (자리 고르기·재생성 자리·대상 고르기)에는 그 능력이 끝날 때까지
    // 이동·위치 사수 같은 다른 행동과 능력을 숨기고, 취소만 남긴다 (사용자 2026-12-18)
    const cancelAbility = (
      <Choice
        key="cancel-ability"
        label={t('취소', 'Cancel')}
        sub={t('이 능력을 쓰지 않고 돌아가요', 'Go back without using this ability')}
        disabled={gating}
        onClick={() => {
          if (mode?.kind === 'summon' || mode?.kind === 'respawn') setActing(mode.wasActing ?? null)
          setMode(null)
          setTargetPick(null)
          setPreview(null)
          setHoverAt(null)
          setHoverTarget(null)
        }}
      />
    )
    // 긴 토큰: 놓기 전에 먼저 돌린다 (터치에는 Q·E가 없다)
    if (mode?.kind === 'summon' && longPicking)
      return [
        ...([-1, 1] as const).map((sgn) => (
          <Choice
            key={`long-turn${sgn}`}
            label={sgn < 0 ? t('↺ 15° 돌리기', '↺ Turn 15°') : t('15° 돌리기 ↻', 'Turn 15° ↻')}
            sub={t(`지금 ${wallDeg(longRot ?? 0)}° · 돌린 뒤 놓을 자리를 누르세요`, `Now ${wallDeg(longRot ?? 0)}° · then tap where it goes`)}
            disabled={gating}
            onClick={() => setLongRot((longRot ?? 0) + (sgn * Math.PI) / 12)}
          />
        )),
        cancelAbility,
      ]
    // 구조물: 자리를 잡은 뒤 '이 자리에 설치'를 눌러야 놓인다. 다른 곳을 누르면 자리를 옮긴다
    if (mode?.kind === 'summon' && structurePick(mode.pick)) {
      const staged = mode.staged
      const nm = localize(cardById(mode.pick.cardId ?? '')?.name ?? { ko: '구조물', en: 'structure' })
      return [
        <Choice
          key="structure-confirm"
          label={t('이 자리에 설치', 'Set it here')}
          sub={staged ? t(`${nm} · 다른 곳을 누르면 자리를 옮겨요`, `${nm} · tap elsewhere to move it`) : t(`먼저 ${nm}을 놓을 자리를 누르세요`, `First tap where the ${nm} goes`)}
          disabled={gating || !staged}
          onClick={() => staged && placeSummon(mode, staged)}
        />,
        cancelAbility,
      ]
    }
    if (mode?.kind === 'summon') return [cancelAbility]
    if (flamePlan && flamePreview && mode && (mode.kind === 'shoot' || mode.kind === 'melee')) {
      const weapon = mode.weapon
      const kind = flameKind
      const tgt = getUnit(g, flamePlan.target)
      const actPick = flamePlan.picks.find((p) => p.from === flamePlan.active)
      const goDice = rollAttack(g, sel.uid, tgt.uid, weapon, kind, () => 0, { flames: flamePlan.picks }).hitDice.length
      // 템플릿을 쓸지는 선택 (불 필요하신가요?: "~할 수 있습니다"): 쓰기·안 쓰기를 늘 둘 다 보여 준다
      const abilityId = kind === 'melee' ? 'Need A Light?' : 'Fire it Up'
      const abilityName = [...sel.card.abilities, ...sel.card.upgrades.map((x) => x.ability)].find((a) => a.id === abilityId)?.name
      const useAs = abilityName ? `${localize(abilityName)} · ` : ''
      const anyPicks = flamePlan.picks.length ? null : autoFlames(g, sel, tgt, weapon, kind, undefined, undefined, true)
      const anyDice = anyPicks?.length ? rollAttack(g, sel.uid, tgt.uid, weapon, kind, () => 0, { flames: anyPicks }).hitDice.length : 0
      const attackWith = (flames: FlamePick[]) => {
        if (!sel) return
        setMode(null)
        void startAttack(g, sel.uid, tgt.uid, weapon, kind, undefined, flames)
      }
      return [
        ...(flamePlan.picks.length
          ? [
              <Choice
                key="flame-go"
                label={t(`화염 템플릿 ${flamePlan.picks.length}개로 공격`, `Attack with ${flamePlan.picks.length} Flamer Template(s)`)}
                sub={`${useAs}→ ${localize(tgt.card.name)} · ${t(`공격 주사위 ${goDice}개`, `${goDice} attack dice`)}`}
                disabled={gating}
                onClick={() => attackWith(flamePlan.picks)}
              />,
            ]
          : anyPicks?.length
            ? [
                <Choice
                  key="flame-use"
                  label={t('화염 템플릿 쓰기', 'Use Flamer Template')}
                  sub={`${useAs}${t(`가장 많이 덮는 자리에 놓아요 · 공격 주사위 ${anyDice}개`, `Placed where it covers most · ${anyDice} attack dice`)}`}
                  disabled={gating}
                  onClick={() => setFlamePlan({ ...flamePlan, picks: anyPicks, active: anyPicks[0].from })}
                />,
              ]
            : []),
        <Choice
          key="flame-none"
          label={t('템플릿 없이 공격', 'Attack without templates')}
          sub={`${t('타수대로 굴려요', 'Roll normal RoA')} → ${localize(tgt.card.name)} · ${t(`공격 주사위 ${flamePreview.plainDice}개`, `${flamePreview.plainDice} attack dice`)}`}
          disabled={gating}
          onClick={() => attackWith([])}
        />,
        // 방향 틀기: 좁은 끝을 베이스 가장자리 따라 옮겨 축을 조금 돌린다 (축은 늘 목표점을 지난다, 8.7.6 1단계)
        ...(actPick
          ? ([-1, 1] as const).map((sgn) => {
              const skew = Math.max(-1, Math.min(1, Math.round(((actPick.skew ?? 0) + sgn * FLAME_SKEW_STEP) * 100) / 100))
              const same = skew === (actPick.skew ?? 0)
              const picks = flamePlan.picks.map((p) => (p === actPick ? { from: p.from, aim: p.aim, ...(skew ? { skew } : {}) } : p))
              const dice = same ? goDice : rollAttack(g, sel.uid, tgt.uid, weapon, kind, () => 0, { flames: picks }).hitDice.length
              return (
                <Choice
                  key={`flame-turn${sgn}`}
                  label={sgn < 0 ? t('↺ 방향 조금 틀기', '↺ Turn a little') : t('방향 조금 틀기 ↻', 'Turn a little ↻')}
                  sub={same ? t('더는 못 틀어요 (베이스 끝까지 옮김)', 'Already at the base edge limit') : t(`목표점은 그대로 · 공격 주사위 ${dice}개`, `Same aim point · ${dice} attack dice`)}
                  disabled={gating || same}
                  onClick={() => setFlamePlan({ ...flamePlan, picks })}
                />
              )
            })
          : []),
        ...(actPick
          ? [
              <Choice
                key="flame-off"
                label={t('이 모형은 템플릿 빼기', 'Remove this model’s template')}
                sub={t('주황 점선 고리 모형은 타수대로 굴려요', 'The ringed model rolls its RoA instead')}
                disabled={gating}
                onClick={() => setFlamePlan({ ...flamePlan, picks: flamePlan.picks.filter((p) => p !== actPick) })}
              />,
            ]
          : []),
        <Choice key="flame-back" label={t('다른 대상 고르기', 'Pick another target')} sub={t('놓은 템플릿을 거둬요', 'Clears the templates')} disabled={gating} onClick={() => setFlamePlan(null)} />,
      ]
    }
    if (targetPick) return [groupChoice(targetPick.key, targetPick.opts), cancelAbility]
    const withAbilities = (list: React.ReactNode[]) =>
      mode ? [...abilityList(abilityOpts.filter((o) => forMode(o.ability.id))), ...list] : [...abilityBtns, ...list, ...blockedBtns]
    // 행동과 행동 뒤 능력을 다 마쳤다: 끝내기만 (무를 수 있어서 기다리는 중)
    if (endWait === sel.uid) return [<Choice key="end" label={t('활성화 끝내기', 'End activation')} disabled={gating} onClick={() => finish(g, sel.uid, true, true)} />]
    // 행동을 마친 뒤: 능력과 '활성화 끝내기'만 (한 활성화에 행동은 하나, 8.2). 이동 단계도 마찬가지
    if (afterAct === sel.uid) {
      return [
        ...abilityBtns,
        <Choice key="end" label={t('활성화 끝내기', 'End activation')} sub={t('행동 뒤 능력은 쓰지 않음', 'No ability after the action')} disabled={gating} onClick={() => finish(g, sel.uid, true, true)} />,
      ]
    }
    if (g.phase === 'movement') {
      // 개인 수송선으로 돌아온 유닛은 바로 전개만 한다 (다른 능력 없이)
      if (!sel.onField) {
        // 전개 뒤에 쓸 능력·카드: 예비 병력에서는 못 쓰니 미리 알려 준다 (10.2, FAQ deployment-7, 제보 2026-12-24)
        const later = sel.flags?.includes('transport') || lesson ? [] : afterDeployActives(g, sel.uid)
        const endsWhy = t('전개하면 활성화가 바로 끝나요: 전개 뒤 능력·카드 못 씀 (FAQ)', 'Ends the activation at once: no abilities or cards after (FAQ)')
        // 능력마다 한 칸: 설명 한 줄 아래에 '전개한 뒤에 쓸 수 있어요' (사용자 2026-12-24)
        const short = (txt: string) => (txt.length > 60 ? `${txt.slice(0, 58).trimEnd()}…` : txt)
        const laterHint = later.map((x) => (
          <Choice
            key={`after-deploy:${x.card?.en ?? ''}:${x.ability.id}`}
            tone="ability"
            ability={x.ability}
            label={localize(x.ability.name)}
            sub={
              <>
                {short(localize(x.ability.rule))}
                <br />
                <b>{t('전개한 뒤에 쓸 수 있어요', 'Usable after deploying')}</b>
              </>
            }
            cost={cardCost(x.card, x.cost, resAbbr(sel.side))}
            onHover={(on) => setHoverRange(on ? abilityRange(x.ability) : null)}
            disabled
            onClick={() => {}}
          />
        ))
        return (sel.flags?.includes('transport') ? (list: React.ReactNode[]) => list : withAbilities)([...deployRoutes(g, sel).map((r) =>
          r.kind === 'edge'
            ? btn(t('전개', 'Deploy'), { kind: 'deploy', route: r })
            : r.kind === 'ambush'
              ? btn(t('전개: 잠복 기습 (18″)', 'Deploy: Burrow Ambush (18″)'), { kind: 'deploy', route: r })
              : r.kind === 'flank'
                ? (() => {
                    const via = r.card ? g.cards?.[sel.side].find((c) => c.key === r.card)?.card.name : undefined
                    const side = localize(edgeName(r.edge))
                    return btn(
                      via ? t(`전개: ${side} 경계 (${localize(via)} 소모)`, `Deploy: ${side} edge (exhausts ${localize(via)})`) : t(`전개: ${side} 경계 (내부 탑재 기술 모듈)`, `Deploy: ${side} edge (Internal Tech Module)`),
                      { kind: 'deploy', route: r },
                    )
                  })()
                : r.kind === 'drop'
                  ? null
                  : r.kind === 'reinforce'
                  ? btn(t(`전개: 신속 증원 (${localize(getUnit(g, r.via).card.name)}에서 ${REINFORCE_RANGE}″)`, `Deploy: Rapid Reinforcements (${REINFORCE_RANGE}″ from ${localize(getUnit(g, r.via).card.name)})`), { kind: 'deploy', route: r }, false, undefined, later.length ? endsWhy : undefined)
                  : btn(t(`전개: ${localize(getUnit(g, r.via).card.name)}에서`, `Deploy: from ${localize(getUnit(g, r.via).card.name)}`), { kind: 'deploy', route: r }, false, undefined, later.length && deployEndsActivation(g, r) ? endsWhy : undefined),
        ), ...laterHint])
      }
      return withAbilities(
        engaged
          ? [btn(t('이탈', 'Disengage'), { kind: 'disengage' }, siege || still, still ? stillWhy : siege ? siegeWhy : undefined, unhide), btn(t('위치 사수', 'Hold'), 'hold', false, undefined, unhide)]
          : [btn(t('이동', 'Move'), { kind: 'move' }, siege || still, still ? stillWhy : siege ? siegeWhy : undefined, unhide), btn(t('위치 사수', 'Hold'), 'hold', false, undefined, unhide)],
      )
    }
    if (sidearm?.uid === sel.uid) {
      const rest = remainingWeapons(g, sel, sidearm.used)
      return [
        ...rest.map((w) => {
          const any = g.phase === 'combat' ? meleeTargets(g, sel, w).length > 0 : g.units.some((u) => u.side !== sel.side && !rangedTargetProblem(g, sel, u, w))
          // 근접전에서 같은 무기가 다시 나오면: 여러 적과 교전 중이라 아직 치지 않은 모형이 다른 적을 친다 (8.8.1 4단계)
          const rest = g.phase === 'combat' && sidearm.used.includes(w.id)
          return btn(
            g.phase === 'combat' ? t(`근접 공격: ${localize(w.name)}`, `Fight: ${localize(w.name)}`) : t(`사격: ${localize(w.name)}`, `Shoot: ${localize(w.name)}`),
            g.phase === 'combat' ? { kind: 'melee', weapon: w } : { kind: 'shoot', weapon: w },
            !any,
            t('대상이 없어요', 'No target'),
            rest ? t('남은 모형으로 다른 적 (8.8.1)', 'Remaining models, other enemy (8.8.1)') : t('보조 무기', 'Sidearm'),
          )
        }),
        <Choice
          key="end"
          label={t('활성화 끝내기', 'End activation')}
          onClick={() => {
            setSidearm(null)
            finish(g, sel.uid, false, true)
          }}
        />,
      ]
    }
    // 돌격 대상 고르는 중: 대상마다 필요 거리와 주사위 (가까운 순)
    const chargeTargetBtns = chargeInfo
      ? [...chargeInfo]
        .sort((a, b) => a[1].need - b[1].need)
        .map(([uid, o]) => {
          const target = getUnit(g, uid)
          const bonus = o.bonus ? ` + ${o.bonus}` : ''
          const dice = o.dice === 2 ? t('2D6 중 높은 값', 'higher of 2D6') : 'D6'
          return (
            <Choice
              key={`ct-${uid}`}
              label={`→ ${localize(target.card.name)} ${target.models.length}`}
              cost={faceText(o)}
              sub={
                o.face <= 1
                  ? t(`속도 ${o.speed}${bonus}만으로 닿아요`, `Speed ${o.speed}${bonus} alone reaches`)
                  : t(`속도 ${o.speed}${bonus} + ${dice}에서 ${o.face} 이상`, `Speed ${o.speed}${bonus} + ${dice}: ${o.face}+`)
              }
              disabled={gating}
              onClick={() => onTapUnit(uid)}
            />
          )
        })
      : []
    // 번개 돌진: 첫 돌격 뒤 두 번째 돌격을 선언한 유닛은 돌격만 하거나 그만둔다 (사격·질주 등 다른 행동은 할 수 없다)
    if (g.phase === 'assault' && acting === sel.uid && pendingDash(g, sel.uid).length) {
      return [
        ...chargeTargetBtns,
        <Choice
          key="dash-skip"
          label={t('두 번째 돌격 안 하기', 'Skip the second Charge')}
          sub={t('번개 돌진을 쓰지 않고 활성화를 마쳐요', 'End the activation without the second Charge')}
          disabled={gating}
          onClick={() => {
            dashSkip.current = sel.uid
            setMode(null)
            finish(g, sel.uid)
          }}
        />,
      ]
    }
    if (g.phase === 'assault') {
      const shots = weaponsFor(sel, 'Assault').map((w) => {
        const any = g.units.some((u) => u.side !== sel.side && !rangedTargetProblem(g, sel, u, w))
        return btn(t(`사격: ${localize(w.name)}`, `Shoot: ${localize(w.name)}`), { kind: 'shoot', weapon: w }, !any || burrowed, burrowed ? burrowWhy : idleShotTips ? t('사거리 안 적은 있지만 못 쏴요. 적을 누르면(마우스를 올리면) 이유가 보여요', 'Enemies in range can’t be targeted. Tap (or hover) one to see why') : t('사거리·시야 안에 대상이 없어요', 'No target in range and sight'), rangeOf(w), (on) => setHoverWeapon(on ? w : null))
      })
      const decoy = sel.card.abilities.some((a) => a.id === 'Decoy')
      const canCharge = !siege && !burrowed && !decoy && g.units.some((u) => u.side !== sel.side && !chargeProblem(g, sel, u))
      return withAbilities([
        ...shots,
        btn(t('돌격', 'Charge'), { kind: 'charge' }, !canCharge, still ? stillWhy : siege ? siegeWhy : burrowed ? burrowWhy : decoy ? t('분신: 돌격 행동을 할 수 없어요', 'Decoy: cannot perform a Charge Action') : t('돌격할 수 있는 적이 없어요', 'No enemy to charge'), t('속도 + 6″ 안의 적', 'enemy within Speed + 6″')),
        ...chargeTargetBtns,
        // 함께 돌격: 붙어 있는 적 둘에게 한 번에 (대표 모형이 둘 모두의 1″ 안에 닿아야 해요)
        ...chargePairs.map(({ ids, odds: o }) => {
          const [a, b] = ids.map((id) => getUnit(g, id))
          const bonus = o.bonus ? ` + ${o.bonus}` : ''
          const dice = o.dice === 2 ? t('2D6 중 높은 값', 'higher of 2D6') : 'D6'
          return (
            <Choice
              key={`ct2-${ids.join('+')}`}
              label={`→ ${localize(a.card.name)} ${a.models.length} + ${localize(b.card.name)} ${b.models.length}`}
              cost={faceText(o)}
              sub={
                (o.face <= 1 ? t(`속도 ${o.speed}${bonus}만으로 닿아요`, `Speed ${o.speed}${bonus} alone reaches`) : t(`속도 ${o.speed}${bonus} + ${dice}에서 ${o.face} 이상`, `Speed ${o.speed}${bonus} + ${dice}: ${o.face}+`)) +
                t(' · 함께 돌격 (둘 다 1″ 안)', ' · Multi-charge (within 1″ of both)')
              }
              disabled={gating}
              onClick={() => {
                if (!sel) return
                setAim(null)
                setMode(null)
                void startCharge(g, sel.uid, ids[0], ids)
              }}
            />
          )
        }),
        btn(t('질주', 'Run'), { kind: 'run' }, engaged || siege || still, still ? stillWhy : siege ? siegeWhy : undefined, unhide),
        btn(t('위치 사수', 'Hold'), 'hold', false, undefined, unhide),
        // 임무 행동 (수확, 파괴 공작): 일반 행동 대신
        ...(lesson ? [] : missionActions(g, sel)).map((a) => (
          <Choice
            key={a.id}
            tone="mission"
            label={a.title ? localize(a.title) : t('임무 행동', 'Mission action')}
            sub={localize(a.label)}
            disabled={gating}
            onHover={a.terrain ? (on) => setHoverTerrain(on ? a.terrain! : null) : undefined}
            onClick={() => {
              setHoverTerrain(null)
              const uid = sel.uid
              void exec(g, { t: 'mission', side: sel.side, unit: uid, action: a.id }).then((next) => finish(next, uid))
            }}
          />
        )),
      ])
    }
    if (g.phase === 'combat') {
      const canPile = pileDone !== sel.uid && sel.models.some((m) => pileInMovable(g, sel, m))
      const meleeAll = sel.card.abilities.filter((a): a is WeaponProfile => a.kind === 'weapon' && a.phase === 'Combat')
      return withAbilities([
        btn(
          pileDone === sel.uid ? t('대열 정비 끝', 'Piled in') : t('대열 정비 (선택)', 'Pile in (optional)'),
          { kind: 'pilein' },
          !canPile,
          pileDone === sel.uid ? undefined : hasStatus(sel, 'SIEGE MODE') ? t('공성 모드에서는 대열 정비를 할 수 없어요.', 'A unit in Siege Mode cannot pile in.') : t('모든 모형이 적과 베이스가 닿아 있어 움직일 모형이 없어요.', 'Every model is in base contact, so none can move.'),
        ),
        // 공성 모드처럼 지금 못 쓰는 근접 무기도 보여 주되 막아 두고 이유를 적는다. 쓸 무기가 없으면 '공격하지 않기'로 넘어간다
        ...meleeAll.map((w) => {
          const off = !weaponUsable(sel, w)
          const why = off
            ? siege
              ? t('공성 모드라 근접 공격을 못 해요.', 'Cannot fight in Siege Mode.')
              : t('공성 모드일 때만 쓰는 무기예요.', 'Usable only in Siege Mode.')
            : burrowed
              ? t('잠복 중에는 근접 공격을 못 해요. 대열 정비를 하면 잠복이 풀려요.', 'BURROWED units cannot fight. Pile in to unburrow first.')
              : undefined
          return btn(t(`근접 공격: ${localize(w.name)}`, `Fight: ${localize(w.name)}`), { kind: 'melee', weapon: w }, off || burrowed, why)
        }),
        ...(burrowed && weaponsFor(sel, 'Combat').length ? [btn(t('공격하지 않기', 'Do not attack'), 'hold')] : []),
        ...(!weaponsFor(sel, 'Combat').length ? [btn(t('위치 사수', 'Hold'), 'hold')] : []),
      ])
    }
    return null
  }

  const modeHelp = (): { ko: string; en: string; ref: string } | null => {
    if (sel && sidearm?.uid === sel.uid && !mode && g.phase === 'combat' && sidearm.used.some((id) => remainingWeapons(g, sel, sidearm.used).some((w) => w.id === id)))
      return {
        ko: '여러 적과 교전 중이라, 아직 치지 않은 모형이 다른 적을 칠 수 있어요. 상성 주사위·정밀은 첫 공격에 썼어요.',
        en: 'Engaged with several enemies: models that have not attacked yet may fight another enemy. The Surge Die and PRECISION went to the first attack.',
        ref: '8.8.1',
      }
    if (sel && sidearm?.uid === sel.uid && !mode)
      return {
        ko: '보조 무기는 다른 무기와 따로 한 번 더 쓸 수 있어요. 쏠 무기를 고르거나 활성화를 끝내세요.',
        en: 'A SIDEARM can be used on top of the other weapon. Pick it or end the activation.',
        ref: '11',
      }
    if (!sel || !mode) return null
    switch (mode.kind) {
      case 'summon': {
        const name = localize(mode.pick.token?.name ?? cardById(mode.pick.cardId ?? '')?.name ?? { ko: mode.pick.cardId ?? '?', en: mode.pick.cardId ?? '?' })
        const pk = mode.pick
        const away = pk.awayFrom ?? 1
        const parts = [
          pk.step ? t(`${pk.step.n}개 중 ${pk.step.i}번째`, `${pk.step.i} of ${pk.step.n}`) : '',
          pk.near ? localize(nearLabel(pk.near)) : '',
          pk.hint ? localize(pk.hint) : '',
          pk.los && !pk.hint ? t('시야 안', 'in Line of Sight') : '',
          away >= 0 ? t(`적 모형에서 ${away}″보다 멀리`, `more than ${away}″ from enemy models`) : '',
          pk.groundOnly ? t('지면에만', 'ground level only') : '',
        ].filter(Boolean)
        if (pk.long)
          return {
            ko: `판을 누른 채 긴 변을 놓을 쪽으로 끌어 ${josa(name, '을/를')} 먼저 돌린 뒤, 놓을 자리를 누르세요 (↺·↻, PC는 Q·E로도 돌려요, 지금 ${wallDeg(longRot ?? 0)}°, 0°는 가로)${parts.length ? `: ${parts.join(', ')}` : ''}.`,
            en: `Press and drag on the board along the long side to turn the ${name} first, then tap where it goes (↺/↻ or Q/E also turn it, now ${wallDeg(longRot ?? 0)}°, 0° is horizontal)${parts.length ? `: ${parts.join(', ')}` : ''}.`,
            ref: '11',
          }
        return {
          ko: `${josa(name, '을/를')} 놓을 자리를 눌러 고르세요${parts.length ? `: ${parts.join(', ')}` : ''}.`,
          en: `Tap where to set the ${name}${parts.length ? `: ${parts.join(', ')}` : ''}.`,
          ref: '11',
        }
      }
      case 'respawn':
        return {
          ko: `재생성(${mode.x}): 남은 모형 옆을 눌러 되돌릴 자리를 고르세요 (최대 ${mode.max}기). 기존 모형과 베이스가 닿고, 적 교전 범위 밖이어야 해요.`,
          en: `RESPAWN (${mode.x}): tap next to the unit's models to set returned models (up to ${mode.max}). Each must touch an existing model and stay out of enemy Engagement Range.`,
          ref: '11',
        }
      case 'place':
        return {
          ko: `${mode.name ? `${mode.name.ko} · ` : ''}배치(${mode.range}): 대표 모형을 ${mode.range}″ 안 어디든 눌러 내려놓으세요. 경로는 상관없고, 나머지 모형은 대형 안에 놓여요.`,
          en: `${mode.name ? `${mode.name.en} · ` : ''}PLACE (${mode.range}): tap anywhere within ${mode.range}″ for the leading model. No path needed; the rest are set in Coherency.`,
          ref: '11',
        }
      case 'deploy':
        if (deployHint) return { ...deployHint, ref: '8.5.5' }
        return {
          ko: `판 아래 진입 경계 쪽 초록 띠를 눌러 대표 모형 자리를 고르세요. 대표 모형은 판 밖에서 경계에 붙어 있다가 속도 ${speedOf(sel, g)}″만큼 들어오고, 나머지는 대형 안에 놓여요.`,
          en: `Tap the green strip by your entry edge. The leading model starts off the table touching the edge and moves in up to Speed ${speedOf(sel, g)}″; the rest are set in Coherency.`,
          ref: '8.5.5',
        }
      case 'move':
      case 'run':
        if (needLead) return { ko: '먼저 이 유닛의 모형 하나를 눌러 대표 모형으로 고르세요.', en: 'First tap one of this unit’s models to make it the leading model.', ref: '8.5.3' }
        return { ko: `원 안을 눌러 대표 모형이 갈 곳을 고르세요 (${sel.freeMove !== undefined ? `카드 효과 ${sel.freeMove}″, 행동 수에 안 셈` : `속도 ${speedOf(sel, g)}″`}). 흐리게 보이는 나머지 모형은 다시 놓이니 지금 자리는 무시해도 돼요. 적 1″ 안에서는 끝낼 수 없어요.${dragOn ? ' 모형을 눌러 끌어도 옮겨져요.' : ''}`, en: `Tap inside the ring (${sel.freeMove !== undefined ? `card effect ${sel.freeMove}″, free` : `Speed ${speedOf(sel, g)}″`}). You cannot end within 1″ of an enemy.${dragOn ? ' You can also drag a model.' : ''}`, ref: mode.kind === 'run' ? '8.7.1' : '8.5.3' }
      case 'disengage':
        if (needLead) return { ko: '먼저 이 유닛의 모형 하나를 눌러 대표 모형으로 고르세요. 이탈하면 이어지는 공세 단계에 사격과 돌격을 못 해요.', en: 'First tap one of this unit’s models to make it the leading model. A unit that Disengages cannot shoot or charge in the following Assault Phase.', ref: '8.5.4' }
        return { ko: '교전 범위 밖으로 물러날 자리를 고르세요. 이탈하면 이어지는 공세 단계에 사격과 돌격을 못 해요.', en: 'Pick where to fall back. A unit that Disengages cannot shoot or charge in the following Assault Phase.', ref: '8.5.4' }
      case 'shoot':
        if (templateKind) return { ...templateHint(), ref: '8.7.6' }
        return { ko: '빨간 고리 안(사거리)에 있는 적 유닛을 누르세요. 점선 테두리 모형은 보이는 모형, 흐린 모형은 지형에 가려 안 보이는 모형이에요.', en: 'Tap an enemy unit within the red rings. Dashed outlines mark models you can see; faded models are hidden by terrain.', ref: '8.7.3' }
      case 'charge':
        return { ko: `돌격할 적 유닛을 누르세요. 속도 ${speedOf(sel, g)} + D6 안에 교전 범위(1″)까지 닿으면 성공해요. 시야는 필요 없어요.`, en: `Tap the unit to charge. Speed ${speedOf(sel, g)} + D6 must reach Engagement Range (1″). No line of sight needed.`, ref: '8.7.7' }
      case 'melee':
        if (templateKind) return { ...templateHint(), ref: '8.7.6' }
        return { ko: '교전 중인 적 유닛을 누르세요. 전투열과 지원열 모형이 공격해요.', en: 'Tap the Engaged enemy. Fighting and Supporting Rank models attack.', ref: '8.8.1' }
      case 'pilein':
        if (needLead)
          return {
            ko: '대열 정비: 주사위를 굴리기 전에 전투로 더 파고들 수 있어요. 먼저 움직일 대표 모형을 누르세요. 적과 베이스가 닿아 있는 모형은 그 자리에 고정돼서 고를 수 없어요.',
            en: 'Pile-in: before rolling, the unit may push deeper into the fight. Tap the leading model first. Models in base contact are locked in place.',
            ref: '8.8.1',
          }
        return {
          ko: `흐리게 보이는 모형은 다시 놓이니 지금 자리는 무시해도 돼요. 원 안(${PILE_IN}″)에서 교전 중인 적에게 지금보다 가까운 자리를 누르세요. 새 적 유닛과 교전할 수는 없어요. 나머지 모형은 적과 베이스 접촉 → 교전 범위 안 아군과 베이스 접촉 순으로 자동으로 다가붙고, 이미 베이스가 닿은 모형은 그대로예요.`,
          en: `Dimmed models will be set again, so ignore where they stand. Tap a spot within ${PILE_IN}″ that is closer to the enemy you are engaged with. You cannot engage a new enemy unit. The rest move in automatically (base contact with the enemy, else with a friendly model in Engagement Range); models already in base contact stay put.`,
          ref: '8.8.1',
        }
    }
  }

  const phaseHelp = (): { ko: string; en: string; ref: string } => {
    const first = sideName(g.firstPlayer)
    if (g.phase === 'movement')
      return {
        ko: `이동 단계: 번갈아 유닛 하나씩 전개·이동·위치 사수(교전 중이면 이탈). 잔여 보급품 ${sideName('A')} ${fmt(availableSupply(g, 'A'))}, ${sideName('B')} ${fmt(availableSupply(g, 'B'))}. 먼저 패스한 쪽이 공세 단계 선공 마커를 가져가요.`,
        en: `Movement: alternate one unit at a time to Deploy, Move or Hold (Disengage if Engaged). Available Supply ${sideName('A')} ${fmt(availableSupply(g, 'A'))}, ${sideName('B')} ${fmt(availableSupply(g, 'B'))}. First to pass takes the First Player Marker for Assault.`,
        ref: '8.4',
      }
    if (g.phase === 'assault')
      return {
        ko: `공세 단계 (선공: ${first}): 원거리 공격·돌격·질주·위치 사수 중 하나. 예비 병력은 행동할 수 없어요. 먼저 패스한 쪽이 전투 단계 선공 마커를 가져가요.`,
        en: `Assault (first: ${first}): Ranged Attack, Charge, Run or Hold. Reserves cannot act. First to pass takes the marker for Combat.`,
        ref: '8.6',
      }
    return {
      ko: `전투 단계 (선공: ${first}): 교전 중인 유닛은 반드시 근접 공격해요. 교전 중인 유닛이 없는 쪽만 패스해요.`,
      en: `Combat (first: ${first}): Engaged units must fight. A player passes only when no Engaged units remain.`,
      ref: '8.8',
    }
  }

  const fmt = (n: number) => (n === Infinity ? '∞' : String(n))

  /* ───────── 롤오프 ───────── */
  // 친구와 대전: 판 내내 (선공 정하기부터) 오른쪽 아래 채팅
  const netChat = netRoom && (
    <NetChat room={netRoom.id} uid={netRoom.uid} me={netRoom.me} players={netRoom.players} moveCount={() => lockRef.current?.applied ?? 0} sideName={sideName} style={themeVars} onMessages={onChatMessages} />
  )

  // 자동 대 자동이면 주사위를 굴리는 창(선공 굴림 대결·공격·돌격·라운드 굴림 대결)의 초록 버튼은 게이지가 차면 저절로 넘어간다.
  // 게이지가 곧 남은 시간: 다른 타이머가 먼저 누르지 않는다 (한 단계씩 보기면 직접 누른다). 임무·전장 소개 창이 떠 있으면 기다린다
  const autoDiceMs = setup.ai.A && setup.ai.B && aiSpeed !== 'step' && !paused && !scenarioIntro ? (aiSpeed === 'fast' ? 1200 : aiSpeed === 'slow' ? 4500 : 2500) : undefined
  if (g.phase === 'rolloff') {
    // 주사위는 명령('rollOff')이 굴려 게임에 남긴다 (g.rolled). 화면은 잠깐 굴리는 모습을 보여 준 뒤 그 값을 편다
    const roll = () => {
      setRolloff({ A: [1, 1], B: [1, 1], rolling: true })
      void exec(g, { t: 'rollOff' }).then((next) => {
        commit(next)
        window.setTimeout(() => setRolloff(next.rolled ? { A: next.rolled.A, B: next.rolled.B, rolling: false } : null), 700)
      })
    }
    const total = (s: Side) => (rolloff ? rolloff[s][0] + rolloff[s][1] : 0)
    const winner: Side | null = rolloff && !rolloff.rolling && g.rolled ? g.rolled.winner : null
    const begin = (goFirst: Side) => {
      if (!winner) return
      void exec(g, { t: 'first', side: winner, goFirst }).then(commit)
    }
    return (
      <div className="sim-app" style={themeVars}>
        <Header lang={lang} setLang={setLang} center={phaseBar} />
        {netChat}
        {cardBar}
        <div className="sim-center">
          {lessonCoach}
          {lessonCard}
          {randomPicks && (
            <section className="sim-random-reveal" aria-label={t('무작위로 정해진 것', 'Decided at random')}>
              <h3>🎲 {t('무작위로 정했어요', 'Decided at random')}</h3>
              <dl>
                {(['A', 'B'] as Side[]).map((sd) => {
                  const r = randomPicks.rosters?.[sd]
                  return (
                    r && (
                      <Fragment key={sd}>
                        <dt>{sd === 'A' ? t('청색 로스터', 'Blue roster') : t('적색 로스터', 'Red roster')}</dt>
                        <dd>
                          {localize(r.name)}
                          {r.theme && <span className="sim-random-theme">{t('테마', 'Theme')}</span>}
                          {r.faction && <small className="sim-random-faction">{localize(r.faction)}</small>}
                        </dd>
                      </Fragment>
                    )
                  )
                })}
                {randomPicks.deployment && (
                  <>
                    <dt>{t('전장 카드', 'Deployment')}</dt>
                    <dd>{localize(randomPicks.deployment)}</dd>
                  </>
                )}
                {randomPicks.mission && (
                  <>
                    <dt>{t('임무', 'Mission')}</dt>
                    <dd>{localize(randomPicks.mission)}</dd>
                  </>
                )}
                {randomPicks.theme && (
                  <>
                    <dt>{t('지형 테마', 'Terrain theme')}</dt>
                    <dd>{localize(randomPicks.theme)}</dd>
                  </>
                )}
              </dl>
            </section>
          )}
          <h2>{t('선공 마커 정하기', 'First Player Marker')}</h2>
          {!lesson && <p>
            {t(
              '굴림 대결: 두 플레이어가 주사위 2개(2D6)를 굴려 합이 높은 쪽이 이겨요. 이긴 쪽이 1라운드 선공 마커를 누구에게 줄지 정하고, 선공 마커를 가진 쪽이 이동 단계에서 먼저 활성화해요.',
              'Roll-off: each player rolls 2D6 and the higher total wins. The winner decides who gets the First Player Marker for round 1; its holder activates first in the Movement Phase.',
            )}{' '}
            <RuleRefButton num="3.2">3.2</RuleRefButton>
          </p>}
          <div className="sim-rolloff">
            {(['A', 'B'] as Side[]).map((s) => (
              <div key={s} className={`sim-rolloff-side ${winner === s ? 'is-winner' : ''}`}>
                <span className="sim-rolloff-dice">
                  {[0, 1].map((i) => (
                    <span key={i} className={`sim-die-big sim-die-${s} ${rolloff?.rolling ? 'is-rolling' : ''}`}>
                      {rolloff && !rolloff.rolling ? <DieFace value={rolloff[s][i]} /> : <span>?</span>}
                    </span>
                  ))}
                </span>
                <b>
                  {sideName(s)}
                  {rolloff && !rolloff.rolling ? ` ${total(s)}` : ''}
                </b>
              </div>
            ))}
          </div>
          {!winner ? (
            canSys() ? (
              <button type="button" className={`btn sim-primary ${autoDiceMs && !rolloff ? 'sim-auto-btn' : ''}`} onClick={roll} disabled={rolloff?.rolling}>
                {autoDiceMs && !rolloff && <AutoFill ms={autoDiceMs} onEnd={roll} />}
                {t('굴림 대결', 'Roll off')}
              </button>
            ) : (
              <NetWaitLine text={t('상대가 주사위를 굴리는 중…', 'Opponent is rolling…')} />
            )
          ) : isRemote(winner) ? (
            <NetWaitLine text={t(`${josa(sideName(winner), '이/가')} 이겼어요. 누가 먼저 움직일지 고르는 중…`, `${sideName(winner)} wins and is choosing who goes first…`)} />
          ) : isAi(winner) ? (
            <>
              <p>{t(`${josa(sideName(winner), '이/가')} 이겨 먼저 움직이기로 했어요.`, `${sideName(winner)} wins and goes first.`)}</p>
              <button type="button" className={`btn sim-primary ${autoDiceMs ? 'sim-auto-btn' : ''}`} onClick={() => begin(winner)}>
                {autoDiceMs && <AutoFill ms={autoDiceMs} onEnd={() => begin(winner)} />}
                {t('이동 단계 시작', 'Start Movement Phase')}
              </button>
            </>
          ) : (
            <>
              <p>
                {t(
                  `${sideName(winner)} 승리. 먼저 움직일지, 상대가 먼저 움직이게 할지 고르세요. 나중에 움직이면 상대 배치를 보고 대응할 수 있어요.`,
                  `${sideName(winner)} wins. Go first, or let the opponent move first and react to it.`,
                )}
              </p>
              <div className="sim-row">
                <button type="button" className="btn sim-primary" onClick={() => begin(winner)}>
                  {t(`${sideName(winner)} 먼저`, `${sideName(winner)} first`)}
                </button>
                <button type="button" className="btn" onClick={() => begin(other(winner))}>
                  {t(`${sideName(other(winner))} 먼저`, `${sideName(other(winner))} first`)}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    )
  }

  /* ───────── 득점: 점령 결정 ───────── */
  const markers = g.phase === 'control' ? resolveMarkers(g) : []
  const side = (s: Side) => <span className={`sim-side-name sim-side-${s}`}>{sideName(s)}</span>
  // 분할 정복: 4분면 현황 (control을 주면 그 점령 상태로 본다)
  const quarterView = (control?: Record<number, Side | null>) =>
    isDivide(g) ? (
      <QuarterGrid
        quarters={quarterTally(g, control)}
        sideName={sideName}
        flip={flipBoard}
        straddle={g.units.filter((u) => u.onField && alive(u) && quarterOf(g.config.board, u.models, u.r) < 0).map((u) => localize(u.card.name))}
      />
    ) : null

  /**
   * 정보를 보는 유닛 (고른 유닛과 따로): 넓은 화면은 결정 창 아래, 좁은 화면은 화면 아래에서 올라오는 낮은 창.
   * 무기 줄에 마우스를 올리면(터치는 누르면) 판에 그 무기 사거리. 카드 전문은 '자세히'
   */
  const inspWait = inspUnit && inspUnit.side === turnSide && myTurn ? waitingParent(g, inspUnit) : null
  const inspectBox =
    inspUnit && inspUnit.uid !== sel?.uid && !pending ? (
      <section
        className={`sim-inspect ${sideInfo ? '' : 'is-sheet'}`}
        aria-label={t('유닛 정보', 'Unit info')}
        ref={(el) => {
          if (!el || !sideInfo || inspShown.current === inspUnit.uid) return
          inspShown.current = inspUnit.uid
          el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        }}
      >
        <div className="sim-inspect-head">
          <span>{t('유닛 정보', 'Unit info')}</span>
          <button type="button" className="btn sim-inspect-close" aria-label={t('닫기', 'Close')} onClick={() => inspect(null)}>
            ✕
          </button>
        </div>
        {inspWait && (
          <p className="sim-inspect-wait">
            {t(`${inspWait.card.name.ko}의 활성화가 끝나면 곧바로 이어서 활성화해요. 먼저 ${josa(inspWait.card.name.ko, '을/를')} 활성화하세요.`, `Activates right after ${localize(inspWait.card.name)} finishes. Activate ${localize(inspWait.card.name)} first.`)}{' '}
            <RuleRefButton num="11">{t('11장', 'Part 11')}</RuleRefButton>
          </p>
        )}
        <UnitSummary unit={inspUnit} game={g} onMore={() => setDetailCard(inspUnit.uid)} />
      </section>
    ) : null

  let panel: React.ReactNode
  if (casualty) {
    const c = casualty
    const tu = getUnit(c.q.game, c.q.roll.target)
    const n = c.q.roll.removed
    const engaged = engagedWith(c.q.game, tu).length > 0
    panel = (
      <div className="sim-panel-body">
        <DecisionCard
          side={tu.side}
          focus
          who={sideName(tu.side)}
          title={t(`${localize(tu.card.name)} · 잃을 모형 ${c.gone.length}/${n}`, `${localize(tu.card.name)} · casualties ${c.gone.length}/${n}`)}
          hint={
            <>
              {c.gone.length < n
                ? engaged
                  ? t('밝게 보이는 모형을 눌러 빼세요. 교전 중이라 적 교전 범위 밖 모형부터, 적과 교전이 끊기지 않게 빼야 해요.', 'Tap a highlighted model to remove it. While Engaged: models outside Engagement Range first, without breaking an Engagement.')
                  : t('밝게 보이는 모형을 눌러 빼세요. 공격자가 볼 수 있는 모형만 뺄 수 있어요.', 'Tap a highlighted model to remove it. Only models Visible to the attacker can be removed.')
                : t('다 골랐어요. 확정하세요.', 'All picked. Confirm.')}{' '}
              <RuleRefButton num={engaged ? '8.7.5' : '8.7.4'}>{engaged ? '8.7.5' : '8.7.4'}</RuleRefButton>
            </>
          }
        >
          {c.gone.length >= n && (
            <Choice
              label={t('이 모형들로 확정', 'Confirm')}
              onClick={() => {
                setCasualty(null)
                c.done(c.gone)
              }}
            />
          )}
          {c.gone.length > 0 && <Choice label={t('하나 되돌리기', 'Undo one')} onClick={() => setCasualty({ ...c, gone: c.gone.slice(0, -1) })} />}
          <Choice
            label={t('자동으로 고르기', 'Pick for me')}
            sub={t('공격자에게서 먼 모형부터', 'Farthest from the attacker first')}
            onClick={() => {
              setCasualty(null)
              c.done(null)
            }}
          />
        </DecisionCard>
      </div>
    )
  } else if (chargeFix && !pending) {
    const f = chargeFix
    const cu = getUnit(fixGame, f.q.unit)
    const fighters = f.q.targets ? meleeAttackers(fixGame, cu) : meleeAttackers(fixGame, cu, getUnit(fixGame, f.q.target))
    const changed = f.models.some((m, i) => { const a = getUnit(f.q.game, f.q.unit).models[i]; return !a || Math.hypot(a.x - m.x, a.y - m.y) > 1e-6 })
    panel = (
      <div className="sim-panel-body">
        <DecisionCard
          side={cu.side}
          focus
          who={sideName(cu.side)}
          title={t('돌격 성공: 모형 자리를 고칠 수 있어요', 'Charge connected: adjust your models')}
          hint={
            <>
              {f.pick === null
                ? t('초록 점 아무 곳을 누르면 대표 모형이 대상 옆을 돌아 그 자리로 가요 (마커 쪽으로 붙기). 다른 모형은 누른 뒤 놓을 자리를 누르세요.', 'Tap any green dot to send the leading model around the target to that spot (e.g. toward a marker). For other models, tap one, then tap where it goes.')
                : f.pick === 0
                  ? t(`대표 모형: 돌격 거리 ${f.q.distance}″ 안, 대상 교전 범위 안의 자리로 옮겨요 (닿을 수 있으면 베이스 접촉). 나머지는 다시 자동으로 붙어요.`, `Leading model: moves to a legal spot within ${f.q.distance}″ and 1″ of the target (base contact if possible). The rest re-close automatically.`)
                  : t(`대표 모형의 대형 ${cohesionOf(cu)}″ 안, 돌격 대상이 아닌 적의 1″ 밖에 놓아요. 적 모형 쪽을 누르면 베이스가 닿게 붙어요.`, `Within ${cohesionOf(cu)}″ of the leading model, not within 1″ of non-target enemies. Tap toward an enemy to get base contact.`)}{' '}
              <RuleRefButton num="8.7.7">8.7.7</RuleRefButton>
              <br />
              {f.q.aim && !changed && (
                <>
                  {t(`마커 ${f.q.aim.join('·')} 경합하도록 옆으로 돌아 붙었어요.`, `Went around to contest marker ${f.q.aim.join(', ')}.`)}
                  <br />
                </>
              )}
              {t(`근접 공격 모형 ${fighters}/${cu.models.length}`, `Models that can fight: ${fighters}/${cu.models.length}`)}
              {f.reason && <span className="sim-bad"> {f.reason}</span>}
            </>
          }
        >
          <Choice label={t('이 자리로 확정', 'Confirm positions')} sub={changed ? t('고친 자리로', 'Use the adjusted spots') : t('자동으로 놓은 자리 그대로', 'Keep the automatic spots')} onClick={() => endChargeFix(changed ? f.models : null)} />
          {f.pick !== null && <Choice label={t('다른 모형 고르기', 'Pick another model')} sub={t('고른 모형을 그대로 두고 고르기를 풀어요', 'Leave this model and unselect it')} onClick={() => setChargeFix({ ...f, pick: null, reason: undefined, bad: undefined })} />}
          {f.q.aim && <NearestCharge f={f} onPick={(models) => setChargeFix({ ...f, models, pick: null, reason: undefined, bad: undefined })} />}
          {changed && <Choice label={t('자동 자리로 되돌리기', 'Back to automatic spots')} onClick={() => setChargeFix({ ...f, models: getUnit(f.q.game, f.q.unit).models, pick: null, reason: undefined, bad: undefined })} />}
        </DecisionCard>
      </div>
    )
  } else if (pending?.kind === 'attack') {
    panel = (
      <AttackDice
        key={pending.id}
        game={g}
        roll={pending.roll}
        start={pending.at}
        beforeStep={async (step, r) => {
          const id = pending.id
          const nr = await pending.step(step, r)
          const cur = liveAttacks.current.get(id)
          if (nr && cur) liveAttacks.current.set(id, { ...cur, roll: nr })
          if (nr) setPending((p) => (p?.kind === 'attack' && p.id === id ? { ...p, roll: nr } : p))
          return nr
        }}
        onStep={(at) => {
          // 반응이 낸 명중 X(Y) 창이 이 창을 덮었다 끝났으면 (또는 사상자 고르기로 창이 닫혔으면) 이 공격을 이어서 다시 띄운다
          const id = pending.id
          const cur = liveAttacks.current.get(id)
          if (!cur) return
          const next = { ...cur, at }
          liveAttacks.current.set(id, next)
          setPending((p) => (p?.kind === 'attack' && p.id === id ? p : next))
        }}
        busy={gating || !!prompt}
        autoMs={autoDiceMs}
        onView={lesson ? setDiceStep : undefined}
        noSkip={!!lesson?.noSkip}
        onDone={() => {
          const cur = liveAttacks.current.get(pending.id) ?? pending
          // 덮였던 창이 다시 뜨기 전에 끝났으면 끝난 다른 창 대신 이 공격을 남긴다
          setPending((p) => (p?.kind === 'attack' && p.id !== cur.id && !liveAttacks.current.has(p.id) ? cur : p))
          cur.done(cur.roll)
        }}
      />
    )
  } else if (pending?.kind === 'charge') {
    panel = <ChargeView key={pending.id} game={g} roll={pending.roll} still={pending.asked} busy={gating || !!prompt} autoMs={autoDiceMs} onDone={() => { setPending(null); pending.done() }} />
  } else if (displacing && !pending) {
    panel = (
      <div className="sim-panel-body">
        <DecisionCard
          side={displacing.d.by}
          focus
          who={sideName(displacing.d.by)}
          title={t(`${displaceName(displacing.d.kind)} 자리를 정하세요`, `Set the ${displaceName(displacing.d.kind)}`)}
          hint={
            <>
              {t(
                `${josa(displacing.unit.card.name.ko, "이/가")} 위치 변환 토큰 위에서 멈췄어요. 대표 모형과 베이스가 닿는 자리 아무 데나 눌러 옮겨요 (누른 쪽 방향의 가장 가까운 빈자리로 당겨져요). 지금은 자동으로 고른 자리에 있어요.`,
                `${displacing.unit.card.name.en} ended on a DISPLACEMENT token. Tap anywhere around the Leading Model to set it in base contact there (it snaps to the nearest free spot that way). For now it sits on an auto-picked spot.`,
              )}
              {preview?.reason && !preview.ok && <span className="sim-bad"> {preview.reason}</span>}
            </>
          }
        >
          <Choice label={t('이 자리에 둔다', 'Keep it here')} sub={t('자동으로 고른 자리 그대로', 'Keep the auto-picked spot')} onClick={() => sendDisplace()} />
        </DecisionCard>
      </div>
    )
  } else if (relicDrop && !running) {
    panel = (
      <div className="sim-panel-body">
        <DecisionCard
          side={relicDrop.by}
          focus
          who={sideName(relicDrop.by)}
          title={t(`떨어진 마커 ${relicDrop.n}을 놓으세요`, `Place dropped Marker ${relicDrop.n}`)}
          hint={
            <>
              {t(
                '상대 유닛이 마커를 떨어뜨렸어요. 그 유닛(또는 마지막으로 제거된 모형)에서 2″ 안, 원 안에 놓아요. 반투명 마커가 놓일 자리예요 (원 밖은 원 끝으로 당겨져요). 지금은 자동으로 고른 자리에 있어요.',
                'The enemy unit dropped the marker. Place it inside the ring, within 2″ of that unit (or the last model removed). The faded marker shows where it goes (outside pulls to the ring edge). For now it sits on an auto-picked spot.',
              )}
              {preview?.reason && !preview.ok && <span className="sim-bad"> {preview.reason}</span>}
            </>
          }
        >
          <Choice label={t('이 자리에 둔다', 'Keep it here')} sub={t('자동으로 고른 자리 그대로', 'Keep the auto-picked spot')} onClick={() => { setPreview(null); void exec(g, { t: 'relicDrop', side: relicDrop.by, n: relicDrop.n }).then(commit) }} />
        </DecisionCard>
      </div>
    )
  } else if (dropStage && humanDrop(g) && isRemote(humanDrop(g)!.side)) {
    panel = (
      <div className="sim-panel-body">
        <NetWaitLine text={t('라운드 종료: 상대가 표지 옆 전개를 고르는 중…', 'End of Round: opponent is deciding on the indicator…')} />
      </div>
    )
  } else if (dropStage && humanDrop(g)) {
    const d = humanDrop(g)!
    const placing = mode?.kind === 'deploy' && mode.route?.kind === 'drop'
    panel = (
      <div className="sim-panel-body">
        <DecisionCard
          side={d.side}
          focus
          who={sideName(d.side)}
          title={placing && sel ? t(`${localize(sel.card.name)} · 표지 옆에 놓으세요`, `${localize(sel.card.name)} · place at the indicator`) : t('라운드 종료: 표지 옆에 전개할까요?', 'End of Round: deploy at the indicator?')}
          hint={
            <>
              {t('🎯 표지에 베이스가 닿게 예비 병력의 지상 유닛 하나를 전개할 수 있어요 (하지 않아도 돼요).', 'You may deploy one Ground unit from Reserves touching the 🎯 indicator.')}{' '}
              <RuleRefButton num="8.9.4">8.9.4</RuleRefButton>
            </>
          }
          footer={
            placing ? (
              <button type="button" className="btn" onClick={() => { setMode(null); setPreview(null); setSelected(null) }}>
                {t('다른 유닛 고르기', 'Choose another unit')}
              </button>
            ) : undefined
          }
        >
          {placing
            ? sel && placeKind && (
                <PlacementSteps
                  unit={sel}
                  kind={placeKind}
                  needLead={false}
                  placed={preview?.models ?? []}
                  ok={!!preview?.ok}
                  reason={preview?.reason}
                  note={preview?.models.length ? (reachNote ?? undefined) : undefined}
                  onAuto={autoRest}
                  onUndo={undoPlace}
                  onRotate={isRound(sel.base) ? undefined : rotateLast}
                  onRotateNext={isRound(sel.base) ? undefined : rotateNext}
                  cross={isCross(sel.base)}
                  nextRot={currentRot()}
                  onReset={() => setPreview(null)}
                  onConfirm={() => confirmPlacement()}
                  leadHint={deployHint}
                  clear={clear}
                  hazard={hazardWarn?.text}
                  markers={markerReach ?? undefined}
                />
              )
            : [
                ...d.units.map((uid) => {
                  const u = getUnit(g, uid)
                  return (
                    <Choice
                      key={uid}
                      label={localize(u.card.name)}
                      sub={t(`모형 ${u.models.length} · 인구수 ${currentSupply(u)}`, `${u.models.length} models · Supply ${currentSupply(u)}`)}
                      onClick={() => {
                        setPreview(null)
                        setSelected(uid)
                        setMode({ kind: 'deploy', route: { kind: 'drop', x: d.x, y: d.y } })
                      }}
                    />
                  )
                }),
                <Choice key="skip" label={t('전개하지 않음', "Don't deploy")} sub={t('표지를 치우고 다음 라운드로', 'Remove the indicator and go on')} onClick={() => void exec(g, { t: 'dropSkip', side: d.side, x: d.x, y: d.y }).then(closeRound)} />,
              ]}
        </DecisionCard>
      </div>
    )
  } else if (dropStage && humanSurprise(g) && isRemote(humanSurprise(g)!.side)) {
    panel = (
      <div className="sim-panel-body">
        <NetWaitLine text={t('라운드 종료: 상대가 까꿍!을 고르는 중…', 'End of Round: opponent is deciding on Surprise!…')} />
      </div>
    )
  } else if (dropStage && humanSurprise(g)) {
    const d = humanSurprise(g)!
    const placing = mode?.kind === 'deploy' && mode.route?.kind === 'surprise'
    panel = (
      <div className="sim-panel-body">
        <DecisionCard
          side={d.side}
          focus
          who={sideName(d.side)}
          title={placing && sel ? t(`${localize(sel.card.name)} · 홀로그램 분신 옆에 놓으세요`, `${localize(sel.card.name)} · set next to the Holo Decoy`) : t('라운드 종료: 까꿍!', 'End of Round: Surprise!')}
          hint={t(`홀로그램 분신은 라운드 종료 시 제거돼요. 그 전에 아군 노바를 분신에서 ${SURPRISE_RANGE}″ 안(대형 유지)에 놓을 수 있어요 (하지 않아도 돼요).`, `The Holo Decoy is removed at the End of the Round. Before that you may set a Friendly Nova within ${SURPRISE_RANGE}″ of it (in Coherency).`)}
          footer={
            placing ? (
              <button type="button" className="btn" onClick={() => { setMode(null); setPreview(null); setSelected(null) }}>
                {t('다시 고르기', 'Choose again')}
              </button>
            ) : undefined
          }
        >
          {placing
            ? sel && placeKind && (
                <PlacementSteps
                  unit={sel}
                  kind={placeKind}
                  needLead={false}
                  placed={preview?.models ?? []}
                  ok={!!preview?.ok}
                  reason={preview?.reason}
                  note={preview?.models.length ? (reachNote ?? undefined) : undefined}
                  onAuto={autoRest}
                  onUndo={undoPlace}
                  onRotate={isRound(sel.base) ? undefined : rotateLast}
                  onRotateNext={isRound(sel.base) ? undefined : rotateNext}
                  cross={isCross(sel.base)}
                  nextRot={currentRot()}
                  onReset={() => setPreview(null)}
                  onConfirm={() => confirmPlacement()}
                  leadHint={deployHint}
                  clear={clear}
                  hazard={hazardWarn?.text}
                  markers={markerReach ?? undefined}
                />
              )
            : [
                ...d.units.map((uid) => {
                  const u = getUnit(g, uid)
                  return (
                    <Choice
                      key={uid}
                      label={t(`${localize(u.card.name)} 놓기`, `Set ${localize(u.card.name)}`)}
                      sub={u.onField ? (isEngaged(g, u) ? t('전장에서 교전 중 → 분신 옆으로', 'Engaged on the field → next to the decoy') : t('전장에서 분신 옆으로 옮겨 놓기', 'Move from the field next to the decoy')) : t('예비 병력에서 분신 옆으로', 'From Reserves next to the decoy')}
                      onClick={() => {
                        setPreview(null)
                        setSelected(uid)
                        setMode({ kind: 'deploy', route: { kind: 'surprise', via: d.decoy } })
                      }}
                    />
                  )
                }),
                <Choice key="skip" label={t('놓지 않음', "Don't set")} sub={t('분신만 사라지고 다음 라운드로', 'Only the decoy is removed')} onClick={() => void exec(g, { t: 'surpriseSkip', side: d.side, decoy: d.decoy }).then(closeRound)} />,
              ]}
        </DecisionCard>
      </div>
    )
  } else if (g.phase === 'control') {
    panel = (
      <div className="sim-panel-body">
        <h3>
          {t('득점 1단계: 임무 마커 점령', 'Scoring 1: Mission Marker control')} <RuleRefButton num="8.9.1">8.9.1</RuleRefButton>
        </h3>
        <p className="sim-help">
          {t(
            '마커 3″ 안에 모형이 있고 대형을 유지한 유닛이 경합해요. 모형 수가 아니라 현재 인구수 합계를 비교하고, 현재 인구수는 남은 모형 수가 속한 분대 칸으로 정해요. 점령만으로 승점이 생기지는 않아요.',
            'Units with a model within 3″ and in Coherency contest. Compare total current supply, not model count; current supply comes from the squad tier of the models left. Control alone scores nothing.',
          )}
        </p>
        {isDivide(g) && (
          <>
            <p className="sim-help">
              {t(
                '분할 정복: 마커 1–4는 점령해도 바로 승점이 없어요. 그 마커를 점령한 유닛이 4분면 인구수 +1을 받고, 마커 5만 승점 2점이에요. 판정 뒤 4분면 현황은 이래요.',
                'Divide and Conquer: Markers 1–4 score nothing by themselves. A unit controlling one counts +1 supply in its quarter; only Marker 5 is worth 2 VPs. Quarters after this check:',
              )}
            </p>
            {quarterView(Object.fromEntries(markers.map((r) => [r.n, r.after])))}
          </>
        )}
        {markers.map((r) => (
          <div key={r.n} className="sim-marker-result">
            <div className="sim-marker-head">
              <span className={`sim-marker-chip sim-marker-chip-${markerColor(r.n)}`}>{r.n}</span>
              {r.contest.length === 0 ? t('경합하는 유닛 없음', 'Not contested') : <>
                {side('A')} {r.totals.A} : {r.totals.B} {side('B')}
              </>}
              <span className="sim-marker-after">
                → {r.after ? side(r.after) : t('중립', 'Neutral')}
                {r.after !== r.before && r.after ? t(' 점령', ' controls') : r.before ? t(' 유지', ' keeps') : ''}
              </span>
            </div>
            {r.contest.map((c) => (
              <div key={c.unit.uid} className="sim-squad-card">
                <div className="sim-squad-name">
                  <span className={`sim-side-dot sim-side-${c.unit.side}`} />
                  {localize(c.unit.card.name)} · {t(`지금 ${c.unit.models.length}기`, `${c.unit.models.length} left`)}
                  <b>= {t('인구수', 'supply')} {c.supply}</b>
                </div>
                <div className="game-card sim-squad-table">
                  <SquadTable squad={c.unit.card.squad} highlightIndex={c.tierIndex} />
                </div>
              </div>
            ))}
          </div>
        ))}
        {canSys() ? (
          <button
            type="button"
            className="btn sim-primary"
            onClick={() =>
              void exec(g, { t: 'control' }).then((next) => {
                setVpGain(roundScore(next).total)
                // 튜토리얼은 내역을 처음부터 (파괴한 인구수 → 마커 점수 → 합계)
                setVpStep(lesson ? 0 : 2)
                commit(next)
              })
            }
          >
            {t('다음: 승점 획득', 'Next: score VPs')}
          </button>
        ) : (
          <NetWaitLine text={t('상대가 다음으로 넘기면 승점을 셉니다…', 'Waiting for the opponent to go on…')} />
        )}
      </div>
    )
  } else if (g.phase === 'vp' && vpGain) {
    const cardLines = localize(g.config.mission.side.scoring).split('\n')
    const killText = cardLines[0]
    const markerText = cardLines.slice(1)
    const score = roundScore(g)
    const sum = (s: Side, kind: 'kill' | 'marker') => score.lines.filter((l) => l.side === s && l.kind === kind).reduce((n, l) => n + l.vp, 0)
    // 게임 종료 확인 (8.9.3): 한쪽만 모형이 하나도 없으면 남은 쪽이 승점 +10 (scoreRound와 같은 조건)
    const wipedSides = (['A', 'B'] as Side[]).filter((s) => !g.units.some((u) => u.side === s && alive(u)))
    const wipedBonus: Side | null = wipedSides.length === 1 ? other(wipedSides[0]) : null
    // 합계·조절 칸은 전멸 +10까지 더한 이번 라운드 승점으로 보여 준다 (조절 값 자체는 +10 빼고 저장)
    const shownGain = (s: Side) => vpGain[s] + (wipedBonus === s ? 10 : 0)
    const vpTabs = [
      { label: t('파괴한 인구수', 'Supply destroyed'), count: `${sum('A', 'kill')} : ${sum('B', 'kill')}` },
      { label: t('마커 점수', 'Markers'), count: `${sum('A', 'marker')} : ${sum('B', 'marker')}` },
      { label: t('합계', 'Total'), count: `${shownGain('A')} : ${shownGain('B')}` },
    ]
    const sideHead = (s: Side, n: number) => (
      <div className="sim-vp-col-head">
        {side(s)} <span>{t(s === 'A' ? '청색' : '적색', s === 'A' ? 'Blue' : 'Red')}</span>
        <b className={n ? '' : 'is-zero'}>+{n}</b>
      </div>
    )
    panel = (
      <div className="sim-panel-body">
        <h3>
          {t('득점 2단계: 승점 획득', 'Scoring 2: Victory Points')} <RuleRefButton num="8.9.2">8.9.2</RuleRefButton>
        </h3>
        <div className="sim-dice-tabs" role="tablist">
          {vpTabs.map((tab, i) => (
            <button key={i} type="button" role="tab" aria-selected={vpStep === i} className={`sim-dice-tab ${vpStep === i ? 'is-on' : ''}`} onClick={() => setVpStep(i)}>
              {tab.label}
              <small>{tab.count}</small>
            </button>
          ))}
        </div>

        {vpStep === 0 && (
          <>
            <div className="sim-mission-card">
              <div className="sim-mission-head">
                {t('임무', 'Mission')} · {localize(g.config.mission.name)}
              </div>
              <p>{killText}</p>
            </div>
            <div className="sim-vp-breakdown">
              {(['A', 'B'] as Side[]).map((s) => {
                const lost = destroyedSupply(g, s)
                return (
                  <div key={s} className="sim-vp-col">
                    {sideHead(s, sum(s, 'kill'))}
                    {lost.length === 0 ? (
                      <p className="sim-note">{t('줄어든 적 인구수가 없어요.', 'No enemy supply lost.')}</p>
                    ) : (
                      <ul>
                        {lost.map((x) => (
                          <li key={x.unit.uid}>
                            <span>
                              {localize(x.unit.card.name)} {t('인구수', 'supply')} {x.from} → {x.to}
                              {x.reserve
                                ? t(' (예비 병력 · 마지막 라운드라 파괴로 계산)', ' (in Reserves · counts as destroyed in the final round)')
                                : x.unit.models.length === 0
                                  ? t(' (파괴)', ' (destroyed)')
                                  : t(` (지금 ${x.unit.models.length}기)`, ` (${x.unit.models.length} left)`)}
                            </span>
                            <b>+{x.from - x.to}</b>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
              })}
            </div>
            <button type="button" className="btn sim-primary" onClick={() => setVpStep(1)}>
              {t('다음: 마커 점수', 'Next: marker points')}
            </button>
          </>
        )}

        {vpStep === 1 && (
          <>
            <div className="sim-mission-card">
              <div className="sim-mission-head">
                {t('임무', 'Mission')} · {localize(g.config.mission.name)}
              </div>
              {markerText.map((l, i) => (
                <p key={i}>{l}</p>
              ))}
            </div>
            {quarterView()}
            {score.manual && (
              <p className="sim-help">
                {t('이 임무의 마커 점수는 특수 행동·구역이 필요해 자동 계산하지 않아요. 합계에서 직접 더하세요.', 'This mission’s marker points need special actions or zones, so add them yourself in Total.')}
              </p>
            )}
            <div className="sim-vp-breakdown">
              {(['A', 'B'] as Side[]).map((s) => {
                const mine = score.lines.filter((l) => l.side === s && l.kind === 'marker')
                return (
                  <div key={s} className="sim-vp-col">
                    {sideHead(s, sum(s, 'marker'))}
                    {mine.length === 0 ? (
                      <p className="sim-note">{t('점수가 나는 마커가 없어요.', 'No scoring markers.')}</p>
                    ) : (
                      <ul>
                        {mine.map((l, i) => (
                          <li key={i} className={l.vp ? '' : 'is-zero'}>
                            <span>{lang === 'en' ? l.en : l.ko}</span>
                            <b>+{l.vp}</b>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
              })}
            </div>
            <button type="button" className="btn sim-primary" onClick={() => setVpStep(2)}>
              {t('다음: 합계', 'Next: total')}
            </button>
          </>
        )}

        {vpStep === 2 && (
          <>
            <div className="sim-vp-breakdown">
              {(['A', 'B'] as Side[]).map((s) => (
                <div key={s} className="sim-vp-col">
                  {sideHead(s, shownGain(s))}
                  <ul>
                    <li>
                      <span>{t('파괴한 인구수', 'Supply destroyed')}</span>
                      <b>+{sum(s, 'kill')}</b>
                    </li>
                    <li>
                      <span>{t('마커 점수', 'Markers')}</span>
                      <b>+{sum(s, 'marker')}</b>
                    </li>
                    {wipedBonus === s && (
                      <li className="sim-vp-bonus">
                        <span>{t('상대 병력 전멸 (게임 종료 확인)', 'Opponent wiped out (game end check)')}</span>
                        <b>+10</b>
                      </li>
                    )}
                  </ul>
                </div>
              ))}
            </div>
            {wipedBonus && (
              <p className="sim-vp-wipe">
                {t(
                  `${josa(sideName(other(wipedBonus)), '은/는')} 전장과 예비 병력에 남은 모형이 없어요. 승점을 반영한 뒤 게임 종료 확인에서 ${josa(sideName(wipedBonus), '이/가')} 승점 +10을 받고 게임이 끝나요.`,
                  `${sideName(other(wipedBonus))} has no models left on the battlefield or in Reserves. After scoring, the game end check gives ${sideName(wipedBonus)} +10 VPs and the game ends.`,
                )}{' '}
                <RuleRefButton num="8.9.3">8.9.3</RuleRefButton>
              </p>
            )}
            {canSys() && <div className="sim-vp-steppers">
              {(['A', 'B'] as Side[]).map((s) => (
                <div key={s} className="sim-stepper">
                  {side(s)}
                  <Stepper value={vpGain[s]} display={`+${shownGain(s)}`} onChange={(v) => setVpGain({ ...vpGain, [s]: v })} label={t('승점', 'VPs')} />
                </div>
              ))}
            </div>}
            <p className="sim-help">
              {canSys() ? t('다른 효과로 승점이 바뀌면 여기서 고치세요.', 'Adjust here if other effects change the VPs.') : t(`승점 고치기와 반영은 상대(${sideName('A')})가 해요.`, `${sideName('A')} adjusts and applies VPs.`)}
            </p>
            {relicPickups(g)
              .filter((pk) => !isAi(pk.side) && canSys())
              .map((pk) => {
                const taken = new Set(Object.entries(relicPicks).filter(([n, uid]) => Number(n) !== pk.n && uid).map(([, uid]) => uid))
                const cur = pk.n in relicPicks ? relicPicks[pk.n] : pk.units.find((u) => !taken.has(u.uid))?.uid ?? null
                return (
                  <DecisionCard
                    key={`relic${pk.n}`}
                    side={pk.side}
                    who={sideName(pk.side)}
                    title={t(`마커 ${pk.n}을 집어 들까요?`, `Pick up Marker ${pk.n}?`)}
                    hint={t('3″ 안의 유닛 하나가 들 수 있어요 (유닛마다 하나만). 들지 않아도 돼요.', 'One unit within 3″ may pick it up (one marker per unit). You may also leave it.')}
                  >
                    {pk.units.map((u) => (
                      <Choice
                        key={u.uid}
                        on={cur === u.uid}
                        disabled={taken.has(u.uid)}
                        label={localize(u.card.name)}
                        sub={t(`인구수 ${currentSupply(u)} · 인구수가 줄면 떨어뜨려요`, `Supply ${currentSupply(u)} · drops it if supply goes down`)}
                        onClick={() => setRelicPicks({ ...relicPicks, [pk.n]: u.uid })}
                      />
                    ))}
                    <Choice key="none" on={cur === null} label={t('들지 않음', 'Leave it')} onClick={() => setRelicPicks({ ...relicPicks, [pk.n]: null })} />
                  </DecisionCard>
                )
              })}
            {(() => {
              const lead = specialWinLead(g)
              const a = g.vp.A + shownGain('A')
              const b = g.vp.B + shownGain('B')
              return (
                <p className="sim-help">
                  {t(`반영하면 누적 승점 ${a} : ${b}`, `After this: ${a} : ${b}`)}
                  {lead !== null &&
                    (Math.abs(a - b) >= lead
                      ? t(` · 승점 ${lead}점 이상 차이라 임무 카드의 특수 승리 조건으로 게임이 끝나요.`, ` · a ${lead}+ VP lead ends the game (mission special winning condition).`)
                      : t(` · 승점 ${lead}점 이상 앞서면 게임이 바로 끝나요.`, ` · a ${lead}+ VP lead ends the game at once.`))}
                </p>
              )
            })()}
            {canSys() ? (
              <button
                type="button"
                className="btn sim-primary"
                onClick={() => {
                  const picks = relicPicks
                  // +/−로 고친 승점은 명령에 담아야 반영된다 (안 고쳤으면 빼서 예전 기록과 같게)
                  const calc = roundScore(g).total
                  const gained = vpGain.A !== calc.A || vpGain.B !== calc.B ? { A: vpGain.A, B: vpGain.B } : undefined
                  setVpGain(null)
                  setVpStep(2)
                  setRelicPicks({})
                  void exec(g, { t: 'score', picks, ...(gained ? { gained } : {}) }).then(closeRound)
                }}
              >
                {lesson?.holdAfterScore ? t('승점 반영', 'Apply VPs') : t('승점 반영 → 정리 및 갱신 → 다음 라운드', 'Apply → Cleanup → next round')}
              </button>
            ) : (
              <NetWaitLine text={t('상대가 승점을 반영하면 다음 라운드로…', 'Waiting for the opponent to apply VPs…')} />
            )}
          </>
        )}
      </div>
    )
  } else if (g.phase === 'gameOver') {
    const winner = g.vp.A === g.vp.B ? null : g.vp.A > g.vp.B ? 'A' : 'B'
    panel = (
      <div className="sim-panel-body">
        <h3>{t('게임 종료', 'Game over')}</h3>
        <p className="sim-final">
          {side('A')} <b>{g.vp.A}</b> : <b>{g.vp.B}</b> {side('B')}
        </p>
        <p>{winner ? t(`${sideName(winner)} 승리`, `${sideName(winner)} wins`) : t('무승부', 'Draw')}</p>
        {(g.vpLog?.length ?? 0) > 0 && (
          <ul className="sim-vp-log">
            {g.vpLog!.map((e, i) => (
              <li key={i}>
                <span className="sim-vp-log-round">{t(`${e.round}R`, `R${e.round}`)}</span>
                <span className={`sim-side-dot sim-side-${e.side}`} />
                <span className="sim-vp-log-what">
                  {sideName(e.side)} · {lang === 'en' ? e.en : e.ko}
                </span>
                <b>+{e.vp}</b>
              </li>
            ))}
          </ul>
        )}
        {(() => {
          const lead = specialWinLead(g)
          const wiped = (['A', 'B'] as Side[]).find((s) => !g.units.some((u) => u.side === s && u.models.length > 0))
          const [text, ref] = wiped
            ? [t(`${josa(sideName(wiped), '은/는')} 전장과 예비 병력에 남은 유닛이 없어 게임이 끝났어요. 남은 쪽이 승점 +10을 받아요.`, `${sideName(wiped)} has no units left, so the game ends; the survivor scores +10.`), '8.9.3']
            : lead !== null && Math.abs(g.vp.A - g.vp.B) >= lead
              ? [t(`임무 카드의 특수 승리 조건: 승점 ${lead}점 이상 앞서 게임이 바로 끝났어요.`, `Mission special winning condition: a ${lead}+ VP lead ends the game.`), '8.9.3']
              : [
                  t(
                    `마지막 ${g.config.mission.side.length}라운드가 끝나 최종 점수로 승패를 정해요. 승점 합계가 높은 쪽이 이기고, 같으면 임무 카드의 동점자 규정(없으면 무승부)을 따라요.`,
                    `The final round ${g.config.mission.side.length} is over, so the final score decides it: most VPs wins; on a tie use the mission tiebreaker (otherwise a draw).`,
                  ),
                  '8.10',
                ]
          return (
            <p className="sim-help">
              {text} <RuleRefButton num={ref}>{ref}</RuleRefButton>
            </p>
          )
        })()}
        {review && review.rec === recorder.current?.rec.id && <PracticeReview items={review.items} onLesson={(i) => LESSONS[i] && startLesson(LESSONS[i])} />}
        {recorder.current?.rec.choices && (
          <div className="sim-replay-actions">
            <button type="button" className="btn" onClick={openReplay}>
              <History size={16} aria-hidden /> {t('다시 보기', 'Replay')}
            </button>
            <button type="button" className="btn" onClick={() => void downloadRecord()}>
              <Download size={16} aria-hidden /> {t('기록 내려받기 (텍스트)', 'Download record (text)')}
            </button>
            {historySaved === recorder.current.rec.id && <p className="sim-help sim-history-saved">{t('이 판은 시작 화면의 플레이 기록에 남았어요. 언제든 다시 볼 수 있어요.', 'This game is kept in Play history on the start screen; replay it any time.')}</p>}
          </div>
        )}
        {tutPractice && (
          <p className="sim-lesson-finale">
            {t(`튜토리얼 ${PRACTICE_NO}장까지 모두 마쳤어요! 나머지 규칙은 룰북에서 익혀 보세요.`, `You finished all ${PRACTICE_NO} chapters! Learn the remaining rules from the rulebook.`)}{' '}
            <RuleRefButton num="1">{t('룰북 읽기', 'Read the rulebook')}</RuleRefButton>
          </p>
        )}
        {netRoom && (
          <div className="sim-next-game">
            <button
              type="button"
              className="btn sim-primary"
              disabled={nextBusy}
              onClick={() => {
                setNextBusy(true)
                void createNextRoom(netRoom.id).catch((e) => {
                  console.warn('next room failed', e)
                  setNextBusy(false)
                })
              }}
            >
              {nextBusy ? t('준비 화면을 여는 중…', 'Opening setup…') : t('같은 상대와 다음 게임', 'Next game, same opponent')}
            </button>
            <p className="sim-help">{t('둘 다 준비 화면으로 넘어가요. 로스터·규모·카드를 다시 정할 수 있어요.', 'You both move to the setup screen to pick rosters, scale and cards again.')}</p>
          </div>
        )}
        <button type="button" className={`btn ${netRoom ? '' : 'sim-primary'}`} onClick={() => { if (lockRef.current) leaveRoom(); setTutPractice(false); setGame(null); clearSelection() }}>
          {netRoom ? t('대전 끝내기', 'Leave match') : t('새 게임', 'New game')}
        </button>
      </div>
    )
  } else {
    const mHelp = modeHelp()
    const help = mHelp ?? phaseHelp()
    // 단계 설명은 내 차례에 이 단계 첫 활성화 전까지만 (같은 설명을 매번 되풀이하지 않는다). 행동 중 안내는 늘 보인다
    const showHelp = !lesson && (!!mHelp || (myTurn && !g.units.some((u) => u.side === turnSide && u.activated)))
    const acts = actionButtons()
    const eligible = eligibleUnits(g, turnSide)
    const waitingSummons = g.units.flatMap((u) => {
      const p = u.side === turnSide ? waitingParent(g, u) : null
      return p ? [{ u, p }] : []
    })
    // 소환된 유닛은 부모 다음에 곧바로 활성화해야 해서(SUMMON) 그 차례에는 패스할 수 없다
    const mustActivate = !!g.forcedNext && eligible.some((u) => u.uid === g.forcedNext?.uid)
    // 전개 현황: 내 차례 이동 단계, 유닛을 고르거나 예비 유닛을 전개하는 동안 (사용자 2026-12-18)
    const deploying = !!sel && !sel.onField && sel.side === turnSide
    const supplyBar =
      myTurn && g.phase === 'movement' && !sidearm && !acting && (!sel || deploying) ? (
        <SupplyBar game={g} side={turnSide} nextUid={deploying ? sel.uid : null} />
      ) : null
    // 이동·전개 자리를 고르는 중에는 '무엇을 할까요?' 카드를 숨기고 진행 단계만 보인다 (취소는 단계 창에서)
    const placing = !!sel && !pending && (!!placeKind || mode?.kind === 'pilein' || mode?.kind === 'place' || mode?.kind === 'respawn')
    panel = (
      <div className="sim-panel-body">
        {!placing && <DecisionCard
          action={
            !myTurn && !isRemote(g.turn) && canPause && (
              <button
                type="button"
                className={`btn sim-pause-btn ${paused ? 'is-paused' : ''}`}
                aria-pressed={paused}
                aria-label={paused ? t('계속', 'Resume') : t('일시정지', 'Pause')}
                title={paused ? t('계속 (스페이스)', 'Resume (Space)') : t('일시정지 (스페이스)', 'Pause (Space)')}
                onClick={() => setPaused((v) => !v)}
              >
                {paused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}
              </button>
            )
          }
          side={turnSide}
          focus={myTurn}
          who={sideName(turnSide)}
          title={
            !myTurn
              ? isRemote(g.turn)
                ? t('상대가 고르는 중…', 'opponent is choosing…')
                : paused && canPause
                  ? t('일시정지 중', 'Paused')
                  : <ThinkingLine game={g} steps={thinkSteps} fallback={t('자동으로 고르는 중…', 'thinking…')} />
              : sel && mode?.kind === 'summon'
                ? (() => {
                    const nm = localize(mode.pick.token?.name ?? cardById(mode.pick.cardId ?? '')?.name ?? { ko: mode.pick.cardId ?? '?', en: mode.pick.cardId ?? '?' })
                    return t(`${localize(sel.card.name)} · ${nm} 놓기`, `${localize(sel.card.name)} · set ${nm}`)
                  })()
              : sel && acts
                ? t(`${localize(sel.card.name)} · 무엇을 할까요?`, `${localize(sel.card.name)} · what to do?`)
                : eligible.length
                  ? t('활성화할 유닛을 고르세요', 'Pick a unit to activate')
                  : t('활성화할 유닛이 없어요', 'No unit to activate')
          }
          hint={
            showHelp ? (
              <>
                <ShortHelp key={help.ref + help.ko.slice(0, 12)} text={lang === 'en' ? help.en : help.ko} more={t('더 보기', 'More')} /> <RuleRefButton num={help.ref}>{help.ref}</RuleRefButton>
              </>
            ) : undefined
          }
          footer={
            (sel && !sidearm && !acting) || (myTurn && eligible.length > 0 && !sidearm && !acting) ? (
              <>
                {myTurn && eligible.length > 0 && !sidearm && !acting && !lesson && tipButton}
                {sel && !sidearm && !acting && (
                  <button type="button" className="btn" onClick={clearSelection}>
                    {t('선택 취소', 'Deselect')}
                  </button>
                )}
                {myTurn && eligible.length > 0 && g.phase !== 'combat' && !mustActivate && !sidearm && !acting && !running && (
                  <PassButton
                    resetKey={`${g.round}-${g.phase}-${g.actSeq ?? 0}`}
                    disabled={!!lessonBlock('pass', null)}
                    title={lessonBlock('pass', null) ?? undefined}
                    onPass={() => {
                      void exec(g, { t: 'pass', side: turnSide }).then(commit)
                      clearSelection()
                    }}
                  />
                )}
              </>
            ) : undefined
          }
        >
          {supplyBar}
          {myTurn && !sidearm && !acting && tipBox}
          {myTurn && !sel && eligible.length > 0
            ? [
                ...eligible.map((u) => (
                  <Choice
                    key={u.uid}
                    label={`${localize(u.card.name)} ${u.models.length}`}
                    sub={!u.onField ? t('예비 병력', 'reserve') : undefined}
                    onClick={() => onTapUnit(u.uid)}
                  />
                )),
                // 소환된 유닛(갑충탄 등): 부모 유닛이 활성화를 마친 직후에만 활성화해요. 목록에서 빠져 '안 된다'로 보이지 않게 이유와 함께 보인다
                ...waitingSummons.map(({ u, p }) => (
                  <Choice
                    key={`wait-${u.uid}`}
                    label={`${localize(u.card.name)} ${u.models.length}`}
                    sub={t(`${localize(p.card.name)} 활성화가 끝나면 곧바로 이어서 활성화해요 (소환)`, `Activates right after ${localize(p.card.name)} finishes (SUMMON)`)}
                    disabled
                    onClick={() => {}}
                  />
                )),
              ]
            : acts}
        </DecisionCard>}
        {myTurn && eligible.length === 0 && !lessonWait && !acting && !mode && !sidearm && !running && (
          <AutoPass
            key={`${g.round}-${g.phase}-${g.log.length}`}
            text={onlyPassReason(g, turnSide)}
            onPass={() => {
              void exec(g, { t: 'pass', side: turnSide }).then(commit)
              clearSelection()
            }}
          />
        )}
        {sel && mode?.kind === 'respawn' && !pending && (
          <div className="sim-confirm sim-place">
            <h3>{t(`${localize(sel.card.name)} · 재생성(${mode.x})`, `${localize(sel.card.name)} · RESPAWN (${mode.x})`)}</h3>
            <ol className="sim-place-steps">
              <li className={mode.spots.length >= mode.max ? 'is-done' : 'is-on'}>
                <b>{t(`되돌릴 자리 고르기 · ${mode.spots.length}/${mode.max}기`, `Pick spots · ${mode.spots.length}/${mode.max}`)}</b>{' '}
                {t('남은 모형 옆을 누르면 거기에 베이스를 맞대 놓여요.', 'Tap beside a model; the returned model is set in base contact there.')} <RuleRefButton num="11">11</RuleRefButton>
              </li>
            </ol>
            {preview?.reason && <p className="sim-bad">{preview.reason}</p>}
            <div className="sim-row">
              <button type="button" className="btn sim-primary" disabled={!mode.spots.length} onClick={() => confirmRespawn(mode.spots)}>
                {t(`${mode.spots.length}기 복귀 확정`, `Return ${mode.spots.length}`)}
              </button>
              {mode.spots.length > 0 && (
                <button type="button" className="btn" onClick={() => { setPreview(null); setMode({ ...mode, spots: mode.spots.slice(0, -1) }) }}>
                  {t('마지막 자리 취소', 'Undo last')}
                </button>
              )}
              <button type="button" className="btn" onClick={() => confirmRespawn(null)}>
                {t('자동으로 놓기', 'Set automatically')}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setActing(mode.wasActing ?? null)
                  setPreview(null)
                  setMode(null)
                }}
              >
                {t('취소', 'Cancel')}
              </button>
            </div>
          </div>
        )}
        {sel && mode?.kind === 'place' && !pending && (
          <div className="sim-confirm sim-place">
            <h3>{t(`${localize(sel.card.name)} · ${mode.name ? localize(mode.name) : '배치'}`, `${localize(sel.card.name)} · ${mode.name ? localize(mode.name) : 'Place'}`)}</h3>
            <ol className="sim-place-steps">
              <li className={mode.staged ? 'is-done' : 'is-on'}>
                <b>{t(`1 · 대표 모형 자리 · ${mode.range}″ 안`, `1 · Leading model · within ${mode.range}″`)}</b>{' '}
                {t('판의 테두리 안을 누르세요. 경로는 상관없어요.', 'Tap inside the ring on the board. No path needed.')} <RuleRefButton num="11">11</RuleRefButton>
              </li>
              {sel.models.length > 1 && (
                <li className={mode.staged ? 'is-on' : ''}>
                  <b>{t('2 · 나머지 모형 다시 놓기', '2 · Set the other models')}</b>{' '}
                  {mode.lift != null && mode.lift > 0
                    ? t(`집어 든 모형을 대표 모형의 ${cohesionOf(sel)}″ 안 원하는 곳에 누르세요.`, `Tap where the lifted model goes, within ${cohesionOf(sel)}″ of the leading model.`)
                    : t('우선 대형에 맞춰 자동으로 놓았어요. 옮길 모형을 누르면 집어 들어요. 다른 곳을 누르면 대표 모형부터 다시 놓아요.', 'They are set in Coherency for now. Tap a model to lift and move it, or tap elsewhere to set the leading model again.')}{' '}
                  <RuleRefButton num="4.4">4.4</RuleRefButton>
                </li>
              )}
            </ol>
            {preview?.reason && <p className="sim-bad">{preview.reason}</p>}
            {mode.staged && (
              <div className="sim-row">
                <button type="button" className="btn sim-primary" onClick={() => confirmPlace(mode.staged!)}>
                  {t('배치 확정', 'Confirm placement')}
                </button>
                {mode.lift != null && (
                  <button type="button" className="btn" onClick={() => setMode({ ...mode, lift: null })}>
                    {t('내려놓기 취소', 'Put back')}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {sel && mode?.kind === 'pilein' && !pending && (
          <div className="sim-confirm sim-place">
            <ol className="sim-place-steps">
              <li className={needLead ? 'is-on' : 'is-done'}>
                <b>{t('1 · 대표 모형 고르기', '1 · Leading model')}</b> {t('적과 베이스가 닿지 않은 모형 하나', 'one model not in base contact')}
              </li>
              <li className={needLead ? '' : preview?.ok ? 'is-done' : 'is-on'}>
                <b>{t(`2 · ${PILE_IN}″ 안에서 적에게 더 가까이`, `2 · Within ${PILE_IN}″, closer to the enemy`)}</b> {t('나머지는 자동으로 다가붙어요', 'the rest move in automatically')}{' '}
                <RuleRefButton num="8.8.1">8.8.1</RuleRefButton>
              </li>
            </ol>
            {preview?.reason && <p className="sim-bad">{preview.reason}</p>}
            <div className="sim-row">
              <button type="button" className="btn sim-primary" disabled={!preview?.ok} onClick={confirmPileIn}>
                {t('대열 정비 확정', 'Confirm pile-in')}
              </button>
              <button type="button" className="btn" onClick={() => { setMode(null); setPreview(null); setLeadId(null) }}>
                {t('건너뛰기', 'Skip')}
              </button>
            </div>
          </div>
        )}
        {placing && supplyBar}
        {sel && placeKind && !pending && (
          <PlacementSteps
            unit={sel}
            kind={placeKind}
            needLead={needLead}
            autoLead={pickLead && mode?.kind !== 'pilein' && !leadManual}
            placed={preview?.models ?? []}
            ok={!!preview?.ok}
            reason={preview?.reason}
            note={preview?.models.length ? (reachNote ?? undefined) : undefined}
            onAuto={autoRest}
            onUndo={undoPlace}
            onRotate={isRound(sel.base) ? undefined : rotateLast}
            onRotateNext={isRound(sel.base) ? undefined : rotateNext}
                  cross={isCross(sel.base)}
            nextRot={currentRot()}
            onReset={() => setPreview(null)}
            onConfirm={() => confirmPlacement()}
            onCancel={() => { setMode(null); setPreview(null); setLeadId(null) }}
            leadHint={deployHint}
            clear={clear}
            hazard={hazardWarn?.text}
            markers={markerReach ?? undefined}
          />
        )}
        {sel && <UnitSummary unit={sel} game={g} onMore={() => setDetailCard(sel.uid)} />}
        {sideInfo && inspectBox}
        <Log game={g} rec={recStatus} />
      </div>
    )
  }

  const topSide: Side = flipBoard ? 'A' : 'B'
  const bottomSide: Side = flipBoard ? 'B' : 'A'
  /** 지도 위(상대)·아래(나) 줄: 예비대와 전술·진영 카드 (사용자 2026-12-22) */
  const trayPickable = myTurn && !sel && !acting && !sidearm && !pending && !prompt && !running ? eligibleUnits(g, turnSide).map((u) => u.uid) : []
  const tray = (side: Side) => (
    <SideTray
      game={g}
      side={side}
      name={sideName(side)}
      color={sideColors[side]}
      res={resAbbr(side)}
      selected={[selected, detailUid]}
      pickable={trayPickable}
      onTapUnit={(uid) => onTapUnit(uid)}
    />
  )

  const reactionPrompt = prompt && (
            <ReactionPrompt
          game={gameRef.current ?? g}
          side={prompt.side}
          sideName={sideName(prompt.side)}
          trig={prompt.trig}
          options={prompt.options}
          onPick={(o) => {
            const p0 = prompt
            setPrompt(null)
            if (o && !isAi(o.side) && hasPayChoice(gameRef.current ?? g, o.side, o.cost))
              return setPaying({ side: o.side, cost: o.cost, what: localize(o.ability.name), go: (keys) => p0.resolve({ ...o, payWith: keys }), cancel: () => setPrompt(p0) })
            p0.resolve(o)
          }}
        />
  )

  return (
    <div className="sim-app" style={themeVars}>
      <Header
        lang={lang}
        setLang={setLang}
        left={topLeft}
        center={phaseBar}
        onTour={() => setTour(true)}
        onReplay={recorder.current?.rec.choices ? openReplay : undefined}
        settings={
          (setup.ai.A || setup.ai.B) && (
            <AiSpeedControl
              speed={aiSpeed}
              onSpeed={(v) => {
                setAiSpeed(v)
                try {
                  localStorage.setItem('sim.aiSpeed', v)
                } catch {
                  /* 저장 못 해도 이번 게임에는 쓴다 */
                }
                setAiWait(false)
              }}
            />
          )
        }
        extra={
          aiSpeed === 'step' &&
          (setup.ai.A || setup.ai.B) && (
            <button type="button" className="btn sim-recent-next" disabled={!aiWait} onClick={() => setAiWait(false)}>
              {typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches ? t('다음 AI 행동 (스페이스)', 'Next AI action (Space)') : t('다음 AI 행동', 'Next AI action')}
            </button>
          )
        }
      />
      {termOpen && <TermModal hit={termOpen} onClose={() => setTermOpen(null)} />}
      {lessonCard}
      {phaseNote && lesson && !lessonOver && <PhaseNote game={g} from={phaseNote.from} to={phaseNote.to} onClose={() => setPhaseNote(null)} />}
      {tour && myTurn && !pending && !prompt && <Tour steps={GAME_TOUR} onDone={endTour} />}
      {g !== game && !netWait && (
        <div className="sim-net-banner" role="status">
          <span className="sim-net-dot" /> {t('상대가 고르는 중이에요. 주사위를 굴리거나 활성화를 끝내기 전까지는 무를 수 있어요', 'Opponent is still choosing and can undo until dice are rolled or the activation ends')}
        </div>
      )}
      {netWait && (
        <div className="sim-net-banner" role="status">
          <span className="sim-net-dot" /> {netWait === 'charge' ? t('상대가 돌격한 모형 자리를 고르는 중…', 'Opponent is adjusting the charge position…') : netWait === 'casualty' ? t('상대가 잃을 모형을 고르는 중…', 'Opponent is choosing casualties…') : t('상대가 반응을 고르는 중…', 'Opponent is choosing a reaction…')}
        </div>
      )}
      {netChat}
      {cardBar}
      {!sideInfo && inspectBox}
      {/* '지도(위아래로 두 플레이어의 예비대·카드 줄) | 결정' 두 열 (UI/UX 평가 2026-12-18, 사용자 2026-12-22) */}
      <div className="sim-layout">
        <div className="sim-mid">
        <div className="sim-board-wrap">
          <div className="sim-board-col">
          {tray(topSide)}
          <div className="sim-board-box">
          {paused && canPause && (
            <div className="sim-paused-pill" role="status">
              <Pause size={14} aria-hidden /> {t('일시정지 중', 'Paused')}
            </div>
          )}
          {useCallout && <UseCallout key={useCallout.key} use={useCallout.use} sideName={sideName(useCallout.use.side)} onOk={useCallout.ok} />}
          {hitCallout && !useCallout && <HitCallout key={hitCallout.key} hit={hitCallout.hit} src={hitCallout.src} target={hitCallout.target} sideName={hitCallout.hit.side ? sideName(hitCallout.hit.side) : null} />}
          <Board
            unitTips={previewInfo ? { ...targetTips, ...previewInfo.tips } : (targetTips ?? idleShotTips)}
            infoTips={previewInfo ? previewInfo.tags : pickPreview}
            infoTipUids={previewInfo ? Object.keys(previewInfo.tips) : undefined}
            onTip={setBoardTip}
            tipsFirstTap={(!targetTips && !!idleShotTips) || (!!previewInfo && !templateKind)}
            game={fixGame}
            flip={flipBoard}
            focus={focus ?? pickFocus}
            recent={pending ? null : recent}
            supplyView={!!lesson?.supplyView}
            selected={casualty ? casualty.q.roll.target : selected}
            highlight={pending ? null : highlight}
            preview={pending ? null : (boardPreview ?? tipPreview)}
            tipGhost={pending || boardPreview || !tipSpot ? null : { ...tipSpot, label: t('추천 자리', 'Suggested spot') }}
            targetable={pending ? [] : shownTargets.length ? shownTargets : targetable}
            showControl
            onTapBoard={onTapBoard}
            onHoverBoard={(relicDrop && !running) || displacing || placeKind || mode?.kind === 'summon' || mode?.kind === 'place' || mode?.kind === 'respawn' ? (p) => setHoverAt(p) : templateKind ? aimFromPoint : undefined}
            hover={blast && hoverGhost ? { ...hoverGhost, label: blast.label } : hoverGhost}
            blast={blast}
            // 대표 모형을 옮겨 놓은 뒤에는 원래 자리에 흰 테두리를 남기지 않는다. 돌격 자리 조정 중에는 고른 모형에 테두리
            lead={flamePlan && sel && flamePlan.active !== null ? { uid: sel.uid, id: flamePlan.active } : chargeFix ? (chargeFix.pick !== null ? { uid: chargeFix.q.unit, id: chargeFix.models[chargeFix.pick].id } : null) : shownLead && sel && !preview?.models.length ? { uid: sel.uid, id: shownLead.id } : null}
            templates={pending?.kind === 'attack' ? pending.roll.template?.shapes : flamePreview ? (flamePreview.roll.template?.shapes ?? []) : (aimPreview?.template?.shapes ?? pickTemplate)}
            spotlight={spotlight}
            attackLine={spotlight ? (spotlight.line ?? null) : pending?.kind === 'attack' ? { from: pending.roll.attacker, to: pending.roll.target } : flamePlan && sel ? { from: sel.uid, to: flamePlan.target } : aimPreview && sel ? { from: sel.uid, to: aimPreview.target } : pending?.kind === 'charge' ? { from: pending.roll.unit, to: pending.roll.target } : tipUid && tipTarget ? { from: tipUid, to: tipTarget } : null}
            targeting={!pending && (shownTargets.length > 0 || mode?.kind === 'shoot' || mode?.kind === 'charge' || mode?.kind === 'melee')}
            idle={casualtyView ? casualtyView.idle : idleShooters}
            unseen={aimUnseen}
            loose={
              shownLead && sel
                ? { uid: sel.uid, ids: sel.models.filter((m) => m.id !== shownLead.id && !(mode?.kind === 'pilein' && !pileInMovable(g, sel, m))).map((m) => m.id) }
                : null
            }
            onTapUnit={onTapUnit}
            threats={threats}
            unitRanges={unitRanges}
            inspected={detailUid}
            onHoverUnit={setHoverUnit}
            hazards={hazards}
            keepOut={keepOut}
            hazardWarn={hazardWarn}
            rotateDrag={rotateDrag}
            dragMove={dragMove}
            confirmTaps={(!!(relicDrop || displacing) && !running && !pending) || (!pending && !!sel && !needLead && !(regrab === null && !!sel && !!preview && preview.models.length >= sel.models.length) && (!!placeKind || mode?.kind === 'pilein' || (mode?.kind === 'summon' && !structurePick(mode.pick)) || mode?.kind === 'place' || mode?.kind === 'respawn'))}
            snapTaps={!pending && (chargeFix ? chargeFix.pick === null : !mode || mode.kind === 'shoot' || mode.kind === 'charge' || mode.kind === 'melee' || needLead)}
            entering={(u, m) => {
              const d = deployedVia.current.get(u.uid)
              if (!d || Date.now() - d.t > 8000) return null
              return d.quiet ? [] : entryRoute(g, u, d.route, u.models[0], m)
            }}
            previewEntry={mode?.kind === 'deploy' && sel && !pending ? (m, lead) => entryRoute(g, sel, route, lead, m) : null}
            chargeTags={
              chargeReach && sel
                ? { from: sel.uid, tags: [...chargeReach].map(([uid, o]) => ({ uid, tone: oddsTone(o), text: faceText(o), route: o.route, endRot: o.endRot })) }
                : declaredTags
            }
          />
          </div>
          {boardTipsOn && (
            // 대상 안내 띠: 판 위에 띄우면 가려서 판 바로 아래에 (사용자 2026-12-23). 고르는 동안은 늘 자리를 잡아 화면이 흔들리지 않게
            <div className={`sim-tip-strip ${boardTip ? (boardTip.info ? 'is-info' : 'is-bad') : ''}`} role="status" aria-live="polite">
              {boardTip ? (
                <>
                  <b>{localize(getUnit(g, boardTip.uid).card.name)}</b>
                  <span>{boardTip.text.split('\n').join(' · ')}</span>
                  {boardTip.next && <em>{t('한 번 더 누르면 확정해요', 'Tap again to confirm')}</em>}
                </>
              ) : (
                <span className="sim-tip-strip-hint">{previewInfo ? t('적을 가리키면(누르면) 예상 피해가 여기 보여요', 'Hover (or tap) an enemy to see expected damage here') : t('적을 가리키면(누르면) 못 노리는 이유가 여기 보여요', 'Hover (or tap) an enemy to see why it can’t be targeted')}</span>
              )}
            </div>
          )}
          {tray(bottomSide)}
          </div>
        </div>
        <div className="sim-panel">
          {lessonCoach}
          {notice && (
            <div key={notice.seq} className={`sim-notice ${notice.side ? `sim-notice-${notice.side}` : ''}`} role="status">
              <div className="sim-notice-line">
                <span className="sim-notice-tag">{t('방금', 'Just now')}</span>
                <span className="sim-notice-text">
                  {notice.side && <b className="sim-notice-side">{sideName(notice.side)} · </b>}
                  {notice.lines[0]}
                </span>
                {notice.lines.length > 1 && (
                  <button type="button" className="sim-notice-more" aria-expanded={noticeOpen} onClick={() => setNoticeOpen((v) => !v)}>
                    {noticeOpen ? '▴' : `+${notice.lines.length - 1} ▾`}
                  </button>
                )}
              </div>
              {noticeOpen && notice.lines.slice(1).map((l, i) => <div key={i} className="sim-notice-sub">{l}</div>)}
              {notice.loss && (
                <div className="sim-notice-loss">
                  {t('잃음', 'Lost')}: {notice.loss}
                </div>
              )}
              {notice.ai && !lesson && (
                <AiRate
                  label={t('AI의 이 수 어때요?', "Rate the AI's move")}
                  onSend={(vote, comment) => {
                    const a = notice.ai!
                    return sendAiRating({
                      kind: 'ai',
                      vote,
                      comment,
                      game: a.before,
                      side: a.side,
                      plan: a.decisions[0]?.plan ?? null,
                      options: a.decisions[0]?.options,
                      shown: { lines: a.lines },
                      followUps: a.decisions.slice(1).map((d) => d.plan),
                      recordId: recorder.current?.rec.id,
                    })
                  }}
                />
              )}
            </div>
          )}
          {prompt && !pending && reactionPrompt}
          {ACTIVE_PHASES.includes(g.phase) &&
            g.passed.map((ps, i) => {
              const marker = i === 0 && g.phase !== 'combat'
              const nextPhase = g.phase === 'movement' ? t('공세', 'Assault') : t('전투', 'Combat')
              return (
                <div key={ps} className={`sim-pass-banner sim-pass-${ps}`} role="status">
                  <b>{t(`${sideName(ps)} 패스`, `${sideName(ps)} passed`)}</b>
                  {marker && <span>{t(`${nextPhase} 단계 선공 마커를 가져가요`, `Takes the ${nextPhase} first player marker`)}</span>}
                </div>
              )
            })}
          {/* 라운드 시작 같은 질문이 떠 있는 동안에는 그 질문만 답하면 된다 (유닛 고르기는 답한 뒤에). 공격·돌격 중 반응은 진행 창을 그대로 둔다 */}
          {!(prompt && !pending) && !pending && !lessonAuto && panel}
          {/* 튜토리얼: 실제 게임의 반응 묻는 창 (설명 카드를 닫은 뒤) */}
          {lessonAuto?.ask && !cardOpen && !pending && (
            <ReactionPrompt
              game={g}
              side="A"
              sideName={sideName('A')}
              trig={lessonAuto.ask.trig}
              options={lessonAuto.ask.options}
              onPick={(o) => {
                const r = lessonAuto.ask!.pick(g, o)
                if ('refuse' in r) return showNotice({ lines: [t(r.refuse.ko, r.refuse.en)] })
                setGame({ ...r.game, actSeq: (r.game.actSeq ?? 0) + 1 })
              }}
            />
          )}
          {pending && (
            <DiceOverlay style={themeVars} fixed peek={!!useCallout || !!hitCallout}>
              {lessonCoachFull}
              {prompt && reactionPrompt}
              {panel}
            </DiceOverlay>
          )}
          {roundRoll && <RoundRollOff autoMs={autoDiceMs} roll={roundRoll} names={{ A: sideName('A'), B: sideName('B') }} style={themeVars} onClose={() => setRoundRoll(null)} />}
          {replayOpen && (
            <ReplayView
              replay={replayOpen.replay}
              chat={replayChat()}
              sideName={sideName}
              flip={flipBoard}
              style={themeVars}
              onDownload={() => void downloadRecord(replayOpen.replay)}
              onDownloadFile={() => void downloadCurrentFile(replayOpen.replay)}
              onShare={shareData() ? shareReplay : undefined}
              onClose={() => setReplayOpen(null)}
            />
          )}
        </div>
        </div>
        {paying && (
          <PayPicker
            game={gameRef.current ?? g}
            side={paying.side}
            cost={paying.cost}
            except={paying.except}
            res={resAbbr(paying.side)}
            what={paying.what}
            onPick={(keys) => {
              const p = paying
              setPaying(null)
              p.go(keys)
            }}
            onCancel={() => {
              const p = paying
              setPaying(null)
              p.cancel?.()
            }}
          />
        )}
      </div>

    </div>
  )
}

function Header({
  lang,
  setLang,
  extra,
  left,
  center,
  settings,
  onTour,
  onReplay,
  back,
}: {
  /** 왼쪽 위 로스터 화면 돌아가기 버튼 (준비 화면에만) */
  back?: boolean
  /** 다시 보기·기록 내려받기 (게임 중에만) */
  onReplay?: () => void
  /** 화면 둘러보기 다시 보기 (게임 중에만) */
  onTour?: () => void
  lang: string
  setLang: (l: 'ko' | 'en') => void
  extra?: React.ReactNode
  left?: React.ReactNode
  center?: React.ReactNode
  /** 설정 메뉴 안에 넣을 것 (AI 속도) */
  settings?: React.ReactNode
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [feedback, setFeedback] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const dragOn = useDragPref()
  // 바깥을 누르거나 Esc로 닫는다
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  // 폰: 머리줄은 아래로 내린 라운드·단계 줄만 위에 붙어 남게, 그 위 줄 높이만큼 위로 밀어 고정한다 (사용자 2026-12-18: 스크롤해도 단계는 늘 보이게)
  const headRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = headRef.current
    if (!el || !center) return
    const phone = window.matchMedia('(max-width: 699px)')
    const root = document.documentElement
    const fit = () => {
      const row = el.querySelector<HTMLElement>('.sim-round')
      const hide = phone.matches && row ? Math.max(0, row.offsetTop - 6) : 0
      el.style.setProperty('--sim-head-stick', `${-hide}px`)
      // 스크롤로 불러오는 칸(선택 창 등)이 붙은 줄 밑에 숨지 않게
      root.style.scrollPaddingTop = `${el.offsetHeight - hide}px`
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    phone.addEventListener('change', fit)
    return () => {
      ro.disconnect()
      phone.removeEventListener('change', fit)
      root.style.scrollPaddingTop = ''
    }
  }, [center])
  return (
    <header ref={headRef} className={`sim-header ${center ? 'has-center' : ''}`}>
      {/* 왼쪽 위 돌아가기: 로스터 화면으로. 준비 화면에만 (사용자 2026-12-27: 게임 중엔 실수로라도 못 누르게) */}
      {back && <a className="btn sim-back" href="../" aria-label={t('로스터 화면으로 돌아가기', 'Back to rosters')} title={t('로스터 화면으로 돌아가기', 'Back to rosters')}>
        <ArrowLeft size={18} aria-hidden />
      </a>}
      <span className="sim-title">{t('규칙 엔진 시뮬레이터', 'Rules engine simulator')}</span>
      <span className="sim-beta">beta</span>
      {left && <div className="sim-header-left">{left}</div>}
      {center && <div className="sim-header-center">{center}</div>}
      {extra}
      {/* 설정: 로스터 화면으로 돌아가기 · AI 속도 · 언어 (사용자 2026-12-18) */}
      <div className="sim-settings" ref={ref}>
        <button type="button" className="btn sim-settings-btn" aria-label={t('설정', 'Settings')} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <Settings size={18} aria-hidden />
        </button>
        {open && (
          <div className="sim-settings-menu" role="menu">
            <a className="sim-settings-item" href="../" role="menuitem">
              <ArrowLeft size={16} aria-hidden /> {t('로스터 화면으로 돌아가기', 'Back to rosters')}
            </a>
            {settings && <div className="sim-settings-item">{settings}</div>}
            {onTour && (
              <button
                type="button"
                className="sim-settings-item sim-settings-link"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  onTour()
                }}
              >
                <Compass size={16} aria-hidden /> {t('화면 둘러보기', 'Screen tour')}
              </button>
            )}
            {onReplay && (
              <button
                type="button"
                className="sim-settings-item sim-settings-link"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  onReplay()
                }}
              >
                <History size={16} aria-hidden /> {t('다시 보기 · 기록 내려받기', 'Replay · download record')}
              </button>
            )}
            <button
              type="button"
              className="sim-settings-item sim-settings-link"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                setFeedback(true)
              }}
            >
              <MessageSquareWarning size={16} aria-hidden /> {t('제보하기', 'Send feedback')}
            </button>
            <div className="sim-settings-item">
              <span>{t('언어', 'Language')}</span>
              <span className="sim-settings-seg">
                <button type="button" className={`sim-chip ${lang === 'ko' ? 'sim-chip-on' : ''}`} onClick={() => setLang('ko')}>
                  한국어
                </button>
                <button type="button" className={`sim-chip ${lang === 'en' ? 'sim-chip-on' : ''}`} onClick={() => setLang('en')}>
                  English
                </button>
              </span>
            </div>
            {/* 모형 끌어 옮기기 (커뮤니티 요청 2026-12-24): 기본 켬 */}
            <div className="sim-settings-item">
              <span>{t('모형 끌어 옮기기', 'Drag models to move')}</span>
              <span className="sim-settings-seg">
                <button type="button" className={`sim-chip ${dragOn ? 'sim-chip-on' : ''}`} onClick={() => setDragPref(true)}>
                  {t('켬', 'On')}
                </button>
                <button type="button" className={`sim-chip ${!dragOn ? 'sim-chip-on' : ''}`} onClick={() => setDragPref(false)}>
                  {t('끔', 'Off')}
                </button>
              </span>
            </div>
          </div>
        )}
      </div>
      {feedback && <SimFeedbackModal onClose={() => setFeedback(false)} />}
    </header>
  )
}

/** 위쪽을 0°로, 시계 방향 각도 */
/** 긴 토큰 방향 (0° = 가로, 0~179°) */
const wallDeg = (rot: number) => ((Math.round((rot * 180) / Math.PI) % 180) + 180) % 180
const facingDeg = (rot: number) => ((Math.round((rot * 180) / Math.PI + 90) % 360) + 360) % 360


/** 모형 놓기 단계 안내: 대표 모형 먼저, 나머지는 대형 거리 안에 하나씩 (8.5.3, 8.5.5, 4.4) */
function PlacementSteps(props: {
  unit: Unit
  kind: PlaceKind
  needLead: boolean
  /** 대표 모형을 자동으로 골라 둠 */
  autoLead?: boolean
  placed: Model[]
  ok: boolean
  reason?: string
  /** 이유 안내 (오류가 아닌 참고) */
  note?: string
  onAuto: () => void
  onUndo: () => void
  onRotate?: (delta: number) => void
  onRotateNext?: (delta: number) => void
  /** 십자(X자) 베이스 (밤까마귀): 안내 문구만 다르다 */
  cross?: boolean
  nextRot: number
  onReset: () => void
  onConfirm: () => void
  /** 이 행동을 그만두고 '무엇을 할까요?'로 돌아간다 */
  onCancel?: () => void
  /** 전개 경로에 따른 1단계 안내 */
  leadHint?: { ko: string; en: string }
  /** 잠복 기습·옆 경계·신속 증원: 나머지 모형도 적 모형 이 거리 안에 못 놓는다 */
  clear?: number
  /** 옮길 자리가 위험 범위(화염 벽·경계 사격 등)에 걸릴 때 경고 */
  hazard?: string
  /** 옮길 자리가 점령 범위에 드는(벗어나는) 마커 안내 */
  markers?: string
}) {
  const t = useT()
  const { unit, kind, placed, ok, reason } = props
  const n = unit.models.length
  const speed = speedOf(unit)
  const coh = cohesionOf(unit)
  const complete = placed.length >= n
  const step1 = placed.length === 0
  if (props.needLead)
    return (
      <div className="sim-confirm sim-place">
        <ol className="sim-place-steps">
          <li className="is-on">
            <b>{t('대표 모형 고르기', 'Choose the leading model')}</b>{' '}
            {t(
              '이 유닛의 모형 하나를 누르세요. 보통 가려는 쪽으로 가장 앞에 나가 있는 모형을 골라요. 대표 모형이 속도만큼 간 뒤 나머지가 그 둘레에 놓이니까, 맨 앞 모형이 가장 멀리 갈 수 있어요.',
              'Tap one of this unit’s models. Usually pick the one farthest forward in the direction you are heading: it moves up to Speed and the rest are set around it, so the front model reaches farthest.',
            )}{' '}
            <RuleRefButton num="8.5.3">8.5.3</RuleRefButton>
          </li>
        </ol>
        {props.onCancel && (
          <div className="sim-row">
            <button type="button" className="btn" onClick={props.onCancel}>
              {t('취소', 'Cancel')}
            </button>
          </div>
        )}
      </div>
    )
  return (
    <div className="sim-confirm sim-place">
      {props.hazard && (
        <p className="sim-hazard-note" role="status">
          {t('여기로 가면 ', 'If you go here: ')}
          {props.hazard}
        </p>
      )}
      {props.markers && (
        <p className="sim-marker-reach-note" role="status">
          {props.markers}
        </p>
      )}
      <ol className="sim-place-steps">
        <li className={step1 ? 'is-on' : 'is-done'}>
          <b>{t('1단계 · 대표 모형', 'Step 1 · Leading model')}</b>{' '}
          {kind === 'deploy'
            ? props.leadHint
              ? t(props.leadHint.ko, props.leadHint.en)
              : t(`판 밖에서 진입 경계에 닿게 둔 뒤 속도 ${speed}″만큼 들어와요. 자리를 누르세요.`, `Starts off the table touching your entry edge and moves up to Speed ${speed}″. Tap a spot.`)
            : props.autoLead
              ? t(
                  `마우스(폰은 탭) 자리에서 가장 가까운 모형(흰 테두리)이 대표 모형이 돼요. 직접 고르려면 놓기 전에 그 모형을 누르세요(PC). 속도 ${speed}″ 안에서 옮길 자리를 누르세요.`,
                  `The model nearest the pointer (white ring) becomes the leading model; click a model before placing to choose it yourself (PC). Tap a spot within Speed ${speed}″.`,
                )
              : t(`고른 대표 모형을 속도 ${speed}″ 안에서 옮길 자리를 누르세요.`, `Tap a spot within Speed ${speed}″ for the chosen leading model.`)}{' '}
          {n > 1 && step1 && t('갈 수 있는 거리보다 먼 곳을 누르면 그쪽 끝까지 나머지 모형도 한 번에 놓여요.', 'Tap beyond its reach to place the whole unit as far as it can go in one go.')}{' '}
          <RuleRefButton num={kind === 'deploy' ? '8.5.5' : '8.5.3'}>{kind === 'deploy' ? '8.5.5' : '8.5.3'}</RuleRefButton>
        </li>
        {n > 1 && (
          <li className={step1 ? '' : complete ? 'is-done' : 'is-on'}>
            <b>
              {t('2단계 · 나머지 모형', 'Step 2 · Other models')} {Math.max(0, placed.length - 1)}/{n - 1}
            </b>{' '}
            {t(
              `대표 모형의 ${coh}″ 안(점선 원)에 베이스 전체가 들어오게 하나씩 놓아요. 겹치거나 적 ${props.clear ?? 1}″ 안이면 안 돼요.`,
              `Place them one by one wholly within ${coh}″ of the leading model (dashed ring), not overlapping and not within ${props.clear ?? 1}″ of an enemy.`,
            )}{' '}
            <RuleRefButton num="4.4">4.4</RuleRefButton>
          </li>
        )}
      </ol>
      {props.onRotateNext && (
        <p className="sim-note">
          {t(
            complete
              ? `${props.cross ? 'X자' : '타원형'} 베이스예요. 방향 바꾸려면 되돌리기로 빼고 다시 놓아요 (지금 ${facingDeg(props.nextRot)}°).`
              : `${props.cross ? 'X자' : '타원형'} 베이스예요. 판을 누른 채 보고 싶은 쪽으로 끌거나 ↺·↻로 먼저 방향을 돌린 뒤 놓을 자리를 누르세요 (지금 ${facingDeg(props.nextRot)}°). 정한 방향은 다음 모형에도 그대로 써요. 이동 중 대표 모형을 돌리면 베이스 끝이 움직인 거리도 속도에 들어가요.`,
            complete
              ? `${props.cross ? 'X-shaped' : 'Oval'} base: to change its facing, undo and place it again (now ${facingDeg(props.nextRot)}°).`
              : `${props.cross ? 'X-shaped' : 'Oval'} base: turn it first by pressing and dragging on the board toward where it should face (or ↺/↻), then tap where it goes (now ${facingDeg(props.nextRot)}°). The facing carries over to the next models. Turning the leading model while moving counts the distance its base edge travels against Speed.`,
          )}
        </p>
      )}
      {props.onRotateNext && !complete && (
        <div className="sim-row sim-place-turn">
          <button type="button" className="btn" onClick={() => props.onRotateNext!(-Math.PI / 12)}>
            {t('↺ 15°', '↺ 15°')}
          </button>
          <span className="sim-place-deg">{facingDeg(props.nextRot)}°</span>
          <button type="button" className="btn" onClick={() => props.onRotateNext!(Math.PI / 12)}>
            {t('15° ↻', '15° ↻')}
          </button>
        </div>
      )}
      {props.note && (
        <p className="sim-note">
          {props.note} <RuleRefButton num="8.5.3">8.5.3</RuleRefButton>
        </p>
      )}
      {reason && <p className="sim-bad">{reason}</p>}
      {complete && ok && !reason && <p className="sim-good">{t('모든 모형이 대형을 유지해요. 놓은 모형을 누르면 그 모형만 다시 놓을 수 있어요.', 'All models are in coherency. Tap a placed model to set just that one again.')}</p>}
      <div className="sim-row">
        {complete ? (
          <button type="button" className="btn sim-primary" disabled={!ok} onClick={props.onConfirm}>
            {t('확정', 'Confirm')}
          </button>
        ) : (
          !step1 && (
            <button type="button" className="btn sim-primary" onClick={props.onAuto}>
              {t('나머지 자동으로 놓기', 'Place the rest for me')}
            </button>
          )
        )}
        {!step1 && (
          <button type="button" className="btn" onClick={props.onUndo}>
            {t('하나 되돌리기', 'Undo one')}
          </button>
        )}
        {!step1 && (
          <button type="button" className="btn" onClick={props.onReset}>
            {t('처음부터', 'Start over')}
          </button>
        )}
        {props.onCancel && (
          <button type="button" className="btn" onClick={props.onCancel}>
            {t('취소', 'Cancel')}
          </button>
        )}
      </div>
    </div>
  )
}

const STATUS_KO: Record<string, string> = { STATIONARY: '정지', HIDDEN: '은신', BURROWED: '잠복', 'SIEGE MODE': '공성 모드', INFESTATION: '감염' }
const STAT_KO: Record<string, string> = { spd: '속도', hit: '명중', arm: '방어', rng: '사거리' }

/** 감염은 키워드 사전에 없어 카드 글(감염 확산 등)에서 모아 둔 설명을 쓴다 */
const INFESTATION_ENTRY: KeywordEntry = {
  id: 'INFESTATION',
  name: { ko: '감염', en: 'INFESTATION' },
  definition: {
    ko: '감염된 부대원의 감염 확산 등으로 얻는 상태입니다. 특수 능력을 수행할 때 이 효과는 약화 효과로 취급합니다. 감염된 부대원은 감염 상태인 적 유닛을 공격할 때 정밀(2)을 얻습니다.',
    en: 'A Status gained from effects such as the Infested Trooper\'s Spread Infestation. For the purposes of resolving Special Abilities, it is treated as a DEBUFF. Infested Troopers gain PRECISION (2) when attacking a Unit with the INFESTATION Status.',
  },
}
function statusEntry(s: string): KeywordEntry | undefined {
  return s === 'INFESTATION' ? INFESTATION_ENTRY : keywordEntryForName(s)
}

/** 유닛 상태·강화·약화. 상태 칩은 누르면 그 상태의 룰을 띄운다 */
function StatusChips({ unit, game }: { unit: Unit; game: Game }) {
  const t = useT()
  const localize = useLocalize()
  const chips: { label: string; bad?: boolean; entry?: KeywordEntry }[] = []
  for (const s of unit.statuses ?? []) {
    // 탐지돼 풀린 은신은 무엇 때문인지 함께 (사용자 2026-12-20)
    if (s === 'HIDDEN' && !isHidden(game, unit)) {
      const by = hiddenRevealedBy(game, unit)
      chips.push({ label: t(`은신 풀림 (${by.map((b) => b.ko).join(', ') || '탐지'})`, `HIDDEN revealed (${by.map((b) => b.en).join(', ') || 'detection'})`), bad: true, entry: statusEntry(s) })
      continue
    }
    chips.push({ label: t(STATUS_KO[s] ?? s, s), bad: s === 'INFESTATION', entry: statusEntry(s) })
  }
  if (onCreep(game, unit)) chips.push({ label: t('점막 위', 'ON CREEP'), entry: keywordEntryForName('ON CREEP') })
  // 파괴 드론·점 방어 드론처럼 라운드 끝에 치우는 유닛: 공세 끝에 사라진다고 오해하지 않게 (제보 2026-12-27)
  if (unit.onField && timedLife(unit)) chips.push({ label: t('라운드 종료 시 제거', 'Removed at End of Round') })
  for (const m of unit.mods ?? []) chips.push({ label: `${localize(m.name)}: ${t(STAT_KO[m.stat], m.stat)} ${m.debuff ? '-' : '+'}${m.x}`, bad: m.debuff })
  if (!chips.length) return null
  return (
    <div className="sim-status-chips">
      {chips.map((c, i) =>
        c.entry ? (
          <KeywordButton key={i} entry={c.entry} className={`sim-status is-link ${c.bad ? 'is-bad' : ''}`}>
            {c.label}
          </KeywordButton>
        ) : (
          <span key={i} className={`sim-status ${c.bad ? 'is-bad' : ''}`}>
            {c.label}
          </span>
        ),
      )}
    </div>
  )
}

/** 판에서 누른 유닛 상세 위쪽: 지금 상태만 (남은 모형·인구수·피해·상태). 능력치·무기는 아래 카드에 있다 */
function UnitStateLine({ unit, game, color }: { unit: Unit; game: Game; color: string }) {
  const t = useT()
  return (
    <div className="sim-unit-state">
      <div className="sim-unit-card-head">
        <span className="sim-side-dot" style={{ background: color }} />
        <b style={{ color }}>{unit.side === 'A' ? t('청색', 'Blue') : t('적색', 'Red')}</b>&nbsp;{game.config.players[unit.side].name} · {unit.onField ? t(`${unit.models.length}기, 인구수 ${currentSupply(unit)}`, `${unit.models.length} models, supply ${currentSupply(unit)}`) : t('예비 병력', 'In reserve')}
        {unit.activated && <span> · {t('활성화 마침', 'Activated')}</span>}
      </div>
      <HpGauge unit={unit} />
      <StatusChips unit={unit} game={game} />
    </div>
  )
}

function UnitSummary({ unit, game, onMore }: { unit: Unit; game: Game; onMore?: () => void }) {
  const t = useT()
  const localize = useLocalize()
  const { lang } = useLang()
  const weapons = weaponsFor(unit, game.phase === 'combat' ? 'Combat' : 'Assault')
  return (
    <div className="game-card sim-unit-card">
      <div className="sim-unit-card-head">
        <span className={`sim-side-dot sim-side-${unit.side}`} />
        <span className="sim-unit-card-title">
          {localize(unit.card.name)} · {unit.onField ? t(`${unit.models.length}기, 인구수 ${currentSupply(unit)}`, `${unit.models.length} models, supply ${currentSupply(unit)}`) : t(`예비 병력 ${unit.models.length}기`, `In reserve, ${unit.models.length} models`)}
          {unit.activated && <span> · {t('활성화 마침', 'Activated')}</span>}
        </span>
        {onMore && (
          <button type="button" className="btn sim-unit-more" onClick={onMore}>
            {t('자세히', 'Details')}
          </button>
        )}
      </div>
      {/* 분류 태그 (경장갑·생체 등): 상성을 따질 때 바로 보이게 (커뮤니티 제안 2026-12-26) */}
      {/* 체력: 체력 1칸씩 자른 게이지 (사용자 2026-12-27) */}
      <HpGauge unit={unit} />
      {unit.card.tags.length > 0 && <div className="sim-unit-card-tags">{unit.card.tags.map((tag) => localizeTag(tag.name, lang)).join(' · ')}</div>}
      <StatusChips unit={unit} game={game} />
      <StatBoxes unit={unit.card} />
      {/* 능력·무기 버블: 마우스를 올리면 설명, 누르면 자세히 (터치는 눌러서 설명 → 설명을 누르면 자세히). 사거리는 유닛을 고르면 판에 보여서 무기 표는 따로 두지 않는다 */}
      <AbilityChipsRow
        abilities={unit.card.abilities.filter((a) => a.kind === 'rule')}
        // 원거리전·근접전 무기 묶음 버블 (빌더와 같다)
        weaponSummaries={(['Assault', 'Combat'] as const).map((ph) => ({
          entryId: unit.uid,
          phase: ph,
          label: ph === 'Assault' ? FIRE_LABEL : MELEE_LABEL,
          entries: weaponsFor(unit, ph).map((w) => ({ ability: w, tone: 'base' as const })),
        }))}
        sourceId={unit.uid}
        sourceLabel={localize(unit.card.name)}
        onSelectAbility={() => onMore?.()}
        localize={localize}
        resourceLabel={RACE_DATA.find((r) => r.race === game.config.players[unit.side].race)?.resourceLabel.abbr ?? 'CP'}
      />
      {game.phase === 'assault' &&
        weapons.map((w) => {
          const counts = game.units
            .filter((e) => e.side !== unit.side && e.onField && alive(e))
            .map((e) => ({ e, n: modelsInRange(unit, e, w, game) }))
            .filter((x) => x.n > 0)
          if (!counts.length) return null
          return (
            <p key={w.id} className="sim-help">
              {localize(w.name)}: {counts.map(({ e, n }) => t(`${localize(e.card.name)}에게 ${n}기 사거리 안`, `${n} in range of ${localize(e.card.name)}`)).join(', ')}
            </p>
          )
        })}
    </div>
  )
}

function ChargeView({ game, roll, onDone, still, busy, autoMs }: { game: Game; roll: ChargeRoll; onDone: () => void; still?: boolean; busy?: boolean; autoMs?: number }) {
  const t = useT()
  const localize = useLocalize()
  const [rolling, setRolling] = useState(!still)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (still) return
    const iv = window.setInterval(() => setTick((n) => n + 1), 70)
    const to = window.setTimeout(() => {
      setRolling(false)
      window.clearInterval(iv)
    }, 750)
    return () => {
      window.clearInterval(iv)
      window.clearTimeout(to)
    }
  }, [still])
  const unit = getUnit(game, roll.unit)
  const targets = (roll.targets ?? [roll.target]).map((id) => getUnit(game, id))
  const multi = targets.length > 1
  const speed = roll.distance - Math.max(roll.die, roll.extraDie ?? 0) - (roll.bonus ?? 0)
  const usedDie = Math.max(roll.die, roll.extraDie ?? 0)
  return (
    <div className="sim-panel-body">
      <h3>
        {localize(unit.card.name)} → {targets.map((x) => localize(x.card.name)).join(' + ')} {multi ? t('함께 돌격', 'Multi-charge') : t('돌격', 'Charge')} <RuleRefButton num="8.7.7">8.7.7</RuleRefButton>
      </h3>
      <p className="sim-help">
        {multi
          ? t(
              `대표 모형이 모든 대상의 교전 범위(1″)에 함께 들려면 ${roll.need.toFixed(1)}″가 필요해요. 돌격 거리는 속도 ${speed} + D6이에요.`,
              `The leading model needs ${roll.need.toFixed(1)}″ to end within 1″ of every target. Charge distance is Speed ${speed} + D6.`,
            )
          : t(
              `대표 모형이 대상의 교전 범위(1″)까지 가려면 ${roll.need.toFixed(1)}″가 필요해요. 돌격 거리는 속도 ${speed} + D6이에요.`,
              `The leading model needs ${roll.need.toFixed(1)}″ to reach Engagement Range (1″). Charge distance is Speed ${speed} + D6.`,
            )}{' '}
        {(() => {
          const face = Math.ceil(roll.need - speed - (roll.bonus ?? 0) - 1e-6)
          return face <= 1 ? (
            <b>{t('주사위 1 이상이면 성공.', 'Needs 1+ on the die.')}</b>
          ) : face > 6 ? (
            <b>{t('주사위 6으로도 모자라요.', 'Even a 6 falls short.')}</b>
          ) : (
            <b>{t(`주사위 ${face} 이상이면 성공.`, `Needs ${face}+ on the die.`)}</b>
          )
        })()}
        {(unit.mods ?? []).filter((m) => m.stat === 'spd').map((m, i) => (
          <span key={i}>
            {' '}
            {t(`(${localize(m.name)}: 속도 ${m.debuff ? '-' : '+'}${m.x})`, `(${localize(m.name)}: Speed ${m.debuff ? '-' : '+'}${m.x})`)}
          </span>
        ))}
      </p>
      <div className="sim-charge">
        <span className={`sim-die-big ${rolling ? 'is-rolling' : ''}`}>
          <DieFace value={rolling ? (tick % 6) + 1 : roll.die} />
        </span>
        {roll.extraDie !== undefined && (
          <span className="sim-die-big">
            <DieFace value={roll.extraDie} />
          </span>
        )}
        {!rolling && (
          <div className="sim-reveal">
            <b>
              {speed} + {usedDie}
              {roll.bonus ? ` + ${roll.bonus}` : ''} = {roll.distance}″
            </b>{' '}
            {roll.distance >= roll.need ? '≥' : '<'} {roll.need.toFixed(1)}″
            <p className={roll.success ? 'sim-good' : 'sim-bad'}>
              {roll.success
                ? t('돌격 성공! 대표 모형을 대상 쪽으로 옮기고, 나머지 모형은 베이스 접촉하도록 놓아요.', 'Charge succeeds! The leading model moves in and the rest are set in base contact where possible.')
                : t('돌격 실패. 유닛은 움직이지 않고 활성화가 끝나요.', 'Charge fails. The unit does not move and its activation ends.')}
            </p>
          </div>
        )}
      </div>
      {!rolling && roll.notes?.map((n, i) => (
        <p key={i} className="sim-react-note">
          {t(n.ko, n.en)}
        </p>
      ))}
      {!rolling && (
        <button type="button" className={`btn sim-primary ${autoMs ? 'sim-auto-btn' : ''}`} disabled={busy} onClick={onDone}>
          {autoMs && !busy && <AutoFill ms={autoMs} onEnd={onDone} />}
          {roll.success ? t('돌격 이동 보기 →', 'See the charge move →') : t('확인', 'OK')}
        </button>
      )}
    </div>
  )
}

const REC_LABEL: Record<Recorder['status'], [string, string]> = {
  idle: ['', ''],
  saving: ['서버에 저장 중', 'Saving to server'],
  saved: ['서버에 저장됨', 'Saved to server'],
  signedOut: ['', ''],
  error: ['서버 저장 실패 (다시 시도함)', 'Save failed (will retry)'],
}

function Log({ game, rec }: { game: Game; rec: Recorder['status'] }) {
  const t = useT()
  const { lang } = useLang()
  const entries = game.log.slice(-40).reverse()
  if (!entries.length) return null
  return (
    <details className="sim-log">
      <summary className="sim-log-head">
        {t(`전체 기록 (${game.log.length})`, `Full log (${game.log.length})`)}
        {rec !== 'idle' && rec !== 'signedOut' && <span className={`sim-rec sim-rec-${rec}`}>{t(...REC_LABEL[rec])}</span>}
      </summary>
      {entries.map((e, i) => (
        <div key={i} className={`sim-log-line ${e.side ? `sim-log-${e.side}` : ''}`}>
          {lang === 'en' ? e.en : e.ko}
        </div>
      ))}
    </details>
  )
}

/** 첫 문장만 보이고 나머지는 '더 보기'로 (필요한 정보만) */
function ShortHelp({ text, more }: { text: string; more: string }) {
  const [open, setOpen] = useState(false)
  const cut = text.indexOf('. ')
  if (cut < 0 || open) return <>{text}</>
  return (
    <>
      {text.slice(0, cut + 1)}{' '}
      <button type="button" className="sim-more-btn" onClick={() => setOpen(true)}>
        {more}
      </button>
    </>
  )
}

/** 패스만 할 수 있을 때, 왜 그런지 한마디로 (8.2.1: 활성화할 유닛이 없으면 반드시 패스) */
function onlyPassReason(g: Game, side: Side): { ko: string; en: string } {
  const mine = g.units.filter((u) => u.side === side && alive(u))
  const field = mine.filter((u) => u.onField)
  if (g.phase === 'combat')
    return field.some((u) => isEngaged(g, u)) ? { ko: '근접 공격을 모두 마쳤어요', en: 'All engaged units have fought' } : { ko: '교전 중인 유닛이 없어요', en: 'No engaged units' }
  if (g.phase === 'assault') return field.length ? { ko: '모든 유닛이 행동했어요', en: 'All units have acted' } : { ko: '전장에 유닛이 없어요', en: 'No units on the battlefield' }
  if (mine.some((u) => !u.onField && !u.activated)) return { ko: '보급품이 모자라 전개할 수 없어요', en: 'Not enough supply to deploy' }
  return { ko: '모든 유닛이 행동했어요', en: 'All units have acted' }
}

const AUTO_PASS_MS = 2600

/** 할 일이 없어 패스해야 할 때: 상황 설명과 함께 가로 게이지가 차면 자동으로 패스한다. 누르면 바로 패스 */
function AutoPass({ text, onPass }: { text: { ko: string; en: string }; onPass: () => void }) {
  const t = useT()
  const { lang } = useLang()
  const done = useRef(false)
  const fire = useRef(onPass)
  fire.current = onPass
  useEffect(() => {
    const to = window.setTimeout(() => {
      if (done.current) return
      done.current = true
      fire.current()
    }, AUTO_PASS_MS)
    return () => window.clearTimeout(to)
  }, [])
  return (
    <button
      type="button"
      className="sim-auto-pass"
      onClick={() => {
        if (done.current) return
        done.current = true
        onPass()
      }}
    >
      <span className="sim-auto-pass-fill" style={{ animationDuration: `${AUTO_PASS_MS}ms` }} aria-hidden="true" />
      <span className="sim-auto-pass-text">
        {lang === 'en' ? text.en : text.ko} → <b>{t('패스', 'Pass')}</b>
      </span>
    </button>
  )
}


/** 친구와 대전: 상대를 기다리는 한 줄 */
function NetWaitLine({ text }: { text: string }) {
  return (
    <p className="sim-net-wait" role="status">
      <span className="sim-net-dot" /> {text}
    </p>
  )
}

/** 시작 화면 맨 위: 이 기기에 저장된 진행 중인 판 이어 하기 */
function ResumeCard({ saved, error, onResume, onDiscard }: { saved: SavedGame | null; error: boolean; onResume: () => void; onDiscard: () => void }) {
  const t = useT()
  const { lang } = useLang()
  if (!saved)
    return (
      <div className="sim-resume" role="status">
        <p className="sim-resume-text">{t('저장한 판을 이어 할 수 없어요. 앱이 바뀌어 기록이 맞지 않아요.', "Couldn't resume the saved game: the app has changed since.")}</p>
        <div className="sim-resume-actions">
          <button type="button" className="btn" onClick={onDiscard}>
            {t('닫기', 'Close')}
          </button>
        </div>
      </div>
    )
  const { info } = saved
  const when = new Date(saved.savedAt).toLocaleString(lang === 'en' ? 'en' : 'ko', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  return (
    <div className="sim-resume">
      <div className="sim-resume-text">
        <strong>{t('하던 판이 있어요', 'Game in progress')}</strong>
        <span>
          {info.names.B} vs {info.names.A} · {t(info.mission.ko, info.mission.en)} · {t(`${info.round}라운드`, `Round ${info.round}`)} · {t('승점', 'VP')} {info.vp.B}:{info.vp.A}
        </span>
        <span className="sim-resume-when">
          {when}
          {error ? '' : ` · ${t('새 게임을 시작하면 지워져요', 'Starting a new game replaces it')}`}
        </span>
      </div>
      <div className="sim-resume-actions">
        <button type="button" className="btn sim-primary" onClick={onResume}>
          {t('이어 하기', 'Resume')}
        </button>
        <button type="button" className="btn" onClick={onDiscard}>
          {t('지우기', 'Discard')}
        </button>
      </div>
    </div>
  )
}

/** 돌격이 마커 쪽으로 돌아 붙었을 때: 가장 짧게 닿는 자리로 바꾸는 선택지 */
function NearestCharge({ f, onPick }: { f: { q: ChargeFixAsk }; onPick: (models: Model[]) => void }) {
  const t = useT()
  const models = useMemo(() => {
    const u = getUnit(f.q.before, f.q.unit)
    const ts = (f.q.targets ?? [f.q.target]).map((id) => getUnit(f.q.before, id))
    return chargePlacement(f.q.before, u, ts.length > 1 ? ts : ts[0], f.q.distance)
  }, [f.q])
  if (!models) return null
  return <Choice label={t('가장 짧게 닿는 자리로', 'Nearest spot instead')} sub={t('돌아 들어가지 않고 가까운 쪽에 붙어요', "Don't go around; engage from the near side")} onClick={() => onPick(models)} />
}

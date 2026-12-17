import { useEffect, useMemo, useRef, useState } from 'react'
import type { WeaponProfile } from '../types'
import {
  addLog,
  aiPlan,
  alive,
  applyAttack,
  applyMarkerControl,
  availableSupply,
  chargeProblem,
  autoPlaceRest,
  extent,
  facingOf,
  isRound,
  checkDeploy,
  checkLead,
  checkModelSpot,
  cohesionOf,
  checkDisengage,
  checkMove,
  clampMove,
  currentSupply,
  d6,
  disengagePenaltyApplies,
  eligibleUnits,
  engagedWith,
  finishActivation,
  getUnit,
  impactOf,
  isEngaged,
  modelsInRange,
  newGame,
  nextRound,
  other,
  pass,
  advance,
  placeUnit,
  rangedTargetProblem,
  resolveMarkers,
  specialWinLead,
  markerColor,
  checkPileInLead,
  pileInMovable,
  pileInPlacement,
  PILE_IN,
  destroyedSupply,
  rollAttack,
  rollCharge,
  rollImpact,
  scoreRound,
  roundScore,
  speedOf,
  startFirstRound,
  supplyLimit,
  updateUnit,
  weaponsFor,
  adjustCharge,
  aiReaction,
  mergeMods,
  reactionOptions,
  reactionOrder,
  rerollWith,
  resourcesReady,
  activeOptions,
  applyActive,
  afterAction,
  afterWeaponUsed,
  aiFollowUpAttack,
  remainingWeapons,
  resolveSpillover,
  placeTo,
  aiPlaceTarget,
  entryEdges,
  nearestOnSeg,
  triggerTokens,
  hasStatus,
  onCreep,
  isBurrowed,
  zergAfterAttack,
  hasFlag,
  addFlag,
  hasAbility,
  unitDist,
  removeExploded,
  missionActions,
  beginActivation,
  type ActiveOption,
  applyReaction,
  type AttackMods,
  type ImpactAbility,
  type ReactionOption,
  type Trigger,
  type AttackRoll,
  type ChargeRoll,
  type AiOption,
  type Game,
  type Model,
  type PlaceKind,
  type DeployRoute,
  deployRoutes,
  afterDeploy,
  type Side,
  type Unit,
} from '../engine'
import { useLang, useLocalize, useT } from '../LangContext'
import { josa } from '../korean'
import { RuleRefButton } from '../components/RuleRefButton'
import { StatBoxes } from '../components/card/StatBoxes'
import { WeaponTable } from '../components/card/WeaponTable'
import { SquadTable } from '../components/card/SquadTable'
import { RACE_THEME_COLORS } from '../roster/raceThemeColor'
import { DieFace } from '../roster/components/DiceHelperModal'
import { Board, type BoardHighlight, type BoardPreview } from './Board'
import { AttackDice } from './AttackDice'
import { ReactionPrompt } from './ReactionPrompt'
import { Recorder } from './gameRecord'
import { RecentCard } from './recentAction'
import { AI_DELAY, diffActivation, snapshot, type ActivationSnapshot, type AiSpeed, type RecentAction } from './recent'
import { SetupScreen, buildConfig, defaultSetup, type SetupState } from './SetupScreen'
import { RACE_DATA } from './races'

type Mode = { kind: 'deploy'; route?: DeployRoute } | { kind: 'move' | 'run' | 'disengage' | 'pilein' } | { kind: 'place'; range: number } | { kind: 'shoot'; weapon: WeaponProfile } | { kind: 'charge' } | { kind: 'melee'; weapon: WeaponProfile }

type Pending =
  | { kind: 'attack'; id: number; roll: AttackRoll; activator: string; then?: 'finish' | 'none'; queue?: ImpactAbility[] }
  | { kind: 'charge'; id: number; roll: ChargeRoll; asked?: boolean }

/** 반응 묻기 창 */
interface Prompt {
  side: Side
  trig: Trigger
  options: ReactionOption[]
  resolve: (o: ReactionOption | null) => void
}

let pendingSeq = 1

/** 시험용: ?askReact=A 면 자동으로 두는 쪽이라도 반응은 사람에게 묻는다 */
const ASK_REACT: string[] = (new URLSearchParams(window.location.search).get('askReact') ?? '').split(',')

const PHASE_LABEL: Record<string, [string, string, string]> = {
  movement: ['이동', 'Movement', '8.4'],
  assault: ['공세', 'Assault', '8.6'],
  combat: ['전투', 'Combat', '8.8'],
  control: ['득점·정리', 'Scoring', '8.9'],
  vp: ['득점·정리', 'Scoring', '8.9'],
}

const ACTIVE_PHASES = ['movement', 'assault', 'combat']

export function SimulatorApp() {
  const t = useT()
  const { lang, setLang } = useLang()
  const localize = useLocalize()
  // LangProvider가 로스터 앱 제목을 넣으므로, 그 뒤에 시뮬레이터 제목으로 덮는다
  useEffect(() => {
    const id = setTimeout(() => {
      document.title = lang === 'en' ? 'StarcraftTMG Rules Engine Simulator (Unofficial)' : 'StarcraftTMG 규칙 엔진 시뮬레이터 (비공식)'
    })
    return () => clearTimeout(id)
  }, [lang])
  const [setup, setSetup] = useState<SetupState>(defaultSetup)
  const [game, setGame] = useState<Game | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode | null>(null)
  /** 놓는 중인 모형들 (8.5.3: 대표 모형 먼저, 나머지는 하나씩). bad는 막 거절된 자리 */
  const [preview, setPreview] = useState<{ models: Model[]; ok: boolean; reason?: string; bad?: Model } | null>(null)
  /** 다음에 놓을 모형의 방향 (타원형 베이스: 돌린 뒤 놓는다). null이면 기본 방향 */
  const [nextRot, setNextRot] = useState<number | null>(null)
  /** 이동·질주·이탈 때 사용자가 고른 대표 모형 (8.5.3). null이면 아직 안 고름 */
  const [leadId, setLeadId] = useState<number | null>(null)
  /** 이번 활성화에 대열 정비를 마친 유닛 (8.8.1 1단계는 한 번만) */
  const [pileDone, setPileDone] = useState<string | null>(null)
  /** 보조 무기(SIDEARM)를 더 쓸 수 있어 활성화를 이어 가는 유닛과 이미 쓴 무기 */
  const [sidearm, setSidearm] = useState<{ uid: string; used: string[] } | null>(null)
  /** 활성 능력을 써서 활성화가 시작된 유닛 (그 유닛이 행동을 마칠 때까지 다른 유닛은 못 고른다) */
  const [acting, setActing] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [rolloff, setRolloff] = useState<{ A: number; B: number; rolling: boolean } | null>(null)
  const [vpGain, setVpGain] = useState<Record<Side, number> | null>(null)
  /** 승점 획득을 나눠 보여 주는 단계: 0 파괴한 인구수, 1 마커 점수, 2 합계 */
  const [vpStep, setVpStep] = useState(0)
  /** 반응형 능력을 쓸지 묻는 중 */
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  /** 반응을 처리하는 동안 (자동 상대가 끼어들지 않게) */
  const [gating, setGating] = useState(false)
  /** 반응 처리 중에는 화면이 다시 그려지기 전에 다음 판단을 하므로 최신 게임을 따로 들고 있는다 */
  const gameRef = useRef<Game | null>(null)
  gameRef.current = game
  /** 게임 기록 (서버에 JSON으로 올림) */
  const recorder = useRef<Recorder | null>(null)
  const [recStatus, setRecStatus] = useState<Recorder['status']>('idle')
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

  const raceName = (id: string) => t({ terran: '테란', zerg: '저그', protoss: '프로토스' }[id] ?? id, id[0].toUpperCase() + id.slice(1))
  const sideName = (s: Side) => game?.config.players[s].name ?? s
  const isAi = (s: Side) => setup.ai[s]
  const spectate = setup.ai.A && setup.ai.B

  /* ───────── 반응형 능력 (10.4): 트리거마다 활성 플레이어부터 묻는다 ───────── */
  const askSide = (side: Side, trig: Trigger, options: ReactionOption[]) =>
    new Promise<ReactionOption | null>((resolve) => setPrompt({ side, trig, options, resolve }))

  async function gate(g0: Game, trig: Trigger): Promise<{ game: Game; used: ReactionOption[] }> {
    let g = g0
    const used: ReactionOption[] = []
    for (const side of reactionOrder(g)) {
      const options = reactionOptions(g, side, trig)
      if (!options.length) continue
      const pick = isAi(side) && !ASK_REACT.includes(side) ? aiReaction(options) : await askSide(side, trig, options)
      setPrompt(null)
      if (!pick) continue
      g = applyReaction(g, pick)
      used.push(pick)
      commit(g)
      // 약화 효과를 받으면 그 유닛 쪽이 회복 등으로 반응할 수 있다
      const debuffed = pick.effect.addMod?.mod.debuff ? pick.effect.addMod.unit : pick.effect.status ? pick.effect.status.unit : null
      if (debuffed) {
        const r = await gate(g, { kind: 'debuffed', unit: debuffed })
        g = r.game
        used.push(...r.used)
      }
    }
    return { game: g, used }
  }

  const usedNote = (o: ReactionOption, step: NonNullable<AttackMods['used']>[number]['step']) => ({
    step,
    name: o.ability.name,
    source: o.sourceName,
    ko: o.summary.ko,
    en: o.summary.en,
  })

  /** 공격 선언 → (반응) → 굴림 */
  async function startAttack(g00: Game, attacker: string, target: string, weapon: WeaponProfile, kind: 'ranged' | 'melee') {
    const g0 = beginActivation(g00, attacker)
    setGating(true)
    const r = await gate(g0, { kind: 'targeted', attack: kind, attacker, target, weapon })
    let mods: AttackMods = {}
    let tgt = target
    for (const o of r.used) {
      mods = mergeMods(mods, o.effect.mods, usedNote(o, 'target'))
      if (o.effect.redirect) tgt = o.effect.redirect
    }
    commit(r.game)
    setGating(false)
    setPending({ kind: 'attack', id: pendingSeq++, roll: rollAttack(r.game, attacker, tgt, weapon, kind, Math.random, mods), activator: attacker, then: 'finish' })
  }

  /** 돌격 선언 → (반응) → 돌격 굴림 */
  async function startCharge(g00: Game, unit: string, target: string) {
    const g0 = beginActivation(g00, unit)
    setGating(true)
    const r = await gate(g0, { kind: 'chargeDeclared', unit, target })
    commit(r.game)
    setGating(false)
    setPending({ kind: 'charge', id: pendingSeq++, roll: rollCharge(r.game, unit, target) })
  }

  /** 주사위 창이 다음 단계로 넘어가기 직전 (방어·회피 굴림 직전, 피해를 받을 때) */
  async function attackStepGate(step: 'defense' | 'evade' | 'damage', roll: AttackRoll): Promise<AttackRoll | null> {
    const g0 = gameRef.current
    if (!g0) return null
    const trig: Trigger = step === 'defense' ? { kind: 'beforeArmour', roll } : step === 'evade' ? { kind: 'beforeEvade', roll } : { kind: 'damage', roll }
    setGating(true)
    const r = await gate(g0, trig)
    setGating(false)
    if (!r.used.length) return null
    let mods = roll.mods ?? {}
    for (const o of r.used) mods = mergeMods(mods, o.effect.mods, usedNote(o, step))
    const next = rerollWith(r.game, roll, mods)
    commit(r.game)
    setPending((p) => (p?.kind === 'attack' ? { ...p, roll: next } : p))
    return next
  }

  const themeVars = useMemo(() => {
    const color = (race: string) => RACE_THEME_COLORS[race] ?? '#5b9dff'
    const a = color(setup.races.A)
    let b = color(setup.races.B)
    if (b === a) b = '#f87171'
    return { '--sim-A': a, '--sim-B': b, '--sim-A-bg': `${a}22`, '--sim-B-bg': `${b}22` } as React.CSSProperties
  }, [setup.races])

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
  const [aiSpeed, setAiSpeed] = useState<AiSpeed>('normal')
  /** '한 행동씩' 보기: 다음 AI 활성화를 기다리는 중 */
  const [aiWait, setAiWait] = useState(false)
  useEffect(() => {
    if (!game) {
      actStart.current = null
      setRecent(null)
      return
    }
    const s = actStart.current
    if (!s) {
      actStart.current = snapshot(game)
      return
    }
    if ((game.actSeq ?? 0) !== s.seq || game.phase !== phaseRef.current) {
      const r = diffActivation(s, game)
      if (r) setRecent(r)
      actStart.current = snapshot(game)
      if (aiSpeed === 'step' && setup.ai[game.turn]) setAiWait(true)
    }
    phaseRef.current = game.phase
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game])
  const phaseRef = useRef<string | null>(null)

  /* ───────── 자동 상대 ───────── */
  useEffect(() => {
    if (aiSpeed === 'step' && aiWait) return
    if (!game || pending || gating || prompt || !ACTIVE_PHASES.includes(game.phase) || !setup.ai[game.turn] || game.passed.includes(game.turn)) return
    const aiSide = game.turn
    const timer = window.setTimeout(() => {
      // 능력을 쓴 유닛이 아직 활성화 중이면 그 유닛으로 행동을 잇는다
      const focus = acting && !getUnit(game, acting).activated && getUnit(game, acting).side === aiSide ? acting : undefined
      const trace: { options: AiOption[] } = { options: [] }
      const plan = aiPlan(game, aiSide, Math.random, focus, trace)
      recorder.current?.decision(game, aiSide, plan, trace.options)
      const name = (uid: string) => localize(getUnit(game, uid).card.name)
      const moved = (g0: Game, uid: string, models: Model[]) => {
        const before = getUnit(g0, uid)
        const tk = triggerTokens(placeUnit(g0, uid, models), uid, before.onField ? before.models : [])
        let x = tk.game
        for (const l of tk.lines) x = addLog(x, aiSide, l.ko, l.en)
        return x
      }
      const done = (next: Game, uid: string) => {
        setActing(null)
        void endActivation(finishActivation(afterAction(beginActivation(next, uid), uid), uid), uid)
      }
      switch (plan.kind) {
        case 'ability':
          void triggerActive(game, plan.option)
          break
        case 'pass':
          setActing(null)
          setGame(advance(pass(game, aiSide)))
          break
        case 'deploy':
          done(afterDeploy(addLog(moved(game, plan.unit, plan.models), aiSide, `${name(plan.unit)} 전개${plan.route?.kind === 'ambush' ? ' (잠복 기습)' : plan.route?.kind === 'gate' ? ` (${name(plan.route.via)}에서)` : plan.route?.kind === 'flank' ? ' (옆 경계)' : ''}`, `${name(plan.unit)} deploys`), plan.unit, plan.route ?? { kind: 'edge' }), plan.unit)
          break
        case 'move': {
          const label = game.phase === 'assault' ? ['질주', 'runs'] : ['이동', 'moves']
          const after = addLog(moved(game, plan.unit, plan.models), aiSide, `${name(plan.unit)} ${label[0]}`, `${name(plan.unit)} ${label[1]}`)
          setGating(true)
          void gate(after, { kind: 'moveEnded', unit: plan.unit }).then((r) => {
            setGating(false)
            done(r.game, plan.unit)
          })
          break
        }
        case 'mission': {
          const a = missionActions(game, getUnit(game, plan.unit)).find((x) => x.id === plan.action)
          done(a ? a.apply(game) : game, plan.unit)
          break
        }
        case 'hold':
          done(addLog(game, aiSide, `${name(plan.unit)} 위치 사수`, `${name(plan.unit)} holds`), plan.unit)
          break
        case 'shoot':
          void startAttack(game, plan.unit, plan.target, plan.weapon, 'ranged')
          break
        case 'melee':
          void startAttack(game, plan.unit, plan.target, plan.weapon, 'melee')
          break
        case 'charge':
          void startCharge(game, plan.unit, plan.target)
          break
      }
    }, AI_DELAY[aiSpeed])
    return () => window.clearTimeout(timer)
    // startAttack·startCharge는 매번 새로 만들어지지만 게임 상태만 읽는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, pending, gating, prompt, setup.ai, localize, acting, aiSpeed, aiWait])

  /* AI 대 AI 관전: 주사위·돌격·득점 창의 다음 버튼을 저절로 누른다 */
  const phase = game?.phase
  useEffect(() => {
    if (!spectate || !phase || phase === 'gameOver') return
    const iv = window.setInterval(() => {
      document.querySelector<HTMLButtonElement>('.sim-dice-actions .sim-primary:not([disabled]), .sim-panel .sim-primary:not([disabled]), .sim-center .sim-primary:not([disabled])')?.click()
    }, aiSpeed === 'fast' ? 500 : aiSpeed === 'slow' ? 2600 : 1600)
    return () => window.clearInterval(iv)
  }, [spectate, phase, aiSpeed])

  if (!game) {
    return (
      <div className="sim-app" style={themeVars}>
        <Header lang={lang} setLang={setLang} />
        <SetupScreen
          value={setup}
          onChange={setSetup}
          onStart={() => {
            const g0 = newGame(buildConfig(setup, raceName), setup.units, { A: setup.rosters?.A?.cards, B: setup.rosters?.B?.cards })
            const r = new Recorder(setup, g0)
            r.onStatus = setRecStatus
            recorder.current = r
            setGame(g0)
            setRolloff(null)
          }}
        />
      </div>
    )
  }

  const g = game
  const rawSel = selected ? getUnit(g, selected) : null
  /** 이동·질주·이탈은 대표 모형을 먼저 고른다 (8.5.3) */
  const pickLead = mode?.kind === 'move' || mode?.kind === 'run' || mode?.kind === 'disengage' || mode?.kind === 'pilein'
  const leadModel = rawSel && pickLead && leadId !== null ? rawSel.models.find((m) => m.id === leadId) : undefined
  // 고른 대표 모형을 맨 앞에 두면 엔진은 models[0]을 대표 모형으로 본다
  const sel = rawSel && leadModel ? { ...rawSel, models: [leadModel, ...rawSel.models.filter((m) => m.id !== leadModel.id)] } : rawSel
  const needLead = !!sel && pickLead && !leadModel && sel.models.length > 1
  const myTurn = ACTIVE_PHASES.includes(g.phase) && !isAi(g.turn)
  const turnSide = g.turn

  /* ───────── 행동 처리 ───────── */
  const finish = (next0: Game, uid: string) => {
    setPileDone(null)
    let next = next0
    // 번개 질주: 활성화를 끝내지 않고 다른 적에게 두 번째 돌격
    const me = next.units.find((u) => u.uid === uid)
    if (me && hasFlag(me, 'dashReady') && me.onField && alive(me)) {
      next = updateUnit(next, uid, { flags: [...(me.flags ?? []).filter((f) => f !== 'dashReady'), 'dashing'] })
      const dasher = getUnit(next, uid)
      const targets = next.units.filter((e) => e.side !== dasher.side && !chargeProblem(next, dasher, e))
      if (targets.length) {
        if (isAi(dasher.side)) {
          const tgt = [...targets].sort((a, b) => unitDist(dasher, a) - unitDist(dasher, b))[0]
          void startCharge(next, uid, tgt.uid)
        } else {
          commit(next)
          setActing(uid)
          setSelected(uid)
          setMode({ kind: 'charge' })
        }
        return
      }
    }
    setActing(null)
    clearSelection()
    void endActivation(finishActivation(afterAction(beginActivation(next, uid), uid), uid), uid)
  }

  /** 활성화를 마친 뒤의 반응 (경계 사격 등) */
  async function endActivation(g0: Game, uid: string) {
    commit(g0)
    const unit = g0.units.find((u) => u.uid === uid)
    if (!unit || !unit.onField) return
    setGating(true)
    const r = await gate(g0, { kind: 'activationEnded', unit: uid })
    setGating(false)
    commit(r.game)
    const shot = r.used.find((o) => o.effect.attack)?.effect.attack
    if (shot) setPending({ kind: 'attack', id: pendingSeq++, roll: rollAttack(r.game, shot.attacker, shot.target, shot.weapon, 'ranged'), activator: shot.attacker, then: 'none' })
    // 근접 폭발: 붙어서 근접 공격한 뒤 사라진다
    const boom = r.used.find((o) => o.effect.explode)?.effect.explode
    const bu = boom && r.game.units.find((u) => u.uid === boom.unit)
    const bw = bu && hasFlag(bu, 'explode') ? bu.card.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng === 'E') : undefined
    if (boom && bw) setPending({ kind: 'attack', id: pendingSeq++, roll: rollAttack(r.game, boom.unit, boom.target, bw, 'melee'), activator: boom.unit, then: 'none' })
  }

  /** 활성 능력 사용 (10.2): 비용을 내고 효과를 적용, 약화를 줬으면 상대가 반응할 수 있다 */
  async function triggerActive(g0: Game, o: ActiveOption) {
    let next = applyActive(beginActivation(g0, o.unit), o)
    setActing(o.unit)
    // 배치(PLACE): 자동 상대는 바로, 사람은 자리를 고른다
    if (o.place) {
      // '적 쪽으로 배치'는 자리가 정해져 있다
      if (isAi(getUnit(next, o.unit).side) || o.place.toward) {
        const models = aiPlaceTarget(next, o.place.unit, o.place.range, o.place.toward)
        if (models) next = placeUnit(next, o.place.unit, models)
      } else {
        setSelected(o.unit)
        setMode({ kind: 'place', range: o.place.range })
      }
    }
    commit(next)
    if (o.debuffs) {
      setGating(true)
      next = (await gate(next, { kind: 'debuffed', unit: o.debuffs })).game
      setGating(false)
      commit(next)
    }
    // 쓰면 활성화가 끝나는 능력 (셔틀 등)
    if (o.ends) finish(next, o.unit)
  }

  const onTapUnit = (uid: string, mid?: number, x?: number, y?: number) => {
    if (pending || gating || prompt) return
    // 보조 무기로 활성화를 이어 가는 동안은 그 유닛과 대상만 고른다
    if (sidearm && !mode && uid !== sidearm.uid) return
    if (acting && !mode && uid !== acting) return
    const u = getUnit(g, uid)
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
      if (x !== undefined && y !== undefined) onTapBoard(x, y)
      return
    }
    if (mode && sel && (mode.kind === 'shoot' || mode.kind === 'charge' || mode.kind === 'melee') && u.side !== sel.side) {
      if (mode.kind === 'shoot') {
        if (rangedTargetProblem(g, sel, u, mode.weapon)) return
        void startAttack(g, sel.uid, uid, mode.weapon, 'ranged')
      } else if (mode.kind === 'charge') {
        if (chargeProblem(g, sel, u)) return
        void startCharge(g, sel.uid, uid)
      } else {
        if (!engagedWith(g, sel).some((e) => e.uid === uid)) return
        void startAttack(g, sel.uid, uid, mode.weapon, 'melee')
      }
      setMode(null)
      return
    }
    if (!myTurn || u.side !== turnSide || u.activated || !eligibleUnits(g, turnSide).some((e) => e.uid === uid)) {
      setSelected(uid)
      setMode(null)
      setPreview(null)
      setNextRot(null)
      setLeadId(null)
      return
    }
    setSelected(uid)
    setMode(null)
    setPreview(null)
    setNextRot(null)
    setLeadId(null)
  }

  const route: DeployRoute = mode?.kind === 'deploy' ? (mode.route ?? { kind: 'edge' }) : { kind: 'edge' }
  const gateUnit = route.kind === 'gate' ? g.units.find((u) => u.uid === route.via) : undefined
  const deployHint =
    route.kind === 'ambush'
      ? { ko: '잠복 기습: 진입 경계에서 18″ 안 아무 데나 놓아요. 어떤 모형도 적 모형 10″ 안에는 못 놓아요.', en: 'Burrow Ambush: anywhere within 18″ of your Entry Edge, no model within 10″ of an enemy model.' }
      : route.kind === 'flank' && sel
        ? { ko: `${route.edge === 'L' ? '왼쪽' : '오른쪽'} 경계에서 속도 ${speedOf(sel, g)}″만큼 들어와요. 어떤 모형도 적 모형 10″ 안에는 못 놓아요.`, en: `Enter up to Speed ${speedOf(sel, g)}″ from the ${route.edge === 'L' ? 'left' : 'right'} edge, no model within 10″ of an enemy model.` }
      : gateUnit && sel
        ? { ko: `${localize(gateUnit.card.name)}의 베이스가 진입 경계예요. 그 베이스에 닿게 둔 뒤 속도 ${speedOf(sel, g)}″만큼 들어와요.`, en: `${localize(gateUnit.card.name)}'s base is the Entry Edge. Move up to Speed ${speedOf(sel, g)}″ from it.` }
        : undefined
  const placeKind: PlaceKind | null =
    mode?.kind === 'deploy' ? 'deploy' : mode?.kind === 'disengage' ? 'disengage' : mode?.kind === 'move' || mode?.kind === 'run' ? 'move' : null
  const msg = (c: { ko?: string; en?: string }) => (lang === 'en' ? c.en : c.ko)

  /** 놓은 모형이 다 차면 유닛 전체를 다시 검사한다 */
  const setPlaced = (models: Model[], reason?: string) => {
    if (!sel || !placeKind) return
    if (models.length < sel.models.length) return setPreview({ models, ok: false, reason })
    const check = placeKind === 'deploy' ? checkDeploy(g, sel, models, route) : placeKind === 'disengage' ? checkDisengage(g, sel, models) : checkMove(g, sel, models)
    setPreview({ models, ok: check.ok, reason: check.ok ? undefined : msg(check) })
  }

  /** 판 가장자리 너머를 누르면 베이스가 판 안에 들어오게 살짝 당긴다 */
  const inBoard = (m: Model): Model => {
    if (!sel) return m
    const { w, h } = g.config.board
    const { ex, ey } = extent(m, sel.base)
    return { ...m, x: Math.min(w - ex, Math.max(ex, m.x)), y: Math.min(h - ey, Math.max(ey, m.y)) }
  }

  function onTapBoard(x: number, y: number) {
    if (sel && mode?.kind === 'pilein' && !needLead && !pending) return pileInTap(x, y)
    if (sel && mode?.kind === 'place' && !pending) {
      const models = placeTo(g, sel.uid, x, y, mode.range)
      if (!models) return setPreview({ models: [], ok: false, reason: t('그 자리에는 놓을 수 없어요.', "Can't be set there.") })
      setPreview(null)
      setMode(null)
      commit(addLog(placeUnit(g, sel.uid, models), sel.side, `${localize(sel.card.name)} 배치(${mode.range})`, `${localize(sel.card.name)} PLACE (${mode.range})`))
      return
    }
    if (!sel || !placeKind || pending || needLead) return
    const placed = preview?.models ?? []
    if (placed.length >= sel.models.length) return
    if (placed.length === 0) {
      // 1단계: 대표 모형 (8.5.3 / 8.5.5)
      const speed = speedOf(sel, g)
      const { w, h } = g.config.board
      let lead: Model
      if (placeKind === 'deploy') {
        // 대표 모형 앞쪽 끝이 진입 경계에서 속도보다 깊이 들어가지 않게 맞춘다
        const rot = nextRot ?? facingOf(sel.side)
        const { ex, ey } = extent({ x, y, rot }, sel.base)
        if (gateUnit) {
          // 아군 베이스가 진입 경계: 그 베이스에서 속도만큼
          const c = gateUnit.models[0]
          const reach = speed + gateUnit.base.a + Math.max(ex, ey)
          const d = Math.hypot(x - c.x, y - c.y)
          const k = d > reach ? reach / d : 1
          lead = inBoard({ id: sel.models[0].id, x: c.x + (x - c.x) * k, y: c.y + (y - c.y) * k, rot })
        } else if (route.kind === 'flank') {
          const xx = route.edge === 'L' ? Math.max(ex, Math.min(x, speed - ex)) : Math.min(w - ex, Math.max(x, w - speed + ex))
          lead = { id: sel.models[0].id, x: xx, y: Math.min(h - ey, Math.max(ey, y)), rot }
        } else {
          // 가장 가까운 진입 경계 선분에서 depth 안으로 당긴다 (전개 카드의 진입 경계)
          const depth = route.kind === 'ambush' ? 18 : speed
          const p0 = { x: Math.min(w - ex, Math.max(ex, x)), y: Math.min(h - ey, Math.max(ey, y)) }
          let best: { q: { x: number; y: number }; d: number; pad: number } | null = null
          for (const s of entryEdges(g, sel.side)) {
            const q = nearestOnSeg(p0, s)
            const pad = s.n.x ? ex : ey
            const d = Math.hypot(p0.x - q.x, p0.y - q.y)
            if (!best || d + pad < best.d + best.pad) best = { q, d, pad }
          }
          const lim = best ? Math.max(0, depth - best.pad) : Infinity
          const k = best && best.d > lim ? lim / best.d : 1
          const pp = best && k < 1 ? { x: best.q.x + (p0.x - best.q.x) * k, y: best.q.y + (p0.y - best.q.y) * k } : p0
          lead = { id: sel.models[0].id, x: Math.min(w - ex, Math.max(ex, pp.x)), y: Math.min(h - ey, Math.max(ey, pp.y)), rot }
        }
      } else {
        const { dx, dy } = clampMove(sel, x, y, speed)
        lead = inBoard({ ...sel.models[0], x: sel.models[0].x + dx, y: sel.models[0].y + dy, rot: nextRot ?? sel.models[0].rot })
      }
      const check = checkLead(g, sel, lead, placeKind, route)
      if (!check.ok) return setPreview({ models: [], ok: false, reason: msg(check), bad: lead })
      return setPlaced([lead])
    }
    // 2단계: 나머지 모형을 대표 모형의 대형 거리 안에 하나씩 (4.4)
    const lead = placed[0]
    // 원 밖을 누르면 원 쪽으로 당긴다 (타원형은 긴 쪽만큼 여유를 두고, 정확한 판정은 검사에 맡긴다)
    const reach = cohesionOf(sel) + (isRound(sel.base) ? 0 : sel.base.a)
    const d = Math.hypot(x - lead.x, y - lead.y)
    const k = d > reach ? reach / d : 1
    const rot = nextRot ?? placed[placed.length - 1].rot
    const m = inBoard({ id: sel.models[placed.length].id, x: lead.x + (x - lead.x) * k, y: lead.y + (y - lead.y) * k, rot })
    const check = checkModelSpot(g, sel, placed, m, lead)
    if (!check.ok) return setPreview({ models: placed, ok: false, reason: msg(check), bad: m })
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
    const name = localize(sel.card.name)
    setGame(addLog(placeUnit(g, sel.uid, preview.models), sel.side, `${name} 대열 정비`, `${name} piles in`))
    setPileDone(sel.uid)
    setMode(null)
    setPreview(null)
    setLeadId(null)
  }

  const autoRest = () => {
    if (!sel || !preview?.models.length) return
    const all = autoPlaceRest(g, sel, preview.models)
    setPlaced(all, all.length < sel.models.length ? t('남은 모형을 놓을 자리가 없어요. 대표 모형을 다른 곳에 놓아 보세요.', 'No room for the remaining models. Try another spot for the leading model.') : undefined)
  }

  /** 마지막으로 놓은 모형을 제자리에서 돌린다 (타원형 베이스). 이동이면 대표 모형의 회전도 이동 거리에 들어간다 */
  const rotateLast = (delta: number) => {
    if (!sel || !placeKind || !preview?.models.length) return
    const placed = preview.models
    const i = placed.length - 1
    const m = { ...placed[i], rot: (placed[i].rot ?? 0) + delta }
    const check = i === 0 ? checkLead(g, sel, m, placeKind, route) : checkModelSpot(g, sel, placed.slice(0, -1), m, placed[0])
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

  const undoPlace = () => {
    const placed = preview?.models ?? []
    if (placed.length <= 1) return setPreview(null)
    setPlaced(placed.slice(0, -1))
  }

  const confirmPlacement = () => {
    if (!sel || !mode || !preview?.ok || preview.models.length < sel.models.length) return
    const name = localize(sel.card.name)
    let next = placeUnit(g, sel.uid, preview.models)
    const tk = triggerTokens(next, sel.uid, sel.onField ? sel.models : [])
    next = tk.game
    for (const l of tk.lines) next = addLog(next, sel.side, l.ko, l.en)
    if (mode.kind === 'deploy') {
      next = afterDeploy(next, sel.uid, route)
      const via = route.kind === 'ambush' ? t(' (잠복 기습)', ' (Burrow Ambush)') : route.kind === 'flank' ? t(' (옆 경계)', ' (side edge)') : gateUnit ? t(` (${localize(gateUnit.card.name)}에서)`, ` (from ${localize(gateUnit.card.name)})`) : ''
      next = addLog(next, sel.side, `${name} 전개${via}`, `${name} deploys${via}`)
    }
    if (mode.kind === 'move') next = addLog(next, sel.side, `${name} 이동`, `${name} moves`)
    if (mode.kind === 'run') next = addLog(next, sel.side, `${name} 질주`, `${name} runs`)
    if (mode.kind === 'disengage') {
      const penalty = disengagePenaltyApplies(g, sel)
      next = updateUnit(next, sel.uid, { disengaged: penalty })
      next = addLog(next, sel.side, `${name} 이탈${penalty ? ' (이번 공세 단계 사격·돌격 불가)' : ''}`, `${name} disengages${penalty ? ' (no shooting or charging this Assault Phase)' : ''}`)
    }
    if (mode.kind === 'deploy') finish(next, sel.uid)
    else void finishMove(next, sel.uid)
  }

  /** 이동·질주·이탈을 마친 뒤 (오메가 망: 예비 병력으로 복귀) */
  async function finishMove(next: Game, uid: string) {
    setGating(true)
    const r = await gate(next, { kind: 'moveEnded', unit: uid })
    setGating(false)
    finish(r.game, uid)
  }

  const hold = () => {
    if (!sel) return
    const name = localize(sel.card.name)
    finish(addLog(g, sel.side, `${name} 위치 사수`, `${name} holds`), sel.uid)
  }

  const onAttackDone = async (roll: AttackRoll, activator: string, queue: ImpactAbility[] = [], then: 'finish' | 'none' = 'finish') => {
    const a = localize(getUnit(g, roll.attacker).card.name)
    const d = localize(getUnit(g, roll.target).card.name)
    const what = roll.kind === 'impact' ? ['충격', 'Impact'] : roll.kind === 'melee' ? ['근접 공격', 'melee'] : ['사격', 'shoots']
    const supplyBefore = currentSupply(getUnit(g, roll.target))
    recorder.current?.attack(g, roll)
    actStart.current?.attacks.push({ attacker: roll.attacker, target: roll.target, damage: roll.totalDamage, removed: roll.removed, kind: roll.kind })
    let next = applyAttack(g, roll)
    if (roll.baseWeapon && roll.kind !== 'impact') next = afterWeaponUsed(next, roll.attacker, roll.baseWeapon)
    // 갑충탄: 공격 뒤 사라진다
    next = removeExploded(next, roll.attacker)
    // 공격 뒤 지속 능력 (역병 탄약, 쇠약 발톱 등)
    const za = zergAfterAttack(next, roll)
    next = za.game
    for (const l of za.lines) next = addLog(next, getUnit(g, roll.attacker).side, l.ko, l.en)
    // 템플릿 전이 (8.7.6)
    const spill = resolveSpillover(next, roll)
    next = spill.game
    for (const l of spill.lines) next = addLog(next, getUnit(g, roll.attacker).side, l.ko, l.en)
    next = addLog(
      next,
      getUnit(g, roll.attacker).side,
      `${a} → ${d} ${what[0]}: 피해 ${roll.totalDamage}, ${roll.removed}기 제거`,
      `${a} ${what[1]} ${d}: ${roll.totalDamage} damage, ${roll.removed} removed`,
    )
    setPending(null)
    // 공격을 모두 처리한 직후, 인구수가 줄었을 때의 반응
    setGating(true)
    commit(next)
    for (const uid of za.debuffed) next = (await gate(next, { kind: 'debuffed', unit: uid })).game
    next = (await gate(next, { kind: 'attackDone', roll, removed: roll.removed })).game
    if (currentSupply(getUnit(next, roll.target)) < supplyBefore) next = (await gate(next, { kind: 'supplyReduced', unit: roll.target })).game
    setGating(false)
    // 돌격 뒤 충격 굴림이 더 남았으면 이어서
    if (queue.length) {
      const [first, ...rest] = queue
      commit(next)
      setPending({ kind: 'attack', id: pendingSeq++, roll: rollImpact(next, roll.attacker, roll.target, first), activator, then: 'finish', queue: rest })
      return
    }
    // 반응으로 한 공격: 누구의 활성화도 끝내지 않는다
    if (then === 'none') {
      commit(next)
      return
    }
    // 보조 무기 (11장 SIDEARM): 다른 무기와 별개로 더 쓸 수 있다. 쓸 무기가 남았으면 활성화를 이어 간다
    const used = [...(sidearm?.uid === activator ? sidearm.used : []), ...(roll.weapon ? [roll.weapon.id] : [])]
    const me = getUnit(next, activator)
    // 자동 상대: 남은 무기로 쓸 만한 공격이 있으면 바로 이어서 한다
    if (roll.kind !== 'impact' && isAi(me.side) && me.onField) {
      const plan = aiFollowUpAttack(next, activator, used)
      if (plan && (plan.kind === 'shoot' || plan.kind === 'melee')) {
        setSidearm({ uid: activator, used })
        void startAttack(next, activator, plan.target, plan.weapon, plan.kind === 'shoot' ? 'ranged' : 'melee')
        return
      }
    }
    if (roll.kind !== 'impact' && !isAi(me.side) && me.onField && remainingWeapons(next, me, used).length) {
      commit(next)
      setSidearm({ uid: activator, used })
      setSelected(activator)
      setMode(null)
      return
    }
    setSidearm(null)
    finish(next, activator)
  }

  const onChargeDone = async (roll: ChargeRoll, asked?: boolean) => {
    const unit = getUnit(g, roll.unit)
    const name = localize(unit.card.name)
    const tname = localize(getUnit(g, roll.target).card.name)
    // 돌격 거리 주사위를 굴린 뒤의 반응 (거리 +1, 주사위 하나 더)
    if (!asked) {
      setGating(true)
      const r = await gate(g, { kind: 'chargeRolled', roll })
      setGating(false)
      if (r.used.length) {
        let nr = roll
        for (const o of r.used) {
          if (!o.effect.charge) continue
          const extra = o.effect.charge.extraDie ? d6(Math.random) : undefined
          nr = adjustCharge(r.game, nr, {
            bonus: o.effect.charge.bonus,
            extraDie: extra,
            note: {
              ko: `${o.sourceName.ko} · ${o.ability.name.ko}: ${extra ? `주사위 하나 더 → ${extra}` : `돌격 거리 +${o.effect.charge.bonus}`}`,
              en: `${o.sourceName.en} · ${o.ability.name.en}: ${extra ? `extra die → ${extra}` : `+${o.effect.charge.bonus} Charge Distance`}`,
            },
          })
        }
        commit(r.game)
        setPending({ kind: 'charge', id: pendingSeq++, roll: nr, asked: true })
        return
      }
    }
    const g1 = gameRef.current ?? g
    if (!roll.success || !roll.models) {
      setPending(null)
      finish(addLog(g1, unit.side, `${name} → ${tname} 돌격 실패`, `${name} fails to charge ${tname}`), unit.uid)
      return
    }
    let next = addLog(placeUnit(g1, unit.uid, roll.models), unit.side, `${name} → ${tname} 돌격 성공`, `${name} charges ${tname}`)
    // 화염 벽을 지나거나 옆에 끝나면 명중, 충격은 못 한다
    const tk = triggerTokens(next, unit.uid, unit.models)
    next = tk.game
    for (const l of tk.lines) next = addLog(next, unit.side, l.ko, l.en)
    // 돌격 성공 직후의 반응 (테란 돌격: 충격(1) 4+)
    setPending(null)
    setGating(true)
    commit(next)
    const r = await gate(next, { kind: 'chargeDone', unit: unit.uid, target: roll.target })
    next = r.game
    setGating(false)
    // 폭발 돌격 (갑충탄): 돌격 대상에게 근접 공격한 뒤 사라진다
    const exw = hasAbility(unit, 'Explosive Charge') ? unit.card.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng === 'E') : undefined
    if (exw && getUnit(next, unit.uid).onField) {
      next = addFlag(next, unit.uid, 'explode')
      commit(next)
      setPending({ kind: 'attack', id: pendingSeq++, roll: rollAttack(next, unit.uid, roll.target, exw, 'melee'), activator: unit.uid, then: 'finish' })
      return
    }
    // 번개 질주의 두 번째 돌격은 충격을 다시 하지 않는다
    const impacts = tk.noImpact || hasFlag(unit, 'dashing') || !getUnit(next, unit.uid).onField ? [] : [impactOf(unit), ...r.used.map((o) => o.effect.impact?.impact)].filter((x): x is ImpactAbility => !!x)
    if (impacts.length) {
      const [first, ...rest] = impacts
      commit(next)
      setPending({ kind: 'attack', id: pendingSeq++, roll: rollImpact(next, unit.uid, roll.target, first), activator: unit.uid, then: 'finish', queue: rest })
      return
    }
    finish(next, unit.uid)
  }

  /* ───────── 화면 조각 ───────── */
  const phaseBar = (
    <div className="sim-phasebar">
      <span className="sim-round">
        {t(`${g.round}/${g.config.mission.side.length}라운드`, `Round ${g.round}/${g.config.mission.side.length}`)}
      </span>
      {(['movement', 'assault', 'combat', 'control'] as const).map((p) => {
        const order = ['rolloff', 'movement', 'assault', 'combat', 'control', 'vp', 'gameOver']
        const cur = order.indexOf(g.phase === 'vp' ? 'control' : g.phase)
        const idx = order.indexOf(p)
        return (
          <span key={p} className={`sim-phase ${cur === idx ? 'is-on' : cur > idx ? 'is-done' : ''}`}>
            {t(PHASE_LABEL[p][0], PHASE_LABEL[p][1])}
          </span>
        )
      })}
      <span className="sim-vp">
        <b className="sim-vp-A">{g.vp.A}</b> : <b className="sim-vp-B">{g.vp.B}</b>
      </span>
    </div>
  )
  /** 준비된 카드 자원 (10.5) */
  const resAbbr = (s: Side) => RACE_DATA.find((r) => r.race === g.config.players[s].race)?.resourceLabel.abbr ?? 'CP'
  const cardBar =
    g.cards && (g.cards.A.length > 0 || g.cards.B.length > 0) ? (
      <div className="sim-cardbar">
        <span className="sim-cardbar-label">{t('준비된 카드 자원', 'Ready resources')}</span>
        {(['A', 'B'] as const).map((s) =>
          g.cards![s].length ? (
            <span key={s} className={`sim-cardbar-side sim-side-${s}`} title={g.cards![s].map((c) => `${localize(c.card.name)}${c.ready ? '' : ' ✕'}`).join(', ')}>
              {sideName(s)} <b>{resourcesReady(g, s)}</b>/{g.cards![s].reduce((n, c) => n + c.card.resource, 0)} {resAbbr(s)}
            </span>
          ) : null,
        )}
      </div>
    ) : null

  const targetable: string[] =
    sel && mode
      ? g.units
          .filter((u) => u.side !== sel.side && u.onField && alive(u))
          .filter((u) =>
            mode.kind === 'shoot'
              ? !rangedTargetProblem(g, sel, u, mode.weapon)
              : mode.kind === 'charge'
                ? !chargeProblem(g, sel, u)
                : mode.kind === 'melee'
                  ? engagedWith(g, sel).some((e) => e.uid === u.uid)
                  : false,
          )
          .map((u) => u.uid)
      : []

  const highlight: BoardHighlight =
    sel && placeKind && preview?.models.length
      ? { kind: 'cohesion', lead: preview.models[0], base: sel.base, dist: cohesionOf(sel), label: `${t('대형', 'Coherency')} ${cohesionOf(sel)}″` }
      : sel && mode?.kind === 'deploy'
      ? gateUnit
        ? { kind: 'move', unit: gateUnit, radius: speedOf(sel, g) }
        : route.kind === 'flank'
          ? null
          : { kind: 'deploy', side: sel.side, depth: route.kind === 'ambush' ? 18 : speedOf(sel, g) }
      : sel && pickLead && !needLead
        ? { kind: 'move', unit: sel, radius: mode?.kind === 'pilein' ? PILE_IN : speedOf(sel, g) }
        : sel && mode?.kind === 'shoot' && mode.weapon.stat.rng !== 'E'
          ? { kind: 'range', unit: sel, range: mode.weapon.stat.rng }
          : null

  const boardPreview: BoardPreview | null = sel && preview ? { unit: sel, models: preview.models, ok: true, bad: preview.bad } : null

  const actionButtons = () => {
    if (!sel || !myTurn || sel.side !== turnSide || sel.activated || !eligibleUnits(g, turnSide).some((e) => e.uid === sel.uid)) return null
    const engaged = isEngaged(g, sel)
    const btn = (label: string, m: Mode | 'hold', disabled = false, why?: string) => (
      <button
        key={label}
        type="button"
        className={`btn sim-act ${mode && m !== 'hold' && mode.kind === m.kind && (!('weapon' in m) || ('weapon' in mode && mode.weapon === m.weapon)) && (!('route' in m) || JSON.stringify(m.route) === JSON.stringify('route' in mode ? mode.route : undefined)) ? 'is-on' : ''}`}
        disabled={disabled}
        title={why}
        onClick={() => {
          setPreview(null)
          setNextRot(null)
          setLeadId(null)
          if (m === 'hold') hold()
          else setMode(m)
        }}
      >
        {label}
      </button>
    )
    const siege = hasStatus(sel, 'SIEGE MODE')
    const burrowed = isBurrowed(sel)
    const burrowWhy = t('잠복 중에는 이동·질주·이탈·위치 사수만 해요.', 'While BURROWED: only Move, Run, Disengage and Hold.')
    const siegeWhy = t('공성 모드에서는 이동·이탈·질주·돌격을 못 해요.', 'No Move/Disengage/Run/Charge in Siege Mode.')
    const abilityBtns = activeOptions(g, sel.uid).map((o) => (
      <button key={o.id} type="button" className="btn sim-act sim-ability" disabled={gating} onClick={() => void triggerActive(g, o)}>
        <b>{localize(o.ability.name)}</b>
        <small>
          {localize(o.summary)} · {o.cost ? `${o.cost} ${resAbbr(sel.side)}` : t('무료', 'free')}
        </small>
      </button>
    ))
    const withAbilities = (list: React.ReactNode[]) => [...abilityBtns, ...list]
    if (g.phase === 'movement') {
      if (!sel.onField)
        return withAbilities(deployRoutes(g, sel).map((r) =>
          r.kind === 'edge'
            ? btn(t('전개', 'Deploy'), { kind: 'deploy', route: r })
            : r.kind === 'ambush'
              ? btn(t('전개: 잠복 기습 (18″)', 'Deploy: Burrow Ambush (18″)'), { kind: 'deploy', route: r })
              : r.kind === 'flank'
                ? btn(t(`전개: ${r.edge === 'L' ? '왼쪽' : '오른쪽'} 경계 (${localize(g.cards![sel.side].find((c) => c.key === r.card)!.card.name)} 소모)`, `Deploy: ${r.edge === 'L' ? 'left' : 'right'} edge (exhausts ${localize(g.cards![sel.side].find((c) => c.key === r.card)!.card.name)})`), { kind: 'deploy', route: r })
                : btn(t(`전개: ${localize(getUnit(g, r.via).card.name)}에서`, `Deploy: from ${localize(getUnit(g, r.via).card.name)}`), { kind: 'deploy', route: r }),
        ))
      return withAbilities(
        engaged
          ? [btn(t('이탈', 'Disengage'), { kind: 'disengage' }, siege, siege ? siegeWhy : undefined), btn(t('위치 사수', 'Hold'), 'hold')]
          : [btn(t('이동', 'Move'), { kind: 'move' }, siege, siege ? siegeWhy : undefined), btn(t('위치 사수', 'Hold'), 'hold')],
      )
    }
    if (sidearm?.uid === sel.uid) {
      const rest = remainingWeapons(g, sel, sidearm.used)
      return [
        ...rest.map((w) => {
          const any = g.phase === 'combat' ? engagedWith(g, sel).length > 0 : g.units.some((u) => u.side !== sel.side && !rangedTargetProblem(g, sel, u, w))
          return btn(
            g.phase === 'combat' ? t(`근접 공격: ${localize(w.name)}`, `Fight: ${localize(w.name)}`) : t(`사격: ${localize(w.name)}`, `Shoot: ${localize(w.name)}`),
            g.phase === 'combat' ? { kind: 'melee', weapon: w } : { kind: 'shoot', weapon: w },
            !any,
          )
        }),
        <button
          key="end"
          type="button"
          className="btn sim-act"
          onClick={() => {
            setSidearm(null)
            finish(g, sel.uid)
          }}
        >
          {t('활성화 끝내기', 'End activation')}
        </button>,
      ]
    }
    if (g.phase === 'assault') {
      const shots = weaponsFor(sel, 'Assault').map((w) => {
        const any = g.units.some((u) => u.side !== sel.side && !rangedTargetProblem(g, sel, u, w))
        return btn(t(`사격: ${localize(w.name)}`, `Shoot: ${localize(w.name)}`), { kind: 'shoot', weapon: w }, !any || burrowed, burrowed ? burrowWhy : undefined)
      })
      const canCharge = !siege && !burrowed && g.units.some((u) => u.side !== sel.side && !chargeProblem(g, sel, u))
      return withAbilities([
        ...shots,
        btn(t('돌격', 'Charge'), { kind: 'charge' }, !canCharge, siege ? siegeWhy : burrowed ? burrowWhy : undefined),
        btn(t('질주', 'Run'), { kind: 'run' }, engaged || siege, siege ? siegeWhy : undefined),
        btn(t('위치 사수', 'Hold'), 'hold'),
        // 임무 행동 (수확, 파괴 공작): 일반 행동 대신
        ...missionActions(g, sel).map((a) => (
          <button key={a.id} type="button" className="btn sim-act sim-ability" disabled={gating} onClick={() => finish(a.apply(g), sel.uid)}>
            <b>{t('임무 행동', 'Mission action')}</b>
            <small>{localize(a.label)}</small>
          </button>
        )),
      ])
    }
    if (g.phase === 'combat') {
      const canPile = pileDone !== sel.uid && sel.models.some((m) => pileInMovable(g, sel, m))
      return withAbilities([
        btn(
          pileDone === sel.uid ? t('대열 정비 끝', 'Piled in') : t('대열 정비 (선택)', 'Pile in (optional)'),
          { kind: 'pilein' },
          !canPile,
          pileDone === sel.uid ? undefined : t('모든 모형이 적과 베이스가 닿아 있어 움직일 모형이 없어요.', 'Every model is in base contact, so none can move.'),
        ),
        ...weaponsFor(sel, 'Combat').map((w) =>
          btn(t(`근접 공격: ${localize(w.name)}`, `Fight: ${localize(w.name)}`), { kind: 'melee', weapon: w }, burrowed, burrowed ? t('잠복 중에는 근접 공격을 못 해요. 대열 정비를 하면 잠복이 풀려요.', 'BURROWED units cannot fight. Pile in to unburrow first.') : undefined),
        ),
        ...(burrowed && weaponsFor(sel, 'Combat').length ? [btn(t('공격하지 않기', 'Do not attack'), 'hold')] : []),
      ])
    }
    return null
  }

  const modeHelp = (): { ko: string; en: string; ref: string } | null => {
    if (sel && sidearm?.uid === sel.uid && !mode)
      return {
        ko: '보조 무기는 다른 무기와 따로 한 번 더 쓸 수 있어요. 쏠 무기를 고르거나 활성화를 끝내세요.',
        en: 'A SIDEARM can be used on top of the other weapon. Pick it or end the activation.',
        ref: '11',
      }
    if (!sel || !mode) return null
    switch (mode.kind) {
      case 'place':
        return {
          ko: `배치(${mode.range}): 대표 모형을 ${mode.range}″ 안 어디든 눌러 내려놓으세요. 경로는 상관없고, 나머지 모형은 대형 안에 놓여요.`,
          en: `PLACE (${mode.range}): tap anywhere within ${mode.range}″ for the leading model. No path needed; the rest are set in Coherency.`,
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
        return { ko: `원 안을 눌러 대표 모형이 갈 곳을 고르세요 (속도 ${speedOf(sel, g)}″). 흐리게 보이는 나머지 모형은 다시 놓이니 지금 자리는 무시해도 돼요. 적 1″ 안에서는 끝낼 수 없어요.`, en: `Tap inside the ring (Speed ${speedOf(sel, g)}″). You cannot end within 1″ of an enemy.`, ref: mode.kind === 'run' ? '8.7.1' : '8.5.3' }
      case 'disengage':
        if (needLead) return { ko: '먼저 이 유닛의 모형 하나를 눌러 대표 모형으로 고르세요. 이탈하면 이어지는 공세 단계에 사격과 돌격을 못 해요.', en: 'First tap one of this unit’s models to make it the leading model. A unit that Disengages cannot shoot or charge in the following Assault Phase.', ref: '8.5.4' }
        return { ko: '교전 범위 밖으로 물러날 자리를 고르세요. 이탈하면 이어지는 공세 단계에 사격과 돌격을 못 해요.', en: 'Pick where to fall back. A unit that Disengages cannot shoot or charge in the following Assault Phase.', ref: '8.5.4' }
      case 'shoot':
        return { ko: '빨간 고리 안(사거리)에 있는 적 유닛을 누르세요. 사거리 안의 모형만 주사위를 굴려요.', en: 'Tap an enemy unit within the red rings. Only models in range roll.', ref: '8.7.3' }
      case 'charge':
        return { ko: `돌격할 적 유닛을 누르세요. 속도 ${speedOf(sel, g)} + D6 안에 교전 범위(1″)까지 닿으면 성공해요. 시야는 필요 없어요.`, en: `Tap the unit to charge. Speed ${speedOf(sel, g)} + D6 must reach Engagement Range (1″). No line of sight needed.`, ref: '8.7.7' }
      case 'melee':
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
  if (g.phase === 'rolloff') {
    const roll = () => {
      setRolloff({ A: 0, B: 0, rolling: true })
      window.setTimeout(() => {
        let a = d6(Math.random)
        let b = d6(Math.random)
        while (a === b) {
          a = d6(Math.random)
          b = d6(Math.random)
        }
        setRolloff({ A: a, B: b, rolling: false })
      }, 700)
    }
    const winner: Side | null = rolloff && !rolloff.rolling ? (rolloff.A > rolloff.B ? 'A' : 'B') : null
    const begin = (goFirst: Side) => {
      if (!winner) return
      let next = addLog(g, winner, `굴림 대결 승리 (${rolloff!.A} : ${rolloff!.B}), ${sideName(goFirst)}부터 활성화`, `Wins the roll-off (${rolloff!.A}:${rolloff!.B}); ${sideName(goFirst)} activates first`)
      next = startFirstRound(next, winner, goFirst)
      setGame(next)
    }
    return (
      <div className="sim-app" style={themeVars}>
        <Header lang={lang} setLang={setLang} />
        {phaseBar}
        <div className="sim-center">
          <h2>{t('선공 마커 정하기', 'First Player Marker')}</h2>
          <p>
            {t(
              '두 플레이어가 주사위를 하나씩 굴려 높은 쪽이 선공 마커를 가져요. 선공 마커를 가진 쪽이 이동 단계에서 누가 먼저 활성화할지 정해요.',
              'Each player rolls a die; the higher result takes the First Player Marker and decides who activates first in the Movement Phase.',
            )}{' '}
            <RuleRefButton num="8.2">8.2</RuleRefButton>
          </p>
          <div className="sim-rolloff">
            {(['A', 'B'] as Side[]).map((s) => (
              <div key={s} className={`sim-rolloff-side ${winner === s ? 'is-winner' : ''}`}>
                <span className={`sim-die-big sim-die-${s} ${rolloff?.rolling ? 'is-rolling' : ''}`}>
                  {rolloff && !rolloff.rolling ? <DieFace value={rolloff[s]} /> : <span>?</span>}
                </span>
                <b>{sideName(s)}</b>
              </div>
            ))}
          </div>
          {!winner ? (
            <button type="button" className="btn sim-primary" onClick={roll} disabled={rolloff?.rolling}>
              {t('굴림 대결', 'Roll off')}
            </button>
          ) : isAi(winner) ? (
            <>
              <p>{t(`${josa(sideName(winner), '이/가')} 이겨 먼저 움직이기로 했어요.`, `${sideName(winner)} wins and goes first.`)}</p>
              <button type="button" className="btn sim-primary" onClick={() => begin(winner)}>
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

  let panel: React.ReactNode
  if (pending?.kind === 'attack') {
    panel = (
      <AttackDice
        key={pending.id}
        game={g}
        roll={pending.roll}
        beforeStep={attackStepGate}
        busy={gating || !!prompt}
        onDone={() => void onAttackDone(pending.roll, pending.activator, pending.queue, pending.then)}
      />
    )
  } else if (pending?.kind === 'charge') {
    panel = <ChargeView key={pending.id} game={g} roll={pending.roll} still={pending.asked} busy={gating || !!prompt} onDone={() => void onChargeDone(pending.roll, pending.asked)} />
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
        <button
          type="button"
          className="btn sim-primary"
          onClick={() => {
            const next = applyMarkerControl(g, markers)
            setVpGain(roundScore(next).total)
            setVpStep(0)
            setGame(next)
          }}
        >
          {t('다음: 승점 획득', 'Next: score VPs')}
        </button>
      </div>
    )
  } else if (g.phase === 'vp' && vpGain) {
    const cardLines = localize(g.config.mission.side.scoring).split('\n')
    const killText = cardLines[0]
    const markerText = cardLines.slice(1)
    const score = roundScore(g)
    const sum = (s: Side, kind: 'kill' | 'marker') => score.lines.filter((l) => l.side === s && l.kind === kind).reduce((n, l) => n + l.vp, 0)
    const vpTabs = [
      { label: t('파괴한 인구수', 'Supply destroyed'), count: `${sum('A', 'kill')} : ${sum('B', 'kill')}` },
      { label: t('마커 점수', 'Markers'), count: `${sum('A', 'marker')} : ${sum('B', 'marker')}` },
      { label: t('합계', 'Total'), count: `${vpGain.A} : ${vpGain.B}` },
    ]
    const sideHead = (s: Side, n: number) => (
      <div className="sim-vp-col-head">
        {side(s)} <span>{t(s === 'A' ? '청색' : '적색', s === 'A' ? 'Blue' : 'Red')}</span>
        <b>+{n}</b>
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
            <p className="sim-help">
              {t(
                '이번 라운드에 상대 유닛의 현재 인구수가 줄어든 만큼 승점이에요. 유닛이 완전히 파괴되지 않아도 남은 모형 수가 아래 분대 칸으로 내려가면 인구수가 줄어요.',
                'Score the enemy current supply lost this round. A unit need not be destroyed: dropping to a lower squad tier lowers its supply.',
              )}
            </p>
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
                              {x.unit.models.length === 0 ? t(' (파괴)', ' (destroyed)') : t(` (지금 ${x.unit.models.length}기)`, ` (${x.unit.models.length} left)`)}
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
            <p className="sim-help">
              {score.manual
                ? t('이 임무의 마커 점수는 특수 행동·구역이 필요해 자동 계산하지 않아요. 합계에서 직접 더하세요.', 'This mission’s marker points need special actions or zones, so add them yourself in Total.')
                : t('방금 정한 점령 결과에 임무 카드 조건을 적용해요.', 'The mission card is applied to the control just decided.')}
            </p>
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
                  {sideHead(s, vpGain[s])}
                  <ul>
                    <li>
                      <span>{t('파괴한 인구수', 'Supply destroyed')}</span>
                      <b>+{sum(s, 'kill')}</b>
                    </li>
                    <li>
                      <span>{t('마커 점수', 'Markers')}</span>
                      <b>+{sum(s, 'marker')}</b>
                    </li>
                  </ul>
                </div>
              ))}
            </div>
            <div className="sim-vp-steppers">
              {(['A', 'B'] as Side[]).map((s) => (
                <div key={s} className="sim-stepper">
                  {side(s)}
                  <button type="button" className="btn" onClick={() => setVpGain({ ...vpGain, [s]: Math.max(0, vpGain[s] - 1) })}>
                    −
                  </button>
                  <span>+{vpGain[s]}</span>
                  <button type="button" className="btn" onClick={() => setVpGain({ ...vpGain, [s]: vpGain[s] + 1 })}>
                    +
                  </button>
                </div>
              ))}
            </div>
            <p className="sim-help">{t('다른 효과로 승점이 바뀌면 여기서 고치세요.', 'Adjust here if other effects change the VPs.')}</p>
            {(() => {
              const lead = specialWinLead(g)
              const a = g.vp.A + vpGain.A
              const b = g.vp.B + vpGain.B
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
            <button
              type="button"
              className="btn sim-primary"
              onClick={() => {
                let next = addLog(scoreRound(g, vpGain, score.lines), null, `${g.round}라운드 승점 +${vpGain.A} : +${vpGain.B}`, `Round ${g.round} VPs +${vpGain.A} : +${vpGain.B}`)
                if (next.phase !== 'gameOver') {
                  const r = nextRound(next, Math.random)
                  next = addLog(
                    r.game,
                    r.game.firstPlayer,
                    r.rolloff ? `승점이 같아 굴림 대결 (${r.rolloff.A}:${r.rolloff.B}), 선공 마커` : '승점이 적어 선공 마커',
                    r.rolloff ? `Tied VPs, roll-off (${r.rolloff.A}:${r.rolloff.B}), First Player` : 'Fewer VPs: First Player',
                  )
                }
                setVpGain(null)
                setVpStep(0)
                setGame(next)
              }}
            >
              {t('승점 반영 → 정리 및 갱신 → 다음 라운드', 'Apply → Cleanup → next round')}
            </button>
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
        <p className="sim-help">
          {(() => {
            const lead = specialWinLead(g)
            const wiped = (['A', 'B'] as Side[]).find((s) => !g.units.some((u) => u.side === s && u.models.length > 0))
            if (wiped) return t(`${josa(sideName(wiped), '은/는')} 전장과 예비 병력에 남은 유닛이 없어 게임이 끝났어요. 남은 쪽이 승점 +10을 받아요.`, `${sideName(wiped)} has no units left, so the game ends; the survivor scores +10.`)
            if (lead !== null && Math.abs(g.vp.A - g.vp.B) >= lead) return t(`임무 카드의 특수 승리 조건: 승점 ${lead}점 이상 앞서 게임이 바로 끝났어요.`, `Mission special winning condition: a ${lead}+ VP lead ends the game.`)
            return t(`마지막 ${g.config.mission.side.length}라운드가 끝났어요.`, `The final round ${g.config.mission.side.length} is over.`)
          })()}{' '}
          <RuleRefButton num="8.9.3">8.9.3</RuleRefButton>
        </p>
        <button type="button" className="btn sim-primary" onClick={() => { setGame(null); clearSelection() }}>
          {t('새 게임', 'New game')}
        </button>
      </div>
    )
  } else {
    const help = modeHelp() ?? phaseHelp()
    const acts = actionButtons()
    const eligible = eligibleUnits(g, turnSide)
    panel = (
      <div className="sim-panel-body">
        <div className={`sim-turn sim-turn-${turnSide}`}>
          {t(`${sideName(turnSide)} 차례`, `${sideName(turnSide)} to act`)}
          {isAi(turnSide) && <span className="sim-thinking"> · {t('자동으로 고르는 중…', 'thinking…')}</span>}
          <span className="sim-supply">
            {t('보급품 한도', 'Supply limit')} {fmt(supplyLimit(g))}
          </span>
        </div>
        <p className="sim-help">
          {lang === 'en' ? help.en : help.ko} <RuleRefButton num={help.ref}>{help.ref}</RuleRefButton>
        </p>
        {myTurn && eligible.length === 0 && (
          <AutoPass
            key={`${g.round}-${g.phase}-${g.log.length}`}
            text={onlyPassReason(g, turnSide)}
            onPass={() => {
              setGame(advance(pass(g, turnSide)))
              clearSelection()
            }}
          />
        )}
        {myTurn && !sel && eligible.length > 0 && (
          <div className="sim-unit-chips">
            {eligible.map((u) => (
              <button key={u.uid} type="button" className="btn sim-chip" onClick={() => onTapUnit(u.uid)}>
                {localize(u.card.name)} {u.models.length}
                {!u.onField ? t(' · 예비', ' · reserve') : ''}
              </button>
            ))}
          </div>
        )}
        {sel && <UnitSummary unit={sel} game={g} />}
        {acts && <div className="sim-acts">{acts}</div>}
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
              {!needLead && (
                <button type="button" className="btn" onClick={() => { setPreview(null); setLeadId(null) }}>
                  {t('대표 모형 다시 고르기', 'Choose another leading model')}
                </button>
              )}
              <button type="button" className="btn" onClick={() => { setMode(null); setPreview(null); setLeadId(null) }}>
                {t('건너뛰기', 'Skip')}
              </button>
            </div>
          </div>
        )}
        {sel && placeKind && !pending && (
          <PlacementSteps
            unit={sel}
            kind={placeKind}
            needLead={needLead}
            canRepick={pickLead && !needLead && sel.models.length > 1 && !preview?.models.length}
            onRepick={() => setLeadId(null)}
            placed={preview?.models ?? []}
            ok={!!preview?.ok}
            reason={preview?.reason}
            onAuto={autoRest}
            onUndo={undoPlace}
            onRotate={isRound(sel.base) ? undefined : rotateLast}
            onRotateNext={isRound(sel.base) ? undefined : rotateNext}
            nextRot={currentRot()}
            onReset={() => setPreview(null)}
            onConfirm={confirmPlacement}
            leadHint={deployHint}
          />
        )}
        <div className="sim-row sim-row-end">
          {sel && !sidearm && !acting && (
            <button type="button" className="btn" onClick={clearSelection}>
              {t('선택 취소', 'Deselect')}
            </button>
          )}
          {myTurn && eligible.length > 0 && g.phase !== 'combat' && !sidearm && !acting && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setGame(advance(pass(g, turnSide)))
                clearSelection()
              }}
            >
              {t('패스', 'Pass')}
            </button>
          )}
        </div>
        <Log game={g} rec={recStatus} />
      </div>
    )
  }

  return (
    <div className="sim-app" style={themeVars}>
      <Header lang={lang} setLang={setLang} />
      {phaseBar}
      {cardBar}
      <div className="sim-layout">
        <div className="sim-board-wrap">
          <Board
            game={g}
            recent={pending ? null : recent}
            selected={selected}
            highlight={pending ? null : highlight}
            preview={pending ? null : boardPreview}
            targetable={pending ? [] : targetable}
            showControl
            onTapBoard={onTapBoard}
            lead={leadModel && sel ? { uid: sel.uid, id: leadModel.id } : null}
            templates={pending?.kind === 'attack' ? pending.roll.template?.shapes : undefined}
            targeting={!pending && (mode?.kind === 'shoot' || mode?.kind === 'charge' || mode?.kind === 'melee')}
            loose={
              leadModel && sel
                ? { uid: sel.uid, ids: sel.models.filter((m) => m.id !== leadModel.id && !(mode?.kind === 'pilein' && !pileInMovable(g, sel, m))).map((m) => m.id) }
                : null
            }
            onTapUnit={onTapUnit}
          />
        </div>
        <div className="sim-panel">
          <RecentCard
            recent={recent}
            sideName={sideName}
            speed={aiSpeed}
            onSpeed={(v) => {
              setAiSpeed(v)
              setAiWait(false)
            }}
            showSpeed={setup.ai.A || setup.ai.B}
            waiting={aiWait}
            onNext={() => setAiWait(false)}
          />
          {panel}
        </div>
      </div>
      {prompt && (
        <ReactionPrompt
          game={gameRef.current ?? g}
          side={prompt.side}
          sideName={sideName(prompt.side)}
          sideColor={(themeVars as Record<string, string>)[`--sim-${prompt.side}`]}
          trig={prompt.trig}
          options={prompt.options}
          onPick={(o) => {
            const r = prompt.resolve
            setPrompt(null)
            r(o)
          }}
        />
      )}
    </div>
  )
}

function Header({ lang, setLang }: { lang: string; setLang: (l: 'ko' | 'en') => void }) {
  const t = useT()
  return (
    <header className="sim-header">
      <a className="sim-back" href="../">
        ←
      </a>
      <span className="sim-title">{t('규칙 엔진 시뮬레이터', 'Rules engine simulator')}</span>
      <span className="sim-beta">beta</span>
      <button type="button" className="btn" onClick={() => setLang(lang === 'ko' ? 'en' : 'ko')}>
        {lang === 'ko' ? 'EN' : '한국어'}
      </button>
    </header>
  )
}

/** 위쪽을 0°로, 시계 방향 각도 */
const facingDeg = (rot: number) => ((Math.round((rot * 180) / Math.PI + 90) % 360) + 360) % 360

/** 방향을 보여 주는 작은 타원 */
function FacingIcon({ base, rot, side }: { base: { a: number; b: number }; rot: number; side: Side }) {
  const k = 10 / Math.max(base.a, base.b)
  const deg = (rot * 180) / Math.PI
  return (
    <svg className="sim-facing-icon" style={{ color: `var(--sim-${side})` }} viewBox="-12 -12 24 24" width={28} height={28} aria-hidden>
      <g transform={`rotate(${deg})`}>
        <ellipse rx={base.a * k} ry={base.b * k} fill="var(--sim-base)" stroke="currentColor" strokeWidth={1.2} />
        <circle cx={base.a * k * 0.6} r={2} fill="currentColor" />
      </g>
    </svg>
  )
}

/** 모형 놓기 단계 안내: 대표 모형 먼저, 나머지는 대형 거리 안에 하나씩 (8.5.3, 8.5.5, 4.4) */
function PlacementSteps(props: {
  unit: Unit
  kind: PlaceKind
  needLead: boolean
  canRepick: boolean
  onRepick: () => void
  placed: Model[]
  ok: boolean
  reason?: string
  onAuto: () => void
  onUndo: () => void
  onRotate?: (delta: number) => void
  onRotateNext?: (delta: number) => void
  nextRot: number
  onReset: () => void
  onConfirm: () => void
  /** 전개 경로에 따른 1단계 안내 */
  leadHint?: { ko: string; en: string }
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
      </div>
    )
  return (
    <div className="sim-confirm sim-place">
      <ol className="sim-place-steps">
        <li className={step1 ? 'is-on' : 'is-done'}>
          <b>{t('1단계 · 대표 모형', 'Step 1 · Leading model')}</b>{' '}
          {kind === 'deploy'
            ? props.leadHint
              ? t(props.leadHint.ko, props.leadHint.en)
              : t(`판 밖에서 진입 경계에 닿게 둔 뒤 속도 ${speed}″만큼 들어와요. 자리를 누르세요.`, `Starts off the table touching your entry edge and moves up to Speed ${speed}″. Tap a spot.`)
            : t(`고른 대표 모형을 속도 ${speed}″ 안에서 옮길 자리를 누르세요.`, `Tap a spot within Speed ${speed}″ for the chosen leading model.`)}{' '}
          <RuleRefButton num={kind === 'deploy' ? '8.5.5' : '8.5.3'}>{kind === 'deploy' ? '8.5.5' : '8.5.3'}</RuleRefButton>
          {props.canRepick && (
            <button type="button" className="btn sim-repick" onClick={props.onRepick}>
              {t('대표 모형 다시 고르기', 'Choose another leading model')}
            </button>
          )}
        </li>
        {n > 1 && (
          <li className={step1 ? '' : complete ? 'is-done' : 'is-on'}>
            <b>
              {t('2단계 · 나머지 모형', 'Step 2 · Other models')} {Math.max(0, placed.length - 1)}/{n - 1}
            </b>{' '}
            {t(
              `대표 모형의 ${coh}″ 안(점선 원)에 베이스 전체가 들어오게 하나씩 놓아요. 겹치거나 적 1″ 안이면 안 돼요.`,
              `Place them one by one wholly within ${coh}″ of the leading model (dashed ring), not overlapping and not within 1″ of an enemy.`,
            )}{' '}
            <RuleRefButton num="4.4">4.4</RuleRefButton>
          </li>
        )}
      </ol>
      {props.onRotateNext && (
        <div className="sim-facing">
          {!complete && (
            <div className="sim-facing-row">
              <FacingIcon base={unit.base} rot={props.nextRot} side={unit.side} />
              <span>
                {step1 ? t('대표 모형 방향', 'Leading model facing') : t('다음 모형 방향', 'Next model facing')} {facingDeg(props.nextRot)}°
              </span>
              <button type="button" className="btn" onClick={() => props.onRotateNext?.(-Math.PI / 12)} aria-label={t('왼쪽으로 15° 돌리기', 'Rotate 15° left')}>
                ↺
              </button>
              <button type="button" className="btn" onClick={() => props.onRotateNext?.(Math.PI / 12)} aria-label={t('오른쪽으로 15° 돌리기', 'Rotate 15° right')}>
                ↻
              </button>
            </div>
          )}
          {!step1 && props.onRotate && (
            <div className="sim-facing-row">
              <span className="sim-facing-label">{t('방금 놓은 모형 돌리기', 'Turn the model just placed')}</span>
              <button type="button" className="btn" onClick={() => props.onRotate?.(-Math.PI / 12)} aria-label={t('방금 놓은 모형 왼쪽으로 15°', 'Turn last model 15° left')}>
                ↺
              </button>
              <button type="button" className="btn" onClick={() => props.onRotate?.(Math.PI / 12)} aria-label={t('방금 놓은 모형 오른쪽으로 15°', 'Turn last model 15° right')}>
                ↻
              </button>
            </div>
          )}
          <p className="sim-note">
            {t(
              '타원형 베이스예요. 방향을 먼저 정하고 누르면 그 방향으로 놓여요. 이동 중 대표 모형을 돌리면 베이스 끝이 움직인 거리도 속도에 들어가요.',
              'Oval base: set the facing first, then tap to place it that way. Turning the leading model while moving counts the distance its base edge travels against Speed.',
            )}
          </p>
        </div>
      )}
      {reason && <p className="sim-bad">{reason}</p>}
      {complete && ok && !reason && <p className="sim-good">{t('모든 모형이 대형을 유지해요.', 'All models are in coherency.')}</p>}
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
      </div>
    </div>
  )
}

const STATUS_KO: Record<string, string> = { STATIONARY: '정지', HIDDEN: '은신', BURROWED: '잠복', 'SIEGE MODE': '공성 모드', INFESTATION: '감염' }
const STAT_KO: Record<string, string> = { spd: '속도', hit: '명중', arm: '방어', rng: '사거리' }

/** 유닛 상태·강화·약화 */
function StatusChips({ unit, game }: { unit: Unit; game: Game }) {
  const t = useT()
  const localize = useLocalize()
  const chips: { label: string; bad?: boolean }[] = []
  for (const s of unit.statuses ?? []) chips.push({ label: t(STATUS_KO[s] ?? s, s), bad: s === 'INFESTATION' })
  if (onCreep(game, unit)) chips.push({ label: t('점막 위', 'ON CREEP') })
  for (const m of unit.mods ?? []) chips.push({ label: `${localize(m.name)}: ${t(STAT_KO[m.stat], m.stat)} ${m.debuff ? '-' : '+'}${m.x}`, bad: m.debuff })
  if (!chips.length) return null
  return (
    <div className="sim-status-chips">
      {chips.map((c, i) => (
        <span key={i} className={`sim-status ${c.bad ? 'is-bad' : ''}`}>
          {c.label}
        </span>
      ))}
    </div>
  )
}

function UnitSummary({ unit, game }: { unit: Unit; game: Game }) {
  const t = useT()
  const localize = useLocalize()
  const weapons = weaponsFor(unit, game.phase === 'combat' ? 'Combat' : 'Assault')
  return (
    <div className="game-card sim-unit-card">
      <div className="sim-unit-card-head">
        <span className={`sim-side-dot sim-side-${unit.side}`} />
        {localize(unit.card.name)} · {t(`${unit.models.length}기, 인구수 ${currentSupply(unit)}`, `${unit.models.length} models, supply ${currentSupply(unit)}`)}
        {unit.damage > 0 && <span className="sim-dmg"> · {t(`피해 마커 ${unit.damage}`, `damage ${unit.damage}`)}</span>}
      </div>
      <StatusChips unit={unit} game={game} />
      <StatBoxes unit={unit.card} />
      {weapons.length > 0 && <WeaponTable rows={weapons.map((w) => ({ weapon: w }))} />}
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

function ChargeView({ game, roll, onDone, still, busy }: { game: Game; roll: ChargeRoll; onDone: () => void; still?: boolean; busy?: boolean }) {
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
  const target = getUnit(game, roll.target)
  const speed = roll.distance - Math.max(roll.die, roll.extraDie ?? 0) - (roll.bonus ?? 0)
  const usedDie = Math.max(roll.die, roll.extraDie ?? 0)
  return (
    <div className="sim-panel-body">
      <h3>
        {localize(unit.card.name)} → {localize(target.card.name)} {t('돌격', 'Charge')} <RuleRefButton num="8.7.7">8.7.7</RuleRefButton>
      </h3>
      <p className="sim-help">
        {t(
          `대표 모형이 대상의 교전 범위(1″)까지 가려면 ${roll.need.toFixed(1)}″가 필요해요. 돌격 거리는 속도 ${speed} + D6이에요.`,
          `The leading model needs ${roll.need.toFixed(1)}″ to reach Engagement Range (1″). Charge distance is Speed ${speed} + D6.`,
        )}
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
        <button type="button" className="btn sim-primary" disabled={busy} onClick={onDone}>
          {roll.success && impactOf(unit) ? t('충격 굴림 →', 'Impact roll →') : t('확인', 'OK')}
        </button>
      )}
    </div>
  )
}

const REC_LABEL: Record<Recorder['status'], [string, string]> = {
  idle: ['', ''],
  saving: ['서버에 저장 중', 'Saving to server'],
  saved: ['서버에 저장됨', 'Saved to server'],
  signedOut: ['로그인하면 서버에 저장돼요', 'Sign in to save to server'],
  error: ['서버 저장 실패 (다시 시도함)', 'Save failed (will retry)'],
}

function Log({ game, rec }: { game: Game; rec: Recorder['status'] }) {
  const t = useT()
  const { lang } = useLang()
  const entries = game.log.slice(-12).reverse()
  if (!entries.length) return null
  return (
    <div className="sim-log">
      <div className="sim-log-head">
        {t('기록', 'Log')}
        {rec !== 'idle' && <span className={`sim-rec sim-rec-${rec}`}>{t(...REC_LABEL[rec])}</span>}
      </div>
      {entries.map((e, i) => (
        <div key={i} className={`sim-log-line ${e.side ? `sim-log-${e.side}` : ''}`}>
          {lang === 'en' ? e.en : e.ko}
        </div>
      ))}
    </div>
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


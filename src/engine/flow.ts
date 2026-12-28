/**
 * 게임 진행 흐름: 공격·돌격·활성화 마무리·자동 상대의 한 활성화·득점과 다음 라운드.
 * 화면(React) 없이 돌아가며, 사람이 고르거나 주사위를 보여 줘야 하는 곳은 FlowHooks로 열어 둔다.
 * 시뮬레이터 화면도, 브라우저 없는 자동 대전도 이 함수들을 쓴다. 무작위는 모두 engineRng를 거친다.
 */
import { setComboQuiet } from './combos'
import type { WeaponProfile } from '../types'
import { aiAfterAction, aiFollowUpAttack, aiPlan, exposure, PTS_REF, type AiOption, type AiPlan } from './ai'
import { droneScore, markCreepCharge, universalCarrier } from './cards'
import { abilityEvade, nonLethal, addFlag, impactImmune, isHidden, afterAction, afterWeaponUsed, aiPlaceTarget, applyActive, placeTo, hasAbility, hasFlag, operationalEfficiency, triggerTokens, type ActiveOption } from './abilities'
import { adjustCharge, allocateDamage, applyAttack, casualtyChoice, applyDirectDamage, chargeProblem, hitsArmTarget, hitsEvade, hitsRollText, impactOf, rerollWith, rollAttack, rollCharge, rollImpact, rollSpillAttack, spillLine } from './attack'
import { withDamageSource } from './damageLog'
import { parseTarget } from '../roster/combatCalc'
import {
  addLog,
  currentSupply,
  d6,
  finishActivation,
  getUnit,
  placeUnit,
  resolveMarkers,
  updateUnit,
} from './game'
import { aiParam, aiPickWeights } from './aiParams'
import { measureThink, timed, timedAsync, type AiTiming } from './aiTiming'
import { learnedEval } from './evalFeatures'
import { EVAL_WEIGHTS } from './evalWeights'
import { EVAL_DIFF_WEIGHTS } from './evalDiffWeights'
import { pickFeatures, pickScore } from './pickFeatures'
import { PICK_WEIGHTS } from './pickWeights'
import { setDamageListener } from './damageLog'
import { alive, unitDist } from './geometry'
import { removeExploded } from './protoss'
import { isDivide, quarterTally } from './missions'
import { planReactions } from './cardPlan'
import { aiReaction, cardPressure, applyReaction, instantBlocked, spentBlocked, mergeMods, pinReactionPay, reactionOptions, reactionOrder, type ReactionOption, type Trigger } from './reactions'
import { decisionRng, engineRng, seeded, setDecisionRng, setEngineRng } from './rng'
import { bestImpactSplit, impactSplitOptions, type ImpactSplit } from './impactSplit'
import { abilityCmd, applyCommand, currentCommand, pendingDash, reactAnswer, type ChoiceEntry, type Cmd } from './commands'
import type { AttackMods, AttackRoll, ChargeRoll, FlamePick, Game, ImpactAbility, Model, PendingHit, Phase, Side } from './types'
import { beginActivation, modelPts, setInfested, zergAfterAttack } from './zerg'

export type GateStep = 'defense' | 'evade' | 'damage'
/** 방어·회피·피해 직전의 반응을 처리하고 바뀐 굴림을 돌려준다 (바뀐 게 없으면 null) */
export type StepGate = (step: GateStep, roll: AttackRoll) => Promise<AttackRoll | null>

/** 해결된 공격 (유닛별 통계용) */
export interface AttackEvent {
  round: number
  phase: Game['phase']
  kind: AttackRoll['kind']
  attacker: string
  target: string
  weapon: string | null
  damage: number
  removed: number
  /** 대상의 인구수 변화 */
  supplyBefore: number
  supplyAfter: number
}

export interface FlowHooks {
  /** 반응형 능력을 고른다. 없으면 자동 상대처럼 고른다 */
  ask?: (side: Side, trig: Trigger, options: ReactionOption[], game: Game) => Promise<ReactionOption | null> | ReactionOption | null
  /** 중간 상태가 바뀔 때 (화면 갱신) */
  onGame?: (game: Game) => void
  /** 공격 굴림을 보여 주고 단계를 넘긴다. 단계마다 stepGate를 불러야 한다. 없으면 바로 끝까지 */
  showAttack?: (game: Game, roll: AttackRoll, stepGate: StepGate) => Promise<AttackRoll>
  /** 돌격 굴림을 보여 준다 (반응 뒤 다시 보여 줄 때 again) */
  showCharge?: (game: Game, roll: ChargeRoll, again: boolean) => Promise<void>
  /** 반응을 묻는 동안 (화면에서 다른 입력을 막는다) */
  busy?: (on: boolean) => void
  /** 돌격한 모형이 판 위에서 움직인 뒤 (화면: 이동을 보여 줄 동안 기다린다, 충격 굴림 창은 그다음) */
  afterChargeMove?: (game: Game) => Promise<void>
  /** 자동 상대가 능력(배치 등)을 쓴 뒤 다음 행동 전에 잠깐 쉰다: 판에서 따로 보이게 */
  beat?: () => Promise<void>
  onAttack?: (e: AttackEvent, roll: AttackRoll) => void
  /** timing: 그 판단에 걸린 시간 (aiTiming.ts, 진짜 판의 판단만) */
  onDecision?: (game: Game, side: Side, plan: AiPlan, options: AiOption[], timing?: AiTiming) => void
  /** 반응형 능력을 쓴 뒤 (자동 대전: 반응으로 막은 피해를 쓴 유닛 몫으로) */
  onReaction?: (game: Game, used: ReactionOption, trig: Trigger) => void
  /** 반응형 능력·카드 능력을 쓴 순간 (화면: 상대가 쓴 것이면 판에서 따로 비추고 알린다). 효과를 적용한 판과 함께 */
  showUse?: (game: Game, use: UseShow) => Promise<void>
  /**
   * 공격 굴림이 아닌 명중 X(Y)·피해 (단계 끝 추적 미사일·폭풍·담즙, 능력·카드·토큰): 주사위 창이 없어 판에서 따로 보여 준다.
   * 굴리기 전(start)과 피해를 적용한 직후(result, 판을 그리기 전) 두 번. game은 그 순간의 판 (result는 피해 전 판)
   */
  showHits?: (game: Game, hit: HitShow) => Promise<void>
  /** 자동 상대가 고른 행동을 바꾼다 (자동 대전의 반사실 실험용: 같은 시드로 다른 선택을 강제). null이면 그대로 */
  override?: (game: Game, side: Side, plan: AiPlan, options: AiOption[]) => AiPlan | null
  /** 명령·반응 답을 고를 때마다 (선택 기록: commands.ts) */
  onChoice?: (e: ChoiceEntry) => void
  /**
   * 돌격 이동을 자동으로 마친 뒤 사람이 모형 자리를 직접 고칠 기회 (8.7.7 4단계). 고친 자리를 돌려주면 그 자리로, null이면 자동 자리 그대로.
   * 이 훅이 있으면 답(고친 자리 또는 null)을 기록에 { p } 한 줄로 남긴다 (다시 돌릴 때는 다음 줄이 { p }면 그것을 쓴다).
   */
  placeCharge?: (side: Side, q: ChargeFixAsk) => Promise<Model[] | null> | Model[] | null
  /**
   * 사상자를 방어자가 고른다 (8.7.4 5단계, 8.7.5). 고를 여지가 있을 때만 묻는다 (casualtyChoice).
   * 뺄 모형 id를 뺀 차례대로 돌려주고, null이면 자동. 이 훅이 있으면 답을 기록에 { k } 한 줄로 남긴다
   */
  pickCasualties?: (side: Side, q: CasualtyAsk) => Promise<number[] | null> | number[] | null
  /**
   * 자동 상대의 판단(aiThink)을 다른 곳(화면: Web Worker)에서 계산한다. 화면이 멈추지 않게.
   * null이면 여기서 가볍게 (한 수 앞 보기 없이) 계산한다: 화면에서 오래 계산하면 창이 멈춘다
   */
  think?: (game: Game, side: Side, focus?: string) => Promise<AiThought | null>
}

/** 자동 상대의 한 번 판단: 가중치 추첨(sampled), 한 수 앞 보기까지 거친 선택(picked), 후보 전체 */
export interface AiThought {
  sampled: AiPlan
  picked: AiPlan
  options: AiOption[]
  /** 판단에 걸린 시간 (진짜 판의 판단만: aiTiming.ts) */
  timing?: AiTiming
}

/** 사상자 고르기 질문: 공격을 적용하기 직전의 판과 굴림 */
export interface CasualtyAsk {
  game: Game
  roll: AttackRoll
}

/** 방어자에게 사상자를 묻는다 (고를 여지가 없거나 훅이 없으면 null = 자동) */
async function askCasualties(h: FlowHooks, g: Game, roll: AttackRoll): Promise<number[] | null> {
  if (!h.pickCasualties || !casualtyChoice(g, roll)) return null
  const side = getUnit(g, roll.target).side
  const ids = await h.pickCasualties(side, { game: g, roll })
  h.onChoice?.({ k: { side, ids } })
  return ids
}

/** 반응·카드 능력을 쓴 순간의 안내 (showUse) */
export interface UseShow {
  side: Side
  /** 능력을 쓴 유닛 (카드 능력이면 없음) */
  unit?: string
  /** 효과를 받은 유닛 */
  about?: string
  /** 출처 (유닛 또는 카드 이름) · 능력 이름 · 한 줄 효과 */
  source: { ko: string; en: string }
  name: { ko: string; en: string }
  summary: { ko: string; en: string }
  /** 반응 / 카드에 적힌 능력 / 유닛 능력(비용을 카드로 냄) */
  kind: 'reaction' | 'card' | 'ability'
  /** 이번에 소모된 전술 카드 (능력이 적힌 카드, 비용으로 낸 카드) */
  spent: { key: string; name: { ko: string; en: string } }[]
}

/** 공격 아닌 명중·피해 안내 (showHits) */
export interface HitShow {
  stage: 'start' | 'result'
  /** 효과를 낸 쪽 (기록의 쪽) */
  side: Side | null
  /** 효과를 낸 유닛 (모르면 null) */
  src: string | null
  target: string
  label: { ko: string; en: string }
  /** 명중 X(Y)의 X (없으면 방어 굴림 없는 피해) */
  x?: number
  dmg: number
  /** 단계가 끝날 때 생긴 효과면 그 단계 (공세 단계 종료 시 추적 미사일 등) */
  phaseEnd: Phase | null
  /** result: 준 피해, 없앤 모형 수, 유닛 파괴, 굴림 요약 */
  total?: number
  removed?: number
  destroyed?: boolean
  detail?: { ko: string; en: string }
}

/** before → after 사이에 준비 → 소모로 바뀐 카드 */
export function spentCards(before: Game, after: Game, side: Side): UseShow['spent'] {
  const was = new Map((before.cards?.[side] ?? []).map((c) => [c.key, c.ready]))
  return (after.cards?.[side] ?? []).filter((c) => !c.ready && was.get(c.key) === true).map((c) => ({ key: c.key, name: c.card.name }))
}

/** 돌격 뒤 자리 조정에 필요한 것: before는 돌격 이동 전 판, game은 자동 자리로 옮긴 판 */
export interface ChargeFixAsk {
  before: Game
  game: Game
  unit: string
  target: string
  /** 다중 대상 돌격이면 대상 모두 (target이 첫 대상) */
  targets?: string[]
  distance: number
  /** 자동 자리가 가장 가까운 자리 대신 돌아 들어가 경합하게 된 마커 번호들 */
  aim?: number[]
}

const say = (g: Game, side: Side | null, l: { ko: string; en: string }) => addLog(g, side, l.ko, l.en)

/* ───────── 반응 (10.4) ───────── */

/** 트리거마다 활성 플레이어부터 반응을 묻는다. 약화를 받은 유닛 쪽은 이어서 반응할 수 있다 */
export async function gate(h: FlowHooks, g0: Game, trig: Trigger): Promise<{ game: Game; used: ReactionOption[]; blocked: ReactionOption[]; spent: ReactionOption[] }> {
  let g = g0
  const used: ReactionOption[] = []
  const blocked: ReactionOption[] = []
  const spent: ReactionOption[] = []
  for (const side of reactionOrder(g)) {
    const options = reactionOptions(g, side, trig)
    if (!options.length) {
      // 반응 불가(INSTANT) 무기: 쓸 수 있었을 반응을 알려 준다 (묻지 않아 빠뜨린 줄 알지 않게)
      const no = instantBlocked(g, side, trig)
      if (no.length) {
        blocked.push(...no)
        const names = (l: 'ko' | 'en') => no.map((o) => `${o.sourceName[l]} ${o.ability.name[l]}`).join(', ')
        g = addLog(g, side, `반응 불가 무기라 ${names('ko')} 못 씀`, `INSTANT weapon: cannot use ${names('en')}`)
        continue
      }
      // 이번 활성화에 이미 반응을 썼다 (10.4): 쓸 수 있었을 반응을 알려 준다 (사용자 2026-12-24: 수혈을 쓰니 폭파가 안 나와 헷갈림)
      const sp = spentBlocked(g, side, trig)
      if (sp.length) {
        spent.push(...sp)
        const names = (l: 'ko' | 'en') => sp.map((o) => `${o.sourceName[l]} ${o.ability.name[l]}`).join(', ')
        g = addLog(g, side, `이번 활성화에 반응을 이미 써서 ${names('ko')} 못 씀`, `Already used a Reaction this Activation: cannot use ${names('en')}`)
      }
      continue
    }
    h.busy?.(true)
    const pick0 = h.ask ? await h.ask(side, trig, options, g) : await aiReactionLook(g, side, trig, planReactions(g, side, options))
    const pick = pick0 && pinReactionPay(g, pick0)
    h.busy?.(false)
    h.onChoice?.({ r: reactAnswer(side, pick) })
    if (!pick) continue
    const before = g
    g = applyReaction(g, pick)
    used.push(pick)
    h.onReaction?.(g, pick, trig)
    h.onGame?.(g)
    if (h.showUse && g !== before)
      await h.showUse(g, {
        side,
        unit: pick.unit,
        about: pick.about,
        source: pick.sourceName,
        name: pick.ability.name,
        summary: pick.summary,
        kind: 'reaction',
        spent: spentCards(before, g, side),
      })
    // 반응이 낸 명중 X(Y) (광자 과충전, 폭파): 그 자리에서 방어 굴림 전 반응을 묻고 굴린다
    g = await drainHits(h, g)
    const debuffed = pick.effect.addMod?.mod.debuff ? pick.effect.addMod.unit : pick.effect.status ? pick.effect.status.unit : null
    if (debuffed) {
      const r = await gate(h, g, { kind: 'debuffed', unit: debuffed })
      g = r.game
      used.push(...r.used)
    }
  }
  return { game: g, used, blocked, spent }
}

export const blockedNotes = (bs: ReactionOption[], step: NonNullable<AttackMods['blocked']>[number]['step'], why?: 'spent'): NonNullable<AttackMods['blocked']> =>
  bs.map((o) => ({ step, name: o.ability.name, source: o.sourceName, ...(why ? { why } : {}) }))
const withBlocked = (mods: AttackMods, notes: NonNullable<AttackMods['blocked']>): AttackMods => (notes.length ? { ...mods, blocked: [...(mods.blocked ?? []), ...notes] } : mods)

/* ───────── 명중 X(Y)·공격 아닌 피해 (11장 HITS X (Y): 8.7.4 3~4단계) ───────── */

/** 쌓아 둔 명중 X(Y)·피해를 차례로 처리한다 (game.deferHits 동안 능력·카드·토큰이 쌓은 것) */
export async function drainHits(h: FlowHooks, g0: Game): Promise<Game> {
  let g = g0
  while (g.pendingHits?.length) {
    const [p, ...rest] = g.pendingHits
    g = await hitsFlow(h, { ...g, pendingHits: rest.length ? rest : undefined }, p)
  }
  return g
}

/**
 * 명중 X(Y) 하나: 방어 굴림 직전 반응 (갑피·보병 장갑 등) → 방어 굴림 → (회피) → 피해 배분 전 반응 (수혈·생명 유지 등) → 피해 → 인구수 감소 반응.
 * 방어 굴림이 없는 피해(direct)는 피해 배분 전 반응부터. 반응의 단계 제한은 효과가 난 단계로 본다 (공세 단계 종료 시 효과)
 */
async function hitsFlow(h: FlowHooks, g0: Game, p: PendingHit): Promise<Game> {
  const g = await hitsFlow0(h, g0, p)
  const u = g.units.find((x) => x.uid === p.uid)
  return p.uninfest && u && u.models.length ? setInfested(g, p.uid, false) : g
}

async function hitsFlow0(h: FlowHooks, g0: Game, p: PendingHit): Promise<Game> {
  const t0 = g0.units.find((u) => u.uid === p.uid)
  if (!t0 || !t0.onField || !alive(t0)) return g0
  if (p.nonLethal) return nonLethalFlow(h, g0, p)
  const phase = g0.phase
  // 단계 끝에 생긴 효과(사이오닉 폭풍 등)는 활성화 밖: 반응은 선공 마커를 가진 쪽부터 (FAQ abilities-16)
  let g: Game = { ...g0, phase: p.phase, ...(p.phase !== phase ? { outside: true } : {}) }
  const back = (x: Game): Game => ({ ...x, phase, outside: g0.outside })
  const shown: Omit<HitShow, 'stage'> = { side: p.side, src: p.src, target: p.uid, label: p.label, ...(p.x !== undefined ? { x: p.x } : {}), dmg: p.dmg, phaseEnd: p.phase !== phase ? p.phase : null }
  if (h.showHits) await h.showHits(g0, { stage: 'start', ...shown })
  const attacker = p.src && g.units.some((u) => u.uid === p.src) ? p.src : p.uid
  const base: AttackRoll = {
    kind: 'impact',
    hitsOf: p.label,
    attacker,
    target: p.uid,
    weapon: null,
    models: 0,
    perModel: 0,
    hitTarget: 7,
    hitDice: [],
    surge: null,
    hits: p.x ?? 0,
    surged: 0,
    armTarget: hitsArmTarget(g, t0),
    defDice: [],
    evade: null,
    evadeReason: { ko: '', en: '' },
    damagePer: p.dmg,
    pierce: false,
    damageDice: 0,
    totalDamage: 0,
    priorMarker: t0.damage,
    removed: 0,
    newMarker: t0.damage,
  }
  let mods: AttackMods = {}
  let total = p.dmg
  let text = { ko: '', en: '' }
  if (p.x !== undefined && p.x > 0) {
    // 명중 X(Y)도 공격 굴림처럼 주사위 창에서 방어 → 회피 → 피해를 한 단계씩 보여 준다 (사용자 2026-12-20: 충격 굴림처럼).
    // 명중 굴림은 없다(바로 명중 X개). 주사위는 처음 필요할 때 한 번만 굴리고, 반응으로 바뀌면 같은 주사위로 다시 계산한다
    const x = p.x
    const defPool: number[] = []
    const evPool: number[] = []
    const draw = (pool: number[], n: number) => {
      while (pool.length < n) pool.push(d6(engineRng))
      return pool.slice(0, n)
    }
    const build = (game: Game, m: AttackMods): AttackRoll => {
      const t = getUnit(game, p.uid)
      const armT = hitsArmTarget(game, t)
      const defDice = draw(defPool, x)
      const toughIdx: number[] = []
      defDice.forEach((v, i) => {
        if (v < armT && toughIdx.length < (m.tough ?? 0)) toughIdx.push(i)
      })
      let left = defDice.filter((v, i) => v < armT && !toughIdx.includes(i)).length
      let evade: AttackRoll['evade'] = null
      if (left > 0 && hitsEvade(game, t, !!p.evade, p.src)) {
        const e = m.evade?.fixed ?? Math.max(2, Math.min(7, (parseTarget(t.card.stat.eva) ?? 7) - (m.evade?.mod ?? 0)))
        const dice = draw(evPool, left)
        evade = { target: e, dice }
        left -= dice.filter((v) => v >= e).length
      }
      const raw = left * p.dmg
      const reduced = Math.min(raw, m.reduce ?? 0)
      const totalDamage = raw - reduced
      const a = allocateDamage(t, totalDamage)
      return {
        ...base,
        mods: m,
        hitTarget: 2,
        hitDice: Array.from({ length: x }, () => 6),
        hits: x,
        armTarget: armT,
        defDice,
        ...(toughIdx.length ? { toughIdx } : {}),
        evade,
        ...(evade ? { evadeWhy: { ko: '능력·상태가 허락', en: 'Allowed by an ability or status' } } : {}),
        damageDice: left,
        totalDamage,
        ...(reduced ? { reduced } : {}),
        priorMarker: t.damage,
        removed: a.removed,
        newMarker: a.marker,
      }
    }
    const state = { game: g }
    const sg: StepGate = async (step, roll) => {
      const trig: Trigger = step === 'defense' ? { kind: 'beforeArmour', roll } : step === 'evade' ? { kind: 'beforeEvade', roll } : { kind: 'damage', roll }
      const r = await gate(h, state.game, trig)
      if (!r.used.length) return null
      state.game = r.game
      let m = roll.mods ?? {}
      for (const o of r.used) m = mergeMods(m, o.effect.mods, usedNote(o, step))
      return build(state.game, m)
    }
    const roll0 = build(g, {})
    const final = h.showAttack ? await h.showAttack(g, roll0, sg) : await autoAttackSteps(roll0, sg)
    g = state.game
    mods = final.mods ?? {}
    total = final.totalDamage
    const unsaved = final.defDice.filter((v, i) => v < final.armTarget && !final.toughIdx?.includes(i)).length
    const ev = final.evade ? final.evade.dice.filter((v) => v >= final.evade!.target).length : 0
    text = hitsRollText(x, p.dmg, final.armTarget, final.defDice, final.toughIdx?.length ?? 0, unsaved, final.evade?.target ?? 7, final.evade?.dice ?? [], ev)
  } else if (p.x === 0) total = 0
  // 방어 굴림 없는 피해: 전투 방패·날렵함은 적 특수 능력 피해 1마다 회피 굴림 (FAQ abilities-21)
  if (p.x === undefined && total > 0) {
    const ev = abilityEvade(g, p.uid, total, p.side)
    if (ev.dice.length) {
      total = ev.x
      text = { ko: `회피 ${ev.dice.join(' ')} → ${ev.ev}`, en: `evade ${ev.dice.join(' ')} → ${ev.ev}` }
    }
  }
  // 피해 배분 전 (명중 X(Y)는 주사위 창 단계에서 이미 물었다)
  if (total > 0 && p.x === undefined) {
    const t = getUnit(g, p.uid)
    const r = await gate(h, g, { kind: 'damage', roll: { ...base, mods, totalDamage: total, removed: allocateDamage(t, total).removed } })
    g = r.game
    for (const o of r.used) mods = mergeMods(mods, o.effect.mods)
    total = Math.max(0, total - (mods.reduce ?? 0))
  }
  const t = getUnit(g, p.uid)
  if (!t.onField || !alive(t)) return back(g)
  const supplyBefore = currentSupply(t)
  const r = withDamageSource(p.src, () => applyDirectDamage(g, p.uid, total))
  const cut = mods.reduce ? { ko: ` (반응으로 -${mods.reduce})`, en: ` (-${mods.reduce} by reaction)` } : { ko: '', en: '' }
  g = addLog(
    r.game,
    p.side,
    `${p.label.ko}: ${t.card.name.ko} ${text.ko ? `${text.ko} → ` : ''}피해 ${total}${cut.ko}, ${r.removed}기 제거`,
    `${p.label.en}: ${t.card.name.en} ${text.en ? `${text.en} → ` : ''}${total} damage${cut.en}, ${r.removed} removed`,
  )
  if (h.showHits) {
    const after = getUnit(g, p.uid)
    await h.showHits(back({ ...g, units: g.units.map((u) => (u.uid === p.uid ? t : u)) }), { stage: 'result', ...shown, total, removed: r.removed, destroyed: !alive(after) || !after.models.length, ...(text.ko ? { detail: text } : {}) })
  }
  h.onGame?.(g)
  g = await afterSupplyLoss(h, g, p.uid, supplyBefore)
  return back(g)
}

/**
 * 자기 능력의 비살상 피해 (전투 자극제): 피해 배분 전 반응(생명 유지·수혈)만 묻고 피해 마커에 더한다. 모형은 없애지 않는다.
 * 주사위 창은 띄우지 않는다 (굴림이 없다). 반응이 없으면 묻지도 않는다
 */
async function nonLethalFlow(h: FlowHooks, g0: Game, p: PendingHit): Promise<Game> {
  const t0 = getUnit(g0, p.uid)
  const base: AttackRoll = {
    kind: 'impact', hitsOf: p.label, attacker: p.uid, target: p.uid, weapon: null, models: 0, perModel: 0, hitTarget: 7, hitDice: [], surge: null,
    hits: 0, surged: 0, armTarget: 7, defDice: [], evade: null, evadeReason: { ko: '', en: '' }, damagePer: p.dmg, pierce: false, damageDice: 0,
    totalDamage: p.dmg, priorMarker: t0.damage, removed: 0, newMarker: t0.damage + p.dmg,
  }
  const r = await gate(h, g0, { kind: 'damage', roll: base })
  let reduce = 0
  for (const o of r.used) reduce += o.effect.mods?.reduce ?? 0
  let g = nonLethal(r.game, p.uid, p.dmg)
  // 생명 유지 등은 최종 피해(기존 피해 포함)를 줄인다 (FAQ: 피해 2가 있던 불곰이 피해 1을 더 받으면 3 모두 제거 가능)
  if (reduce > 0) {
    const t = getUnit(g, p.uid)
    const cut = Math.min(reduce, t.damage)
    g = updateUnit(g, p.uid, { damage: t.damage - cut })
    g = addLog(g, t0.side, `${p.label.ko}: ${t0.card.name.ko} 비살상 피해 ${p.dmg}, 반응으로 최종 피해 -${cut}`, `${p.label.en}: ${t0.card.name.en} ${p.dmg} non-lethal damage, Total Damage -${cut} by reaction`)
  }
  h.onGame?.(g)
  return g
}

/** 인구수가 줄었거나 유닛이 파괴됐으면 그 순간의 반응 (인구수 0인 유닛이 파괴돼도 감염은 묻는다) */
async function afterSupplyLoss(h: FlowHooks, g: Game, uid: string, supplyBefore: number): Promise<Game> {
  const u = getUnit(g, uid)
  const reduced = currentSupply(u) < supplyBefore
  const destroyed = !alive(u) || !u.models.length
  if (!reduced && !destroyed) return g
  return (await gate(h, g, { kind: 'supplyReduced', unit: uid, ...(reduced ? {} : { destroyedOnly: true as const }) })).game
}

export const usedNote = (o: ReactionOption, step: NonNullable<AttackMods['used']>[number]['step']) => ({
  step,
  name: o.ability.name,
  source: o.sourceName,
  ko: o.summary.ko,
  en: o.summary.en,
})

/* ───────── 공격 ───────── */

/** 굴림을 보여 주는 단계 (화면의 주사위 탭과 같은 순서) */
export function attackSteps(roll: AttackRoll): ('cards' | 'hit' | 'surge' | 'defense' | 'evade' | 'damage')[] {
  const steps: ('cards' | 'hit' | 'surge' | 'defense' | 'evade' | 'damage')[] = ['cards', 'hit']
  if (roll.hits > 0 && roll.kind !== 'impact' && (roll.surge || roll.critical || roll.dodged)) steps.push('surge')
  if (roll.defDice.length > 0) steps.push('defense')
  if (roll.evade && roll.evade.dice.length > 0) steps.push('evade')
  if (roll.damageDice > 0) steps.push('damage')
  return steps
}

/** 화면 없이 굴림을 끝까지 넘긴다: 방어·회피·피해 직전마다 반응을 묻는다 (화면의 AttackDice와 같은 순서) */
export async function autoAttackSteps(roll0: AttackRoll, stepGate: StepGate): Promise<AttackRoll> {
  let r = roll0
  const asked = new Set<GateStep>()
  let c: string = 'cards'
  for (;;) {
    const ns = attackSteps(r)
    const at = ns.indexOf(c as never)
    const next = ns[at + 1]
    const gs: GateStep | null =
      ((c === 'hit' && next !== 'surge') || c === 'surge') && r.hits > 0 && !asked.has('defense')
        ? 'defense'
        : next === 'evade' && !asked.has('evade')
          ? 'evade'
          : next === 'damage' && !asked.has('damage')
            ? 'damage'
            : null
    if (gs) {
      asked.add(gs)
      r = (await stepGate(gs, r)) ?? r
      continue
    }
    if (next === undefined) return r
    c = next
  }
}

/** 굴림 단계마다 반응을 처리하는 함수. state.game이 반응으로 바뀐 게임을 따라간다 */
export function makeStepGate(h: FlowHooks, state: { game: Game }): StepGate {
  return async (step, roll) => {
    const trig: Trigger = step === 'defense' ? { kind: 'beforeArmour', roll } : step === 'evade' ? { kind: 'beforeEvade', roll } : { kind: 'damage', roll }
    const r = await gate(h, state.game, trig)
    const notes = [...blockedNotes(r.blocked, step), ...blockedNotes(r.spent, step, 'spent')]
    state.game = r.game
    if (!r.used.length) return notes.length ? { ...roll, mods: withBlocked(roll.mods ?? {}, notes) } : null
    let mods = withBlocked(roll.mods ?? {}, notes)
    for (const o of r.used) mods = mergeMods(mods, o.effect.mods, usedNote(o, step))
    return rerollWith(r.game, roll, mods)
  }
}

/** 굴림을 보여 주고(또는 바로) 끝까지 넘긴 뒤의 게임과 굴림 */
async function runSteps(h: FlowHooks, game: Game, roll: AttackRoll): Promise<{ game: Game; roll: AttackRoll }> {
  const state = { game }
  const sg = makeStepGate(h, state)
  const final = h.showAttack ? await h.showAttack(game, roll, sg) : await autoAttackSteps(roll, sg)
  return { game: state.game, roll: final }
}

/** 공격 선언 → 대상 지정 반응 → 굴림 */
export async function declareAttack(h: FlowHooks, g00: Game, attacker: string, target: string, weapon: WeaponProfile, kind: 'ranged' | 'melee', aim?: number, only?: number[], flames?: FlamePick[]): Promise<{ game: Game; roll: AttackRoll }> {
  const g0 = beginActivation(g00, attacker)
  const r = await gate(h, g0, { kind: 'targeted', attack: kind, attacker, target, weapon })
  let mods: AttackMods = withBlocked({ ...(aim !== undefined ? { aim } : {}), ...(only?.length ? { only } : {}), ...(flames ? { flames } : {}) }, [...blockedNotes(r.blocked, 'target'), ...blockedNotes(r.spent, 'target', 'spent')])
  let tgt = target
  for (const o of r.used) {
    mods = mergeMods(mods, o.effect.mods, usedNote(o, 'target'))
    if (o.effect.redirect) tgt = o.effect.redirect
  }
  // 대상이 바뀌면 고른 목표점은 다른 유닛의 모형이라 버린다
  if (tgt !== target && (mods.aim !== undefined || mods.only || mods.flames)) {
    mods = { ...mods }
    delete mods.aim
    delete mods.only
    delete mods.flames
  }
  h.onGame?.(r.game)
  return { game: r.game, roll: rollAttack(r.game, attacker, tgt, weapon, kind, engineRng, mods) }
}

/** 굴림 결과를 적용하고, 공격 뒤 효과와 반응까지 처리한다 */
export async function resolveAttack(h: FlowHooks, g: Game, roll: AttackRoll): Promise<Game> {
  const att = getUnit(g, roll.attacker)
  const tgt = getUnit(g, roll.target)
  const what = roll.kind === 'impact' ? ['충격', 'Impact'] : roll.kind === 'melee' ? ['근접 공격', 'melee'] : ['사격', 'shoots']
  const supplyBefore = currentSupply(tgt)
  let next = applyAttack(g, roll, await askCasualties(h, g, roll))
  if (roll.baseWeapon && roll.kind !== 'impact') next = afterWeaponUsed(next, roll.attacker, roll.baseWeapon)
  // 갑충탄: 공격 뒤 사라진다
  next = removeExploded(next, roll.attacker)
  // 공격 뒤 지속 능력 (역병 탄약, 쇠약 발톱 등)
  const za = zergAfterAttack(next, roll)
  next = za.game
  for (const l of za.lines) next = say(next, att.side, l)
  next = addLog(
    next,
    att.side,
    `${att.card.name.ko} → ${tgt.card.name.ko} ${what[0]}: 피해 ${roll.totalDamage}, ${roll.removed}기 제거`,
    `${att.card.name.en} ${what[1]} ${tgt.card.name.en}: ${roll.totalDamage} damage, ${roll.removed} removed`,
  )
  h.onAttack?.(
    {
      round: g.round,
      phase: g.phase,
      kind: roll.kind,
      attacker: roll.attacker,
      target: roll.target,
      weapon: roll.weapon?.id ?? roll.impact?.name.en ?? null,
      damage: roll.totalDamage,
      removed: roll.removed,
      supplyBefore,
      supplyAfter: currentSupply(getUnit(next, roll.target)),
    },
    roll,
  )
  h.onGame?.(next)
  // 공격을 모두 처리한 직후, 인구수가 줄었을 때의 반응
  for (const uid of za.debuffed) next = (await gate(h, next, { kind: 'debuffed', unit: uid })).game
  next = (await gate(h, next, { kind: 'attackDone', roll, removed: roll.removed })).game
  const reduced = currentSupply(getUnit(next, roll.target)) < supplyBefore
  const tgtAfter = getUnit(next, roll.target)
  if (reduced || !alive(tgtAfter) || !tgtAfter.models.length) {
    const x = await afterSupplyLoss(h, next, roll.target, supplyBefore)
    next = reduced ? universalCarrier(x, roll.target) : x
  }
  if (roll.kind === 'ranged') next = operationalEfficiency(next, roll.attacker, roll.baseWeapon?.id, reduced)
  h.onGame?.(next)
  // 템플릿 전이 (8.7.6): 덮인 다른 유닛마다 따로 굴린다. 평소 공격처럼 주사위 창을 보여 주고, 그 유닛 쪽 반응형 능력도 쓸 수 있다
  for (const sp of roll.template?.spill ?? []) next = await resolveSpill(h, next, roll, sp.uid, sp.n)
  return next
}

/** 전이 묶음 하나: 굴림 → (반응) → 적용 → 인구수가 줄었을 때의 반응 */
async function resolveSpill(h: FlowHooks, g: Game, parent: AttackRoll, uid: string, n: number): Promise<Game> {
  const u = g.units.find((x) => x.uid === uid)
  if (!u || !u.onField || !alive(u) || !parent.weapon) return g
  const s = await runSteps(h, g, rollSpillAttack(g, parent, uid, n))
  const roll = s.roll
  const supplyBefore = currentSupply(getUnit(s.game, uid))
  let next = applyAttack(s.game, roll, await askCasualties(h, s.game, roll))
  const l = spillLine(s.game, roll)
  next = addLog(next, getUnit(next, roll.attacker).side, l.ko, l.en, 'spill')
  h.onAttack?.(
    {
      round: g.round,
      phase: g.phase,
      kind: roll.kind,
      attacker: roll.attacker,
      target: uid,
      weapon: roll.weapon?.id ?? null,
      damage: roll.totalDamage,
      removed: roll.removed,
      supplyBefore,
      supplyAfter: currentSupply(getUnit(next, uid)),
    },
    roll,
  )
  h.onGame?.(next)
  const reduced = currentSupply(getUnit(next, uid)) < supplyBefore
  const x = await afterSupplyLoss(h, next, uid, supplyBefore)
  next = reduced ? universalCarrier(x, uid) : x
  h.onGame?.(next)
  return next
}

/** 공격 하나: 선언 → 굴림 → 적용 */
export async function attack(h: FlowHooks, g: Game, attacker: string, target: string, weapon: WeaponProfile, kind: 'ranged' | 'melee', aim?: number, only?: number[], flames?: FlamePick[]): Promise<Game> {
  const d = await declareAttack(h, g, attacker, target, weapon, kind, aim, only, flames)
  const s = await runSteps(h, d.game, d.roll)
  return resolveAttack(h, s.game, s.roll)
}

/** 이미 굴린 공격(경계 사격·충격 등)을 보여 주고 적용 */
export async function resolveRolled(h: FlowHooks, g: Game, roll: AttackRoll): Promise<Game> {
  const s = await runSteps(h, g, roll)
  return resolveAttack(h, s.game, s.roll)
}

/* ───────── 돌격 ───────── */

/**
 * 돌격 선언 → 굴림 → 반응 → 성공하면 배치·충격까지. 성공 여부를 함께 돌려준다.
 * targets: 다중 대상 돌격 (8.7.7 1단계, 대상 모두. 첫 대상이 target)
 */
export async function charge(h: FlowHooks, g00: Game, uid: string, target: string, targets?: string[]): Promise<{ game: Game; success: boolean }> {
  const ids = targets && targets.length > 1 ? targets : [target]
  const multi = ids.length > 1 ? { targets: ids } : {}
  target = ids[0]
  const g0 = markCreepCharge(beginActivation(g00, uid), uid)
  const d = await gate(h, g0, { kind: 'chargeDeclared', unit: uid, target, ...multi })
  let g = d.game
  h.onGame?.(g)
  let roll = rollCharge(g, uid, ids.length > 1 ? ids : target, engineRng)
  if (h.showCharge) await h.showCharge(g, roll, false)
  // 돌격 거리 주사위를 굴린 뒤의 반응 (거리 +1, 주사위 하나 더)
  const r = await gate(h, g, { kind: 'chargeRolled', roll })
  g = r.game
  if (r.used.length) {
    for (const o of r.used) {
      if (!o.effect.charge) continue
      const extra = o.effect.charge.extraDie ? d6(engineRng) : undefined
      roll = adjustCharge(g, roll, {
        bonus: o.effect.charge.bonus,
        extraDie: extra,
        note: {
          ko: `${o.sourceName.ko} · ${o.ability.name.ko}: ${extra ? `주사위 하나 더 → ${extra}` : `돌격 거리 +${o.effect.charge.bonus}`}`,
          en: `${o.sourceName.en} · ${o.ability.name.en}: ${extra ? `extra die → ${extra}` : `+${o.effect.charge.bonus} Charge Distance`}`,
        },
      })
    }
    h.onGame?.(g)
    if (h.showCharge) await h.showCharge(g, roll, true)
  }
  const unit = getUnit(g, uid)
  const names = (lang: 'ko' | 'en') => ids.map((t) => getUnit(g, t).card.name[lang]).join(lang === 'ko' ? '·' : ' & ')
  const tu = { card: { name: { ko: names('ko'), en: names('en') } } }
  if (!roll.success || !roll.models) {
    g = addLog(g, unit.side, `${unit.card.name.ko} → ${tu.card.name.ko} 돌격 실패`, `${unit.card.name.en} fails to charge ${tu.card.name.en}`)
    h.onGame?.(g)
    return { game: g, success: false }
  }
  const before = g
  g = addLog(placeUnit(g, uid, roll.models), unit.side, `${unit.card.name.ko} → ${tu.card.name.ko} 돌격 성공`, `${unit.card.name.en} charges ${tu.card.name.en}`)
  if (h.placeCharge) {
    h.onGame?.(g)
    const fixed = await h.placeCharge(unit.side, { before, game: g, unit: uid, target, ...multi, distance: roll.distance, ...(roll.aim ? { aim: roll.aim } : {}) })
    // 고치지 않아도 한 줄 남긴다: 친구와 대전에서 상대 기기가 이 답을 기다릴 수 있게
    h.onChoice?.({ p: { side: unit.side, models: fixed } })
    if (fixed) {
      g = addLog(placeUnit(g, uid, fixed), unit.side, `${unit.card.name.ko} 돌격 자리 조정`, `${unit.card.name.en} adjusts its charge position`)
    }
  }
  // 화염 벽을 지나거나 옆에 끝나면 명중, 충격은 못 한다
  const tk = triggerTokens(g, uid, unit.models)
  g = tk.game
  for (const l of tk.lines) g = say(g, unit.side, l)
  g = await drainHits(h, g)
  h.onGame?.(g)
  await h.afterChargeMove?.(g)
  // 돌격 성공 직후의 반응 (테란 돌격: 충격(1) 4+)
  const c = await gate(h, g, { kind: 'chargeDone', unit: uid, target, ...multi })
  g = c.game
  // 폭발 돌격 (갑충탄): 돌격 대상에게 근접 공격한 뒤 사라진다
  const exw = hasAbility(unit, 'Explosive Charge') ? unit.card.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng === 'E') : undefined
  if (exw && getUnit(g, uid).onField) {
    g = addFlag(g, uid, 'explode')
    g = await resolveRolled(h, g, rollAttack(g, uid, target, exw, 'melee', engineRng))
    return { game: g, success: true }
  }
  // 번개 질주의 두 번째 돌격은 충격을 다시 하지 않는다
  const impacts = tk.noImpact || hasFlag(unit, 'dashing') || !getUnit(g, uid).onField ? [] : [impactOf(unit), ...c.used.map((o) => o.effect.impact?.impact)].filter((x): x is ImpactAbility => !!x)
  if (ids.length === 1) {
    // 은신(11장 HIDDEN)·생체 구조물은 충격에 면역: 0개 굴림 창을 띄우지 않고 한 줄로 알린다
    const foe0 = g.units.find((u) => u.uid === target)
    if (impacts.length && foe0 && impactImmune(g, foe0)) {
      const hid = isHidden(g, foe0)
      g = addLog(
        g,
        unit.side,
        `${foe0.card.name.ko}: ${hid ? '은신' : '생체 구조물'} 상태라 ${unit.card.name.ko}의 충격을 받지 않아요`,
        `${foe0.card.name.en} is ${hid ? 'HIDDEN' : 'a Biological Structure'}: immune to ${unit.card.name.en}'s IMPACT`,
      )
      h.onGame?.(g)
      return { game: g, success: true }
    }
    for (const imp of impacts) {
      const me = getUnit(g, uid)
      const foe = g.units.find((u) => u.uid === target)
      if (!me.onField || !alive(me) || !foe || !foe.onField || !alive(foe)) break
      g = await resolveRolled(h, g, rollImpact(g, uid, target, imp, engineRng))
    }
    return { game: g, success: true }
  }
  if (impacts.length) g = await splitImpacts(h, g, uid, ids, impacts)
  return { game: g, success: true }
}

/**
 * 다중 대상 돌격의 충격 (8.7.7 예시): 여러 대상과 교전한 모형의 충격을 나눈 뒤 대상마다 굴린다.
 * 나눌 모형이 있으면 돌격한 쪽에 묻는다 (반응 답 한 줄로 기록). 쓰지 않기를 고르면 자동으로 나눈다.
 */
async function splitImpacts(h: FlowHooks, g0: Game, uid: string, ids: string[], impacts: ImpactAbility[]): Promise<Game> {
  let g = g0
  const side = getUnit(g, uid).side
  const live = ids.filter((t) => g.units.some((u) => u.uid === t && u.onField && alive(u)))
  const options = impactSplitOptions(g, side, uid, live, impacts)
  let split: ImpactSplit
  if (options.length) {
    const trig: Trigger = { kind: 'impactSplit', unit: uid, targets: live }
    h.busy?.(true)
    const pick = h.ask ? await h.ask(side, trig, options, g) : options.reduce((a, b) => (b.weight > a.weight ? b : a))
    h.busy?.(false)
    h.onChoice?.({ r: reactAnswer(side, pick) })
    split = pick?.effect.impactSplit ?? bestImpactSplit(g, uid, live, impacts)
  } else split = bestImpactSplit(g, uid, live, impacts)
  const parts = live.filter((t) => (split[t] ?? 0) > 0)
  if (parts.length > 1) {
    const me = getUnit(g, uid)
    const line = (lang: 'ko' | 'en') => parts.map((t) => `${getUnit(g, t).card.name[lang]} ${split[t]}`).join(', ')
    g = addLog(g, side, `${me.card.name.ko} 충격 나누기: ${line('ko')}`, `${me.card.name.en} splits IMPACT: ${line('en')}`)
    h.onGame?.(g)
  }
  for (const imp of impacts)
    for (const [k, t] of parts.entries()) {
      const me = getUnit(g, uid)
      const foe = g.units.find((u) => u.uid === t)
      if (!me.onField || !alive(me)) return g
      if (!foe || !foe.onField || !alive(foe)) continue
      g = await resolveRolled(h, g, rollImpact(g, uid, t, imp, engineRng, { impactSplit: { models: split[t], noFlat: k > 0 } }))
    }
  return g
}

/* ───────── 활성 능력 ───────── */

/**
 * 활성 능력 사용 (10.2): 비용을 내고 효과를 적용, 약화를 줬으면 상대가 반응한다.
 * 배치(PLACE)는 place가 없으면 자동 상대처럼 고른다 ('적 쪽으로 배치'는 늘 정해진 자리).
 * needsPlace가 true면 사람이 자리를 골라야 한다.
 */
export async function activateAbility(h: FlowHooks, g0: Game, o: ActiveOption, autoPlace: boolean): Promise<{ game: Game; needsPlace: boolean }> {
  let next = await drainHits(h, applyActive(beginActivation(g0, o.unit), o))
  let needsPlace = false
  if (o.place) {
    if (autoPlace || o.place.toward || o.place.at) {
      // 자동 상대가 고른 자리가 있으면 그리로 (bestPlace), 없으면 가장 가까운 적 쪽
      const models = o.place.at && !o.place.toward ? (placeTo(next, o.place.unit, o.place.at.x, o.place.at.y, o.place.range) ?? aiPlaceTarget(next, o.place.unit, o.place.range)) : aiPlaceTarget(next, o.place.unit, o.place.range, o.place.toward)
      if (models) next = await afterPlace(h, placeUnit(next, o.place.unit, models, getUnit(next, o.place.unit).flags?.includes('runPlace') ? 'move' : 'place'), o.place.unit)
    } else needsPlace = true
  }
  h.onGame?.(next)
  // 카드를 쓴 능력 (카드에 적힌 능력, 카드로 낸 비용): 소모되는 모습을 보여 준다
  const side = getUnit(g0, o.unit).side
  const spent = h.showUse ? spentCards(g0, next, side) : []
  if (h.showUse && spent.length)
    await h.showUse(next, {
      side,
      unit: o.card ? undefined : o.unit,
      about: o.target ?? (o.card ? o.unit : undefined),
      source: o.card ? (g0.cards?.[side].find((c) => c.key === o.card)?.card.name ?? getUnit(g0, o.unit).card.name) : getUnit(g0, o.unit).card.name,
      name: o.ability.name,
      summary: o.summary,
      kind: o.card ? 'card' : 'ability',
      spent,
    })
  if (o.debuffs) {
    next = (await gate(h, next, { kind: 'debuffed', unit: o.debuffs })).game
    h.onGame?.(next)
  }
  return { game: next, needsPlace }
}

/* ───────── 활성화 마무리 ───────── */

/** 행동을 마친 뒤 활성화를 끝내고 차례를 넘긴다. 그 뒤의 반응(경계 사격, 근접 폭발)까지 처리한다 */
export async function endActivation(h: FlowHooks, g0: Game, uid: string): Promise<Game> {
  let g = finishActivation(afterAction(beginActivation(g0, uid), uid), uid)
  h.onGame?.(g)
  const unit = g.units.find((u) => u.uid === uid)
  if (!unit || !unit.onField) return g
  const r = await gate(h, g, { kind: 'activationEnded', unit: uid })
  g = r.game
  h.onGame?.(g)
  const shot = r.used.find((o) => o.effect.attack)?.effect.attack
  if (shot) g = await resolveRolled(h, g, rollAttack(g, shot.attacker, shot.target, shot.weapon, 'ranged', engineRng))
  // 근접 폭발: 붙어서 근접 공격한 뒤 사라진다
  const boom = r.used.find((o) => o.effect.explode)?.effect.explode
  const bu = boom && g.units.find((u) => u.uid === boom.unit)
  const bw = bu && hasFlag(bu, 'explode') ? bu.card.abilities.find((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng === 'E') : undefined
  if (boom && bw) g = await resolveRolled(h, g, rollAttack(g, boom.unit, boom.target, bw, 'melee', engineRng))
  return hiddenCheck(h, g)
}

/** 은신을 잃은 유닛이 있으면 그 순간의 반응 (네라짐의 힘). 탐지기에 다가가 은신이 풀리는 것도 친다 */
export async function hiddenCheck(h: FlowHooks, g0: Game): Promise<Game> {
  const now = g0.units.filter((u) => u.onField && alive(u) && isHidden(g0, u)).map((u) => u.uid)
  const lost = (g0.hiddenSeen ?? []).filter((uid) => !now.includes(uid) && g0.units.some((u) => u.uid === uid && u.onField && alive(u)))
  let g: Game = { ...g0, hiddenSeen: now.length ? now : undefined }
  for (const uid of lost) g = (await gate(h, g, { kind: 'hiddenLost', unit: uid })).game
  return g
}

/** 배치(PLACE)를 마친 뒤의 반응 (그림자 장막) */
export async function afterPlace(h: FlowHooks, g: Game, uid: string): Promise<Game> {
  return (await gate(h, g, { kind: 'placed', unit: uid })).game
}

/** 이동·질주·이탈 뒤 (오메가 망: 예비 병력으로 복귀) */
export async function afterMove(h: FlowHooks, g: Game, uid: string): Promise<Game> {
  return (await gate(h, g, { kind: 'moveEnded', unit: uid })).game
}

/** 번개 질주: 첫 돌격 뒤 다른 적에게 두 번째 돌격을 할 수 있으면 'dashing'으로 바꾸고 대상 목록을 준다 */
export function dashTargets(g: Game, uid: string): { game: Game; targets: string[] } {
  const me = g.units.find((u) => u.uid === uid)
  if (!me || !hasFlag(me, 'dashReady') || !me.onField || !alive(me)) return { game: g, targets: [] }
  const next = updateUnit(g, uid, { flags: [...(me.flags ?? []).filter((f) => f !== 'dashReady'), 'dashing'] })
  const dasher = getUnit(next, uid)
  return { game: next, targets: next.units.filter((e) => e.side !== dasher.side && !chargeProblem(next, dasher, e)).map((e) => e.uid) }
}

/* ───────── 자동 상대의 한 활성화 ───────── */

const ACTIVE: Game['phase'][] = ['movement', 'assault', 'combat']

/**
 * 판세: side 쪽에서 본 점수 (높을수록 유리). 한 수 앞 보기가 행동 뒤 판을 비교할 때 쓴다.
 * 유닛 가치 = 남은 모형 − 피해 비율 + 인구수 + 2 (damageValue로 전멸시킬 때 얻는 값과 같은 단위),
 * 지금 점령할 마커 하나 2, 승점 1점 3.
 */
export function boardEval(g: Game, side: Side): number {
  const mode = Math.round(aiParam(side, 'leval'))
  if (mode === 1) return learnedEval(g, side, EVAL_WEIGHTS)
  if (mode === 2) return learnedEval(g, side, EVAL_DIFF_WEIGHTS)
  let s = mode === 3 ? learnedEval(g, side, EVAL_DIFF_WEIGHTS) : 0
  for (const u of g.units) {
    if (!alive(u)) continue
    // 파괴 드론: 남은 몸값이 아니라 공세 끝에 터질 값 (3″ 안 적 피해 − 아군 피해)
    if (hasAbility(u, 'Have a Nice Day')) {
      if (u.onField && (g.phase === 'movement' || g.phase === 'assault')) s += (u.side === side ? 1 : -1) * droneScore(g, u.side, u).score
      continue
    }
    // 갑충탄: 라운드 끝에 어차피 사라지고(시한부 생명) 터지면서 스스로 사라지는 유닛이라 몸값이 없다. 몸값을 치면 한 수 앞 보기가 터지는 돌격을 손해로 본다 (2026-12-28 기록)
    if (hasAbility(u, 'Explosive Charge')) continue
    let v = u.models.length - u.damage / Math.max(1, u.card.stat.hp) + currentSupply(u) + 2
    // 모형 점수 (damageValue와 같은 단위): 비싼 모형일수록 값지고, 점수 0인 소환물은 작게 (대상 선택 감사 2026-12-20)
    if (aiParam(side, 'ptsValue')) {
      const pts = modelPts(u)
      const left = u.models.length - u.damage / Math.max(1, u.card.stat.hp)
      v = left * (0.5 + 0.5 * (pts / PTS_REF)) + currentSupply(u) + (pts > 0 || currentSupply(u) > 0 ? 2 : 0.5)
    }
    s += u.side === side ? v : -v
  }
  if (isDivide(g) && aiParam(side, 'quarters')) {
    // 분할 정복: 앞선 4분면 하나 = 승점 1 (마커 1–4는 점령 유닛의 4분면 인구수 +1로만 보탠다), 마커 5 = 승점 2
    const res = resolveMarkers(g)
    for (const q of quarterTally(g, Object.fromEntries(res.map((r) => [r.n, r.after])))) if (q.lead) s += q.lead === side ? 2 : -2
    for (const r of res) if (r.n === 5 && r.after) s += r.after === side ? 4 : -4
  } else for (const r of resolveMarkers(g)) if (r.after) s += r.after === side ? 2 : -2
  // 위협: 이 자리에서 앞으로 받을 기대 손실 (exposure, 유닛 가치와 같은 단위). 이동 단계에는 피해가 없어 한 수 앞으로는 안 보이는 몫
  const k = aiParam(side, 'lookThreat')
  if (k > 0 && g.phase !== 'combat')
    for (const u of g.units) if (u.onField && alive(u)) s -= (u.side === side ? 1 : -1) * k * Math.min(6, exposure(g, u, u.models))
  const other: Side = side === 'A' ? 'B' : 'A'
  return s + 3 * (g.vp[side] - g.vp[other])
}

/** 자동 상대가 지금 생각하는 단계 (화면의 '생각 중' 표시용). 판단 자체에는 영향 없음. 워커에서 보낼 때는 stepToWire */
export type AiThinkStep =
  /** 후보 만드는 중: 이번에 움직일 수 있는 유닛 수 */
  | { t: 'plan'; units: number }
  /** 후보를 만들었다: 전체 수와 가중치 상위 몇 개 */
  | { t: 'options'; count: number; top: AiPlan[] }
  /** 후보 하나를 판 복사본에서 상대 대응까지 돌려 보는 중 (i번째 / of개) */
  | { t: 'try'; plan: AiPlan; i: number; of: number }
  /** 돌려 본 결과: 지금 판세보다 얼마나 나아지나 (판세 점수 차) */
  | { t: 'scored'; plan: AiPlan; delta: number }
  /** 박빙인 두 후보를 더 굴려 보는 중 */
  | { t: 'close'; a: AiPlan; b: AiPlan }
  /** 골랐다 */
  | { t: 'done'; plan: AiPlan }

let thinkListener: ((s: AiThinkStep) => void) | null = null
/** 생각 단계 듣기 (화면·워커). 앞 듣기를 돌려준다 */
export function setAiThinkListener(fn: ((s: AiThinkStep) => void) | null): ((s: AiThinkStep) => void) | null {
  const prev = thinkListener
  thinkListener = fn
  return prev
}
/** 바깥(진짜 판) 판단만 알린다. 한 수 앞 보기는 simulating을 켜 두므로 그 안에서는 thinkListener를 바로 부른다 */
const report = (s: AiThinkStep) => {
  if (thinkListener && !simulating) thinkListener(s)
}

/**
 * 반응 한 수 앞 보기 (aiParam lookReact = 볼 반응 수, 0이면 끔): 지금 명령을 그 직전 판 복사본에서 다시 돌리며
 * 이 트리거에 '안 씀'과 가중치 상위 반응을 하나씩 강제해 본 뒤 판세를 견준다 (표본마다 같은 주사위).
 * 다시 돌린 명령의 앞부분 주사위는 진짜와 다르다: 그 반응을 이 명령에서 썼을 때의 평균 값을 본다
 */
export function aiReactionLook(g: Game, side: Side, trig: Trigger, options: ReactionOption[]): Promise<ReactionOption | null> {
  return timedAsync(`반응 고르기 (${trig.kind})`, () => reactionLook(g, side, trig, options))
}
async function reactionLook(g: Game, side: Side, trig: Trigger, options: ReactionOption[]): Promise<ReactionOption | null> {
  const pressure = cardPressure(g, side)
  const base = () => aiReaction(options, decisionRng, pressure)
  const k = Math.round(aiParam(side, 'lookReact'))
  const ctx = currentCommand()
  const useful = options.filter((o) => o.weight > 0)
  if (k < 1 || simulating || !ctx || !useful.length || trig.kind === 'impactSplit') return base()
  const cands: (ReactionOption | null)[] = [null, ...[...useful].sort((a, b) => b.weight - a.weight).slice(0, k)]
  const seed = Math.floor(decisionRng() * 1e9)
  simulating = true
  const prevE = setEngineRng(Math.random)
  const prevD = setDecisionRng(Math.random)
  const prevL = setDamageListener(null)
  try {
    let best = 0
    let bestScore = -Infinity
    for (const [ci, c] of cands.entries()) {
      let sum = 0
      for (let i = 0; i < LOOK_SAMPLES; i++) {
        setEngineRng(seeded(seed + i))
        setDecisionRng(seeded(seed + 1000 + i))
        let forced = false
        const hf: FlowHooks = {
          ask: async (s, t, opts) => {
            if (!forced && s === side && t.kind === trig.kind) {
              forced = true
              return c ? (opts.find((o) => o.id === c.id) ?? null) : null
            }
            return aiReaction(opts, decisionRng, 0)
          },
        }
        sum += boardEval(await applyCommand(hf, ctx.g, ctx.cmd), side)
      }
      // 자원 값: 라운드 안에 못 쓰고 남을 자원일수록 싸다 (aiReaction의 안 씀 몫과 같은 꼴)
      const score = sum / LOOK_SAMPLES - (c ? 0.5 * c.cost * (1 - 0.7 * Math.min(1, pressure)) : 0)
      if (score > bestScore + 1e-9) {
        bestScore = score
        best = ci
      }
    }
    return cands[best]
  } catch {
    return base()
  } finally {
    setEngineRng(prevE)
    setDecisionRng(prevD)
    setDamageListener(prevL)
    simulating = false
  }
}

/** 한 수 앞 보기 판 복사본을 돌리는 중 (그 안에서 다시 앞을 보지 않는다) */
let simulating = false
/** 같은 후보끼리 같은 주사위로 비교하는 표본 수 */
const LOOK_SAMPLES = 2
/** 박빙 기준 (판세 점수 차)과 그때 더 굴릴 표본 수 */
const LOOK_CLOSE = 1
const LOOK_EXTRA = 4

/**
 * 한 수 앞 보기 (aiParam look = 후보 수, 0이면 끔): 가중치 상위 후보마다 판 복사본에서 이 활성화를 끝까지 돌리고,
 * 상대가 이어서 한 번 활성화한 뒤 판세(boardEval)를 잰다. 후보끼리 같은 주사위(표본마다 같은 시드)를 써서 운이 아니라 선택을 비교한다.
 * 진짜 판의 주사위·지표 듣기는 건드리지 않는다 (무작위 함수와 피해 듣기를 잠시 바꿨다 되돌린다).
 */
/** 한 수 앞 보기가 견주는 후보: 가중치 상위 n개 + (lookDiv) 행동 종류마다 가장 나은 것 하나씩 (너무 약한 것은 빼고) */
export function lookCandidates(options: AiOption[], side: Side, n: number, order?: AiOption[]): AiOption[] {
  const sorted = order ?? [...options].sort((a, b) => b.weight - a.weight)
  const top = sorted.slice(0, n)
  if (!top.length) return top
  const wMax = Math.max(...sorted.map((o) => o.weight))
  // 후보 다양화: 비슷한 이동 셋만 비교하지 않게
  if (aiParam(side, 'lookDiv') >= 1)
    for (const o of sorted)
      if (o.weight >= 0.05 * wMax && !top.some((t) => t.plan.kind === o.plan.kind)) top.push(o)
  return top
}

/**
 * 한 수 앞 보기가 고른 수를 받아 적는 곳 (학습 시험의 교재 모으기: scripts/ai-pick.ts). 진짜 판의 판단만 (돌려 보기 안은 아님).
 * cands = 견준 후보, chosen = 고른 후보 번호, scores = 후보마다 판세 점수 (돌려 보지 못한 후보는 NaN)
 */
export type LookRecorder = (g: Game, side: Side, cands: AiOption[], chosen: number, scores: number[]) => void
let lookRecorder: LookRecorder | null = null
export function setLookRecorder(fn: LookRecorder | null) {
  lookRecorder = fn
}

/** 학습한 점수로 고르기 (aiParams 'pick'): 한 수 앞 보기와 같은 후보 묶음에서 특징 점수가 가장 큰 것 */
function learnedPick(g: Game, side: Side, options: AiOption[], picked: AiPlan): AiPlan {
  if (simulating || (g.phase !== 'movement' && g.phase !== 'assault')) return picked
  const top = lookCandidates(options, side, Math.max(2, Math.round(aiParam(side, 'look')) || 3))
  if (top.length < 2) return picked
  const fs = pickFeatures(g, side, top)
  let best = 0
  let bs = -Infinity
  fs.forEach((f, k) => {
    // pick 2: 비교용, 가중치 1위만 (학습 없이 굴림 대신 가장 큰 것)
    const s = aiParam(side, 'pick') >= 2 ? top[k].weight : pickScore(f, aiPickWeights(side) ?? PICK_WEIGHTS)
    if (s > bs) {
      bs = s
      best = k
    }
  })
  return top[best].plan
}

/**
 * lookByPick: 손 가중치 상위 12개를 학습한 고르기 점수 순으로 다시 세운 순서 (한 수 앞 보기가 이 순서로 후보를 고른다).
 * 가중치 값은 그대로라 판세 점수에 더하는 가중치 몫·다양화 기준은 원래대로. 나머지 후보는 그 뒤에 가중치 순으로
 */
function byPick(g: Game, side: Side, options: AiOption[]): AiOption[] {
  const sorted = [...options].sort((a, b) => b.weight - a.weight)
  const head = sorted.slice(0, 12)
  if (head.length < 2) return sorted
  const fs = pickFeatures(g, side, head)
  const w = aiPickWeights(side) ?? PICK_WEIGHTS
  const sc = new Map(head.map((o, k) => [o, pickScore(fs[k], w)]))
  head.sort((a, b) => sc.get(b)! - sc.get(a)!)
  return [...head, ...sorted.slice(12)]
}

async function lookAhead(g: Game, side: Side, options: AiOption[], picked: AiPlan, budgetMs?: number): Promise<AiPlan> {
  const n = Math.round(aiParam(side, 'look'))
  if (budgetMs === 0 || n < 2 || simulating || (g.phase !== 'movement' && g.phase !== 'assault')) return picked
  const top = lookCandidates(options, side, n, aiParam(side, 'lookByPick') >= 1 ? byPick(g, side, options) : undefined)
  if (top.length < 2) return picked
  const wMax = Math.max(...top.map((o) => o.weight))
  const chose = (o: AiOption, scored: { o: AiOption; sum: number; n: number }[]): AiPlan => {
    if (lookRecorder) {
      const g0 = g
      const scores = top.map((t) => {
        const s = scored.find((x) => x.o === t)
        return s ? s.sum / s.n : NaN
      })
      // 기록하는 동안 판·주사위는 바뀌지 않는다 (특징 계산은 읽기만)
      lookRecorder(g0, side, top, top.indexOf(o), scores)
    }
    return o.plan
  }
  const base = Math.floor(decisionRng() * 1e9)
  simulating = true
  const prevQ = setComboQuiet(true)
  const prevE = setEngineRng(Math.random)
  const prevD = setDecisionRng(Math.random)
  const prevL = setDamageListener(null)
  /** 후보 하나를 표본 i(같은 시드)로 돌려 본 판세 */
  const depth = Math.round(aiParam(side, 'lookDepth'))
  const sample = async (o: AiOption, i: number): Promise<number> => {
    setEngineRng(seeded(base + i))
    setDecisionRng(seeded(base + 1000 + i))
    let x = await timedAsync('내 수 돌려 보기', () => aiActivation({}, g, side, o.plan))
    if (depth <= 1) {
      if (x.phase === g.phase && x.turn !== side && !x.passed.includes(x.turn)) {
        const y = x
        x = await timedAsync('상대 대응 돌려 보기', () => aiActivation({}, y, y.turn))
      }
    } else
      // 더 멀리 보기: 이번 단계 안에서 양쪽 활성화를 depth번까지 이어 돌린다 (패스한 쪽은 차례만 넘긴다)
      for (let k = 0; k < depth && x.phase === g.phase; ) {
        if (x.passed.includes(x.turn)) x = await applyCommand({}, x, { t: 'pass', side: x.turn })
        else {
          x = await aiActivation({}, x, x.turn)
          k++
        }
      }
    const end = x
    return timed('판세 재기', () => boardEval(end, side))
  }
  const now = thinkListener ? boardEval(g, side) : 0
  // budgetMs: 화면(워커)에서만. 이 시간을 넘기면 남은 후보(가중치가 낮은 쪽)와 박빙 더 굴리기를 건너뛴다
  const t0 = Date.now()
  const over = () => budgetMs !== undefined && Date.now() - t0 > budgetMs
  try {
    const scored: { o: AiOption; sum: number; n: number; vals: number[] }[] = []
    for (const [k, o] of top.entries()) {
      if (k >= 2 && over()) break
      thinkListener?.({ t: 'try', plan: o.plan, i: k + 1, of: top.length })
      const vals: number[] = []
      for (let i = 0; i < LOOK_SAMPLES; i++) vals.push(await sample(o, i))
      const sum = vals.reduce((x, y) => x + y, 0)
      scored.push({ o, sum, n: LOOK_SAMPLES, vals })
      thinkListener?.({ t: 'scored', plan: o.plan, delta: sum / LOOK_SAMPLES - now })
    }
    // 가중치(손으로 정한 판단)도 조금 믿는다: 판세가 같으면 가중치 큰 쪽
    // lookPrior > 0: 가중치 비율의 로그만큼 (압도적인 전술 판단은 판세 차이가 크게 나야만 뒤집힌다)
    const prior = aiParam(side, 'lookPrior')
    // 콤보 이득은 판세에 안 보인다 (아직 쏘지 않은 아군이 거둔다): 80%를 더한다
    const score = (s: (typeof scored)[number]) => s.sum / s.n + (prior > 0 ? prior * Math.log(Math.max(1e-3, s.o.weight / wMax)) : 0.3 * (s.o.weight / wMax)) + 0.8 * (s.o.combo ?? 0)
    scored.sort((a, b) => score(b) - score(a))
    // lookSure: 가중치 1위(손 판단)는 다른 후보가 같은 주사위의 모든 표본에서 앞설 때만 뒤집는다 (표본 2개의 우연한 차이로 확실한 전술을 버리지 않게)
    if (aiParam(side, 'lookSure') >= 1 && scored[0].o !== top[0]) {
      const head = scored.find((x) => x.o === top[0])!
      if (!scored[0].vals.every((v, i) => v > head.vals[i] + 1e-9)) return chose(head.o, scored)
    }
    // 박빙이면 상위 둘만 더 굴려 운이 아닌 선택 차이를 본다
    if (aiParam(side, 'lookMore') >= 1 && scored.length >= 2 && !over() && score(scored[0]) - score(scored[1]) < LOOK_CLOSE) {
      thinkListener?.({ t: 'close', a: scored[0].o.plan, b: scored[1].o.plan })
      for (const s of scored.slice(0, 2)) {
        for (let i = LOOK_SAMPLES; i < LOOK_SAMPLES + LOOK_EXTRA; i++) s.sum += await timedAsync('박빙 더 굴리기', () => sample(s.o, i))
        s.n += LOOK_EXTRA
      }
      if (score(scored[1]) > score(scored[0])) return chose(scored[1].o, scored)
    }
    return chose(scored[0].o, scored)
  } catch {
    return picked
  } finally {
    setEngineRng(prevE)
    setDecisionRng(prevD)
    setDamageListener(prevL)
    setComboQuiet(prevQ)
    simulating = false
  }
}

/**
 * 자동 상대의 한 번 판단 (무거운 계산: 후보 만들기 + 한 수 앞 보기). 판·주사위는 바꾸지 않는다.
 * 화면은 이것을 Web Worker에서 돌린다 (FlowHooks.think).
 * budgetMs: 한 수 앞 보기에 쓸 시간 (0이면 건너뜀). 화면에서만 준다: 자동 대전·시험은 시간과 상관없이 같은 수를 둔다
 */
export async function aiThink(g: Game, side: Side, focus?: string, budgetMs?: number): Promise<AiThought> {
  // 진짜 판의 판단만 시간을 잰다 (한 수 앞 보기 안의 판단은 바깥 기록의 구간으로 들어간다)
  const { value, timing } = await measureThink(async () => {
    const trace: { options: AiOption[] } = { options: [] }
    if (thinkListener && !simulating) report({ t: 'plan', units: g.units.filter((u) => u.side === side && alive(u) && (focus ? u.uid === focus : !u.activated)).length })
    const sampled = timed('후보 만들기', () => aiPlan(g, side, decisionRng, focus, trace))
    if (thinkListener && !simulating)
      report({ t: 'options', count: trace.options.length, top: [...trace.options].sort((a, b) => b.weight - a.weight).slice(0, 3).map((o) => o.plan) })
    // 먼저 패스(passFirst)는 한 수 앞 보기가 뒤집지 않는다: 판세에는 다음 단계 선공의 가치가 안 보인다
    const picked =
      focus || sampled.kind === 'pass'
        ? sampled
        : aiParam(side, 'pick') >= 1
          ? timed('학습한 고르기', () => learnedPick(g, side, trace.options, sampled))
          : await timedAsync('한 수 앞 보기', () => lookAhead(g, side, trace.options, sampled, budgetMs))
    report({ t: 'done', plan: picked })
    return { sampled, picked, options: trace.options }
  })
  return timing ? { ...value, timing } : value
}

/** 공격한 뒤 남은 무기(보조 무기)로 이어서 공격 */
async function followUps(h: FlowHooks, g0: Game, side: Side, uid: string, first: WeaponProfile): Promise<Game> {
  let g = g0
  const used = [first.id]
  for (let i = 0; i < 6; i++) {
    const me = g.units.find((u) => u.uid === uid)
    if (!me || !me.onField || !alive(me)) break
    const plan = timed('보조 무기 고르기', () => aiFollowUpAttack(g, uid, used, decisionRng))
    if (!plan || (plan.kind !== 'shoot' && plan.kind !== 'melee')) break
    used.push(plan.weapon.id)
    g = await applyCommand(h, g, { t: 'attack', side, unit: uid, target: plan.target, weapon: plan.weapon.id, kind: plan.kind === 'shoot' ? 'ranged' : 'melee', ...(plan.kind === 'melee' && plan.models ? { models: plan.models } : {}) })
  }
  return g
}

/**
 * 자동 상대가 한 번 활성화한다 (능력 → 행동 → 보조 무기 → 번개 질주 → 활성화 끝).
 * 고른 것은 모두 명령(commands.ts)으로 실행해 기록에 남는다. 패스하면 차례만 넘긴다.
 */
export async function aiActivation(h: FlowHooks, game: Game, side: Side, first?: AiPlan): Promise<Game> {
  let g = game
  let focus: string | undefined
  const exec = (x: Game, c: Cmd) => timedAsync(`명령 실행 (${c.t})`, () => applyCommand(h, x, c))
  for (let guard = 0; guard < 12; guard++) {
    // first: 이미 정한 첫 수 ('추천대로 두기'). 그 뒤(능력 다음 행동·보조 무기·치고 빠지기)는 AI 판단 그대로
    const forced = guard === 0 && first ? first : null
    const th: AiThought = forced ? { sampled: forced, picked: forced, options: [] } : (h.think ? ((await h.think(g, side, focus)) ?? (await aiThink(g, side, focus, 0))) : await aiThink(g, side, focus))
    const plan = forced ?? h.override?.(g, side, th.picked, th.options) ?? th.picked
    h.onDecision?.(g, side, plan, th.options, th.timing)
    // 행동 뒤 배치 능력으로 빠지기 (치고 빠지기), 그다음 활성화 끝
    const done = async (x: Game, uid: string) => {
      let o = x.phase === 'assault' || x.phase === 'movement' ? timed('행동 뒤 빠지기', () => aiAfterAction(x, uid)) : null
      // 초소형 공장 다음에는 갑충탄이 이어진다 (한 번만)
      for (let i = 0; o && i < 2; i++) {
        h.onDecision?.(x, side, { kind: 'ability', option: o }, [{ plan: { kind: 'ability', option: o }, weight: 1 }])
        x = await exec(x, abilityCmd(side, o))
        o = o.ability.id === 'Microfactory' ? aiAfterAction(x, uid) : null
      }
      return exec(x, { t: 'end', side, unit: uid })
    }
    switch (plan.kind) {
      case 'pass':
        return exec(g, { t: 'pass', side })
      case 'ability': {
        g = await exec(g, abilityCmd(side, plan.option))
        // 배치(도약 공격 등)는 다음 행동과 한 번에 그려지지 않게 한 박자 쉰다
        if (plan.option.place) await h.beat?.()
        if (plan.option.ends) return done(g, plan.option.unit)
        // 행동 전에 잠복했으면 위치 사수로 숨은 채 있는다 (이동·질주하면 잠복이 풀린다: 11장 BURROWED, AI 평가 2026-12-23)
        if (plan.option.ability.id === 'Burrow' && aiParam(side, 'afterAct') && (getUnit(g, plan.option.unit).statuses ?? []).includes('BURROWED'))
          return done(await exec(g, { t: 'hold', side, unit: plan.option.unit }), plan.option.unit)
        focus = plan.option.unit
        continue
      }
      case 'deploy':
        return done(await exec(g, { t: 'deploy', side, unit: plan.unit, models: plan.models, route: plan.route ?? { kind: 'edge' } }), plan.unit)
      case 'move':
        return done(await exec(g, { t: 'move', side, unit: plan.unit, models: plan.models, how: g.phase === 'assault' ? 'run' : 'move' }), plan.unit)
      case 'mission':
        return done(await exec(g, { t: 'mission', side, unit: plan.unit, action: plan.action }), plan.unit)
      case 'hold':
        return done(await exec(g, { t: 'hold', side, unit: plan.unit }), plan.unit)
      case 'shoot':
      case 'melee': {
        g = await exec(g, { t: 'attack', side, unit: plan.unit, target: plan.target, weapon: plan.weapon.id, kind: plan.kind === 'shoot' ? 'ranged' : 'melee', ...(plan.kind === 'melee' && plan.models ? { models: plan.models } : {}) })
        g = await followUps(h, g, side, plan.unit, plan.weapon)
        return done(g, plan.unit)
      }
      case 'charge': {
        g = await exec(g, { t: 'charge', side, unit: plan.unit, target: plan.target, ...(plan.targets ? { targets: plan.targets } : {}) })
        // 번개 질주: 가장 가까운 다른 적에게 두 번째 돌격
        const dash = pendingDash(g, plan.unit)
        if (dash.length) {
          const me = getUnit(g, plan.unit)
          const tgt = dash.map((t) => getUnit(g, t)).sort((a, b) => unitDist(me, a) - unitDist(me, b))[0]
          g = await exec(g, { t: 'charge', side, unit: plan.unit, target: tgt.uid })
        }
        return done(g, plan.unit)
      }
    }
  }
  // 능력만 계속 고르는 일을 막는다
  return focus ? exec(g, { t: 'end', side, unit: focus }) : exec(g, { t: 'pass', side })
}


/** 이번 라운드 시작에 쓸지 아직 묻지 않았는지 (이동 단계, 아무도 활성화하기 전) */
export const needsRoundStart = (g: Game) => g.phase === 'movement' && g.roundAsked !== g.round && !g.passed.length

/** 라운드 시작: 테란의 끈기처럼 라운드 처음에 쓰는 능력을 묻는다 */
export async function roundStart(h: FlowHooks, g: Game): Promise<Game> {
  return (await gate(h, { ...g, roundAsked: g.round }, { kind: 'roundStart' })).game
}

/**
 * AI 대 AI로 한 판을 끝까지 (브라우저 없이). 단계 수 상한으로 멈춤을 막는다.
 * 굴림 대결·득점·다음 라운드도 명령으로 실행하니, h.onChoice로 모으면 판 전체의 선택 기록이 된다
 */
export async function playGame(h: FlowHooks, g0: Game, maxSteps = 4000, stop?: (g: Game) => boolean): Promise<Game> {
  let g = g0
  for (let i = 0; i < maxSteps && g.phase !== 'gameOver' && !stop?.(g); i++) {
    if (g.phase === 'rolloff') g = await applyCommand(h, g, g.rolled ? { t: 'first', side: g.rolled.winner, goFirst: g.rolled.winner } : { t: 'rollOff' })
    else if (needsRoundStart(g)) g = await applyCommand(h, g, { t: 'roundStart' })
    else if (ACTIVE.includes(g.phase)) g = g.passed.includes(g.turn) ? await applyCommand(h, g, { t: 'pass', side: g.turn }) : await aiActivation(h, g, g.turn)
    else if (g.phase === 'control') g = await applyCommand(h, g, { t: 'control' })
    else if (g.phase === 'vp') {
      g = await applyCommand(h, g, { t: 'score' })
      if (g.phase !== 'gameOver') g = await applyCommand(h, g, { t: 'nextRound' })
    } else break
    h.onGame?.(g)
  }
  return g
}

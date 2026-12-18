import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DieFace } from '../components/DieFace'
import { AutoFill } from './DiceOverlay'
import { WeaponTable } from '../components/card/WeaponTable'
import { StatBoxes } from '../components/card/StatBoxes'
import { localizeTag } from '../components/card/tagLabels'
import { RuleRefButton } from '../components/RuleRefButton'
import { useLang, useLocalize, useT } from '../LangContext'
import { josa, particle } from '../korean'
import { getUnit, reactionSpent, type AttackRoll, type Game } from '../engine'
import '../roster/components/diceHelper.css'

const ROLL_MS = 750
/** 앞 단계 주사위를 옮기는 애니메이션 시간 */
const CARRY_MS = 750

type Fate = 'stay' | 'drop' | 'up' | 'held' | 'down'
interface Slot {
  v: number
  tone?: 'def' | 'surge'
  /** stay: 그대로 · drop: 아래 버림 칸으로 · up: 따로 빼 두기 · held: 따로 빼 둔 채 · down: 따로 빼 둔 걸 다시 피해 줄로 */
  fate: Fate
  /** 앞 단계에서 실패해 어둡게 보이던 주사위 */
  dim?: boolean
}
interface TrayRoll {
  values: number[]
  tone?: 'def'
  dim: (v: number, i: number) => boolean
  /** 같은 줄에서 함께 굴리는 상성 주사위 (명중 굴림) */
  surge?: number
}

/**
 * 한 단계의 주사위 칸. 주사위 하나는 화면에 한 번만 그린다.
 * 앞 단계 배치(slots) 그대로 시작해서, 버리는 주사위만 같은 열의 아래 '버림' 줄로 내려보낸다.
 * 굴릴 주사위가 있으면(roll) 남은 자리(stay·down)에서 그대로 굴리고, 실패한 주사위는 어둡게 둔다.
 */
function Tray({ slots, label, rollLabel, still, roll }: { slots: Slot[]; label: string; rollLabel?: string; still: boolean; roll?: TrayRoll }) {
  const t = useT()
  const first = slots.length === 0
  const base: Slot[] = first && roll ? [...roll.values.map((v) => ({ v, tone: roll.tone, fate: 'stay' as Fate })), ...(roll.surge !== undefined ? [{ v: roll.surge, tone: 'surge' as const, fate: 'held' as Fate }] : [])] : slots
  const hasDrop = base.some((d) => d.fate === 'drop')
  const hasRoll = !!roll
  /** carry: 앞 단계 배치 · moved: 버릴 주사위를 내림 · rolling/done: 굴림 */
  const [phase, setPhase] = useState<'carry' | 'moved' | 'rolling' | 'done'>(still ? 'done' : first ? 'rolling' : 'carry')
  const [tick, setTick] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const before = useRef(new Map<number, DOMRect>())
  useEffect(() => {
    if (still) return
    const timers: number[] = []
    let iv = 0
    const startRoll = (at: number) => {
      timers.push(window.setTimeout(() => {
        setPhase('rolling')
        iv = window.setInterval(() => setTick((n) => n + 1), 70)
      }, at))
      timers.push(window.setTimeout(() => {
        window.clearInterval(iv)
        setPhase('done')
      }, at + ROLL_MS))
    }
    if (first) startRoll(0)
    else {
      timers.push(window.setTimeout(() => setPhase('moved'), 150))
      if (hasRoll) startRoll(CARRY_MS)
      else timers.push(window.setTimeout(() => setPhase('done'), CARRY_MS))
    }
    return () => {
      timers.forEach((x) => window.clearTimeout(x))
      window.clearInterval(iv)
    }
  }, [still, first, hasRoll])
  // 내리기 직전 위치를 재 두고, 내린 뒤 그 위치에서 미끄러져 내려오게 한다 (FLIP)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (phase === 'carry') {
      before.current.clear()
      el.querySelectorAll<HTMLElement>('[data-drop]').forEach((d) => before.current.set(Number(d.dataset.drop), d.getBoundingClientRect()))
    } else if (phase === 'moved' && before.current.size) {
      el.querySelectorAll<HTMLElement>('[data-drop]').forEach((d) => {
        const from = before.current.get(Number(d.dataset.drop))
        if (!from) return
        const to = d.getBoundingClientRect()
        d.animate([{ translate: `${from.left - to.left}px ${from.top - to.top}px` }, { translate: '0 0' }], { duration: 450, easing: 'ease-in', delay: 0 })
      })
      before.current.clear()
    }
  }, [phase])

  const down = phase !== 'carry'
  const rolled = phase === 'rolling' || phase === 'done'
  // 굴린 값은 큰 눈부터, 남은 자리(stay·down)에 차례로 채운다
  // 성공한 주사위 먼저, 그 안에서 큰 눈부터 (주사위마다 명중 수치가 다를 수 있다: 장거리 사격)
  const sorted = roll
    ? roll.values
        .map((v, i) => ({ v, miss: roll.dim(v, i) }))
        .sort((a, b) => Number(a.miss) - Number(b.miss) || b.v - a.v)
    : []
  let k = 0
  const lastDrop = base.reduce((m, d, i) => (d.fate === 'drop' ? i : m), -1)
  const face = (d: Slot, i: number) => {
    if (d.fate === 'drop') return { ...d, cls: '' }
    if (roll && rolled && (d.fate === 'stay' || d.fate === 'down')) {
      const j = k++
      const v = phase === 'rolling' ? ((tick * 7 + i * 3) % 6) + 1 : sorted[j].v
      return { v, tone: roll.tone, dim: phase === 'done' && sorted[j].miss, cls: phase === 'rolling' ? 'is-rolling' : '', fate: d.fate }
    }
    if (first && d.tone === 'surge' && roll?.surge !== undefined) return { ...d, v: phase === 'rolling' ? ((tick * 5) % 3) + 1 : roll.surge, dim: false, cls: phase === 'rolling' ? 'is-rolling' : '' }
    const cls = d.fate === 'up' ? (still ? 'sim-carry-held' : down ? 'sim-carry-up' : '') : d.fate === 'held' ? (first ? '' : 'sim-carry-held') : d.fate === 'down' ? (still ? 'sim-carry-set' : down ? 'sim-carry-down' : 'sim-carry-held') : ''
    return { ...d, cls, dim: d.dim && !(roll && rolled) }
  }
  const dieEl = (d: Slot & { cls: string }, key: string, extra?: Record<string, string | number>) => (
    <span key={key} className={`sim-die ${d.tone ? `sim-die-${d.tone}` : ''} ${d.cls} ${d.dim ? 'is-miss' : ''}`} {...extra}>
      <DieFace value={Math.min(6, d.v)} />
    </span>
  )
  const empty = (key: string) => <span key={key} className="sim-die sim-die-empty" aria-hidden="true" />
  const dropCount = base.filter((d) => d.fate === 'drop').length
  return (
    <div className="sim-carry" ref={ref}>
      <span className="sim-carry-label">{roll && rolled && rollLabel ? rollLabel : label}</span>
      <div className="sim-dice-row sim-carry-row">
        {base.map((d, i) => (d.fate === 'drop' && down ? empty(`e${i}`) : dieEl(face(d, i), `s${i}`, d.fate === 'drop' ? { 'data-drop': i } : undefined)))}
      </div>
      {hasDrop && (
        <div className="sim-carry-discard">
          <div className="sim-dice-row">
            {down && base.slice(0, lastDrop + 1).map((d, i) => (d.fate === 'drop' ? dieEl(face(d, i), `d${i}`, { 'data-drop': i }) : empty(`f${i}`)))}
            {!down && <span className="sim-die sim-die-empty" aria-hidden="true" />}
          </div>
          <span className="sim-carry-discard-label">
            {t('버림', 'Discard')} {dropCount}
          </span>
        </div>
      )}
    </div>
  )
}

type Step = 'cards' | 'hit' | 'surge' | 'defense' | 'evade' | 'damage'
const ALL_STEPS: Step[] = ['cards', 'hit', 'surge', 'defense', 'evade', 'damage']

/**
 * 공격 한 번을 명중 → 상성 → 방어 → 회피 → 피해 순서로 한 단계씩 보여 준다(8.7.4).
 * 주사위 하나하나가 어느 칸(실패 / 바로 피해 / 방어 굴림으로 / 막음 / 피해)으로 가는지 눈으로 따라갈 수 있게 한다.
 */
/** 필요한 단계만 보여 준다: 남은 주사위가 없으면 거기서 공격이 끝난다 */
function stepsOf(roll: AttackRoll): Step[] {
  const steps: Step[] = ['cards', 'hit']
  if (roll.hits > 0 && roll.kind !== 'impact' && (roll.surge || roll.critical || roll.dodged)) steps.push('surge')
  if (roll.defDice.length > 0) steps.push('defense')
  if (roll.evade && roll.evade.dice.length > 0) steps.push('evade')
  if (roll.damageDice > 0) steps.push('damage')
  return steps
}

type GateStep = 'defense' | 'evade' | 'damage'

/** 단계 강조 이름 중 무기 카드 값 / 대상 카드 값 */
const WEAPON_HL = ['roa', 'hit', 'surge', 'sdie', 'dmg']
const TARGET_HL = ['shld', 'eva', 'arm', 'hp', 'tags']
export function AttackDice({
  game,
  roll,
  onDone,
  beforeStep,
  busy,
  autoMs,
  onView,
  noSkip,
}: {
  game: Game
  roll: AttackRoll
  onDone: () => void
  /** 보고 있는 단계가 바뀔 때 (튜토리얼 안내) */
  onView?: (step: Step) => void
  /** '결과까지' 버튼을 숨긴다 (튜토리얼: 한 단계씩) */
  noSkip?: boolean
  /** 자동 대 자동: 단계마다 버튼이 게이지처럼 차오르고 저절로 넘어간다 */
  autoMs?: number
  /** 다음 단계로 가기 직전에 반응을 묻는다. 반응으로 굴림이 바뀌면 새 굴림을 돌려준다 */
  beforeStep?: (step: GateStep, roll: AttackRoll) => Promise<AttackRoll | null>
  busy?: boolean
}) {
  const t = useT()
  const { lang } = useLang()
  const localize = useLocalize()
  const attacker = getUnit(game, roll.attacker)
  const target = getUnit(game, roll.target)
  const steps = stepsOf(roll)
  /** 이미 물어본 반응 시점 (같은 시점을 두 번 묻지 않는다) */
  const askedRef = useRef<Set<GateStep>>(new Set())
  const [asking, setAsking] = useState(false)
  const num = (s: Step) => steps.indexOf(s)
  const [stepIndex, setStepIndex] = useState(0)
  /** 지금 보고 있는 탭. 이미 지나온 단계는 다시 눌러 볼 수 있고, 그때는 주사위를 다시 굴리지 않는다 */
  const [view, setView] = useState(0)
  const viewStep = steps[view] ?? 'cards'
  useEffect(() => onView?.(viewStep), [viewStep, onView])
  /** 방금 넘어온 단계만 주사위를 굴리는 모습을 보여 준다 */
  const [fresh, setFresh] = useState(0)
  const [why, setWhy] = useState(() => localStorage.getItem('sim-dice-why') === '1')
  const toggleWhy = () => {
    localStorage.setItem('sim-dice-why', why ? '0' : '1')
    setWhy(!why)
  }
  const still = view !== fresh
  const show = (s: Step) => steps[view] === s
  const actionsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (stepIndex === 0) return
    const to = window.setTimeout(() => actionsRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), ROLL_MS + CARRY_MS + 350)
    return () => window.clearTimeout(to)
  }, [stepIndex])

  const hitOk = (v: number, i: number) => v >= (roll.hitTargets?.[i] ?? roll.hitTarget) || !!roll.precisionIdx?.includes(i)
  const sortedHits = roll.hitDice.filter((v, i) => hitOk(v, i)).sort((a, b) => b - a)
  const misses = roll.hitDice.filter((v, i) => !hitOk(v, i)).sort((a, b) => b - a)
  const surgedDice = sortedHits.slice(sortedHits.length - roll.surged)
  const toDefense = sortedHits.slice(0, sortedHits.length - roll.surged)
  const isSaved = (v: number, i: number) => v >= roll.armTarget || !!roll.toughIdx?.includes(i)
  const saved = roll.defDice.filter((v, i) => isSaved(v, i)).sort((a, b) => b - a)
  const unsaved = roll.defDice.filter((v, i) => !isSaved(v, i)).sort((a, b) => b - a)
  const evadeOk = roll.evade ? roll.evade.dice.filter((v) => v >= roll.evade!.target).sort((a, b) => b - a) : []
  const evadeFail = roll.evade ? roll.evade.dice.filter((v) => v < roll.evade!.target).sort((a, b) => b - a) : []
  const roa = roll.perModel
  const surgeFace = roll.surge ? Math.min(6, roll.surge.value) : 0
  /** 이 단계의 주사위 칸이 시작하는 배치 = 앞 단계가 끝난 배치(앞 단계에서 버린 주사위는 빠진다) */
  const slotsFor = (s: Step): Slot[] => {
    const prev = steps[steps.indexOf(s) - 1]
    const d = (vs: number[], fate: Fate, tone?: 'def' | 'surge', dim?: boolean): Slot[] => vs.map((v) => ({ v, fate, tone, dim }))
    if (prev === 'hit') {
      if (s === 'surge')
        return [...d(toDefense, 'stay'), ...d(surgedDice, 'up'), ...d(misses, 'drop', undefined, true), ...(roll.surge ? d([surgeFace], roll.surge.applies ? 'stay' : 'drop', 'surge') : [])]
      return [...d(sortedHits, 'stay'), ...d(misses, 'drop', undefined, true), ...(roll.surge ? d([surgeFace], 'drop', 'surge') : [])]
    }
    // 다 쓴 상성 주사위도 같은 칸에서 버림으로
    const usedSurge = roll.surge?.applies ? d([surgeFace], 'drop', 'surge') : []
    if (prev === 'surge') {
      if (s === 'defense') return [...d(toDefense, 'stay'), ...d(surgedDice, 'held'), ...usedSurge]
      return [...d(toDefense, 'stay'), ...d(surgedDice, 'down'), ...usedSurge]
    }
    if (prev === 'defense') return [...d(saved, 'drop', 'def', true), ...d(unsaved, 'stay', 'def'), ...d(surgedDice, 'down')]
    if (prev === 'evade') return [...d(evadeOk, 'drop', 'def', true), ...d(evadeFail, 'stay', 'def')]
    return []
  }
  const trayLabel: Partial<Record<Step, string>> = {
    hit: t('어둡게 된 주사위는 실패예요', 'Dimmed dice missed'),
    surge: roll.surge?.applies
      ? t('실패한 주사위는 버리고, 상성만큼 명중을 따로 빼 둬요', 'Misses discarded; Surge hits set aside')
      : t('실패한 주사위와 맞지 않는 상성 주사위는 버려요', 'Misses and the unused Surge die are discarded'),
    defense: surgedDice.length
      ? t('상성 주사위는 다 썼으니 버리고, 따로 빼 둔 주사위는 방어 없이 피해가 돼요', 'The used Surge die is discarded; set-aside dice skip Armour')
      : t('실패한 주사위는 버리고, 명중한 주사위가 방어 굴림으로 가요', 'Misses discarded; hits go to the Armour Roll'),
    evade: t('막은 주사위는 버리고, 남은 피해 주사위로 회피 굴림을 해요', 'Saved dice discarded; the damage dice go to the Evade Roll'),
    damage: t('막거나 회피한 주사위는 버리고, 피해 주사위만 남겨요', 'Saved or evaded dice discarded; only damage dice remain'),
  }
  const trayRoll: Partial<Record<Step, { roll: TrayRoll; label: string }>> = {
    hit: { roll: { values: roll.hitDice, dim: (v, i) => !hitOk(v, i), surge: roll.surge ? surgeFace : undefined }, label: t('어둡게 된 주사위는 실패예요', 'Dimmed dice missed') },
    defense: roll.defDice.length
      ? {
          roll: { values: roll.defDice, tone: 'def', dim: (v, i) => isSaved(v, i) },
          label: surgedDice.length
            ? t('따로 빼 둔 주사위는 그대로 두고, 나머지를 방어 주사위로 굴려요. 어둡게 된 주사위는 막은 거예요', 'Set-aside dice stay; the rest are rolled as Armour dice. Dimmed dice are saved')
            : t('방어 주사위로 굴려요. 어둡게 된 주사위는 막은 거예요', 'Rolled as Armour dice. Dimmed dice are saved'),
        }
      : undefined,
    evade:
      roll.evade && roll.evade.dice.length
        ? { roll: { values: roll.evade.dice, tone: 'def', dim: (v) => v >= roll.evade!.target }, label: t('피해 주사위마다 회피 주사위를 굴려요. 어둡게 된 주사위는 회피한 거예요', 'An Evade die for each damage die. Dimmed dice are evaded') }
        : undefined,
  }
  const tray = (s: Step) => (
    <Tray key={`${s}${still}`} slots={s === 'hit' ? [] : slotsFor(s)} label={trayLabel[s] ?? ''} rollLabel={trayRoll[s]?.label} still={still} roll={trayRoll[s]?.roll} />
  )
  const name = (u: typeof attacker) => localize(u.card.name)
  const weaponName = roll.weapon ? localize(roll.weapon.name) : roll.impact ? localize(roll.impact.name) : ''

  const stepLabel: Record<Step, string> = {
    cards: '',
    hit: roll.kind === 'impact' ? t('충격 명중 굴림', 'Impact hit roll') : t('명중 굴림', 'Hit roll'),
    surge: t('상성 →', 'Surge →'),
    defense: t('방어 굴림 →', 'Armour roll →'),
    evade: t('회피 굴림 →', 'Evade roll →'),
    damage: t('피해 →', 'Damage →'),
  }
  const tabLabel: Record<Step, string> = {
    cards: t('준비', 'Setup'),
    hit: roll.kind === 'impact' ? t('충격', 'Impact') : t('명중', 'Hit'),
    surge: roll.surge || !roll.critical ? t('상성', 'Surge') : t('치명타', 'Crit'),
    defense: t('방어', 'Armour'),
    evade: t('회피', 'Evade'),
    damage: t('피해', 'Damage'),
  }
  /** 탭에 붙는 그 단계의 결과 */
  const tabCount: Partial<Record<Step, string>> = {
    cards: t(`주사위 ${roll.hitDice.length}`, `${roll.hitDice.length} dice`),
    hit: t(`성공 ${sortedHits.length}`, `${sortedHits.length} hit`),
    surge: t(`발동 ${roll.surged}`, `${roll.surged} triggered`),
    defense: t(`막음 ${saved.length}`, `${saved.length} saved`),
    evade: roll.evade ? t(`피함 ${evadeOk.length}`, `${evadeOk.length} evaded`) : undefined,
    damage: t(`합계 ${roll.totalDamage}`, `total ${roll.totalDamage}`),
  }
  /**
   * 다음 단계로 (toEnd면 결과까지). 그 사이에 반응 시점(방어 굴림 직전 → 회피 굴림 직전 → 피해를 받을 때)이
   * 있으면 먼저 묻는다. 반응으로 굴림이 바뀌면 단계 목록도 바뀌므로 단계 이름으로 다시 찾는다.
   */
  async function goNext(toEnd: boolean) {
    const asked = askedRef.current
    const go = (i: number) => {
      setFresh(i)
      setStepIndex(i)
      setView(i)
    }
    let r = roll
    let c = steps[stepIndex]
    for (;;) {
      const ns = stepsOf(r)
      const at = ns.indexOf(c)
      const next = ns[at + 1]
      const gate: GateStep | null =
        ((c === 'hit' && next !== 'surge') || c === 'surge') && r.hits > 0 && !asked.has('defense')
          ? 'defense'
          : next === 'evade' && !asked.has('evade')
            ? 'evade'
            : next === 'damage' && !asked.has('damage')
              ? 'damage'
              : null
      if (gate) {
        asked.add(gate)
        if (beforeStep) {
          setAsking(true)
          r = (await beforeStep(gate, r)) ?? r
          setAsking(false)
        }
        continue
      }
      if (next === undefined) {
        if (!toEnd) return onDone()
        return go(at)
      }
      if (!toEnd) return go(at + 1)
      c = next
    }
  }

  /** 이 단계에서 쓴 반응형 능력 */
  const reactNotes = (st: 'target' | 'defense' | 'evade' | 'damage') =>
    (roll.mods?.used ?? [])
      .filter((u) => u.step === st)
      .map((u, i) => (
        <p key={`${st}${i}`} className="sim-react-note">
          <b>
            {t('반응', 'Reaction')} · {localize(u.source)} · {localize(u.name)}
          </b>{' '}
          {lang === 'en' ? u.en : u.ko}
        </p>
      ))

  const last = stepIndex === steps.length - 1
  const atFront = view === stepIndex
  const nextText = last ? (roll.totalDamage > 0 ? t('피해 적용', 'Apply damage') : t('공격 끝내기', 'End attack')) : stepLabel[steps[stepIndex + 1]]
  /** 끝난 이유 (피해 단계까지 가지 않을 때) */
  const endNote =
    roll.damageDice > 0
      ? null
      : roll.hits === 0
        ? t('명중한 주사위가 없어 공격이 여기서 끝나요.', 'No hits, so the attack ends here.')
        : roll.evade && roll.evade.dice.length > 0
          ? t('모든 피해 주사위를 회피해서 공격이 여기서 끝나요.', 'Every damage die was evaded, so the attack ends here.')
          : t('모든 방어 주사위로 막아서 공격이 여기서 끝나요.', 'Every die was saved, so the attack ends here.')

  /** 무기 프로필과 방어자 스탯. hl: 이번 단계에서 보는 값 (CSS로 해당 칸을 강조) */
  const statCards = (hl: string[], kw: string[] = [], focus = true) => {
    // 굴림 단계에서는 이번 단계에 쓰는 값이 있는 카드만, 나머지 칸은 흐리게 (준비 단계는 전부)
    const showWeapon = !focus || kw.length > 0 || hl.some((h) => WEAPON_HL.includes(h))
    const showTarget = !focus || hl.some((h) => TARGET_HL.includes(h))
    if (!showWeapon && !showTarget) return null
    return (
    <div className={`sim-dice-cards ${focus ? 'is-focus' : ''} ${hl.map((h) => `sim-hl-${h}`).join(' ')}`}>
      {roll.weapon && showWeapon && (
        <div
          className="game-card sim-mini-card"
          ref={(el) => {
            // 키워드 칩은 무기 키워드 순서대로 그려진다: 효과를 내는 칩에만 표시
            if (!el || !roll.weapon) return
            const names = roll.weapon.stat.keyword.map((k) => k.name)
            el.querySelectorAll('.card-keyword-chips').forEach((list) => Array.from(list.children).forEach((c, i) => c.classList.toggle('sim-kw-on', kw.includes(names[i]))))
          }}
        >
          <div className="sim-mini-card-head">
            {name(attacker)} · {t('무기', 'Weapon')}
          </div>
          <WeaponTable rows={[{ weapon: roll.weapon }]} />
        </div>
      )}
      {showTarget && <div className="game-card sim-mini-card">
        <div className="sim-mini-card-head">
          {name(target)}{'\u00a0·\u00a0'}
          <span className="sim-mini-card-tags">
            {target.card.tags.map((tag, i) => (
              <span key={tag.name}>
                {i > 0 && ' · '}
                <span className={roll.weapon?.stat.surge.some((s) => s === tag.name) ? 'sim-tag-match' : undefined}>{localizeTag(tag.name, lang)}</span>
              </span>
            ))}
          </span>
        </div>
        <StatBoxes unit={target.card} />
      </div>}
    </div>
    )
  }
  const stepHl: Record<Step, string[]> = {
    cards: [],
    hit: ['roa', 'hit', ...(!roll.surge && roll.weapon && roll.weapon.stat.surge.length ? ['surge', 'tags'] : [])],
    surge: [...(roll.surge ? ['surge', 'sdie', 'tags'] : [])],
    defense: ['arm'],
    evade: ['eva'],
    damage: ['dmg', 'hp', ...(target.card.stat.shld !== null ? ['shld'] : [])],
  }
  /** 이번 단계에서 실제로 효과를 내는 무기 키워드 (그 칩만 강조) */
  const stepKw: Record<Step, string[]> = {
    cards: [],
    hit: [...(roll.longRange ? ['LONG RANGE'] : []), ...(roll.burst ? ['BURST FIRE'] : [])],
    surge: roll.critical ? ['CRITICAL HIT'] : [],
    defense: [],
    evade: ['ANTI-EVADE'],
    damage: [...(roll.pierce ? ['PIERCE'] : []), ...(roll.concentrated !== undefined ? ['CONCENTRATED FIRE'] : [])],
  }
  const hpText = target.card.stat.hp
  const killedAll = roll.removed >= target.models.length

  return (
    <div className={`sim-dice${why ? ' show-why' : ''}`}>
      <div className="sim-dice-title">
        <span className={`sim-side-dot sim-side-${attacker.side}`} />
        {name(attacker)} {weaponName} → {name(target)}
        <button type="button" className={`sim-why-btn${why ? ' on' : ''}`} onClick={toggleWhy} aria-pressed={why}>
          {t('설명', 'Why')}
        </button>
      </div>
      {roll.kind === 'impact' && roll.impact && (
        <p className="sim-dice-note">
          {t(
            `돌격에 성공한 직후 '${weaponName}'의 충격(${roll.impact.x}) ${roll.impact.y}+ 효과가 발동해요. 전투열·지원열 모형마다 주사위 ${roll.impact.x}개, ${roll.impact.y} 이상이면 방어 주사위가 돼요. 상성은 없고 피해는 1이에요.`,
            `Right after a successful Charge, '${weaponName}' triggers IMPACT (${roll.impact.x}) ${roll.impact.y}+. Each model in the Fighting or Supporting Rank rolls ${roll.impact.x} dice; ${roll.impact.y}+ become Armour dice. No Surge, Damage 1.`,
          )}{' '}
          <RuleRefButton num="11">{t('11장', 'Part 11')}</RuleRefButton>
        </p>
      )}

      {reactionSpent(game, target.side) && (
        <p className="sim-dice-note">
          {t(
            `${name(target)} 쪽은 이번 활성화에 이미 반응형 능력을 써서 이 공격에는 반응을 더 쓸 수 없어요 (활성화당 플레이어별 1회).`,
            `${name(target)}'s side already used a Reaction this activation, so no more Reactions against this attack (one per player per activation).`,
          )}{' '}
          <RuleRefButton num="10.4">10.4</RuleRefButton>
        </p>
      )}
      {/* 단계 탭: 지금 단계만 보여 주고, 지나온 단계는 눌러서 다시 본다 */}
      <div className="sim-dice-tabs" role="tablist">
        {ALL_STEPS.map((st) => {
          const i = steps.indexOf(st)
          // 이번 공격에 없는 단계도 자리는 지킨다 (탭이 공격마다 옮겨 다니지 않게). 지나간 뒤에야 '없음'
          if (i < 0) {
            const passed = last || ALL_STEPS.indexOf(steps[stepIndex]) > ALL_STEPS.indexOf(st)
            return (
              <button key={st} type="button" role="tab" aria-selected={false} className={`sim-dice-tab is-later${passed ? ' is-skip' : ''}`} disabled>
                {st === 'surge' ? t('상성', 'Surge') : tabLabel[st]}
                {passed && <small>{t('없음', 'none')}</small>}
              </button>
            )
          }
          return (
          <button
            key={st}
            type="button"
            role="tab"
            aria-selected={view === i}
            className={`sim-dice-tab ${view === i ? 'is-on' : ''} ${i <= stepIndex ? '' : 'is-later'}`}
            disabled={i > stepIndex}
            onClick={() => {
              setView(i)
              setFresh(-1)
            }}
          >
            {tabLabel[st]}
            {i <= stepIndex && tabCount[st] !== undefined && <small>{tabCount[st]}</small>}
          </button>
          )
        })}
      </div>

      {show('cards') && (
      <>
      {statCards([], [], false)}

      <div className="sim-dice-pool">
        {roll.template?.kind === 'BT'
          ? t(
              `폭발 템플릿에 덮인 대상 모형 ${roll.template.covered}기 + ${roll.hitDice.length - roll.template.covered} = 주사위 ${roll.hitDice.length}개 (다른 유닛 모형은 안 셈)`,
              `${roll.template.covered} target models under the Blast Template + ${roll.hitDice.length - roll.template.covered} = ${roll.hitDice.length} dice (other units' models don't count)`,
            )
          : t(
              `공격 모형 ${roll.models}기 × ${roll.kind === 'impact' ? '충격' : '타수'} ${roa} = 주사위 ${roll.hitDice.length}개`,
              `${roll.models} attacking models × ${roll.kind === 'impact' ? 'Impact' : 'RoA'} ${roa} = ${roll.hitDice.length} dice`,
            )}
        {roll.kind === 'ranged' && !roll.template && <> · {t('사거리 안에 있는 모형만 굴려요', 'only models in range roll')}</>}
        {roll.kind === 'melee' && <> · {t('전투열과 지원열 모형만 굴려요', 'only Fighting and Supporting Rank models roll')}</>}
      </div>
      </>
      )}

      {show('hit') && statCards(stepHl.hit, stepKw.hit)}
      {show('hit') && (
        <section className="sim-step">
          <div className="sim-step-head">
            <span className="sim-step-num">{num('hit')}</span>
            {roll.kind === 'impact' ? t('충격 명중 굴림', 'Impact hit roll') : t('명중 굴림', 'Hit roll')}
            <em>{t(`${roll.hitTarget} 이상이면 명중`, `${roll.hitTarget}+ hits`)}</em>
          </div>
          {tray('hit')}
          {reactNotes('target')}
          {roll.notes?.map((n, i) => (
            <p key={`n${i}`} className="sim-react-note">
              {lang === 'en' ? n.en : n.ko}
            </p>
          ))}
          {roll.precisionIdx?.length ? (
            <p className="sim-dice-note">
              {t(`정밀: 실패한 주사위 ${roll.precisionIdx.length}개를 명중으로 쳐요.`, `PRECISION: ${roll.precisionIdx.length} failed dice count as hits.`)}{' '}
              <RuleRefButton num="11">{t('11장', 'Part 11')}</RuleRefButton>
            </p>
          ) : null}
          {roll.template ? (
            <p className="sim-dice-note">
              {roll.template.kind === 'BT'
                ? t(
                    `폭발 템플릿: 대상 모형 ${roll.template.covered}기를 덮어 그 수에 타수 수정치를 더해 굴려요. 상성 주사위 대신 덮인 수가 상성 결과예요.${roll.template.spill.length ? ` 함께 덮인 다른 유닛 모형 ${roll.template.spill.reduce((n, x) => n + x.n, 0)}기(판에 점선 고리)는 이 주사위에 넣지 않고 전이로 따로 굴려요.` : ''}`,
                    `Blast Template: covers ${roll.template.covered} target models; dice = that + RoA modifier. Surge result = models covered.${roll.template.spill.length ? ` ${roll.template.spill.length} other units are resolved as Spillover.` : ''}`,
                  )
                : t(
                    `화염 템플릿 ${roll.template.shapes.length}개: 대상 모형 ${roll.template.covered}기를 덮어 그 모형들의 타수 대신 덮인 수만큼 굴려요.${roll.template.spill.length ? ` 함께 덮인 다른 유닛은 전이로 따로 굴려요.` : ''}`,
                    `${roll.template.shapes.length} Flamer Template(s) cover ${roll.template.covered} target models; those models roll that many dice instead of RoA.`,
                  )}{' '}
              <RuleRefButton num="8.7.6">8.7.6</RuleRefButton>
            </p>
          ) : null}
          {roll.lockedIn ? (
            <p className="sim-dice-note">{t(`정지 사격: 대상이 정지 상태라 주사위 ${roll.lockedIn}개를 더 굴려요.`, `LOCKED IN: the target is Stationary, ${roll.lockedIn} extra dice.`)}</p>
          ) : null}
          {!roll.surge && roll.weapon && roll.weapon.stat.surge.length > 0 && (
            <p className="sim-dice-note">
              {t(
                `무기의 상성 유형(${roll.weapon.stat.surge.map((s) => localizeTag(s, lang)).join('·')})${particle(roll.weapon.stat.surge.map((s) => localizeTag(s, lang)).join('·'), '이/가')} 대상 분류에 없어서 상성 주사위는 굴리지 않아요.`,
                `The target lacks the weapon's Surge type (${roll.weapon.stat.surge.join('/')}), so no Surge die is rolled.`,
              )}{' '}
              <RuleRefButton num="8.7.4">8.7.4</RuleRefButton>
            </p>
          )}
          {roll.surge && (
            <p className="sim-dice-note">
              {t(
                `빨간 주사위는 함께 굴린 상성 주사위(${roll.surge.die})예요: ${roll.surge.value}`,
                `The red die is the Surge die (${roll.surge.die}) rolled with them: ${roll.surge.value}`,
              )}
            </p>
          )}
          {(roll.longRange || roll.burst) && (
            <p className="sim-dice-note">
              {roll.burst ? t(`집중 포화: 대상이 가까워 주사위 ${roll.burst}개를 더 굴려요. `, `BURST FIRE: ${roll.burst} extra dice at close range. `) : ''}
              {roll.longRange
                ? t(
                    `장거리 사격: 기본 사거리 밖 모형이 굴린 마지막 ${roll.longRange}개는 명중 -1(${Math.min(6, roll.hitTarget + 1)} 이상)이에요.`,
                    `LONG RANGE: the last ${roll.longRange} dice come from models beyond normal range, -1 to hit (${Math.min(6, roll.hitTarget + 1)}+).`,
                  )
                : ''}{' '}
              <RuleRefButton num="11">{t('11장', 'Part 11')}</RuleRefButton>
            </p>
          )}
          <p className={`sim-dice-sum ${still ? '' : 'sim-reveal'}`}>
            {t(`명중 ${sortedHits.length} · 실패 ${misses.length}`, `${sortedHits.length} hits · ${misses.length} misses`)}
          </p>
        </section>
      )}

      {show('surge') && statCards(stepHl.surge, stepKw.surge)}
      {show('surge') && (
        <section className={`sim-step ${still ? '' : 'has-carry'}`}>
          <div className="sim-step-head">
            <span className="sim-step-num">{num('surge')}</span>
            {t('상성', 'Surge')}
            <em>
              {roll.surge
                ? roll.surge.applies
                  ? t(`${name(target)}에게 맞는 상성 → 발동`, `matches ${name(target)} → triggers`)
                  : t('대상 분류와 안 맞아 무시', "doesn't match the target, ignored")
                : t('이 무기는 상성 주사위가 없어요', 'This weapon has no Surge die')}
            </em>
          </div>
          {tray('surge')}
          {roll.surge && roll.weapon && (
            <p className="sim-dice-note">
              {roll.surge.applies
                ? t(
                    `무기의 상성 유형(${roll.weapon.stat.surge.map((s) => localizeTag(s, lang)).join('·')})${particle(roll.weapon.stat.surge.map((s) => localizeTag(s, lang)).join('·'), '이/가')} 대상의 분류와 맞아요. 상성 결과 ${roll.surge.value}만큼 명중이 방어 굴림을 건너뛰고 바로 피해가 돼요.`,
                    `The weapon's Surge type (${roll.weapon.stat.surge.join('/')}) matches the target. ${roll.surge.value} hits skip the Armour Roll and become damage.`,
                  )
                : t(
                    `무기의 상성 유형(${roll.weapon.stat.surge.map((s) => localizeTag(s, lang)).join('·')})${particle(roll.weapon.stat.surge.map((s) => localizeTag(s, lang)).join('·'), '이/가')} 대상 분류에 없어요. 상성 결과를 버려요.`,
                    `The target lacks the weapon's Surge type (${roll.weapon.stat.surge.join('/')}). The Surge result is discarded.`,
                  )}{' '}
              <RuleRefButton num="8.7.4">8.7.4</RuleRefButton>
            </p>
          )}
          {roll.critical ? (
            <p className="sim-dice-note">
              {t(
                `치명타(${roll.critical}): 방어 굴림으로 갈 명중 ${roll.critical}개를 더 따로 빼 두고 바로 피해로 보내요.`,
                `CRITICAL HIT (${roll.critical}): ${roll.critical} more hits are set aside and go straight to damage.`,
              )}{' '}
              <RuleRefButton num="11">{t('11장', 'Part 11')}</RuleRefButton>
            </p>
          ) : null}
          <p className={`sim-dice-sum ${still ? '' : 'sim-reveal'}`}>
            {t(`바로 피해 ${roll.surged} · 방어 굴림으로 ${toDefense.length}`, `${roll.surged} straight to damage · ${toDefense.length} to Armour Roll`)}
          </p>
        </section>
      )}

      {show('defense') && statCards(stepHl.defense, stepKw.defense)}
      {show('defense') && (
        <section className={`sim-step ${still ? '' : 'has-carry'}`}>
          <div className="sim-step-head">
            <span className="sim-step-num">{num('defense')}</span>
            {t('방어 굴림', 'Armour roll')}
            <em>{t(`${name(target)} 방어 ${target.card.stat.arm} · 이상이면 막음`, `${name(target)} ARM ${target.card.stat.arm} · that or more saves`)}</em>
          </div>
          {tray('defense')}
          {reactNotes('defense')}
          {roll.dodged ? (
            <p className="sim-dice-note">
              {t(`경감(${roll.dodged}): 따로 빼 둔 주사위 ${roll.dodged}개를 방어 굴림으로 되돌렸어요.`, `DODGE (${roll.dodged}): ${roll.dodged} set-aside dice go back to the Armour Roll.`)}
            </p>
          ) : null}
          {roll.toughIdx?.length ? (
            <p className="sim-dice-note">
              {t(`강인함(${roll.toughIdx.length}): 실패한 방어 주사위 ${roll.toughIdx.length}개를 성공으로 쳐요.`, `TOUGH (${roll.toughIdx.length}): ${roll.toughIdx.length} failed Armour dice count as saves.`)}
            </p>
          ) : null}
          {!roll.defDice.length && <p className="sim-dice-note keep">{t('굴릴 방어 주사위가 없어요.', 'No Armour dice to roll.')}</p>}
          <p className={`sim-dice-sum ${still ? '' : 'sim-reveal'}`}>
            {t(`막음 ${saved.length} · 못 막음 ${unsaved.length}`, `${saved.length} saved · ${unsaved.length} failed`)}
            {surgedDice.length > 0 && t(` · 따로 빼 둔 피해 ${surgedDice.length}`, ` · ${surgedDice.length} set aside`)}
          </p>
        </section>
      )}

      {show('evade') && statCards(stepHl.evade, stepKw.evade)}
      {show('evade') && (
        <section className={`sim-step ${still ? '' : 'has-carry'}`}>
          <div className="sim-step-head">
            <span className="sim-step-num">{num('evade')}</span>
            {t('회피 굴림', 'Evade roll')}
            <em>{roll.evade ? (roll.evade.target >= 7 ? t('회피 불가', 'no Evade') : t(`${roll.evade.target} 이상이면 회피${`${roll.evade.target}+` !== target.card.stat.eva ? ' (회피 억제)' : ''}`, `${roll.evade.target}+ evades${`${roll.evade.target}+` !== target.card.stat.eva ? ' (ANTI-EVADE)' : ''}`)) : t('건너뜀', 'skipped')}</em>
          </div>
          <p className="sim-dice-note">{lang === 'en' ? roll.evadeReason.en : roll.evadeReason.ko}</p>
          {tray('evade')}
          {reactNotes('evade')}
          {roll.evade && roll.evade.dice.length > 0 && (
            <p className={`sim-dice-sum ${still ? '' : 'sim-reveal'}`}>
              {t(`회피 ${evadeOk.length} · 피해 ${evadeFail.length}`, `${evadeOk.length} evaded · ${evadeFail.length} damage`)}
            </p>
          )}
        </section>
      )}

      {show('damage') && statCards(stepHl.damage, stepKw.damage)}
      {show('damage') && (
        <section className={`sim-step ${still ? '' : 'has-carry'}`}>
          <div className="sim-step-head">
            <span className="sim-step-num">{num('damage')}</span>
            {t('피해', 'Damage')}
            <em>
              {t(`피해 주사위 × 피해 ${roll.damagePer}`, `damage dice × Damage ${roll.damagePer}`)}
              {roll.pierce ? t(' (관통)', ' (PIERCE)') : ''}
            </em>
          </div>
          {tray('damage')}
          {reactNotes('damage')}
          <div className={`sim-damage-sum ${still ? '' : 'sim-reveal'}`}>
            <b>
              {roll.reduced
                ? t(
                    `피해 주사위 ${roll.damageDice}개 × ${roll.damagePer} − ${roll.reduced} = 피해 ${roll.totalDamage}`,
                    `${roll.damageDice} damage dice × ${roll.damagePer} − ${roll.reduced} = ${roll.totalDamage} damage`,
                  )
                : t(
                    `피해 주사위 ${roll.damageDice}개 × ${roll.damagePer} = 피해 ${roll.totalDamage}`,
                    `${roll.damageDice} damage dice × ${roll.damagePer} = ${roll.totalDamage} damage`,
                  )}
            </b>
            {roll.priorMarker > 0 && (
              <span>{t(` + 이전 피해 마커 ${roll.priorMarker}`, ` + earlier damage marker ${roll.priorMarker}`)}</span>
            )}
            <p>
              {killedAll
                ? t(`${name(target)} 체력 ${hpText} → 모형 ${roll.removed}기를 모두 제거, 유닛이 파괴돼요.`, `${name(target)} HP ${hpText} → all ${roll.removed} models removed; the unit is destroyed.`)
                : roll.removed === 0
                  ? t(
                      `${name(target)} 체력 ${hpText} → 모형은 그대로 ${target.models.length}기${roll.newMarker ? `, 피해 ${josa(String(roll.newMarker), '은/는')} 피해 마커로 남아요` : ''}.`,
                      `${name(target)} HP ${hpText} → no model removed (${target.models.length} left)${roll.newMarker ? `; ${roll.newMarker} stays as a damage marker` : ''}.`,
                    )
                  : t(
                      `${name(target)} 체력 ${hpText} → 모형 ${roll.removed}기 제거, ${target.models.length - roll.removed}기 남음${roll.newMarker ? `, 남은 피해 ${josa(String(roll.newMarker), '은/는')} 피해 마커로` : ''}.`,
                      `${name(target)} HP ${hpText} → ${roll.removed} models removed, ${target.models.length - roll.removed} left${roll.newMarker ? `; ${roll.newMarker} left over becomes a damage marker` : ''}.`,
                    )}
            </p>
            {roll.pierce && roll.weapon && (
              <p className="sim-dice-note">
                {t(
                  `관통: 대상이 ${josa(localizeTag('Armoured', lang), '이라/라')} 이 무기의 피해를 ${josa(String(roll.damagePer), '으로/로')} 취급해요.`,
                  `PIERCE: the target is Armoured, so this weapon's Damage counts as ${roll.damagePer}.`,
                )}
              </p>
            )}
            {roll.shieldBonus ? (
              <p className="sim-dice-note">
                {t(`보호막 ${roll.shieldBonus}: 첫 모형의 체력에 더해요.`, `Shield ${roll.shieldBonus}: added to the first model's HP.`)}
              </p>
            ) : null}
            {roll.concentrated !== undefined && (
              <p className="sim-dice-note">
                {t(
                  `점사(${roll.concentrated}): 이 공격으로는 모형을 ${roll.concentrated}기까지만 빼고, 남은 피해는 버려요.`,
                  `CONCENTRATED FIRE (${roll.concentrated}): at most ${roll.concentrated} models removed; leftover damage is discarded.`,
                )}
              </p>
            )}
            {roll.removed > 0 && (
              <p className="sim-dice-note">
                {t(
                  '어떤 모형을 뺄지는 방어자가 정해요. 여기서는 규칙(8.7.5)에 맞춰 자동으로 골라요.',
                  'The defender picks which models to remove. Here they are picked for you, following 8.7.5.',
                )}
              </p>
            )}
          </div>
        </section>
      )}

      {last && view === stepIndex && endNote && <p className="sim-dice-end sim-reveal">{endNote}</p>}
      <div className="sim-dice-actions" ref={actionsRef}>
        <button
          type="button"
          className={`btn sim-primary ${autoMs && atFront ? 'sim-auto-btn' : ''}`}
          disabled={busy || asking}
          onClick={() => {
            if (!atFront) {
              setFresh(-1)
              return setView(stepIndex)
            }
            void goNext(false)
          }}
        >
          {autoMs && atFront && !busy && !asking && <AutoFill key={stepIndex} ms={autoMs} delay={stepIndex === 0 ? 0 : ROLL_MS + CARRY_MS} onEnd={() => void goNext(false)} />}
          {atFront ? nextText : t('지금 단계로', 'Back to current step')}
        </button>
        {!last && atFront && !noSkip && (
          <button type="button" className="btn" disabled={busy || asking} onClick={() => void goNext(true)}>
            {t('결과까지', 'Skip to result')}
          </button>
        )}
      </div>
    </div>
  )
}

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { useT } from '../../LangContext'
import { Modal } from './Modal'
import { readLocalPref, writeLocalPref } from '../localPrefs'
import { EMPTY_ROLLOFF_ROLL, rollOffTotal, rollTwoD6, type RollOffRoll } from '../rollOff'
import type { RaceData, Roster } from '../../types'
import { CombatCalc } from './CombatCalc'
import './diceHelper.css'

/** 1단계에서 고를 수 있는 공격 주사위 칸 수 (10개씩 4줄) */
const SLOT_COUNT = 40
/** 주사위 격자의 한 줄 칸 수 (CSS .dice-grid와 맞춘다) */
const GRID_COLUMNS = 10
/** 이 시간 이상 누르고 있으면 우클릭과 같은 '상성 표시'로 본다 (폰·태블릿용) */
const LONG_PRESS_MS = 450

/**
 * 공격 처리(룰북 8.7.4)를 손으로 굴리듯 따라가는 주사위 도우미.
 * - pick: 공격 주사위 개수 고르기 + 상성 주사위(S주사위) 켜고 끄기
 * - hit: 명중 굴림 결과. 누른 주사위 오른쪽이 어두워진다(실패). 길게 누르기/우클릭으로 상성 표시
 * - defense: 상성 표시 주사위는 고정, 나머지는 방어 굴림. 어두운 주사위 = 방어 실패 = 피해로 넘어감
 * - evade: 피해 주사위 전부(상성 포함) 회피 굴림. 어두운 주사위 = 회피 실패 = 최종 피해
 * 판정(명중 수치, 키워드 등)은 사람이 하고, 이 창은 주사위만 관리한다.
 */
type Stage = 'pick' | 'hit' | 'defense' | 'evade'

interface DiceState {
  stage: Stage
  /** pick 단계에서 고른 공격 주사위 수 */
  count: number
  surgeOn: boolean
  /** 상성 주사위 눈 (hit 단계에서만 보여 준다) */
  surgeValue: number | null
  /** defense 단계에서 방어 굴림 없이 피해가 되는 상성 주사위들 (오른쪽 끝에 어둡게 고정) */
  fixed: number[]
  /** 이번 단계에 굴린 주사위 (내림차순) */
  dice: number[]
  /** dice[i]가 정렬 전 굴린 순서로는 몇 번째였는지. 정렬 이동 연출에 쓴다 */
  order: number[]
  /** dice 중 앞에서부터 밝게 남는 수. null이면 아직 아무것도 누르지 않음 = 모두 밝음 (fixed는 dice 뒤, 오른쪽 끝에 그린다) */
  bright: number | null
  /** hit 단계에서 상성 표시가 붙은 주사위 수 (왼쪽부터) */
  surged: number
  /** 굴릴 때마다 올라가는 값. 주사위 굴림 애니메이션을 다시 걸기 위한 key */
  rollId: number
}

const INITIAL: DiceState = {
  stage: 'pick',
  count: 0,
  surgeOn: false,
  surgeValue: null,
  fixed: [],
  dice: [],
  order: [],
  bright: null,
  surged: 0,
  rollId: 0,
}

/** 3×3 칸(0~8) 중 눈금이 찍히는 자리. 진짜 주사위 배치를 따른다 */
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
}

/** 숫자 대신 눈금으로 그린 주사위 면 */
export function DieFace({ value }: { value: number }) {
  const on = PIPS[value] ?? []
  return (
    <span className="dice-face" data-value={value} aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={on.includes(i) ? 'dice-pip' : undefined} />
      ))}
    </span>
  )
}

const d6 = () => Math.floor(Math.random() * 6) + 1
/** n개를 굴려 내림차순으로 정렬하고, 각 주사위가 원래 몇 번째로 굴렸던 것인지도 함께 돌려준다 */
function rollSorted(n: number): { dice: number[]; order: number[] } {
  const sorted = Array.from({ length: n }, (_, i) => ({ value: d6(), i })).sort((a, b) => b.value - a.value || a.i - b.i)
  return { dice: sorted.map((d) => d.value), order: sorted.map((d) => d.i) }
}

/** 이번 단계에 굴린 주사위(dice) 중 밝게 남은 수. 상성 고정 주사위(fixed)는 세지 않는다 */
function brightCount(s: DiceState) {
  const total = s.dice.length
  return s.bright === null ? total : Math.min(s.bright, total)
}

/**
 * 주사위 i(0부터)를 눌렀을 때 새 bright 값. 같은 주사위를 거듭 누르면
 * '오른쪽만 어둡게 → 자신까지 어둡게 → 해제' 순으로 돈다(그래야 전부 실패도 표시할 수 있다)
 */
function nextBright(current: number | null, i: number): number | null {
  if (current === i + 1) return i
  if (current === i) return null
  return i + 1
}

/** '굴리기'를 눌렀을 때 다음 단계 상태 */
function advance(s: DiceState): DiceState {
  const rollId = s.rollId + 1
  if (s.stage === 'pick') {
    return {
      ...s,
      stage: 'hit',
      ...rollSorted(s.count),
      surgeValue: s.surgeOn ? d6() : null,
      fixed: [],
      bright: null,
      surged: 0,
      rollId,
    }
  }
  if (s.stage === 'hit') {
    const hits = brightCount(s)
    const surged = Math.min(s.surged, hits)
    return {
      ...s,
      stage: 'defense',
      fixed: s.dice.slice(0, surged),
      ...rollSorted(hits - surged),
      bright: null,
      surged: 0,
      rollId,
    }
  }
  // defense → evade: 상성 고정 주사위 + 방어 실패(어두운) 주사위가 모두 회피 굴림으로 넘어간다
  const failedDefense = s.dice.length - brightCount(s)
  return {
    ...s,
    stage: 'evade',
    fixed: [],
    ...rollSorted(s.fixed.length + failedDefense),
    bright: null,
    surged: 0,
    rollId,
  }
}

/** 눈금 섞기: 주사위마다 이 범위 안의 서로 다른 시점에 멈춘다 (ms) */
const SHUFFLE_MIN_MS = 350
const SHUFFLE_SPREAD_MS = 400
/** 섞는 동안 눈금을 바꾸는 간격 */
const SHUFFLE_TICK_MS = 70
/** 모두 멈춘 뒤 정렬 이동을 시작하기까지 쉬는 시간, 정렬 이동에 걸리는 시간 (CSS와 맞춘다) */
const SORT_DELAY_MS = 150
const SORT_MS = 380

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

interface RollAnim {
  rollId: number
  start: number
  /** 굴린 순서 j번째 주사위가 멈추는 시점 */
  stops: number[]
  surgeStop: number
  phase: 'shuffle' | 'sort' | 'done'
}

function makeAnim(rollId: number, count: number): RollAnim {
  const stop = () => SHUFFLE_MIN_MS + Math.random() * SHUFFLE_SPREAD_MS
  return {
    rollId,
    start: performance.now(),
    stops: Array.from({ length: count }, stop),
    surgeStop: stop(),
    phase: reducedMotion() ? 'done' : 'shuffle',
  }
}

/**
 * 굴림 연출 진행: shuffle(눈금 섞기) → sort(정렬 이동) → done. 섞는 동안은 짧은 간격으로 다시 그려
 * 눈금을 바꾼다. 반환값은 지금까지 흐른 시간(ms)
 */
function useRollAnim(anim: RollAnim | null, setAnim: (a: RollAnim) => void) {
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    if (!anim || anim.phase === 'done') return
    if (anim.phase === 'shuffle') {
      const end = Math.max(anim.surgeStop, ...anim.stops, 0)
      const tick = window.setInterval(() => setNow(performance.now()), SHUFFLE_TICK_MS)
      const timer = window.setTimeout(() => setAnim({ ...anim, phase: 'sort' }), end + SORT_DELAY_MS - (performance.now() - anim.start))
      return () => {
        window.clearInterval(tick)
        window.clearTimeout(timer)
      }
    }
    const timer = window.setTimeout(() => setAnim({ ...anim, phase: 'done' }), SORT_MS)
    return () => window.clearTimeout(timer)
  }, [anim, setAnim])
  return anim ? now - anim.start : 0
}

function Die({
  value,
  dim,
  surge,
  fixed,
  rolling,
  shift,
  onTap,
  onLongPress,
}: {
  value: number
  dim: boolean
  surge?: boolean
  fixed?: boolean
  /** 눈금 섞기 중이면 true: 흔들리며 아무 눈이나 보여 준다 */
  rolling?: boolean
  /** 정렬 전 자리까지의 칸 수 [가로, 세로]. 있으면 그 자리에 그려졌다가, 없어질 때 제자리로 미끄러진다 */
  shift?: [number, number]
  onTap: () => void
  onLongPress?: () => void
}) {
  const timer = useRef<number | null>(null)
  /** 길게 누르기가 이미 처리됐으면 뒤따르는 click/contextmenu는 무시한다 */
  const longPressed = useRef(false)

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }
  const onPointerDown = (e: PointerEvent) => {
    longPressed.current = false
    if (!onLongPress || e.pointerType === 'mouse') return
    clear()
    timer.current = window.setTimeout(() => {
      longPressed.current = true
      onLongPress()
    }, LONG_PRESS_MS)
  }

  return (
    <button
      type="button"
      aria-label={String(value)}
      className={`dice-die ${dim ? 'is-dim' : ''} ${surge ? 'is-surge' : ''} ${fixed ? 'is-fixed' : ''} ${rolling ? 'is-rolling' : ''} ${shift ? 'is-shifted' : ''}`}
      style={shift ? ({ '--dx': shift[0], '--dy': shift[1] } as CSSProperties) : undefined}
      onPointerDown={onPointerDown}
      onPointerUp={clear}
      onPointerLeave={clear}
      onPointerCancel={clear}
      onClick={() => {
        if (longPressed.current) {
          longPressed.current = false
          return
        }
        onTap()
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        if (longPressed.current || !onLongPress) return
        onLongPress()
      }}
    >
      <DieFace value={rolling ? d6() : value} />
    </button>
  )
}

type Mode = 'single' | 'rolloff' | 'attack' | 'calc'
const MODES: Mode[] = ['single', 'rolloff', 'attack', 'calc']
/** 마지막으로 쓴 모드를 이 기기에 기억해 다음에 열 때 그대로 보여 준다 */
const MODE_STORAGE_KEY = 'tmg-dice-mode'

function loadMode(): Mode {
  const saved = readLocalPref(MODE_STORAGE_KEY)
  return MODES.includes(saved as Mode) ? (saved as Mode) : 'attack'
}

/** 크게 그린 주사위 하나. 누를 때마다 새 눈이 나온다. value가 null이면 아직 굴리지 않은 빈 면 */
export function BigDie({ value, color, label, onRoll }: {
  value: number | null
  color?: string
  label: string
  onRoll: () => void
}) {
  // 새로 굴린 주사위(value가 있음)로 그려지면 잠깐 눈금을 섞다가 멈춘다. 굴릴 때마다 key로 새로 그려진다
  const [rolling, setRolling] = useState(() => value !== null && !reducedMotion())
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!rolling) return
    const tick = window.setInterval(() => setTick((n) => n + 1), SHUFFLE_TICK_MS)
    const timer = window.setTimeout(() => setRolling(false), SHUFFLE_MIN_MS + SHUFFLE_SPREAD_MS / 2)
    return () => {
      window.clearInterval(tick)
      window.clearTimeout(timer)
    }
  }, [rolling])
  const shown = value === null ? null : rolling ? d6() : value
  return (
    <button
      type="button"
      className={`dice-die dice-big ${color ? 'is-colored' : ''} ${rolling ? 'is-rolling' : ''}`}
      style={color ? ({ '--die-color': color } as CSSProperties) : undefined}
      onClick={onRoll}
      aria-label={value === null ? label : `${label} ${value}`}
    >
      {shown === null ? <span className="dice-big-empty">?</span> : <DieFace value={shown} />}
    </button>
  )
}

function SingleDie() {
  const t = useT()
  const [roll, setRoll] = useState<{ value: number | null; id: number }>({ value: null, id: 0 })
  return (
    <div className="dice-single">
      <BigDie
        key={roll.id}
        value={roll.value}
        label={t('주사위', 'Die')}
        onRoll={() => setRoll((r) => ({ value: d6(), id: r.id + 1 }))}
      />
      <p className="dice-hint">{t('주사위를 누르면 다시 굴려요.', 'Tap the die to roll.')}</p>
    </div>
  )
}

/** 굴림 대결 한 사람 칸: 주사위 2개(어느 쪽을 눌러도 둘 다 굴린다), 이름과 합계 */
export function RollOffPlayer({ roll, color, label, onRoll }: {
  roll: RollOffRoll
  color: string
  label: string
  onRoll: () => void
}) {
  const t = useT()
  const total = rollOffTotal(roll)
  return (
    <div className="dice-rolloff-player">
      <div className="dice-rolloff-pair">
        {[0, 1].map((k) => (
          <BigDie
            key={`${roll.id}-${k}`}
            value={roll.values ? roll.values[k] : null}
            color={color}
            label={t(`${label} 주사위 ${k + 1}`, `${label} die ${k + 1}`)}
            onRoll={onRoll}
          />
        ))}
      </div>
      <span className="dice-rolloff-name" style={{ color }}>
        {label}
        {total !== null && <span className="dice-rolloff-total">{t(` · 합 ${total}`, ` · total ${total}`)}</span>}
      </span>
    </div>
  )
}

/** 굴림 대결 두 플레이어 색 (빨강 / 파랑) */
const ROLLOFF_PLAYERS = [
  { color: '#dc2626', ko: '빨강', en: 'Red' },
  { color: '#2563eb', ko: '파랑', en: 'Blue' },
] as const

function RollOff() {
  const t = useT()
  const [rolls, setRolls] = useState<RollOffRoll[]>([EMPTY_ROLLOFF_ROLL, EMPTY_ROLLOFF_ROLL])
  const [a, b] = rolls.map(rollOffTotal)
  const result = a === null || b === null
    ? t('각자 주사위를 눌러 2D6을 굴려요. 합이 높은 쪽이 이겨요.', 'Each player taps to roll 2D6. Higher total wins.')
    : a === b
      ? t('동점, 다시 굴려요.', 'Tie, roll again.')
      : a > b
        ? t(`${ROLLOFF_PLAYERS[0].ko} 승`, `${ROLLOFF_PLAYERS[0].en} wins`)
        : t(`${ROLLOFF_PLAYERS[1].ko} 승`, `${ROLLOFF_PLAYERS[1].en} wins`)
  return (
    <div className="dice-rolloff">
      <div className="dice-rolloff-row">
        {ROLLOFF_PLAYERS.map((p, i) => (
          <RollOffPlayer
            key={p.color}
            roll={rolls[i]}
            color={p.color}
            label={t(p.ko, p.en)}
            onRoll={() => setRolls((rs) => rs.map((r, j) => (j === i ? rollTwoD6(r) : r)))}
          />
        ))}
      </div>
      <p className="dice-rolloff-result">{result}</p>
    </div>
  )
}

/**
 * races·roster를 넘기면 '계산' 탭(전투 계산기)이 생긴다. 그 로스터와 상대 로스터의 유닛을 고를 수 있다
 */
export function DiceHelperModal({ onClose, races, roster }: { onClose: () => void; races?: RaceData[]; roster?: Roster }) {
  const t = useT()
  const canCalc = !!races && !!roster
  const modes = canCalc ? MODES : MODES.filter((m) => m !== 'calc')
  const [savedMode, setMode] = useState<Mode>(loadMode)
  const mode = modes.includes(savedMode) ? savedMode : 'attack'
  const selectMode = (m: Mode) => {
    setMode(m)
    writeLocalPref(MODE_STORAGE_KEY, m)
  }
  const modeLabel: Record<Mode, string> = {
    single: canCalc ? t('하나', 'Single') : t('주사위 하나', 'Single die'),
    rolloff: t('굴림 대결', 'Roll-off'),
    attack: t('공격', 'Attack'),
    calc: t('계산', 'Odds'),
  }
  const [state, setState] = useState<DiceState>(INITIAL)
  const [history, setHistory] = useState<DiceState[]>([])

  const update = (next: DiceState) => {
    setHistory((h) => [...h, state])
    setState(next)
  }
  const undo = () => {
    if (history.length === 0) return
    setState(history[history.length - 1])
    setHistory((h) => h.slice(0, -1))
  }

  const [anim, setAnim] = useState<RollAnim | null>(null)
  const elapsed = useRollAnim(anim, setAnim)
  const roll = () => {
    const next = advance(state)
    update(next)
    setAnim(makeAnim(next.rollId, next.dice.length))
  }

  const s = state
  const bright = brightCount(s)
  /** 이 화면의 굴림 연출이 아직 진행 중이면 그 단계 (되돌리기로 이전 화면에 오면 연출 없음) */
  const animPhase = anim && anim.rollId === s.rollId ? anim.phase : 'done'
  /** 연출 중에 주사위 영역을 누르면 바로 결과로 넘어간다 */
  const skipAnim = () => {
    if (anim) setAnim({ ...anim, phase: 'done' })
  }
  const stageTitle = {
    pick: t('공격 주사위', 'Attack dice'),
    hit: t('명중 굴림', 'Hit roll'),
    defense: t('방어 굴림', 'Armour roll'),
    evade: t('회피 굴림', 'Evade roll'),
  }[s.stage]

  /** 단계마다 다음으로 넘어가는 주사위 수 요약 */
  const summary = (() => {
    if (s.stage === 'pick') return t(`${s.count}개`, `${s.count} dice`)
    if (s.stage === 'hit') {
      const surged = Math.min(s.surged, bright)
      return surged > 0
        ? t(`명중 ${bright} · 상성 ${surged}`, `${bright} hits · ${surged} surge`)
        : t(`명중 ${bright}`, `${bright} hits`)
    }
    const damage = s.stage === 'defense'
      ? s.fixed.length + (s.dice.length - bright)
      : s.dice.length - bright
    if (s.bright === null) return s.stage === 'defense' && s.fixed.length > 0
      ? t(`상성 ${s.fixed.length}`, `${s.fixed.length} surge`)
      : ''
    return s.stage === 'evade'
      ? t(`최종 피해 주사위 ${damage}`, `${damage} damage dice`)
      : t(`피해 주사위 ${damage}`, `${damage} damage dice`)
  })()

  const hint = {
    pick: t('칸을 눌러 공격 주사위 수를 고르세요.', 'Tap squares to choose how many attack dice.'),
    hit: t('누른 주사위 오른쪽은 실패로 어두워져요. 길게 누르면 그 주사위까지 왼쪽에 상성 표시.', 'Tap a die to dim the ones right of it. Long-press to mark surge up to it.'),
    defense: t('오른쪽 끝 상성 주사위는 처음부터 방어 실패예요. 누른 주사위 오른쪽(어두운 쪽)도 방어 실패예요.', 'Surge dice skip the armour roll and already count as failed. Dimmed dice right of your tap failed too.'),
    evade: t('누른 주사위 오른쪽(어두운 쪽)이 회피 실패, 최종 피해예요.', 'Dimmed dice right of your tap failed to evade and deal damage.'),
  }[s.stage]

  const canRoll = s.stage !== 'pick' || s.count > 0

  const footer = (
    <div className="dice-footer">
      <button type="button" className="btn dice-undo" onClick={undo} disabled={history.length === 0}>
        {t('되돌리기', 'Undo')}
      </button>
      {s.stage !== 'evade' ? (
        <button type="button" className="btn dice-roll" onClick={roll} disabled={!canRoll}>
          {t('굴리기', 'Roll')}
        </button>
      ) : (
        <button type="button" className="btn dice-roll" onClick={() => update({ ...INITIAL, count: s.count, surgeOn: s.surgeOn, rollId: s.rollId + 1 })}>
          {t('처음으로', 'Start over')}
        </button>
      )}
    </div>
  )

  return (
    <Modal
      title={t('주사위', 'Dice')}
      onClose={onClose}
      footer={mode === 'attack' ? footer : undefined}
      className={`modal-panel-narrow dice-modal ${mode === 'calc' ? 'dice-modal-calc' : ''}`}
    >
      <div className="dice-mode-tabs" role="tablist" style={{ gridTemplateColumns: `repeat(${modes.length}, 1fr)` }}>
        {modes.map((m) => (
          <button
            type="button"
            role="tab"
            key={m}
            aria-selected={mode === m}
            className={`dice-mode-tab ${mode === m ? 'is-active' : ''}`}
            onClick={() => selectMode(m)}
          >
            {modeLabel[m]}
          </button>
        ))}
      </div>

      {mode === 'single' && <SingleDie />}
      {mode === 'rolloff' && <RollOff />}
      {mode === 'calc' && races && roster && <CombatCalc races={races} roster={roster} />}
      {mode === 'attack' && (
      <>
      <div className="dice-stage-head">
        <span className="dice-stage-title">{stageTitle}</span>
        <span className="dice-stage-summary">{summary}</span>
      </div>
      <p className="dice-hint">{hint}</p>

      {s.stage === 'pick' ? (
        <>
          <div className="dice-grid">
            {Array.from({ length: SLOT_COUNT }, (_, i) => (
              <button
                type="button"
                key={i}
                className={`dice-slot ${i < s.count ? 'is-selected' : ''}`}
                onClick={() => update({ ...s, count: s.count === i + 1 ? i : i + 1 })}
                aria-label={t(`${i + 1}개`, `${i + 1} dice`)}
              >
                {i < s.count ? i + 1 : ''}
              </button>
            ))}
          </div>
          <div className="dice-surge-row">
            <button
              type="button"
              className={`dice-die dice-surge-toggle ${s.surgeOn ? 'is-on' : ''}`}
              onClick={() => update({ ...s, surgeOn: !s.surgeOn })}
              aria-pressed={s.surgeOn}
            >
              S
            </button>
            <span className="dice-surge-label">{s.surgeOn ? t('상성 주사위 켬', 'Surge die on') : t('상성 주사위 끔', 'Surge die off')}</span>
          </div>
        </>
      ) : (
        <>
          <div
            className="dice-grid"
            onClickCapture={(e) => {
              if (animPhase === 'done') return
              e.stopPropagation()
              skipAnim()
            }}
          >
            {[...s.dice, ...s.fixed].map((value, i) => {
              const isFixed = i >= s.dice.length
              // 굴린 주사위가 정렬 전 몇 번째 자리였는지: 섞는 동안은 그 자리에 그렸다가 정렬 이동 때 제자리로 옮긴다
              const from = isFixed ? i : (s.order[i] ?? i)
              const shift: [number, number] = [(from % GRID_COLUMNS) - (i % GRID_COLUMNS), Math.floor(from / GRID_COLUMNS) - Math.floor(i / GRID_COLUMNS)]
              const rolling = !isFixed && animPhase === 'shuffle' && elapsed < (anim?.stops[from] ?? 0)
              return (
                <Die
                  key={`${s.rollId}-${i}`}
                  value={value}
                  rolling={rolling}
                  shift={animPhase === 'shuffle' && (shift[0] !== 0 || shift[1] !== 0) ? shift : undefined}
                  // 방어 굴림에서 상성 주사위는 방어 굴림 없이 피해가 되므로 처음부터 실패(어둡게)로 보여 준다
                  dim={isFixed || i >= bright}
                  fixed={isFixed}
                  surge={isFixed || (s.stage === 'hit' && i < s.surged)}
                  onTap={() => {
                    if (!isFixed) update({ ...s, bright: nextBright(s.bright, i) })
                  }}
                  onLongPress={s.stage === 'hit' ? () => update({ ...s, surged: s.surged === i + 1 ? 0 : i + 1 }) : undefined}
                />
              )
            })}
            {s.fixed.length + s.dice.length === 0 && <span className="dice-empty">{t('주사위 없음', 'No dice')}</span>}
          </div>
          {s.stage === 'hit' && s.surgeValue !== null && (
            <div className="dice-surge-row">
              <span
                key={s.rollId}
                className={`dice-die dice-surge-toggle is-on is-result ${animPhase === 'shuffle' && elapsed < (anim?.surgeStop ?? 0) ? 'is-rolling' : ''}`}
                aria-label={String(s.surgeValue)}
              >
                <DieFace value={animPhase === 'shuffle' && elapsed < (anim?.surgeStop ?? 0) ? d6() : s.surgeValue} />
              </span>
              <span className="dice-surge-label">{t('상성 주사위', 'Surge die')}</span>
            </div>
          )}
        </>
      )}
      </>
      )}
    </Modal>
  )
}

/** 플레이 화면 헤더의 주사위 버튼 아이콘 (눈 5개 주사위) */
export function DiceIcon() {
  return (
    <svg className="dice-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="8" cy="8" r="1.7" fill="currentColor" />
      <circle cx="16" cy="8" r="1.7" fill="currentColor" />
      <circle cx="12" cy="12" r="1.7" fill="currentColor" />
      <circle cx="8" cy="16" r="1.7" fill="currentColor" />
      <circle cx="16" cy="16" r="1.7" fill="currentColor" />
    </svg>
  )
}

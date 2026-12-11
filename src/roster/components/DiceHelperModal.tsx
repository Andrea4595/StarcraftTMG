import { useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { useT } from '../../LangContext'
import { Modal } from './Modal'
import './diceHelper.css'

/** 1단계에서 고를 수 있는 공격 주사위 칸 수 (10개씩 4줄) */
const SLOT_COUNT = 40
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
  /** defense 단계에서 방어 굴림 없이 고정된 상성 주사위들 (왼쪽에 고정) */
  fixed: number[]
  /** 이번 단계에 굴린 주사위 (내림차순) */
  dice: number[]
  /** 앞에서부터 밝게 남는 주사위 수(fixed 포함). null이면 아직 아무것도 누르지 않음 = 모두 밝음 */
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
function DieFace({ value }: { value: number }) {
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
const rollSorted = (n: number) => Array.from({ length: n }, d6).sort((a, b) => b - a)

/** 단계 내 주사위 전체(고정 + 굴린 것) 중 밝게 남은 수 */
function brightCount(s: DiceState) {
  const total = s.fixed.length + s.dice.length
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
      dice: rollSorted(s.count),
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
      dice: rollSorted(hits - surged),
      bright: null,
      surged: 0,
      rollId,
    }
  }
  // defense → evade: 상성 고정 주사위 + 방어 실패(어두운) 주사위가 모두 회피 굴림으로 넘어간다
  const failedDefense = s.dice.length - Math.max(0, brightCount(s) - s.fixed.length)
  return {
    ...s,
    stage: 'evade',
    fixed: [],
    dice: rollSorted(s.fixed.length + failedDefense),
    bright: null,
    surged: 0,
    rollId,
  }
}

function Die({
  value,
  dim,
  surge,
  fixed,
  onTap,
  onLongPress,
}: {
  value: number
  dim: boolean
  surge?: boolean
  fixed?: boolean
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
      className={`dice-die ${dim ? 'is-dim' : ''} ${surge ? 'is-surge' : ''} ${fixed ? 'is-fixed' : ''}`}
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
      <DieFace value={value} />
    </button>
  )
}

type Mode = 'single' | 'rolloff' | 'attack'
const MODES: Mode[] = ['single', 'rolloff', 'attack']
/** 마지막으로 쓴 모드를 이 기기에 기억해 다음에 열 때 그대로 보여 준다 */
const MODE_STORAGE_KEY = 'tmg-dice-mode'

function loadMode(): Mode {
  try {
    const saved = localStorage.getItem(MODE_STORAGE_KEY)
    return MODES.includes(saved as Mode) ? (saved as Mode) : 'attack'
  } catch {
    return 'attack'
  }
}

/** 크게 그린 주사위 하나. 누를 때마다 새 눈이 나온다. value가 null이면 아직 굴리지 않은 빈 면 */
function BigDie({ value, color, label, onRoll }: {
  value: number | null
  color?: string
  label: string
  onRoll: () => void
}) {
  return (
    <button
      type="button"
      className={`dice-die dice-big ${color ? 'is-colored' : ''}`}
      style={color ? ({ '--die-color': color } as CSSProperties) : undefined}
      onClick={onRoll}
      aria-label={value === null ? label : `${label} ${value}`}
    >
      {value === null ? <span className="dice-big-empty">?</span> : <DieFace value={value} />}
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

/** 롤오프 두 플레이어 색 (빨강 / 파랑) */
const ROLLOFF_PLAYERS = [
  { color: '#dc2626', ko: '빨강', en: 'Red' },
  { color: '#2563eb', ko: '파랑', en: 'Blue' },
] as const

function RollOff() {
  const t = useT()
  const [rolls, setRolls] = useState<{ value: number | null; id: number }[]>([
    { value: null, id: 0 },
    { value: null, id: 0 },
  ])
  const [a, b] = rolls.map((r) => r.value)
  const result = a === null || b === null
    ? t('두 주사위를 각각 눌러 굴려요.', 'Tap each die to roll.')
    : a === b
      ? t('동점, 다시 굴려요.', 'Tie, roll again.')
      : a > b
        ? t(`${ROLLOFF_PLAYERS[0].ko} 승`, `${ROLLOFF_PLAYERS[0].en} wins`)
        : t(`${ROLLOFF_PLAYERS[1].ko} 승`, `${ROLLOFF_PLAYERS[1].en} wins`)
  return (
    <div className="dice-rolloff">
      <div className="dice-rolloff-row">
        {ROLLOFF_PLAYERS.map((p, i) => (
          <div key={p.color} className="dice-rolloff-player">
            <BigDie
              key={rolls[i].id}
              value={rolls[i].value}
              color={p.color}
              label={t(p.ko, p.en)}
              onRoll={() => setRolls((rs) => rs.map((r, j) => (j === i ? { value: d6(), id: r.id + 1 } : r)))}
            />
            <span className="dice-rolloff-name" style={{ color: p.color }}>{t(p.ko, p.en)}</span>
          </div>
        ))}
      </div>
      <p className="dice-rolloff-result">{result}</p>
    </div>
  )
}

export function DiceHelperModal({ onClose }: { onClose: () => void }) {
  const t = useT()
  const [mode, setMode] = useState<Mode>(loadMode)
  const selectMode = (m: Mode) => {
    setMode(m)
    try {
      localStorage.setItem(MODE_STORAGE_KEY, m)
    } catch {
      // 저장 못 해도 이번에 연 창에서는 그대로 쓴다
    }
  }
  const modeLabel: Record<Mode, string> = {
    single: t('주사위 하나', 'Single die'),
    rolloff: t('롤오프', 'Roll-off'),
    attack: t('공격', 'Attack'),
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

  const s = state
  const bright = brightCount(s)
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
      ? s.fixed.length + (s.dice.length - Math.max(0, bright - s.fixed.length))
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
    defense: t('상성 주사위는 고정돼요. 누른 주사위 오른쪽(어두운 쪽)이 방어 실패예요.', 'Surge dice stay fixed. Dimmed dice right of your tap failed the armour roll.'),
    evade: t('누른 주사위 오른쪽(어두운 쪽)이 회피 실패, 최종 피해예요.', 'Dimmed dice right of your tap failed to evade and deal damage.'),
  }[s.stage]

  const canRoll = s.stage !== 'pick' || s.count > 0

  const footer = (
    <div className="dice-footer">
      <button type="button" className="btn dice-undo" onClick={undo} disabled={history.length === 0}>
        {t('되돌리기', 'Undo')}
      </button>
      {s.stage !== 'evade' ? (
        <button type="button" className="btn dice-roll" onClick={() => update(advance(s))} disabled={!canRoll}>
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
      className="modal-panel-narrow dice-modal"
    >
      <div className="dice-mode-tabs" role="tablist">
        {MODES.map((m) => (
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
          <div className="dice-grid">
            {[...s.fixed, ...s.dice].map((value, i) => {
              const isFixed = i < s.fixed.length
              return (
                <Die
                  key={`${s.rollId}-${i}`}
                  value={value}
                  dim={i >= bright}
                  fixed={isFixed}
                  surge={isFixed || (s.stage === 'hit' && i < s.surged)}
                  onTap={() => update({ ...s, bright: nextBright(s.bright, i) })}
                  onLongPress={s.stage === 'hit' ? () => update({ ...s, surged: s.surged === i + 1 ? 0 : i + 1 }) : undefined}
                />
              )
            })}
            {s.fixed.length + s.dice.length === 0 && <span className="dice-empty">{t('주사위 없음', 'No dice')}</span>}
          </div>
          {s.stage === 'hit' && s.surgeValue !== null && (
            <div className="dice-surge-row">
              <span key={s.rollId} className="dice-die dice-surge-toggle is-on is-result" aria-label={String(s.surgeValue)}>
                <DieFace value={s.surgeValue} />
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
    <svg className="dice-icon" viewBox="0 0 24 24" width="1.2em" height="1.2em" aria-hidden="true">
      <rect x="3" y="3" width="1.2em" height="1.2em" rx="4" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="8" cy="8" r="1.6" fill="currentColor" />
      <circle cx="16" cy="8" r="1.6" fill="currentColor" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
      <circle cx="8" cy="16" r="1.6" fill="currentColor" />
      <circle cx="16" cy="16" r="1.6" fill="currentColor" />
    </svg>
  )
}

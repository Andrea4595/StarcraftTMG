import { useEffect, useRef, useState } from 'react'
import { DieFace } from '../components/DieFace'
import { useT } from '../LangContext'
import { ORDER, type LadderData, type LadderStep } from './diceLadderData'

/**
 * 공격 굴림을 주사위 한 줄씩 내려가며 보여 준다.
 * 1줄: 주사위를 모두 일렬로 굴린다 → 명중한 주사위만 같은 열 그대로 아래 줄로 내려 방어 굴림
 * → 못 막은 주사위만 다시 아래로 (회피가 있으면 그 줄에서 회피 굴림) → 마지막 줄에 주사위마다 피해.
 * 굴림 화면(AttackDice)과 튜토리얼이 함께 쓴다. 엔진 굴림이 없어도 LadderData만 만들면 그릴 수 있다.
 */

type Cell =
  | { k: 'none' }
  | { k: 'die'; v: number; tone?: 'def' | 'evade'; miss?: boolean; skip?: boolean; forced?: boolean; harder?: boolean; roll?: boolean; carry?: boolean; from?: number; fromTone?: 'def' }
  | { k: 'dmg'; v: number; carry?: boolean }
  /** 명중 X(Y)의 바로 명중 (굴리지 않음) */
  | { k: 'auto' }

interface Row {
  step: LadderStep
  label: string
  cells: Cell[]
  evade?: boolean
  notes?: { ko: string; en: string }[]
}

const prevOf = (c: Cell): { from?: number; fromTone?: 'def' } => (c.k === 'die' ? { from: c.v, fromTone: c.tone === 'def' ? 'def' : undefined } : {})

/** 행 단위 레이아웃. 열은 명중 굴림 주사위 순서 그대로 */
function layout(d: LadderData, upTo: LadderStep, t: (ko: string, en: string) => string): Row[] {
  const n = d.hit.dice.length
  const at = ORDER.indexOf(upTo)
  const has = (s: LadderStep) => ORDER.indexOf(s) <= at
  const rows: Row[] = []
  const skipSet = new Set(has('surge') || has('defense') ? d.skip : [])
  rows.push({
    step: 'hit',
    label: d.hit.auto && d.hit.label ? t(d.hit.label.ko, d.hit.label.en) : `${d.hit.label ? t(d.hit.label.ko, d.hit.label.en) : t('명중', 'Hit')} ${d.hit.target}+`,
    cells: d.hit.auto ? d.hit.dice.map((): Cell => ({ k: 'auto' })) : d.hit.dice.map((v, i) => ({ k: 'die', v, miss: !d.hit.ok[i], skip: skipSet.has(i), forced: d.hit.forced?.includes(i), harder: d.hit.harder?.includes(i), roll: true })),
    notes: d.hit.notes,
  })
  const hitCols = d.hit.ok.flatMap((ok, i) => (ok ? [i] : []))
  if (!hitCols.length) return rows
  // 방어 줄: 명중한 열만 내려온다. 바로 피해 열은 그대로(빨간 테두리), 나머지는 방어 주사위로 굴린다
  const armCols = hitCols.filter((c) => !d.skip.includes(c))
  const armSaved = new Set<number>()
  if (has('defense') || (has('evade') && d.evade) || has('damage')) {
    const cells: Cell[] = Array.from({ length: n }, () => ({ k: 'none' }))
    hitCols.forEach((c) => {
      const j = armCols.indexOf(c)
      if (j < 0 || j >= d.armour.dice.length) cells[c] = { k: 'die', v: d.hit.dice[c], skip: true, carry: true }
      else {
        if (d.armour.ok[j]) armSaved.add(c)
        cells[c] = { k: 'die', v: d.armour.dice[j], tone: 'def', miss: d.armour.ok[j], forced: d.armour.forced?.includes(j), roll: true, carry: true, ...(d.hit.auto ? {} : { from: d.hit.dice[c] }) }
      }
    })
    rows.push({ step: 'defense', label: d.armour.dice.length ? `${t('방어', 'Armour')} ${Math.min(7, d.armour.target)}+` : t('방어 없음', 'No save'), cells, notes: d.armour.notes })
  } else return rows
  const dmgCols = hitCols.filter((c) => !armSaved.has(c))
  let finalCols = dmgCols
  if (d.evade && (has('evade') || has('damage'))) {
    const ev = d.evade
    const above = rows[rows.length - 1].cells
    const cells: Cell[] = Array.from({ length: n }, () => ({ k: 'none' }))
    dmgCols.forEach((c, j) => {
      cells[c] = j < ev.dice.length ? { k: 'die', v: ev.dice[j], tone: 'evade', miss: ev.ok[j], roll: true, carry: true, ...prevOf(above[c]) } : { k: 'none' }
    })
    finalCols = dmgCols.filter((_, j) => !ev.ok[j])
    rows.push({ step: 'evade', label: `${t('회피', 'Evade')} ${ev.target}+`, cells, evade: true })
  }
  if (has('damage') && finalCols.length) {
    const cells: Cell[] = Array.from({ length: n }, () => ({ k: 'none' }))
    finalCols.forEach((c) => (cells[c] = { k: 'dmg', v: d.damagePer, carry: true }))
    rows.push({ step: 'damage', label: t('피해', 'Damage'), cells })
  }
  return rows
}

/** 한 덩어리 최대 열 수. 이보다 적으면 두 줄로 나누지 않고 주사위를 작게 (사용자 2026-12-19) */
const MAX_COLS = 40
/** 이보다 많으면 칸 사이를 좁히고 글자를 줄인다 */
const DENSE_COLS = 12

const LADDER_CARRY_MS = 450
const LADDER_ROLL_MS = 750

/**
 * upTo: 이 단계까지 줄을 보여 준다. fresh: 이 단계에서 새로 생긴 줄을 내려오고 굴리는 모습으로 (그 앞 단계 = prev)
 */
/** onSettled: 주사위가 다 내려오고 다 굴러 멈춘 순간 (자동 넘김 게이지를 이때부터 채운다) */
export function DiceLadder({ data, upTo, prev, animate = true, onSettled }: { data: LadderData; upTo: LadderStep; prev?: LadderStep; animate?: boolean; onSettled?: () => void }) {
  const t = useT()
  const rows = layout(data, upTo, t)
  const prevAt = prev ? ORDER.indexOf(prev) : -1
  const isNew = (r: Row) => animate && ORDER.indexOf(r.step) > prevAt
  const anyCarry = rows.some((r) => isNew(r) && r.step !== 'hit')
  const anyRoll = rows.some((r) => isNew(r) && r.step !== 'damage')
  /** carry: 위 줄에서 내려오는 중 · rolling: 굴리는 중 · done */
  const [phase, setPhase] = useState<'carry' | 'rolling' | 'done'>(!animate ? 'done' : anyCarry ? 'carry' : anyRoll ? 'rolling' : 'done')
  const [tick, setTick] = useState(0)
  const settledRef = useRef(onSettled)
  settledRef.current = onSettled
  useEffect(() => {
    if (phase === 'done') {
      settledRef.current?.()
      return
    }
    if (phase === 'carry') {
      const to = window.setTimeout(() => setPhase(anyRoll ? 'rolling' : 'done'), LADDER_CARRY_MS)
      return () => window.clearTimeout(to)
    }
    const iv = window.setInterval(() => setTick((x) => x + 1), 70)
    const to = window.setTimeout(() => setPhase('done'), LADDER_ROLL_MS)
    return () => {
      window.clearInterval(iv)
      window.clearTimeout(to)
    }
  }, [phase, anyRoll])

  const n = data.hit.dice.length
  const chunks = Math.max(1, Math.ceil(n / MAX_COLS))
  const per = Math.ceil(n / chunks)
  const surgeRolling = isNew(rows[0]) && phase !== 'done'

  const cellEl = (r: Row, c: Cell, i: number) => {
    if (c.k === 'none') return <span key={i} className="sim-ladder-cell" />
    const fresh = isNew(r)
    const carry = fresh && 'carry' in c && c.carry
    const carryCls = carry ? (phase === 'carry' ? ' is-carry' : '') : ''
    if (c.k === 'auto')
      return (
        <span key={i} className="sim-ladder-cell">
          <span className="sim-ladder-auto" title={t('바로 명중', 'Automatic hit')}>{t('명중', 'Hit')}</span>
        </span>
      )
    if (c.k === 'dmg')
      return (
        <span key={i} className="sim-ladder-cell">
          <span className={`sim-ladder-dmg${carryCls}${fresh && phase !== 'done' ? ' is-pending' : ''}`}>{c.v}</span>
        </span>
      )
    // 내려오는 동안은 윗줄 주사위 모습 그대로, 다 내려오면 굴린다
    const rollingNow = fresh && c.roll && (phase === 'rolling' || (phase === 'carry' && r.step === 'hit'))
    const showPrev = fresh && c.roll && phase === 'carry' && r.step !== 'hit'
    const v = rollingNow ? ((tick * 7 + i * 3) % 6) + 1 : showPrev && c.from !== undefined ? c.from : c.v
    const tone = showPrev ? c.fromTone : c.tone
    const miss = !rollingNow && !showPrev && c.miss
    return (
      <span key={i} className="sim-ladder-cell">
        <span className={`sim-die ${tone ? `sim-die-${tone}` : ''}${miss ? ' is-miss' : ''}${c.skip && !miss ? ' is-skip' : ''}${c.forced && !rollingNow && !showPrev ? ' is-forced' : ''}${c.harder ? ' is-harder' : ''}${rollingNow ? ' is-rolling' : ''}${carryCls}`}>
          <DieFace value={Math.min(6, Math.max(1, v))} />
        </span>
      </span>
    )
  }

  return (
    <div className="sim-ladder">
      {Array.from({ length: chunks }, (_, ci) => {
        const from = ci * per
        const to = Math.min(n, from + per)
        return (
          <div key={ci} className={`sim-ladder-block${to - from > DENSE_COLS ? ' is-dense' : ''}`} style={{ ['--cols' as string]: to - from + (data.surge ? 1 : 0) }}>
            {rows.map((r) => (
              <div key={r.step} className={`sim-ladder-row${r.evade ? ' is-evade' : ''}${r.step === 'damage' ? ' is-dmg' : ''}`}>
                <span className="sim-ladder-label">
                  {r.label}
                </span>
                <span className="sim-ladder-cells">
                  {/* 상성 주사위: 명중 줄 맨 왼쪽 칸. 다른 줄은 그 칸을 비워 열을 맞춘다 */}
                  {data.surge && (
                    <span className="sim-ladder-cell">
                      {r.step === 'hit' && ci === 0 && (
                        <span className={`sim-die sim-die-surge${surgeRolling ? ' is-rolling' : ''}${upTo !== 'hit' && !data.surge.applies ? ' is-miss' : ''}`}>
                          <DieFace value={surgeRolling ? ((tick * 5) % 3) + 1 : Math.min(6, Math.max(1, data.surge.value))} />
                        </span>
                      )}
                    </span>
                  )}
                  {r.cells.slice(from, to).map((c, i) => cellEl(r, c, from + i))}
                </span>
                {ci === chunks - 1 && !(isNew(r) && phase !== 'done') && r.notes?.map((x, k) => (
                  <span key={k} className="sim-ladder-why">
                    {t(x.ko, x.en)}
                  </span>
                ))}
                {r.evade && ci === chunks - 1 && data.evade?.why && <span className="sim-ladder-why">{t(`회피하는 이유: ${data.evade.why.ko}`, `Evade: ${data.evade.why.en}`)}</span>}
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
}

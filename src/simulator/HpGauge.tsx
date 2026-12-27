/**
 * 체력 게이지 (사용자 2026-12-27): 유닛의 체력을 체력 1칸씩 세로로 자른 게이지로 보인다.
 * 모형마다 한 묶음, 첫 모형(피해 마커가 놓이는 모형)에는 보호막 칸이 뒤에 붙고 피해는 오른쪽 끝부터 빠진다.
 * 파괴된 모형은 빈 묶음으로 남긴다.
 */
import type { Unit } from '../engine'
import { shieldHp } from '../engine/attack'
import { useT } from '../LangContext'
import './HpGauge.css'

type Cell = 'hp' | 'shield' | 'lost' | 'gone'

/** 첫 모형의 칸: 체력 → 보호막 순, 피해는 끝(보호막)부터 */
function frontCells(u: Unit): Cell[] {
  const hp = u.card.stat.hp
  const sh = shieldHp(u)
  const cells: Cell[] = [...Array<Cell>(hp).fill('hp'), ...Array<Cell>(sh).fill('shield')]
  const dmg = Math.min(u.damage, cells.length)
  for (let i = cells.length - dmg; i < cells.length; i++) cells[i] = 'lost'
  return cells
}

export function hpTotals(u: Unit) {
  const hp = u.card.stat.hp
  const sh = shieldHp(u)
  const max = Math.max(u.maxModels ?? 0, u.models.length) * hp + sh
  const left = u.models.length ? u.models.length * hp + sh - u.damage : 0
  return { left: Math.max(0, left), max }
}

export function HpGauge({ unit }: { unit: Unit }) {
  const t = useT()
  const hp = unit.card.stat.hp
  const total = Math.max(unit.maxModels ?? 0, unit.models.length)
  const groups: Cell[][] = []
  for (let i = 0; i < total; i++) {
    if (i >= unit.models.length) groups.push(Array<Cell>(hp).fill('gone'))
    else if (i === 0) groups.push(frontCells(unit))
    else groups.push(Array<Cell>(hp).fill('hp'))
  }
  const { left, max } = hpTotals(unit)
  const sh = shieldHp(unit)
  const label = t(
    `체력 ${left}/${max}${unit.damage > 0 ? ` (피해 마커 ${unit.damage})` : ''}${sh ? ` · 보호막 ${sh} 포함` : ''}`,
    `HP ${left}/${max}${unit.damage > 0 ? ` (damage ${unit.damage})` : ''}${sh ? ` · incl. ${sh} shield` : ''}`,
  )
  return (
    <div className="sim-hp" role="img" aria-label={label} title={label}>
      <span className={`sim-hp-num${left < max ? ' is-hurt' : ''}`}>
        {left}
        <small>/{max}</small>
      </span>
      <span className="sim-hp-models">
        {groups.map((cells, gi) => (
          <span key={gi} className={`sim-hp-model${cells[0] === 'gone' ? ' is-gone' : ''}`}>
            {cells.map((c, ci) => (
              <span key={ci} className={`sim-hp-cell is-${c}`} />
            ))}
          </span>
        ))}
      </span>
    </div>
  )
}

/** 판 위 이름표 아래: 다친 유닛만, 피해가 놓인 첫 모형의 칸 (판 단위 SVG) */
const BOARD_CELL = 0.34
const BOARD_MAX_W = 3.4
const BOARD_GAP = 0.05
const BOARD_H = 0.35
/** 이름 글씨 기준선에서 게이지 위쪽까지 */
const BOARD_TOP = 0.28
const boardCell = (n: number) => Math.min(BOARD_CELL, (BOARD_MAX_W + BOARD_GAP) / n - BOARD_GAP)
const boardBarW = (n: number) => n * boardCell(n) + (n - 1) * BOARD_GAP

export function boardHpWidth(u: Unit): number {
  if (!(u.damage > 0)) return 0
  return boardBarW(frontCells(u).length) + 0.2
}

/** 이름표 아래로 게이지가 차지하는 높이 (이름표 자리 잡기용) */
export function boardHpHeight(u: Unit): number {
  return u.damage > 0 ? BOARD_TOP + BOARD_H : 0
}

export function BoardHpBar({ unit, cx, y }: { unit: Unit; cx: number; y: number }) {
  const t = useT()
  if (!(unit.damage > 0)) return null
  const cells = frontCells(unit)
  const n = cells.length
  const cw = boardCell(n)
  const w = boardBarW(n)
  const x = cx - w / 2
  const top = y + BOARD_TOP
  const left = cells.filter((c) => c !== 'lost').length
  return (
    <g className="sim-hp-board" pointerEvents="none">
      <title>{t(`첫 모형 체력 ${left}/${n} (피해 마커 ${unit.damage})`, `Front model HP ${left}/${n} (damage ${unit.damage})`)}</title>
      <rect className="sim-hp-board-bg" x={x - 0.07} y={top - 0.07} width={w + 0.14} height={BOARD_H + 0.14} rx={0.1} />
      {cells.map((c, i) => (
        <rect key={i} className={`sim-hp-board-cell is-${c}`} x={x + i * (cw + BOARD_GAP)} y={top} width={cw} height={BOARD_H} rx={0.04} />
      ))}
    </g>
  )
}

/**
 * 무르기 한 번의 까닭 나누기 (scripts/undo-report.ts). 나누는 법은 그 스크립트 머리말에
 */
import type { Cmd } from '../engine'
import type { UndoEntry } from './gameRecord'

const MISTAP_MS = 2500
const NUDGE = 1.5

export type UndoKind = '잘못 누름' | '위치 보정' | '위치 다시 고름' | '같은 선택 다시' | '계획 바꿈' | '모름'

const center = (c: Cmd) => {
  const ms = c.t === 'move' || c.t === 'place' || c.t === 'deploy' || c.t === 'pileIn' ? c.models : null
  if (!ms?.length) return null
  return { x: ms.reduce((n, m) => n + m.x, 0) / ms.length, y: ms.reduce((n, m) => n + m.y, 0) / ms.length }
}
const key = (c: Cmd) => [c.t, 'unit' in c ? c.unit : '', c.t === 'ability' ? c.id : '', c.t === 'move' ? c.how : '', c.t === 'mission' ? c.action : ''].join('|')

export function classify(u: UndoEntry): { kind: UndoKind; moved?: number } {
  if (u.ms < MISTAP_MS) return { kind: '잘못 누름' }
  const nx = u.next
  if (!nx) return { kind: '모름' }
  if (key(nx) !== key(u.undone)) return { kind: '계획 바꿈' }
  const a = center(u.undone)
  const b = center(nx)
  if (a && b) {
    const moved = Math.hypot(a.x - b.x, a.y - b.y)
    if (moved < 0.05 && JSON.stringify(nx) === JSON.stringify(u.undone)) return { kind: '같은 선택 다시', moved }
    return { kind: moved <= NUDGE ? '위치 보정' : '위치 다시 고름', moved }
  }
  return { kind: JSON.stringify(nx) === JSON.stringify(u.undone) ? '같은 선택 다시' : '계획 바꿈' }
}


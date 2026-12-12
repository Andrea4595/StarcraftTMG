import type { PlayerColor } from '../data/scenario'
import type { ScenarioKind } from './components/ScenarioCardsSection'

/**
 * 게임 준비(기본 규칙서 9.2 임무 선택 및 드래프트)의 화면과 상관없는 규칙 부분.
 * ScenarioDraftModal이 단계 진행과 화면을 맡고, 누가 무엇을 정하는지는 여기서 계산한다.
 */

export type Owner = 'me' | 'op'
export type DraftStep = 'opponent' | 'setup' | 'mission' | 'battlefield' | 'done'
export const DRAFT_STEPS: DraftStep[] = ['opponent', 'setup', 'mission', 'battlefield', 'done']

/** 드래프트 한 줄(임무 또는 전장)의 진행 상태. 카드 키는 `${owner}:${id}` (두 플레이어가 같은 카드를 가져올 수 있다) */
export interface DraftRow {
  removed: string[]
  picked: string | null
}

export type DraftRows = Record<ScenarioKind, DraftRow>
export const EMPTY_DRAFT_ROWS: DraftRows = {
  mission: { removed: [], picked: null },
  battlefield: { removed: [], picked: null },
}

/** 상대가 가져온 카드. source는 불러온 로스터 id (직접 골랐으면 null) */
export interface OpponentCards {
  missions: string[]
  battlefields: string[]
  source: string | null
}

/** 굴림 대결에서 이긴 쪽, 그쪽이 고른 색상, 그쪽이 고른 선정권(임무 드래프트 또는 전장 드래프트) */
export interface DraftSetup {
  winner: Owner | null
  winnerColor: PlayerColor | null
  winnerControl: ScenarioKind | null
}

export const keyOf = (owner: Owner, id: string) => `${owner}:${id}`
export const idOfKey = (key: string) => key.slice(key.indexOf(':') + 1)
export const otherOwner = (o: Owner): Owner => (o === 'me' ? 'op' : 'me')
export const otherColor = (c: PlayerColor): PlayerColor => (c === 'red' ? 'blue' : 'red')

/** 내 색상. 승자와 승자의 색상을 정하기 전에는 null */
export function myColorOf({ winner, winnerColor }: DraftSetup): PlayerColor | null {
  if (!winner || !winnerColor) return null
  return winner === 'me' ? winnerColor : otherColor(winnerColor)
}

/** 임무 선정권을 가진 쪽 (전장 선정권은 다른 쪽). 승자와 승자의 선정권을 정하기 전에는 null */
export function missionControlOf({ winner, winnerControl }: DraftSetup): Owner | null {
  if (!winner || !winnerControl) return null
  return winnerControl === 'mission' ? winner : otherOwner(winner)
}

/** 빼기 단계인지 (선정권이 없는 쪽이 먼저 2장을 뺀다) */
export const isRemoving = (row: DraftRow) => row.removed.length < 2

/** 한 줄이 끝났는지: 2장을 빼고 남은 2장 중 1장을 골랐다 */
export const isRowDone = (row: DraftRow) => row.removed.length === 2 && row.picked !== null

/**
 * 드래프트 목록에서 카드 버튼을 눌렀을 때의 다음 상태.
 * 빼기 단계에서는 빼기/되돌리기, 고르기 단계에서는 고르기/취소. 고르기 단계에서 뺀 카드를 누르면 빼기를 되돌린다.
 */
export function clickDraftCard(row: DraftRow, key: string): DraftRow {
  const isRemoved = row.removed.includes(key)
  if (isRemoved) return { removed: row.removed.filter((k) => k !== key), picked: null }
  if (isRemoving(row)) return { removed: [...row.removed, key], picked: null }
  return { ...row, picked: row.picked === key ? null : key }
}

/**
 * 친구와 대전의 임무·전장 드래프트 (기본 규칙서 9.2) 중 화면과 상관없는 부분.
 * 방 문서의 draft만 보고 지금 단계와 차례를 정한다. 두 기기가 같은 방 문서를 보니 같은 답이 나온다.
 */
import { BATTLEFIELD_CARDS, MISSION_CARDS } from '../data/scenario'
import { other, rollOff, seeded, type Side } from '../engine'
import { idOfKey, isRemoving, isRowDone } from '../roster/scenarioDraft'
import type { DraftBring, NetDraftRow, RoomDraft } from './net'

export type NetDraftStage = 'bring' | 'control' | 'mission' | 'battlefield' | 'done'

const EMPTY_ROW: NetDraftRow = { removed: [], picked: null }
export const rowOf = (d: RoomDraft, kind: 'mission' | 'battlefield'): NetDraftRow => d[kind] ?? EMPTY_ROW

/** 로스터에 넣어 둔 카드로 처음 체크 (있는 카드만, 종류마다 2장까지) */
export function defaultBring(missionIds: string[] | undefined, battlefieldIds: string[] | undefined): DraftBring {
  const pick = (ids: string[] | undefined, all: { id: string }[]) => [...new Set((ids ?? []).filter((id) => all.some((c) => c.id === id)))].slice(0, 2)
  return { m: pick(missionIds, MISSION_CARDS), b: pick(battlefieldIds, BATTLEFIELD_CARDS) }
}

export const bringReady = (b: DraftBring) => b.m.length === 2 && b.b.length === 2

/** 굴림 대결 (2D6): 방 시드로 두 기기가 같게 굴린다 (게임 주사위와는 따로) */
export const draftRoll = (seed: number) => rollOff(seeded((seed ^ 0x2d9a1c47) >>> 0))

/** 'bring' = 준비 화면 (로스터·규모·가져갈 카드, 둘 다 준비 완료하면 넘어간다). 드래프트를 안 하면 바로 'done' */
export function draftStage(d: RoomDraft): NetDraftStage {
  if (!d.A || !d.B) return 'bring'
  if (!d.on) return 'done'
  if (!d.control) return 'control'
  if (!isRowDone(rowOf(d, 'mission'))) return 'mission'
  if (!isRowDone(rowOf(d, 'battlefield'))) return 'battlefield'
  return 'done'
}

/** 선정권을 가진 쪽: 임무는 control, 전장은 다른 쪽 */
export const controlOf = (d: RoomDraft, kind: 'mission' | 'battlefield'): Side | null => (d.control ? (kind === 'mission' ? d.control : other(d.control)) : null)

/** 이 줄에서 지금 고를 사람: 선정권이 없는 쪽이 2장을 빼고, 선정권을 가진 쪽이 1장을 고른다 */
export function actorOf(d: RoomDraft, kind: 'mission' | 'battlefield'): Side | null {
  const c = controlOf(d, kind)
  if (!c) return null
  return isRemoving(rowOf(d, kind)) ? other(c) : c
}

/** 드래프트가 끝났으면 정해진 임무·전장 id */
export function draftResult(d: RoomDraft): { missionId: string; battlefieldId: string } | null {
  if (!d.on || draftStage(d) !== 'done') return null
  return { missionId: idOfKey(d.mission!.picked!), battlefieldId: idOfKey(d.battlefield!.picked!) }
}

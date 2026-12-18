/**
 * 진행 중인 판 저장·이어 하기 (이 기기, localStorage 한 칸).
 * 판 전체를 담지 않고 처음 설정(정해진 판·임무·지형) + 양쪽 로스터 + 주사위 시드 + 선택 기록만 남긴다.
 * 이어 할 때는 같은 처음 상태를 만들고 선택 기록을 다시 돌린다 (멀티 플레이 재접속과 같은 방식, commands.ts).
 * 친구와 대전은 방 기록으로 다시 들어오고, 튜토리얼은 남기지 않는다.
 */
import type { ChoiceEntry, Side } from '../engine'
import type { Roster } from '../types'
import { packRoster, unpackRoster } from './net'
import { importRoster } from './rosterImport'
import { defaultSetup, withRoster, type SetupState } from './SetupScreen'

const KEY = 'sim.savedGame'

export interface SavedGame {
  v: 1
  savedAt: string
  /** 게임 기록(Storage) 파일을 같은 이름으로 이어 쓰려고 */
  recId: string
  startedAt: string
  seed: number
  entries: ChoiceEntry[]
  setup: Pick<SetupState, 'presetId' | 'missionId' | 'scale' | 'terrainSeed' | 'terrainTheme' | 'ai'>
  /** 로스터 JSON. order는 유닛을 넣은 쪽 순서 (유닛 uid가 이 순서로 매겨진다) */
  rosters: Record<Side, string>
  order: Side[]
  /** 시작 화면에 보여 줄 요약 */
  info: { round: number; vp: Record<Side, number>; names: Record<Side, string>; mission: { ko: string; en: string } }
}

export function loadSaved(): SavedGame | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as SavedGame
    return s?.v === 1 && Array.isArray(s.entries) ? s : null
  } catch {
    return null
  }
}

export function storeSaved(s: SavedGame) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* 저장 공간이 없으면 그만 (이어 하기만 못 한다) */
  }
}

export function clearSaved() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* 그만 */
  }
}

/** 이 설정으로 시작한 판을 저장할 수 있으면 로스터·순서를 돌려준다 (로스터 없이 고른 유닛은 저장하지 않는다) */
export function saveBase(s: SetupState): { rosters: Record<Side, string>; order: Side[] } | null {
  const a = s.rosters?.A?.roster
  const b = s.rosters?.B?.roster
  if (!a || !b) return null
  const order: Side[] = []
  for (const u of s.units) if (!order.includes(u.side)) order.push(u.side)
  return { rosters: { A: packRoster(a as Roster), B: packRoster(b as Roster) }, order }
}

/** 저장한 판의 처음 설정을 되살린다 (startGame이 넘긴 것과 같은 유닛 순서) */
export function restoreSetup(sv: Pick<SavedGame, 'setup' | 'rosters' | 'order'>): SetupState | null {
  const base: SetupState = { ...defaultSetup(), ...sv.setup, units: [], rosters: {} }
  let s = base
  for (const side of sv.order.length ? sv.order : (['A', 'B'] as Side[])) {
    const imp = importRoster(unpackRoster(sv.rosters[side]), side)
    if (!imp) return null
    s = withRoster(s, side, imp)
  }
  // 규모는 저장한 그대로 (withRoster가 로스터 광물 한도로 바꾸지 않게)
  return { ...s, scale: sv.setup.scale }
}

import { createContext, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { collection, doc, onSnapshot, setDoc, type DocumentData } from 'firebase/firestore'
import type { GameRecord, GameResult, RoundScore } from '../types'
import { useAuth } from '../AuthContext'
import { db } from '../firebase'
import { normalizeGameScore } from './gameState'

/**
 * 끝난 게임의 기록(전적). 로스터와 따로 이 기기의 localStorage에 두고, 로그인했으면 Firestore
 * users/{uid}/games 컬렉션과 맞춘다. 기록은 만든 뒤로 바뀌지 않고 지우기만 하므로, 기기끼리는 합집합으로 맞추고
 * 지운 기록만 톰스톤({ deleted: true })으로 알린다.
 */
const STORAGE_KEY = 'tmg-game-records'

interface State {
  /** 최신 게임이 앞 */
  records: GameRecord[]
  /** 이 기기에서 지운 기록 id. 다른 기기·클라우드에서 같은 기록이 다시 들어와도 되살리지 않는다 */
  deletedIds: string[]
}

type Action =
  | { type: 'add'; record: GameRecord }
  | { type: 'delete'; id: string }
  | { type: 'merge'; records: GameRecord[]; deletedIds: string[] }

const emptyState: State = { records: [], deletedIds: [] }

function sortRecords(records: GameRecord[]): GameRecord[] {
  return [...records].sort((a, b) => b.endedAt - a.endedAt)
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'add':
      return { ...state, records: sortRecords([action.record, ...state.records.filter((r) => r.id !== action.record.id)]) }
    case 'delete':
      return {
        records: state.records.filter((r) => r.id !== action.id),
        deletedIds: state.deletedIds.includes(action.id) ? state.deletedIds : [...state.deletedIds, action.id],
      }
    case 'merge': {
      const deleted = new Set([...state.deletedIds, ...action.deletedIds])
      const known = new Set(state.records.map((r) => r.id))
      const added = action.records.filter((r) => !known.has(r.id) && !deleted.has(r.id))
      const records = state.records.filter((r) => !deleted.has(r.id))
      if (added.length === 0 && records.length === state.records.length && deleted.size === state.deletedIds.length) {
        return state
      }
      return { records: sortRecords([...records, ...added]), deletedIds: [...deleted] }
    }
  }
}

const RESULTS: ReadonlySet<string> = new Set<GameResult>(['win', 'loss', 'draw'])

/** 저장된 값(localStorage, Firestore)을 기록으로 읽는다. 모양이 어긋나면 null */
function parseRecord(v: unknown): GameRecord | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.id !== 'string' || typeof o.endedAt !== 'number' || !RESULTS.has(o.result as string)) return null
  const str = (x: unknown) => (typeof x === 'string' ? x : undefined)
  const rounds: RoundScore[] = normalizeGameScore({ round: 1, rounds: o.rounds }).rounds
  const opponent = (o.opponent && typeof o.opponent === 'object' ? o.opponent : {}) as Record<string, unknown>
  return {
    id: o.id,
    endedAt: o.endedAt,
    result: o.result as GameResult,
    myRosterName: str(o.myRosterName) ?? '',
    myRaceId: str(o.myRaceId) ?? '',
    ...(str(o.myFactionCardId) ? { myFactionCardId: str(o.myFactionCardId) } : {}),
    mineralCap: typeof o.mineralCap === 'number' ? o.mineralCap : 0,
    opponent: {
      ...(str(opponent.raceId) ? { raceId: str(opponent.raceId) } : {}),
      ...(str(opponent.name) ? { name: str(opponent.name) } : {}),
      ...(str(opponent.factionCardId) ? { factionCardId: str(opponent.factionCardId) } : {}),
    },
    ...(str(o.missionId) ? { missionId: str(o.missionId) } : {}),
    ...(str(o.battlefieldId) ? { battlefieldId: str(o.battlefieldId) } : {}),
    ...(o.color === 'red' || o.color === 'blue' ? { color: o.color } : {}),
    rounds,
    myVp: typeof o.myVp === 'number' ? o.myVp : 0,
    opponentVp: typeof o.opponentVp === 'number' ? o.opponentVp : 0,
  }
}

function loadState(): State {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (!parsed || typeof parsed !== 'object') return emptyState
    const records = (Array.isArray(parsed.records) ? parsed.records : []).flatMap((r: unknown) => {
      const rec = parseRecord(r)
      return rec ? [rec] : []
    })
    const deletedIds = Array.isArray(parsed.deletedIds) ? parsed.deletedIds.filter((x: unknown) => typeof x === 'string') : []
    return { records: sortRecords(records), deletedIds }
  } catch {
    return emptyState
  }
}

interface GameRecordsStore {
  records: GameRecord[]
  addRecord: (record: GameRecord) => void
  deleteRecord: (id: string) => void
}

const GameRecordsContext = createContext<GameRecordsStore | null>(null)

export function GameRecordsProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, loadState)
  const { user } = useAuth()
  const uid = user?.uid ?? null

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // 저장 공간이 없거나 막혀도 앱 동작에는 지장이 없다
    }
  }, [state])

  /** 클라우드에 있다고 알고 있는 기록 id와 톰스톤 id. 첫 서버 스냅샷 전에는 올리지 않는다(readyUid) */
  const cloudRef = useRef<{ records: Set<string>; deleted: Set<string> }>({ records: new Set(), deleted: new Set() })
  const [readyUid, setReadyUid] = useState<string | null>(null)

  useEffect(() => {
    if (!uid) return
    const cloud = { records: new Set<string>(), deleted: new Set<string>() }
    cloudRef.current = cloud
    let reconciled = false
    const unsub = onSnapshot(
      collection(db, 'users', uid, 'games'),
      { includeMetadataChanges: true },
      (snap) => {
        // 오프라인 캐시만으로는 클라우드 전체를 알 수 없으니 서버에서 온 첫 스냅샷을 기다린다
        if (!reconciled && snap.metadata.fromCache) return
        const records: GameRecord[] = []
        const deletedIds: string[] = []
        snap.docs.forEach((d) => {
          const data: DocumentData = d.data()
          if (data.deleted === true) {
            cloud.deleted.add(d.id)
            deletedIds.push(d.id)
          } else {
            cloud.records.add(d.id)
            const rec = parseRecord({ ...data, id: d.id })
            if (rec) records.push(rec)
          }
        })
        dispatch({ type: 'merge', records, deletedIds })
        if (!reconciled) {
          reconciled = true
          setReadyUid(uid)
        }
      },
      (err) => console.error(err),
    )
    return () => {
      unsub()
      setReadyUid(null)
    }
  }, [uid])

  // 클라우드에 없는 기록과, 이 기기에서 지운 기록의 톰스톤을 올린다
  useEffect(() => {
    if (!uid || readyUid !== uid) return
    const cloud = cloudRef.current
    const upload = (set: Set<string>, id: string, data: object) => {
      set.add(id)
      const fail = (err: unknown) => {
        set.delete(id)
        console.error(err)
      }
      try {
        setDoc(doc(db, 'users', uid, 'games', id), data).catch(fail)
      } catch (err) {
        fail(err)
      }
    }
    for (const r of state.records) {
      if (!cloud.records.has(r.id) && !cloud.deleted.has(r.id)) upload(cloud.records, r.id, r)
    }
    for (const id of state.deletedIds) {
      if (!cloud.deleted.has(id)) upload(cloud.deleted, id, { id, deleted: true, deletedAt: Date.now() })
    }
  }, [state, uid, readyUid])

  const store: GameRecordsStore = {
    records: state.records,
    addRecord: (record) => dispatch({ type: 'add', record }),
    deleteRecord: (id) => dispatch({ type: 'delete', id }),
  }
  return <GameRecordsContext.Provider value={store}>{children}</GameRecordsContext.Provider>
}

export function useGameRecords(): GameRecordsStore {
  const ctx = useContext(GameRecordsContext)
  if (!ctx) throw new Error('useGameRecords must be used within GameRecordsProvider')
  return ctx
}

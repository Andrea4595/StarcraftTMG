import { createContext, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { collection, doc, onSnapshot, setDoc, type DocumentData } from 'firebase/firestore'
import { useAuth } from '../AuthContext'
import { db } from '../firebase'

/**
 * 상황별 메모: 임무·상대 종족 같은 조건을 붙여 두고, 플레이 화면에서 지금 게임에 맞는 메모만 꺼내 본다.
 * 로스터가 아니라 플레이어의 것이라 로스터를 바꾸거나 지워도 남는다(내 종족 조건으로 나눈다).
 * 이 기기의 localStorage에 두고, 로그인했으면 Firestore users/{uid}/notes 컬렉션과 맞춘다.
 * 메모는 고칠 수 있으므로 기기끼리는 메모마다 updatedAt이 늦은 쪽을 따르고, 지운 메모는 톰스톤으로 남긴다.
 */
const STORAGE_KEY = 'tmg-situation-notes'

/** 메모가 보일 조건. 비어 있는 조건은 '모두'다 */
export interface NoteConditions {
  /** 나와 상대는 종족이나 진영 카드 중 하나로 고른다 (둘 다 비면 '모두') */
  myRaceId?: string
  myFactionCardId?: string
  missionId?: string
  opponentRaceId?: string
  opponentFactionCardId?: string
}

export const CONDITION_KEYS = [
  'myRaceId',
  'myFactionCardId',
  'missionId',
  'opponentRaceId',
  'opponentFactionCardId',
] as const

export interface SituationNote extends NoteConditions {
  id: string
  text: string
  createdAt: number
  updatedAt: number
  /** 지운 메모(톰스톤). 다른 기기에 지웠다고 알리려고 남긴다 */
  deleted?: true
}

/** 지금 게임의 상황. 모르는 값(임무를 아직 안 정함 등)은 undefined */
export type GameSituation = NoteConditions

/** 메모의 조건이 모두 지금 게임과 맞으면 true. 조건을 걸었는데 지금 값을 모르면 보이지 않는다 */
export function noteMatches(note: NoteConditions, now: GameSituation): boolean {
  return CONDITION_KEYS.every((k) => !note[k] || note[k] === now[k])
}

type Action =
  | { type: 'upsert'; note: SituationNote }
  | { type: 'merge'; notes: SituationNote[] }

function sortNotes(notes: SituationNote[]): SituationNote[] {
  return [...notes].sort((a, b) => b.createdAt - a.createdAt)
}

/** 같은 id면 updatedAt이 늦은 쪽을 남긴다 */
function mergeNotes(current: SituationNote[], incoming: SituationNote[]): SituationNote[] {
  const byId = new Map(current.map((n) => [n.id, n]))
  let changed = false
  for (const n of incoming) {
    const old = byId.get(n.id)
    if (!old || n.updatedAt > old.updatedAt) {
      byId.set(n.id, n)
      changed = true
    }
  }
  return changed ? sortNotes([...byId.values()]) : current
}

function reducer(state: SituationNote[], action: Action): SituationNote[] {
  switch (action.type) {
    case 'upsert':
      return sortNotes([action.note, ...state.filter((n) => n.id !== action.note.id)])
    case 'merge':
      return mergeNotes(state, action.notes)
  }
}

/** 저장된 값(localStorage, Firestore)을 메모로 읽는다. 모양이 어긋나면 null */
function parseNote(v: unknown): SituationNote | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.id !== 'string' || typeof o.updatedAt !== 'number') return null
  const str = (x: unknown) => (typeof x === 'string' && x ? x : undefined)
  return {
    id: o.id,
    text: typeof o.text === 'string' ? o.text : '',
    createdAt: typeof o.createdAt === 'number' ? o.createdAt : o.updatedAt,
    updatedAt: o.updatedAt,
    ...Object.fromEntries(CONDITION_KEYS.flatMap((k) => (str(o[k]) ? [[k, str(o[k])]] : []))),
    ...(o.deleted === true ? { deleted: true as const } : {}),
  }
}

function loadNotes(): SituationNote[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (!Array.isArray(parsed)) return []
    return sortNotes(parsed.flatMap((v: unknown) => {
      const n = parseNote(v)
      return n ? [n] : []
    }))
  } catch {
    return []
  }
}

/** Firestore가 undefined 값을 거부하므로 빈 조건은 키째 뺀다 */
function toDoc(n: SituationNote): Record<string, unknown> {
  return Object.fromEntries(Object.entries(n).filter(([, v]) => v !== undefined))
}

interface SituationNotesStore {
  /** 지운 메모를 뺀 목록 (최근에 만든 것이 앞) */
  notes: SituationNote[]
  /** 새 메모를 만들고 id를 돌려준다 */
  addNote: (conditions: NoteConditions, text?: string) => string
  updateNote: (id: string, patch: Partial<Pick<SituationNote, 'text' | keyof NoteConditions>>) => void
  deleteNote: (id: string) => void
}

const SituationNotesContext = createContext<SituationNotesStore | null>(null)

function makeNoteId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

export function SituationNotesProvider({ children }: { children: ReactNode }) {
  const [notes, dispatch] = useReducer(reducer, undefined, loadNotes)
  const { user } = useAuth()
  const uid = user?.uid ?? null

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(notes))
    } catch {
      // 저장 공간이 없거나 막혀도 앱 동작에는 지장이 없다
    }
  }, [notes])

  /** 메모 id → 클라우드에 있다고 알고 있는 updatedAt. 첫 서버 스냅샷 전에는 올리지 않는다(readyUid) */
  const cloudRef = useRef(new Map<string, number>())
  const [readyUid, setReadyUid] = useState<string | null>(null)

  useEffect(() => {
    if (!uid) return
    const cloud = new Map<string, number>()
    cloudRef.current = cloud
    let reconciled = false
    const unsub = onSnapshot(
      collection(db, 'users', uid, 'notes'),
      { includeMetadataChanges: true },
      (snap) => {
        // 오프라인 캐시만으로는 클라우드 전체를 알 수 없으니 서버에서 온 첫 스냅샷을 기다린다
        if (!reconciled && snap.metadata.fromCache) return
        const incoming: SituationNote[] = []
        snap.docs.forEach((d) => {
          const data: DocumentData = d.data()
          const n = parseNote({ ...data, id: d.id })
          if (!n) return
          cloud.set(n.id, Math.max(cloud.get(n.id) ?? 0, n.updatedAt))
          incoming.push(n)
        })
        dispatch({ type: 'merge', notes: incoming })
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

  // 클라우드보다 새로운 메모(새로 만든 것, 고친 것, 지운 것)를 올린다
  useEffect(() => {
    if (!uid || readyUid !== uid) return
    const cloud = cloudRef.current
    for (const n of notes) {
      const known = cloud.get(n.id)
      if (known !== undefined && known >= n.updatedAt) continue
      cloud.set(n.id, n.updatedAt)
      const fail = (err: unknown) => {
        if (cloud.get(n.id) === n.updatedAt) {
          if (known === undefined) cloud.delete(n.id)
          else cloud.set(n.id, known)
        }
        console.error(err)
      }
      try {
        setDoc(doc(db, 'users', uid, 'notes', n.id), toDoc(n)).catch(fail)
      } catch (err) {
        fail(err)
      }
    }
  }, [notes, uid, readyUid])

  const find = (id: string) => notes.find((n) => n.id === id)
  const store: SituationNotesStore = {
    notes: notes.filter((n) => !n.deleted),
    addNote: (conditions, text = '') => {
      const now = Date.now()
      const id = makeNoteId()
      dispatch({ type: 'upsert', note: { ...conditions, id, text, createdAt: now, updatedAt: now } })
      return id
    },
    updateNote: (id, patch) => {
      const old = find(id)
      if (!old || old.deleted) return
      const next: SituationNote = { ...old, ...patch, updatedAt: Math.max(Date.now(), old.updatedAt + 1) }
      for (const k of CONDITION_KEYS) {
        if (!next[k]) delete next[k]
      }
      if (JSON.stringify({ ...next, updatedAt: 0 }) === JSON.stringify({ ...old, updatedAt: 0 })) return
      dispatch({ type: 'upsert', note: next })
    },
    deleteNote: (id) => {
      const old = find(id)
      if (!old || old.deleted) return
      dispatch({
        type: 'upsert',
        note: { id, text: '', createdAt: old.createdAt, updatedAt: Math.max(Date.now(), old.updatedAt + 1), deleted: true },
      })
    },
  }
  return <SituationNotesContext.Provider value={store}>{children}</SituationNotesContext.Provider>
}

export function useSituationNotes(): SituationNotesStore {
  const ctx = useContext(SituationNotesContext)
  if (!ctx) throw new Error('useSituationNotes must be used within SituationNotesProvider')
  return ctx
}

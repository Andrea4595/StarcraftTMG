import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { doc, onSnapshot, setDoc } from 'firebase/firestore'
import { useAuth } from '../AuthContext'
import { db } from '../firebase'
import type { OwnedCounts } from './ownedModels'

/**
 * 보유 모형: 사용자가 실제로 가진 미니어처 모형 수. 로스터와 무관하게 하나만 두고 모든 로스터가 같이 쓴다.
 * 이 기기의 localStorage에 두고, 로그인했으면 Firestore users/{uid}/settings/ownedModels 문서와 맞춘다.
 * 문서 하나라 기기끼리는 updatedAt이 더 늦은 쪽을 그대로 따른다.
 */
const STORAGE_KEY = 'tmg-owned-models'

interface OwnedState {
  counts: OwnedCounts
  /** 마지막으로 바꾼 시각(ms). 한 번도 바꾸지 않았으면 0 */
  updatedAt: number
}

const emptyState: OwnedState = { counts: {}, updatedAt: 0 }

function parseState(v: unknown): OwnedState | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const counts: OwnedCounts = {}
  if (o.counts && typeof o.counts === 'object') {
    for (const [k, n] of Object.entries(o.counts as Record<string, unknown>)) {
      if (typeof n === 'number' && Number.isFinite(n) && n >= 0) counts[k] = Math.floor(n)
    }
  }
  return { counts, updatedAt: typeof o.updatedAt === 'number' ? o.updatedAt : 0 }
}

function loadState(): OwnedState {
  try {
    return parseState(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')) ?? emptyState
  } catch {
    return emptyState
  }
}

interface OwnedModelsStore {
  counts: OwnedCounts
  setCount: (kindId: string, count: number) => void
  /** 보유 모형 수 전체를 이 값으로 바꾼다 (보유 모형 링크로 가져올 때) */
  replaceCounts: (counts: OwnedCounts) => void
}

const OwnedModelsContext = createContext<OwnedModelsStore | null>(null)

/** 모형 수를 빠르게 여러 번 바꿀 때 한 번만 올리도록 기다리는 시간 */
const UPLOAD_DELAY_MS = 800

export function OwnedModelsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<OwnedState>(loadState)
  const { user } = useAuth()
  const uid = user?.uid ?? null

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // 저장 공간이 없거나 막혀도 이번 실행에서는 그대로 쓴다
    }
  }, [state])

  /** 클라우드 문서의 updatedAt. 첫 서버 스냅샷을 받기 전에는 null이라 올리지 않는다 */
  const cloudUpdatedAtRef = useRef<number | null>(null)
  const [readyUid, setReadyUid] = useState<string | null>(null)

  useEffect(() => {
    if (!uid) return
    cloudUpdatedAtRef.current = null
    let reconciled = false
    const unsub = onSnapshot(
      doc(db, 'users', uid, 'settings', 'ownedModels'),
      { includeMetadataChanges: true },
      (snap) => {
        if (!reconciled && snap.metadata.fromCache) return
        const remote = snap.exists() ? parseState(snap.data()) : null
        cloudUpdatedAtRef.current = remote?.updatedAt ?? 0
        if (remote) setState((local) => (remote.updatedAt > local.updatedAt ? remote : local))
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

  // 이 기기 쪽이 클라우드보다 새로우면 올린다
  useEffect(() => {
    if (!uid || readyUid !== uid) return
    const cloudAt = cloudUpdatedAtRef.current
    if (cloudAt === null || state.updatedAt <= cloudAt) return
    const timer = window.setTimeout(() => {
      try {
        setDoc(doc(db, 'users', uid, 'settings', 'ownedModels'), state).catch((err) => console.error(err))
      } catch (err) {
        console.error(err)
      }
    }, UPLOAD_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [state, uid, readyUid])

  const store: OwnedModelsStore = {
    counts: state.counts,
    setCount: (kindId, count) =>
      setState((prev) => ({
        counts: { ...prev.counts, [kindId]: Math.max(0, Math.min(999, Math.floor(count))) },
        updatedAt: Math.max(Date.now(), prev.updatedAt + 1),
      })),
    replaceCounts: (counts) =>
      setState((prev) => ({ counts: { ...counts }, updatedAt: Math.max(Date.now(), prev.updatedAt + 1) })),
  }
  return <OwnedModelsContext.Provider value={store}>{children}</OwnedModelsContext.Provider>
}

export function useOwnedModels(): OwnedModelsStore {
  const ctx = useContext(OwnedModelsContext)
  if (!ctx) throw new Error('useOwnedModels must be used within OwnedModelsProvider')
  return ctx
}

/**
 * 플레이 기록 보관함 (사용자 2026-12-22): 끝낸 판을 이 기기(IndexedDB)에 하나씩 모아 두고 언제든 다시 본다.
 * 판마다 굳힌 다시 보기(replayPack.ts)를 담으므로 앱이 바뀐 뒤에도 그대로 재생된다.
 * 재생용 파일(.json)로 내려받아 다른 기기·다른 사람에게 옮기고, 그 파일을 불러와 다시 볼 수도 있다.
 */
import type { Side } from '../engine'
import type { ReplayChat } from './replay'
import type { SharedReplay } from './replayShare'
import type { PackedReplay } from './replayPack'

/** 목록에 보이는 요약 */
export interface HistoryMeta {
  id: string
  /** 판을 시작한 때 */
  startedAt: string
  savedAt: string
  names: Record<Side, string>
  races: Record<Side, string>
  /** 진영 카드 id (플레이어 색). 예전 기록엔 없다 */
  factions?: Partial<Record<Side, string | null>>
  rosters?: Partial<Record<Side, string>>
  mission: { ko: string; en: string }
  vp: Record<Side, number>
  round: number
  /** 이 기기에서 사람이 둔 쪽 (둘 다 사람이면 없음) */
  mine?: Side
  kind: 'ai' | 'net' | 'local' | 'watch'
  /** 끝까지 둔 판인지 */
  over: boolean
  /** 불러온 파일에서 온 기록 */
  imported?: boolean
}

/** 재생용 파일과 보관함 한 칸이 같은 모양 */
export interface PlayFile {
  kind: 'sctmg-replay'
  v: 1
  meta: HistoryMeta
  replay: PackedReplay
  chat: ReplayChat[]
  /** 업그레이드 이름 (유닛 uid → 이름들), 텍스트 기록용 */
  upgrades: Record<string, { ko: string; en: string }[]>
  seed?: number
  /** 다시 보기 링크를 만들 수 있게 처음 설정·선택 기록 (로스터 없이 고른 판은 없음) */
  record?: SharedReplay
  /** 기록한 앱 버전 */
  commit?: string
}

const DB = 'sim-play-history'
const META = 'meta'
const FILES = 'files'

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => {
      const db = r.result
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES)
    }
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

async function tx<T>(stores: string[], mode: IDBTransactionMode, run: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open()
  return new Promise((res, rej) => {
    const t = db.transaction(stores, mode)
    const req = run(t)
    t.oncomplete = () => {
      db.close()
      res(req ? req.result : undefined)
    }
    t.onerror = () => {
      db.close()
      rej(t.error)
    }
    t.onabort = () => {
      db.close()
      rej(t.error)
    }
  })
}

/** 보관함 목록 (새로운 판 먼저) */
export async function listHistory(): Promise<HistoryMeta[]> {
  const all = ((await tx([META], 'readonly', (t) => t.objectStore(META).getAll() as IDBRequest<HistoryMeta[]>)) ?? []) as HistoryMeta[]
  return all.sort((a, b) => b.startedAt.localeCompare(a.startedAt) || b.savedAt.localeCompare(a.savedAt))
}

export async function saveHistory(f: PlayFile): Promise<void> {
  await tx([META, FILES], 'readwrite', (t) => {
    t.objectStore(META).put(f.meta)
    t.objectStore(FILES).put(f, f.meta.id)
  })
}

export async function loadHistory(id: string): Promise<PlayFile | null> {
  const f = await tx([FILES], 'readonly', (t) => t.objectStore(FILES).get(id) as IDBRequest<PlayFile | undefined>)
  return f ?? null
}

export async function deleteHistory(id: string): Promise<void> {
  await tx([META, FILES], 'readwrite', (t) => {
    t.objectStore(META).delete(id)
    t.objectStore(FILES).delete(id)
  })
}

/** 내려받은 재생용 파일 읽기 (모양이 맞지 않으면 null) */
export function parsePlayFile(text: string): PlayFile | null {
  try {
    const f = JSON.parse(text) as PlayFile
    if (f?.kind !== 'sctmg-replay' || f.v !== 1 || !f.meta?.id || !f.replay?.g0 || !Array.isArray(f.replay.frames)) return null
    return { ...f, chat: Array.isArray(f.chat) ? f.chat : [], upgrades: f.upgrades ?? {} }
  } catch {
    return null
  }
}

export const playFileName = (m: HistoryMeta) => `sctmg-replay-${m.startedAt.slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}.json`

/** 같은 쪽 이름이 같으면 색을 붙인다 */
export const historySideName = (m: HistoryMeta, s: Side, t: (ko: string, en: string) => string) =>
  m.names.A === m.names.B ? `${m.names[s]} ${s === 'B' ? t('적색', 'Red') : t('청색', 'Blue')}` : m.names[s]

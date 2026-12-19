/**
 * 멀티 플레이 (2·3단계): 링크로 들어온 지인과 실시간 대전 + 게임 채팅.
 *
 * 방식: 두 기기가 같은 처음 상태 + 같은 주사위 시드로 엔진을 돌리고, 고른 것(명령·반응 답, commands.ts)만 주고받는다.
 * - 방 문서 simRooms/{id}: 판 설정, 양쪽 로스터, 시드, 두 플레이어 uid (A = 방을 만든 사람, B = 링크로 들어온 사람)
 * - 선택 기록 simRooms/{id}/moves/{번호}: 한 줄씩 덧붙이기만 한다 (보안 규칙이 덮어쓰기를 막는다)
 * 두 기기는 기록을 같은 순서로 실행하니 같은 판이 된다. 다시 들어오면 기록을 처음부터 돌려 이어 한다.
 * 로그인 화면은 없다: 구글 로그인을 안 했으면 보이지 않게 익명 로그인한다 (보안 규칙용 uid).
 */
import { signInAnonymously, signInWithCustomToken } from 'firebase/auth'
import { addDoc, collection, doc, getDoc, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, type Timestamp, type Unsubscribe } from 'firebase/firestore'
import { auth, db } from '../firebase'
import type { ChoiceEntry, Side } from '../engine'
import type { Roster } from '../types'
import type { SetupState } from './SetupScreen'

/** 방 문서에 남기는 판 설정 (로스터는 따로) */
export type NetSetup = Pick<SetupState, 'presetId' | 'missionId' | 'scale' | 'terrainSeed'> & { terrainTheme: NonNullable<SetupState['terrainTheme']> }

export interface RoomDoc {
  v: 1
  players: { A: string; B: string | null }
  status: 'waiting' | 'playing' | 'over'
  setup: NetSetup
  /** 로스터 JSON (Roster) */
  rosterA: string
  rosterB: string | null
  seed: number
  build: string
}

// 개발 중 시험용: 익명 로그인 없이 두 브라우저를 다른 사람으로 (서비스 계정이 만든 토큰)
if (import.meta.env.DEV) (window as unknown as { __simSignIn?: (t: string) => Promise<unknown> }).__simSignIn = (t) => signInWithCustomToken(auth, t)

export const roomUrl = (id: string) => `${location.origin}${location.pathname}?room=${id}`
export const roomFromUrl = () => new URLSearchParams(location.search).get('room')

/** 로그인한 사람이면 그 uid, 아니면 익명 로그인 */
export async function ensureUid(): Promise<string> {
  await auth.authStateReady()
  if (auth.currentUser) return auth.currentUser.uid
  const r = await signInAnonymously(auth)
  return r.user.uid
}

/** 방에 넣을 로스터: 게임에 필요한 것만 (플레이 모드 기록 등은 뺀다) */
export function packRoster(r: Roster): string {
  const { id, name, raceId, factionCardId, mineralCap, tacticalCardIds, units, missionCardIds, battlefieldCardIds } = r
  return JSON.stringify({ id, name, raceId, factionCardId, mineralCap, tacticalCardIds, units, missionCardIds, battlefieldCardIds })
}
export const unpackRoster = (s: string): Roster => JSON.parse(s) as Roster

const ROOM_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'
const newRoomId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => ROOM_CHARS[b % ROOM_CHARS.length]).join('')

export async function createRoom(setup: NetSetup, roster: Roster): Promise<string> {
  const uid = await ensureUid()
  const id = newRoomId()
  const room: RoomDoc = {
    v: 1,
    players: { A: uid, B: null },
    status: 'waiting',
    setup,
    rosterA: packRoster(roster),
    rosterB: null,
    seed: Math.floor(Math.random() * 2 ** 31),
    build: import.meta.env.MODE,
  }
  await setDoc(doc(db, 'simRooms', id), { ...room, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
  return id
}

export const roomRef = (id: string) => doc(db, 'simRooms', id)

export async function readRoom(id: string): Promise<RoomDoc | null> {
  const s = await getDoc(roomRef(id))
  return s.exists() ? (s.data() as RoomDoc) : null
}

export function watchRoom(id: string, cb: (r: RoomDoc | null) => void, onError?: (e: unknown) => void): Unsubscribe {
  return onSnapshot(roomRef(id), (s) => cb(s.exists() ? (s.data() as RoomDoc) : null), onError)
}

/** 링크로 들어온 사람: 빈 자리(B)에 앉고 로스터를 넣는다. 이미 다른 사람이 앉았으면 false */
export async function joinRoom(id: string, roster: Roster): Promise<boolean> {
  const uid = await ensureUid()
  return runTransaction(db, async (tx) => {
    const s = await tx.get(roomRef(id))
    if (!s.exists()) return false
    const r = s.data() as RoomDoc
    if (r.players.B && r.players.B !== uid) return false
    if (r.players.A === uid) return false
    tx.update(roomRef(id), { players: { A: r.players.A, B: uid }, rosterB: packRoster(roster), status: 'playing', updatedAt: serverTimestamp() })
    return true
  })
}

/** 이 기기의 사람이 앉은 자리 (구경꾼이면 null) */
export const mySide = (r: RoomDoc, uid: string): Side | null => (r.players.A === uid ? 'A' : r.players.B === uid ? 'B' : null)

export async function setRoomStatus(id: string, status: RoomDoc['status']) {
  await setDoc(roomRef(id), { status, updatedAt: serverTimestamp() }, { merge: true })
}

/* ───────── 선택 기록 주고받기 ───────── */

const pad = (n: number) => String(n).padStart(6, '0')

/**
 * 한 판의 선택 기록. entries는 지금까지 아는 기록 (서버에서 받은 것 + 이 기기가 막 보낸 것), applied는 이 기기에서 실행한 줄 수.
 * 엔진이 고를 때마다(FlowHooks.onChoice) choice()를 부른다: 아직 실행 안 한 줄이 있으면 그 줄을 따라 한 것이고, 없으면 이 기기의 새 선택이라 서버에 보낸다.
 */
export class Lockstep {
  entries: ChoiceEntry[] = []
  applied = 0
  /** 처음 들어올 때(다시 들어올 때) 받은 줄 수: 여기까지는 주사위 창 없이 빨리 따라간다 */
  catchUpTo = -1
  /** 기록이 어긋났을 때 (같은 번호에 다른 줄): 처음부터 다시 맞춘다 */
  onDesync?: () => void
  onChange?: () => void
  onError?: (e: unknown) => void
  private waiters: (() => void)[] = []
  private unsub: Unsubscribe | null = null
  private loaded = false
  readonly room: string
  readonly me: Side
  readonly uid: string

  constructor(room: string, me: Side, uid: string) {
    this.room = room
    this.me = me
    this.uid = uid
  }

  /** 기록을 듣기 시작한다. 처음 받은 기록까지 오면 ready */
  start(): Promise<void> {
    return new Promise((ready) => {
      this.unsub = onSnapshot(
        collection(db, 'simRooms', this.room, 'moves'),
        (snap) => {
          for (const ch of snap.docChanges()) {
            if (ch.type !== 'added') continue
            const d = ch.doc.data() as { i: number; e: string }
            const e = JSON.parse(d.e) as ChoiceEntry
            const have = this.entries[d.i]
            if (have !== undefined) {
              if (JSON.stringify(have) !== d.e) this.onDesync?.()
              continue
            }
            this.entries[d.i] = e
          }
          // 빈 칸이 생기면 (순서가 뒤바뀌어 도착) 앞까지만 쓴다
          const gap = this.entries.findIndex((x) => x === undefined)
          if (gap >= 0) this.entries.length = gap
          if (!this.loaded) {
            this.loaded = true
            this.catchUpTo = this.entries.length
            ready()
          }
          const w = this.waiters
          this.waiters = []
          for (const f of w) f()
          this.onChange?.()
        },
        (e) => this.onError?.(e),
      )
    })
  }

  stop() {
    this.unsub?.()
    this.unsub = null
  }

  /** 아직 실행하지 않은 줄 */
  get next(): ChoiceEntry | undefined {
    return this.entries[this.applied]
  }

  /** 빨리 따라가는 중 (다시 들어와서 지난 기록을 돌리는 중) */
  get catchingUp(): boolean {
    return this.applied < this.catchUpTo
  }

  /** i번째 줄이 올 때까지 기다린다 */
  async waitFor(i: number): Promise<ChoiceEntry> {
    while (this.entries[i] === undefined) await new Promise<void>((r) => this.waiters.push(r))
    return this.entries[i]
  }

  /** 엔진이 고른 것 하나: 따라 한 줄이면 넘기고, 새 선택이면 보낸다 */
  choice(e: ChoiceEntry) {
    if (this.applied < this.entries.length) {
      if (JSON.stringify(this.entries[this.applied]) !== JSON.stringify(e)) this.onDesync?.()
      this.applied++
      return
    }
    const i = this.applied++
    this.entries[i] = e
    // 정의되지 않은 값은 Firestore에 못 넣으니 JSON 문자열로
    const body = JSON.stringify(e)
    setDoc(doc(db, 'simRooms', this.room, 'moves', pad(i)), { i, by: this.uid, e: body, at: serverTimestamp() }).catch((err) => {
      // 같은 번호를 상대가 먼저 썼다: 상대 줄이 맞다. 처음부터 다시 맞춘다
      console.warn('move write failed', i, err)
      this.onDesync?.()
    })
    this.onChange?.()
  }
}

/* ───────── 게임 채팅 (3단계) ───────── */

/** 채팅 한 줄. n = 보낼 때까지 실행한 선택 기록 줄 수 (리플레이·텍스트 기록에서 그 자리에 끼워 넣는다) */
export interface ChatMsg {
  id: string
  by: string
  side: Side | null
  text: string
  n: number
  /** 서버 시각 (ms). 막 보낸 줄은 서버에 닿기 전이라 이 기기 시각 */
  at: number
}

export const CHAT_MAX = 300

/** 채팅 보내기: 두 플레이어만 쓸 수 있다 (보안 규칙) */
export async function sendChat(room: string, uid: string, text: string, n: number) {
  const body = text.trim().slice(0, CHAT_MAX)
  if (!body) return
  await addDoc(collection(db, 'simRooms', room, 'chat'), { by: uid, text: body, n, at: serverTimestamp() })
}

/** 채팅 듣기: 보낸 순서대로 (같은 시각이면 기록 줄 수 순) */
export function watchChat(room: string, players: { A: string; B: string | null }, cb: (msgs: ChatMsg[]) => void, onError?: (e: unknown) => void): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'simRooms', room, 'chat'), orderBy('at'), limit(500)),
    { includeMetadataChanges: false },
    (snap) => {
      const msgs = snap.docs.map((d) => {
        const x = d.data({ serverTimestamps: 'estimate' }) as { by: string; text: string; n: number; at?: Timestamp | null }
        return { id: d.id, by: x.by, side: x.by === players.A ? 'A' : x.by === players.B ? 'B' : null, text: x.text, n: x.n, at: x.at?.toMillis() ?? Date.now() } as ChatMsg
      })
      cb(msgs)
    },
    onError,
  )
}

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
import { addDoc, collection, deleteField, doc, getDoc, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, updateDoc, type Timestamp, type Unsubscribe } from 'firebase/firestore'
import { auth, db } from '../firebase'
import type { ChoiceEntry, Side } from '../engine'
import type { Roster } from '../types'
import type { SetupState } from './SetupScreen'

/** 방 문서에 남기는 판 설정 (로스터는 따로) */
export type NetSetup = Pick<SetupState, 'presetId' | 'missionId' | 'scale' | 'terrainSeed'> & { terrainTheme: NonNullable<SetupState['terrainTheme']> }

/** 한 사람이 가져온 임무 2장 + 전장 2장 */
export interface DraftBring {
  m: string[]
  b: string[]
}

/** 드래프트 한 줄 (scenarioDraft의 DraftRow: 카드 키 'me:' = 청색(A), 'op:' = 적색(B)) */
export interface NetDraftRow {
  removed: string[]
  picked: string | null
}

/**
 * 임무·전장 드래프트 (기본 규칙서 9.2). on이면 친구가 들어온 뒤 status 'draft'에서 둘이 카드를 고르고, 끝나면 방장이 판 설정을 바꾸고 'playing'.
 * 굴림 대결은 방 시드로 두 기기가 똑같이 굴린다 (draftRoll).
 */
export interface RoomDraft {
  on: boolean
  A?: DraftBring
  B?: DraftBring
  /** 임무 선정권을 가진 쪽 (전장 선정권은 다른 쪽) */
  control?: Side
  mission?: NetDraftRow
  battlefield?: NetDraftRow
}

export interface RoomDoc {
  v: 1
  players: { A: string; B: string | null }
  status: 'waiting' | 'draft' | 'playing' | 'over'
  setup: NetSetup
  draft?: RoomDraft
  /** 로스터 JSON (Roster) */
  rosterA: string
  rosterB: string | null
  seed: number
  build: string
  /** 한 판이 끝난 뒤 '다음 게임 준비'로 만든 방 (두 기기가 함께 옮겨 간다) */
  next?: string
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

/** 지난 판에 가져간 임무·전장 카드를 로스터에 넣는다 (다음 게임 준비 화면에서 그 카드가 체크돼 있게) */
export function rosterWithBring(r: Roster, bring?: DraftBring | null): Roster {
  if (!bring || (!bring.m.length && !bring.b.length)) return r
  return { ...r, missionCardIds: bring.m, battlefieldCardIds: bring.b }
}

const ROOM_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'
const newRoomId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => ROOM_CHARS[b % ROOM_CHARS.length]).join('')

export async function createRoom(setup: NetSetup, roster: Roster, draft = true): Promise<string> {
  const uid = await ensureUid()
  const id = newRoomId()
  const room: RoomDoc = {
    v: 1,
    players: { A: uid, B: null },
    status: 'waiting',
    setup,
    rosterA: packRoster(roster),
    rosterB: null,
    draft: { on: draft },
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
    tx.update(roomRef(id), { players: { A: r.players.A, B: uid }, rosterB: packRoster(roster), status: 'draft', updatedAt: serverTimestamp() })
    return true
  })
}

/**
 * 같은 상대와 다음 게임: 지난 방의 판 설정·드래프트 여부를 이어 새 방을 만들고 지난 방에 next로 적는다.
 * 먼저 누른 사람이 새 방의 방장(청색)이다. 둘이 거의 같이 눌러도 지난 방의 next 하나로 모인다.
 */
export async function createNextRoom(oldId: string): Promise<string> {
  const uid = await ensureUid()
  const id = newRoomId()
  return runTransaction(db, async (tx) => {
    const s = await tx.get(roomRef(oldId))
    if (!s.exists()) throw new Error('room gone')
    const old = s.data() as RoomDoc
    if (old.next) return old.next
    const me = mySide(old, uid)
    if (!me) throw new Error('not a player')
    const mine = me === 'A' ? old.rosterA : old.rosterB
    if (!mine) throw new Error('no roster')
    const room: RoomDoc = {
      v: 1,
      players: { A: uid, B: null },
      status: 'waiting',
      setup: old.setup,
      rosterA: packRoster(rosterWithBring(unpackRoster(mine), old.draft?.[me])),
      rosterB: null,
      draft: { on: old.draft?.on ?? false },
      seed: Math.floor(Math.random() * 2 ** 31),
      build: import.meta.env.MODE,
    }
    tx.set(roomRef(id), { ...room, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
    tx.update(roomRef(oldId), { next: id, updatedAt: serverTimestamp() })
    return id
  })
}

/** 이 기기의 사람이 앉은 자리 (구경꾼이면 null) */
export const mySide = (r: RoomDoc, uid: string): Side | null => (r.players.A === uid ? 'A' : r.players.B === uid ? 'B' : null)

export async function setRoomStatus(id: string, status: RoomDoc['status']) {
  await setDoc(roomRef(id), { status, updatedAt: serverTimestamp() }, { merge: true })
}

/* ───────── 임무·전장 드래프트 ───────── */

/** 둘 다 '준비 완료'를 풀어야 하는 변경 (규모·드래프트 켜기는 상대가 고른 카드·판단을 바꾼다) */
const unready = { 'draft.A': deleteField(), 'draft.B': deleteField() }

/** 방장: 드래프트로 정할지 켜고 끈다 */
export const setDraftOn = (id: string, on: boolean) => updateDoc(roomRef(id), { 'draft.on': on, ...unready, updatedAt: serverTimestamp() })

/** 방장: 전장 규모 (국지전·정규전) */
export const setRoomScale = (id: string, scale: NetSetup['scale']) => updateDoc(roomRef(id), { 'setup.scale': scale, ...unready, updatedAt: serverTimestamp() })

/** 준비 화면에서 내 로스터 바꾸기 (준비 완료 전에만) */
export const setRoomRoster = (id: string, side: Side, roster: Roster) =>
  updateDoc(roomRef(id), { [side === 'A' ? 'rosterA' : 'rosterB']: packRoster(roster), [`draft.${side}`]: deleteField(), updatedAt: serverTimestamp() })

/** 준비 완료: 가져갈 카드를 정한다 (드래프트를 안 하면 빈 목록). null이면 준비 취소 */
export const setDraftBring = (id: string, side: Side, bring: DraftBring | null) =>
  updateDoc(roomRef(id), { [`draft.${side}`]: bring ?? deleteField(), updatedAt: serverTimestamp() })

/** 굴림 대결 승자가 고른 임무 선정권 쪽 */
export const setDraftControl = (id: string, side: Side) => updateDoc(roomRef(id), { 'draft.control': side, updatedAt: serverTimestamp() })

export const setDraftRow = (id: string, kind: 'mission' | 'battlefield', row: NetDraftRow) =>
  updateDoc(roomRef(id), { [`draft.${kind}`]: row, updatedAt: serverTimestamp() })

/** 드래프트가 끝났다: 정해진 임무·전장으로 판 설정을 바꾸고 게임을 연다 (방장 기기) */
export const finishDraft = (id: string, setup: NetSetup) => updateDoc(roomRef(id), { setup, status: 'playing', updatedAt: serverTimestamp() })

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
            if (d.i >= this.sent) this.sent = d.i + 1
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

  /** i번째 줄이 올 때까지 기다린다 (상대가 이어 두려면 이 기기가 쥐고 있던 줄이 먼저 가야 한다) */
  async waitFor(i: number): Promise<ChoiceEntry> {
    this.flush()
    while (this.entries[i] === undefined) await new Promise<void>((r) => this.waiters.push(r))
    return this.entries[i]
  }

  /** 엔진이 고른 것 하나: 따라 한 줄이면 넘기고, 새 선택이면 보낸다 (holding이면 flush까지 쥐고 있는다) */
  choice(e: ChoiceEntry) {
    if (this.applied < this.entries.length) {
      if (JSON.stringify(this.entries[this.applied]) !== JSON.stringify(e)) this.onDesync?.()
      this.applied++
      if (this.sent < this.applied) this.sent = this.applied
      return
    }
    const i = this.applied++
    this.entries[i] = e
    if (!this.holding) this.flush()
    else this.publishDraft()
    this.onChange?.()
  }

  /**
   * 활성화 중 무르기: 주사위·상대 반응 전까지의 내 선택은 서버에 보내지 않고 쥐고 있는다.
   * 주사위를 굴리거나 상대 답을 기다리거나 활성화를 끝내면 flush로 보낸다
   */
  holding = false
  /** 서버에 있거나 보낸 줄 수 (여기부터 applied 앞까지가 쥐고 있는 줄) */
  sent = 0

  /** 쥐고 있던 줄을 보낸다 */
  flush() {
    const had = this.sent < this.applied || this.drafted
    while (this.sent < this.applied) {
      const i = this.sent++
      // 정의되지 않은 값은 Firestore에 못 넣으니 JSON 문자열로
      const body = JSON.stringify(this.entries[i])
      setDoc(doc(db, 'simRooms', this.room, 'moves', pad(i)), { i, by: this.uid, e: body, at: serverTimestamp() }).catch((err) => {
        // 같은 번호를 상대가 먼저 썼다: 상대 줄이 맞다. 처음부터 다시 맞춘다
        console.warn('move write failed', i, err)
        this.onDesync?.()
      })
    }
    if (had) this.publishDraft()
  }

  /**
   * 무를 수 있는 동안의 내 선택을 상대 화면에 미리 보이게 (사용자 2026-12-28): drafts/{내 uid}에 '보낸 줄 수 + 쥐고 있는 줄'을 덮어쓴다.
   * 상대 기기는 기록이 base줄까지 왔을 때만 이 줄들을 판에 얹어 보여 준다 (기록에는 넣지 않는다). 보내고 나면 빈 줄로 덮는다
   */
  private drafted = false
  private publishDraft() {
    const held = this.entries.slice(this.sent, this.applied)
    if (!held.length && !this.drafted) return
    this.drafted = held.length > 0
    setDoc(doc(db, 'simRooms', this.room, 'drafts', this.uid), { by: this.uid, base: this.sent, e: JSON.stringify(held), at: serverTimestamp() }).catch((err) => console.warn('draft write failed', err))
  }

  /** 상대가 아직 쥐고 있는 (무를 수 있는) 선택 듣기 */
  watchDraft(uid: string, cb: (d: { base: number; entries: ChoiceEntry[] } | null) => void): Unsubscribe {
    return onSnapshot(
      doc(db, 'simRooms', this.room, 'drafts', uid),
      (snap) => {
        const d = snap.data() as { base?: number; e?: string } | undefined
        if (!d || typeof d.base !== 'number' || typeof d.e !== 'string') return cb(null)
        try {
          const entries = JSON.parse(d.e) as ChoiceEntry[]
          cb(entries.length ? { base: d.base, entries } : null)
        } catch {
          cb(null)
        }
      },
      () => cb(null),
    )
  }

  /** 아직 보내지 않은 줄을 n줄까지 되돌린다 (무르기). 이미 보낸 줄은 못 무른다 */
  rollback(n: number): boolean {
    if (n < this.sent || n > this.applied) return false
    this.entries.length = n
    this.applied = n
    this.publishDraft()
    this.onChange?.()
    return true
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

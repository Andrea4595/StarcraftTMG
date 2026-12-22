/**
 * 다시 보기 링크 공유: 끝난(또는 진행 중인) 판의 다시 보기를 링크 하나로 남에게 보여 준다.
 * 판 전체 대신 처음 설정 + 양쪽 로스터 + 주사위 시드 + 선택 기록만 Firestore simReplays/{id}에 올린다 (이어 하기 저장과 같은 모양).
 * 링크(/engine?replay=id)를 연 사람은 로그인 없이 같은 처음 상태를 만들고 기록을 다시 돌려 바로 전체 화면으로 본다.
 * 채팅은 두 사람끼리 나눈 말이라 올리지 않는다.
 * 앱(엔진)이 크게 바뀌면 오래된 기록은 끝까지 다시 돌리지 못할 수 있다: 그때는 돌린 데까지만 보여 준다 (buildReplay).
 */
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { db } from '../firebase'
import type { ChoiceEntry } from '../engine'
import { ensureUid } from './net'
import type { PackedReplay } from './replayPack'
import { gunzipText, gzipText } from './textZip'
import { saveBase, type SavedGame } from './savedGame'
import type { SetupState } from './SetupScreen'

export type SharedReplay = Pick<SavedGame, 'seed' | 'entries' | 'setup' | 'rosters' | 'order'> & {
  v: 1
  /** 굳힌 다시 보기 (2026-12-22부터, 들어가면): 앱이 바뀌어도 이걸로 끝까지 재생한다 */
  p?: PackedReplay
  /**
   * 굳힌 다시 보기를 gzip으로 눌러 base64로 (내용은 그대로). 굳힌 판은 30~40만 자라 규칙 한도(300k)를 넘기 쉬운데
   * 눌러 담으면 1/5쯤이 된다. 올릴 때는 이쪽만 쓰고, 읽을 때 풀어 p로 돌려준다
   */
  pz?: string
}

/** Firestore 규칙의 d 길이 한도(300k) 안에 들어가게 */
const MAX_JSON = 290_000

const ID_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => ID_CHARS[b % ID_CHARS.length]).join('')

export const replayUrl = (id: string) => `${location.origin}${location.pathname}?replay=${id}`
export const replayFromUrl = () => new URLSearchParams(location.search).get('replay')

/** 이 설정으로 시작한 판을 공유할 수 있으면 공유할 내용 (로스터 없이 고른 유닛만 있는 판은 못 한다) */
export function sharedFrom(s: SetupState, seed: number | undefined, entries: ChoiceEntry[] | undefined): SharedReplay | null {
  const base = saveBase(s)
  if (!base || seed === undefined || !entries) return null
  return {
    v: 1,
    seed,
    entries: [...entries],
    setup: { presetId: s.presetId, missionId: s.missionId, scale: s.scale, terrainSeed: s.terrainSeed, terrainTheme: s.terrainTheme, ai: s.ai },
    ...base,
  }
}

/** 굳힌 다시 보기는 한도 안에 들 때만 함께 올린다 (넘치면 선택 기록만) */
export async function uploadReplay(r: SharedReplay, packed?: PackedReplay): Promise<string> {
  let d = JSON.stringify(packed ? { ...r, pz: await gzipText(JSON.stringify(packed)) } : r)
  if (d.length > MAX_JSON && packed) d = JSON.stringify(r)
  if (d.length > MAX_JSON) throw new Error('too-large')
  const by = await ensureUid()
  const id = newId()
  await setDoc(doc(db, 'simReplays', id), { v: 1, d, by, at: serverTimestamp() })
  return id
}

export async function loadReplay(id: string): Promise<SharedReplay | null> {
  const snap = await getDoc(doc(db, 'simReplays', id))
  if (!snap.exists()) return null
  const r = JSON.parse(String(snap.data().d)) as SharedReplay
  if (!(r?.v === 1 && Array.isArray(r.entries))) return null
  if (r.pz && !r.p) {
    try {
      r.p = JSON.parse(await gunzipText(r.pz)) as PackedReplay
    } catch (e) {
      // 풀지 못하면 선택 기록을 다시 돌린다
      console.warn('packed replay unzip failed', e)
    }
    delete r.pz
  }
  return r
}

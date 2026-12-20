import { useEffect, useState } from 'react'
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore'
import { app, db } from '../firebase'

/**
 * 사용자 피드백. 모두 공용 컬렉션 `feedback/`에 쌓는다 (사용자 계정 아래가 아니라).
 * - 로그인 사용자가 이름을 걸고 보내면 uid가 함께 저장되고, 본인만 다시 읽고 추가 글을 달 수 있다.
 * - 익명이면 uid를 아예 저장하지 않는다. 앱에서는 아무도 다시 읽을 수 없고 답변도 없다.
 * - 관리자 답변은 서비스 계정으로만 쓴다(scripts/feedback-admin.mjs). 보안 규칙이 클라이언트의 관리자 글을 막는다.
 * 이미지는 로그인한 상태에서만 Storage `feedback/`에 올린다 (경로에 uid를 넣지 않아 익명이어도 작성자가 드러나지 않는다).
 */

export type FeedbackCategory = 'bug' | 'idea' | 'other'
export type FeedbackStatus = 'open' | 'reviewing' | 'done' | 'declined'

export const FEEDBACK_TEXT_MAX = 2000
export const FEEDBACK_IMAGES_MAX = 3
/** 올리기 전에 긴 변을 이 크기로 줄여 JPEG로 바꾼다 */
const IMAGE_MAX_SIDE = 1600
const IMAGE_QUALITY = 0.85

export interface FeedbackImage {
  url: string
  path: string
}

export interface FeedbackThread {
  id: string
  category: FeedbackCategory
  text: string
  images: FeedbackImage[]
  status: FeedbackStatus
  createdAt: Date | null
  lastActivityAt: Date | null
  /** 관리자가 마지막으로 답한 때. 이것이 authorSeenAt보다 나중이면 '새 답변' */
  lastAdminAt: Date | null
  authorSeenAt: Date | null
}

export interface FeedbackMessage {
  id: string
  from: 'user' | 'admin'
  text: string
  images: FeedbackImage[]
  createdAt: Date | null
}

const toDate = (v: unknown) => ((v as Timestamp | null | undefined)?.toDate?.() ?? null)

function toImages(v: unknown): FeedbackImage[] {
  return Array.isArray(v) ? v.filter((i): i is FeedbackImage => typeof i?.url === 'string' && typeof i?.path === 'string') : []
}

export function hasUnreadReply(thread: FeedbackThread): boolean {
  if (!thread.lastAdminAt) return false
  return !thread.authorSeenAt || thread.lastAdminAt > thread.authorSeenAt
}

/** 로그인한 사용자가 이름을 걸고 보낸 피드백 목록 (최근 활동 순). 로그아웃 상태면 빈 목록 */
export function useMyFeedback(uid: string | null): FeedbackThread[] {
  const [threads, setThreads] = useState<FeedbackThread[]>([])

  useEffect(() => {
    if (!uid) {
      setThreads([])
      return
    }
    // 정렬은 클라이언트에서 한다 (where + orderBy 조합에 필요한 복합 색인을 만들지 않으려고)
    const unsub = onSnapshot(
      query(collection(db, 'feedback'), where('uid', '==', uid)),
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data({ serverTimestamps: 'estimate' })
          return {
            id: d.id,
            category: data.category,
            text: data.text ?? '',
            images: toImages(data.images),
            status: data.status ?? 'open',
            createdAt: toDate(data.createdAt),
            lastActivityAt: toDate(data.lastActivityAt),
            lastAdminAt: toDate(data.lastAdminAt),
            authorSeenAt: toDate(data.authorSeenAt),
          } satisfies FeedbackThread
        })
        list.sort((a, b) => (b.lastActivityAt?.getTime() ?? 0) - (a.lastActivityAt?.getTime() ?? 0))
        setThreads(list)
      },
      (err) => console.error(err),
    )
    return unsub
  }, [uid])

  return threads
}

/** 한 피드백의 이어지는 글(내 추가 글과 관리자 답변) */
export function useFeedbackMessages(threadId: string): FeedbackMessage[] | null {
  const [messages, setMessages] = useState<FeedbackMessage[] | null>(null)

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'feedback', threadId, 'messages'), orderBy('createdAt')),
      (snap) => {
        setMessages(
          snap.docs.map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' })
            return {
              id: d.id,
              from: data.from === 'admin' ? 'admin' : 'user',
              text: data.text ?? '',
              images: toImages(data.images),
              createdAt: toDate(data.createdAt),
            }
          }),
        )
      },
      (err) => {
        console.error(err)
        setMessages([])
      },
    )
    return unsub
  }, [threadId])

  return messages
}

export function markFeedbackSeen(threadId: string) {
  updateDoc(doc(db, 'feedback', threadId), { authorSeenAt: serverTimestamp() }).catch((err) => console.error(err))
}

/** 이미지를 긴 변 IMAGE_MAX_SIDE 이하의 JPEG로 줄인다 */
async function compressImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas unavailable')
  // 투명 PNG가 검게 나오지 않도록 흰 바탕을 깐다
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', IMAGE_QUALITY))
}

function randomId() {
  return crypto.randomUUID().replace(/-/g, '')
}

/** 로그인한 상태에서만 부른다. Storage SDK는 이미지를 올릴 때만 불러온다 */
async function uploadImages(files: File[]): Promise<FeedbackImage[]> {
  if (files.length === 0) return []
  const { getStorage, ref, uploadBytes, getDownloadURL } = await import('firebase/storage')
  const storage = getStorage(app)
  const folder = randomId()
  return Promise.all(
    files.map(async (file, i) => {
      const blob = await compressImage(file)
      const path = `feedback/${folder}/${i + 1}.jpg`
      const r = ref(storage, path)
      await uploadBytes(r, blob, { contentType: 'image/jpeg' })
      return { url: await getDownloadURL(r), path }
    }),
  )
}

/**
 * 보낸 곳과 그 순간의 상황. 시뮬레이터는 'simulator'와 게임 상황(JSON)을 걸어 두고, 없으면 'app'.
 * (Firestore 규칙: source는 app|simulator, context는 문자열 200,000자 이하)
 */
let contextProvider: (() => { source: 'app' | 'simulator'; context?: string }) | null = null
export const FEEDBACK_CONTEXT_MAX = 200_000
export function setFeedbackContext(fn: typeof contextProvider) {
  contextProvider = fn
}

export async function submitFeedback(input: {
  category: FeedbackCategory
  text: string
  files: File[]
  /** null이면 익명. 로그인했어도 익명을 고르면 null로 넘긴다 */
  author: { uid: string; name: string | null } | null
  /** 이미지를 올릴 수 있는지(로그인 여부). 익명이어도 로그인했으면 올릴 수 있다 */
  canUpload: boolean
  /** 보낸 곳·상황을 직접 정한다 (AI 평가: 그 순간의 판). 없으면 걸어 둔 상황 */
  origin?: { source: 'app' | 'simulator'; context?: string }
}): Promise<string | null> {
  const images = input.canUpload ? await uploadImages(input.files.slice(0, FEEDBACK_IMAGES_MAX)) : []
  const base = {
    category: input.category,
    text: input.text.trim().slice(0, FEEDBACK_TEXT_MAX),
    images,
    status: 'open',
    createdAt: serverTimestamp(),
    ua: navigator.userAgent.slice(0, 300),
    ...(input.origin ? { source: input.origin.source, ...(input.origin.context ? { context: input.origin.context.slice(0, FEEDBACK_CONTEXT_MAX) } : {}) } : feedbackOrigin()),
  }
  if (!input.author) {
    // 익명: 이 문서는 앱에서 다시 읽을 수 없으므로 id만 돌려주지 않는다
    await addDoc(collection(db, 'feedback'), { ...base, anonymous: true })
    return null
  }
  const ref = await addDoc(collection(db, 'feedback'), {
    ...base,
    anonymous: false,
    uid: input.author.uid,
    authorName: (input.author.name ?? '').slice(0, 100),
    lastActivityAt: serverTimestamp(),
    authorSeenAt: serverTimestamp(),
  })
  return ref.id
}

function feedbackOrigin(): { source: 'app' | 'simulator'; context?: string } {
  try {
    const c = contextProvider?.()
    if (c) return c.context ? { source: c.source, context: c.context.slice(0, FEEDBACK_CONTEXT_MAX) } : { source: c.source }
  } catch {
    // 상황을 못 만들어도 제보는 보낸다
  }
  return { source: 'app' }
}

/** 내 피드백에 글을 하나 더 단다 */
export async function addFeedbackMessage(threadId: string, text: string, files: File[]) {
  const images = await uploadImages(files.slice(0, FEEDBACK_IMAGES_MAX))
  const batch = writeBatch(db)
  batch.set(doc(collection(db, 'feedback', threadId, 'messages')), {
    from: 'user',
    text: text.trim().slice(0, FEEDBACK_TEXT_MAX),
    images,
    createdAt: serverTimestamp(),
  })
  batch.update(doc(db, 'feedback', threadId), { lastActivityAt: serverTimestamp(), authorSeenAt: serverTimestamp() })
  await batch.commit()
}

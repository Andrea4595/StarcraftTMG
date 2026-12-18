import type { OwnedCounts } from './ownedModels'

/**
 * 보유 모형 수를 담은 링크(#owned=...). 로스터 공유 링크(#share=)처럼 서버에 아무것도 저장하지 않고
 * 값 자체를 URL 해시에 담는다. 다른 기기로 옮기거나, 로스터 대결 분석 스크립트(--owned)에 넘길 때 쓴다.
 *
 * 형식: base64url( JSON({ v: 1, c: { 모형 종류 id: 수 } }) ). 스크립트에서도 바로 풀 수 있게 압축하지 않는다.
 */
const HASH_KEY = 'owned='
const FORMAT_VERSION = 1

function toBase64Url(text: string): string {
  let bin = ''
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): string {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

/** 해시 뒤 부분(owned= 다음)만 만든다 */
export function encodeOwnedCounts(counts: OwnedCounts): string {
  const c: OwnedCounts = {}
  for (const k of Object.keys(counts).sort()) c[k] = counts[k]
  return toBase64Url(JSON.stringify({ v: FORMAT_VERSION, c }))
}

/** 보유 모형 링크 전체 URL */
export function buildOwnedModelsUrl(counts: OwnedCounts): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}#${HASH_KEY}${encodeOwnedCounts(counts)}`
}

/** 링크 전체나 해시 뒤 부분에서 보유 모형 수를 읽는다. 잘못된 값이면 예외 */
export function decodeOwnedCounts(textOrUrl: string): OwnedCounts {
  const m = textOrUrl.trim().match(/owned=([A-Za-z0-9_-]+)/)
  const encoded = m ? m[1] : textOrUrl.trim()
  const p = JSON.parse(fromBase64Url(encoded)) as { v?: unknown; c?: unknown }
  if (p.v !== FORMAT_VERSION || !p.c || typeof p.c !== 'object') throw new Error('보유 모형 링크가 올바르지 않습니다')
  const counts: OwnedCounts = {}
  for (const [k, n] of Object.entries(p.c as Record<string, unknown>)) {
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0) counts[k] = Math.min(999, Math.floor(n))
  }
  return counts
}

/** 지금 주소가 보유 모형 링크면 해시 뒤 부분, 아니면 null */
export function readOwnedHash(): string | null {
  const hash = window.location.hash.replace(/^#/, '')
  return hash.startsWith(HASH_KEY) ? hash.slice(HASH_KEY.length) : null
}

export function clearOwnedHash() {
  const { pathname, search } = window.location
  window.history.replaceState(window.history.state, '', `${pathname}${search}`)
}

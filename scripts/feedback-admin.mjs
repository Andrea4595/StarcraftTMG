#!/usr/bin/env node
/**
 * 사용자 피드백 관리 (관리자 전용). 서비스 계정 키(GCP_SA_KEY 환경 변수, JSON)로 Firestore 보안 규칙을 건너뛰어
 * 공용 컬렉션 feedback/을 읽고 답변을 단다. 앱(클라이언트)에서는 관리자 답변을 쓸 수 없다.
 *
 *   node scripts/feedback-admin.mjs list [--all]        처리 안 끝난 피드백 목록 (--all: 전부)
 *   node scripts/feedback-admin.mjs show <id>           피드백 하나와 이어진 글 전부
 *   node scripts/feedback-admin.mjs reply <id> <text> [--status reviewing|done|declined|open]
 *   node scripts/feedback-admin.mjs status <id> <open|reviewing|done|declined>
 *
 * 익명 피드백(anonymous: true)에는 답변하지 않는다(작성자가 앱에서 볼 수 없다).
 */
import crypto from 'node:crypto'

const PROJECT = 'starcrafttmg-3157c'
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`
const STATUSES = ['open', 'reviewing', 'done', 'declined']

async function getToken() {
  const raw = process.env.GCP_SA_KEY
  if (!raw) throw new Error('GCP_SA_KEY 환경 변수가 없습니다')
  const key = JSON.parse(raw)
  const now = Math.floor(Date.now() / 1000)
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: key.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`
  const sig = crypto.sign('RSA-SHA256', Buffer.from(unsigned), key.private_key).toString('base64url')
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  })
  const json = await res.json()
  if (!json.access_token) throw new Error(JSON.stringify(json))
  return json.access_token
}

const token = await getToken()

async function api(path, init = {}) {
  const res = await fetch(path.startsWith('http') ? path : `${BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init.headers },
  })
  const json = await res.json()
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(json)}`)
  return json
}

/** Firestore REST 값 → 일반 JS 값 */
function plain(v) {
  if (!v) return null
  if ('stringValue' in v) return v.stringValue
  if ('booleanValue' in v) return v.booleanValue
  if ('integerValue' in v) return Number(v.integerValue)
  if ('doubleValue' in v) return v.doubleValue
  if ('timestampValue' in v) return v.timestampValue
  if ('nullValue' in v) return null
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(plain)
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, plain(x)]))
  return null
}

const docToObj = (d) => ({ id: d.name.split('/').pop(), ...plain({ mapValue: { fields: d.fields } }) })
const fmt = (ts) => (ts ? new Date(ts).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '-')

/** AI 평가(👍👎, src/simulator/aiRating.ts): 피드백 목록에서 빼고 ratings로 따로 본다 */
const isRating = (f) => typeof f.text === 'string' && f.text.startsWith('[AI 평가')

async function allFeedback() {
  const docs = []
  let pageToken = ''
  do {
    const page = await api(`/feedback?pageSize=300${pageToken ? `&pageToken=${pageToken}` : ''}`)
    docs.push(...(page.documents ?? []).map(docToObj))
    pageToken = page.nextPageToken ?? ''
  } while (pageToken)
  docs.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  return docs
}

async function listFeedback(all) {
  const docs = await allFeedback()
  const ratings = docs.filter(isRating)
  for (const f of docs) {
    if (isRating(f)) continue
    if (!all && (f.status === 'done' || f.status === 'declined')) continue
    const who = f.anonymous ? '익명' : f.authorName || f.uid
    const unanswered = !f.anonymous && (!f.lastAdminAt || f.lastActivityAt > f.lastAdminAt) ? ' *답변 필요' : ''
    console.log(`${f.id}  [${f.source ?? 'app'} ${f.category}/${f.status}] ${fmt(f.createdAt)}  ${who}${unanswered}${f.context ? '  (게임 상황 첨부)' : ''}`)
    console.log(`  ${f.text.replace(/\s+/g, ' ').slice(0, 120)}${f.images?.length ? `  (이미지 ${f.images.length})` : ''}`)
  }
  if (ratings.length) console.log(`\n(AI 평가 ${ratings.length}건은 목록에서 뺌: ratings 명령으로)`)
}

/** AI 평가를 JSONL로: 한 줄에 { id, createdAt, text, ...context(판 상황·고른 수·후보) } */
async function ratings(out) {
  const docs = (await allFeedback()).filter(isRating)
  const { writeFileSync } = await import('node:fs')
  const lines = docs.map((f) => {
    let ctx = null
    try {
      ctx = JSON.parse(f.context ?? 'null')
    } catch {
      // 잘린 상황은 빼고
    }
    return JSON.stringify({ id: f.id, createdAt: f.createdAt, text: f.text, ...(ctx ?? {}) })
  })
  const file = out ?? '/tmp/ai-ratings.jsonl'
  writeFileSync(file, lines.join('\n') + (lines.length ? '\n' : ''))
  for (const f of docs.slice(0, 30)) console.log(`${f.id}  ${fmt(f.createdAt)}  ${f.text.replace(/\s+/g, ' ').slice(0, 100)}`)
  console.log(`\nAI 평가 ${docs.length}건 → ${file}`)
}

async function show(id) {
  const f = docToObj(await api(`/feedback/${id}`))
  console.log(`[${f.category}/${f.status}] ${f.anonymous ? '익명' : `${f.authorName} (${f.uid})`}  ${fmt(f.createdAt)}`)
  console.log(`UA: ${f.ua}`)
  console.log(`보낸 곳: ${f.source ?? 'app'}`)
  if (f.context) {
    // 시뮬레이터 제보: 보낸 순간의 게임 상황 (JSON). 길어서 파일로 남긴다
    const file = `/tmp/feedback-${id}-context.json`
    const { writeFileSync } = await import('node:fs')
    writeFileSync(file, f.context)
    console.log(`게임 상황: ${file} (${f.context.length}자)`)
  }
  console.log(`\n${f.text}`)
  for (const img of f.images ?? []) console.log(`  이미지: ${img.url}`)
  const msgs = await api(`/feedback/${id}/messages?orderBy=createdAt&pageSize=300`)
  for (const m of (msgs.documents ?? []).map(docToObj)) {
    console.log(`\n--- ${m.from === 'admin' ? '관리자' : '작성자'} ${fmt(m.createdAt)}\n${m.text}`)
    for (const img of m.images ?? []) console.log(`  이미지: ${img.url}`)
  }
}

async function commit(writes) {
  return api(`${BASE.replace('/documents', '/documents:commit')}`, { method: 'POST', body: JSON.stringify({ writes }) })
}

const docName = (path) => `projects/${PROJECT}/databases/(default)/documents/${path}`

function statusWrite(id, status) {
  if (!STATUSES.includes(status)) throw new Error(`상태는 ${STATUSES.join('|')} 중 하나`)
  return { update: { name: docName(`feedback/${id}`), fields: { status: { stringValue: status } } }, updateMask: { fieldPaths: ['status'] } }
}

async function reply(id, text, status) {
  const f = docToObj(await api(`/feedback/${id}`))
  if (f.anonymous) throw new Error('익명 피드백에는 답변할 수 없습니다')
  const msgId = crypto.randomUUID().replace(/-/g, '').slice(0, 20)
  const writes = [
    {
      update: {
        name: docName(`feedback/${id}/messages/${msgId}`),
        fields: { from: { stringValue: 'admin' }, text: { stringValue: text }, images: { arrayValue: {} } },
      },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      currentDocument: { exists: false },
    },
    {
      update: { name: docName(`feedback/${id}`), fields: {} },
      updateMask: { fieldPaths: [] },
      updateTransforms: [
        { fieldPath: 'lastAdminAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'lastActivityAt', setToServerValue: 'REQUEST_TIME' },
      ],
    },
  ]
  if (status) writes.push(statusWrite(id, status))
  await commit(writes)
  console.log(`답변 등록: ${id}${status ? ` (상태 ${status})` : ''}`)
}

const [cmd, ...args] = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}

if (cmd === 'list') await listFeedback(args.includes('--all'))
else if (cmd === 'show') await show(args[0])
else if (cmd === 'ratings') await ratings(args[0])
else if (cmd === 'reply') {
  const status = flag('--status')
  await reply(args[0], args.slice(1).join(' '), status)
} else if (cmd === 'status') {
  await commit([statusWrite(args[0], args[1])])
  console.log(`상태 변경: ${args[0]} → ${args[1]}`)
} else {
  console.log('사용법: list [--all] | ratings [out.jsonl] | show <id> | reply <id> <text> [--status s] | status <id> <s>')
}

/**
 * 카드 문장 숫자 대조: 능력 문장(영문)의 숫자(거리 8", 키워드 수치 (2), 비용)가 그 능력을 처리하는 엔진 코드 조각에 나오는지 본다.
 * 처리 코드는 'Ability Id' 문자열이나 `Id:` 키가 나오는 줄부터 다음 처리기 키 전까지(최대 60줄)로 어림한다.
 * 숫자가 코드에 없으면 '확인 필요'로 적는다. 상수 이름(REINFORCE_RANGE 등)으로 쓰는 경우가 있어 사람이 확인한다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/rules-numbers.ts [--out FILE.md] [--json FILE]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RACE_DATA, supported } from '../src/simulator/races'
import type { RuleAbility } from '../src/types'

const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

const dir = 'src/engine'
const sources = readdirSync(dir)
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .map((f) => ({ f, lines: readFileSync(join(dir, f), 'utf8').split('\n') }))
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** 처리기 키 줄: `  'Name': (` 또는 `  Name: (` 또는 `  'Name': someHelper(` */
const KEY = /^\s{2}(?:'[^']+'|"[^"]+"|[A-Za-z_$][\w$]*)\s*:\s*(?:\(|[a-zA-Z_$][\w$]*\()/

/** 그 능력 id가 나오는 코드 조각들 */
function slices(id: string): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = []
  const quoted = new RegExp(`['"\`]${esc(id)}['"\`]`)
  const bare = /^[A-Za-z_$][\w$]*$/.test(id) ? new RegExp(`^\\s{2}${esc(id)}\\s*:`) : null
  for (const s of sources)
    s.lines.forEach((ln, i) => {
      if (!quoted.test(ln) && !(bare && bare.test(ln))) return
      // 처리기 키라면 다음 키까지, 아니면 앞뒤 3줄
      if (KEY.test(ln)) {
        let j = i + 1
        while (j < s.lines.length && j < i + 60 && !KEY.test(s.lines[j]) && !/^(export |function |const |\})/.test(s.lines[j])) j++
        out.push({ where: `${s.f}:${i + 1}`, text: s.lines.slice(i, j).join('\n') })
      } else out.push({ where: `${s.f}:${i + 1}`, text: s.lines.slice(Math.max(0, i - 3), i + 4).join('\n') })
    })
  return out
}

/** 문장에서 엔진이 다뤄야 할 숫자: 거리(N"), 괄호 수치 (N), 'N+' 수치 */
function numbersOf(text: string): { n: number; ctx: string }[] {
  const out: { n: number; ctx: string }[] = []
  const add = (n: number, ctx: string) => {
    if (!out.some((o) => o.n === n)) out.push({ n, ctx })
  }
  for (const m of text.matchAll(/(\d+)\s*(?:"|”|″|inches)/g)) add(Number(m[1]), m[0])
  for (const m of text.matchAll(/([A-Z][A-Z -]+)\s*\((\d+)\)/g)) add(Number(m[2]), m[0].trim())
  for (const m of text.matchAll(/([A-Za-z]+)\s*\((\d+)\)/g)) add(Number(m[2]), m[0].trim())
  for (const m of text.matchAll(/(?<![D\d])(\d)\+(?!\d)/g)) add(Number(m[1]), m[0])
  return out.filter((o) => o.n >= 2)
}
/** 조각이 부르는 같은 엔진 안 함수·상수의 본문 (한 단계만): chargeSlow(2) → function chargeSlow 본문 */
function helpers(text: string): string {
  const names = new Set([...text.matchAll(/\b([a-zA-Z_$][\w$]*)\s*\(/g)].map((m) => m[1]).concat([...text.matchAll(/\b([A-Z][A-Z_]{3,})\b/g)].map((m) => m[1])))
  const out: string[] = []
  for (const name of names) {
    if (['if', 'for', 'map', 'filter', 'some', 'find', 'sort', 'push', 'max', 'min', 'hypot', 'within', 'addFlag', 'addMod', 'updateUnit', 'getUnit'].includes(name)) continue
    const def = new RegExp(`^(?:export )?(?:function ${esc(name)}\\b|const ${esc(name)}\\b)`)
    for (const src of sources) {
      const i = src.lines.findIndex((ln) => def.test(ln))
      if (i < 0) continue
      let j = i + 1
      while (j < src.lines.length && j < i + 40 && !/^(export |function |const |\})/.test(src.lines[j])) j++
      out.push(src.lines.slice(i, j + 1).join('\n'))
      break
    }
  }
  return out.join('\n')
}
const numIn = (code: string, n: number) => new RegExp(`(^|[^\\w.])${n}(?![\\w])`).test(code.replace(/\/\/.*$/gm, ''))

/** 사람이 확인한 것: 숫자가 다른 곳(상수, 문장 읽기, 두 단계 아래 함수)에 있다 */
const CONFIRMED: Record<string, string> = {
  'Devastating Charge': 'attack.ts impactOf가 문장에서 IMPACT (X) Y+를 읽는다',
  Squadron: '카드 수치 spd.cohesion 4″',
  'Rapid Reinforcements': 'game.ts REINFORCE_RANGE 10, REINFORCE_CLEAR 8',
  'Burrow Ambush': 'game.ts AMBUSH_RANGE 18, AMBUSH_CLEAR 10',
  'Armed and Ready': '옆 경계 전개 clear 기본값 AMBUSH_CLEAR 10',
  'Warp In': '옆 경계 전개 clear 기본값 AMBUSH_CLEAR 10',
  'Timing Push': '옆 경계 전개 clear 기본값 AMBUSH_CLEAR 10',
  'Creep Spread': 'cards.ts creepSpot 6″',
  'Excrete Creep': 'cards.ts creepSpot 6″',
  'Wrath of the Highlord': 'protoss.ts victim → bioFriends(g, u, 8)',
  'Empower Me': 'protoss.ts victim → bioFriends(g, u, 8)',
  Plague: 'need = 6 − BM (1→5+, 2→4+, 3→3+)',
}

interface Row {
  race: string
  id: string
  from: string
  rule: string
  missing: { n: number; ctx: string }[]
  found: number
  where: string[]
}
const rows: Row[] = []
const seen = new Set<string>()
const check = (race: string, a: RuleAbility, from: string) => {
  const key = `${race}|${a.id}|${a.rule.en}`
  if (seen.has(key)) return
  seen.add(key)
  const nums = numbersOf(a.rule.en)
  if (!nums.length) return
  const sl = slices(a.id)
  const own = sl.map((s) => s.text).join('\n')
  const code = own + '\n' + helpers(own)
  const missing = sl.length ? nums.filter((x) => !numIn(code, x.n)) : nums
  rows.push({ race, id: a.id, from, rule: a.rule.en, missing, found: nums.length - missing.length, where: sl.slice(0, 3).map((s) => s.where) })
}
for (const race of RACE_DATA) {
  for (const u of race.units) {
    if (!supported(u)) continue
    for (const a of u.abilities) if (a.kind === 'rule') check(race.id, a, u.id)
    for (const up of u.upgrades) if (up.ability.kind === 'rule') check(race.id, up.ability, `${u.id}+`)
  }
  for (const c of [...race.factionCards, ...race.tacticalCards]) for (const a of c.cardAbilities) check(race.id, a, `[${c.id}]`)
}

const bad = rows.filter((r) => r.missing.length && !CONFIRMED[r.id])
const ok = rows.filter((r) => r.missing.length && CONFIRMED[r.id])
const lines = ['# 카드 문장 숫자 대조', '', `숫자가 있는 능력 ${rows.length}개 중 코드 조각에서 못 찾은 숫자가 있는 능력 ${bad.length}개.`, '']
lines.push('| 종족 | 능력 | 카드 | 못 찾은 숫자 | 코드 위치 |', '|---|---|---|---|---|')
for (const r of bad) lines.push(`| ${r.race} | ${r.id} | ${r.from} | ${r.missing.map((m) => `\`${m.ctx}\``).join(', ')} | ${r.where.join(', ') || '(없음)'} |`)
lines.push('', '## 사람이 확인한 것', '', '| 능력 | 숫자가 있는 곳 |', '|---|---|')
for (const id of [...new Set(ok.map((r) => r.id))]) lines.push(`| ${id} | ${CONFIRMED[id]} |`)
const out = arg('out')
if (out) writeFileSync(out, lines.join('\n') + '\n')
else process.stdout.write(lines.join('\n') + '\n')
const json = arg('json')
if (json) writeFileSync(json, JSON.stringify(bad, null, 1))
process.stderr.write(`abilities with numbers ${rows.length}, missing numbers ${bad.length}\n`)

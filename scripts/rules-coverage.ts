/**
 * 규칙 대조표: 카드에 적힌 능력(유닛 능력·업그레이드·전술 카드 능력)마다
 *   - 엔진 코드(src/engine, 테스트 제외)에 그 능력 id가 문자열로 나오는지 (= 처리 코드가 있다)
 *   - 엔진 테스트(*.test.ts)에 나오는지
 *   - 자동 대전 판 기록(--games DIR)에서 실제로 쓰였는지
 * 를 표로 만든다. 이름만으로 보는 어림이라 '코드 있음'이 곧 '맞게 구현'은 아니다. 사람이 확인한 결과는 --confirmed JSON에 적는다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/rules-coverage.ts [--games DIR] [--out FILE.md]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RACE_DATA, supported } from '../src/simulator/races'
import type { RuleAbility } from '../src/types'

const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

const engineDir = 'src/engine'
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const files = readdirSync(engineDir).filter((f) => f.endsWith('.ts'))
const code = files.filter((f) => !f.endsWith('.test.ts')).map((f) => strip(readFileSync(join(engineDir, f), 'utf8'))).join('\n')
const tests = files.filter((f) => f.endsWith('.test.ts')).map((f) => readFileSync(join(engineDir, f), 'utf8')).join('\n')
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** 문자열로 나오거나, 처리기 표의 키(`Medpack: (g, u) =>`)로 나온다. 주석은 빼고 본다 */
const quoted = (src: string, id: string) =>
  src.includes(`'${id}'`) || src.includes(`"${id}"`) || src.includes(`\`${id}\``) || (/^[A-Za-z_$][\w$]*$/.test(id) && new RegExp(`^\\s*${esc(id)}\\s*:`, 'm').test(src))

// 자동 대전에서 쓴 능력: trace.abilities[].ability 또는 decisions의 ability 이름
const used = new Map<string, number>()
const gamesDir = arg('games')
if (gamesDir)
  for (const f of readdirSync(join(gamesDir, 'games'))) {
    const raw = readFileSync(join(gamesDir, 'games', f), 'utf8')
    for (const m of raw.matchAll(/"ability":"([^"]+)"/g)) used.set(m[1], (used.get(m[1]) ?? 0) + 1)
  }

/** 이름으로 찾지 않고 다른 방식으로 처리하는 능력 (확인한 것만) */
const GENERIC: Record<string, string> = {
  'Devastating Charge': 'IMPACT 문구를 읽어 처리 (attack.ts impactOf)',
  Squadron: '카드 수치 spd.cohesion 4″로 처리',
  'Battle Preparation': '로스터 규칙 (아미 구성)',
  'Zerg Creep': '로스터 규칙 (점막 카드 한 장)',
  '4 or more': 'Chain of Ascension 하위 항목 (cards.ts chainOfAscension)',
  '6 or more': 'Chain of Ascension 하위 항목 (cards.ts chainOfAscension)',
  'Ashes of the UED': '로스터 규칙. BM 지불은 종족 자원, 잠복은 원래 없는 유닛들',
}

interface Row {
  race: string
  id: string
  type: string
  from: string[]
  code: boolean
  test: boolean
  uses: number
}
const rows = new Map<string, Row>()
const add = (race: string, a: RuleAbility, from: string) => {
  const key = `${race}|${a.id}`
  const r = rows.get(key) ?? { race, id: a.id, type: a.type, from: [], code: quoted(code, a.id) || a.id in GENERIC, test: quoted(tests, a.id), uses: used.get(a.id) ?? 0 }
  if (!r.from.includes(from)) r.from.push(from)
  rows.set(key, r)
}
for (const race of RACE_DATA) {
  for (const u of race.units) {
    if (!supported(u)) continue
    for (const a of u.abilities) if (a.kind === 'rule') add(race.id, a, u.id)
    for (const up of u.upgrades) if (up.ability.kind === 'rule') add(race.id, up.ability, `${u.id}+`)
  }
  for (const c of [...race.factionCards, ...race.tacticalCards]) for (const a of c.cardAbilities) add(race.id, a, `[${c.id}]`)
}

const all = [...rows.values()].sort((a, b) => a.race.localeCompare(b.race) || Number(a.code) - Number(b.code) || a.id.localeCompare(b.id))
const lines: string[] = ['# 규칙 대조표 (능력별)', '']
const pct = (n: number, d: number) => `${d ? Math.round((100 * n) / d) : 0}%`
for (const race of RACE_DATA.map((r) => r.id)) {
  const rs = all.filter((r) => r.race === race)
  lines.push(`## ${race}: 코드 ${rs.filter((r) => r.code).length}/${rs.length} (${pct(rs.filter((r) => r.code).length, rs.length)}), 테스트 ${rs.filter((r) => r.test).length}${gamesDir ? `, 자동 대전 사용 ${rs.filter((r) => r.uses).length}` : ''}`, '')
  lines.push(`| 능력 | 종류 | 가진 카드 | 코드 | 테스트 |${gamesDir ? ' 사용 |' : ''} 비고 |`, `|---|---|---|---|---|${gamesDir ? '---|' : ''}---|`)
  for (const r of rs) lines.push(`| ${r.id} | ${r.type} | ${r.from.slice(0, 3).join(', ')}${r.from.length > 3 ? ' …' : ''} | ${r.code ? '✓' : '✗'} | ${r.test ? '✓' : ''} |${gamesDir ? ` ${r.uses || ''} |` : ''} ${GENERIC[r.id] ?? ''} |`)
  lines.push('')
}
const md = lines.join('\n')
const out = arg('out')
if (out) writeFileSync(out, md)
else process.stdout.write(md + '\n')
const miss = all.filter((r) => !r.code)
process.stderr.write(`abilities ${all.length}, no engine code ${miss.length}, tested ${all.filter((r) => r.test).length}\n`)

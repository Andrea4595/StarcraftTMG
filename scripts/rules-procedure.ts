/**
 * 규칙서 절차표: 기본 규칙서 3~8장 절마다 엔진 테스트 이름(it/describe 문자열)에 그 절 번호가 몇 번 나오는지 센다.
 * 테스트 이름에 절 번호를 적는 것이 약속이다 (예: it('8.7.5: …')). FAQ 번호(attack-5 등)도 함께 센다.
 *
 *   npx tsx scripts/rules-procedure.ts [--out FILE.md]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const arg = (k: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

const dirs = ['src/engine', 'src/autobattle']
const names: { file: string; name: string }[] = []
for (const d of dirs)
  for (const f of readdirSync(d).filter((x) => x.endsWith('.test.ts'))) {
    const src = readFileSync(join(d, f), 'utf8')
    for (const m of src.matchAll(/\b(?:it|describe)\(\s*(['"`])([\s\S]*?)\1\s*,/g)) names.push({ file: f, name: m[2] })
  }

interface Section {
  key: string
  num: string
  title: string
}
const book = JSON.parse(readFileSync('src/data/rulebook/en.json', 'utf8')) as { sections: Section[] }
const sections = book.sections.filter((s) => /^[345678](\.|$)/.test(s.key) && /^\d/.test(s.key))
const hit = (num: string) => names.filter((n) => new RegExp(`(^|[^\\d.])${num.replace(/\./g, '\\.')}(?![\\d]|\\.\\d)`).test(n.name))

const rows = sections.map((s) => ({ s, tests: hit(s.key) }))
const faq = JSON.parse(JSON.stringify(readFileSync('src/data/faq.ts', 'utf8').match(/id: '([a-z]+-\d+)'/g) ?? [])) as string[]
const faqIds = faq.map((x) => x.slice(5, -1))
const faqRows = faqIds.map((id) => ({ id, tests: names.filter((n) => new RegExp(`(^|[^\\w-])${id}(?!\\d)`).test(n.name)) }))
/** 엔진이 다룰 행동이 아닌 FAQ (낱말 정의·실물 카드·흐름 구조) 또는 일부러 단순화한 것: 표에 까닭을 적는다 */
/** 엔진이 다룰 일이 없는 절 */
const SECTION_NA: Record<string, string> = {
  '3.3': '다시 굴림을 주는 카드가 없다 (굴림 대결 동점은 3.2)',
  '3.8': '디지털 주사위라 기운 주사위가 없다',
}
const NOT_ENGINE: Record<string, string> = {
  'battlefield-3': '실물 카드 선정 (앱 드래프트 화면, 엔진 밖)',
  'battlefield-4': '지형 배치 정의 (지형 생성기가 벽을 조각으로 만든다)',
  'abilities-18': '낱말 정의 (선택 = 대상 지정)',
  'deployment-8': '낱말 정의 (전개 대상 = 전개 행동)',
  'attack-6': '흐름 구조 (무기 묶음마다 대상 선언·처리)',
  'attack-7': '순서 자유 (전이 수정치 없음은 templates-4)',
  'movement-8': '단순화: 베이스가 지붕 밖으로 나가지 않게만 놓는다 (불안정한 배치 없음)',
  'keywords-9': '단순화: 근접 공격을 여러 유닛에 나누지 않는다 (나눈 묶음의 키워드 배분 없음)',
}

const lines: string[] = []
lines.push('# 규칙서 절차표 (3~8장)', '')
const done = rows.filter((r) => r.tests.length).length
const na = rows.filter((r) => !r.tests.length && SECTION_NA[r.s.key]).length
lines.push(`테스트 이름에 절 번호가 있는 절: ${done}/${rows.length} (엔진 밖 ${na}). FAQ 문답: ${faqRows.filter((r) => r.tests.length).length}/${faqRows.length} (엔진 밖 ${Object.keys(NOT_ENGINE).length}).`, '')
lines.push('| 절 | 제목 | 테스트 | 예 |', '| --- | --- | ---: | --- |')
for (const r of rows) lines.push(`| ${r.s.key} | ${r.s.title} | ${r.tests.length || (SECTION_NA[r.s.key] ? '해당 없음' : '—')} | ${r.tests.length ? r.tests.slice(0, 2).map((t) => `${t.file}: ${t.name.slice(0, 50)}`).join('<br>') : (SECTION_NA[r.s.key] ?? '')} |`)
lines.push('', '## FAQ', '', '| FAQ | 테스트 | 예 |', '| --- | ---: | --- |')
for (const r of faqRows) lines.push(`| ${r.id} | ${r.tests.length || (NOT_ENGINE[r.id] ? '해당 없음' : '—')} | ${r.tests.length ? r.tests.slice(0, 1).map((t) => `${t.file}: ${t.name.slice(0, 60)}`).join('') : (NOT_ENGINE[r.id] ?? '')} |`)
const out = lines.join('\n') + '\n'
const file = arg('out')
if (file) writeFileSync(file, out)
else process.stdout.write(out)
console.error(`sections ${done}/${rows.length} (+${na} n/a), faq ${faqRows.filter((r) => r.tests.length).length}/${faqRows.length} (+${Object.keys(NOT_ENGINE).length} not engine)`)
console.error('faq missing:', faqRows.filter((r) => !r.tests.length && !NOT_ENGINE[r.id]).map((r) => r.id).join(' '))

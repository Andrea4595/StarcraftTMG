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

const lines: string[] = []
lines.push('# 규칙서 절차표 (3~8장)', '')
const done = rows.filter((r) => r.tests.length).length
lines.push(`테스트 이름에 절 번호가 있는 절: ${done}/${rows.length}. FAQ 문답: ${faqRows.filter((r) => r.tests.length).length}/${faqRows.length}.`, '')
lines.push('| 절 | 제목 | 테스트 | 예 |', '| --- | --- | ---: | --- |')
for (const r of rows) lines.push(`| ${r.s.key} | ${r.s.title} | ${r.tests.length || '—'} | ${r.tests.slice(0, 2).map((t) => `${t.file}: ${t.name.slice(0, 50)}`).join('<br>')} |`)
lines.push('', '## FAQ', '', '| FAQ | 테스트 | 예 |', '| --- | ---: | --- |')
for (const r of faqRows) lines.push(`| ${r.id} | ${r.tests.length || '—'} | ${r.tests.slice(0, 1).map((t) => `${t.file}: ${t.name.slice(0, 60)}`).join('')} |`)
const out = lines.join('\n') + '\n'
const file = arg('out')
if (file) writeFileSync(file, out)
else process.stdout.write(out)
console.error(`sections ${done}/${rows.length}, faq ${faqRows.filter((r) => r.tests.length).length}/${faqRows.length}`)

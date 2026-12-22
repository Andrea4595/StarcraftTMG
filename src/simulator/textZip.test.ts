import { describe, expect, it } from 'vitest'
import { gunzipText, gzipText } from './textZip'

describe('textZip', () => {
  it('눌렀다 풀면 같은 글 (한글·긴 글 포함), 반복이 많은 JSON은 훨씬 작아진다', async () => {
    const text = JSON.stringify(Array.from({ length: 3000 }, (_, i) => ({ i, ko: '불곰 → 불멸자 사격: 피해 6', x: i * 0.25 })))
    const z = await gzipText(text)
    expect(await gunzipText(z)).toBe(text)
    expect(z.length).toBeLessThan(text.length / 4)
    expect(await gunzipText(await gzipText(''))).toBe('')
  })
})

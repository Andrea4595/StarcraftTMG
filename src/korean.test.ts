import { describe, expect, it } from 'vitest'
import { josa } from './korean'

describe('josa', () => {
  it('받침에 따라 조사를 고른다', () => {
    expect(josa('저글링', '이/가')).toBe('저글링이')
    expect(josa('바퀴', '이/가')).toBe('바퀴가')
    expect(josa('해병', '은/는')).toBe('해병은')
    expect(josa('불곰', '을/를')).toBe('불곰을')
    expect(josa('테란', '이/가')).toBe('테란이')
    expect(josa('저그', '이/가')).toBe('저그가')
  })
  it('으로/로는 ㄹ 받침이면 로', () => {
    expect(josa('그물', '으로/로')).toBe('그물로')
    expect(josa('방패', '으로/로')).toBe('방패로')
    expect(josa('갑옷', '으로/로')).toBe('갑옷으로')
  })
  it('숫자는 읽는 소리로', () => {
    expect(josa('1', '이/가')).toBe('1이')
    expect(josa('2', '이/가')).toBe('2가')
    expect(josa('3', '으로/로')).toBe('3으로')
    expect(josa('1', '으로/로')).toBe('1로')
    expect(josa('5', '은/는')).toBe('5는')
  })
})

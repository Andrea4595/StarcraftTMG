import { describe, expect, test } from 'vitest'
import { decodeSharedRoster } from './rosterShare'
import { RACE_DATA } from '../simulator/races'

describe('decodeSharedRoster', () => {
  test('압축 데이터가 우연히 j로 시작해도 연다', async () => {
    // 실제로 "공유 링크가 올바르지 않다"가 뜬 링크 (deflate 결과의 base64가 'j'로 시작)
    const encoded =
      'jY6xSgNBFEV_ZXhVhCfsrqmmS4zBwiiYdMsUL5vnZkkyI5PZhUWENHb5AEEjlhYWBlL4Tcn6D7KbCAZT2J57uffcQQbSR9AgoXh6Kxarzee8Lr4e5puXmagVi8fN-2q9moni9Xm9_DgCBAsSHFtLGhBuQMKlyUicmoytE1e3U0CYgAw8z0NwIENoRDTgSQ4IbYqcsbmo9Tgaigvql3tnOk40s010LJqUHyRNspai0fRAqBBSkGEIXeobRzGLljWaAT0MFf6RUxhCh2xSNnwMfQywrnaQ0gFbwABDD30MKtxNOGbRIz2qFj30K3xNGesdCfCkYo3UmeNeai27n_dtrQwrj65jGruh6JjBTrCMzs3YiBZHJt-T3iv_Q9v_rd1OLPfJbalS6v4b'
    const r = await decodeSharedRoster(encoded, RACE_DATA)
    expect(r.name).toBe('웨이브4 테란 (의무관 제거)')
    expect(r.units).toHaveLength(11)
  })

  test('압축 안 한 j 링크도 연다', async () => {
    const json = JSON.stringify({ v: 1, n: '테스트', r: 'terran', f: null, m: 1000, t: [], u: [['Marine', 0, []]] })
    const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const r = await decodeSharedRoster(`j${b64}`, RACE_DATA)
    expect(r.name).toBe('테스트')
    expect(r.units).toHaveLength(1)
  })
})

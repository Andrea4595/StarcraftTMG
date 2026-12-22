import { useEffect, useState } from 'react'
import { readLocalPref, writeLocalPref } from './roster/localPrefs'

/**
 * 화면 테마 설정. 'system'은 기기 설정(prefers-color-scheme)을 따른다.
 * 고른 값은 이 기기에만 기억하고(동기화 안 함), 로스터 앱과 시뮬레이터(/engine)가 같은 값을 쓴다.
 * CSS는 postcss-dark-theme-class가 prefers-color-scheme 블록을 html.is-dark / html.is-light 로도 복사해 둔다.
 * 첫 그림 전 적용은 index.html · engine/index.html 머리의 짧은 스크립트가 한다.
 */
export type ThemePref = 'system' | 'light' | 'dark'

export const THEME_STORAGE_KEY = 'tmg-theme'
const EVENT = 'tmg-theme-change'

export function readThemePref(): ThemePref {
  const v = readLocalPref(THEME_STORAGE_KEY)
  return v === 'light' || v === 'dark' ? v : 'system'
}

export function applyTheme(pref: ThemePref): void {
  const cl = document.documentElement.classList
  cl.toggle('is-dark', pref === 'dark')
  cl.toggle('is-light', pref === 'light')
}

export function setThemePref(pref: ThemePref): void {
  writeLocalPref(THEME_STORAGE_KEY, pref === 'system' ? null : pref)
  applyTheme(pref)
  window.dispatchEvent(new Event(EVENT))
}

/** 지금 고른 테마. 다른 탭(예: 시뮬레이터)에서 바꿔도 따라간다 */
export function useThemePref(): ThemePref {
  const [pref, setPref] = useState(readThemePref)
  useEffect(() => {
    const sync = () => {
      const p = readThemePref()
      applyTheme(p)
      setPref(p)
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === THEME_STORAGE_KEY) sync()
    }
    window.addEventListener(EVENT, sync)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(EVENT, sync)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  return pref
}

/** 다른 탭에서 바꾼 테마를 화면에 곧바로 반영한다(설정 버튼이 없는 화면용) */
export function followThemeChanges(): void {
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key === THEME_STORAGE_KEY) applyTheme(readThemePref())
  })
}

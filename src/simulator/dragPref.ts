import { useEffect, useState } from 'react'
import { readLocalPref, writeLocalPref } from '../roster/localPrefs'

/**
 * 시뮬레이터: 모형을 눌러 끌어 옮기기 (커뮤니티 요청 2026-12-24). 기본은 켬, 설정 메뉴에서 끌 수 있다.
 * 이 기기에만 기억한다 (끄면 'off')
 */
const KEY = 'tmg-sim-drag'
const EVENT = 'tmg-sim-drag-change'

export const readDragPref = (): boolean => readLocalPref(KEY) !== 'off'

export function setDragPref(on: boolean): void {
  writeLocalPref(KEY, on ? null : 'off')
  window.dispatchEvent(new Event(EVENT))
}

export function useDragPref(): boolean {
  const [on, setOn] = useState(readDragPref)
  useEffect(() => {
    const sync = () => setOn(readDragPref())
    window.addEventListener(EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])
  return on
}

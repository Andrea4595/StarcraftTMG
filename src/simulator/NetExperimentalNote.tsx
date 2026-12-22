import { useT } from '../LangContext'

/** 멀티 대전 시작 화면 안내: 실험 중인 시뮬레이터 안에서도 더 실험적인 기능이다 (사용자 2026-12-22) */
export function NetExperimentalNote() {
  const t = useT()
  return (
    <p className="sim-exp-note">
      🧪{' '}
      {t(
        '멀티 대전은 실험 중인 시뮬레이터 안에서도 더 실험적인 기능이에요. 연결이 끊기거나 판이 어긋날 수 있어요.',
        'Multiplayer is even more experimental than the rest of this experimental simulator. Connections may drop or games may go out of sync.',
      )}
    </p>
  )
}

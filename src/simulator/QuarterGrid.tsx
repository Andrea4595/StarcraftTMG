import { useLocalize, useT } from '../LangContext'
import type { Quarter } from '../engine/missions'
import type { Side } from '../engine/types'

/**
 * 분할 정복: 4분면마다 양쪽 인구수 합과 앞선 쪽 (전장과 같은 배치 2×2).
 * 아래에 4분면별로 센 유닛 (마커 점령 +1 표시)과, 선에 걸쳐 어디에도 안 센 유닛.
 */
export function QuarterGrid({ quarters, sideName, flip = false, straddle = [] }: { quarters: Quarter[]; sideName: (s: Side) => string; flip?: boolean; straddle?: string[] }) {
  const t = useT()
  const localize = useLocalize()
  // 화면을 뒤집어 보면 (적색 쪽) 4분면도 뒤집어 놓는다
  const order = flip ? [3, 2, 1, 0] : [0, 1, 2, 3]
  return (
    <div className="sim-quarters">
      <div className="sim-quarter-grid">
        {order.map((i) => {
          const q = quarters[i]
          return (
            <div key={i} className={`sim-quarter ${q.lead ? `sim-quarter-${q.lead}` : 'is-tie'}`}>
              <div className="sim-quarter-name">{localize(q.name)}</div>
              <div className="sim-quarter-score">
                <span className="sim-side-A">{q.total.A}</span>
                <span className="sim-quarter-sep">:</span>
                <span className="sim-side-B">{q.total.B}</span>
              </div>
              <div className="sim-quarter-lead">{q.lead ? t(`${sideName(q.lead)} +1`, `${sideName(q.lead)} +1`) : q.total.A ? t('동점 · 없음', 'Tie · none') : t('아무도 없음', 'Empty')}</div>
              {q.units.length > 0 && (
                <ul>
                  {q.units.map((u) => (
                    <li key={u.unit.uid}>
                      <span className={`sim-side-dot sim-side-${u.unit.side}`} />
                      <span className="sim-quarter-unit">{localize(u.unit.card.name)}</span>
                      <b>
                        {u.supply}
                        {u.marker !== null && <em title={t(`마커 ${u.marker} 점령`, `Controls Marker ${u.marker}`)}>{t(`+1 (마커 ${u.marker})`, `+1 (M${u.marker})`)}</em>}
                      </b>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>
      {straddle.length > 0 && (
        <p className="sim-note">{t(`선에 걸쳐 어느 4분면에도 안 센 유닛: ${straddle.join(', ')}`, `On a dividing line, not counted: ${straddle.join(', ')}`)}</p>
      )}
    </div>
  )
}

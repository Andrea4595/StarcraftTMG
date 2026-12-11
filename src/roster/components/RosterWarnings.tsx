import type { RaceData, Roster } from '../../types'
import { useLocalize, useT } from '../../LangContext'
import { RuleRefButton } from '../../components/RuleRefButton'
import { rosterViolations } from '../rosterValidation'
import '../rosterWarnings.css'

/**
 * 로스터가 병력 편성 규칙을 어기면 로스터 화면 맨 위에 한 상자로 모아 보여준다. 항목마다 근거가 되는
 * 규칙서 번호가 있으면 눌러서 그 항목을 열 수 있다. 위반이 없으면 아무것도 그리지 않는다.
 */
export function RosterWarnings({ race, roster }: { race: RaceData; roster: Roster }) {
  const localize = useLocalize()
  const t = useT()
  const violations = rosterViolations(race, roster)
  if (violations.length === 0) return null

  return (
    <div className="roster-warnings" role="alert">
      <div className="roster-warnings-title">
        <span className="roster-warnings-icon" aria-hidden="true">!</span>
        {t('편성 규칙 위반', 'Army building rules broken')} ({violations.length})
      </div>
      <ul className="roster-warnings-list">
        {violations.map((v) => (
          <li key={v.id} className="roster-warnings-item">
            <span className="roster-warnings-label">{localize(v.label)}</span>
            {v.detail && <span className="roster-warnings-detail">{localize(v.detail)}</span>}
            {v.ref && (
              <span className="roster-warnings-ref">
                <RuleRefButton num={v.ref}>{t(`${v.ref} 항목`, `Part ${v.ref}`)}</RuleRefButton>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

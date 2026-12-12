import type { Roster } from '../../types'
import { useLocalize, useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import type { CardChange, CardChangeKind, StampedCard } from '../cardChanges'
import '../cardChanges.css'

/** 바뀐 카드에 붙는 작은 '변경' 표시. 카드 내용 변경 알림을 확인하면 사라진다 */
export function CardChangedBadge({ long = false }: { long?: boolean }) {
  const t = useT()
  return <span className="card-changed-badge">{long ? t('카드 변경', 'Cards changed') : t('변경', 'Changed')}</span>
}

/**
 * 앱 업데이트로 이 로스터에 든 카드의 내용(비용, 특성치, 능력 문구 등)이 바뀌었으면 로스터 화면 위쪽에 한 상자로
 * 알린다. 카드 이름을 누르면 그 카드를 열고, '확인'을 누르면 지금 내용을 기준으로 삼아 알림이 사라진다.
 */
export function RosterCardChanges({
  roster,
  changes,
  onOpen,
}: {
  roster: Roster
  changes: CardChange[]
  onOpen: (target: StampedCard) => void
}) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()
  if (changes.length === 0) return null

  const kindLabel = (kind: CardChangeKind, unit: boolean): string => {
    switch (kind) {
      case 'cost':
        return unit ? t('광물', 'Minerals') : t('가스', 'Gas')
      case 'stat':
        return unit ? t('특성치', 'Stats') : t('편성 슬롯·자원', 'Slots/Resource')
      case 'ability':
        return unit ? t('능력·무기', 'Abilities/Weapons') : t('능력', 'Abilities')
      case 'upgrade':
        return t('업그레이드', 'Upgrades')
    }
  }

  return (
    <div className="roster-card-changes" role="status">
      <div className="roster-card-changes-head">
        <span className="roster-card-changes-icon" aria-hidden="true">i</span>
        <span className="roster-card-changes-title">
          {t('카드 내용 변경', 'Card updates')} ({changes.length})
        </span>
        <button type="button" className="roster-card-changes-ok" onClick={() => store.acknowledgeCardChanges(roster.id)}>
          {t('확인', 'Got it')}
        </button>
      </div>
      <p className="roster-card-changes-note">
        {t(
          '앱 업데이트(FAQ·정오표 반영)로 이 로스터의 카드 내용이 바뀌었습니다. 카드를 눌러 확인하세요.',
          'An app update (FAQ/errata) changed cards in this roster. Tap a card to review it.',
        )}
      </p>
      <ul className="roster-card-changes-list">
        {changes.map((c) => {
          const unit = c.target.kind === 'unit'
          return (
            <li key={c.target.card.id} className="roster-card-changes-item">
              <button type="button" className="roster-card-changes-name" onClick={() => onOpen(c.target)}>
                {localize(c.target.card.name)}
              </button>
              <span className="roster-card-changes-what">
                {c.kinds.map((k) => (
                  <span key={k} className="roster-card-changes-kind">
                    {kindLabel(k, unit)}
                    {k === 'cost' && c.cost && (
                      <span className="roster-card-changes-cost">
                        {' '}
                        {c.cost.from || '-'} → {c.cost.to || '-'}
                      </span>
                    )}
                  </span>
                ))}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

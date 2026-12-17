import { useEffect } from 'react'
import type { Roster } from '../../types'
import { showTopToast } from '../../components/TopToast'
import { useLocalize, useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import type { CardChange, CardChangeKind, StampedCard } from '../cardChanges'
import '../cardChanges.css'

/** 바뀐 카드에 붙는 작은 '업데이트' 표시. 카드 내용 변경 알림을 확인하면 사라진다 */
export function CardChangedBadge() {
  const t = useT()
  return <span className="card-changed-badge">{t('업데이트', 'Updated')}</span>
}

/** 이번 실행에서 이미 알린 (로스터, 바뀐 내용) 묶음. 같은 내용은 앱을 다시 열 때까지 한 번만 알린다 */
const announced = new Set<string>()

/**
 * 앱 업데이트로 이 로스터에 든 카드의 내용(비용, 특성치, 능력 문구 등)이 바뀌었으면 로스터를 열 때 화면 위쪽 알림으로
 * 한 번 알린다. 카드 이름을 누르면 그 카드를 열고, '확인'을 누르면 지금 내용을 기준으로 삼아 카드의 '업데이트' 표시도
 * 사라진다. 확인하지 않고 닫으면 표시는 남고, 앱을 다시 열 때 또 알린다. 화면에 자리를 차지하지 않으므로 아무것도 그리지 않는다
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
  const signature = changes.map((c) => `${c.target.card.id}:${c.kinds.join('+')}`).join(',')

  useEffect(() => {
    const id = `${roster.id}|${signature}`
    if (changes.length === 0 || announced.has(id)) return
    announced.add(id)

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
    const what = (c: CardChange) =>
      c.kinds
        .map((k) => kindLabel(k, c.target.kind === 'unit') + (k === 'cost' && c.cost ? ` ${c.cost.from || '-'}→${c.cost.to || '-'}` : ''))
        .join(', ')

    showTopToast({
      key: 'card-changes',
      ms: 10000,
      lines: [
        t(
          `앱 업데이트로 이 로스터의 카드 ${changes.length}장 내용이 바뀌었어요.`,
          `An app update changed ${changes.length} card${changes.length > 1 ? 's' : ''} in this roster.`,
        ),
        <span key="cards">
          {changes.map((c, i) => (
            <span key={c.target.card.id}>
              {i > 0 && ' · '}
              <button type="button" className="rule-ref-btn" onClick={() => onOpen(c.target)}>
                {localize(c.target.card.name)}
              </button>{' '}
              ({what(c)})
            </span>
          ))}
        </span>,
      ],
      action: { label: t('확인', 'Got it'), onClick: () => store.acknowledgeCardChanges(roster.id) },
    })
    // 로스터나 바뀐 내용이 달라질 때만 다시 본다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roster.id, signature])

  return null
}

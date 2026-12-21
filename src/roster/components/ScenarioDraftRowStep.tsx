import { useT } from '../../LangContext'
import type { EngagementScale } from '../../data/scenario'
import type { ScenarioDetail, ScenarioKind } from './ScenarioCardsSection'
import { ScenarioIcon } from './scenarioIcons'
import { ScenarioGlance } from './ScenarioViews'
import { clickDraftCard, isRemoving, keyOf, type DraftRow, type Owner } from '../scenarioDraft'

/**
 * 게임 준비의 임무 드래프트 또는 전장 드래프트 한 단계.
 * 선정권이 없는 쪽이 4장 중 2장을 빼고, 선정권을 가진 쪽이 남은 2장 중 1장을 고른다 (기본 규칙서 9.2).
 */
export function ScenarioDraftRowStep({
  kind,
  control,
  row,
  onChange,
  myIds,
  opIds,
  scale,
  who,
  nameOf,
  onShowDetail,
  locked = false,
  noRedo = false,
}: {
  kind: ScenarioKind
  /** 이 드래프트의 선정권을 가진 쪽 */
  control: Owner
  row: DraftRow
  onChange: (row: DraftRow) => void
  myIds: string[]
  opIds: string[]
  scale: EngagementScale
  who: (o: Owner) => string
  nameOf: (id: string) => string
  onShowDetail: (detail: ScenarioDetail) => void
  /** 이 기기 사람의 차례가 아니다 (친구와 대전): 빼기·고르기 버튼을 막는다 */
  locked?: boolean
  /** '빼기부터 다시'를 숨긴다 (친구와 대전: 뺀 것은 상대 기기에도 이미 정해졌다) */
  noRedo?: boolean
}) {
  const t = useT()
  const remover: Owner = control === 'me' ? 'op' : 'me'
  const entries: { key: string; owner: Owner; id: string }[] = [
    ...myIds.map((id) => ({ key: keyOf('me', id), owner: 'me' as Owner, id })),
    ...opIds.map((id) => ({ key: keyOf('op', id), owner: 'op' as Owner, id })),
  ]
  const removing = isRemoving(row)
  const kindLabel = kind === 'mission' ? t('임무 카드', 'Mission Card') : t('전장 카드', 'Deployment Card')
  return (
    <>
      <div className="scenario-draft-instruction">
        {removing
          ? t(
              `${who(remover)}: ${kindLabel} 2장을 빼세요 (${row.removed.length}/2)`,
              `${who(remover)}: remove 2 ${kindLabel}s (${row.removed.length}/2)`,
            )
          : t(`${who(control)}: 남은 2장 중 1장을 고르세요`, `${who(control)}: choose 1 of the remaining 2`)}
      </div>
      <div className="scenario-draft-sub">
        {t(
          `${who(control)}에게 ${kind === 'mission' ? '임무' : '전장'} 선정권이 있습니다. 카드 이름을 누르면 내용을 볼 수 있어요.`,
          `${who(control)} ${control === 'me' ? 'have' : 'has'} ${kind === 'mission' ? 'Mission' : 'Deployment'} Draft control. Tap a card name to read it.`,
        )}
      </div>
      <ul className="scenario-draft-list">
        {entries.map((e) => {
          const isRemoved = row.removed.includes(e.key)
          const isPicked = row.picked === e.key
          const selectable = removing ? true : !isRemoved
          return (
            <li
              key={e.key}
              className={`scenario-draft-item ${isRemoved ? 'scenario-draft-item-removed' : ''} ${isPicked ? 'scenario-draft-item-picked' : ''}`}
            >
              <span className={`scenario-owner-tag scenario-owner-tag-${e.owner}`}>{who(e.owner)}</span>
              {kind === 'battlefield' && <ScenarioGlance kind={kind} id={e.id} scale={scale} />}
              <span className="scenario-draft-main">
                <button type="button" className="scenario-draft-name" onClick={() => onShowDetail({ kind, id: e.id })}>
                  <ScenarioIcon kind={kind} id={e.id} scale={scale} />
                  {nameOf(e.id)}
                </button>
                {kind === 'mission' && <ScenarioGlance kind={kind} id={e.id} scale={scale} />}
              </span>
              <button
                type="button"
                className={`btn scenario-draft-action ${isPicked ? 'scenario-draft-action-picked' : ''}`}
                disabled={!selectable || locked}
                onClick={() => onChange(clickDraftCard(row, e.key))}
              >
                {removing
                  ? isRemoved
                    ? t('되돌리기', 'Undo')
                    : t('빼기', 'Remove')
                  : isPicked
                    ? t('선택됨', 'Chosen')
                    : t('고르기', 'Choose')}
              </button>
            </li>
          )
        })}
      </ul>
      {!removing && !noRedo && (
        <button type="button" className="btn scenario-draft-undo" onClick={() => onChange({ removed: [], picked: null })}>
          {t('빼기부터 다시', 'Redo removals')}
        </button>
      )}
    </>
  )
}

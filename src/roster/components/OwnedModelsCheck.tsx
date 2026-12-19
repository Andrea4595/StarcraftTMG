import { useState } from 'react'
import type { RaceData, Roster } from '../../types'
import { useLocalize, useT } from '../../LangContext'
import { raceNameLabel } from '../../components/card/gameTerms'
import {
  raceHasOwnedCounts,
  raceModelKinds,
  rosterModelNeeds,
  rosterModelShortages,
} from '../ownedModels'
import { useOwnedModels } from '../ownedModelsStore'
import { Modal } from '../../components/Modal'
import { Stepper } from '../../components/Stepper'
import { ownedModelsText } from '../ownedModelsText'
import { terran } from '../../data/terran'
import { zerg } from '../../data/zerg'
import { protoss } from '../../data/protoss'
import '../ownedModels.css'

const RACES: RaceData[] = [terran, zerg, protoss]

function downloadText(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * 유닛 목록 제목 옆의 '보유 모형' 버튼. 보유 모형을 적은 종족이면 이 로스터를 가진 모형으로 짤 수 있는지를
 * 버튼 모양으로 알려 준다(충분 / N종 부족). 누르면 보유 모형 수를 적는 창이 열린다
 */
export function OwnedModelsCheck({ race, roster }: { race: RaceData; roster: Roster }) {
  const t = useT()
  const { counts } = useOwnedModels()
  const [open, setOpen] = useState(false)
  const tracked = raceHasOwnedCounts(race, counts)
  const shortages = tracked ? rosterModelShortages(race, roster, counts) : []
  const state = !tracked ? 'none' : shortages.length > 0 ? 'short' : 'ok'

  return (
    <>
      <button
        type="button"
        className={`btn owned-models-btn owned-models-btn-${state}`}
        onClick={() => setOpen(true)}
        title={t('보유 모형', 'Owned models')}
      >
        <span className="owned-models-btn-icon" aria-hidden="true">
          {state === 'ok' ? '✓' : state === 'short' ? '!' : ''}
        </span>
        {state === 'short'
          ? t(`모형 ${shortages.length}종 부족`, `${shortages.length} model${shortages.length > 1 ? 's' : ''} short`)
          : state === 'ok'
            ? t('보유 모형 충분', 'Models OK')
            : t('보유 모형', 'Owned models')}
      </button>
      {open && <OwnedModelsModal race={race} roster={roster} onClose={() => setOpen(false)} />}
    </>
  )
}

function OwnedModelsModal({ race, roster, onClose }: { race: RaceData; roster: Roster; onClose: () => void }) {
  const t = useT()
  const localize = useLocalize()
  const { counts, setCount } = useOwnedModels()
  const kinds = raceModelKinds(race)
  const needs = rosterModelNeeds(race, roster)
  const tracked = raceHasOwnedCounts(race, counts)
  const shortages = tracked ? rosterModelShortages(race, roster, counts) : []
  const raceLabel = t(raceNameLabel(race.name, 'ko'), race.name)

  /** 모든 종족의 보유 모형 목록을 텍스트 파일로 내려받는다 */
  const download = () => {
    const date = new Date().toISOString().slice(0, 10)
    const text = ownedModelsText(RACES, counts, {
      title: t(`보유 모형 (${date})`, `Owned models (${date})`),
      race: (r) => t(raceNameLabel(r.name, 'ko'), r.name),
      kind: (k) => localize(k.name),
    })
    downloadText(`owned-models-${date}.txt`, text)
  }

  /** 아직 아무것도 적지 않은 종족에서, 이 로스터에 필요한 수만큼 한 번에 채워 시작한다 */
  const fillFromRoster = () => {
    for (const kind of kinds) {
      const need = needs.get(kind.id) ?? 0
      if (need > (counts[kind.id] ?? 0)) setCount(kind.id, need)
    }
  }

  const summary = !tracked ? (
    <div className="owned-models-summary owned-models-summary-none">
      <p>
        {t(
          `가진 ${raceLabel} 모형 수를 적으면, 이 로스터를 가진 모형만으로 짤 수 있는지 알려 드려요.`,
          `Enter how many ${race.name} models you own to see whether you can build this roster with them.`,
        )}
      </p>
      {needs.size > 0 && (
        <button type="button" className="btn" onClick={fillFromRoster}>
          {t('이 로스터에 필요한 수로 채우기', 'Fill with what this roster needs')}
        </button>
      )}
    </div>
  ) : shortages.length > 0 ? (
    <div className="owned-models-summary owned-models-summary-short">
      <div className="owned-models-summary-title">
        {t('가진 모형으로는 이 로스터를 짤 수 없어요', 'You need more models for this roster')}
      </div>
      <ul className="owned-models-summary-list">
        {shortages.map((s) => (
          <li key={s.kind.id}>
            {localize(s.kind.name)}{' '}
            <b>{t(`${s.need - s.owned}개 부족`, `${s.need - s.owned} short`)}</b>{' '}
            <span className="owned-models-dim">({t(`필요 ${s.need} · 보유 ${s.owned}`, `need ${s.need} · own ${s.owned}`)})</span>
          </li>
        ))}
      </ul>
    </div>
  ) : (
    <div className="owned-models-summary owned-models-summary-ok">
      {t('가진 모형으로 이 로스터를 짤 수 있어요.', 'You can build this roster with the models you own.')}
    </div>
  )

  return (
    <Modal
      title={t(`보유 모형 (${raceLabel})`, `Owned Models (${race.name})`)}
      onClose={onClose}
      className="modal-panel-narrow"
      subHeader={summary}
    >
      <ul className="owned-models-list">
        {kinds.map((kind) => {
          const owned = counts[kind.id] ?? 0
          const need = needs.get(kind.id) ?? 0
          const short = tracked && need > owned
          const name = localize(kind.name)
          // 기본 유닛이 이 종족에 없어 카드 이름을 그대로 쓴 모형(저그의 감염된 골리앗 등)은 그 카드를 다시 적지 않는다
          const variants = kind.units.filter((u) => u.id !== kind.id && localize(u.name) !== name)
          return (
            <li key={kind.id} className={`owned-models-row ${short ? 'owned-models-row-short' : ''}`}>
              <div className="owned-models-name">
                <span className="owned-models-name-main">{name}</span>
                {variants.length > 0 && (
                  <span className="owned-models-variants">
                    {variants.map((u) => localize(u.name).replace(/\s*\([^()]*\)\s*$/, '')).join(', ')}
                  </span>
                )}
              </div>
              {need > 0 && (
                <span className="owned-models-need" title={t('이 로스터에 필요한 수', 'Needed by this roster')}>
                  {t(`필요 ${need}`, `Need ${need}`)}
                </span>
              )}
              <Stepper
                value={owned}
                onChange={(n) => setCount(kind.id, n)}
                label={t(`가진 ${name} 모형 수`, `${name} models owned`)}
                max={999}
                editable
                empty={!(tracked || kind.id in counts)}
              />
            </li>
          )
        })}
      </ul>
      <p className="owned-models-note">
        {t(
          '이름 뒤 괄호에 기본 유닛이 적힌 카드는 그 유닛 모형으로 셉니다. 보유 수는 모든 로스터가 함께 씁니다.',
          'Cards with a base unit in brackets count as that unit’s models. Counts are shared by all rosters.',
        )}
      </p>
      <div className="owned-models-link-row">
        <button type="button" className="btn" onClick={download} disabled={Object.keys(counts).length === 0}>
          {t('📄 텍스트로 내려받기', '📄 Download as text')}
        </button>
      </div>
    </Modal>
  )
}

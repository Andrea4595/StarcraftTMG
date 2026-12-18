import { useMemo, useState } from 'react'
import type { RaceData, Roster } from '../../types'
import { Modal } from '../../components/Modal'
import { buildTmg1Seed, type Tmg1Note } from '../tmg1Seed'
import { useLocalize, useT } from '../../LangContext'
import './tmg1Seed.css'

/**
 * 다른 로스터 빌더(scarmybuilder.kr)의 '시드 가져오기'에 붙여 넣을 TMG1 시드를 보여주는 모달.
 * 그쪽에 없는 유닛/카드처럼 그대로 옮길 수 없는 항목은 아래에 목록으로 알려준다.
 */
export function Tmg1SeedModal({ race, roster, onClose }: { race: RaceData; roster: Roster; onClose: () => void }) {
  const t = useT()
  const loc = useLocalize()
  const result = useMemo(() => buildTmg1Seed(race, roster), [race, roster])
  const [copied, setCopied] = useState(false)

  const copy = async (seed: string) => {
    try {
      await navigator.clipboard.writeText(seed)
      setCopied(true)
    } catch (err) {
      console.error(err)
    }
  }

  const noteText = (n: Tmg1Note) => {
    switch (n.kind) {
      case 'unitMissing':
        return t(`${loc(n.name)}: 그쪽 빌더에 없는 유닛이라 뺐습니다.`, `${loc(n.name)}: not in that builder, left out.`)
      case 'tierRaised':
        return t(
          `${loc(n.name)}: 그쪽에는 이 스쿼드 크기가 없어 소규모로 올렸습니다.`,
          `${loc(n.name)}: that squad size doesn't exist there, raised to small.`,
        )
      case 'cardMissing':
        return t(`${loc(n.name)}: 그쪽 빌더에 없는 카드라 뺐습니다.`, `${loc(n.name)}: not in that builder, left out.`)
      case 'upgradeMissing':
        return t(
          `${loc(n.name)} - ${loc(n.upgrade)}: 그쪽에 없는 업그레이드라 뺐습니다.`,
          `${loc(n.name)} - ${loc(n.upgrade)}: upgrade not in that builder, left out.`,
        )
      case 'limitAdjusted':
        return t(`광물 한도 ${n.from} → ${n.to} (그쪽은 10 단위만 받습니다).`, `Mineral limit ${n.from} → ${n.to} (must be a multiple of 10 there).`)
    }
  }

  const failText = (reason: 'noFaction' | 'factionMissing' | 'noUnits') =>
    reason === 'noFaction'
      ? t('진영 카드를 먼저 고르세요.', 'Pick a faction card first.')
      : reason === 'factionMissing'
        ? t('이 진영 카드는 그쪽 빌더에 없어 시드를 만들 수 없습니다.', "This faction card isn't in that builder, so no seed can be made.")
        : t('그쪽으로 옮길 수 있는 유닛이 없습니다.', 'No units can be carried over to that builder.')

  return (
    <Modal title={t('다른 빌더용 시드', 'Seed for another builder')} onClose={onClose}>
      <div className="roster-share">
        {result.ok ? (
          <>
            <p className="roster-share-desc">
              {t(
                'scarmybuilder.kr 아미 빌더의 로스터 보관함에서 시드 가져오기에 붙여 넣으세요.',
                "Paste this into Import seed in scarmybuilder.kr's roster library.",
              )}
            </p>
            <textarea className="roster-share-url tmg1-seed-text" readOnly rows={4} value={result.seed} onFocus={(e) => e.currentTarget.select()} />
            <div className="roster-export-result-actions">
              <button type="button" className="btn" onClick={() => copy(result.seed)}>
                {copied ? t('복사됨 ✓', 'Copied ✓') : t('시드 복사', 'Copy seed')}
              </button>
            </div>
          </>
        ) : (
          <div className="roster-export-status roster-export-status-error">{failText(result.reason)}</div>
        )}
        {result.notes.length > 0 && (
          <div className="tmg1-seed-notes">
            <div className="tmg1-seed-notes-title">{t('그대로 옮기지 못한 항목', 'Not carried over as-is')}</div>
            <ul>
              {result.notes.map((n, i) => (
                <li key={i}>{noteText(n)}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  )
}

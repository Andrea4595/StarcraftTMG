import { useState } from 'react'
import { chooseCards, payableCards, type Game, type Side } from '../engine'
import { useLocalize, useT } from '../LangContext'
import { Modal } from '../components/Modal'

/** 자원(CP·BM·PE)을 낼 전술·진영 카드를 고른다 (10.5). 처음에는 자동으로 고른 카드가 골라져 있다 */
export function PayPicker({
  game,
  side,
  cost,
  except,
  res,
  what,
  onPick,
  onCancel,
}: {
  game: Game
  side: Side
  cost: number
  except?: string
  res: string
  what: string
  onPick: (keys: string[]) => void
  onCancel: () => void
}) {
  const t = useT()
  const localize = useLocalize()
  const cards = payableCards(game, side, except)
  const [keys, setKeys] = useState<string[]>(() => (chooseCards(game, side, cost, except) ?? []).map((c) => c.key))
  const res0 = (k: string) => cards.find((c) => c.key === k)?.card.resource ?? 0
  const total = (ks: string[]) => ks.reduce((n, k) => n + res0(k), 0)
  const sum = total(keys)
  // 필요 이상으로 카드를 더 고를 수 없다 (사용자 2026-12-18: 1 CP 능력에 카드 두 장 이상 X).
  // 새로 고른 카드만으로 모자라지 않으면, 앞서 고른 카드 중 없어도 되는 카드를 먼저 고른 것부터 뺀다
  const toggle = (k: string) => {
    if (keys.includes(k)) return setKeys(keys.filter((x) => x !== k))
    let next = [...keys, k]
    for (const old of keys) if (total(next.filter((x) => x !== old)) >= cost) next = next.filter((x) => x !== old)
    setKeys(next)
  }
  // 한 장을 빼도 모자라지 않으면 쓸데없는 카드가 섞인 것
  const extra = keys.some((k) => total(keys.filter((x) => x !== k)) >= cost)
  return (
    <Modal title={t('어느 카드로 낼까요?', 'Pay with which cards?')} onClose={onCancel} className="modal-panel-narrow">
      <div className="sim-app sim-in-modal sim-panel-body">
        <p className="sim-help">
          {t(`${what}: ${cost} ${res}가 필요해요. 소모할 카드를 고르세요.`, `${what}: costs ${cost} ${res}. Choose the cards to exhaust.`)}
        </p>
        <div className="sim-choices">
          {cards.map((c) => {
            const on = keys.includes(c.key)
            return (
              <div key={c.key} className={`sim-choice sim-choice-ability ${on ? 'is-on' : ''}`}>
                <button type="button" className="sim-choice-btn" aria-pressed={on} onClick={() => toggle(c.key)}>
                  <span className="sim-choice-head">
                    <b>{localize(c.card.name)}</b>
                    <span className="sim-choice-cost">
                      {c.card.resource} {res}
                    </span>
                  </span>
                  {c.card.cardAbilities.length > 0 && <small>{c.card.cardAbilities.map((a) => localize(a.name)).join(' · ')}</small>}
                </button>
              </div>
            )
          })}
        </div>
        <p className={sum >= cost && !extra ? 'sim-good' : 'sim-bad'}>
          {t(`고른 자원 ${sum} / 필요 ${cost} ${res}`, `Selected ${sum} / need ${cost} ${res}`)}
          {extra ? t(' · 필요 없는 카드가 있어요', ' · a card is not needed') : sum > cost ? t(` · ${sum - cost} 남는 자원은 버려져요`, ` · ${sum - cost} wasted`) : ''}
        </p>
        <div className="sim-row sim-row-end">
          <button type="button" className="btn" onClick={onCancel}>
            {t('취소', 'Cancel')}
          </button>
          <button type="button" className="btn sim-primary" disabled={sum < cost || extra} onClick={() => onPick(keys)}>
            {t('이 카드로 내기', 'Pay')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

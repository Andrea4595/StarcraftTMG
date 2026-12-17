import { useState } from 'react'
import { chooseCards, payableCards, type Game, type Side } from '../engine'
import { useLocalize, useT } from '../LangContext'
import { Modal } from '../roster/components/Modal'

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
  const sum = cards.filter((c) => keys.includes(c.key)).reduce((n, c) => n + c.card.resource, 0)
  const toggle = (k: string) => setKeys(keys.includes(k) ? keys.filter((x) => x !== k) : [...keys, k])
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
        <p className={sum >= cost ? 'sim-good' : 'sim-bad'}>
          {t(`고른 자원 ${sum} / 필요 ${cost} ${res}`, `Selected ${sum} / need ${cost} ${res}`)}
          {sum > cost ? t(` · ${sum - cost} 남는 자원은 버려져요`, ` · ${sum - cost} wasted`) : ''}
        </p>
        <div className="sim-row sim-row-end">
          <button type="button" className="btn" onClick={onCancel}>
            {t('취소', 'Cancel')}
          </button>
          <button type="button" className="btn sim-primary" disabled={sum < cost} onClick={() => onPick(keys)}>
            {t('이 카드로 내기', 'Pay')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

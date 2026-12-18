/**
 * 상대(AI·친구)가 반응형 능력·카드 능력을 쓴 순간 판 위에 잠깐 뜨는 작은 창.
 * 누가 무엇을 썼는지, 효과 한 줄, 소모된 전술 카드(살짝 눕고 어두워지는 모습).
 */
import type { UseShow } from '../engine'
import { useT } from '../LangContext'

export function UseCallout({ use, sideName }: { use: UseShow; sideName: string }) {
  const t = useT()
  const source = t(use.source.ko, use.source.en)
  const name = t(use.name.ko, use.name.en)
  return (
    <div className={`sim-use-callout sim-use-${use.side}`} role="status" aria-live="polite">
      {use.spent.length > 0 && (
        <span className="sim-use-cards" aria-hidden="true">
          {use.spent.map((c, i) => (
            <span key={c.key} className="sim-use-card" style={{ animationDelay: `${450 + i * 150}ms` }}>
              <span className="sim-use-card-name">{t(c.name.ko, c.name.en)}</span>
            </span>
          ))}
        </span>
      )}
      <span className="sim-use-body">
        <span className="sim-use-head">
          <span className="sim-use-kind">{use.kind === 'reaction' ? t('반응', 'Reaction') : use.kind === 'card' ? t('카드', 'Card') : t('능력', 'Ability')}</span>
          <b>
            {sideName} · {source === name ? name : `${source} · ${name}`}
          </b>
        </span>
        <span className="sim-use-summary">{t(use.summary.ko, use.summary.en)}</span>
        {use.spent.length > 0 && (
          <span className="sim-use-spent">
            {t('소모', 'Exhausted')}: {use.spent.map((c) => t(c.name.ko, c.name.en)).join(', ')}
          </span>
        )}
      </span>
    </div>
  )
}

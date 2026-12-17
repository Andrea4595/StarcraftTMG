import { getUnit, resourcesReady, type Game, type ReactionOption, type Side, type Trigger } from '../engine'
import { useLocalize, useT } from '../LangContext'
import { josa } from '../korean'
import { Modal } from '../roster/components/Modal'
import { RuleRefButton } from '../components/RuleRefButton'
import { RACE_DATA } from './races'

/** 반응 시점을 한 줄로 */
function triggerText(trig: Trigger, name: (uid: string) => string): { ko: string; en: string } {
  switch (trig.kind) {
    case 'targeted':
      return trig.attack === 'ranged'
        ? { ko: `${josa(name(trig.attacker), '이/가')} ${name(trig.target)}에게 사격을 선언했어요.`, en: `${name(trig.attacker)} declares a Ranged Attack on ${name(trig.target)}.` }
        : { ko: `${josa(name(trig.attacker), '이/가')} ${name(trig.target)}에게 근접 공격을 선언했어요.`, en: `${name(trig.attacker)} declares a Close Combat Attack on ${name(trig.target)}.` }
    case 'beforeArmour':
      return {
        ko: `${josa(name(trig.roll.target), '이/가')} 방어 굴림을 하기 직전이에요 (방어 주사위 ${trig.roll.hits - trig.roll.surged}개, 따로 빼 둔 피해 ${trig.roll.surged}개).`,
        en: `${name(trig.roll.target)} is about to make an Armour Roll (${trig.roll.hits - trig.roll.surged} Armour dice, ${trig.roll.surged} set aside).`,
      }
    case 'beforeEvade':
      return { ko: `${josa(name(trig.roll.target), '이/가')} 회피 굴림을 하기 직전이에요.`, en: `${name(trig.roll.target)} is about to make an Evade Roll.` }
    case 'damage':
      return { ko: `${josa(name(trig.roll.target), '이/가')} 피해 ${josa(String(trig.roll.totalDamage), '을/를')} 받으려 해요 (배분 전).`, en: `${name(trig.roll.target)} is about to suffer ${trig.roll.totalDamage} Damage (before allocation).` }
    case 'attackDone':
      return { ko: `${name(trig.roll.attacker)}의 공격을 모두 처리했어요.`, en: `${name(trig.roll.attacker)}'s attack is fully resolved.` }
    case 'supplyReduced':
      return { ko: `${name(trig.unit)}의 현재 인구수가 줄었어요.`, en: `${name(trig.unit)}'s Current Supply was reduced.` }
    case 'chargeDeclared':
      return { ko: `${josa(name(trig.unit), '이/가')} ${name(trig.target)}에게 돌격을 선언했어요.`, en: `${name(trig.unit)} declares a Charge on ${name(trig.target)}.` }
    case 'chargeRolled':
      return {
        ko: `${name(trig.roll.unit)}의 돌격 거리 ${trig.roll.distance}″ — ${trig.roll.need.toFixed(1)}″가 필요해요.`,
        en: `${name(trig.roll.unit)} rolled ${trig.roll.distance}″ of Charge Distance; ${trig.roll.need.toFixed(1)}″ needed.`,
      }
    case 'chargeDone':
      return { ko: `${name(trig.unit)}의 돌격이 성공했어요.`, en: `${name(trig.unit)}'s Charge succeeded.` }
    case 'activationEnded':
      return { ko: `${josa(name(trig.unit), '이/가')} 활성화를 마쳤어요.`, en: `${name(trig.unit)} ended its Activation.` }
    case 'debuffed':
      return { ko: `${josa(name(trig.unit), '이/가')} 약화 효과를 받았어요.`, en: `${name(trig.unit)} received a DEBUFF.` }
    case 'moveEnded':
      return { ko: `${josa(name(trig.unit), '이/가')} 이동을 마쳤어요.`, en: `${name(trig.unit)} finished its move.` }
  }
}

export function ReactionPrompt({
  game,
  side,
  sideName,
  sideColor,
  trig,
  options,
  onPick,
}: {
  game: Game
  side: Side
  sideName: string
  /** 창은 시뮬레이터 바깥(body)에 그려지므로 진영 색을 직접 받는다 */
  sideColor: string
  trig: Trigger
  options: ReactionOption[]
  onPick: (o: ReactionOption | null) => void
}) {
  const t = useT()
  const localize = useLocalize()
  const name = (uid: string) => localize(getUnit(game, uid).card.name)
  const what = triggerText(trig, name)
  const race = RACE_DATA.find((r) => r.race === game.config.players[side].race)
  const res = race?.resourceLabel.abbr ?? 'CP'
  const ready = resourcesReady(game, side)
  return (
    <Modal
      className="sim-react-modal"
      title={
        <>
          <span style={{ color: sideColor, fontWeight: 700 }}>{sideName}</span> {t('반응형 능력을 쓸까요?', 'Use a Reaction?')}
        </>
      }
      onClose={() => onPick(null)}
      footer={
        <div className="sim-react-foot">
          <button type="button" className="btn" onClick={() => onPick(null)}>
            {t('쓰지 않기', "Don't use")}
          </button>
        </div>
      }
    >
      <p className="sim-react-what">{t(what.ko, what.en)}</p>
      <p className="sim-help">
        {t(
          `반응은 이 순간에만 쓸 수 있어요. 플레이어마다 활성화 한 번에 하나, 같은 이름은 유닛마다 라운드에 한 번이에요. 준비된 카드 자원 ${ready} ${res}.`,
          `Reactions can only be used right now. One per player per Activation; each named Reaction once per Round per unit. Ready card resources: ${ready} ${res}.`,
        )}{' '}
        <RuleRefButton num="10.4">10.4</RuleRefButton>
      </p>
      <div className="sim-react-list">
        {options.map((o) => (
          <div key={o.id} className="sim-react-opt">
            <div className="sim-react-opt-head">
              <b>{localize(o.ability.name)}</b>
              <span className="sim-react-src">{localize(o.sourceName)}</span>
              <span className="sim-react-cost">{o.card ? t('카드 소모', 'Exhaust card') : o.cost ? `${o.cost} ${res}` : t('무료', 'Free')}</span>
            </div>
            <p className="sim-react-sum">{localize(o.summary)}</p>
            <details className="sim-react-rule">
              <summary>{t('카드 문장', 'Card text')}</summary>
              {localize(o.ability.rule)}
            </details>
            <button type="button" className="btn sim-primary" onClick={() => onPick(o)}>
              {t('사용', 'Use')}
            </button>
          </div>
        ))}
      </div>
    </Modal>
  )
}

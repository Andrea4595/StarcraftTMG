import { getUnit, resourcesReady, type Game, type ReactionOption, type Side, type Trigger } from '../engine'
import { useLocalize, useT } from '../LangContext'
import { josa } from '../korean'
import { Choice, DecisionCard, useCostLabel } from './Decision'
import { RuleRefButton } from '../components/RuleRefButton'
import { RACE_DATA } from './races'

/** 반응 시점을 한 줄로 */
function triggerText(trig: Trigger, name: (uid: string) => string, round = 0): { ko: string; en: string } {
  const t = triggerText0(trig, name, round)
  // 공격이 아닌 명중 X(Y)·피해: 어디서 온 피해인지 앞에 붙인다
  const of = 'roll' in trig && 'hitsOf' in trig.roll ? trig.roll.hitsOf : undefined
  return of ? { ko: `${of.ko}: ${t.ko}`, en: `${of.en}: ${t.en}` } : t
}
function triggerText0(trig: Trigger, name: (uid: string) => string, round: number): { ko: string; en: string } {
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
      return trig.destroyedOnly
        ? { ko: `${josa(name(trig.unit), '이/가')} 파괴됐어요.`, en: `${name(trig.unit)} was destroyed.` }
        : { ko: `${name(trig.unit)}의 현재 인구수가 줄었어요.`, en: `${name(trig.unit)}'s Current Supply was reduced.` }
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
    case 'entered':
      return { ko: `${josa(name(trig.unit), '이/가')} 예비 병력에서 전장에 들어왔어요.`, en: `${name(trig.unit)} entered the battlefield from Reserves.` }
    case 'debuffed':
      return { ko: `${josa(name(trig.unit), '이/가')} 약화 효과를 받았어요.`, en: `${name(trig.unit)} received a DEBUFF.` }
    case 'moveEnded':
      return { ko: `${josa(name(trig.unit), '이/가')} 이동을 마쳤어요.`, en: `${name(trig.unit)} finished its move.` }
    case 'placed':
      return { ko: `${josa(name(trig.unit), '이/가')} 배치 효과를 마쳤어요.`, en: `${name(trig.unit)} resolved a PLACE effect.` }
    case 'roundStart':
      return { ko: `${round}라운드가 시작됐어요.`, en: `Round ${round} begins.` }
    case 'impactSplit':
      return {
        ko: `${josa(name(trig.unit), '이/가')} ${trig.targets.map(name).join('·')}에 함께 돌격했어요. 여러 대상과 교전한 모형의 충격을 어느 쪽에 줄지 골라요.`,
        en: `${name(trig.unit)} charged ${trig.targets.map(name).join(' and ')}. Choose where models Engaged with more than one target put their IMPACT hits.`,
      }
    case 'hiddenLost':
      return { ko: `${josa(name(trig.unit), '이/가')} 은신 상태를 잃었어요.`, en: `${name(trig.unit)} lost the HIDDEN Status.` }
  }
}

export function ReactionPrompt({
  game,
  side,
  sideName,
  trig,
  options,
  onPick,
}: {
  game: Game
  side: Side
  sideName: string
  trig: Trigger
  options: ReactionOption[]
  onPick: (o: ReactionOption | null) => void
}) {
  const t = useT()
  const localize = useLocalize()
  const cardCost = useCostLabel()
  const name = (uid: string) => localize(getUnit(game, uid).card.name)
  const what = triggerText(trig, name, game.round)
  const race = RACE_DATA.find((r) => r.race === game.config.players[side].race)
  const res = race?.resourceLabel.abbr ?? 'CP'
  const ready = resourcesReady(game, side)
  // 다중 대상 돌격의 충격 나누기: 반응이 아니라 돌격한 쪽의 선택 (8.7.7)
  if (trig.kind === 'impactSplit')
    return (
      <DecisionCard
        side={side}
        focus
        who={sideName}
        title={t('충격을 어떻게 나눌까요?', 'How to split IMPACT?')}
        hint={
          <>
            <b>{t(what.ko, what.en)}</b>{' '}
            {t('한 대상과만 교전한 모형은 그 대상에게 줘요. 숫자는 대상마다 충격을 주는 모형 수예요.', 'Models Engaged with only one target hit that target. Numbers are models per target.')}{' '}
            <RuleRefButton num="8.7.7">8.7.7</RuleRefButton>
          </>
        }
        footer={
          <button type="button" className="btn" onClick={() => onPick(null)}>
            {t('자동으로 나누기', 'Split automatically')}
          </button>
        }
      >
        {options.map((o) => (
          <Choice key={o.id} tone="reaction" label={localize(o.summary)} onClick={() => onPick(o)} />
        ))}
      </DecisionCard>
    )
  return (
    <DecisionCard
      side={side}
      focus
      who={sideName}
      title={options.some((o) => o.ability.type === 'Reaction') ? t('반응형 능력을 쓸까요?', 'Use a Reaction?') : t('능력을 쓸까요?', 'Use this ability?')}
      hint={
        <>
          <b>{t(what.ko, what.en)}</b>{' '}
          {t(`이 순간에만 쓸 수 있어요. 준비된 카드 자원 ${ready} ${res}.`, `Only usable right now. Ready resources: ${ready} ${res}.`)} <RuleRefButton num="10.4">10.4</RuleRefButton>
        </>
      }
      footer={
        <button type="button" className="btn" onClick={() => onPick(null)}>
          {t('쓰지 않기', "Don't use")}
        </button>
      }
    >
      {options.map((o) => (
        <Choice
          key={o.id}
          tone="reaction"
          label={localize(o.ability.name)}
          sub={o.card ? localize(o.summary) : `${localize(o.summary)} · ${localize(o.sourceName)}`}
          cost={cardCost(o.card ? o.sourceName : undefined, o.cost, res)}
          onClick={() => onPick(o)}
        >
          <details className="sim-react-rule">
            <summary>{t('카드 문장', 'Card text')}</summary>
            {localize(o.ability.rule)}
          </details>
        </Choice>
      ))}
    </DecisionCard>
  )
}

import { useRef } from 'react'
import { useLang, useLocalize } from '../LangContext'
import type { AiPlan, AiThinkStep, Game } from '../engine'
import { josa } from '../korean'
import { tipReasons } from './tipReason'

/**
 * 자동 상대가 생각하는 동안 '자동으로 고르는 중…' 자리에 혼잣말처럼 한 줄로 보인다.
 * 단계는 aiThink가 알린다 (화면에서는 Web Worker가 보낸다): 후보 만들기 → 눈에 띄는 수 → 판 복사본에서 상대 대응까지 돌려 보기 → 결정.
 * 후보의 이유는 '추천'과 같은 tipReasons를 말투만 바꿔 쓴다.
 */
export function ThinkingLine({ game, steps, fallback }: { game: Game; steps: AiThinkStep[]; fallback: string }) {
  const { lang } = useLang()
  const localize = useLocalize()
  const en = lang === 'en'
  // 후보(plan 객체)는 단계마다 새로 오므로 그 객체 기준으로 이유를 기억한다
  const reasons = useRef(new WeakMap<AiPlan, string>()).current
  const name = (uid?: string) => {
    const u = uid ? game.units.find((x) => x.uid === uid) : undefined
    return u ? localize(u.card.name) : ''
  }
  /** '~하면' (if) / '~하죠' (decide) */
  const act = (p: AiPlan, mood: 'if' | 'do'): string => {
    const k = (a: string, b: string) => (mood === 'if' ? a : b)
    const u = name(p.kind === 'ability' ? p.option.unit : p.kind === 'pass' ? undefined : p.unit)
    if (en) {
      switch (p.kind) {
        case 'shoot':
          return `${u} shoots ${name(p.target)}`
        case 'melee':
          return `${u} fights ${name(p.target)}`
        case 'charge':
          return `${u} charges ${(p.targets ?? [p.target]).map(name).join(' + ')}`
        case 'move':
          return `${u} moves`
        case 'deploy':
          return `${u} deploys`
        case 'hold':
          return `${u} holds`
        case 'mission':
          return `${u} does the mission action`
        case 'ability':
          return `${u} uses ${localize(p.option.ability.name)}`
        case 'pass':
          return 'I pass'
      }
    }
    switch (p.kind) {
      case 'shoot':
        return `${josa(u, '으로/로')} ${josa(name(p.target), '을/를')} ${k('쏘면', '쏘죠')}`
      case 'melee':
        return `${josa(u, '으로/로')} ${josa(name(p.target), '을/를')} ${k('치면', '치죠')}`
      case 'charge':
        return `${josa(u, '으로/로')} ${(p.targets ?? [p.target]).map(name).join('·')}에게 ${k('돌격하면', '돌격하죠')}`
      case 'move':
        return `${josa(u, '을/를')} ${k('움직이면', '움직이죠')}`
      case 'deploy':
        return `${josa(u, '을/를')} ${k('내보내면', '내보내죠')}`
      case 'hold':
        return `${josa(u, '은/는')} ${k('그대로 두면', '그대로 두죠')}`
      case 'mission':
        return `${josa(u, '으로/로')} 임무 행동을 ${k('하면', '하죠')}`
      case 'ability':
        return `${josa(u, '이/가')} ${josa(localize(p.option.ability.name), '을/를')} ${k('쓰면', '쓰죠')}`
      case 'pass':
        return k('이번엔 넘기면', '이번엔 넘기죠')
    }
  }
  /** 후보의 이유 한 줄을 혼잣말 끝맺음으로 ('없앨 수 있어요' → '없앨 수 있겠군요') */
  const why = (p: AiPlan): string => {
    let r = reasons.get(p)
    if (r === undefined) {
      try {
        const first = tipReasons(game, p, localize)[0]
        r = first ? (en ? first.en : muse(first.ko)) : ''
      } catch {
        r = ''
      }
      reasons.set(p, r)
    }
    return r
  }
  const last = steps.at(-1)
  if (!last) return <span className="sim-think-line">{fallback}</span>
  let text: string
  switch (last.t) {
    case 'plan':
      text = en ? `${last.units} unit(s) can act… let me see` : `움직일 수 있는 유닛이 ${last.units}개라… 뭘 할지 볼까요`
      break
    case 'options':
      text = last.top[0] ? (en ? `Hmm, what if ${act(last.top[0], 'if')}` : `음, ${act(last.top[0], 'if')} 어떨까요`) : en ? 'Hmm…' : '음…'
      break
    case 'try': {
      const w = why(last.plan)
      text = en ? `If ${act(last.plan, 'if')}… ${w}` : `${act(last.plan, 'if')}… ${w}`
      break
    }
    case 'scored': {
      const d = Math.round(last.delta * 10) / 10
      const feel = en
        ? d >= 1 ? 'looks good' : d > -1 ? 'not much change' : 'that hurts'
        : d >= 1 ? '꽤 좋아지겠는데요' : d > -1 ? '별 차이 없겠네요' : '오히려 손해겠네요'
      text = en ? `If ${act(last.plan, 'if')}, ${feel}` : `${act(last.plan, 'if')} ${feel}`
      break
    }
    case 'close':
      text = en
        ? `${act(last.a, 'if')} or ${act(last.b, 'if')}… close call, thinking a bit more`
        : `${act(last.a, 'if')}, 아니면 ${act(last.b, 'if')}… 비슷하네요. 조금 더 따져 볼게요`
      break
    case 'done':
      text = en ? `Right: ${act(last.plan, 'do')}!` : `좋아요, ${act(last.plan, 'do')}!`
      break
  }
  return <span className={`sim-think-line ${last.t === 'done' ? 'is-done' : ''}`}>{text}</span>
}

/** '추천' 이유(…해요)를 혼잣말(…겠군요)로. 모르는 끝맺음은 그대로 */
function muse(s: string): string {
  const rules: [RegExp, string][] = [
    [/수 있어요$/, '수 있겠군요'],
    [/있어요$/, '있겠군요'],
    [/쓰러뜨려요$/, '쓰러뜨리겠군요'],
    [/돼요$/, '되겠군요'],
    [/줄어요$/, '줄겠군요'],
    [/져요$/, '지겠군요'],
    [/노려요$/, '노리겠군요'],
    [/지켜요$/, '지키겠군요'],
    [/나와요$/, '나오겠군요'],
    [/나가요$/, '나가겠군요'],
    [/다가가요$/, '다가가겠군요'],
    [/움직여요$/, '움직이겠군요'],
    [/잡아요$/, '잡겠군요'],
    [/묶어요$/, '묶겠군요'],
    [/묶어 둬요$/, '묶어 두겠군요'],
    [/줄여 둬요$/, '줄여 둬야겠군요'],
    [/이에요$/, '이군요'],
    [/예요$/, '군요'],
  ]
  // 수치만 있는 이유는 말로 ('쏠 수 있는 적 0 → 1' → '쏠 수 있는 적이 1이 되겠군요')
  s = s.replace(/^평균적으로 /, '').replace(/^평균 피해 [\d.]+: /, '')
  const hp = /^평균 피해 ([\d.]+) \(남은 체력 ([\d.]+)\)$/.exec(s)
  if (hp) return `체력 ${hp[2]} 중에 ${hp[1]}쯤 깎겠군요`
  const ch = /돌격 성공 (\d+%)/.exec(s)
  if (ch) return `돌격이 ${ch[1]} 확률로 닿겠군요`
  const n = /^쏠 수 있는 적 (?:\d+ → )?(\d+)$/.exec(s)
  if (n) return `쏠 수 있는 적이 ${josa(n[1], '이/가')} 되겠군요`
  if (s.startsWith('효과: ')) return `${s.slice(4)}, 쓸 만하겠군요`
  for (const [re, to] of rules) if (re.test(s)) return s.replace(re, to)
  return s
}

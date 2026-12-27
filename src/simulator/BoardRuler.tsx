/**
 * 전장 거리 재기 도구 (사용자 2026-12-22): 📏 버튼을 켜고 두 곳을 누르면 그 사이 거리를 보여 준다.
 * 규칙서 4.1처럼 모형은 베이스 가장자리끼리, 토큰·임무 마커는 가장자리까지 잰다. 누구 차례든, 게임을 건드리지 않는다.
 */
import { Ruler, X } from 'lucide-react'
import { crossPath, isCross, isRound, type Game, type Pt } from '../engine'
import { useLocalize, useT } from '../LangContext'
import { fmtInch, ghostEnd, nearestPair, resolveEnd, shapeDist, unitGap, type RulerEnd, type RulerGhost, type RulerShape } from './boardRuler'

/** 모양을 pad만큼 키운 외곽선 (pad = 잰 거리면 '이 거리 안' 경계) */
function Outline({ s, pad, ...rest }: { s: RulerShape; pad: number } & React.SVGProps<SVGEllipseElement>) {
  const deg = ((s.rot ?? 0) * 180) / Math.PI
  if (isCross(s.base)) return <path d={crossPath(s.base, pad)} transform={`translate(${s.x} ${s.y}) rotate(${deg})`} {...(rest as React.SVGProps<SVGPathElement>)} />
  return <ellipse cx={s.x} cy={s.y} rx={s.base.a + pad} ry={s.base.b + pad} transform={isRound(s.base) ? undefined : `rotate(${deg} ${s.x} ${s.y})`} {...rest} />
}

const isPoint = (s: RulerShape) => s.base.a === 0 && s.base.b === 0 && s.base.arm === undefined

/** 판(svg) 안에 그리는 줄·글씨. fs = 글씨 크기(인치), flip이면 판을 돌려 보는 중 */
export function RulerLayer({ game, a, b, ghosts, flip, fs, view }: { game: Game; a: RulerEnd | null; b: RulerEnd | null; ghosts?: RulerGhost[]; flip?: boolean; fs: number; view: { x: number; y: number; w: number; h: number } }) {
  const t = useT()
  const { w, h } = game.config.board
  const sa = a ? resolveEnd(game, a) : null
  const sb = b ? resolveEnd(game, b) : null
  if (!sa) return null
  const sp = (p: Pt) => (flip ? { x: w - p.x, y: h - p.y } : p)
  const rot = flip ? `rotate(180 ${w / 2} ${h / 2})` : undefined
  const mark = (s: RulerShape, k: string) =>
    isPoint(s) ? <circle key={k} className="sim-ruler-dot" cx={s.x} cy={s.y} r={fs * 0.35} /> : <Outline key={k} className={`sim-ruler-end ${k[0] === 'g' ? 'is-ghost' : ''}`} s={s} pad={0.12} />
  if (!sb)
    return (
      <g className="sim-ruler" pointerEvents="none" transform={rot}>
        {mark(sa, 'a')}
      </g>
    )
  const d = shapeDist(sa, sb)
  const [p, q] = nearestPair(sa, sb)
  const gap = unitGap(sa, sb)
  const gp = gap ? nearestPair(gap.pair[0], gap.pair[1]) : null
  /** 글씨 자리 (화면 쪽 좌표, 판 안으로 당긴다). avoid와 겹치면 아래로 비킨다 */
  const ht = fs * 1.45
  const place = (at: Pt, text: string, avoid?: { x: number; y: number; wd: number }) => {
    const s = sp(at)
    const wd = text.length * fs * 0.62 + fs * 0.9
    const x = Math.min(Math.max(s.x, view.x + wd / 2 + fs * 0.2), view.x + view.w - wd / 2 - fs * 0.2)
    let y = s.y - ht - fs * 0.3
    if (avoid && Math.abs(avoid.x - x) < (avoid.wd + wd) / 2 + fs * 0.2 && Math.abs(avoid.y - y) < ht + fs * 0.2) y = avoid.y + (y >= avoid.y ? 1 : -1) * (ht + fs * 0.3)
    y = Math.min(Math.max(y, view.y + fs * 0.2), view.y + view.h - ht - fs * 0.2)
    return { x, y, wd, text }
  }
  const tag = (pl: { x: number; y: number; wd: number; text: string }, cls: string) => (
    <g className={cls}>
      <rect x={pl.x - pl.wd / 2} y={pl.y} width={pl.wd} height={ht} rx={ht / 2} />
      <text x={pl.x} y={pl.y + ht / 2 + fs * 0.36} fontSize={fs} textAnchor="middle">
        {pl.text}
      </text>
    </g>
  )
  const main = place({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, fmtInch(d))
  // 잰 모형을 옮기는 중이면 갈 자리(유령)에서도 잰다 (사용자 2026-12-27)
  const ga = a && ghosts?.length ? ghostEnd(game, a, ghosts) : null
  const gb = b && ghosts?.length ? ghostEnd(game, b, ghosts) : null
  const gsa = ga ?? sa
  const gsb = gb ?? sb
  const gd = ga || gb ? shapeDist(gsa, gsb) : null
  const gq = gd !== null ? nearestPair(gsa, gsb) : null
  const gTag = gq && gd !== null ? place({ x: (gq[0].x + gq[1].x) / 2, y: (gq[0].y + gq[1].y) / 2 }, t(`이동 후 ${fmtInch(gd)}`, `After move ${fmtInch(gd)}`), main) : null
  return (
    <g className="sim-ruler" pointerEvents="none">
      <g transform={rot}>
        {/* 첫 끝에서 이 거리 안: 잰 거리만큼 키운 테두리 */}
        {d > 0.05 && <Outline className="sim-ruler-ring" s={sa} pad={d} />}
        {gp && <line className="sim-ruler-line is-unit" x1={gp[0].x} y1={gp[0].y} x2={gp[1].x} y2={gp[1].y} />}
        <line className="sim-ruler-line" x1={p.x} y1={p.y} x2={q.x} y2={q.y} />
        {mark(sa, 'a')}
        {mark(sb, 'b')}
        <circle className="sim-ruler-dot" cx={p.x} cy={p.y} r={fs * 0.22} />
        <circle className="sim-ruler-dot" cx={q.x} cy={q.y} r={fs * 0.22} />
        {gq && (
          <>
            <line className="sim-ruler-line is-ghost" x1={gq[0].x} y1={gq[0].y} x2={gq[1].x} y2={gq[1].y} />
            {ga && mark(ga, 'ga')}
            {gb && mark(gb, 'gb')}
            <circle className="sim-ruler-dot is-ghost" cx={gq[0].x} cy={gq[0].y} r={fs * 0.22} />
            <circle className="sim-ruler-dot is-ghost" cx={gq[1].x} cy={gq[1].y} r={fs * 0.22} />
          </>
        )}
      </g>
      {gp && tag(place({ x: (gp[0].x + gp[1].x) / 2, y: (gp[0].y + gp[1].y) / 2 }, fmtInch(gap!.d), main), 'sim-ruler-tag is-unit')}
      {tag(main, 'sim-ruler-tag')}
      {gTag && tag(gTag, 'sim-ruler-tag is-ghost')}
    </g>
  )
}

/**
 * 판 오른쪽 위 📏 버튼과 안내 한 줄. 두 끝을 다 고르면 잰 줄은 판에 남겨 두고(pinned) 판 누르기는 게임으로 돌려준다:
 * 그 뒤 유닛을 옮기는 동안에도 거리가 보인다 (사용자 2026-12-27). 버튼은 '지우기'가 된다
 */
export function RulerBar({ game, on, a, b, ghosts, onToggle }: { game: Game; on: boolean; a: RulerEnd | null; b: RulerEnd | null; ghosts?: RulerGhost[]; onToggle: () => void }) {
  const t = useT()
  const localize = useLocalize()
  const sa = a ? resolveEnd(game, a) : null
  const sb = b ? resolveEnd(game, b) : null
  const pinned = !on && !!sa && !!sb
  const name = (s: RulerShape) => (s.unit ? localize(s.unit.card.name) : s.label ? t(s.label.ko, s.label.en) : t('빈 곳', 'Spot'))
  let hint: string
  if (!sa) hint = t('두 곳을 누르세요 (모형은 베이스 가장자리부터)', 'Tap two spots (models: from base edge)')
  else if (!sb) hint = t(`${name(sa)}에서 어디까지?`, `From ${name(sa)} to…?`)
  else {
    const gap = unitGap(sa, sb)
    const ga = ghosts?.length && a ? ghostEnd(game, a, ghosts) : null
    const gb = ghosts?.length && b ? ghostEnd(game, b, ghosts) : null
    const gd = ga || gb ? shapeDist(ga ?? sa, gb ?? sb) : null
    hint = `${name(sa)} ↔ ${name(sb)} ${fmtInch(shapeDist(sa, sb))}${gap ? t(` · 유닛끼리 ${fmtInch(gap.d)}`, ` · units ${fmtInch(gap.d)}`) : ''}${gd !== null ? t(` · 이동 후 ${fmtInch(gd)}`, ` · after move ${fmtInch(gd)}`) : ''}`
  }
  return (
    <div className={`sim-ruler-bar ${on ? 'is-on' : ''} ${pinned ? 'is-pinned' : ''}`}>
      {(on || pinned) && (
        <span className="sim-ruler-hint" role="status">
          {hint}
        </span>
      )}
      <button
        type="button"
        className="sim-ruler-btn"
        aria-pressed={on}
        onClick={onToggle}
        title={pinned ? t('잰 거리 지우기', 'Clear measurement') : t('거리 재기 (규칙서 4.1)', 'Measure distance (rule 4.1)')}
      >
        {on || pinned ? <X size={15} aria-hidden /> : <Ruler size={15} aria-hidden />}
        <span>{on ? t('그만 재기', 'Done') : pinned ? t('지우기', 'Clear') : t('거리 재기', 'Measure')}</span>
      </button>
    </div>
  )
}

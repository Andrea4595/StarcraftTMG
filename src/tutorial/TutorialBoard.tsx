import { useRef, type MouseEvent } from 'react'
import { BOARD_H, BOARD_W, CONTROL_RANGE, MARKER, MARKER_R, alive, type Game, type Model, type Side, type Unit, type UnitId } from './engine'
import { useLocalize, useT } from '../LangContext'

/** 판 밖 예비 병력 칸의 높이(인치) */
const TRAY = 3
const PAD = 0.5
const VIEW = { x: -PAD, y: -TRAY - PAD, w: BOARD_W + PAD * 2, h: BOARD_H + (TRAY + PAD) * 2 }

export type BoardHighlight =
  | { kind: 'deploy'; side: Side; depth: number }
  | { kind: 'move'; unit: Unit; radius: number }
  | { kind: 'range'; unit: Unit; range: number }
  | null

export interface BoardPreview {
  unit: Unit
  models: Model[]
  ok: boolean
}

/** 예비 병력 칸 안에서 각 유닛 모형을 줄지어 놓을 자리 */
function trayModels(game: Game, side: Side): Map<UnitId, Model[]> {
  const out = new Map<UnitId, Model[]>()
  let x = 1
  const cy = side === 'Z' ? -TRAY / 2 - 0.2 : BOARD_H + TRAY / 2 + 0.2
  for (const u of game.units) {
    if (u.side !== side || u.onField || !alive(u)) continue
    const models = u.models.map((m, i) => ({ id: m.id, x: x + u.r + i * (u.r * 2 + 0.12), y: cy }))
    out.set(u.id, models)
    x += u.models.length * (u.r * 2 + 0.12) + 2.6
  }
  return out
}

function ModelGlyph({ unit, m, ghost, ok, dim }: { unit: Unit; m: Model; ghost?: boolean; ok?: boolean; dim?: boolean }) {
  const r = unit.r
  const color = unit.side === 'T' ? 'var(--tut-t)' : 'var(--tut-z)'
  // 테란은 위(저그 쪽), 저그는 아래(테란 쪽)를 본다
  const f = unit.side === 'T' ? -Math.PI / 2 : Math.PI / 2
  const fx = Math.cos(f)
  const fy = Math.sin(f)
  if (ghost)
    return (
      <circle
        cx={m.x}
        cy={m.y}
        r={r}
        fill={ok ? 'var(--tut-ok-bg)' : 'var(--tut-bad-bg)'}
        stroke={ok ? 'var(--tut-ok)' : 'var(--tut-bad)'}
        strokeWidth={0.08}
        strokeDasharray="0.18 0.12"
      />
    )
  let body
  switch (unit.id) {
    case 'marine':
      body = (
        <>
          <circle cx={m.x} cy={m.y} r={r * 0.46} fill={color} />
          <line x1={m.x} y1={m.y} x2={m.x + fx * r * 0.95} y2={m.y + fy * r * 0.95} stroke="var(--tut-gun)" strokeWidth={0.09} />
        </>
      )
      break
    case 'marauder':
      body = (
        <>
          <rect x={m.x - r * 0.55} y={m.y - r * 0.42} width={r * 1.1} height={r * 0.84} rx={r * 0.22} fill={color} />
          {[-0.3, 0.3].map((o) => (
            <line key={o} x1={m.x + o * r} y1={m.y} x2={m.x + o * r + fx * r * 0.92} y2={m.y + fy * r * 0.92} stroke="var(--tut-gun)" strokeWidth={0.1} />
          ))}
        </>
      )
      break
    case 'zergling': {
      const p = (da: number, s: number) => `${m.x + Math.cos(f + da) * r * s},${m.y + Math.sin(f + da) * r * s}`
      body = <polygon points={`${p(0, 0.85)} ${p(2.4, 0.7)} ${p(-2.4, 0.7)}`} fill={color} />
      break
    }
    case 'roach':
      body = (
        <>
          <ellipse cx={m.x} cy={m.y} rx={r * 0.48} ry={r * 0.62} fill={color} />
          <circle cx={m.x + fx * r * 0.55} cy={m.y + fy * r * 0.55} r={r * 0.2} fill="var(--tut-gun)" />
        </>
      )
      break
  }
  return (
    <g opacity={dim ? 0.5 : 1}>
      <circle cx={m.x} cy={m.y} r={r} fill="var(--tut-base)" stroke={color} strokeWidth={0.09} />
      {body}
    </g>
  )
}

export function TutorialBoard({
  game,
  selected,
  highlight,
  preview,
  targetable,
  showControl,
  onTapBoard,
  onTapUnit,
}: {
  game: Game
  selected: UnitId | null
  highlight: BoardHighlight
  preview: BoardPreview | null
  targetable: UnitId[]
  showControl?: boolean
  onTapBoard?: (x: number, y: number) => void
  onTapUnit?: (id: UnitId) => void
}) {
  const t = useT()
  const localize = useLocalize()
  const svgRef = useRef<SVGSVGElement>(null)
  const trays = { T: trayModels(game, 'T'), Z: trayModels(game, 'Z') }

  const toBoard = (e: MouseEvent) => {
    const svg = svgRef.current
    if (!svg) return null
    const pt = svg.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    const ctm = svg.getScreenCTM()
    if (!ctm) return null
    const p = pt.matrixTransform(ctm.inverse())
    return { x: p.x, y: p.y }
  }

  const unitModels = (u: Unit): Model[] => (u.onField ? u.models : (trays[u.side].get(u.id) ?? []))
  const grid = []
  for (let i = 2; i < BOARD_W; i += 2) grid.push(<line key={`v${i}`} x1={i} y1={0} x2={i} y2={BOARD_H} />)
  for (let i = 2; i < BOARD_H; i += 2) grid.push(<line key={`h${i}`} x1={0} y1={i} x2={BOARD_W} y2={i} />)

  const ctrlColor = game.markerController === 'T' ? 'var(--tut-t)' : game.markerController === 'Z' ? 'var(--tut-z)' : '#ca8a04'

  return (
    <svg
      ref={svgRef}
      className="tut-board"
      viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}
      onClick={(e) => {
        const p = toBoard(e)
        if (p && onTapBoard) onTapBoard(p.x, p.y)
      }}
      role="img"
      aria-label={t('튜토리얼 전장', 'Tutorial battlefield')}
    >
      {/* 판 밖 예비 병력 칸 */}
      <rect className="tut-tray" x={0} y={-TRAY - 0.2} width={BOARD_W} height={TRAY - 0.2} rx={0.4} />
      <text className="tut-tray-label" x={0.4} y={-TRAY + 0.45}>
        {t('저그 예비 병력 (판 밖)', 'Zerg Reserves (off the table)')}
      </text>
      <rect className="tut-tray" x={0} y={BOARD_H + 0.4} width={BOARD_W} height={TRAY - 0.2} rx={0.4} />
      <text className="tut-tray-label" x={0.4} y={BOARD_H + TRAY - 0.15}>
        {t('테란 예비 병력 (판 밖)', 'Terran Reserves (off the table)')}
      </text>

      <rect className="tut-field" x={0} y={0} width={BOARD_W} height={BOARD_H} />
      <g className="tut-grid">{grid}</g>

      {highlight?.kind === 'deploy' && (
        <g>
          <rect
            className="tut-hl-area"
            x={0}
            y={highlight.side === 'T' ? BOARD_H - highlight.depth : 0}
            width={BOARD_W}
            height={highlight.depth}
          />
          <line
            className="tut-hl-line"
            x1={0}
            x2={BOARD_W}
            y1={highlight.side === 'T' ? BOARD_H - highlight.depth : highlight.depth}
            y2={highlight.side === 'T' ? BOARD_H - highlight.depth : highlight.depth}
          />
          <text className="tut-hl-text" x={0.3} y={highlight.side === 'T' ? BOARD_H - highlight.depth - 0.25 : highlight.depth + 0.7}>
            {t(`진입 경계에서 ${highlight.depth}″`, `${highlight.depth}″ from the entry edge`)}
          </text>
        </g>
      )}
      {highlight?.kind === 'move' && (
        <circle className="tut-hl-area tut-hl-ring" cx={highlight.unit.models[0].x} cy={highlight.unit.models[0].y} r={highlight.radius} />
      )}
      {highlight?.kind === 'range' &&
        highlight.unit.models.map((m) => (
          <circle key={m.id} className="tut-range-ring" cx={m.x} cy={m.y} r={highlight.range + highlight.unit.r} />
        ))}

      {/* 진입 경계 */}
      <line className="tut-edge tut-edge-z" x1={0} y1={0} x2={BOARD_W} y2={0} />
      <line className="tut-edge tut-edge-t" x1={0} y1={BOARD_H} x2={BOARD_W} y2={BOARD_H} />
      <text className="tut-edge-label tut-edge-label-z" x={BOARD_W - 0.3} y={0.7} textAnchor="end">
        {t('저그 진입 경계', 'Zerg entry edge')}
      </text>
      <text className="tut-edge-label tut-edge-label-t" x={BOARD_W - 0.3} y={BOARD_H - 0.3} textAnchor="end">
        {t('테란 진입 경계', 'Terran entry edge')}
      </text>

      {/* 임무 마커와 점령 거리 */}
      <circle
        cx={MARKER.x}
        cy={MARKER.y}
        r={MARKER_R + CONTROL_RANGE}
        fill={showControl && game.markerController ? 'var(--tut-ctrl-bg)' : 'none'}
        stroke={ctrlColor}
        strokeWidth={0.07}
        strokeDasharray={showControl ? undefined : '0.3 0.2'}
      />
      <circle cx={MARKER.x} cy={MARKER.y} r={MARKER_R} fill="#facc15" stroke="#a16207" strokeWidth={0.1} />
      <text className="tut-marker-label" x={MARKER.x} y={MARKER.y + 0.2} textAnchor="middle">
        5
      </text>

      {game.units.map((u) => {
        if (!alive(u)) return null
        const models = unitModels(u)
        if (!models.length) return null
        const isSel = selected === u.id
        const canTarget = targetable.includes(u.id)
        const cx = models.reduce((s, m) => s + m.x, 0) / models.length
        const maxY = Math.max(...models.map((m) => m.y))
        const minY = Math.min(...models.map((m) => m.y))
        const labelBelow = u.onField ? u.side === 'T' : false
        const ly = u.onField ? (labelBelow ? maxY + u.r + 0.75 : minY - u.r - 0.3) : models[0].y + u.r + 0.75
        const lx = u.onField ? cx : models[models.length - 1].x + u.r + 0.3
        const hidePreview = preview?.unit.id === u.id
        return (
          <g
            key={u.id}
            className={`tut-unit ${isSel ? 'is-selected' : ''} ${canTarget ? 'is-targetable' : ''}`}
            onClick={(e) => {
              if (!onTapUnit) return
              e.stopPropagation()
              onTapUnit(u.id)
            }}
          >
            {(isSel || canTarget) &&
              models.map((m) => <circle key={`s${m.id}`} className={isSel ? 'tut-sel-ring' : 'tut-target-ring'} cx={m.x} cy={m.y} r={u.r + 0.22} />)}
            {models.map((m) => (
              <ModelGlyph key={m.id} unit={u} m={m} dim={hidePreview || (u.activated && game.phase !== 'control' && game.phase !== 'vp')} />
            ))}
            <text
              className={`tut-unit-label tut-unit-label-${u.side}`}
              x={lx}
              y={u.onField ? ly : models[0].y + 0.25}
              textAnchor={u.onField ? 'middle' : 'start'}
            >
              {localize(u.card.name)} {u.models.length}
              {u.damage > 0 ? ` · ${t('피해', 'dmg')} ${u.damage}` : ''}
              {u.activated && game.phase !== 'control' && game.phase !== 'vp' ? ' ✓' : ''}
            </text>
          </g>
        )
      })}

      {preview && preview.models.map((m) => <ModelGlyph key={`p${m.id}`} unit={preview.unit} m={m} ghost ok={preview.ok} />)}
    </svg>
  )
}

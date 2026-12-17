import type { ReactNode } from 'react'
import {
  COLOR_LABEL,
  SCALE_LABEL,
  findBattlefieldCard,
  findMissionCard,
  markerAffinity,
  type BattlefieldCard,
  type BattlefieldSide,
  type EngagementScale,
  type MissionCard,
  type PlayerColor,
} from '../../data/scenario'
import { useLocalize, useT } from '../../LangContext'
import '../scenario.css'
import { BattlefieldIcon, MissionIcon } from './scenarioIcons'

/**
 * 카드 문구 한 덩어리. 줄마다 한 문단이고, '• '로 시작하는 줄은 목록, '라벨: 내용' 꼴(라벨이 짧은 경우)은 라벨을 굵게 한다.
 * '두 번째 라운드 시작부터:'처럼 콜론으로 끝나는 줄은 소제목처럼 굵게 보인다.
 */
export function ScenarioText({ text }: { text: string }) {
  return (
    <div className="scenario-text">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('• ')) {
          return (
            <div key={i} className="scenario-text-bullet">
              {line.slice(2)}
            </div>
          )
        }
        const colon = line.indexOf(':')
        if (colon > 0 && colon <= 24) {
          return (
            <p key={i}>
              <strong>{line.slice(0, colon + 1)}</strong>
              {line.slice(colon + 1)}
            </p>
          )
        }
        return <p key={i}>{line}</p>
      })}
    </div>
  )
}

/** 보급품 · 매 라운드 · 게임 길이 요약 (카드 오른쪽 위 숫자와 같은 정보) */
export function MissionStats({ card, scale }: { card: MissionCard; scale: EngagementScale }) {
  const t = useT()
  const side = card.sides[scale]
  return (
    <span className="scenario-mission-stats">
      <span className="scenario-stat">
        <b>{side.supply}</b> {t('보급품', 'Supply')}
      </span>
      <span className="scenario-stat">
        <b>+{side.escalation}</b> {t('매 라운드', 'per round')}
      </span>
      <span className="scenario-stat">
        {t('게임 길이', 'Game length')} <b>{side.length}</b>
      </span>
    </span>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="scenario-section">
      <div className="scenario-section-title">{title}</div>
      {children}
    </section>
  )
}

/** 임무 카드 한 면 전체 (임무 규칙 / 득점 조건 / 추가 조건) */
export function MissionCardView({ card, scale }: { card: MissionCard; scale: EngagementScale }) {
  const localize = useLocalize()
  const t = useT()
  const side = card.sides[scale]
  return (
    <div className="scenario-card scenario-card-mission">
      <div className="scenario-card-head">
        <span className="scenario-card-name">
          <MissionIcon id={card.id} size={22} />
          {localize(card.name)}
        </span>
        <span className="scenario-scale-badge">{localize(SCALE_LABEL[scale])}</span>
      </div>
      <MissionStats card={card} scale={scale} />
      <Section title={t('임무 규칙', 'Mission Parameters')}>
        <ScenarioText text={localize(side.rules)} />
      </Section>
      <Section title={t('득점 조건', 'Scoring Conditions')}>
        <ScenarioText text={localize(side.scoring)} />
      </Section>
      <Section title={t('추가 조건', 'Additional Conditions')}>
        <ScenarioText text={localize(side.additional)} />
      </Section>
    </div>
  )
}

const MARKER_FILL: Record<PlayerColor | 'neutral', string> = {
  red: '#dc2626',
  blue: '#2563eb',
  neutral: '#16a34a',
}

const ZONE_FILL: Record<PlayerColor, string> = {
  red: 'rgba(220, 38, 38, 0.32)',
  blue: 'rgba(37, 99, 235, 0.32)',
}

/** 다각형 변 중 테이블 가장자리 위에 놓인 변들 = 진입 가장자리 */
function entryEdges(side: BattlefieldSide, points: [number, number][]): [number, number, number, number][] {
  const onSameEdge = (a: [number, number], b: [number, number]) =>
    (a[0] === 0 && b[0] === 0) ||
    (a[0] === side.width && b[0] === side.width) ||
    (a[1] === 0 && b[1] === 0) ||
    (a[1] === side.height && b[1] === side.height)
  const edges: [number, number, number, number][] = []
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]
    if (onSameEdge(p, q)) edges.push([p[0], p[1], q[0], q[1]])
  })
  return edges
}

/**
 * 전장 배치도. 카드 그림을 쓰지 않고 좌표로 직접 그린다. 인치 단위 viewBox, 옅은 격자는 6인치 간격이고,
 * 가운데 점선은 전장을 4구역으로 나누는 선(분할 정복 등)이다.
 */
export function BattlefieldMap({ side, compact = false }: { side: BattlefieldSide; compact?: boolean }) {
  const pad = compact ? 1 : 2
  const { width: w, height: h } = side
  const grid: ReactNode[] = []
  for (let x = 6; x < w; x += 6)
    grid.push(<line key={`x${x}`} x1={x} y1={0} x2={x} y2={h} className="scenario-map-grid" />)
  for (let y = 6; y < h; y += 6)
    grid.push(<line key={`y${y}`} x1={0} y1={y} x2={w} y2={y} className="scenario-map-grid" />)
  return (
    <svg
      className={`scenario-map ${compact ? 'scenario-map-compact' : ''}`}
      viewBox={`${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}`}
      role="img"
    >
      <rect x={0} y={0} width={w} height={h} className="scenario-map-table" />
      {!compact && grid}
      <line x1={w / 2} y1={0} x2={w / 2} y2={h} className="scenario-map-center" />
      <line x1={0} y1={h / 2} x2={w} y2={h / 2} className="scenario-map-center" />
      {side.zones.map((z, i) => (
        <polygon key={i} points={z.points.map((p) => p.join(',')).join(' ')} fill={ZONE_FILL[z.color]} />
      ))}
      <rect x={0} y={0} width={w} height={h} className="scenario-map-border" />
      {side.zones.flatMap((z, i) =>
        entryEdges(side, z.points).map(([x1, y1, x2, y2], j) => (
          <line
            key={`${i}-${j}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={MARKER_FILL[z.color]}
            strokeWidth={compact ? 1.4 : 1}
            strokeLinecap="square"
          />
        )),
      )}
      {side.markers.map(([n, x, y]) => (
        <g key={n}>
          <circle
            cx={x}
            cy={y}
            r={compact ? 2.4 : 1.8}
            fill="var(--bg)"
            stroke={MARKER_FILL[markerAffinity(n) ?? 'neutral']}
            strokeWidth={compact ? 0.9 : 0.6}
          />
          {!compact && (
            <text x={x} y={y} className="scenario-map-marker-num" fill={MARKER_FILL[markerAffinity(n) ?? 'neutral']}>
              {n}
            </text>
          )}
        </g>
      ))}
    </svg>
  )
}

/** 마커 좌표를 가까운 세로/가로 가장자리 기준 거리로 풀어 쓴다 (카드 치수 표기와 같은 방식) */
function markerPosition(side: BattlefieldSide, x: number, y: number, t: (ko: string, en: string) => string): string {
  if (x === side.width / 2 && y === side.height / 2) return t('정중앙', 'centre of the table')
  const horiz =
    x === side.width / 2
      ? t('가로 가운데', 'centre (width)')
      : x < side.width / 2
        ? t(`왼쪽 ${x}″`, `${x}″ from left`)
        : t(`오른쪽 ${side.width - x}″`, `${side.width - x}″ from right`)
  const vert =
    y === side.height / 2
      ? t('세로 가운데', 'centre (depth)')
      : y < side.height / 2
        ? t(`위 ${y}″`, `${y}″ from top`)
        : t(`아래 ${side.height - y}″`, `${side.height - y}″ from bottom`)
  return `${horiz} · ${vert}`
}

/** 전장 카드 한 면 전체: 이름, 크기, 배치도, 마커 위치 */
export function BattlefieldCardView({
  card,
  scale,
  myColor,
}: {
  card: BattlefieldCard
  scale: EngagementScale
  /** 드래프트로 색상이 정해졌으면, 그 색 영향권에 '나'를 덧붙인다 */
  myColor?: PlayerColor
}) {
  const localize = useLocalize()
  const t = useT()
  const side = card.sides[scale]
  return (
    <div className="scenario-card scenario-card-battlefield">
      <div className="scenario-card-head">
        <span className="scenario-card-name">
          <BattlefieldIcon id={card.id} scale={scale} size={22} />
          {localize(side.name)}
        </span>
        <span className="scenario-scale-badge">
          {side.width}×{side.height}″ · {localize(SCALE_LABEL[scale])}
        </span>
      </div>
      <BattlefieldMap side={side} />
      <div className="scenario-map-legend">
        {(['red', 'blue'] as const).map((c) => (
          <span key={c} className="scenario-legend-item">
            <span className={`scenario-legend-swatch scenario-legend-swatch-${c}`} />
            {localize(COLOR_LABEL[c])} {t('영향권', 'Zone of Influence')}
            {myColor && (
              <b className="scenario-legend-me">{c === myColor ? t('(나)', '(you)') : t('(상대)', '(opponent)')}</b>
            )}
          </span>
        ))}
        <span className="scenario-legend-note">
          {t('굵은 선 = 진입 가장자리 · 격자 6″', 'Thick line = Entry Edge · grid 6″')}
        </span>
      </div>
      <ul className="scenario-marker-list">
        {[...side.markers]
          .sort((a, b) => a[0] - b[0])
          .map(([n, x, y]) => {
            const aff = markerAffinity(n)
            return (
              <li key={n}>
                <span className={`scenario-marker-dot scenario-marker-dot-${aff ?? 'neutral'}`}>{n}</span>
                <span className="scenario-marker-aff">{aff ? localize(COLOR_LABEL[aff]) : t('중립', 'Neutral')}</span>
                <span>{markerPosition(side, x, y, t)}</span>
              </li>
            )
          })}
      </ul>
    </div>
  )
}

/** 드래프트 목록에서 카드를 열지 않고도 보이게: 전장은 작은 배치도, 임무는 보급품·라운드·길이 */
export function ScenarioGlance({ kind, id, scale }: { kind: 'mission' | 'battlefield'; id: string; scale: EngagementScale }) {
  if (kind === 'battlefield') {
    const card = findBattlefieldCard(id)
    return card ? (
      <span className="scenario-glance-map">
        <BattlefieldMap side={card.sides[scale]} compact />
      </span>
    ) : null
  }
  const card = findMissionCard(id)
  return card ? <MissionStats card={card} scale={scale} /> : null
}

import {
  Bridge,
  Droplets,
  Flag,
  Flame,
  FlameKindling,
  Footprints,
  Gem,
  Grid2x2,
  Landmark,
  Megaphone,
  Merge,
  MountainSnow,
  Package,
  Route,
  Shield,
  Shrub,
  Sparkles,
  Swords,
  Target,
  Tent,
  Tornado,
  Trees,
  UtilityPole,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { EngagementScale } from '../../data/scenario'

/** 임무 카드마다 이름에 맞춘 아이콘 */
const MISSION_ICONS: Record<string, LucideIcon> = {
  'supply-drop': Package,
  'hold-position': Shield,
  frontlines: Swords,
  'gather-resources': Gem,
  'divide-and-conquer': Grid2x2,
  'relic-hunt': Sparkles,
  'fire-from-the-sky': Flame,
  'media-blitz': Megaphone,
}

/** 전장 카드는 앞뒤 면의 이름이 달라서 면마다 아이콘을 따로 둔다 */
const BATTLEFIELD_ICONS: Record<string, Record<EngagementScale, LucideIcon>> = {
  acropolis: { standard: Landmark, skirmish: Shrub },
  encounter: { standard: Merge, skirmish: MountainSnow },
  'proving-grounds': { standard: Target, skirmish: FlameKindling },
  breakthrough: { standard: Zap, skirmish: Flag },
  typhoon: { standard: Tornado, skirmish: Trees },
  gauntlet: { standard: Route, skirmish: Tent },
  'bridge-too-close': { standard: Bridge, skirmish: UtilityPole },
  'long-march-for-aiur': { standard: Footprints, skirmish: Droplets },
}

export function MissionIcon({ id, size = 18 }: { id: string; size?: number }) {
  const Icon = MISSION_ICONS[id]
  return Icon ? <Icon className="scenario-icon" size={size} strokeWidth={2} aria-hidden /> : null
}

export function BattlefieldIcon({ id, scale, size = 18 }: { id: string; scale: EngagementScale; size?: number }) {
  const Icon = BATTLEFIELD_ICONS[id]?.[scale]
  return Icon ? <Icon className="scenario-icon" size={size} strokeWidth={2} aria-hidden /> : null
}

/** 임무/전장 구분 없이 카드 아이콘 하나 */
export function ScenarioIcon({
  kind,
  id,
  scale,
  size,
}: {
  kind: 'mission' | 'battlefield'
  id: string
  scale: EngagementScale
  size?: number
}) {
  return kind === 'mission' ? (
    <MissionIcon id={id} size={size} />
  ) : (
    <BattlefieldIcon id={id} scale={scale} size={size} />
  )
}

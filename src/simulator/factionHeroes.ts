/** 진영 카드마다 짝이 맞는 영웅 (영웅 칸이 있는 진영). 고른 로스터는 이 영웅만 넣는다 (여럿이면 그중 하나) */
export const FACTION_HEROES: Record<string, string[]> = {
  "Raynor's Raiders": ['Jim Raynor'],
  'Nova Covert Ops': ['Nova Stealth Mode', 'Nova Assault Mode'],
  "Kerrigan's Swarm": ['Kerrigan'],
  "Zagara's Swarm": ['Zagara'],
  "Stukov's Forces": ['Stukov'],
  Khalai: ['Artanis'],
  Nerazim: ['Zeratul'],
  'Templar Caste': ['Tassadar'],
  "Tal'darim": ['Alarak'],
}

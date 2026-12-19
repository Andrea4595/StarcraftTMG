import type { ChangelogEntry } from './changelog'

/**
 * 시뮬레이터 업데이트 소식(시뮬레이터 준비 화면의 '업데이트 소식'). 로스터 앱의 changelog.ts와 같은 모양이다.
 * 시뮬레이터에서 사용자에게 보이는 변화를 main에 병합할 때 맨 위 날짜 묶음에 한 줄씩 더한다
 * (없으면 새 날짜 묶음을 맨 위에). 맨 위 날짜가 바뀌면 버튼에 '새 소식' 점이 뜬다.
 */
export const SIM_CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-12-19',
    items: [
      { ko: '베타 공개: 로스터 화면 위쪽 🧪 베타 기능에서 들어올 수 있음', en: 'Beta launch: open it from 🧪 Beta features at the top of the roster screen' },
      { ko: "준비 화면에 업데이트 소식과 '업데이트 확인' 버튼", en: "Update news and a 'Check for update' button on the setup screen" },
      { ko: '튜토리얼을 네 장(선공·상성·마커 점수·반응)으로 정리, 버튼에 책 아이콘', en: 'Tutorial trimmed to four chapters (first turn, matchups, marker scoring, reactions); book icon on its button' },
      { ko: 'AI와 연습 한 판이 끝나면 튜토리얼 기준으로 돌아보기', en: 'A short review after a practice game vs the AI, based on the tutorial' },
      { ko: "추천 칸에 '추천대로 두기': 추천한 수를 한 번에 실행", en: "'Play the tip' in the tip box runs the suggested move in one tap" },
      { ko: '상대가 공격·반응·카드 능력을 쓰면 판에서 비추고 작은 창으로 알림', en: 'When the opponent attacks or uses a reaction or card ability, the board highlights it with a small notice' },
      { ko: '돌격 선언 반응 창에 필요 거리·확률, 판에 돌격 길 표시', en: 'Charge reaction window shows the distance needed and the odds; the charge path is drawn on the board' },
      { ko: '사격·돌격으로 못 고르는 적은 판 위 그 자리에 이유 표시', en: "Enemies you can't shoot or charge show why, right on the board" },
      { ko: '새 판 시작 때 임무·전장 카드를 크게 보여 줌', en: 'Mission and deployment cards are shown large when a new game starts' },
      { ko: '다시 보기 링크 공유: 링크를 열면 바로 전체 화면 재생', en: 'Share a replay link that opens straight into full-screen playback' },
    ],
  },
]

import { KeywordSearch } from './KeywordSearch'

/** 화면 아래 고정 바: 키워드 검색. 언어(Ko·En)는 헤더 설정 버튼(SettingsButton)에서 고른다 */
export function LangToggleBar() {
  return (
    <div className="lang-toggle-bar">
      <KeywordSearch />
    </div>
  )
}

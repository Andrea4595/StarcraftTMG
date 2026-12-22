import { useState } from 'react'
import { Moon, Sun, SunMoon } from 'lucide-react'
import { Modal } from '../../components/Modal'
import { Segmented } from '../../components/Segmented'
import { useT } from '../../LangContext'
import { setThemePref, useThemePref, type ThemePref } from '../../theme'

const ICON = { light: Sun, dark: Moon, system: SunMoon } as const

/** 헤더의 화면 테마 버튼. 지금 테마를 해·달 아이콘으로 보여 주고, 누르면 밝게·어둡게·기기 설정 중에 고른다 */
export function ThemeButton() {
  const t = useT()
  const pref = useThemePref()
  const [open, setOpen] = useState(false)
  const Icon = ICON[pref]
  const names: Record<ThemePref, string> = {
    light: t('밝게', 'Light'),
    dark: t('어둡게', 'Dark'),
    system: t('기기 설정', 'System'),
  }
  const label = `${t('화면 테마', 'Theme')}: ${names[pref]}`

  return (
    <>
      <button type="button" className="btn roster-icon-btn theme-btn" onClick={() => setOpen(true)} aria-label={label} title={label}>
        <Icon size={17} aria-hidden="true" />
      </button>

      {open && (
        <Modal title={t('화면 테마', 'Theme')} onClose={() => setOpen(false)} className="modal-panel-narrow">
          <div className="theme-modal">
            <Segmented<ThemePref>
              fill
              label={t('화면 테마', 'Theme')}
              value={pref}
              onChange={setThemePref}
              options={(['light', 'dark', 'system'] as const).map((v) => {
                const I = ICON[v]
                return {
                  value: v,
                  label: (
                    <span className="theme-option">
                      <I size={16} aria-hidden="true" />
                      {names[v]}
                    </span>
                  ),
                }
              })}
            />
            <p className="theme-modal-note">
              {pref === 'system'
                ? t('기기의 다크 모드 설정을 그대로 따릅니다.', "Follows your device's dark mode setting.")
                : t('이 기기에서만 기억합니다. 시뮬레이터도 같은 테마로 보입니다.', 'Saved on this device only. The simulator uses it too.')}
            </p>
          </div>
        </Modal>
      )}
    </>
  )
}

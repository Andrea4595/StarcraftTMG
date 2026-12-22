import { useState } from 'react'
import { Moon, Settings, Sun, SunMoon } from 'lucide-react'
import { Modal } from '../../components/Modal'
import { Segmented } from '../../components/Segmented'
import { useLang, useT, type Lang } from '../../LangContext'
import { setThemePref, useThemePref, type ThemePref } from '../../theme'

const THEME_ICON = { light: Sun, dark: Moon, system: SunMoon } as const

/** 헤더의 설정 버튼. 화면 테마(밝게·어둡게·기기 설정)와 언어(Ko·En)를 고르는 창을 연다 */
export function SettingsButton() {
  const t = useT()
  const { lang, setLang } = useLang()
  const theme = useThemePref()
  const [open, setOpen] = useState(false)
  const themeNames: Record<ThemePref, string> = {
    light: t('밝게', 'Light'),
    dark: t('어둡게', 'Dark'),
    system: t('기기 설정', 'System'),
  }
  const label = t('설정', 'Settings')

  return (
    <>
      <button type="button" className="btn roster-icon-btn settings-btn" onClick={() => setOpen(true)} aria-label={label} title={label}>
        <Settings size={17} aria-hidden="true" />
      </button>

      {open && (
        <Modal title={label} onClose={() => setOpen(false)} className="modal-panel-narrow">
          <div className="settings-modal">
            <section className="settings-section">
              <h3 className="settings-heading">{t('화면 테마', 'Theme')}</h3>
              <Segmented<ThemePref>
                fill
                label={t('화면 테마', 'Theme')}
                value={theme}
                onChange={setThemePref}
                options={(['light', 'dark', 'system'] as const).map((v) => {
                  const I = THEME_ICON[v]
                  return {
                    value: v,
                    label: (
                      <span className="settings-option">
                        <I size={16} aria-hidden="true" />
                        {themeNames[v]}
                      </span>
                    ),
                  }
                })}
              />
              <p className="settings-note">
                {theme === 'system'
                  ? t('기기의 다크 모드 설정을 그대로 따릅니다.', "Follows your device's dark mode setting.")
                  : t('이 기기에서만 기억합니다. 시뮬레이터도 같은 테마로 보입니다.', 'Saved on this device only. The simulator uses it too.')}
              </p>
            </section>

            <section className="settings-section">
              <h3 className="settings-heading">{t('언어', 'Language')}</h3>
              <Segmented<Lang>
                fill
                label={t('언어', 'Language')}
                value={lang}
                onChange={setLang}
                options={[
                  { value: 'ko', label: '한국어 (Ko)' },
                  { value: 'en', label: 'English (En)' },
                ]}
              />
            </section>
          </div>
        </Modal>
      )}
    </>
  )
}

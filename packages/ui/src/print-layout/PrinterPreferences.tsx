import { useEffect, useState, type ReactElement } from 'react'
import type { Lang } from '@genoffice/i18n'
import { printLayoutText } from '../strings-print-layout'
import './print-layout.css'

/** Opens the driver's own settings window ('' = OS default printer); see `PrintLayoutBridge`. */
export type OpenPrinterPreferences = (
  deviceName: string,
) => Promise<{ ok: true } | { ok: false; error: string }>

export interface PrinterPreferencesProps {
  lang: Lang
  /** absent where the system has no such window (macOS, Linux): nothing is drawn */
  onOpen?: OpenPrinterPreferences | undefined
  /** the chosen in-app printer; null while the system print dialog is chosen */
  deviceName: string | null
  onUseSystemDialog: () => void
  disabled?: boolean | undefined
}

/**
 * The way to what only the printer driver knows (stapling, trays, punching):
 * its own settings window, which keeps what is picked there for every program,
 * or the system print dialog for this one job.
 */
export function PrinterPreferences(props: PrinterPreferencesProps): ReactElement | null {
  const { lang, onOpen, deviceName, onUseSystemDialog, disabled = false } = props
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [deviceName])
  if (!onOpen) return null
  if (deviceName === null) {
    return (
      <p className="gs-pl-hint" data-print="system-printer-hint">
        {printLayoutText(lang, 'printerPreferencesSystemHint')}
      </p>
    )
  }
  const open = () => {
    setFailed(false)
    onOpen(deviceName).then(
      (result) => setFailed(!result.ok),
      () => setFailed(true),
    )
  }
  return (
    <div className="gs-pl-printer-prefs">
      <button
        type="button"
        className="gs-pl-btn"
        data-print="printer-preferences"
        disabled={disabled}
        onClick={open}
      >
        {printLayoutText(lang, 'printerPreferences')}
      </button>
      {failed && (
        <p className="gs-pl-issue" role="alert" data-print="printer-preferences-failed">
          {printLayoutText(lang, 'printerPreferencesFailed')}
        </p>
      )}
      <p className="gs-pl-hint">{printLayoutText(lang, 'printerPreferencesHint')}</p>
      <button
        type="button"
        className="gs-pl-link"
        data-print="use-system-dialog"
        disabled={disabled}
        onClick={onUseSystemDialog}
      >
        {printLayoutText(lang, 'printerPreferencesOnce')}
      </button>
    </div>
  )
}

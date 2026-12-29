// Google Drive's settings page: connecting, what the AI may do with the files, the copies here.
import { useCallback, useState } from 'react'
import {
  clearDriveCopies,
  connectDrive,
  disconnectDrive,
  setDriveAiAccess,
  setDriveTrainingAck,
  type DriveState,
} from '@genoffice/mobile-bridge/drive'
import type { AppPlatform } from '@genoffice/mobile-bridge/home'
import { DriveIcon } from '../../components/icons/drive'
import { Button, iconPx, SettingsGroup, SwitchRow } from '../../ds'
import { driveErrorKey, setDriveState } from '../../home/drive/driveStore'
import type { HomeHost } from '../../home/homeHost'
import { useMobileLocale, type MobileStringKey } from '../../i18n'
import { formatBytes } from './homeSettingsModel'
import { SettingsConfirm } from './SettingsConfirm'
import './homeSettings.css'

export interface DriveSectionProps {
  readonly host: HomeHost
  readonly drive: DriveState
  readonly aiEnabled: boolean
  readonly platform?: AppPlatform | undefined
  /** The open document: its copy stays when the others are cleared. */
  readonly openSessionId?: string | undefined
}

export function DriveSection({
  host,
  drive,
  aiEnabled,
  platform,
  openSessionId,
}: DriveSectionProps) {
  const { t, lang } = useMobileLocale()
  const client = host.client
  const [busy, setBusy] = useState<'connect' | 'other' | null>(null)
  const [failed, setFailed] = useState<MobileStringKey | null>(null)
  const [leaving, setLeaving] = useState(false)

  const run = async (what: 'connect' | 'other', step: () => Promise<DriveState>) => {
    if (busy) return
    setBusy(what)
    setFailed(null)
    try {
      setDriveState(await step())
    } catch (err) {
      setFailed(driveErrorKey(err))
    } finally {
      setBusy(null)
    }
  }

  const stay = useCallback(() => setLeaving(false), [])
  const leave = async () => {
    await run('other', () => disconnectDrive(client))
    setLeaving(false)
  }

  const alert = failed ?? (drive.expired ? 'driveExpired' : null)
  const training = (
    <SettingsGroup title={t('driveTrainingTitle')} note={t('driveTrainingBody')}>
      <SwitchRow
        title={t('driveTrainingAck')}
        checked={drive.trainingAck}
        disabled={busy !== null}
        onChange={(on) => void run('other', () => setDriveTrainingAck(client, on))}
        testId="settings-drive-training"
      />
      {drive.connected && aiEnabled && (
        <SwitchRow
          title={t('driveAiAccess')}
          hint={t('driveAiAccessDesc')}
          checked={drive.aiAccess}
          disabled={busy !== null || !drive.trainingAck}
          onChange={(on) => void run('other', () => setDriveAiAccess(client, on))}
          testId="settings-drive-ai"
        />
      )}
    </SettingsGroup>
  )

  return (
    <>
      {!drive.connected && <p className="mobile-muted">{t('driveDesc')}</p>}
      {alert && (
        <div className="mobile-inline-alert" role="alert" data-testid="settings-drive-alert">
          <p className="mobile-alert-text">{t(alert)}</p>
        </div>
      )}
      {drive.connected ? (
        <>
          <SettingsGroup title={t('driveConnection')} note={t('driveDisconnectNote')}>
            <div className="mobile-set-row">
              <span className="ds-list-row-leading">
                <DriveIcon size={iconPx('m')} />
              </span>
              <span className="ds-row-text">
                <span className="mobile-set-label">{drive.name || t('driveTitle')}</span>
                {drive.email && <span className="ds-row-hint">{drive.email}</span>}
              </span>
              <Button
                variant="danger"
                disabled={busy !== null}
                onClick={() => setLeaving(true)}
                data-testid="settings-drive-disconnect"
              >
                {t('driveDisconnect')}
              </Button>
            </div>
          </SettingsGroup>
          {training}
        </>
      ) : (
        <>
          {training}
          <Button
            variant="primary"
            wide
            busy={busy === 'connect'}
            disabled={!drive.trainingAck}
            onClick={() => void run('connect', () => connectDrive(client))}
            data-testid="settings-drive-connect"
          >
            {t('driveConnect')}
          </Button>
        </>
      )}
      {drive.copiesBytes > 0 && (
        <SettingsGroup title={t('driveCopies')} note={t('driveCopiesHint')}>
          <div className="mobile-set-row">
            <span className="ds-row-text">
              <span className="mobile-set-label">{formatBytes(drive.copiesBytes, lang)}</span>
              {drive.waiting > 0 && (
                <span className="ds-row-hint">{`${t('driveWaiting')} (${drive.waiting})`}</span>
              )}
            </span>
            <Button
              disabled={busy !== null}
              onClick={() => void run('other', () => clearDriveCopies(client, openSessionId))}
              data-testid="settings-drive-clear"
            >
              {t('driveClear')}
            </Button>
          </div>
        </SettingsGroup>
      )}
      <SettingsConfirm
        open={leaving}
        title={t('driveDisconnect')}
        body={t('driveDisconnectNote')}
        actionLabel={t('driveDisconnect')}
        busy={busy !== null}
        {...(platform ? { platform } : {})}
        onConfirm={() => void leave()}
        onCancel={stay}
      />
    </>
  )
}

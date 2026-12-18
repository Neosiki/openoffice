/**
 * Solar Free's screens on the phone (decision 0239): the card at the top of
 * Settings → AI and the start sheet the card and the AI sheet both open. The
 * notice, the two optional boxes and the terms line are `@genoffice/ui`'s own
 * parts, so the wording is PC's; this file only lays them out for a phone.
 */
import { Button, StickyActions } from '../ds'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  FREE_PARTNER_OFF_STATUS,
  FREE_SOLAR_NAME,
  type FreePartnerStatus,
  type FreePartnerStopCode,
} from '@genoffice/ai-provider/browser'
import {
  FreeSolarConsent,
  FreeSolarNotice,
  FreeSolarTermsLine,
  aiSubscriptionText,
  formatAiResetTime,
  freeSolarStopText,
} from '@genoffice/ui'
import { Sheet } from '../components/Sheet'
import { useMobileLocale } from '../i18n'
import { disableMobileFreeSolar, mobileFreeSolarBridge } from './freeSolar'
import './FreeSolarParts.css'

/** Where Solar Free stands, followed live; `refresh` asks for today's count once on mount */
function useFreeSolarStatus(refresh: boolean): FreePartnerStatus {
  const [status, setStatus] = useState<FreePartnerStatus>(FREE_PARTNER_OFF_STATUS)
  // the AI state makes the client after the first paint: follow it once it is there
  const present = mobileFreeSolarBridge() !== undefined
  useEffect(() => {
    const bridge = mobileFreeSolarBridge()
    if (!bridge) return
    let live = true
    const off = bridge.onChanged((next) => {
      if (live) setStatus(next)
    })
    void bridge.status(refresh).then((next) => {
      if (live) setStatus(next)
    })
    return () => {
      live = false
      off()
    }
  }, [refresh, present])
  return status
}

export interface FreeSolarStartSheetProps {
  readonly open: boolean
  /** the start button's label; the terms line names the same button */
  readonly button: string
  readonly onClose: () => void
  /** Solar Free is on and in use */
  readonly onStarted: () => void
}

/**
 * What the person sees before Solar Free is turned on: the notice and the two
 * optional boxes scroll, the terms line and the start button stay below them.
 * Nothing is sent before the button is pressed; closing the sheet while it is
 * starting takes the press back.
 */
export function FreeSolarStartSheet({
  open,
  button,
  onClose,
  onStarted,
}: FreeSolarStartSheetProps) {
  const { t, lang } = useMobileLocale()
  const [starting, setStarting] = useState(false)
  const [failed, setFailed] = useState<FreePartnerStopCode | null>(null)
  const attemptRef = useRef(0)
  const bridge = open ? mobileFreeSolarBridge() : undefined

  const close = useCallback(() => {
    if (starting) {
      attemptRef.current += 1
      setStarting(false)
      void disableMobileFreeSolar()
    }
    setFailed(null)
    onClose()
  }, [starting, onClose])

  if (!bridge) return null

  const start = async () => {
    const attempt = ++attemptRef.current
    setFailed(null)
    setStarting(true)
    const result = await bridge.enable()
    if (attempt !== attemptRef.current) return
    setStarting(false)
    if (result.ok) onStarted()
    else setFailed(result.code)
  }

  const sheet = (
    <Sheet
      open={open}
      title={aiSubscriptionText(lang, 'freeSolarStartTitle')}
      closeLabel={t('cancel')}
      onClose={close}
      initialDetent="large"
      testId="free-solar-start-sheet"
    >
      <div className="m-free-solar-sheet">
        <p className="m-free-solar-desc">{aiSubscriptionText(lang, 'freeSolarStartBody')}</p>
        <div className="ai-sub-start-terms">
          <FreeSolarNotice lang={lang} bridge={bridge} />
          <FreeSolarConsent lang={lang} bridge={bridge} disabled={starting} driveNote={false} />
        </div>
        <StickyActions>
          {failed && (
            <p className="m-free-solar-problem" role="alert" data-testid="free-solar-start-failed">
              {freeSolarStopText(lang, failed)}
            </p>
          )}
          {/* the app's own line beside the terms, not part of the versioned notice and consents */}
          <p className="ai-sub-terms-text" data-testid="free-solar-age">
            {aiSubscriptionText(lang, 'freeSolarAdultsOnly')}
          </p>
          <FreeSolarTermsLine lang={lang} bridge={bridge} button={button} />
          <Button
            variant="primary"
            wide
            busy={starting}
            busyLabel={aiSubscriptionText(lang, 'freeSolarStarting')}
            onClick={() => void start()}
            data-testid="free-solar-start"
          >
            {button}
          </Button>
        </StickyActions>
      </div>
    </Sheet>
  )
  return typeof document === 'undefined' ? sheet : createPortal(sheet, document.body)
}

export interface FreeSolarCardProps {
  /** the group's title, above the name */
  readonly heading: string
  /** Solar Free is the AI in use */
  readonly inUse: boolean
  readonly onUse: () => void
}

/**
 * The first card of Settings → AI. Off: what it is and [Turn on], which opens
 * the start sheet. On: today's count, the folded notice, the two optional
 * boxes and [Turn off]; [Use] while another AI is in use.
 */
export function FreeSolarCard({ heading, inUse, onUse }: FreeSolarCardProps) {
  const { t, lang } = useMobileLocale()
  const status = useFreeSolarStatus(true)
  const [startOpen, setStartOpen] = useState(false)
  const closeStart = useCallback(() => setStartOpen(false), [])
  const bridge = mobileFreeSolarBridge()
  if (!bridge) return null
  const text = (key: Parameters<typeof aiSubscriptionText>[1]) => aiSubscriptionText(lang, key)
  const stop = status.on ? status.stopped : undefined

  return (
    <div
      className="mobile-card m-free-solar"
      data-testid="settings-free-solar"
      data-state={status.on ? 'on' : 'off'}
    >
      <h3 className="mobile-card-subtitle">{heading}</h3>
      <div className="m-free-solar-head">
        <span className="m-free-solar-name">{FREE_SOLAR_NAME}</span>
        {status.on && (
          <span
            className={inUse ? 'mobile-badge mobile-badge-ok' : 'mobile-badge'}
            data-testid="free-solar-state"
          >
            {text(inUse ? 'freeSolarStatusInUse' : 'freeSolarStatusOn')}
          </span>
        )}
      </div>
      {status.on ? (
        <>
          {status.quota && (
            <p className="m-free-solar-quota" data-testid="free-solar-quota">
              {aiSubscriptionText(lang, 'freeSolarQuotaLine', {
                remaining: status.quota.remaining,
                limit: status.quota.limit,
              })}
            </p>
          )}
          {stop && (
            <p className="m-free-solar-problem" role="alert" data-testid="free-solar-problem">
              {freeSolarStopText(
                lang,
                stop.code,
                stop.until !== undefined ? formatAiResetTime(lang, stop.until) : undefined,
              )}
            </p>
          )}
          <p className="m-free-solar-by">{text('freeSolarProvidedBy')}</p>
          <FreeSolarNotice lang={lang} bridge={bridge} folded />
          <FreeSolarConsent lang={lang} bridge={bridge} driveNote={false} />
          <div className="m-free-solar-actions">
            {!inUse && (
              <Button variant="secondary" onClick={onUse} data-testid="free-solar-use">
                {t('aiCustomUse')}
              </Button>
            )}
            <Button
              variant="ghost"
              className="mobile-btn-danger-text"
              onClick={() => void disableMobileFreeSolar()}
              data-testid="free-solar-turn-off"
            >
              {text('freeSolarTurnOff')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="m-free-solar-desc">{text('freeSolarDesc')}</p>
          <p className="m-free-solar-by">{text('freeSolarProvidedBy')}</p>
          <div className="m-free-solar-actions">
            <Button
              variant="primary"
              onClick={() => setStartOpen(true)}
              data-testid="free-solar-turn-on"
            >
              {text('freeSolarTurnOn')}
            </Button>
          </div>
        </>
      )}
      <FreeSolarStartSheet
        open={startOpen}
        button={text('freeSolarTurnOn')}
        onClose={closeStart}
        onStarted={closeStart}
      />
    </div>
  )
}

import { useEffect, useState } from 'react'
import type {
  WebDavAddFailure,
  WebDavCertificate,
  WebDavKeptCopies,
  WebDavServerInfo,
} from '../../shared/webdav-api'
import { webdavUiText, type WebDavStringKey } from './i18n/strings-webdav'
import { useI18n } from './locale'
import { useWebDavServers } from './webdav-state'
import './drive.css'

const FAILURE_KEYS: Record<WebDavAddFailure, WebDavStringKey> = {
  url: 'webdavErrUrl',
  insecure: 'webdavErrInsecure',
  auth: 'webdavErrAuth',
  'not-found': 'webdavErrNotFound',
  forbidden: 'webdavErrForbidden',
  certificate: 'webdavErrCertificate',
  network: 'webdavErrNetwork',
  limit: 'webdavErrLimit',
}

/** A server that wants a password this PC does not hold, or refused the one it has: asks for it again */
function PasswordAgain({ server }: { server: WebDavServerInfo }) {
  const { lang } = useI18n()
  const t = (key: WebDavStringKey) => webdavUiText(lang, key)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<WebDavStringKey | null>(null)
  const api = window.aiOfficeWebDav
  if (!api) return null
  return (
    <div className="set-intg-confirm set-webdav-form">
      <div className="set-field-desc set-intg-warn">
        {t(server.refused ? 'webdavPasswordRefused' : 'webdavNeedPassword')}
      </div>
      <div className="set-drive-row">
        <input
          className="set-input"
          type="password"
          autoComplete="off"
          value={password}
          aria-label={t('webdavFieldPassword')}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button
          className="set-btn set-btn-primary"
          disabled={busy || !password}
          onClick={async () => {
            setBusy(true)
            setFailure(null)
            const result = await api
              .setPassword(server.id, password)
              .catch(() => ({ ok: false as const, reason: 'network' as const }))
            setBusy(false)
            if (result.ok) setPassword('')
            else setFailure(FAILURE_KEYS[result.reason])
          }}
        >
          {t('webdavSave')}
        </button>
      </div>
      {failure && <div className="set-field-desc set-intg-warn">{t(failure)}</div>}
    </div>
  )
}

/** The certificate as the person compares it with the server's own screen, and the choice to trust it */
function CertificateQuestion({
  certificate,
  changed,
  busy,
  onTrust,
}: {
  certificate: WebDavCertificate
  /** the server showed another one before */
  changed: boolean
  busy: boolean
  onTrust: () => void
}) {
  const { lang } = useI18n()
  const t = (key: WebDavStringKey) => webdavUiText(lang, key)
  return (
    <div className="set-webdav-cert" role="alert" data-testid="webdav-certificate">
      <div className="set-field-desc set-intg-warn">
        {t(changed ? 'webdavCertChanged' : 'webdavCertTitle')}
      </div>
      <div className="set-field-desc">
        {changed ? null : `${t('webdavCertNormal')} `}
        {t('webdavCertBody')}
      </div>
      <dl>
        <dt>{t('webdavCertFingerprint')}</dt>
        <dd dir="ltr" className="set-webdav-fingerprint">
          {certificate.fingerprintHex}
        </dd>
        <dt>{t('webdavCertIssuer')}</dt>
        <dd>{certificate.issuer || '–'}</dd>
        <dt>{t('webdavCertExpires')}</dt>
        <dd>
          {certificate.expires ? new Date(certificate.expires).toLocaleDateString(lang) : '–'}
        </dd>
      </dl>
      <div className="set-drive-row">
        <button type="button" className="set-btn" disabled={busy} onClick={onTrust}>
          {busy ? t('webdavChecking') : t('webdavCertTrust')}
        </button>
      </div>
    </div>
  )
}

/** A saved server whose certificate this PC does not trust: shows the one it has now */
function CertificateAgain({ server }: { server: WebDavServerInfo }) {
  const { lang } = useI18n()
  const [certificate, setCertificate] = useState<WebDavCertificate | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<WebDavStringKey | null>(null)
  const api = window.aiOfficeWebDav
  const id = server.id
  useEffect(() => {
    let live = true
    void api?.certificate(id).then(
      (found) => {
        if (!live) return
        setCertificate(found)
        if (!found) setFailure('webdavErrCertificate')
      },
      () => live && setFailure('webdavErrCertificate'),
    )
    return () => {
      live = false
    }
  }, [api, id])
  if (!api) return null
  return (
    <div className="set-intg-confirm set-webdav-form">
      {certificate && (
        <CertificateQuestion
          certificate={certificate}
          changed={server.trustsCertificate}
          busy={busy}
          onTrust={async () => {
            setBusy(true)
            setFailure(null)
            const result = await api
              .trustCertificate(id, certificate.fingerprint)
              .catch(() => ({ ok: false as const, reason: 'network' as const }))
            setBusy(false)
            if (result.ok) return
            if ('certificate' in result && result.certificate) setCertificate(result.certificate)
            else setFailure(FAILURE_KEYS[result.reason])
          }}
        />
      )}
      {failure && (
        <div className="set-field-desc set-intg-warn" role="alert">
          {webdavUiText(lang, failure)}
        </div>
      )}
    </div>
  )
}

/**
 * Settings → Integrations: the WebDAV servers. Add one with its address, user
 * name and password (checked against the server before it is saved), see the
 * saved ones, remove one. The password goes to the main process and never
 * comes back.
 */
export function WebDavSettingsCard() {
  const { lang } = useI18n()
  const t = (key: WebDavStringKey, params?: Record<string, string>) =>
    webdavUiText(lang, key, params)
  const servers = useWebDavServers()
  const api = window.aiOfficeWebDav
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [allowInsecure, setAllowInsecure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<WebDavStringKey | null>(null)
  /** the certificate of the server being added, while the person has not trusted it */
  const [certificate, setCertificate] = useState<WebDavCertificate | null>(null)
  /** one was trusted here already and the server showed another */
  const [certificateChanged, setCertificateChanged] = useState(false)
  /** the fingerprint trusted for this address, kept while a wrong password is corrected */
  const [trusted, setTrusted] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  /** what removing the server being confirmed leaves on this PC */
  const [kept, setKept] = useState<WebDavKeptCopies | null>(null)

  if (!api || !servers) return null

  const insecure = /^http:\/\//i.test(url.trim())

  const reset = () => {
    setAdding(false)
    setName('')
    setUrl('')
    setUsername('')
    setPassword('')
    setAllowInsecure(false)
    setFailure(null)
    setCertificate(null)
    setTrusted(null)
  }

  const submit = async (trustCertificate: string | null) => {
    setBusy(true)
    setFailure(null)
    const result = await api
      .add({
        name,
        url,
        username,
        password,
        allowInsecure,
        ...(trustCertificate ? { trustCertificate } : {}),
      })
      .catch(() => ({ ok: false as const, reason: 'network' as const }))
    setBusy(false)
    if (result.ok) return reset()
    if ('certificate' in result && result.certificate) {
      setCertificateChanged(trustCertificate !== null)
      setTrusted(null)
      setCertificate(result.certificate)
      return
    }
    setCertificate(null)
    setTrusted(trustCertificate)
    setFailure(FAILURE_KEYS[result.reason])
  }

  return (
    <section className="set-intg-part set-drive" data-testid="webdav-settings">
      <h4 className="set-pane-subtitle">{t('webdavNav')}</h4>
      <div className="set-field-desc set-intg-lead">{t('webdavDesc')}</div>

      {servers.length === 0 && <div className="set-field-desc">{t('webdavNoServers')}</div>}
      {servers.map((server) => (
        <div key={server.id} className="set-intg-part">
          <div className="set-drive-row">
            <span className="set-drive-account">
              {server.name} · {server.url}
              {server.username ? ` · ${server.username}` : ''}
            </span>
            {removing === server.id ? null : (
              <button
                className="set-btn"
                onClick={() => {
                  setKept(null)
                  setRemoving(server.id)
                  void api.keptCopies(server.id).then(
                    (found) => setKept(found),
                    () => {},
                  )
                }}
              >
                {t('webdavRemove')}
              </button>
            )}
          </div>
          {server.insecure && (
            <div className="set-field-desc set-intg-warn">{t('webdavInsecureWarn')}</div>
          )}
          {(!server.hasPassword || server.refused) && <PasswordAgain server={server} />}
          {server.trustsCertificate && !server.distrusted && (
            <div className="set-field-desc">{t('webdavCertTrusted')}</div>
          )}
          {server.distrusted && <CertificateAgain server={server} />}
          {server.hasPassword && !server.persisted && !server.open && (
            <div className="set-field-desc set-intg-warn">{t('webdavNotPersisted')}</div>
          )}
          {removing === server.id && (
            <div className="set-intg-confirm">
              <div className="set-field-desc">{t('webdavRemoveConfirm')}</div>
              {kept && kept.count > 0 && kept.folder && (
                <div className="set-field-desc set-intg-warn" data-testid="webdav-remove-kept">
                  {t('webdavRemoveKept', { count: String(kept.count), folder: kept.folder })}
                </div>
              )}
              <div className="set-drive-row">
                <button
                  className="set-btn"
                  onClick={() => {
                    setRemoving(null)
                    void api.remove(server.id)
                  }}
                >
                  {t('webdavRemoveYes')}
                </button>
                <button className="set-btn" onClick={() => setRemoving(null)}>
                  {t('webdavCancel')}
                </button>
              </div>
            </div>
          )}
        </div>
      ))}

      {adding ? (
        <form
          className="set-intg-confirm set-webdav-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy) void submit(trusted)
          }}
        >
          <label className="set-field-desc">
            {t('webdavFieldName')}
            <input
              className="set-input"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="set-field-desc">
            {t('webdavFieldUrl')}
            <input
              className="set-input"
              type="url"
              value={url}
              placeholder="https://cloud.example.com/remote.php/dav/files/me"
              autoComplete="off"
              onChange={(e) => {
                setUrl(e.target.value)
                setCertificate(null)
                setTrusted(null)
              }}
            />
          </label>
          <label className="set-field-desc">
            {t('webdavFieldUser')}
            <input
              className="set-input"
              value={username}
              autoComplete="off"
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label className="set-field-desc">
            {t('webdavFieldPassword')}
            <input
              className="set-input"
              type="password"
              value={password}
              autoComplete="off"
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <div className="set-field-desc">{t('webdavUserHint')}</div>
          {insecure && (
            <>
              <div className="set-field-desc set-intg-warn">{t('webdavInsecureWarn')}</div>
              <label className="set-drive-toggle">
                <input
                  type="checkbox"
                  checked={allowInsecure}
                  onChange={(e) => setAllowInsecure(e.target.checked)}
                />
                <span className="set-drive-toggle-title">{t('webdavInsecureConfirm')}</span>
              </label>
            </>
          )}
          <div className="set-drive-row">
            <button
              type="submit"
              className="set-btn set-btn-primary"
              disabled={busy || !url.trim() || (insecure && !allowInsecure)}
            >
              {busy ? t('webdavChecking') : t('webdavSave')}
            </button>
            <button type="button" className="set-btn" onClick={reset} disabled={busy}>
              {t('webdavCancel')}
            </button>
          </div>
          {certificate && (
            <CertificateQuestion
              certificate={certificate}
              changed={certificateChanged}
              busy={busy}
              onTrust={() => void submit(certificate.fingerprint)}
            />
          )}
          {failure && (
            <div className="set-field-desc set-intg-warn" role="alert">
              {t(failure)}
            </div>
          )}
        </form>
      ) : (
        <div className="set-drive-row">
          <button className="set-btn set-btn-primary" onClick={() => setAdding(true)}>
            {t('webdavAdd')}
          </button>
        </div>
      )}
      <div className="set-field-desc">{t('webdavPrivacy')}</div>
    </section>
  )
}

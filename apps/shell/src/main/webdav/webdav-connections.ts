/**
 * The network sessions WebDAV requests go through. They are apart from the
 * app's own session, keep no cookies and no HTTP cache, and are where a
 * certificate the person checked and trusted is accepted.
 *
 * - No cache: a server that sends only `Last-Modified` lets a cache answer for
 *   a while on its own, and a file someone changed would open as it was.
 * - Trust is for one certificate on one host. Any other certificate that the
 *   system does not vouch for ends the connection before the sign-in is sent.
 */
import type { Session } from 'electron'
import type { FetchLike } from '@genoffice/webdav'
import type { WebDavCertificate } from '../../shared/webdav-api'

/** What `setCertificateVerifyProc` hands over, as far as it is used here */
export interface CertificateRequest {
  hostname: string
  certificate: {
    fingerprint: string
    subjectName: string
    issuerName: string
    validExpiry: number
  }
  errorCode: number
}

/** Chromium's codes for "accept" and "use your own verdict" */
const ACCEPT = 0
const CHROMIUM_VERDICT = -3

/**
 * The refusals a person may answer: a name that does not match (-200), a date
 * (-201) and an unknown issuer (-202), which is what a NAS that signed its own
 * certificate gives. A revoked or malformed certificate is never offered.
 */
const ANSWERABLE = new Set([-200, -201, -202])

const FINGERPRINT = /^sha256\/[A-Za-z0-9+/]{43}=$/

export function isFingerprint(value: unknown): value is string {
  return typeof value === 'string' && FINGERPRINT.test(value)
}

/** "sha256/…" (base64) as the colon-separated hex that browsers and NAS screens show */
export function fingerprintHex(fingerprint: string): string {
  const hex = Buffer.from(fingerprint.slice('sha256/'.length), 'base64').toString('hex')
  return (hex.toUpperCase().match(/../g) ?? []).join(':')
}

/** The host as Chromium names it in a certificate request: no brackets around IPv6 */
export function hostOf(url: string): string {
  return new URL(url).hostname.replace(/^\[|\]$/g, '')
}

export function certificateVerdict(
  request: CertificateRequest,
  host: string,
  trusted: string | null,
): typeof ACCEPT | typeof CHROMIUM_VERDICT {
  return trusted !== null &&
    request.hostname === host &&
    ANSWERABLE.has(request.errorCode) &&
    request.certificate.fingerprint === trusted
    ? ACCEPT
    : CHROMIUM_VERDICT
}

/** The refused certificate as the screen shows it, or null when trusting it is not offered */
export function offeredCertificate(request: CertificateRequest): WebDavCertificate | null {
  if (!ANSWERABLE.has(request.errorCode)) return null
  const { fingerprint, subjectName, issuerName, validExpiry } = request.certificate
  if (!isFingerprint(fingerprint)) return null
  const time = new Date(validExpiry * 1000)
  return {
    fingerprint,
    fingerprintHex: fingerprintHex(fingerprint),
    subject: subjectName.slice(0, 200),
    issuer: issuerName.slice(0, 200),
    expires: Number.isNaN(time.getTime()) ? '' : time.toISOString(),
  }
}

export interface Connection {
  fetch: FetchLike
  /** the certificate that ended the last request, if the person may choose to trust it */
  refused: () => WebDavCertificate | null
}

export class WebDavConnections {
  private checks = 0

  constructor(
    private readonly openSession: (partition: string, options: { cache: boolean }) => Session,
  ) {}

  /** For a saved server: one session for each host and trusted certificate, so a verdict never carries over */
  forServer(url: string, trusted: string | null): FetchLike {
    const host = hostOf(url)
    return this.connect(`webdav-server ${host} ${trusted ?? 'none'}`, host, trusted).fetch
  }

  /**
   * For a check the person started. Its session is new each time: Chromium
   * remembers its verdict on a certificate and would not hand it over again.
   */
  forCheck(url: string, trusted: string | null): Connection {
    this.checks += 1
    return this.connect(`webdav-check ${this.checks}`, hostOf(url), trusted)
  }

  private connect(partition: string, host: string, trusted: string | null): Connection {
    const session = this.openSession(partition, { cache: false })
    // a new session fetches spelling dictionaries from Google on its own; this one is for the server only
    session.setSpellCheckerLanguages([])
    session.setSpellCheckerEnabled(false)
    let refused: WebDavCertificate | null = null
    session.setCertificateVerifyProc((request, callback) => {
      const verdict = certificateVerdict(request, host, trusted)
      // only the server's own answer counts, whatever else goes through this session
      if (request.hostname === host) {
        refused = verdict === ACCEPT ? null : offeredCertificate(request)
      }
      callback(verdict)
    })
    return {
      // no cookies: with the session cookie of an earlier sign-in, a server takes a wrong password
      fetch: (url, init) => session.fetch(url, { ...init, credentials: 'omit' }),
      refused: () => refused,
    }
  }
}

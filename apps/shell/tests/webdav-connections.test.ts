import type { Session } from 'electron'
import { describe, expect, it } from 'vitest'
import {
  WebDavConnections,
  certificateVerdict,
  fingerprintHex,
  hostOf,
  isFingerprint,
  offeredCertificate,
  type CertificateRequest,
} from '../src/main/webdav/webdav-connections'

const fingerprint = (byte: number) => `sha256/${Buffer.alloc(32, byte).toString('base64')}`

const request = (over: Partial<CertificateRequest> = {}, byte = 1): CertificateRequest => ({
  hostname: '192.168.0.5',
  certificate: {
    fingerprint: fingerprint(byte),
    subjectName: 'synology',
    issuerName: 'synology',
    validExpiry: 1_801_239_827,
  },
  errorCode: -202,
  ...over,
})

type Verify = (request: CertificateRequest, callback: (verdict: number) => void) => void

/** A stand-in for Electron's sessions: keeps what was asked of each */
function sessions() {
  const made: {
    partition: string
    cache: boolean
    verify: Verify
    inits: RequestInit[]
    languages?: string[]
  }[] = []
  const open = (partition: string, options: { cache: boolean }) => {
    const entry = {
      partition,
      cache: options.cache,
      inits: [] as RequestInit[],
    } as (typeof made)[0]
    made.push(entry)
    return {
      setCertificateVerifyProc: (verify: Verify) => (entry.verify = verify),
      setSpellCheckerLanguages: (languages: string[]) => (entry.languages = languages),
      setSpellCheckerEnabled: () => {},
      fetch: async (_url: string, init: RequestInit) => {
        entry.inits.push(init)
        return new Response('ok')
      },
    } as unknown as Session
  }
  const ask = (index: number, req: CertificateRequest) => {
    let verdict = NaN
    made[index]!.verify(req, (v) => (verdict = v))
    return verdict
  }
  return { made, connections: new WebDavConnections(open), ask }
}

describe('the verdict on a certificate', () => {
  it('accepts only the trusted certificate, on its own host', () => {
    const trusted = fingerprint(1)
    expect(certificateVerdict(request(), '192.168.0.5', trusted)).toBe(0)
    expect(certificateVerdict(request({}, 2), '192.168.0.5', trusted)).toBe(-3)
    expect(certificateVerdict(request({ hostname: 'evil.example' }), '192.168.0.5', trusted)).toBe(
      -3,
    )
    expect(certificateVerdict(request(), '192.168.0.5', null)).toBe(-3)
  })

  it('never accepts or offers a revoked or malformed certificate, trusted before or not', () => {
    for (const errorCode of [-206, -207, -208, -211]) {
      const bad = request({ errorCode })
      expect(certificateVerdict(bad, '192.168.0.5', fingerprint(1))).toBe(-3)
      expect(offeredCertificate(bad)).toBeNull()
    }
  })

  it('shows the fingerprint as browsers and NAS screens do', () => {
    // openssl x509 -fingerprint -sha256 and Electron's own value for the same certificate
    expect(fingerprintHex('sha256/95Wa26UvRxTXK9px+AdrvlElCkuASWzgIrJKLbRw0nM=')).toBe(
      'F7:95:9A:DB:A5:2F:47:14:D7:2B:DA:71:F8:07:6B:BE:51:25:0A:4B:80:49:6C:E0:22:B2:4A:2D:B4:70:D2:73',
    )
    expect(offeredCertificate(request())).toMatchObject({
      fingerprint: fingerprint(1),
      issuer: 'synology',
      expires: new Date(1_801_239_827_000).toISOString(),
    })
  })

  it('knows a fingerprint from anything else', () => {
    expect(isFingerprint(fingerprint(7))).toBe(true)
    for (const bad of ['', 'sha256/', 'sha1/AAAA', `${fingerprint(7)} `, null, 5]) {
      expect(isFingerprint(bad)).toBe(false)
    }
  })

  it('names an IPv6 host the way a certificate request does', () => {
    expect(hostOf('https://[fd00::5]:5006/dav')).toBe('fd00::5')
    expect(hostOf('https://NAS.local/dav')).toBe('nas.local')
  })
})

describe('the sessions requests go through', () => {
  it('keeps no HTTP cache and sends no cookies', async () => {
    const { made, connections } = sessions()
    const fetch = connections.forServer('https://192.168.0.5:5006/dav', null)
    await fetch('https://192.168.0.5:5006/dav', { method: 'PROPFIND', credentials: 'include' })
    expect(made[0]!.cache).toBe(false)
    // or the session would fetch spelling dictionaries from Google
    expect(made[0]!.languages).toEqual([])
    expect(made[0]!.inits[0]).toMatchObject({ method: 'PROPFIND', credentials: 'omit' })
  })

  it('keeps servers with another host or another trusted certificate apart', () => {
    const { made, connections } = sessions()
    connections.forServer('https://a.local/dav', fingerprint(1))
    connections.forServer('https://a.local/dav', fingerprint(2))
    connections.forServer('https://b.local/dav', fingerprint(1))
    connections.forServer('https://a.local/dav', null)
    expect(new Set(made.map((m) => m.partition)).size).toBe(4)
  })

  it('checks in a new session each time and tells which certificate was refused', () => {
    const { made, connections, ask } = sessions()
    const first = connections.forCheck('https://192.168.0.5:5006/dav', null)
    expect(first.refused()).toBeNull()
    expect(ask(0, request())).toBe(-3)
    expect(first.refused()?.fingerprint).toBe(fingerprint(1))
    // something else through the same session does not wipe it
    ask(0, request({ hostname: 'other.example', errorCode: 0 }, 9))
    expect(first.refused()?.fingerprint).toBe(fingerprint(1))
    const second = connections.forCheck('https://192.168.0.5:5006/dav', fingerprint(1))
    expect(made[1]!.partition).not.toBe(made[0]!.partition)
    expect(ask(1, request())).toBe(0)
    expect(second.refused()).toBeNull()
    // swapped for another: refused, and shown as the new one
    expect(ask(1, request({}, 2))).toBe(-3)
    expect(second.refused()?.fingerprint).toBe(fingerprint(2))
  })
})

import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { SecretCipher } from '../src/main/drive/drive-vault'
import { WebDavServers } from '../src/main/webdav/webdav-servers'
import { MAX_WEBDAV_SERVERS } from '../src/shared/webdav-api'

/** reversible stand-in for the OS cipher; marks its output so plain text would show */
const cipher = (available = true): SecretCipher => ({
  available: () => available,
  encrypt: (text) => Buffer.from(`enc:${[...text].reverse().join('')}`),
  decrypt: (bytes) => [...bytes.toString().slice(4)].reverse().join(''),
})

const fileIn = () => join(mkdtempSync(join(tmpdir(), 'webdav-servers-')), 'webdav-servers.json')

const input = {
  name: 'Home NAS',
  url: 'https://nas.example.com/dav',
  username: 'me',
  password: 'hunter2',
}

describe('WebDavServers', () => {
  it('stores the password encrypted and reads it back after a restart', async () => {
    const file = fileIn()
    const first = new WebDavServers(file, cipher())
    const id = await first.add(input)
    expect(id).toBeTruthy()
    expect(readFileSync(file, 'utf8')).not.toContain('hunter2')

    const second = new WebDavServers(file, cipher())
    await second.load()
    expect(second.secrets(id!)).toMatchObject({ username: 'me', password: 'hunter2' })
    expect(second.info()[0]).toMatchObject({ hasPassword: true, persisted: true, insecure: false })
  })

  it('keeps the password only in memory when the system cannot encrypt', async () => {
    const file = fileIn()
    const first = new WebDavServers(file, cipher(false))
    const id = await first.add(input)
    expect(readFileSync(file, 'utf8')).not.toContain('hunter2')
    expect(first.info()[0]).toMatchObject({ hasPassword: true, persisted: false })

    const second = new WebDavServers(file, cipher(false))
    await second.load()
    expect(second.info()[0]).toMatchObject({ hasPassword: false })
    expect(second.secrets(id!)).toBeNull()
    await second.setPassword(id!, 'again')
    expect(second.secrets(id!)?.password).toBe('again')
  })

  it('remembers a refused password until a new one is set, and says when that is news', async () => {
    const servers = new WebDavServers(fileIn(), cipher())
    const id = (await servers.add(input))!
    expect(servers.info()[0]).toMatchObject({ refused: false, distrusted: false })
    expect(servers.setProblem(id, 'password')).toBe(true)
    expect(servers.setProblem(id, 'password')).toBe(false)
    // the password itself stays: a server may refuse for a while and take it again
    expect(servers.info()[0]).toMatchObject({ refused: true, hasPassword: true })
    await servers.setPassword(id, 'new')
    expect(servers.info()[0]).toMatchObject({ refused: false })
    expect(servers.setProblem('unknown', 'password')).toBe(false)
  })

  it('keeps the trusted certificate across a restart and never one that is not a fingerprint', async () => {
    const file = fileIn()
    const first = new WebDavServers(file, cipher())
    const id = (await first.add(input))!
    expect(first.info()[0]).toMatchObject({ trustsCertificate: false })
    await first.setCertificate(id, 'anything')
    expect(first.saved(id).certificate).toBeNull()
    first.setProblem(id, 'certificate')
    expect(first.info()[0]).toMatchObject({ distrusted: true, refused: false })
    const fingerprint = `sha256/${'A'.repeat(43)}=`
    await first.setCertificate(id, fingerprint)
    expect(first.info()[0]).toMatchObject({ trustsCertificate: true, distrusted: false })

    const second = new WebDavServers(file, cipher())
    await second.load()
    expect(second.secrets(id)?.certificate).toBe(fingerprint)
  })

  it('treats an empty user name as an open server that needs no password', async () => {
    const servers = new WebDavServers(fileIn(), cipher())
    const id = await servers.add({ ...input, username: '', password: '' })
    expect(servers.info()[0]).toMatchObject({ open: true, hasPassword: true })
    expect(servers.secrets(id!)).toMatchObject({ username: '', password: '' })
  })

  it('flags plain HTTP and honors the limit', async () => {
    const servers = new WebDavServers(fileIn(), cipher())
    await servers.add({ ...input, url: 'http://nas.local' })
    expect(servers.info()[0]!.insecure).toBe(true)
    for (let i = 1; i < MAX_WEBDAV_SERVERS; i += 1) await servers.add(input)
    expect(await servers.add(input)).toBeNull()
  })

  it('removes a server and its password', async () => {
    const file = fileIn()
    const servers = new WebDavServers(file, cipher())
    const id = await servers.add(input)
    await servers.remove(id!)
    expect(servers.info()).toEqual([])
    expect(servers.secrets(id!)).toBeNull()
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file, 'utf8')).not.toContain(id!)
  })

  it('keeps the sign-in scheme across a restart, and Digest is never overwritten by Basic', async () => {
    const file = fileIn()
    const first = new WebDavServers(file, cipher())
    const id = (await first.add(input))!
    expect(first.secrets(id)?.auth).toBeNull()
    await first.setAuth(id, 'digest')
    await first.setAuth(id, 'basic')

    const second = new WebDavServers(file, cipher())
    await second.load()
    expect(second.secrets(id)?.auth).toBe('digest')
    // a new password does not reset it
    await second.setPassword(id, 'new-password')
    expect(second.secrets(id)?.auth).toBe('digest')
  })
})

import { describe, expect, it } from 'vitest'
import { shownProgramPath, shownProgramText } from '../src/subscription/program-text'

describe('the path of a program, as shown on a screen', () => {
  it.each([
    ['/Users/minsu/.local/bin/codex', ['/Users/minsu'], '~/.local/bin/codex'],
    ['/Users/minsu/.local/bin/codex', ['/Users/minsu/'], '~/.local/bin/codex'],
    ['C:\\Users\\Kim Minsu\\npm\\codex.exe', ['C:\\Users\\Kim Minsu'], '~\\npm\\codex.exe'],
    ['c:\\users\\minsu\\npm\\codex.exe', ['C:/Users/Minsu'], '~\\npm\\codex.exe'],
    ['\\\\server\\homes\\minsu\\codex.exe', ['\\\\server\\homes\\minsu'], '~\\codex.exe'],
    // the home folder is a link, and the path is the file behind it
    ['/var/home/minsu/bin/codex', ['/home/minsu', '/var/home/minsu'], '~/bin/codex'],
  ])('shortens the home folder of %s', (path, homes, shown) => {
    expect(shownProgramPath(path, homes)).toBe(shown)
  })

  it.each([
    ['/opt/homebrew/bin/codex', '/Users/minsu'],
    ['C:\\Program Files\\codex\\codex.exe', 'C:\\Users\\minsu'],
    // another folder whose name only begins like the home folder
    ['/Users/minsu2/bin/codex', '/Users/minsu'],
    ['C:\\Users\\minsu.old\\codex.exe', 'C:\\Users\\minsu'],
    // names that differ in case are two folders outside Windows
    ['/home/Minsu/bin/codex', '/home/minsu'],
    ['/opt/codex', '/'],
    ['C:\\codex.exe', 'C:\\'],
    ['/opt/codex', ''],
  ])('leaves %s as it is with the home %s', (path, home) => {
    expect(shownProgramPath(path, [home])).toBe(path)
  })
})

describe('what a program said, as shown on a screen', () => {
  it.each([
    'invalid permission profile: unknown path entry `:minimal`',
    'elevated Windows sandbox requires effective `:root` read access',
    'permission profiles are disabled by /etc/codex/requirements.toml',
    'Codex app-server request timed out: thread/start',
  ])('leaves an ordinary reason as it is: %s', (text) => {
    expect(shownProgramText(text, '/Users/minsu')).toBe(text)
  })

  it.each([
    ['/Users/minsu/.codex/config.toml: bad', '/Users/minsu', '~/.codex/config.toml: bad'],
    ['read C:\\\\Users\\\\Kim Minsu\\\\.codex', 'C:\\Users\\Kim Minsu', 'read ~\\\\.codex'],
    ['read D:\\people\\minsu\\.codex', 'D:\\people\\minsu', 'read ~\\.codex'],
    ['/home/other/.codex', '/Users/minsu', '~/.codex'],
    ['/Volumes/minsu/work', '/Users/minsu', '/Volumes/[hidden]/work'],
  ])('leaves the user name out of %s', (text, home, shown) => {
    expect(shownProgramText(text, home)).toBe(shown)
  })

  it.each([
    ['{"access_token":"abc","n":1}', 'abc'],
    ['{\\"refresh_token\\":\\"abc def\\"}', 'abc def'],
    ['Authorization: Basic dXNlcjpwYXNz', 'dXNlcjpwYXNz'],
    ['Cookie: a=1; session=abc123', 'abc123'],
    ['{"cookie":"abc123"}', 'abc123'],
    ['GET https://example.com/a?key=abc123 failed', 'abc123'],
    ['proxy http://minsu:pa55@proxy.local:8080', 'pa55'],
    ['OPENAI_API_KEY=abc', '=abc'],
  ])('hides the secret in %s', (text, secret) => {
    expect(shownProgramText(text, '/Users/x1')).not.toContain(secret)
  })

  it('reads a long output only in part, and quickly', () => {
    const started = Date.now()
    for (const unit of ['a', 'token', '/Users/', 'a.b@', '\\', '=x'])
      expect(shownProgramText(unit.repeat(200_000)).length).toBeLessThanOrEqual(300)
    expect(Date.now() - started).toBeLessThan(2_000)
  })
})

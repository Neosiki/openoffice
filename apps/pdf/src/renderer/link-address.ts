const HOST = String.raw`(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}[\p{L}\p{N}-]*[\p{L}\p{N}]`
/** `naver.com`, `www.example.co.kr/a?b`, `example.com:8080`, `한글.한국` */
const BARE_ADDRESS = new RegExp(String.raw`^${HOST}(?::\d{1,5})?(?:[/?#]\S*)?$`, 'u')
const MAIL_ADDRESS = new RegExp(String.raw`^[\w.+-]+@${HOST}$`, 'u')
const SCHEME = /^[a-z][a-z0-9+.-]*:/i

/** What a link opens for the address as it was typed; null when it is none */
export function linkAddress(typed: string): string | null {
  const text = typed.trim()
  if (MAIL_ADDRESS.test(text)) return `mailto:${text}`
  // before the scheme: `example.com:8080` begins like one
  if (BARE_ADDRESS.test(text) || /^www\./i.test(text)) return `https://${text}`
  return SCHEME.test(text) ? text : null
}

import { useEffect, useState } from 'react'
import type { WebDavApi, WebDavServerInfo } from '../../shared/webdav-api'

declare global {
  interface Window {
    /** WebDAV servers (src/preload/index.ts) */
    aiOfficeWebDav?: WebDavApi
  }
}

/** The live server list from the main process; null until it answers, [] when there is no bridge */
export function useWebDavServers(): WebDavServerInfo[] | null {
  const [servers, setServers] = useState<WebDavServerInfo[] | null>(null)
  useEffect(() => {
    const api = window.aiOfficeWebDav
    if (!api) {
      setServers([])
      return
    }
    let live = true
    void api.servers().then(
      (s) => live && setServers(s),
      () => live && setServers([]),
    )
    const off = api.onServersChanged((s) => setServers(s))
    return () => {
      live = false
      off()
    }
  }, [])
  return servers
}

export function WebDavNavIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="2.5" width="12" height="4" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <rect x="2" y="9.5" width="12" height="4" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="4.8" cy="4.5" r=".7" fill="currentColor" />
      <circle cx="4.8" cy="11.5" r=".7" fill="currentColor" />
    </svg>
  )
}

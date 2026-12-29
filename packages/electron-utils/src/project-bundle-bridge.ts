/// The bridge to a project's linked documents (`window.projectBundleApi`, see
/// `PROJECT_BUNDLE_BRIDGE_KEY`), for the shell's own preload: the project's tab
/// and home. The editors have `project-folder-bridge` only. Main decides by the
/// window that asks what it may do; the bridge only forwards. Like the folder
/// bridge it takes the preload's `ipcRenderer`, so nothing of Node or Electron
/// is loaded here (the preload is sandboxed).
import type { IpcRenderer, IpcRendererEvent } from 'electron'
import {
  PROJECT_BUNDLE_CHANNELS,
  PROJECT_BUNDLE_EVENTS,
  type ProjectBundleApi,
  type ProjectBundleEventMethod,
} from '@genoffice/project-store/bundle-api'

export { PROJECT_BUNDLE_BRIDGE_KEY } from '@genoffice/project-store/bundle-api'

/** The part of `ipcRenderer` the bridge uses */
export type ProjectBundleBridgeIpc = Pick<IpcRenderer, 'invoke' | 'on' | 'removeListener'>

type RequestMethod = keyof typeof PROJECT_BUNDLE_CHANNELS

export function projectBundleBridge(ipc: ProjectBundleBridgeIpc): ProjectBundleApi {
  const subscribe = <E>(method: ProjectBundleEventMethod, listener: (event: E) => void) => {
    const channel = PROJECT_BUNDLE_EVENTS[method]
    const wrapped = (_event: IpcRendererEvent, payload: E) => listener(payload)
    ipc.on(channel, wrapped)
    return () => {
      ipc.removeListener(channel, wrapped)
    }
  }

  const requests = {} as Record<RequestMethod, (args?: unknown) => Promise<unknown>>
  for (const name of Object.keys(PROJECT_BUNDLE_CHANNELS) as RequestMethod[]) {
    const channel = PROJECT_BUNDLE_CHANNELS[name]
    requests[name] = (args?: unknown) =>
      args === undefined ? ipc.invoke(channel) : ipc.invoke(channel, args)
  }

  return {
    ...(requests as unknown as Omit<ProjectBundleApi, ProjectBundleEventMethod>),
    onChanged: (listener) => subscribe('onChanged', listener),
    onShowView: (listener) => subscribe('onShowView', listener),
  }
}

/// The bridge to the work handed to the AI in a project (`window.projectWorkApi`, see
/// `PROJECT_WORK_BRIDGE_KEY`), for the shell's own preload: the project's tab and home.
/// Main decides by the window that asks what it may do; the bridge only forwards. It
/// takes the preload's `ipcRenderer`, so nothing of Node or Electron is loaded here
/// (the preload is sandboxed).
import type { IpcRenderer, IpcRendererEvent } from 'electron'
import {
  PROJECT_WORK_CHANNELS,
  PROJECT_WORK_EVENTS,
  type ProjectWorkApi,
  type ProjectWorkEventMethod,
} from '@genoffice/project-store/work-api'

export { PROJECT_WORK_BRIDGE_KEY } from '@genoffice/project-store/work-api'

/** The part of `ipcRenderer` the bridge uses */
export type ProjectWorkBridgeIpc = Pick<IpcRenderer, 'invoke' | 'on' | 'removeListener'>

type RequestMethod = keyof typeof PROJECT_WORK_CHANNELS

export function projectWorkBridge(ipc: ProjectWorkBridgeIpc): ProjectWorkApi {
  const subscribe = <E>(method: ProjectWorkEventMethod, listener: (event: E) => void) => {
    const channel = PROJECT_WORK_EVENTS[method]
    const wrapped = (_event: IpcRendererEvent, payload: E) => listener(payload)
    ipc.on(channel, wrapped)
    return () => {
      ipc.removeListener(channel, wrapped)
    }
  }

  const requests = {} as Record<RequestMethod, (args?: unknown) => Promise<unknown>>
  for (const name of Object.keys(PROJECT_WORK_CHANNELS) as RequestMethod[]) {
    const channel = PROJECT_WORK_CHANNELS[name]
    requests[name] = (args?: unknown) =>
      args === undefined ? ipc.invoke(channel) : ipc.invoke(channel, args)
  }

  return {
    ...(requests as unknown as Omit<ProjectWorkApi, ProjectWorkEventMethod>),
    onChanged: (listener) => subscribe('onChanged', listener),
    onShowWork: (listener) => subscribe('onShowWork', listener),
  }
}

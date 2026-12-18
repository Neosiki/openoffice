import '../../src/renderer/styles/mobile-tokens.css'
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { AgentMessage } from '@genoffice/agent-core'
import { evaluateMobileAiSendGate } from '@genoffice/mobile-bridge/ai-bridge'
import type {
  MobileAiSettingsSnapshot,
  MobileChatGptStatus,
} from '@genoffice/mobile-bridge/transport'
import { MobileLocaleProvider } from '../../src/renderer/i18n'
import { Sheet } from '../../src/renderer/components/Sheet'
import { AiSheetPanel, type AiSheetPanelProps } from '../../src/renderer/components/AiSheetPanel'

// A key provider that is configured: the send gate runs, so the composer is enabled.
const settings: MobileAiSettingsSnapshot = {
  selectedProvider: 'openrouter',
  modelByProvider: {},
  configuredProviders: { openrouter: { hasKey: true, models: [] } },
  chatgptVisible: false,
  subscriptionNoticeVersion: 0,
}
const chatgpt: MobileChatGptStatus = { state: 'signed-out' }

export interface DrawOptions {
  readonly mode: 'dock' | 'sheet'
  /** many messages, the read-only hint and a recovery notice with its button */
  readonly crowded: boolean
  /** the AI is on and nothing is connected yet */
  readonly unconnected?: boolean
}

const noop = () => {}
const root = createRoot(document.getElementById('root')!)

function panel(crowded: boolean, unconnected = false) {
  const messages: AgentMessage[] = crowded
    ? Array.from({ length: 30 }, (_, i) => ({
        role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
        text: `message ${i} `.repeat(i % 2 === 0 ? 3 : 20),
      }))
    : []
  const props: AiSheetPanelProps = {
    aiEnabled: true,
    aiSettings: unconnected ? { ...settings, configuredProviders: {} } : settings,
    chatgptStatus: chatgpt,
    messages,
    streaming: false,
    canMutate: !crowded,
    autoSwitchedNotice: false,
    recoveryNotice: crowded ? 'connection-error' : null,
    onRetryLast: noop,
    currentModel: { provider: 'openrouter', model: 'test/model' },
    onOpenModelSheet: noop,
    onSend: noop,
    onStop: noop,
    onOpenSettings: noop,
    onAcknowledgeSubscriptionNotice: noop,
    onChatgptReconsent: noop,
    onChatgptReconnect: noop,
  }
  return <AiSheetPanel {...props} />
}

/** The editor shell's markup around the AI dock (EditorShell.tsx, wide screens). */
function Dock({ crowded }: { readonly crowded: boolean }) {
  return (
    <div className="mobile-shell mobile-shell-tablet">
      <header className="mobile-editor-header">
        <span className="mobile-header-title">doc</span>
      </header>
      <div className="mobile-workspace-row">
        <section className="mobile-editor-stage" />
        <aside className="mobile-tablet-ai-dock" data-testid="tablet-ai-dock">
          <header className="mobile-sheet-header">
            <div className="mobile-sheet-title-wrap">
              <h2 className="mobile-sheet-title">AI</h2>
            </div>
            <button type="button" className="mobile-icon-btn" aria-label="close" />
          </header>
          {panel(crowded)}
        </aside>
      </div>
    </div>
  )
}

function draw({ mode, crowded, unconnected }: DrawOptions) {
  root.render(
    <MobileLocaleProvider lang="ko">
      {mode === 'dock' ? (
        <Dock crowded={crowded} />
      ) : (
        <div className="mobile-shell">
          <Sheet open title="AI" closeLabel="close" onClose={noop} testId="editor-ai-sheet">
            {panel(crowded, unconnected)}
          </Sheet>
        </div>
      )}
    </MobileLocaleProvider>,
  )
}

const gateKind = () => evaluateMobileAiSendGate(settings, chatgpt).kind

Object.assign(window, { draw, gateKind })

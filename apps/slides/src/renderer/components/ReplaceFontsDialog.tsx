/**
 * Find/Replace ▾ Replace Fonts…: one font used in the deck swapped for another everywhere. The dialog
 * stays open after Replace, like PowerPoint's, with the list of fonts in use read again.
 */
import { useCallback, useEffect, useState } from 'react'
import { Dropdown } from '@genoffice/ui'
import { useI18n } from '../i18n/locale'
import { useFontOptions } from '../font-options'
import { DialogCard } from './dialog-parts'

export function ReplaceFontsDialog({
  onReplace,
  onClose,
}: {
  /** resolves to whether the deck changed */
  onReplace: (from: string, to: string) => Promise<boolean>
  onClose: () => void
}) {
  const { t } = useI18n()
  const [used, setUsed] = useState<string[]>([])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const now = useFontOptions({ only: used })
  const choices = useFontOptions({}).filter(({ value }) => value !== from)
  const target = choices.some(({ value }) => value === to) ? to : ''

  const refresh = useCallback(async () => {
    const fonts = await window.slidesApi.listReplaceableFonts()
    setUsed(fonts)
    setFrom((current) => (fonts.includes(current) ? current : (fonts[0] ?? '')))
  }, [])
  useEffect(() => void refresh(), [refresh])
  const replace = async () => {
    setBusy(true)
    try {
      if (await onReplace(from, target)) await refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <DialogCard
      title={t('ribbonReplaceFontTitle')}
      onClose={onClose}
      onOk={() => void replace()}
      ok={t('paneFrReplace')}
      okDisabled={busy || !from || !target}
      cancel={t('paneCsdClose')}
    >
      <label>
        {t('ribbonReplaceFontReplace')}
        <Dropdown
          value={from}
          ariaLabel={t('ribbonReplaceFontReplace')}
          options={now}
          onPick={setFrom}
        />
      </label>
      <label>
        {t('ribbonReplaceFontWith')}
        <Dropdown
          value={target}
          ariaLabel={t('ribbonReplaceFontWith')}
          options={choices}
          onPick={setTo}
        />
      </label>
    </DialogCard>
  )
}

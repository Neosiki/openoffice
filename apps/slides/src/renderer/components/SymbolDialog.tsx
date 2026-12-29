/**
 * Insert ▸ Symbol…: a character grid by subset. Insert types the picked character at the caret of the
 * text being edited, which stays open under the dialog, and leaves the dialog open for the next one.
 */
import { useState } from 'react'
import { Dropdown } from '@genoffice/ui'
import { useI18n } from '../i18n/locale'
import { getRecentSymbols, pushRecentSymbol, symbolSubsets } from '../symbols'
import { DialogCard } from './dialog-parts'

export function SymbolDialog({
  onInsert,
  onClose,
}: {
  onInsert: (symbol: string) => void
  onClose: () => void
}) {
  const { t, lang } = useI18n()
  const subsets = symbolSubsets(lang)
  const [key, setKey] = useState(subsets[0]!.key)
  const { chars } = subsets.find((s) => s.key === key)!
  const [symbol, setSymbol] = useState(chars[0]!)
  const [recent, setRecent] = useState(getRecentSymbols)

  const insert = (picked = symbol) => {
    setRecent(pushRecentSymbol(picked))
    const from = document.activeElement
    onInsert(picked)
    // the text had the focus for that; the dialog is still the one the keys are for
    if (from instanceof HTMLElement) from.focus()
  }
  const grid = (label: string, symbols: readonly string[]) => (
    <div className="dlg-symbols" role="group" aria-label={label}>
      {symbols.map((char) => (
        <button
          key={char}
          type="button"
          aria-pressed={char === symbol}
          // the caret stays in the text being edited
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setSymbol(char)}
          onDoubleClick={() => insert(char)}
        >
          {char}
        </button>
      ))}
    </div>
  )

  return (
    <DialogCard
      title={t('ribbonSymbol')}
      onClose={onClose}
      onOk={() => insert()}
      ok={t('ribbonInsert')}
      cancel={t('paneCsdClose')}
    >
      <label>
        {t('ribbonSymSubset')}
        <Dropdown
          value={key}
          ariaLabel={t('ribbonSymSubset')}
          options={subsets.map((s) => ({ value: s.key, label: t(s.key) }))}
          onPick={(next) => {
            setKey(next)
            setSymbol(subsets.find((s) => s.key === next)!.chars[0]!)
          }}
        />
      </label>
      {grid(t(key), chars)}
      {recent.length > 0 && (
        <>
          <div className="dlg-label">{t('ribbonSymRecent')}</div>
          {grid(t('ribbonSymRecent'), recent)}
        </>
      )}
    </DialogCard>
  )
}

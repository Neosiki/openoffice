// Google Drive in the [Folders] tab: its row, and the list of the files the person chose in
// Google's window. A tap opens a file like any other document; saving puts it back in Drive.
import { htmlLang } from '@genoffice/i18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  listDriveFiles,
  openDriveFile,
  pickDriveFiles,
  type DriveEntry,
  type DriveState,
} from '@genoffice/mobile-bridge/drive'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { DriveIcon } from '../../components/icons/drive'
import { DocTypeIcon, IconBack, IconChevronRight, IconFileText } from '../../components/MobileIcons'
import { Button, EmptyState, IconButton, iconPx, Spinner } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { useBackLayer } from '../../shell/backStack'
import { formatRowTime, homeActErrorKeyOf } from '../actions'
import type { HomeHost } from '../homeHost'
import { driveErrorKey, driveUsable, useDriveChanges } from './driveStore'
import '../folders/folders.css'

const SEARCH_WAIT_MS = 350

interface DriveEntryRowProps {
  readonly drive: DriveState
  readonly onOpen: () => void
}

/** The first row of the [Folders] tab: into the list, or to the settings while not connected. */
export function DriveFolderRow({ drive, onOpen }: DriveEntryRowProps) {
  const { t } = useMobileLocale()
  const meta = driveUsable(drive)
    ? drive.email
    : drive.expired
      ? t('driveErrNotConnected')
      : t('driveOffHint')
  return (
    <ul className="mobile-doc-list" data-testid="home-drive-entry">
      <li className="mobile-doc-list-item home-folders-row">
        <button
          type="button"
          className="mobile-doc-row-btn home-folders-row-open"
          data-testid="home-drive-open"
          onClick={onOpen}
        >
          <span className="home-act-row-glyph" aria-hidden="true">
            <DriveIcon size={iconPx('m')} />
          </span>
          <span className="mobile-doc-row-main">
            <span className="mobile-doc-row-info">
              <span className="mobile-list-name">{t('driveTitle')}</span>
              {meta && <span className="mobile-doc-row-meta">{meta}</span>}
            </span>
            <IconChevronRight size={iconPx('s')} className="mobile-chevron" />
          </span>
        </button>
      </li>
    </ul>
  )
}

interface Shown {
  readonly text: string
  readonly files: readonly DriveEntry[]
  readonly nextPage?: string | undefined
}

export interface DriveBrowserProps {
  readonly host: HomeHost
  readonly client: MobileClient
  readonly onClose: () => void
}

export function DriveBrowser({ host, client, onClose }: DriveBrowserProps) {
  const { lang, t } = useMobileLocale()
  const [query, setQuery] = useState('')
  const [text, setText] = useState('')
  const [shown, setShown] = useState<Shown | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [work, setWork] = useState<'pick' | 'more' | { readonly open: string } | null>(null)
  const working = useRef(false)
  const asked = useRef(0)
  const changes = useDriveChanges()

  useBackLayer(true, onClose)

  const sayFailure = useCallback(
    (err: unknown) => {
      const key = driveErrorKey(err)
      return key && t(key)
    },
    [t],
  )

  useEffect(() => {
    const timer = setTimeout(() => setText(query.trim()), SEARCH_WAIT_MS)
    return () => clearTimeout(timer)
  }, [query])

  const load = useCallback(async () => {
    const mine = ++asked.current
    try {
      const { files, nextPage } = await listDriveFiles(client, text ? { text } : {})
      if (mine !== asked.current) return
      setShown({ text, files, nextPage })
      setFailed(null)
    } catch (err) {
      if (mine === asked.current) setFailed(sayFailure(err))
    }
  }, [client, sayFailure, text])

  // a save that arrived, or waits, changes what the rows say
  useEffect(() => {
    void load()
  }, [load, changes])
  useEffect(
    () => () => {
      asked.current += 1
    },
    [],
  )

  /** One thing at a time; a second tap while Google's screen or a download is under way is lost. */
  const run = async (what: NonNullable<typeof work>, step: () => Promise<void>) => {
    if (working.current) return
    working.current = true
    setWork(what)
    try {
      await step()
    } catch (err) {
      const message = sayFailure(err)
      if (message) host.showToast({ message, tone: 'error' })
    } finally {
      working.current = false
      setWork(null)
    }
  }

  const openFile = async (id: string) => {
    const session = await openDriveFile(client, id)
    try {
      await host.openSession(session)
    } catch (err) {
      const key = homeActErrorKeyOf(err)
      if (key) host.showToast({ message: t(key), tone: 'error' })
    }
  }

  const pick = () =>
    run('pick', async () => {
      const ids = await pickDriveFiles(client)
      if (ids.length === 0) return
      if (ids.length === 1) {
        setWork({ open: ids[0]! })
        void load()
        await openFile(ids[0]!)
        return
      }
      setQuery('')
      setText('')
      await load()
      host.showToast(t('driveAdded', { count: ids.length }))
    })

  const more = () =>
    run('more', async () => {
      const from = shown
      if (!from?.nextPage) return
      const mine = asked.current
      const next = await listDriveFiles(client, {
        ...(from.text ? { text: from.text } : {}),
        page: from.nextPage,
      })
      if (mine !== asked.current) return
      const known = new Set(from.files.map(({ id }) => id))
      setShown({
        text: from.text,
        files: [...from.files, ...next.files.filter(({ id }) => !known.has(id))],
        nextPage: next.nextPage,
      })
    })

  const locale = htmlLang(lang)
  const metaOf = (file: DriveEntry): string =>
    [
      file.google ? t('driveGoogle') : (file.format ?? '').toUpperCase(),
      formatRowTime(Date.parse(file.modifiedAt), locale),
      !file.format
        ? t('driveUnsupported')
        : file.waiting
          ? t('driveWaiting')
          : file.keptHere
            ? t('driveKeptHere')
            : file.google
              ? t('driveSaveOffice')
              : file.canEdit
                ? ''
                : t('driveReadOnly'),
    ]
      .filter((part) => part.length > 0)
      .join(' · ')

  const opening = typeof work === 'object' ? work?.open : undefined
  return (
    <section className="home-folders-browse" data-testid="home-drive">
      <div className="home-folders-pathbar">
        <IconButton
          label={t('back')}
          icon={<IconBack size={iconPx('m')} />}
          data-testid="home-drive-back"
          onClick={onClose}
        />
        <span className="home-folders-path" role="heading" aria-level={2}>
          {t('driveTitle')}
        </span>
      </div>

      <Button
        variant="primary"
        wide
        busy={work === 'pick'}
        disabled={work !== null && work !== 'pick'}
        data-testid="home-drive-pick"
        onClick={() => void pick()}
      >
        {t('drivePick')}
      </Button>
      <p className="mobile-muted">{t('driveNote')}</p>

      {(text !== '' || query !== '' || (shown?.files.length ?? 0) > 0) && (
        <input
          type="search"
          className="mobile-input"
          value={query}
          placeholder={t('driveSearch')}
          aria-label={t('driveSearch')}
          enterKeyHint="search"
          onChange={(e) => setQuery(e.target.value)}
          data-testid="home-drive-search"
        />
      )}

      {failed ? (
        <div className="mobile-inline-alert" role="alert" data-testid="home-drive-failed">
          <p className="mobile-alert-text">{failed}</p>
          <div className="mobile-row-actions">
            <Button onClick={() => void load()}>{t('homeDeviceDocsRetry')}</Button>
          </div>
        </div>
      ) : shown === null ? (
        <div className="home-device-docs-wait">
          <Spinner label={t('homeDeviceDocsLoading')} />
        </div>
      ) : shown.files.length > 0 ? null : shown.text ? (
        <EmptyState
          plain
          testId="home-drive-no-match"
          icon={<IconFileText size={iconPx('xl')} />}
          title={t('driveNoMatches')}
        />
      ) : (
        <p data-testid="home-drive-empty">{t('driveEmpty')}</p>
      )}

      {shown && shown.files.length > 0 && (
        <ul className="mobile-doc-list home-folders-entries" aria-label={t('driveTitle')}>
          {shown.files.map((file) => (
            <li key={file.id} className="mobile-doc-list-item">
              <button
                type="button"
                className="mobile-doc-row-btn"
                disabled={!file.format}
                aria-busy={opening === file.id || undefined}
                data-testid={`home-drive-file-${file.id}`}
                onClick={() => void run({ open: file.id }, () => openFile(file.id))}
              >
                <span className="home-act-thumb" aria-hidden="true">
                  {file.format ? (
                    <DocTypeIcon format={file.format} size={iconPx('xl')} />
                  ) : (
                    <IconFileText size={iconPx('xl')} />
                  )}
                </span>
                <span className="mobile-doc-row-main">
                  <span className="mobile-doc-row-info">
                    <span className="mobile-list-name">{file.name}</span>
                    <span className="mobile-doc-row-meta">{metaOf(file)}</span>
                  </span>
                  {opening === file.id && <Spinner label={file.name} size="s" />}
                </span>
              </button>
            </li>
          ))}
          {shown.nextPage && (
            <li className="home-device-docs-more">
              <Button
                variant="ghost"
                busy={work === 'more'}
                data-testid="home-drive-more"
                onClick={() => void more()}
              >
                {t('driveLoadMore')}
              </Button>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}

/** The people of a note: their names, their voices, and making several of them one. */
import { useState, type ReactElement } from 'react'
import { mergeSpeakers, renameSpeaker, type VoiceNote } from '@genoffice/voice-note'
import { Button, IconButton } from '../components/controls'
import { Menu } from '../components/Menu'
import { useTyped } from '../components/use-typed'
import { lengthText } from '../format'
import { useI18n } from '../i18n/locale'
import type { OpenNote } from '../note/open-note'
import type { Person } from '../player/PlayerBar'
import { whoStays, type SpokenTime } from './shares'

/** Everybody in `ids` becomes `into`, as one step. */
export const mergeAll = (note: VoiceNote, ids: readonly string[], into: string): VoiceNote =>
  ids.reduce((next, id) => mergeSpeakers(next, id, into), note)

function NameField({
  person,
  given,
  open,
}: {
  person: Person
  given: string | null
  open: OpenNote
}): ReactElement {
  const { t } = useI18n()
  const [shown, type, leave] = useTyped(given ?? '')
  return (
    <input
      className="vn-field vn-name-field"
      aria-label={t('nameOf', { name: person.name })}
      placeholder={person.name}
      value={shown}
      onBlur={leave}
      onChange={({ target: { value } }) => {
        type(value, value.trim())
        open.edit(renameSpeaker(open.note, person.id, value), `name ${person.id}`)
      }}
    />
  )
}

export function SpeakerPanel({
  open,
  people,
  times,
  namesBefore,
  readOnly,
  onHear,
  onMerged,
}: {
  open: OpenNote
  people: readonly Person[]
  times: ReadonlyMap<string, SpokenTime>
  /** What those were called whom the AI just gave another name. */
  namesBefore: ReadonlyMap<string, string | null> | null
  readOnly: boolean
  /** null: there is no sound to hear */
  onHear: ((speaker: string) => void) | null
  /** who all of them are now */
  onMerged(speaker: string): void
}): ReactElement {
  const { lang, t } = useI18n()
  const [picked, setPicked] = useState<readonly string[] | null>(null)
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null)
  const { speakers } = open.note.transcript
  const percent = new Intl.NumberFormat(lang, { style: 'percent' })
  // The engine may have added people, and an undo may have taken some away.
  const chosen = picked?.filter((id) => people.some((person) => person.id === id)) ?? []
  const canMerge = !readOnly && people.length > 1

  const mergePicked = () => {
    const into = whoStays(chosen, speakers, times)
    if (into === undefined) return
    open.edit(mergeAll(open.note, chosen, into))
    setPicked(null)
    onMerged(into)
  }
  const mergeOne = (from: string, into: string) => {
    open.edit(mergeSpeakers(open.note, from, into))
    onMerged(into)
  }
  const spokenText = (id: string): string => {
    const { ms, share } = times.get(id) ?? { ms: 0, share: 0 }
    return t('spoke', { length: lengthText(ms, t), share: percent.format(share) })
  }

  return (
    <section>
      <div className="vn-row vn-head">
        <h2>{t('speakers', { count: people.length })}</h2>
        <span className="vn-grow" />
        {canMerge && picked === null && (
          <Button small onClick={() => setPicked([])}>
            {t('merge')}
          </Button>
        )}
      </div>
      {picked !== null && <p className="vn-cap">{t('mergePick')}</p>}
      <ul className="vn-people">
        {people.map((person, i) => {
          const { id, name } = person
          const given = speakers.find((one) => one.id === id)?.name ?? null
          const byAi = namesBefore?.has(id) && namesBefore.get(id) !== given
          const spot = <span className="vn-spot" data-color={i} aria-hidden="true" />
          return (
            <li key={id} data-changed={byAi || undefined}>
              <div className="vn-person">
                {picked !== null ? (
                  <label className="vn-pick">
                    <input
                      type="checkbox"
                      checked={chosen.includes(id)}
                      onChange={(event) =>
                        setPicked(
                          event.target.checked
                            ? [...chosen, id]
                            : chosen.filter((one) => one !== id),
                        )
                      }
                    />
                    {spot}
                    <bdi>{name}</bdi>
                  </label>
                ) : (
                  <>
                    {spot}
                    {readOnly ? (
                      <bdi className="vn-grow">{name}</bdi>
                    ) : (
                      <NameField person={person} given={given} open={open} />
                    )}
                  </>
                )}
                {onHear && (
                  <IconButton
                    icon="play"
                    label={t('hearVoice', { name })}
                    onClick={() => onHear(id)}
                  />
                )}
                {canMerge && picked === null && (
                  <IconButton
                    icon="more"
                    label={t('mergeOne', { name })}
                    popup
                    onClick={(event) => setMenu({ id, anchor: event.currentTarget })}
                  />
                )}
              </div>
              <span className="vn-cap">{spokenText(id)}</span>
            </li>
          )
        })}
      </ul>
      {picked !== null ? (
        <div className="vn-row">
          <Button small disabled={chosen.length < 2} onClick={mergePicked}>
            {t('mergeNow')}
          </Button>
          <Button small onClick={() => setPicked(null)}>
            {t('cancel')}
          </Button>
        </div>
      ) : (
        !readOnly && people.length > 0 && <p className="vn-cap">{t('namesEverywhere')}</p>
      )}
      {menu && (
        <Menu
          anchor={menu.anchor}
          title={t('samePerson')}
          onClose={() => setMenu(null)}
          items={people
            .filter(({ id }) => id !== menu.id)
            .map(({ id, name }) => ({
              key: id,
              content: (
                <>
                  <span className="vn-spot" data-color={people.findIndex((one) => one.id === id)} />
                  <bdi>{name}</bdi>
                </>
              ),
              run: () => mergeOne(menu.id, id),
            }))}
        />
      )}
    </section>
  )
}

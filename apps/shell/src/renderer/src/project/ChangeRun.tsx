import type { ReactElement, ReactNode } from 'react'
import { projectFullTime } from '@genoffice/ui'
import type { ChangeRun, LeftText } from '@genoffice/project-store/bundle-api'
import { useProjectTabText } from '../i18n/project-tab'
import { useI18n } from '../locale'
import { PlainPlace } from './PlaceLine'
import { whereText } from './place-text'
import { useEditText } from './work/work-text'

/** The row of a text that was left, for the focus */
export const leftRow = (run: string, left: string): string => `left:${run}:${left}`

export interface RunProps {
  run: ChangeRun
  /** the document is there, so a text can still go into it */
  exists: boolean
  /** what is lost when the document is opened again; '' when it is not open */
  openNote: string
  onTake: (left: LeftText) => void
  onCopy: (text: string) => void
  /** the way back */
  children: ReactNode
}

/** One alignment of the document, or what an AI did: when, what, and each place before and after */
export function Run({ run, children, ...props }: RunProps): ReactElement {
  const align = useProjectTabText('align')
  const edit = useEditText()
  const { lang } = useI18n()
  const { at, byAi, id, places } = run
  const time = (
    <time className="project-faint" dateTime={at}>
      {projectFullTime(at, lang)}
    </time>
  )
  const what = byAi
    ? edit('byAi', { summary: byAi.summary })
    : run.shared.map(({ name }) => name).join(', ')
  return (
    <div className="align-run">
      {places.length > 0 && (
        <section className="project-frame" aria-labelledby={`run-${id}`}>
          <div className="align-document-head">
            <h3 id={`run-${id}`}>
              <bdi>{what}</bdi> {time}
            </h3>
            <span className="align-count">{align('places', { count: places.length })}</span>
          </div>
          <ul className="project-rows align-changes">
            {places.map((place, index) => (
              <PlainPlace key={index} where={place.where}>
                <Changed {...place} />
              </PlainPlace>
            ))}
          </ul>
          {children}
        </section>
      )}
      {byAi && byAi.left.length > 0 && (
        <LeftTexts
          {...props}
          run={id}
          left={byAi.left}
          title={
            places.length > 0 ? (
              edit('left')
            ) : (
              <>
                <bdi>{edit('leftOf', { summary: byAi.summary })}</bdi> {time}
              </>
            )
          }
        />
      )}
    </div>
  )
}

/** The sentence with what went struck out and what came marked; a whole line has only one of them */
function Changed({
  before,
  was,
  now,
  after,
}: Pick<ChangeRun['places'][number], 'before' | 'was' | 'now' | 'after'>): ReactElement {
  const tx = useProjectTabText('changes')
  const edit = useEditText()
  if (!was && !now) return <span className="align-words">{edit('emptyRow')}</span>
  const becomes = was && now ? tx('changedTo') : edit(now ? 'added' : 'removed')
  const said = <span className="project-said">{becomes}</span>
  return (
    // a document may be written in the other direction than the screen
    <bdi>
      {before}
      {was && now && (
        <>
          <del>{was}</del> {said}
          <ins>{now}</ins>
        </>
      )}
      {!was && (
        <>
          {said}
          <ins>{now}</ins>
        </>
      )}
      {!now && (
        <>
          {said}
          <del>{was}</del>
        </>
      )}
      {after}
    </bdi>
  )
}

interface LeftTextsProps extends Omit<RunProps, 'run' | 'children'> {
  run: string
  left: readonly LeftText[]
  title: ReactNode
}

/** Texts of the AI that did not go in because the person wrote there meanwhile */
function LeftTexts(props: LeftTextsProps): ReactElement {
  const { run, left, exists, openNote, onTake, onCopy } = props
  const align = useProjectTabText('align')
  const edit = useEditText()
  const mayTake = ({ byHand, now }: LeftText): boolean => exists && !byHand && now !== ''
  const notes = [
    edit('leftNote'),
    left.every(mayTake) ? '' : edit('leftByHand'),
    left.some(mayTake) ? openNote : '',
  ]
  return (
    <section className="project-frame" aria-labelledby={`left-${run}`}>
      <div className="align-document-head">
        <h3 id={`left-${run}`}>{props.title}</h3>
        <span className="align-count">{align('places', { count: left.length })}</span>
      </div>
      <ul className="project-rows align-changes">
        {left.map((each) => {
          const label = mayTake(each)
            ? edit(each.wanted ? 'take' : 'takeRemove')
            : each.wanted && edit('copy')
          return (
            <PlainPlace
              key={each.id}
              where={each.where}
              row={leftRow(run, each.id)}
              end={
                label && (
                  <button
                    type="button"
                    className="project-link"
                    data-row-main=""
                    aria-label={`${label}: ${whereText(align, each.where)}, ${each.wanted || each.now}`}
                    onClick={() => (mayTake(each) ? onTake(each) : onCopy(each.wanted))}
                  >
                    {label}
                  </button>
                )
              }
            >
              {each.now && (
                <span className="align-text">
                  {edit('leftNow')} <bdi>{each.now}</bdi>
                </span>
              )}
              <span className="align-text align-wanted">
                {each.wanted ? (
                  <>
                    {edit('leftWanted')} <bdi>{each.wanted}</bdi>
                  </>
                ) : (
                  edit('leftRemove')
                )}
              </span>
            </PlainPlace>
          )
        })}
      </ul>
      <div className="align-line">
        <p>
          {notes
            .map((note) => note.trim())
            .filter(Boolean)
            .join(' ')}
        </p>
      </div>
    </section>
  )
}

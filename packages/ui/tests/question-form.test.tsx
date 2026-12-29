// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { QuestionSurfaceView } from '@genoffice/agent-core'
import { QuestionFields, useQuestionForm, type QuestionForm } from '../src/question-form'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const VIEW: QuestionSurfaceView = {
  surfaceId: 'notice',
  inputs: [
    {
      kind: 'ChoicePicker',
      id: 'how',
      label: 'How do people sign up?',
      required: true,
      variant: 'mutuallyExclusive',
      options: [
        { label: 'By phone', value: 'phone' },
        { label: 'By mail', value: 'mail' },
      ],
      initial: [],
    },
    {
      kind: 'TextField',
      id: 'until',
      label: 'Until when?',
      required: true,
      variant: 'shortText',
      initial: '',
    },
  ],
}

let host: HTMLDivElement
let root: Root
let form: QuestionForm

function Fields({ blanks }: { blanks: boolean }) {
  form = useQuestionForm(VIEW, blanks)
  return <QuestionFields view={VIEW} lang="en" form={form} />
}

const show = (blanks: boolean) => act(() => root.render(<Fields blanks={blanks} />))
const option = (label: string) =>
  [...host.querySelectorAll('button')].find((each) => each.textContent === label)!
const press = (label: string) => act(() => option(label).click())

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('questions that may stay open', () => {
  it('are complete without an answer, and leave nothing to the AI', () => {
    show(true)
    expect(host.querySelector('[data-decide-for-me]')).toBeNull()
    expect(host.querySelector('.ai-qcard-req')).toBeNull()
    expect(form.isComplete).toBe(true)
    expect(form.submission()).toEqual({
      kind: 'submit',
      answers: { how: [], until: '' },
      decideForMe: [],
    })
  })

  it('take a choice back when it is pressed again', () => {
    show(true)
    press('By phone')
    press('By mail')
    expect(form.submission().answers.how).toEqual(['mail'])
    press('By mail')
    expect(option('By mail').getAttribute('aria-checked')).toBe('false')
    expect(form.submission().answers.how).toEqual([])
  })
})

it('asks for the marked ones otherwise, and keeps a pressed choice', () => {
  show(false)
  expect(form.isComplete).toBe(false)
  expect(host.querySelectorAll('[data-decide-for-me]')).toHaveLength(1)
  press('By phone')
  press('By phone')
  expect(form.submission().answers.how).toEqual(['phone'])
})

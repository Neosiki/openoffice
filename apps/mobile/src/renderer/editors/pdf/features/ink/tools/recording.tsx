// Ink tool module "recording": the bar's [Record] (features/recording). It is no tool of its own:
// what is written while it runs keeps the time, whichever tool is on.
import type { PdfFeatureContext } from '../../../edit/types'
import { useRecordButton } from '../../recording'
import type { InkToolChrome, InkToolModule } from '../types'

const NOTHING: InkToolChrome = {}

function useRecording(ctx: PdfFeatureContext): InkToolChrome {
  const record = useRecordButton(ctx)
  return record ? { record } : NOTHING
}

export const recordingModule: InkToolModule = {
  id: 'recording',
  tool: null,
  useTool: useRecording,
}

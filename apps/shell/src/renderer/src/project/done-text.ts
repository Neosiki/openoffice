import type { BundleFailure } from '@genoffice/project-store/bundle-api'
import type { ProjectTabTextOf } from '../i18n/project-tab'

/** Why main did not do what was asked, as a sentence. `status` is undefined without an answer */
export function doneText(
  tx: ProjectTabTextOf<'shell'>,
  status: BundleFailure | 'ok' | undefined,
): string {
  if (status === 'missing') return tx('failedMissing')
  if (status === 'unwritable') return tx('failedUnwritable')
  if (status === 'newer') return tx('failedNewer')
  if (status === 'full') return tx('failedFull')
  return tx('failed')
}

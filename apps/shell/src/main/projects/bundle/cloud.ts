import type { CloudOnlyResolver } from '../project-files'

/**
 * Which documents are not on this PC, remembered for a while: telling it starts a program,
 * and every written document is asked about twice. Opening such a file would download it, so
 * what cannot be told counts as not here.
 */

const HERE_MS = 5 * 60_000
/** Shorter: the person may have downloaded it to have it read */
const AWAY_MS = 30_000

export class CloudVerdicts {
  private readonly known = new Map<string, { cloudOnly: boolean; until: number }>()

  constructor(
    private readonly resolve: CloudOnlyResolver,
    private readonly now: () => number,
    private readonly log: (message: string, error?: unknown) => void,
  ) {}

  /** The paths of files that are not on this PC; the detector runs once at most */
  async among(paths: readonly string[]): Promise<ReadonlySet<string>> {
    const now = this.now()
    for (const [path, { until }] of this.known) if (until <= now) this.known.delete(path)
    const asked = paths.filter((path) => !this.known.has(path))
    const failed = new Set<string>()
    if (asked.length > 0) {
      let verdicts = new Map<string, boolean>()
      try {
        verdicts = await this.resolve(asked)
      } catch (error) {
        this.log('[bundle] nobody can say which documents are on this PC', error)
      }
      for (const path of asked) {
        const cloudOnly = verdicts.get(path)
        if (cloudOnly === undefined) failed.add(path)
        else this.remember(path, cloudOnly)
      }
    }
    return new Set(
      paths.filter((path) => failed.has(path) || this.known.get(path)?.cloudOnly === true),
    )
  }

  async isCloudOnly(path: string): Promise<boolean> {
    return (await this.among([path])).has(path)
  }

  /** The app read or wrote the file a moment ago */
  isHere(path: string): void {
    this.remember(path, false)
  }

  private remember(path: string, cloudOnly: boolean): void {
    this.known.set(path, { cloudOnly, until: this.now() + (cloudOnly ? AWAY_MS : HERE_MS) })
  }
}

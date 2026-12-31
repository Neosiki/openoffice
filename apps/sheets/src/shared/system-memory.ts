/// The memory of the computer, handed to a sheets page by the main process as
/// an argument of its renderer. The preload does not ask for it itself: on
/// Linux process.getSystemMemoryInfo() throws in a sandboxed renderer, which
/// cannot read /proc/meminfo, and a throw while the preload loads leaves the
/// page without window.desktopApi (#1473).
const ARGUMENT = '--sheets-system-memory='

/** For `webPreferences.additionalArguments` of every view with the sheets preload. */
export function systemMemoryArgument(bytes: number): string {
  return `${ARGUMENT}${bytes}`
}

/** The bytes in a renderer's `process.argv`; undefined when nothing usable is there. */
export function systemMemoryOf(argv: readonly string[]): number | undefined {
  const bytes = Number(argv.find((arg) => arg.startsWith(ARGUMENT))?.slice(ARGUMENT.length))
  return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : undefined
}

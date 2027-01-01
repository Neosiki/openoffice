export const CLIENT_ID_VARIABLE: string
export const CARGO_CONFIG: string

type Env = Record<string, string | undefined>

/** The id as the app reads it, or null when none is set. Throws on one the app would drop. */
export function iosClientId(env?: Env): string | null

/** Writes the cargo configuration; false when there is no value to write. */
export function writeCargoConfig(env?: Env, path?: string): boolean

export function removeCargoConfig(path?: string): void

/** Whether the built program holds the id that is set; null when none is set. */
export function programHasClientId(program: string, env?: Env): boolean | null

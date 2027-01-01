/**
 * Weights in the font pickers. Office has no weight setting beside bold: a further weight is a
 * font of its own (`Noto Sans SC Light`), so a weight is picked by that name. The lists keep one
 * row per family and open its weights below it.
 */
import type { FontFamilyInfo, FontFamilyInfoMap, FontWeight } from './font-list'
import { matchesFontQuery } from './font-list'

/** The weight of a family nearest to plain, in the normal width */
function plainest(weights: readonly FontWeight[]): FontWeight | undefined {
  const far = (w: FontWeight) => Math.abs(w.weight - 400) + Math.abs((w.stretch ?? 100) - 100) * 100
  return [...weights].sort((a, b) => far(a) - far(b))[0]
}

/**
 * What picking a family itself writes: its name, or that of its plainest weight when Office does
 * not know the family by its own (a file that names it opens there in another font).
 */
export function officeFamilyName(family: string, info?: FontFamilyInfoMap): string {
  const known = info?.get(family)
  if (!known?.officeNames?.length) return family
  return plainest(known.weights ?? [])?.name ?? known.officeNames[0]!
}

/** The families with their weights after them, for a list without rows that open */
export function familiesAndWeights(
  families: readonly string[],
  info?: FontFamilyInfoMap,
): readonly string[] {
  return [
    ...new Set(
      families.flatMap((family) => [
        officeFamilyName(family, info),
        ...(info?.get(family)?.weights ?? []).map((weight) => weight.name),
      ]),
    ),
  ]
}

export interface FontRow {
  readonly key: string
  /** what picking the row writes */
  readonly name: string
  /** what the row reads */
  readonly label: string
  /** the font's Korean name, shown beside a family */
  readonly ko?: string
  /** a family with weights: whether they are listed below it */
  readonly open?: boolean
  /** the family the row belongs to, or is */
  readonly family: string
  /** a row below its family */
  readonly nested?: boolean
}

/**
 * The rows of a font list. Typing finds weights too: one whose own name is typed (`sc light`) is
 * listed by its full name even though its family is closed.
 */
export function fontRows(
  families: readonly string[],
  info: FontFamilyInfoMap | undefined,
  {
    opened,
    query = '',
    korean = false,
  }: {
    /** the families whose weights are listed */
    opened: ReadonlySet<string>
    query?: string
    /** show Korean names beside the families */
    korean?: boolean
  },
): FontRow[] {
  const rows: FontRow[] = []
  for (const family of families) {
    const known: FontFamilyInfo | undefined = info?.get(family)
    const weights = known?.weights ?? []
    const open = opened.has(family)
    const matches = matchesFontQuery(query, family, info)
    if (matches)
      rows.push({
        key: family,
        name: officeFamilyName(family, info),
        // a family of one weight by the name that says which (`Paperlogy 4 Regular`)
        label: weights.length > 0 ? family : officeFamilyName(family, info),
        family,
        ...(korean && known?.ko ? { ko: known.ko } : {}),
        ...(weights.length > 0 ? { open } : {}),
      })
    for (const weight of weights) {
      const listed = matches ? open : weight.name !== family && matchesFontQuery(query, weight.name)
      if (!listed) continue
      rows.push({
        key: `${family}\n${weight.name}`,
        name: weight.name,
        label: matches ? weight.label : weight.name,
        family,
        ...(matches ? { nested: true } : {}),
      })
    }
  }
  return rows
}

/** The listed family whose weight the font in use is, to open its row; undefined for a family itself. */
export function familyOfFont(
  name: string | null | undefined,
  families: readonly string[],
  info?: FontFamilyInfoMap,
): string | undefined {
  if (!name || families.includes(name)) return undefined
  return families.find((family) => info?.get(family)?.weights?.some((w) => w.name === name))
}

type FaceCtor = new (family: string, source: string, descriptors: FontFaceDescriptors) => FontFace

/** What registering weights needs of the page */
export interface FontWeightEnv {
  readonly fonts?: Pick<FontFaceSet, 'add'> | undefined
  /** the families the page already has faces of its own for, lower case */
  readonly taken?: ReadonlySet<string> | undefined
  readonly Face?: FaceCtor | undefined
  /** whether the page draws a font by this name as it is */
  readonly draws?: ((name: string) => boolean) | undefined
}

const PROBE = 'Ilmg19가나다中文'
const familyKey = (family: string) =>
  family
    .trim()
    .replace(/^(["'])(.*)\1$/, '$2')
    .toLowerCase()

function pageEnv(): FontWeightEnv {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return {}
  const fonts = document.fonts
  return {
    fonts,
    taken: new Set([...fonts].map((face) => familyKey(face.family))),
    Face: FontFace,
    draws: pageDraws(),
  }
}

function pageDraws(): ((name: string) => boolean) | undefined {
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return undefined
  const width = (stack: string) => {
    ctx.font = `64px ${stack}`
    return ctx.measureText(PROBE).width
  }
  const rest = ['monospace', 'serif'].map((generic) => [generic, width(generic)] as const)
  return (name) => rest.some(([generic, w]) => width(`${JSON.stringify(name)}, ${generic}`) !== w)
}

const registered = new Set<string>()

/** The weights this page draws through faces of its own, lower case */
export const registeredFontWeights: ReadonlySet<string> = registered

/** A weight this page draws through a face of its own (registerFontWeights) */
export const isRegisteredFontWeight = (name: string | null | undefined): boolean =>
  !!name && registered.has(familyKey(name))

/** The weights whose names the page does not draw as they are, a family at a time */
function* undrawn(info: FontFamilyInfoMap, env: FontWeightEnv): Generator<FontWeight | null> {
  for (const [family, { weights = [] }] of info) {
    for (const weight of weights) {
      const key = familyKey(weight.name)
      if (weight.name === family || weight.local.length === 0) continue
      if (registered.has(key) || env.taken?.has(key)) continue
      yield env.draws!(weight.name) ? null : weight
    }
  }
}

function addFace({ name, weight, stretch, local }: FontWeight, env: FontWeightEnv): boolean {
  if (registered.has(familyKey(name))) return false
  try {
    env.fonts!.add(
      new env.Face!(name, local.map((file) => `local(${JSON.stringify(file)})`).join(', '), {
        weight: String(weight),
        ...(stretch === undefined ? {} : { stretch: `${stretch}%` }),
      }),
    )
  } catch {
    return false
  }
  registered.add(familyKey(name))
  return true
}

const usable = (env: FontWeightEnv) => !!env.fonts && !!env.Face && !!env.draws

/**
 * Lets the page draw the weights by the names documents give them. The system finds some of those
 * names itself (most on Windows, few on a Mac); each of the others becomes a face over the
 * installed file. The weight is stated because one file holds every weight of a variable font, and
 * a face that says nothing of it is drawn at the plain one.
 *
 * Nothing is read until text uses a face. Returns the names registered.
 */
export function registerFontWeights(
  info: FontFamilyInfoMap,
  env: FontWeightEnv = pageEnv(),
): string[] {
  if (!usable(env)) return []
  return [...undrawn(info, env)].flatMap((w) => (w && addFace(w, env) ? [w.name] : []))
}

const REMEMBERED = 'genoffice.fontWeights'
/** How long one turn of looking may hold up the page */
const TURN_MS = 6

/**
 * registerFontWeights in the page's idle time: to find out whether a name is drawn, its file is
 * opened, close to a second for a PC with many fonts. What was found is kept for the next page
 * with the same fonts. Resolves to whether anything was registered.
 */
export async function registerFontWeightsWhenIdle(
  info: FontFamilyInfoMap,
  whenIdle: (run: () => void) => void,
  env: FontWeightEnv = pageEnv(),
  store: Pick<Storage, 'getItem' | 'setItem'> | undefined = pageStore(),
): Promise<boolean> {
  if (!usable(env)) return false
  const every = [...info.values()].flatMap(({ weights = [] }) => weights)
  if (every.length === 0) return false
  const names = every.map((w) => w.name).join('\n')
  try {
    const kept = JSON.parse(store?.getItem(REMEMBERED) ?? 'null') as {
      names?: string
      undrawn?: string[]
    } | null
    if (kept?.names === names && Array.isArray(kept.undrawn)) {
      const wanted = new Set(kept.undrawn)
      const faces = every.filter((w) => wanted.has(w.name) && !env.taken?.has(familyKey(w.name)))
      return faces.filter((w) => addFace(w, env)).length > 0
    }
  } catch {
    // written by something else: look again
  }
  const found: string[] = []
  const looking = undrawn(info, env)
  for (let done = false; !done;) {
    await new Promise<void>((resolve) => whenIdle(resolve))
    const until = performance.now() + TURN_MS
    do {
      const next = looking.next()
      done = !!next.done
      if (!next.done && next.value && addFace(next.value, env)) found.push(next.value.name)
    } while (!done && performance.now() < until)
  }
  try {
    store?.setItem(REMEMBERED, JSON.stringify({ names, undrawn: found }))
  } catch {
    // no room, or storage is off: the next page looks again
  }
  return found.length > 0
}

function pageStore(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/**
 * The package around a Word, PowerPoint or Excel file: which part is what, and which
 * part belongs to which (Open Packaging Conventions).
 */
import type { OpenRefusal } from './types'
import { byNumber, Parts } from './parts'
import { withCopies, UnitList } from './unit-list'
import { readStory, type StoryOptions } from './story'
import type { PlaceWhere } from './types'
import { scanXml } from './xml-text'
import { FileRefusal, isOleFile } from './zip'

/** The stream an encrypted package lies in; OLE names are UTF-16 */
const ENCRYPTED_PACKAGE = Buffer.from('EncryptedPackage', 'utf16le')

export interface Relation {
  id: string
  /** the last word of its type: `chart`, `notesSlide` */
  type: string
  /** the name of the part, '' for something outside the file */
  target: string
}

export class OfficeFile extends Parts {
  private readonly types = new Map<string, string>()
  private readonly byLowerCase: Map<string, string>
  private readonly relations = new Map<string, Relation[]>()

  constructor(bytes: Uint8Array) {
    if (isOleFile(bytes)) {
      const reason: OpenRefusal = Buffer.from(
        bytes.buffer,
        bytes.byteOffset,
        bytes.length,
      ).includes(ENCRYPTED_PACKAGE)
        ? 'password'
        : 'unsupported'
      throw new FileRefusal(reason, 'an OLE file')
    }
    super(bytes)
    if (this.names.some((name) => /^_xmlsignatures\/[^/]+\.xml$/i.test(name))) {
      throw new FileRefusal('signed', 'signed')
    }
    this.byLowerCase = new Map(this.names.map((name) => [name.toLowerCase(), name]))
    this.readTypes()
  }

  private readTypes(): void {
    const defaults = new Map<string, string>()
    const overrides = new Map<string, string>()
    scanXml(this.xml(this.nameOf('[Content_Types].xml') ?? '[Content_Types].xml'), {
      elements: {
        'ct:Default': {
          open: (tag) =>
            defaults.set(
              (tag.attr('Extension') ?? '').toLowerCase(),
              tag.attr('ContentType') ?? '',
            ),
        },
        'ct:Override': {
          open: (tag) => {
            const name = this.nameOf((tag.attr('PartName') ?? '').replace(/^\//, ''))
            if (name) overrides.set(name, tag.attr('ContentType') ?? '')
          },
        },
      },
    })
    for (const name of this.names) {
      const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
      const type = overrides.get(name) ?? defaults.get(extension)
      if (type) this.types.set(name, type)
    }
  }

  /** The entry of a part; names count without regard to case */
  nameOf(name: string): string | undefined {
    return this.has(name) ? name : this.byLowerCase.get(name.toLowerCase())
  }

  /** The parts of a content type (its ending), in the order of their numbers */
  partsOf(type: RegExp): string[] {
    return [...this.types]
      .filter(([, own]) => type.test(own))
      .map(([name]) => name)
      .sort(byNumber)
  }

  /** What a part refers to; for '' the package itself */
  relationsOf(part: string): Relation[] {
    let relations = this.relations.get(part)
    if (relations) return relations
    relations = []
    const slash = part.lastIndexOf('/') + 1
    const name = this.nameOf(`${part.slice(0, slash)}_rels/${part.slice(slash)}.rels`)
    if (name) {
      scanXml(this.xml(name), {
        elements: {
          'rel:Relationship': {
            open: (tag) => {
              const type = tag.attr('Type') ?? ''
              const outside = tag.attr('TargetMode')?.toLowerCase() === 'external'
              const target = outside ? undefined : this.resolve(part, tag.attr('Target') ?? '')
              relations!.push({
                id: tag.attr('Id') ?? '',
                type: type.slice(type.lastIndexOf('/') + 1),
                target: target ?? '',
              })
            },
          },
        },
      })
    }
    this.relations.set(part, relations)
    return relations
  }

  /** The parts a part refers to with relations of this type, in their order there */
  related(part: string, type: string): string[] {
    return this.relationsOf(part)
      .filter((relation) => relation.type === type && relation.target)
      .map((relation) => relation.target)
  }

  private resolve(from: string, target: string): string | undefined {
    let path = target.replaceAll('\\', '/')
    try {
      path = decodeURIComponent(path)
    } catch {
      // not an encoded name: taken as it is
    }
    const steps = path.startsWith('/') ? [] : from.split('/').slice(0, -1)
    for (const step of path.split('/')) {
      if (step === '..') steps.pop()
      else if (step && step !== '.') steps.push(step)
    }
    return this.nameOf(steps.join('/'))
  }
}

/**
 * The diagrams (SmartArt) a part shows. Each is stored twice, as the outline it is made
 * of and as the shapes drawn from it; both hold the same paragraphs.
 */
export function readDiagrams(
  file: OfficeFile,
  owner: string,
  where: PlaceWhere,
  list: UnitList,
  options?: StoryOptions,
): void {
  for (const data of file.related(owner, 'diagramData')) {
    if (!list.claim(data)) continue
    let drawingId: string | undefined
    scanXml(file.xml(data), {
      elements: { 'dsp:dataModelExt': { open: (tag) => (drawingId = tag.attr('relId')) } },
    })
    const drawing =
      file.relationsOf(owner).find(({ id }) => id === drawingId)?.target ||
      file.nameOf(data.replace(/data(\d*\.xml)$/i, 'drawing$1'))
    const outline = new UnitList()
    readStory(data, file.xml(data), where, outline, options)
    const shapes = new UnitList()
    if (drawing && list.claim(drawing)) {
      readStory(drawing, file.xml(drawing), where, shapes, options)
    }
    list.addAll(withCopies(outline.done(), shapes.done()))
  }
}

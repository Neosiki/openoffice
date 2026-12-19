// Links to a place in the open document, as the desktop's tools teach the model to write them
// ([B12](sheetnav://B12)). One the open document can follow is a link; any other is only its words.
import type { EditorAiLinks } from '../editors/editorKind'

const NAV_LINK = /\[([^\]\n]+)\]\(([a-z]+nav:\/\/(?:[^\s()]|\([^\s()]*\))*)\)/g

export function readableAiText(text: string, links?: Pick<EditorAiLinks, 'scheme'>): string {
  return text.replace(NAV_LINK, (whole: string, label: string, href: string) =>
    links && href.startsWith(links.scheme) ? whole : label,
  )
}

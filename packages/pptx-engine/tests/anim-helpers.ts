const END = '</p:childTnLst></p:cTn></p:par>'

/** The <p:par> of the first effect in a timing */
export const effectPar = (timing: string): string => {
  const at = timing.search(/<p:par><p:cTn id="\d+" presetID/)
  return timing.slice(at, timing.indexOf(END, at) + END.length)
}

export const unnumbered = (xml: string): string => xml.replace(/(<p:cTn id=")\d+/g, '$1')

/** When each behaviour of the first effect in a timing starts, and how long it runs */
export const behaviorTimes = (timing: string): Array<[number, number]> => {
  const at = timing.search(/<p:cTn id="\d+" presetID/)
  const own = timing.slice(timing.indexOf('<p:childTnLst>', at))
  return [
    ...own.matchAll(/<p:cTn id="\d+" dur="(\d+)"[^>]*>(?:<p:stCondLst><p:cond delay="(\d+)"\/>)?/g),
  ].map((m) => [Number(m[2] ?? 0), Number(m[1])])
}

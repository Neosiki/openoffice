/** Split only top-level selectors; commas in :is(), attributes, or escaped names stay put. */
export function scopeSelectors(selector: string, scope: string): string {
  const parts: string[] = []
  let start = 0
  let depth = 0
  let quote = ''
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i]!
    if (char === '\\') {
      i += 1
    } else if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (char === '(' || char === '[') {
      depth += 1
    } else if (char === ')' || char === ']') {
      depth -= 1
    } else if (char === ',' && depth === 0) {
      parts.push(selector.slice(start, i))
      start = i + 1
    }
  }
  parts.push(selector.slice(start))
  return parts
    .map((part) => {
      const item = part.trim()
      const root = /^(?:html|body|:root)(?![\w-])/u
      return root.test(item) ? item.replace(root, scope) : `${scope} ${item}`
    })
    .join(', ')
}

/** Parse the PC stylesheet without activating it, then keep its selectors inside the page view. */
export function scopedStyles(document: Document, css: string, scope: string): string {
  return inactiveRules(document, css, (list) => scoped(list, scope))
}

/** Only what the PC stylesheet says for paper (`@media print`), for everything inside `scope`. */
export function printStyles(document: Document, css: string, scope: string): string {
  return inactiveRules(document, css, (list) =>
    Array.from(list, (rule) =>
      preludeOf(rule) === PRINT ? scoped((rule as CSSConditionRule).cssRules, scope) : '',
    ).join('\n'),
  )
}

const PRINT = '@media print'

const preludeOf = (rule: CSSRule): string | null =>
  'conditionText' in rule && 'cssRules' in rule
    ? rule.cssText.slice(0, rule.cssText.indexOf('{')).trim()
    : null

function scoped(list: CSSRuleList, scope: string): string {
  return Array.from(list, (rule) => {
    if ('selectorText' in rule && 'style' in rule) {
      const style = rule as CSSStyleRule
      return `${scopeSelectors(style.selectorText, scope)} { ${style.style.cssText} }`
    }
    const prelude = preludeOf(rule)
    if (prelude === null || prelude === PRINT) return ''
    return `${prelude} { ${scoped((rule as CSSConditionRule).cssRules, scope)} }`
  }).join('\n')
}

function inactiveRules(
  document: Document,
  css: string,
  read: (rules: CSSRuleList) => string,
): string {
  const source = document.createElement('style')
  source.media = 'not all'
  source.textContent = css
  document.head.append(source)
  try {
    return source.sheet ? read(source.sheet.cssRules) : ''
  } finally {
    source.remove()
  }
}

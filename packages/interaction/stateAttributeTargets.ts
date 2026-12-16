/**
 * Which elements a state attribute (`data-hovered`, `data-pressed`) is worth
 * setting on, read out of the stylesheets: the elements some rule selecting
 * on the attribute could match. hoverTracking.ts and pressTracking.ts mark
 * these and skip the rest of a pointer's ancestor chain.
 *
 * Marking the whole chain is correct and costly. Changing an attribute that a
 * rule reads in a descendant selector (`[data-hover-host][data-hovered]
 * .hover-swap-rest`) makes the browser search the whole subtree of the
 * changed element for what the rule could restyle, so a mark on `<html>` or
 * `<body>` is a search of the whole document: a phone's swipe un-hovers the
 * row it landed on, and the next touch hovers again, each time from the root.
 * No rule ever needs `<html>` or `<body>` marked.
 *
 * The element that carries the attribute is not a rule's subject when the
 * rule reaches past it: in `[data-hover-host][data-hovered] .hover-swap-rest`
 * it is the host. So each selector is cut after the compound holding the
 * attribute (or a `:not()` of it, whose element must be marked for the
 * negation to flip), the attribute is taken out, and every other pseudo-class
 * is dropped as well, which only widens what is marked: a control's
 * `:disabled` can change while it is hovered, and a mark it then lacks would
 * be a look missing rather than an extra mark.
 *
 * The answer is read while the page is idle after a tracker is installed
 * (`prepareStateTargets`), kept until a stylesheet is added, removed or loaded
 * (a lazily loaded chunk's CSS arrives after the first pointer move) and then
 * read again; `onStylesChanged` tells the trackers, so they re-mark the chain
 * they hold. A sheet that cannot be read (cross-origin) is skipped; with no rule
 * read at all, every element matches, which is the correct, costly answer.
 */

/** Splits a selector list at its top-level commas (not those inside `:is()`, `:not()`...). */
function splitSelectorList(selectorText: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < selectorText.length; index += 1) {
    const char = selectorText[index]
    if (char === '(' || char === '[') depth += 1
    else if (char === ')' || char === ']') depth -= 1
    else if (char === ',' && depth === 0) {
      parts.push(selectorText.slice(start, index))
      start = index + 1
    }
  }
  parts.push(selectorText.slice(start))
  return parts.map((part) => part.trim()).filter((part) => part.length > 0)
}

/** Drops every pseudo-class and pseudo-element, with its argument, from `selector`. */
function withoutPseudos(selector: string): string {
  let out = ''
  for (let index = 0; index < selector.length; index += 1) {
    const char = selector[index]
    if (char === '[') {
      // An attribute selector is copied whole; a colon inside its value is not a pseudo.
      const end = selector.indexOf(']', index)
      out += selector.slice(index, end + 1)
      index = end
      continue
    }
    if (char !== ':') {
      out += char
      continue
    }
    let end = index + 1
    if (selector[end] === ':') end += 1
    while (end < selector.length && /[\w-]/.test(selector[end])) end += 1
    if (selector[end] === '(') {
      let depth = 0
      for (; end < selector.length; end += 1) {
        if (selector[end] === '(') depth += 1
        else if (selector[end] === ')') {
          depth -= 1
          if (depth === 0) { end += 1; break }
        }
      }
    }
    index = end - 1
  }
  return out
}

/** A complex selector's compounds and the combinators between them, split at the top level. */
function compoundsOf(selector: string): Array<{ combinator: string; compound: string }> {
  const out: Array<{ combinator: string; compound: string }> = []
  let depth = 0
  let combinator = ''
  let compound = ''
  for (let index = 0; index < selector.length; index += 1) {
    const char = selector[index]
    if (char === '(' || char === '[') depth += 1
    else if (char === ')' || char === ']') depth -= 1
    if (depth === 0 && (char === ' ' || char === '>' || char === '+' || char === '~')) {
      if (compound.length > 0) {
        out.push({ combinator, compound })
        compound = ''
        combinator = ''
      }
      if (char !== ' ') combinator = char
      continue
    }
    compound += char
  }
  if (compound.length > 0) out.push({ combinator, compound })
  return out
}

/**
 * The selector for the elements that carry `attribute` in one complex
 * selector (one part of a list), or null when the part does not select on
 * it: the compounds up to the one holding the attribute, that one without it.
 * A compound left saying nothing about its element is `*`.
 */
export function stateTargetSelector(selector: string, attribute: string): string | null {
  const token = `[${attribute}]`
  if (!selector.includes(token)) return null
  const compounds = compoundsOf(selector)
  const at = compounds.findIndex(({ compound }) => compound.includes(token))
  if (at < 0) return null
  return compounds.slice(0, at + 1).map(({ combinator, compound }, index) => {
    const bare = withoutPseudos(index === at ? compound.split(token).join('') : compound) || '*'
    return index === 0 ? bare : `${combinator ? ` ${combinator} ` : ' '}${bare}`
  }).join('')
}

/**
 * Every rule's targets for each of `attributes`, each as one selector list,
 * or null when none could be read. One walk of the stylesheets serves them
 * all: reading a rule's `selectorText` serializes the selector, and that read,
 * once per rule, is most of the walk's cost.
 */
function readTargets(attributes: readonly string[]): Map<string, string | null> {
  const found = new Map(attributes.map((attribute) => [attribute, new Set<string>()]))
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    collect(rules, found)
  }
  const result = new Map<string, string | null>()
  for (const [attribute, targets] of found) result.set(attribute, asSelector(targets))
  return result
}

function asSelector(targets: Set<string>): string | null {
  if (targets.size === 0 || targets.has('*')) return null
  const selector = Array.from(targets).join(',')
  try {
    document.createElement('div').matches(selector)
  } catch {
    return null
  }
  return selector
}

function collect(rules: CSSRuleList, into: Map<string, Set<string>>): void {
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSStyleRule) {
      const text = rule.selectorText
      for (const [attribute, targets] of into) {
        if (!text.includes(`[${attribute}]`)) continue
        for (const part of splitSelectorList(text)) {
          const target = stateTargetSelector(part, attribute)
          if (target !== null) targets.add(target)
        }
      }
    } else if ('cssRules' in rule) {
      // @media, @supports, @layer: their rules count the same.
      collect((rule as CSSGroupingRule).cssRules, into)
    }
  }
}

const cache = new Map<string, string | null>()
const listeners = new Set<() => void>()
/** Every attribute asked about or prepared: a walk of the stylesheets reads them all. */
const known = new Set<string>()
let watching = false
let preparing = false

/** Reads the targets of every known attribute not yet read, in one walk. */
function fill(): void {
  const missing = Array.from(known).filter((attribute) => !cache.has(attribute))
  if (missing.length === 0) return
  for (const [attribute, selector] of readTargets(missing)) cache.set(attribute, selector)
}

/**
 * Reads the targets while the page is idle, so the first press or hover after
 * start-up (or after a stylesheet arrived) does not pay for the walk: on a
 * phone that is the first touch of a scroll, in the frame it starts.
 */
function fillWhenIdle(): void {
  if (preparing) return
  preparing = true
  const run = () => {
    preparing = false
    fill()
  }
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2000 })
  else setTimeout(run, 200)
}

function watchStyles(): void {
  if (watching) return
  watching = true
  const changed = () => {
    if (cache.size === 0) return
    cache.clear()
    for (const listener of listeners) listener()
    fillWhenIdle()
  }
  new MutationObserver(changed).observe(document.head, { childList: true, subtree: true, characterData: true })
  document.addEventListener('load', (event) => {
    if (event.target instanceof HTMLLinkElement) changed()
  }, true)
}

/** Reads `attribute`'s targets ahead of the first question about them, while the page is idle. */
export function prepareStateTargets(attribute: string): void {
  watchStyles()
  known.add(attribute)
  fillWhenIdle()
}

/** Whether `element` is one some rule on `attribute` could match. */
export function isStateTarget(element: Element, attribute: string): boolean {
  watchStyles()
  let selector = cache.get(attribute)
  if (selector === undefined) {
    known.add(attribute)
    fill()
    selector = cache.get(attribute) ?? null
  }
  return selector === null || element.matches(selector)
}

/** Calls `listener` when the stylesheets changed, so the targets may have. Returns a function that unsubscribes it. */
export function onStylesChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

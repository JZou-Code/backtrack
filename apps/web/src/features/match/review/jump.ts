// How long a jumped-to target stays marked before it settles.
export const HIGHLIGHT_MS = 2600;

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

// The first element marked with one of the tokens, in token order.
export function findTarget(root: ParentNode, tokens: readonly string[]): Element | null {
  for (const token of tokens) {
    // Tokens are made of letters, digits, dash and underscore, so they need no escaping.
    if (!/^[a-z0-9_-]+$/i.test(token)) continue;
    const found = root.querySelector(`[data-evidence~="${token}"]`);
    if (found !== null) return found;
  }
  return null;
}

// Opens every closed <details> around the element, so a patch note in a collapsed hero or item
// row can be seen.
export function openAncestors(element: Element): void {
  let details = element.closest('details');
  while (details !== null) {
    details.open = true;
    details = details.parentElement?.closest('details') ?? null;
  }
}

// The element that takes focus: the target itself when it can, otherwise the nearest root marked
// for it, such as the player timeline around a death mark inside a hidden chart.
function focusTarget(element: Element): HTMLElement | SVGElement | null {
  const hidden = element.closest('[aria-hidden="true"]') !== null;
  if (!hidden && (element instanceof HTMLElement || element instanceof SVGElement)) {
    if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
    return element;
  }
  const root = element.closest('[data-evidence-root]');
  return root instanceof HTMLElement || root instanceof SVGElement ? root : null;
}

const timers = new WeakMap<Element, number>();

// Scrolls to the target, focuses it, and marks it for HIGHLIGHT_MS. Returns false when no target
// is on the page.
export function jumpTo(tokens: readonly string[], root: ParentNode = document): boolean {
  const element = findTarget(root, tokens);
  if (element === null) return false;
  openAncestors(element);
  const reduced = prefersReducedMotion();
  element.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  focusTarget(element)?.focus({ preventScroll: true });
  element.classList.remove('evidence-hit');
  // Restart the animation when the same target is jumped to again.
  void (element as HTMLElement).getBoundingClientRect();
  element.classList.add('evidence-hit');
  const previous = timers.get(element);
  if (previous !== undefined) window.clearTimeout(previous);
  timers.set(
    element,
    window.setTimeout(() => element.classList.remove('evidence-hit'), HIGHLIGHT_MS),
  );
  return true;
}

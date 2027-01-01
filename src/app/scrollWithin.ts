/**
 * Brings something into view by scrolling its list alone. The browser's own way moves everything around the
 * list as well, and with it the board. `heading` is how much of the top is covered by what stays there.
 */
export function scrollWithin(box: HTMLElement, item: HTMLElement, { heading = 0, toTop = false }: { heading?: number; toTop?: boolean } = {}): void {
  const outer = box.getBoundingClientRect();
  const inner = item.getBoundingClientRect();
  const above = inner.top - outer.top - heading;
  const below = inner.bottom - (outer.top + box.clientHeight);
  if (toTop || above < 0) box.scrollTop += above;
  else if (below > 0) box.scrollTop += Math.min(below, above);
}

/** Reveal a chip inside its own rail without scrolling the fixed page/header. */
export function revealHorizontalItem(rail: HTMLElement, item: HTMLElement, behavior: ScrollBehavior = "auto") {
  const viewport = rail.getBoundingClientRect();
  const bounds = item.getBoundingClientRect();
  const style = window.getComputedStyle(rail);
  const left = viewport.left + rail.clientLeft + Math.max(4, Number.parseFloat(style.scrollPaddingLeft) || 0);
  const right = viewport.left + rail.clientLeft + rail.clientWidth - Math.max(4, Number.parseFloat(style.scrollPaddingRight) || 0);
  const delta = bounds.left < left ? bounds.left - left : bounds.right > right ? bounds.right - right : 0;
  if (delta) rail.scrollBy({ left: delta, behavior });
}

/** Moves a pane's texture layer with its text: the layer stands still, and the tile that masks it moves. */
export function syncTextureToScroll(scrollOffsetPx: number, layer: HTMLElement): void {
  // Written as the browser hands it back, so an unmoved texture compares equal.
  const position = `0px ${-scrollOffsetPx}px`
  if (layer.style.maskPosition !== position) layer.style.maskPosition = position
}

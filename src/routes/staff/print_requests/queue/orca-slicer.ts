/** Opens a file of Orion in OrcaSlicer. The slicer needs an address with the host. */
export function orcaSlicerUrl(url: string) {
  const href = new URL(url, window.location.origin).href;
  return `orcaslicer://open?file=${encodeURIComponent(href)}`;
}

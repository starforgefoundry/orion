import type { Component } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';

export type NavPage = { href: string; title: string };
export type NavArea = { title: string; icon: Component; pages: NavPage[] };

/** Tracks which sidebar areas are expanded. The area of the current page opens on each navigation. */
export class StaffNav {
  private readonly expanded = new SvelteSet<string>();

  constructor(
    private readonly getAreas: () => NavArea[],
    private readonly pathname: () => string,
  ) {}

  get areas() {
    return this.getAreas();
  }

  isPageActive(navPage: NavPage) {
    return this.pathname().startsWith(navPage.href);
  }

  isAreaActive(area: NavArea) {
    return area.pages.some((navPage) => this.isPageActive(navPage));
  }

  isExpanded(area: NavArea) {
    return this.expanded.has(area.title);
  }

  toggle(area: NavArea) {
    if (!this.expanded.delete(area.title)) this.expanded.add(area.title);
  }

  expandActiveArea() {
    for (const area of this.areas) {
      if (this.isAreaActive(area)) this.expanded.add(area.title);
    }
  }
}

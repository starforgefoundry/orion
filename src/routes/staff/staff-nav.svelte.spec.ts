import { describe, expect, it } from 'vitest';
import type { Component } from 'svelte';
import { StaffNav, type NavArea } from './staff-nav.svelte';

const ICON = (() => {}) as unknown as Component;

const CLASSES: NavArea = {
  title: 'Classes',
  icon: ICON,
  pages: [
    { href: '/staff/classes/calendar', title: 'Calendar' },
    { href: '/staff/classes/catalog', title: 'Catalog' },
  ],
};

const MEMBERS: NavArea = {
  title: 'Members',
  icon: ICON,
  pages: [
    { href: '/staff/members', title: 'Members' },
    { href: '/staff/visits', title: 'Visits' },
  ],
};

function nav(pathname: string) {
  return new StaffNav(
    () => [CLASSES, MEMBERS],
    () => pathname,
  );
}

describe(StaffNav.name, () => {
  it('marks the page and area of the current path as active', () => {
    const subject = nav('/staff/visits/42');

    expect(subject.isPageActive(MEMBERS.pages[1])).toBe(true);
    expect(subject.isPageActive(MEMBERS.pages[0])).toBe(false);
    expect(subject.isAreaActive(MEMBERS)).toBe(true);
    expect(subject.isAreaActive(CLASSES)).toBe(false);
  });

  it('expands only the active area', () => {
    const subject = nav('/staff/classes/catalog');

    subject.expandActiveArea();

    expect(subject.isExpanded(CLASSES)).toBe(true);
    expect(subject.isExpanded(MEMBERS)).toBe(false);
  });

  it('toggles an area open and closed', () => {
    const subject = nav('/staff/classes/catalog');

    subject.toggle(MEMBERS);
    expect(subject.isExpanded(MEMBERS)).toBe(true);

    subject.toggle(MEMBERS);
    expect(subject.isExpanded(MEMBERS)).toBe(false);
  });
});

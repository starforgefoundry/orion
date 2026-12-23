import { ACCESS_BASIS, SUBSCRIPTION_STATUS, type AccessBasis } from '$lib/utils/member-enums';
import type {
  DayPass,
  Member,
  MemberSubscription,
  Organization,
  OrganizationMember,
} from '$lib/server/db/schema';
import { SPACE_ZONE, spaceDate } from '$lib/utils/space';
import { DateTime } from 'luxon';

export type { AccessBasis };

export type MemberAccessContext = {
  member: Member;
  hasWaiver: boolean;
  subscriptions: MemberSubscription[];
  organizations: { membership: OrganizationMember; organization: Organization }[];
  dayPasses: DayPass[];
};

export type MemberAccess = {
  basis: AccessBasis;
  /** Set when admitting this member should use up an unused day pass. */
  dayPassToUse?: DayPass;
};

/** Access lasts through the whole chosen day in the space's time zone. */
export function accessEndOfDay(date: string | null) {
  return date === null ? null : DateTime.fromISO(date, { zone: SPACE_ZONE }).endOf('day');
}

function isActive(subscription: MemberSubscription) {
  return subscription.status === SUBSCRIPTION_STATUS.ACTIVE && !subscription.accessEndedDate;
}

/** The last day a member paid for. Square moves it on each payment, so it identifies the cycle. */
export function paidCycleEndDate(context: MemberAccessContext, now: DateTime) {
  const latest = context.subscriptions
    .filter(isActive)
    .flatMap((subscription) => subscription.chargedThroughDate ?? [])
    .toSorted()
    .at(-1);
  return latest && latest >= spaceDate(now) ? latest : undefined;
}

function hasActiveOrganization(organizations: MemberAccessContext['organizations'], now: DateTime) {
  return organizations.some(
    ({ membership, organization }) =>
      !membership.removedDate &&
      !organization.archived &&
      organization.grantsAccess &&
      (!organization.accessEndDate || organization.accessEndDate > now),
  );
}

/** Ignores whether the organization currently grants access. */
export function belongsToOrganization(context: MemberAccessContext) {
  return context.organizations.some(
    ({ membership, organization }) => !membership.removedDate && !organization.archived,
  );
}

/** Membership perks (like print discounts) come from a subscription or an organization, never a day pass. */
export function hasMembership(context: MemberAccessContext, now: DateTime) {
  return context.subscriptions.some(isActive) || hasActiveOrganization(context.organizations, now);
}

export function resolveAccess(context: MemberAccessContext, now: DateTime): MemberAccess {
  if (context.subscriptions.some(isActive)) return { basis: ACCESS_BASIS.SUBSCRIPTION };
  if (hasActiveOrganization(context.organizations, now)) {
    return { basis: ACCESS_BASIS.ORGANIZATION };
  }

  const today = spaceDate(now);
  if (context.dayPasses.some((pass) => pass.usedDate === today)) {
    return { basis: ACCESS_BASIS.DAY_PASS };
  }

  const unused = context.dayPasses
    .filter((pass) => !pass.usedDate)
    .toSorted((a, b) => a.purchasedDate.toMillis() - b.purchasedDate.toMillis());
  if (unused.length > 0) return { basis: ACCESS_BASIS.DAY_PASS, dayPassToUse: unused[0] };

  return { basis: ACCESS_BASIS.NONE };
}

import {
  MEMBER_EMAIL_TRIGGER,
  MEMBER_EMAIL_TYPE,
  type MemberEmailTrigger,
} from '$lib/utils/member-enums';
import type { DayPass, Member } from '$lib/server/db/schema';
import type { MemberEmailRepository } from '$lib/server/repositories/member-email.repository';
import { sendTemplate, type EmailRepositories } from '$lib/server/utils/email';
import { SENDERS } from '$lib/server/utils/email-templates/senders';
import { onboardingUrl, passLinks } from '$lib/server/utils/member-links';
import type { EmailTemplateKey } from '$lib/utils/email-templates';
import { SPACE_NAME } from '$lib/utils/space';

const DAY_PASS_TEMPLATE: EmailTemplateKey = 'day_pass';
const GUEST_PASS_TEMPLATE: EmailTemplateKey = 'guest_pass';

type OnboardingTemplate = Extract<EmailTemplateKey, 'member_welcome' | 'member_pass_setup'>;

const ONBOARDING_TEMPLATE: Record<MemberEmailTrigger, OnboardingTemplate> = {
  [MEMBER_EMAIL_TRIGGER.SUBSCRIPTION]: 'member_welcome',
  [MEMBER_EMAIL_TRIGGER.ORGANIZATION]: 'member_welcome',
  [MEMBER_EMAIL_TRIGGER.DAY_PASS]: 'member_welcome',
  [MEMBER_EMAIL_TRIGGER.MANUAL]: 'member_pass_setup',
  [MEMBER_EMAIL_TRIGGER.SELF_SERVICE]: 'member_pass_setup',
};

const ONBOARDING_INTRO: Record<MemberEmailTrigger, string> = {
  [MEMBER_EMAIL_TRIGGER.SUBSCRIPTION]: `Thanks for becoming a member of ${SPACE_NAME}!`,
  [MEMBER_EMAIL_TRIGGER.ORGANIZATION]: `Your organization has given you access to ${SPACE_NAME}.`,
  [MEMBER_EMAIL_TRIGGER.DAY_PASS]: `Thanks for picking up a day pass at ${SPACE_NAME}!`,
  [MEMBER_EMAIL_TRIGGER.MANUAL]: `Thanks for being a member of ${SPACE_NAME}! Check-in now uses a digital member pass.`,
  [MEMBER_EMAIL_TRIGGER.SELF_SERVICE]: 'Here is the member pass link you asked for.',
};

export type MemberNotificationRepositories = EmailRepositories & {
  memberEmailRepository: MemberEmailRepository;
};

/** Emails a member their pass setup link and records the send. */
export async function sendOnboarding(
  repos: MemberNotificationRepositories,
  member: Member,
  trigger: MemberEmailTrigger,
): Promise<void> {
  await sendTemplate(repos, member.email, SENDERS.members, ONBOARDING_TEMPLATE[trigger], {
    memberName: member.name,
    introMessage: ONBOARDING_INTRO[trigger],
    onboardingUrl: onboardingUrl(member),
  });
  await repos.memberEmailRepository.log(member.id, MEMBER_EMAIL_TYPE.ONBOARDING, trigger);
}

export async function sendDayPass(
  repos: MemberNotificationRepositories,
  member: Member,
  dayPass: DayPass,
): Promise<void> {
  await sendTemplate(repos, member.email, SENDERS.members, DAY_PASS_TEMPLATE, {
    memberName: member.name,
    ...passLinks(dayPass),
  });
  await repos.memberEmailRepository.log(
    member.id,
    MEMBER_EMAIL_TYPE.DAY_PASS,
    MEMBER_EMAIL_TRIGGER.DAY_PASS,
  );
}

export async function sendGuestPass(
  repos: MemberNotificationRepositories,
  guest: Member,
  host: Member,
  dayPass: DayPass,
): Promise<void> {
  await sendTemplate(repos, guest.email, SENDERS.members, GUEST_PASS_TEMPLATE, {
    guestName: guest.name,
    hostName: host.name,
    ...passLinks(dayPass),
  });
  await repos.memberEmailRepository.log(
    guest.id,
    MEMBER_EMAIL_TYPE.DAY_PASS,
    MEMBER_EMAIL_TRIGGER.SELF_SERVICE,
  );
}

import { KIOSK_CHECK_IN_STATUS } from '$lib/remotes/dtos/kiosk.dto';
import type { CarBayBooking, ClassBooking, ClassInstance, DayPass } from '$lib/server/db/schema';
import type { ClassPass, IssuedPass } from '$lib/server/repositories/pass.repository';
import type { MemberAccessContext } from '$lib/server/utils/member-access';
import { SPACE_ZONE, spaceDate } from '$lib/utils/space';
import { factory } from '$test/factory';
import { newTestService, stubSettings, type ServiceMocks } from '$test/utils';
import { DateTime } from 'luxon';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendGuestPass } from '$lib/server/utils/member-notification';
import { GUEST_IS_A_MEMBER, GUEST_PASS_USED, HOST_NOT_PAYING, KioskService } from './kiosk.service';

vi.mock('$lib/server/utils/member-notification', { spy: true });

const NOW = DateTime.fromISO('2026-10-16T15:00:00', { zone: SPACE_ZONE }) as DateTime<true>;
const TODAY = spaceDate(NOW);

const member = factory.member({ name: 'Ada Lovelace', email: 'ada@example.com' });

const activeSubscription = factory.memberSubscription({
  memberId: member.id,
  startDate: '2026-01-01',
  chargedThroughDate: '2026-10-31',
});
const CYCLE_END = '2026-10-31';

function dayPass(overrides: Partial<DayPass> = {}) {
  return factory.dayPass({
    memberId: member.id,
    purchasedDate: NOW.minus({ days: 3 }),
    ...overrides,
  });
}

const membershipPass = factory.membershipPass({ member });

function classPass(
  instanceOverrides: Partial<ClassInstance> = {},
  bookingOverrides: Partial<ClassBooking> = {},
): ClassPass {
  return factory.classPass({
    passToken: 'class-token',
    member,
    booking: factory.classBooking({
      memberId: member.id,
      customerName: member.name,
      customerEmail: member.email,
      ...bookingOverrides,
    }),
    instance: factory.classInstance({ date: TODAY, ...instanceOverrides }),
    catalog: factory.classCatalog({ name: 'Intro to Welding' }),
  });
}

function context(overrides: Partial<MemberAccessContext> = {}) {
  return factory.memberAccessContext({ member, ...overrides });
}

describe(KioskService.name, () => {
  let sut: KioskService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(KioskService));
    mocks.passRepository.getByToken.mockResolvedValue(membershipPass);
    mocks.memberRepository.getAccessContext.mockResolvedValue(context());
    mocks.visitRepository.create.mockResolvedValue(factory.visit({ memberId: member.id }));
    mocks.visitRepository.recordAdmission.mockResolvedValue(factory.visit({ memberId: member.id }));
    mocks.waiverRepository.submit.mockResolvedValue(factory.waiver({ memberId: member.id }));
    mocks.dayPassRepository.canGiveGuestPass.mockResolvedValue(false);
  });

  describe('checkIn', () => {
    it('reads the pass token out of a scanned pass URL', async () => {
      await sut.checkIn(`https://example.com/pass/${member.passToken}?ref=qr`, NOW);

      expect(mocks.passRepository.getByToken).toHaveBeenCalledWith(member.passToken);
    });

    it('reports unknown passes without recording a visit', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(undefined);

      const result = await sut.checkIn('nope', NOW);

      expect(result).toEqual({ status: KIOSK_CHECK_IN_STATUS.UNKNOWN_PASS });
      expect(mocks.visitRepository.create).not.toHaveBeenCalled();
    });

    it('asks for a waiver without recording a visit when none is on file', async () => {
      mocks.memberRepository.getAccessContext.mockResolvedValue(
        context({ hasWaiver: false, subscriptions: [activeSubscription] }),
      );

      const result = await sut.checkIn(member.passToken, NOW);

      expect(result).toEqual({
        status: KIOSK_CHECK_IN_STATUS.NEEDS_WAIVER,
        passToken: member.passToken,
        name: member.name,
        email: member.email,
      });
      expect(mocks.visitRepository.create).not.toHaveBeenCalled();
    });

    it('does not use a day pass when the member still needs a waiver', async () => {
      mocks.memberRepository.getAccessContext.mockResolvedValue(
        context({ hasWaiver: false, dayPasses: [dayPass()] }),
      );

      await sut.checkIn(member.passToken, NOW);

      expect(mocks.visitRepository.recordAdmission).not.toHaveBeenCalled();
    });

    it('denies members without any access', async () => {
      const result = await sut.checkIn(member.passToken, NOW);

      expect(result).toEqual({
        status: KIOSK_CHECK_IN_STATUS.DENIED,
        name: member.name,
        reason: 'no_access',
      });
      expect(mocks.visitRepository.create).toHaveBeenCalledExactlyOnceWith({
        memberId: member.id,
        source: 'kiosk',
        accessBasis: 'none',
        outcome: 'denied_no_access',
      });
    });

    it('admits members with an active subscription', async () => {
      mocks.memberRepository.getAccessContext.mockResolvedValue(
        context({ subscriptions: [activeSubscription] }),
      );

      const result = await sut.checkIn(member.passToken, NOW);

      expect(result).toEqual({
        status: KIOSK_CHECK_IN_STATUS.ADMITTED,
        name: member.name,
        basis: 'subscription',
      });
      expect(mocks.visitRepository.recordAdmission).toHaveBeenCalledExactlyOnceWith(
        { memberId: member.id, source: 'kiosk', accessBasis: 'subscription' },
        undefined,
        TODAY,
      );
    });

    it('offers a guest pass while the member has one to give', async () => {
      mocks.memberRepository.getAccessContext.mockResolvedValue(
        context({ subscriptions: [activeSubscription] }),
      );
      mocks.dayPassRepository.canGiveGuestPass.mockResolvedValue(true);

      expect(await sut.checkIn(member.passToken, NOW)).toMatchObject({
        status: KIOSK_CHECK_IN_STATUS.ADMITTED,
        hostPassToken: member.passToken,
      });
      expect(mocks.dayPassRepository.canGiveGuestPass).toHaveBeenCalledWith(member.id, CYCLE_END);
    });

    it('does not offer a guest pass to organization members', async () => {
      mocks.memberRepository.getAccessContext.mockResolvedValue(
        context({ organizations: [factory.organizationAccess()] }),
      );
      mocks.dayPassRepository.canGiveGuestPass.mockResolvedValue(true);

      expect(await sut.checkIn(member.passToken, NOW)).not.toHaveProperty('hostPassToken');
    });

    it('does not offer a guest pass on a class pass scan', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(classPass());
      mocks.memberRepository.getAccessContext.mockResolvedValue(
        context({ subscriptions: [activeSubscription] }),
      );
      mocks.dayPassRepository.canGiveGuestPass.mockResolvedValue(true);

      expect(await sut.checkIn('class-token', NOW)).not.toHaveProperty('hostPassToken');
    });

    it('uses an unused day pass for today', async () => {
      const unused = dayPass();
      mocks.memberRepository.getAccessContext.mockResolvedValue(context({ dayPasses: [unused] }));

      const result = await sut.checkIn(member.passToken, NOW);

      expect(result).toEqual({
        status: KIOSK_CHECK_IN_STATUS.ADMITTED,
        name: member.name,
        basis: 'day_pass',
      });
      expect(mocks.visitRepository.recordAdmission).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ accessBasis: 'day_pass' }),
        unused,
        TODAY,
      );
    });

    it('re-admits on a day pass already used today without using another', async () => {
      mocks.memberRepository.getAccessContext.mockResolvedValue(
        context({ dayPasses: [dayPass({ usedDate: TODAY }), dayPass()] }),
      );

      const result = await sut.checkIn(member.passToken, NOW);

      expect(result).toMatchObject({ status: KIOSK_CHECK_IN_STATUS.ADMITTED, basis: 'day_pass' });
      expect(mocks.visitRepository.recordAdmission).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        undefined,
        TODAY,
      );
    });
  });

  describe('checkIn with a day pass ticket', () => {
    function ticket(overrides: Partial<DayPass> = {}): IssuedPass {
      return factory.dayPassTicket({ passToken: 'day-token', member, dayPass: dayPass(overrides) });
    }

    it('uses that day pass', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(ticket({ id: 'scanned-pass' }));

      const result = await sut.checkIn('day-token', NOW);

      expect(result).toMatchObject({ status: KIOSK_CHECK_IN_STATUS.ADMITTED, basis: 'day_pass' });
      expect(mocks.visitRepository.recordAdmission).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        expect.objectContaining({ id: 'scanned-pass' }),
        TODAY,
      );
    });

    it('lets the holder back in on the day it was used', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(ticket({ usedDate: TODAY }));

      const result = await sut.checkIn('day-token', NOW);

      expect(result).toMatchObject({ status: KIOSK_CHECK_IN_STATUS.ADMITTED });
      expect(mocks.visitRepository.recordAdmission).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        undefined,
        TODAY,
      );
    });

    it('denies a day pass used on an earlier day', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(ticket({ usedDate: '2026-10-01' }));

      const result = await sut.checkIn('day-token', NOW);

      expect(result).toEqual({
        status: KIOSK_CHECK_IN_STATUS.DENIED,
        name: member.name,
        reason: 'already_used',
      });
      expect(mocks.visitRepository.create).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ accessBasis: 'day_pass', outcome: 'denied_no_access' }),
      );
    });
  });

  describe('checkIn with a class pass', () => {
    it('admits on the day of the class and names the class', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(classPass());

      const result = await sut.checkIn('class-token', NOW);

      expect(result).toEqual({
        status: KIOSK_CHECK_IN_STATUS.ADMITTED,
        name: member.name,
        basis: 'class',
        detail: 'Intro to Welding',
      });
      expect(mocks.visitRepository.recordAdmission).toHaveBeenCalledExactlyOnceWith(
        { memberId: member.id, source: 'kiosk', accessBasis: 'class' },
        undefined,
        TODAY,
      );
    });

    it('denies on any other day', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(classPass({ date: '2026-10-17' }));

      const result = await sut.checkIn('class-token', NOW);

      expect(result).toMatchObject({ status: KIOSK_CHECK_IN_STATUS.DENIED, reason: 'not_today' });
    });

    it('denies a canceled booking', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(classPass({}, { status: 'canceled' }));

      const result = await sut.checkIn('class-token', NOW);

      expect(result).toMatchObject({ status: KIOSK_CHECK_IN_STATUS.DENIED, reason: 'canceled' });
    });

    it('denies when the class itself was canceled', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(classPass({ status: 'canceled' }));

      const result = await sut.checkIn('class-token', NOW);

      expect(result).toMatchObject({ status: KIOSK_CHECK_IN_STATUS.DENIED, reason: 'canceled' });
    });

    it('asks the booker for a waiver first', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(classPass());
      mocks.memberRepository.getAccessContext.mockResolvedValue(context({ hasWaiver: false }));

      const result = await sut.checkIn('class-token', NOW);

      expect(result).toEqual({
        status: KIOSK_CHECK_IN_STATUS.NEEDS_WAIVER,
        passToken: 'class-token',
        name: member.name,
        email: member.email,
      });
    });

    it('links a booking made before passes existed to a member on first scan', async () => {
      const pass = classPass();
      mocks.passRepository.getByToken.mockResolvedValue({ ...pass, member: null });
      mocks.memberRepository.upsertByEmail.mockResolvedValue(member);
      mocks.passRepository.linkMember.mockResolvedValue();

      await sut.checkIn('class-token', NOW);

      expect(mocks.memberRepository.upsertByEmail).toHaveBeenCalledWith(
        'Ada Lovelace',
        'ada@example.com',
      );
      expect(mocks.passRepository.linkMember).toHaveBeenCalledWith(
        expect.objectContaining({ passToken: 'class-token' }),
        member.id,
      );
    });
  });

  describe('checkIn with a car bay pass', () => {
    function carBayPass(overrides: Partial<CarBayBooking> = {}): IssuedPass {
      return factory.carBayPass({
        passToken: 'bay-token',
        member,
        booking: factory.carBayBooking({
          memberId: member.id,
          startAt: NOW.set({ hour: 16 }),
          endAt: NOW.set({ hour: 18 }),
          ...overrides,
        }),
      });
    }

    it('admits on the booked day', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(carBayPass());

      const result = await sut.checkIn('bay-token', NOW);

      expect(result).toMatchObject({
        status: KIOSK_CHECK_IN_STATUS.ADMITTED,
        basis: 'car_bay',
        detail: 'Hourly',
      });
    });

    it('admits on every day of a booking that spans days', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(
        carBayPass({ startAt: NOW.minus({ days: 1 }), endAt: NOW.plus({ days: 1 }) }),
      );

      const result = await sut.checkIn('bay-token', NOW);

      expect(result).toMatchObject({ status: KIOSK_CHECK_IN_STATUS.ADMITTED });
    });

    it('denies before the booked day', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(
        carBayPass({ startAt: NOW.plus({ days: 2 }), endAt: NOW.plus({ days: 2, hours: 2 }) }),
      );

      const result = await sut.checkIn('bay-token', NOW);

      expect(result).toMatchObject({ status: KIOSK_CHECK_IN_STATUS.DENIED, reason: 'not_today' });
    });

    it('denies a no-show booking', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(carBayPass({ status: 'no_show' }));

      const result = await sut.checkIn('bay-token', NOW);

      expect(result).toMatchObject({ status: KIOSK_CHECK_IN_STATUS.DENIED, reason: 'canceled' });
    });
  });

  describe('submitWaiver', () => {
    const signature = new File(['ink'], 'signature.jpg');

    it('saves a kiosk waiver with the member email, then checks the member in', async () => {
      mocks.memberRepository.getAccessContext.mockResolvedValue(
        context({ subscriptions: [activeSubscription] }),
      );

      const result = await sut.submitWaiver(
        { passToken: member.passToken, name: 'Ada King', signature, isAdult: true },
        NOW,
      );

      expect(mocks.waiverRepository.submit).toHaveBeenCalledWith(
        { name: 'Ada King', email: member.email, signature, isAdult: true },
        member.id,
        'kiosk',
      );
      expect(result).toMatchObject({ status: KIOSK_CHECK_IN_STATUS.ADMITTED });
      expect(mocks.visitRepository.recordAdmission).toHaveBeenCalledOnce();
    });

    it('signs for the booking holder when the pass is a class pass', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(classPass());

      const result = await sut.submitWaiver(
        { passToken: 'class-token', name: 'Ada King', signature, isAdult: true },
        NOW,
      );

      expect(mocks.waiverRepository.submit).toHaveBeenCalledWith(
        expect.objectContaining({ email: member.email }),
        member.id,
        'kiosk',
      );
      expect(result).toMatchObject({ status: KIOSK_CHECK_IN_STATUS.ADMITTED, basis: 'class' });
    });

    it('rejects unknown pass tokens without saving a waiver', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(undefined);

      const result = await sut.submitWaiver(
        { passToken: 'nope', name: 'Ada', signature, isAdult: true },
        NOW,
      );

      expect(result).toEqual({ status: KIOSK_CHECK_IN_STATUS.UNKNOWN_PASS });
      expect(mocks.waiverRepository.submit).not.toHaveBeenCalled();
    });
  });

  describe('giveGuestPass', () => {
    const guest = factory.member({ name: 'Grace Hopper', email: 'grace@example.com' });
    const guestPass = dayPass({ memberId: guest.id, hostMemberId: member.id });
    const dto = { hostPassToken: member.passToken, name: guest.name, email: guest.email };

    beforeEach(() => {
      mocks.memberRepository.getAccessContext.mockResolvedValue(
        context({ subscriptions: [activeSubscription] }),
      );
      mocks.memberRepository.hasMembership.mockResolvedValue(false);
      mocks.memberRepository.upsertByEmail.mockResolvedValue(guest);
      mocks.dayPassRepository.createForGuest.mockResolvedValue(guestPass);
      mocks.dayPassRepository.deleteUnused.mockResolvedValue();
      vi.mocked(sendGuestPass).mockReset().mockResolvedValue();
    });

    it('emails the guest a day pass from the member', async () => {
      await sut.giveGuestPass(dto, NOW);

      expect(mocks.memberRepository.upsertByEmail).toHaveBeenCalledWith(guest.name, guest.email);
      expect(mocks.dayPassRepository.createForGuest).toHaveBeenCalledWith(
        guest.id,
        member.id,
        CYCLE_END,
        NOW,
      );
      expect(sendGuestPass).toHaveBeenCalledExactlyOnceWith(sut, guest, member, guestPass);
    });

    it('allows one guest pass each billing cycle', async () => {
      mocks.dayPassRepository.createForGuest.mockResolvedValue(undefined as never);

      await expect(sut.giveGuestPass(dto, NOW)).rejects.toThrow(GUEST_PASS_USED);
      expect(sendGuestPass).not.toHaveBeenCalled();
    });

    it('gives the pass back to the member when the email fails', async () => {
      vi.mocked(sendGuestPass).mockRejectedValue(new Error('Resend is down'));

      await expect(sut.giveGuestPass(dto, NOW)).rejects.toThrow('Resend is down');
      expect(mocks.dayPassRepository.deleteUnused).toHaveBeenCalledExactlyOnceWith(guestPass.id);
    });

    it('rejects a host whose access comes from an organization', async () => {
      mocks.memberRepository.getAccessContext.mockResolvedValue(
        context({ organizations: [factory.organizationAccess()] }),
      );

      await expect(sut.giveGuestPass(dto, NOW)).rejects.toThrow(HOST_NOT_PAYING);
    });

    it('rejects a guest who already has a membership', async () => {
      mocks.memberRepository.hasMembership.mockResolvedValue(true);

      await expect(sut.giveGuestPass(dto, NOW)).rejects.toThrow(GUEST_IS_A_MEMBER);
    });

    it('accepts only a member pass from the host', async () => {
      mocks.passRepository.getByToken.mockResolvedValue(classPass());

      await expect(sut.giveGuestPass(dto, NOW)).rejects.toThrow(HOST_NOT_PAYING);
    });
  });

  describe('device pairing', () => {
    it('accepts only the current device token', async () => {
      stubSettings(mocks.settingsRepository, { kiosk: { deviceToken: 'current' } });

      expect(await sut.isPairedDevice('current')).toBe(true);
      expect(await sut.isPairedDevice('old')).toBe(false);
      expect(await sut.isPairedDevice(undefined)).toBe(false);
    });

    it('rejects every device before a token is generated', async () => {
      stubSettings(mocks.settingsRepository, { kiosk: { deviceToken: '' } });

      expect(await sut.isPairedDevice('')).toBe(false);
      expect(await sut.isPairedDevice('anything')).toBe(false);
    });

    it('stores a fresh token on rotate and returns its pairing link', async () => {
      mocks.settingsRepository.setSetting.mockImplementation(async (_key, value) => value);

      const first = await sut.rotateDeviceToken();
      const second = await sut.rotateDeviceToken();

      const [[, stored]] = mocks.settingsRepository.setSetting.mock.calls;
      expect(first.pairingPath).toBe(
        `/kiosk/pair?token=${(stored as { deviceToken: string }).deviceToken}`,
      );
      expect(second.pairingPath).not.toBe(first.pairingPath);
    });

    it('has no pairing link before a token is generated', async () => {
      stubSettings(mocks.settingsRepository, { kiosk: { deviceToken: '' } });

      expect(await sut.getPairing()).toEqual({ pairingPath: null });
    });
  });
});

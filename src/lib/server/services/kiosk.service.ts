import {
  ACCESS_BASIS,
  PASS_KIND,
  VISIT_BASIS,
  VISIT_OUTCOME,
  VISIT_SOURCE,
  WAIVER_SOURCE,
  type VisitBasis,
} from '$lib/utils/member-enums';
import {
  KIOSK_CHECK_IN_STATUS,
  KIOSK_DENIAL_REASON,
  type AdmittedBasis,
  type KioskCheckInResult,
  type KioskDenialReason,
  type KioskGuestPassDto,
  type KioskPairingDto,
  type KioskWaiverDto,
} from '$lib/remotes/dtos/kiosk.dto';
import { ConflictError } from '$lib/errors';
import type { DayPass, Member } from '$lib/server/db/schema';
import type { BookingPass, IssuedPass } from '$lib/server/repositories/pass.repository';
import { BaseService } from '$lib/server/services/base.service';
import {
  paidCycleEndDate,
  resolveAccess,
  type MemberAccessContext,
} from '$lib/server/utils/member-access';
import { sendGuestPass } from '$lib/server/utils/member-notification';
import { spaceDate } from '$lib/utils/space';
import { passTokenFromScan } from '$lib/server/utils/member-links';
import { CAR_BAY_STATUS, CAR_BAY_TIER_NAMES } from '$lib/utils/car-bay';
import { CLASS_BOOKING_STATUS, CLASS_INSTANCE_STATUS } from '$lib/utils/classes';
import { kioskPairPath } from '$lib/utils/kiosk-pairing';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DateTime } from 'luxon';

const DEVICE_TOKEN_BYTES = 32;

export const HOST_NOT_PAYING = 'Guest passes need a paid membership';
export const GUEST_IS_A_MEMBER = 'Your guest already has a membership';
export const GUEST_PASS_USED = 'You have no guest pass left';

type PassVerdict =
  | { admitted: true; basis: AdmittedBasis; detail?: string; dayPassToUse?: DayPass }
  | { admitted: false; basis: VisitBasis; reason: KioskDenialReason };

function isBookingPass(pass: IssuedPass): pass is BookingPass {
  return pass.kind === PASS_KIND.CLASS || pass.kind === PASS_KIND.CAR_BAY;
}

function denied(basis: VisitBasis, reason: KioskDenialReason): PassVerdict {
  return { admitted: false, basis, reason };
}

/** Booking and day pass tickets admit on their own day only, whatever membership the holder has. */
function judgePass(pass: IssuedPass, context: MemberAccessContext, now: DateTime): PassVerdict {
  const today = spaceDate(now);

  switch (pass.kind) {
    case PASS_KIND.MEMBERSHIP: {
      const access = resolveAccess(context, now);
      if (access.basis === ACCESS_BASIS.NONE) {
        return denied(access.basis, KIOSK_DENIAL_REASON.NO_ACCESS);
      }
      return { admitted: true, basis: access.basis, dayPassToUse: access.dayPassToUse };
    }

    case PASS_KIND.DAY_PASS: {
      const { usedDate } = pass.dayPass;
      if (usedDate && usedDate !== today) {
        return denied(VISIT_BASIS.DAY_PASS, KIOSK_DENIAL_REASON.ALREADY_USED);
      }
      return {
        admitted: true,
        basis: VISIT_BASIS.DAY_PASS,
        dayPassToUse: usedDate ? undefined : pass.dayPass,
      };
    }

    case PASS_KIND.CLASS:
      if (
        pass.booking.status !== CLASS_BOOKING_STATUS.CONFIRMED ||
        pass.instance.status !== CLASS_INSTANCE_STATUS.SCHEDULED
      ) {
        return denied(VISIT_BASIS.CLASS, KIOSK_DENIAL_REASON.CANCELED);
      }
      if (pass.instance.date !== today) {
        return denied(VISIT_BASIS.CLASS, KIOSK_DENIAL_REASON.NOT_TODAY);
      }
      return { admitted: true, basis: VISIT_BASIS.CLASS, detail: pass.catalog.name };

    case PASS_KIND.CAR_BAY:
      if (pass.booking.status !== CAR_BAY_STATUS.CONFIRMED) {
        return denied(VISIT_BASIS.CAR_BAY, KIOSK_DENIAL_REASON.CANCELED);
      }
      if (today < spaceDate(pass.booking.startAt) || today > spaceDate(pass.booking.endAt)) {
        return denied(VISIT_BASIS.CAR_BAY, KIOSK_DENIAL_REASON.NOT_TODAY);
      }
      return {
        admitted: true,
        basis: VISIT_BASIS.CAR_BAY,
        detail: CAR_BAY_TIER_NAMES[pass.booking.tier],
      };
  }
}

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

export class KioskService extends BaseService {
  async getPairing(): Promise<KioskPairingDto> {
    const { deviceToken } = await this.settingsRepository.getSetting('kiosk');
    return { pairingPath: deviceToken ? kioskPairPath(deviceToken) : null };
  }

  /** Issues a new device token, which signs out every previously paired kiosk. */
  async rotateDeviceToken(): Promise<KioskPairingDto> {
    const deviceToken = randomBytes(DEVICE_TOKEN_BYTES).toString('base64url');
    await this.settingsRepository.setSetting('kiosk', { deviceToken });
    return { pairingPath: kioskPairPath(deviceToken) };
  }

  async isPairedDevice(candidate: string | undefined) {
    if (!candidate) return false;
    const { deviceToken } = await this.settingsRepository.getSetting('kiosk');
    if (!deviceToken) return false;
    return timingSafeEqual(digest(candidate), digest(deviceToken));
  }

  async checkIn(scanned: string, now = DateTime.now()): Promise<KioskCheckInResult> {
    const pass = await this.passRepository.getByToken(passTokenFromScan(scanned));
    if (!pass) return { status: KIOSK_CHECK_IN_STATUS.UNKNOWN_PASS };
    return await this.admit(pass, await this.holder(pass), now);
  }

  async submitWaiver(dto: KioskWaiverDto, now = DateTime.now()): Promise<KioskCheckInResult> {
    const pass = await this.passRepository.getByToken(dto.passToken);
    if (!pass) return { status: KIOSK_CHECK_IN_STATUS.UNKNOWN_PASS };

    const member = await this.holder(pass);
    await this.waiverRepository.submit(
      { name: dto.name, email: member.email, signature: dto.signature, isAdult: dto.isAdult },
      member.id,
      WAIVER_SOURCE.KIOSK,
    );
    return await this.admit(pass, member, now);
  }

  async giveGuestPass(dto: KioskGuestPassDto, now = DateTime.now()) {
    const pass = await this.passRepository.getByToken(dto.hostPassToken);
    const context =
      pass?.kind === PASS_KIND.MEMBERSHIP
        ? await this.memberRepository.getAccessContext(pass.member.id)
        : undefined;
    const cycleEndDate = context && paidCycleEndDate(context, now);
    if (!cycleEndDate) throw new ConflictError(HOST_NOT_PAYING);
    if (await this.memberRepository.hasMembership(dto.email, now)) {
      throw new ConflictError(GUEST_IS_A_MEMBER);
    }

    const guest = await this.memberRepository.upsertByEmail(dto.name, dto.email);
    const dayPass = await this.dayPassRepository.createForGuest(
      guest.id,
      context.member.id,
      cycleEndDate,
      now,
    );
    if (!dayPass) throw new ConflictError(GUEST_PASS_USED);

    try {
      await sendGuestPass(this, guest, context.member, dayPass);
    } catch (error) {
      // The guest never got the pass, so the member keeps it for another try.
      await this.dayPassRepository.deleteUnused(dayPass.id);
      throw error;
    }
  }

  /** Bookings from before passes existed get their member on first scan. */
  private async holder(pass: IssuedPass): Promise<Member> {
    if (!isBookingPass(pass)) return pass.member;
    if (pass.member) return pass.member;

    const member = await this.memberRepository.upsertByEmail(
      pass.booking.customerName,
      pass.booking.customerEmail,
    );
    await this.passRepository.linkMember(pass, member.id);
    return member;
  }

  private async admit(
    pass: IssuedPass,
    member: Member,
    now: DateTime,
  ): Promise<KioskCheckInResult> {
    const context = await this.memberRepository.getAccessContext(member.id);
    if (!context) return { status: KIOSK_CHECK_IN_STATUS.UNKNOWN_PASS };

    if (!context.hasWaiver) {
      return {
        status: KIOSK_CHECK_IN_STATUS.NEEDS_WAIVER,
        passToken: pass.passToken,
        name: member.name,
        email: member.email,
      };
    }

    const verdict = judgePass(pass, context, now);
    const visit = {
      memberId: member.id,
      source: VISIT_SOURCE.KIOSK,
      accessBasis: verdict.basis,
    } as const;

    if (!verdict.admitted) {
      await this.visitRepository.create({ ...visit, outcome: VISIT_OUTCOME.DENIED_NO_ACCESS });
      return { status: KIOSK_CHECK_IN_STATUS.DENIED, name: member.name, reason: verdict.reason };
    }

    await this.visitRepository.recordAdmission(visit, verdict.dayPassToUse, spaceDate(now));
    const cycleEndDate =
      pass.kind === PASS_KIND.MEMBERSHIP ? paidCycleEndDate(context, now) : undefined;
    const canInviteGuest =
      cycleEndDate && (await this.dayPassRepository.canGiveGuestPass(member.id, cycleEndDate));
    return {
      status: KIOSK_CHECK_IN_STATUS.ADMITTED,
      name: member.name,
      basis: verdict.basis,
      ...(verdict.detail && { detail: verdict.detail }),
      ...(canInviteGuest && { hostPassToken: pass.passToken }),
    };
  }
}

export const kioskService = new KioskService();

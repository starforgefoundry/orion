import type { AnswerDeviceDto, DeviceRequest, PluginToken } from '$lib/remotes/dtos/print-farm.dto';
import { NotFoundError, UserError } from '$lib/errors';
import { HTTP_STATUS } from '$lib/http';
import { isStaffEmail } from '$lib/server/auth/staff';
import type { ApiToken } from '$lib/server/db/schema';
import type { components } from '$lib/server/farm/plugin-api';
import { BaseService } from '$lib/server/services/base.service';
import { staffNames } from '$lib/server/utils/job-views';
import { deviceSignInUrl } from '$lib/server/utils/payment-links';
import { PluginError } from '$lib/server/utils/plugin-error';
import { DEVICE_GRANT_STATUS } from '$lib/utils/print-farm';
import { DateTime, Duration } from 'luxon';
import { createHash, randomBytes, randomInt } from 'node:crypto';

type Schemas = components['schemas'];

const GRANT_TTL = Duration.fromObject({ minutes: 10 });
const POLL_INTERVAL = Duration.fromObject({ seconds: 5 });
const TOKEN_TTL = Duration.fromObject({ days: 90 });
const TOKEN_BYTES = 32;
const BEARER = 'Bearer';

// RFC 8628, section 6.1: letters with no vowels, so a code is never a word.
const USER_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
const USER_CODE_LENGTH = 8;

const MAX_CODE_MISSES = 5;
const CODE_BLOCK = Duration.fromObject({ minutes: 10 });

export class TooManyCodesError extends UserError {
  override readonly status = HTTP_STATUS.TOO_MANY_REQUESTS;
}

function hash(secret: string) {
  return createHash('sha256').update(secret).digest('hex');
}

const newSecret = () => randomBytes(TOKEN_BYTES).toString('base64url');

function newUserCode() {
  return Array.from(
    { length: USER_CODE_LENGTH },
    () => USER_CODE_ALPHABET[randomInt(USER_CODE_ALPHABET.length)],
  ).join('');
}

function hashUserCode(code: string) {
  return hash(code.toUpperCase().replace(/[^A-Z]/g, ''));
}

/** The device sign-in of the OrcaSlicer plugin (RFC 8628) and its API tokens. */
export class PluginAuthService extends BaseService {
  async startDevice(deviceName: string): Promise<Schemas['DeviceAuthorization']> {
    const deviceCode = newSecret();
    const userCode = newUserCode();
    await this.pluginAuthRepository.createGrant({
      deviceCodeHash: hash(deviceCode),
      userCodeHash: hashUserCode(userCode),
      deviceName,
      expiresDate: DateTime.now().plus(GRANT_TTL),
    });
    return {
      device_code: deviceCode,
      user_code: `${userCode.slice(0, USER_CODE_LENGTH / 2)}-${userCode.slice(USER_CODE_LENGTH / 2)}`,
      verification_uri: deviceSignInUrl(),
      expires_in: GRANT_TTL.as('seconds'),
      interval: POLL_INTERVAL.as('seconds'),
    };
  }

  /** The poll of the plugin. It gets its token one time. */
  async pollDevice(deviceCode: string): Promise<Schemas['DeviceToken']> {
    const grant = await this.pluginAuthRepository.getGrantByDeviceCode(hash(deviceCode));
    if (!grant || grant.status === DEVICE_GRANT_STATUS.CONSUMED) {
      throw new PluginError('invalid_grant');
    }
    if (grant.expiresDate <= DateTime.now()) throw new PluginError('expired_token');
    if (grant.status === DEVICE_GRANT_STATUS.DENIED) throw new PluginError('access_denied');
    if (!(await this.pluginAuthRepository.recordPoll(grant.id, POLL_INTERVAL))) {
      throw new PluginError('slow_down');
    }
    if (grant.status === DEVICE_GRANT_STATUS.PENDING)
      throw new PluginError('authorization_pending');

    const token = newSecret();
    const staffEmail = await this.inTransaction(async ({ pluginAuthRepository }) => {
      const consumed = await pluginAuthRepository.consumeGrant(grant.id);
      if (!consumed?.staffEmail) throw new PluginError('invalid_grant');
      await pluginAuthRepository.createToken({
        tokenHash: hash(token),
        staffEmail: consumed.staffEmail,
        deviceName: consumed.deviceName,
        lastUsedDate: DateTime.now(),
      });
      return consumed.staffEmail;
    });
    const { email, name } = (await staffNames(this))(staffEmail);
    return { access_token: token, token_type: BEARER, email, name };
  }

  /** Returns the staff member of a request of the plugin. */
  async authenticate(authorization: string | null): Promise<ApiToken> {
    const [scheme, secret] = authorization?.split(' ') ?? [];
    const token =
      scheme === BEARER && secret
        ? await this.pluginAuthRepository.useToken(hash(secret), oldestUse())
        : undefined;
    if (!token) throw new PluginError('unauthorized', 'Sign in again.');
    if (!isStaffEmail(token.staffEmail)) {
      throw new PluginError('not_staff', 'This account is not a staff account.');
    }
    return token;
  }

  /** The sign-in that a code belongs to, so staff see the device before they approve it. */
  async findDevice(code: string, staffEmail: string): Promise<DeviceRequest> {
    await this.requireFewMisses(staffEmail);
    const grant = await this.pluginAuthRepository.getPendingGrant(hashUserCode(code));
    if (!grant) return await this.rejectCode(staffEmail);
    return { deviceName: grant.deviceName, createdDate: grant.createdDate };
  }

  async answerDevice({ code, approve }: AnswerDeviceDto, staffEmail: string) {
    await this.requireFewMisses(staffEmail);
    const status = approve ? DEVICE_GRANT_STATUS.APPROVED : DEVICE_GRANT_STATUS.DENIED;
    const grant = await this.pluginAuthRepository.answerGrant(
      hashUserCode(code),
      status,
      staffEmail,
    );
    if (!grant) await this.rejectCode(staffEmail);
  }

  private async requireFewMisses(staffEmail: string) {
    const since = DateTime.now().minus(CODE_BLOCK);
    const misses = await this.pluginAuthRepository.countMissesSince(staffEmail, since);
    if (misses >= MAX_CODE_MISSES) {
      throw new TooManyCodesError('Too many wrong codes. Try again in 10 minutes.');
    }
  }

  private async rejectCode(staffEmail: string): Promise<never> {
    await this.pluginAuthRepository.addMiss(staffEmail);
    throw new NotFoundError('This code is wrong or expired');
  }

  async getTokens(): Promise<PluginToken[]> {
    const [tokens, staff] = await Promise.all([
      this.pluginAuthRepository.getTokens(oldestUse()),
      staffNames(this),
    ]);
    return tokens.map(({ id, staffEmail, deviceName, createdDate, lastUsedDate }) => ({
      id,
      staff: staff(staffEmail),
      deviceName,
      createdDate,
      lastUsedDate,
    }));
  }

  async revokeToken(id: string) {
    await this.pluginAuthRepository.revokeToken(id);
  }

  async deleteExpiredGrants() {
    await this.pluginAuthRepository.deleteGrantsExpiredBefore(DateTime.now().minus(GRANT_TTL));
  }
}

const oldestUse = () => DateTime.now().minus(TOKEN_TTL);

export const pluginAuthService = new PluginAuthService();

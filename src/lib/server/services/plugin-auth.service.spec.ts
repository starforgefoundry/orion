import type { PluginErrorCode } from '$lib/server/utils/plugin-error';
import { describeWithDatabase, useTestDatabase } from '$test/db';
import { databaseRepositories } from '$test/utils';
import { DateTime } from 'luxon';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PluginAuthService, TooManyCodesError } from './plugin-auth.service';

const EMAIL = 'sam@starforgefoundry.com';
const DEVICE = 'Shop laptop';
const POLL_SECONDS = 5;

describeWithDatabase('PluginAuthService', () => {
  const database = useTestDatabase('plugin_auth_service');
  let sut: PluginAuthService;
  let now: DateTime;

  beforeEach(async () => {
    sut = new PluginAuthService(databaseRepositories(database.db));
    now = DateTime.now();
    vi.useFakeTimers({ toFake: ['Date'], now: now.toMillis() });
    await database.insert.user({ email: EMAIL, name: 'Sam Staff' });
  });

  function wait(duration: { seconds?: number; minutes?: number; days?: number }) {
    now = now.plus(duration);
    vi.setSystemTime(now.toMillis());
  }

  async function signIn() {
    const grant = await sut.startDevice(DEVICE);
    await sut.answerDevice({ code: grant.user_code, approve: true }, EMAIL);
    return await sut.pollDevice(grant.device_code);
  }

  async function expectCode(action: Promise<unknown>, code: PluginErrorCode) {
    await expect(action).rejects.toMatchObject({ code });
  }

  it('gives a token for the staff member who approves the code', async () => {
    const grant = await sut.startDevice(DEVICE);
    expect(grant).toMatchObject({
      user_code: expect.stringMatching(/^[B-Z]{4}-[B-Z]{4}$/),
      verification_uri: 'https://orion.example.com/staff/device',
      expires_in: 600,
      interval: POLL_SECONDS,
    });
    await expectCode(sut.pollDevice(grant.device_code), 'authorization_pending');

    const typed = grant.user_code.toLowerCase().replace('-', ' ');
    expect(await sut.findDevice(typed, EMAIL)).toMatchObject({ deviceName: DEVICE });
    await sut.answerDevice({ code: typed, approve: true }, EMAIL);
    wait({ seconds: POLL_SECONDS });
    const token = await sut.pollDevice(grant.device_code);

    expect(token).toMatchObject({ email: EMAIL, name: 'Sam Staff', token_type: 'Bearer' });
    const owner = await sut.authenticate(`Bearer ${token.access_token}`);
    expect(owner.staffEmail).toBe(EMAIL);
    await expectCode(sut.pollDevice(grant.device_code), 'invalid_grant');
  });

  it('stores no code and no token as text', async () => {
    const grant = await sut.startDevice(DEVICE);
    await sut.answerDevice({ code: grant.user_code, approve: true }, EMAIL);
    const token = await sut.pollDevice(grant.device_code);

    const stored = JSON.stringify([
      await database.sql`select * from device_grant`,
      await database.sql`select * from api_token`,
    ]);
    for (const secret of [grant.device_code, grant.user_code, token.access_token]) {
      expect(stored).not.toContain(secret);
    }
  });

  it('stops a poll that is too fast, denied, or too late', async () => {
    const [denied, late] = [await sut.startDevice(DEVICE), await sut.startDevice(DEVICE)];
    await expectCode(sut.pollDevice(late.device_code), 'authorization_pending');
    wait({ seconds: 1 });
    await expectCode(sut.pollDevice(late.device_code), 'slow_down');

    await sut.answerDevice({ code: denied.user_code, approve: false }, EMAIL);
    await expectCode(sut.pollDevice(denied.device_code), 'access_denied');

    wait({ minutes: 10 });
    await expectCode(sut.pollDevice(late.device_code), 'expired_token');
  });

  it('deletes a sign-in 10 minutes after its end', async () => {
    const { device_code } = await sut.startDevice(DEVICE);

    wait({ minutes: 19 });
    await sut.deleteExpiredGrants();
    await expectCode(sut.pollDevice(device_code), 'expired_token');

    wait({ minutes: 2 });
    await sut.deleteExpiredGrants();
    await expectCode(sut.pollDevice(device_code), 'invalid_grant');
  });

  it('blocks a staff member for 10 minutes after 5 wrong codes', async () => {
    const grant = await sut.startDevice(DEVICE);
    for (let miss = 0; miss < 5; miss++) {
      await expect(sut.findDevice('BBBB-BBBB', EMAIL)).rejects.toThrow('wrong or expired');
    }

    await expect(sut.findDevice(grant.user_code, EMAIL)).rejects.toBeInstanceOf(TooManyCodesError);
    wait({ minutes: 9 });
    await expect(sut.findDevice(grant.user_code, EMAIL)).rejects.toBeInstanceOf(TooManyCodesError);
  });

  describe('a token', () => {
    it('ends when staff revoke it', async () => {
      const { access_token } = await signIn();
      const [token] = await sut.getTokens();

      await sut.revokeToken(token.id);

      expect(await sut.getTokens()).toEqual([]);
      await expectCode(sut.authenticate(`Bearer ${access_token}`), 'unauthorized');
    });

    it('ends 90 days after its last use', async () => {
      const { access_token } = await signIn();
      const use = () => sut.authenticate(`Bearer ${access_token}`);

      wait({ days: 89 });
      await use();
      wait({ days: 89 });
      await use();
      wait({ days: 91 });

      await expectCode(use(), 'unauthorized');
    });
  });
});

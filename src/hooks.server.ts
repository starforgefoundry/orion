import { building, dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { devLoginUser } from '$lib/server/auth/staff';
import { limitOrcaPolicy } from '$lib/server/orca-policy';
import { autoplateService } from '$lib/server/services/autoplate.service';
import { carBayService } from '$lib/server/services/car-bay.service';
import { classService } from '$lib/server/services/class.service';
import { farmOutboxService } from '$lib/server/services/farm-outbox.service';
import { fileRetentionService } from '$lib/server/services/file-retention.service';
import { hoursService } from '$lib/server/services/hours.service';
import { pluginAuthService } from '$lib/server/services/plugin-auth.service';
import { paymentService } from '$lib/server/services/payment.service';
import { serviceService } from '$lib/server/services/service.service';
import { settingsService } from '$lib/server/services/settings.service';
import { NEW_MEMBER_ONBOARDING, squareService } from '$lib/server/services/square.service';
import { runEvery, runInBackground } from '$lib/server/utils/background';
import { scheduleDaily } from '$lib/server/utils/daily-schedule';
import { SPACE_ZONE } from '$lib/utils/space';
import { type Handle, type ServerInit } from '@sveltejs/kit';
import { sequence } from '@sveltejs/kit/hooks';
import { handle as authenticationHandle } from '$lib/server/auth/auth';

const REMINDER_INTERVAL_MS = 5 * 60 * 1000;
const AUTOPLATE_INTERVAL_MS = 3 * 1000;
const SIGN_IN_CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const FARM_RESULTS_INTERVAL_MS = 2000;
const FARM_HEALTH_INTERVAL_MS = 60 * 1000;
const CHARGE_CHECK_INTERVAL_MS = 60 * 1000;
const NIGHTLY_SYNC_HOUR = 3;
const HOURS_SYNC_HOUR = 0;
const FILE_CLEANUP_HOUR = 4;

async function userPopulation({ event, resolve }: Parameters<Handle>[0]) {
  const session = await event.locals.auth();
  event.locals.user = session?.user ?? devLoginUser(dev, env.DEV_LOGIN_EMAIL);
  return resolve(event);
}

export const handle: Handle = sequence(limitOrcaPolicy, authenticationHandle, userPopulation);

export const init: ServerInit = () => {
  if (building) return;

  runInBackground(settingsService.importLegacyPrintPricing(), 'import print pricing from Square');

  runEvery(AUTOPLATE_INTERVAL_MS, 'advance Autoplate jobs', () => autoplateService.advanceJobs());
  runEvery(REMINDER_INTERVAL_MS, 'send car bay reminders', () => carBayService.sendDueReminders());
  runEvery(REMINDER_INTERVAL_MS, 'send class reminders', () => classService.sendDueReminders());
  runEvery(REMINDER_INTERVAL_MS, 'send service reminders', () => serviceService.sendDueReminders());
  runEvery(SIGN_IN_CLEANUP_INTERVAL_MS, 'delete expired device sign-ins', () =>
    pluginAuthService.deleteExpiredGrants(),
  );
  if (env.FARM_URL) {
    runEvery(FARM_RESULTS_INTERVAL_MS, 'apply farm results', () => farmOutboxService.applyReady());
    runEvery(FARM_HEALTH_INTERVAL_MS, 'check the farm', () => farmOutboxService.checkHealth());
  }
  runEvery(CHARGE_CHECK_INTERVAL_MS, 'finish stopped charges', () =>
    paymentService.endStoppedCharges(),
  );
  runEvery(CHARGE_CHECK_INTERVAL_MS, 'finish stopped refunds', () =>
    paymentService.endStoppedReleases(),
  );

  if (dev) return;
  // Square shows one week and the hours calendar 60 days, so each new day moves both forward.
  scheduleDaily(HOURS_SYNC_HOUR, SPACE_ZONE, 'nightly hours publish', () =>
    hoursService.publishHours(),
  );
  scheduleDaily(NIGHTLY_SYNC_HOUR, SPACE_ZONE, 'nightly Square subscription sync', async () => {
    console.log(
      'Nightly Square subscription sync:',
      await squareService.syncSubscriptions(NEW_MEMBER_ONBOARDING.SEND),
    );
  });
  scheduleDaily(FILE_CLEANUP_HOUR, SPACE_ZONE, 'nightly file cleanup', async () => {
    console.log('Nightly file cleanup:', await fileRetentionService.deleteExpiredFiles());
  });
};

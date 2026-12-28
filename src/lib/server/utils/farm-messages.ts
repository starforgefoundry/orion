import { DISCORD_COLOR, type DiscordMessage } from '$lib/server/repositories/discord.repository';
import type { ServiceRepositories } from '$lib/server/services/base.service';
import type { FarmEvent, FarmEventOf } from '$lib/server/utils/farm-events';
import { farmUrl } from '$lib/server/utils/payment-links';
import { FARM_EVENT, JOB_OUTCOME, type JobOutcome } from '$lib/utils/print-farm';

type Color = (typeof DISCORD_COLOR)[keyof typeof DISCORD_COLOR];

const CHECK_TEXT: Record<FarmEventOf<typeof FARM_EVENT.PRINTER_CHECK>['reason'], string> = {
  start_unknown: 'It is not known if the plate started.',
  print_unknown: 'It is not known how the print ended.',
  print_found: 'A print runs that Orion did not start.',
  start_up: 'Check the printer before its first plate.',
};

const BLOCKED_TEXT: Record<FarmEventOf<typeof FARM_EVENT.JOB_BLOCKED>['reason'], string> = {
  transfer_failed: 'The file did not reach the printer.',
  refused: 'The printer refused the start.',
};

function farmMessage(
  title: string,
  color: Color,
  values: Record<string, string | undefined>,
): DiscordMessage {
  return {
    content: `[View the farm](${farmUrl()})`,
    embeds: [
      {
        title,
        color,
        fields: Object.entries(values)
          .filter((field): field is [string, string] => !!field[1])
          .map(([name, value]) => ({ name, value, inline: true })),
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

const joined = (...texts: string[]) => texts.filter(Boolean).join(' ');

function endMessage(event: FarmEventOf<typeof FARM_EVENT.PRINT_ENDED>, result: JobOutcome) {
  const print = { Printer: event.printer_name, Print: event.name };
  if (result === JOB_OUTCOME.DONE) {
    return farmMessage('✅ Print finished', DISCORD_COLOR.GREEN, print);
  }
  if (result !== JOB_OUTCOME.FAILED) return null;
  return farmMessage('❌ Print failed', DISCORD_COLOR.RED, {
    ...print,
    Reason: event.error_text || event.error_code || undefined,
  });
}

/** The message of an event, or null. `result` is the outcome that Orion gave to a print. */
export function eventMessage(event: FarmEvent, result: JobOutcome | null): DiscordMessage | null {
  switch (event.type) {
    case FARM_EVENT.PRINT_STARTED:
      return null;
    case FARM_EVENT.PRINT_ENDED:
      return result && endMessage(event, result);
    case FARM_EVENT.JOB_BLOCKED:
      return farmMessage('⛔ Plate cannot start', DISCORD_COLOR.RED, {
        Printer: event.printer_name,
        Reason: joined(BLOCKED_TEXT[event.reason], event.detail),
      });
    case FARM_EVENT.ERROR_RAISED:
      if (event.level !== 'stop') return null;
      return farmMessage('⚠️ Printer needs a person', DISCORD_COLOR.YELLOW, {
        Printer: event.printer_name,
        Error: event.text || event.code,
      });
    case FARM_EVENT.PRINTER_CHECK:
      return farmMessage('⚠️ Printer needs a person', DISCORD_COLOR.YELLOW, {
        Printer: event.printer_name,
        Check: CHECK_TEXT[event.reason],
      });
    case FARM_EVENT.PRINTER_CONNECTION:
      if (event.state !== 'offline') return null;
      return farmMessage('🔌 Printer offline', DISCORD_COLOR.RED, { Printer: event.printer_name });
    case FARM_EVENT.DISPATCH_CHANGED:
      if (event.on) return null;
      return farmMessage('⏸️ Automatic starts are off', DISCORD_COLOR.YELLOW, {
        By: event.actor,
        Note: event.note,
      });
  }
}

export function resultFailedMessage(name: string, error: string) {
  return farmMessage('❗ A print result was not applied', DISCORD_COLOR.RED, {
    Result: name,
    Error: error,
  });
}

export const farmOfflineMessage = () =>
  farmMessage('🔌 Farm offline', DISCORD_COLOR.RED, { Farm: 'OrionFarm does not answer.' });

export async function sendFarmMessage(repos: ServiceRepositories, message: DiscordMessage) {
  const { discordWebhookUrl } = await repos.settingsRepository.getSetting('printRequest');
  await repos.discordRepository.notify(discordWebhookUrl, message);
}

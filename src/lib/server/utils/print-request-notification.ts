import type { AutoplateJob } from '$lib/server/db/schema';
import {
  DISCORD_COLOR,
  MAX_DISCORD_FIELD_LENGTH,
  type DiscordEmbed,
} from '$lib/server/repositories/discord.repository';
import type { ServiceRepositories } from '$lib/server/services/base.service';
import { printQueueUrl } from '$lib/server/utils/payment-links';
import { AUTOPLATE_STATUS_LABELS } from '$lib/utils/autoplate';

type NotificationRepositories = Pick<
  ServiceRepositories,
  'discordRepository' | 'printRequestRepository' | 'settingsRepository'
>;

/** Tells staff on Discord about a new request, with the Autoplate result when there is one. */
export async function notifyStaffOfPrintRequest(
  repos: NotificationRepositories,
  printRequestId: string,
  autoplate?: Pick<AutoplateJob, 'status' | 'summary'>,
) {
  const request = await repos.printRequestRepository.getById(printRequestId);
  if (!request) {
    throw new Error('Print request not found');
  }

  const embed: DiscordEmbed = {
    title: '🖨️ New Print Request Submitted',
    color: DISCORD_COLOR.BLURPLE,
    fields: [
      { name: 'Project Name', value: request.projectName, inline: true },
      { name: 'Customer', value: request.customerName, inline: true },
      { name: 'Email', value: request.email, inline: false },
    ],
    timestamp: new Date().toISOString(),
  };

  if (request.specialRequests) {
    embed.fields.push({ name: 'Special Requests', value: request.specialRequests, inline: false });
  }

  if (autoplate) {
    embed.fields.push({
      name: 'Autoplate',
      value: `${AUTOPLATE_STATUS_LABELS[autoplate.status]}\n${autoplate.summary}`.slice(
        0,
        MAX_DISCORD_FIELD_LENGTH,
      ),
      inline: false,
    });
  }

  const { discordWebhookUrl } = await repos.settingsRepository.getSetting('printRequest');
  await repos.discordRepository.notify(discordWebhookUrl, {
    content: `A new print request has been submitted! [View in Print Queue](${printQueueUrl(printRequestId)})`,
    embeds: [embed],
  });
}

import type {
  SearchPrintRequestsDto,
  SubmitPrintRequestDto,
  UpdatePartQuantityDto,
  UpdatePrintRequestDto,
  UpdatePrintRequestStatusDto,
} from '$lib/remotes/dtos/print-request.dto';
import type { Payment, PrintRequest } from '$lib/server/db/schema';
import { ConflictError, NotFoundError, UserError } from '$lib/errors';
import { DISCORD_COLOR } from '$lib/server/repositories/discord.repository';
import { BaseService, type ServiceRepositories } from '$lib/server/services/base.service';
import { runInBackground } from '$lib/server/utils/background';
import { SENDERS } from '$lib/server/utils/email-templates/senders';
import { sendTemplate } from '$lib/server/utils/email';
import { printQueueUrl, printRequestStatusUrl } from '$lib/server/utils/payment-links';
import { isPlateFinished } from '$lib/server/utils/print-jobs';
import { cancelRequestJobs, changeRequest, getRequestPlates } from '$lib/server/utils/print-plates';
import { readyPaymentNote, releasePayment, requireNoCharge } from '$lib/server/utils/work-order';
import { PAYMENT_STATUS, quoteRequiresCard } from '$lib/utils/billing';
import { materialLabel } from '$lib/utils/print-materials';
import {
  CLOSED_STATUSES,
  PRINT_REQUEST_STATUS,
  printSubmissionProblem,
} from '$lib/utils/print-request';
import { closureMessage, HOURS_AREA } from '$lib/utils/hours';
import { spaceDate } from '$lib/utils/space';
import { DateTime } from 'luxon';

const SYSTEM = 'system';

export class PrintSubmissionError extends UserError {}

function requirePaid(payment: Payment | undefined) {
  if (!payment || payment.total === 0 || payment.organizationId) return;
  if (payment.status !== PAYMENT_STATUS.PAID) {
    throw new ConflictError('The customer must pay before the pickup');
  }
}

/** Plates have a price, so a pickup with no bill loses it. */
async function requireNoPlates({ printPlateRepository }: ServiceRepositories, id: string) {
  if ((await printPlateRepository.getByRequests([id])).length > 0) {
    throw new ConflictError('Send the bill before the pickup');
  }
}

async function requireFinishedPlates(repositories: ServiceRepositories, id: string) {
  const plates = await getRequestPlates(repositories, id);
  const unfinished = plates.filter((plate) => !isPlateFinished(plate.jobs));
  if (unfinished.length > 0) {
    throw new ConflictError(`Plates that are not done: ${unfinished.length} of ${plates.length}`);
  }
}

function isUnmarkingPickup(
  request: Pick<PrintRequest, 'status'> | undefined,
  { status }: UpdatePrintRequestStatusDto,
) {
  return request?.status === PRINT_REQUEST_STATUS.PICKED_UP && status === PRINT_REQUEST_STATUS.DONE;
}

export class PrintRequestService extends BaseService {
  async submitPrintRequest(dto: SubmitPrintRequestDto) {
    const [settings, closure] = await Promise.all([
      this.settingsRepository.getSetting('printRequest'),
      this.hoursRepository.getAreaClosure(HOURS_AREA.PRINT_REQUESTS, spaceDate(DateTime.now())),
    ]);
    if (closure) throw new PrintSubmissionError(closureMessage(closure));
    const problem = printSubmissionProblem(settings, dto.files);
    if (problem) throw new PrintSubmissionError(problem);
    await this.assertMaterialsAvailable(dto);

    const printRequest = await this.printRequestRepository.submit(dto);
    await this.printFilesRepository.uploadFiles(printRequest.id, dto.files);

    runInBackground(this.sendDiscordNotification(printRequest.id), 'send print request discord');
    runInBackground(this.sendSubmittedEmail(printRequest.id), 'send print request submitted email');

    return { printRequestId: printRequest.id };
  }

  private async assertMaterialsAvailable({ material, files }: SubmitPrintRequestDto) {
    const available = new Set(
      (await this.printMaterialsRepository.getAvailable()).map((entry) => entry.id),
    );
    const chosen = [material, ...files.map((file) => file.material).filter(Boolean)];

    if (!chosen.every((id) => id && available.has(id))) {
      throw new PrintSubmissionError('A material you picked is no longer available.');
    }
  }

  async getPrintRequests() {
    return await this.printRequestRepository.getAll();
  }

  async searchPrintRequests(dto: SearchPrintRequestsDto) {
    return await this.printRequestRepository.search(dto);
  }

  async getPrintRequestById(id: string) {
    return await this.printRequestRepository.getById(id);
  }

  async updatePrintRequest(id: string, updates: UpdatePrintRequestDto) {
    return await this.inTransaction((repositories) =>
      changeRequest(repositories, id, () =>
        repositories.printRequestRepository.update(id, updates),
      ),
    );
  }

  async updatePrintRequestStatus(id: string, dto: UpdatePrintRequestStatusDto, actor = SYSTEM) {
    const { request, payment, updated } = await this.inTransaction((repositories) =>
      changeRequest(repositories, id, () => this.changeStatus(repositories, id, dto, actor)),
    );

    if (dto.status === PRINT_REQUEST_STATUS.CANCELED && payment) {
      // The request stays canceled, and `endStoppedReleases` tries again.
      await releasePayment(this, payment).catch((error) => {
        console.error(`Could not release the payment of print request ${id}:`, error);
      });
    }
    if (dto.status === PRINT_REQUEST_STATUS.DONE && !isUnmarkingPickup(request, dto)) {
      runInBackground(this.sendPickupNotification(id), 'send pickup notification');
    }
    return updated;
  }

  /** Runs with the lock of the request, so the payer and the plates cannot change. */
  private async changeStatus(
    repositories: ServiceRepositories,
    id: string,
    dto: UpdatePrintRequestStatusDto,
    actor: string,
  ) {
    const request = await repositories.printRequestRepository.getById(id);
    const payment = request?.paymentId
      ? await repositories.paymentRepository.getById(request.paymentId)
      : undefined;
    const updates: Partial<PrintRequest> = { status: dto.status };

    switch (dto.status) {
      case PRINT_REQUEST_STATUS.PICKED_UP:
        requirePaid(payment);
        if (!payment) await requireNoPlates(repositories, id);
        if (request?.status !== PRINT_REQUEST_STATUS.DONE && request?.status !== dto.status) {
          updates.completionDate = DateTime.now();
        }
        break;
      case PRINT_REQUEST_STATUS.DONE:
        if (!dto.confirmUnfinished) await requireFinishedPlates(repositories, id);
        if (isUnmarkingPickup(request, dto)) break;
        updates.completionDate = DateTime.now();
        if (payment?.organizationId) await repositories.paymentRepository.markPaid(payment.id);
        break;
      case PRINT_REQUEST_STATUS.CANCELED:
        requireNoCharge(payment);
        if (payment) await repositories.paymentRepository.startRelease(payment);
        updates.completionDate = DateTime.now();
        break;
    }

    const updated = await repositories.printRequestRepository.update(id, updates);
    if (CLOSED_STATUSES.includes(dto.status)) await cancelRequestJobs(repositories, id, actor);
    return { request, payment, updated };
  }

  async updatePartQuantity(dto: UpdatePartQuantityDto) {
    return await this.printRequestRepository.updatePartQuantity(dto.partId, dto.quantity);
  }

  async sendPickupNotification(printRequestId: string) {
    const request = await this.printRequestRepository.getById(printRequestId);
    if (!request) {
      throw new NotFoundError('Print request not found');
    }

    await sendTemplate(this, request.email, SENDERS.print, 'print_pickup', {
      projectName: request.projectName,
      paymentNote: readyPaymentNote(request.payment),
      statusURL: printRequestStatusUrl(request.id),
    });
  }

  private async sendSubmittedEmail(printRequestId: string) {
    const request = await this.printRequestRepository.getById(printRequestId);
    if (!request) {
      throw new Error('Print request not found');
    }

    await sendTemplate(this, request.email, SENDERS.print, 'print_submitted', {
      customerName: request.customerName,
      projectName: request.projectName,
      statusURL: printRequestStatusUrl(request.id),
    });
  }

  async getStatus(id: string) {
    const request = await this.printRequestRepository.getById(id);
    if (!request) return null;

    const payment = request.payment;
    return {
      id: request.id,
      projectName: request.projectName,
      customerName: request.customerName,
      status: request.status,
      isQuote: request.isQuote,
      submissionDate: request.submissionDate.toISO()!,
      completionDate: request.completionDate?.toISO() ?? null,
      materialName: materialLabel(request.material),
      files: request.files.map((file) => ({
        fileName: file.fileName,
        quantity: file.quantity,
        materialName: file.material && materialLabel(file.material),
      })),
      payment: payment && {
        status: payment.status,
        lineItems: payment.lineItems,
        discounts: payment.discounts,
        total: payment.total,
        quoteVersion: payment.quoteVersion,
        paymentDate: payment.paymentDate?.toISO() ?? null,
        billedToOrganization: payment.organizationId !== null,
        invoiceUrl: payment.squareInvoiceId ? payment.paymentUrl : null,
        quoteRequiresCard: quoteRequiresCard(payment),
      },
    };
  }

  private async sendDiscordNotification(printRequestId: string) {
    const request = await this.printRequestRepository.getById(printRequestId);
    if (!request) {
      throw new Error('Print request not found');
    }

    const embed = {
      title: '🖨️ New Print Request Submitted',
      color: DISCORD_COLOR.BLURPLE,
      fields: [
        {
          name: 'Project Name',
          value: request.projectName,
          inline: true,
        },
        {
          name: 'Customer',
          value: request.customerName,
          inline: true,
        },
        {
          name: 'Email',
          value: request.email,
          inline: false,
        },
      ],
      timestamp: new Date().toISOString(),
    };

    if (request.specialRequests) {
      embed.fields.push({
        name: 'Special Requests',
        value: request.specialRequests,
        inline: false,
      });
    }

    const { discordWebhookUrl } = await this.settingsRepository.getSetting('printRequest');
    await this.discordRepository.notify(discordWebhookUrl, {
      content: `A new print request has been submitted! [View in Print Queue](${printQueueUrl(printRequestId)})`,
      embeds: [embed],
    });
  }
}

export const printRequestService = new PrintRequestService();

import { submitWithToast } from '$lib/frontend/form-submit';
import { modalManager } from '$lib/frontend/modal-manager.svelte';
import { pollQuery } from '$lib/frontend/poll-query.svelte';
import type { FarmJobView, PlateView, ProjectFileView } from '$lib/remotes/dtos/print-farm.dto';
import { getFarmSettings } from '$lib/remotes/endpoints/farm-settings.remote';
import {
  sendPrintBill,
  setAdditionalFee,
  setHoldForPayment,
} from '$lib/remotes/endpoints/print-payment.remote';
import { cancelPlate, getRequestPlates } from '$lib/remotes/endpoints/print-queue.remote';
import { formatCents } from '$lib/utils/billing';
import { JOB_OUTCOME, PLATE_STATUS, type PlateStatus } from '$lib/utils/print-farm';
import { farmCommands } from '../farm/farm-commands.svelte';
import { FARM_POLL_MS } from '../farm/farm.svelte';

export type PlateCopy = {
  copyNumber: number;
  /** The newest job of the copy. */
  job: FarmJobView;
  /** The prints of the copy that failed before. */
  failures: FarmJobView[];
};

/** The jobs of a plate for each copy. The server sends the newest job first. */
export function plateCopies({ jobs }: PlateView): PlateCopy[] {
  return [...Map.groupBy(jobs, ({ copyNumber }) => copyNumber)]
    .map(([copyNumber, [job, ...earlier]]) => ({
      copyNumber,
      job,
      failures: earlier.filter(({ outcome }) => outcome === JOB_OUTCOME.FAILED),
    }))
    .toSorted((a, b) => a.copyNumber - b.copyNumber);
}

/** True when staff must look at the parts: each plate that is not canceled is done. */
export function areAllDone(statuses: PlateStatus[]) {
  const open = statuses.filter((status) => status !== PLATE_STATUS.CANCELED);
  return open.length > 0 && open.every((status) => status === PLATE_STATUS.DONE);
}

/** The newest file of each printer model, with its earlier versions. */
export function projectFileVersions(files: ProjectFileView[]) {
  return [...Map.groupBy(files, ({ printerModel }) => printerModel).values()].map(
    ([newest, ...earlier]) => ({ newest, earlier }),
  );
}

/** The plates and the price of a request. Empty while the farm is off. Call during component init. */
export class RequestPlates {
  readonly enabled = $derived(getFarmSettings().current?.enabled ?? false);
  private readonly query = $derived.by(() =>
    this.enabled ? getRequestPlates(this.getRequestId()) : undefined,
  );

  constructor(private readonly getRequestId: () => string) {}

  poll() {
    pollQuery(() => ({ refresh: async () => await this.query?.refresh() }), {
      intervalMs: FARM_POLL_MS,
    });
  }

  get data() {
    return this.query?.current;
  }

  /** With no plates, the form of the payment applies. */
  get exist() {
    return (this.data?.plates.length ?? 0) > 0;
  }

  get plates() {
    return this.data?.plates ?? [];
  }

  get files() {
    return projectFileVersions(this.data?.projectFiles ?? []);
  }

  get allDone() {
    return areAllDone(this.plates.map(({ status }) => status));
  }

  async saveFee(cents: number) {
    await submitWithToast(() => setAdditionalFee({ requestId: this.getRequestId(), cents }), {
      success: 'Additional Fees saved',
      error: 'Failed to save the Additional Fees',
    });
  }

  async hold(on: boolean) {
    await submitWithToast(() => setHoldForPayment({ requestId: this.getRequestId(), on }), {
      success: on ? 'Plates wait for the payment' : 'Plates do not wait for the payment',
      error: 'Failed to change the hold',
    });
  }

  /** Asks first, because the customer gets an email. */
  async sendBill(billingType: string, email: string) {
    const { data } = this;
    if (!data?.bill) return;
    const name = billingType.toLowerCase();
    const confirmed = await modalManager.confirm({
      title: `Send ${name}?`,
      prompt: `${email} · ${formatCents(data.bill.totalCents)}`,
      confirmText: `Send ${name}`,
    });
    if (!confirmed) return;
    await submitWithToast(() => sendPrintBill(this.getRequestId()), {
      success: `${billingType} sent`,
      error: `Failed to send the ${name}`,
    });
  }

  async cancelPlate({ id, name }: PlateView) {
    const confirmed = await modalManager.confirm({
      title: 'Cancel plate?',
      prompt: name,
      confirmText: 'Cancel plate',
      cancelText: 'Back',
      variant: 'destructive',
    });
    if (!confirmed) return;
    await farmCommands.run(id, () =>
      cancelPlate(id).updates(getRequestPlates(this.getRequestId())),
    );
  }
}

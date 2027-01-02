import { goto } from '$app/navigation';
import { getAutoplateJob } from '$lib/remotes/endpoints/autoplate.remote';
import {
  getPrintRequestById,
  getPrintRequestDownloadUrl,
} from '$lib/remotes/endpoints/print-request.remote';
import { getFarmSettings } from '$lib/remotes/endpoints/farm-settings.remote';
import { getRequestPlates } from '$lib/remotes/endpoints/print-queue.remote';
import { PLATE_STATUS, type PlateStatus } from '$lib/utils/print-farm';
import { factory } from '../../../../test/factory';
import { PAYMENT_STATUS, type PaymentStatus } from '$lib/utils/billing';
import { PRINT_REQUEST_STATUS, type PrintRequestStatus } from '$lib/utils/print-request';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelRequest, changeStatus } from './request-actions';
import { BILLING_TYPE, REQUEST_DETAIL_TABS, RequestDetail } from './request-detail.svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/state', () => ({
  page: { url: new URL('https://orion.test/staff/print_requests/farm/queue?printer=p1s-1&id=1') },
}));
vi.mock('$lib/remotes/endpoints/farm-settings.remote', () => ({ getFarmSettings: vi.fn() }));
vi.mock('$lib/remotes/endpoints/print-queue.remote', () => ({ getRequestPlates: vi.fn() }));
vi.mock('$lib/remotes/endpoints/print-payment.remote', () => ({}));
vi.mock('../farm/farm.svelte', () => ({ FARM_POLL_MS: 0 }));

vi.mock('$lib/remotes/endpoints/autoplate.remote', () => ({
  getAutoplateJob: vi.fn(),
  cancelAutoplateJob: vi.fn(),
}));

vi.mock('$lib/remotes/endpoints/print-request.remote', () => ({
  getPrintRequestById: vi.fn(),
  getPrintRequestComments: vi.fn(),
  getPrintRequestDownloadUrl: vi.fn(),
  updatePrintRequestDiscount: vi.fn(),
}));

vi.mock('$lib/frontend/modal-manager.svelte', () => ({
  modalManager: { confirm: vi.fn(), show: vi.fn() },
}));

vi.mock('./request-actions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./request-actions')>()),
  cancelRequest: vi.fn(),
  changeStatus: vi.fn(),
}));

const REQUEST_ID = 'request-1';

type RequestShape = {
  status?: PrintRequestStatus;
  isQuote?: boolean;
  payment?: PaymentStatus;
  fileNames?: string[];
  plates?: PlateStatus[];
  feeEditable?: boolean;
};

function detailFor({
  status = PRINT_REQUEST_STATUS.IN_QUEUE,
  isQuote = false,
  payment,
  fileNames = [],
  plates,
  feeEditable = true,
}: RequestShape) {
  vi.mocked(getFarmSettings).mockReturnValue({
    current: { enabled: !!plates },
  } as unknown as ReturnType<typeof getFarmSettings>);
  vi.mocked(getRequestPlates).mockReturnValue({
    current: { plates: plates?.map((status) => factory.plateView({ status })), feeEditable },
  } as unknown as ReturnType<typeof getRequestPlates>);
  vi.mocked(getPrintRequestById).mockReturnValue({
    current: {
      id: REQUEST_ID,
      status,
      isQuote,
      payment: payment ? { status: payment } : null,
      files: fileNames.map((fileName) => ({ fileName })),
    },
  } as unknown as ReturnType<typeof getPrintRequestById>);
  const onClose = vi.fn();
  return { detail: new RequestDetail(() => REQUEST_ID, onClose), onClose };
}

describe(RequestDetail.name, () => {
  it.each([
    { name: 'Autoplate while the job loads', job: undefined, tab: REQUEST_DETAIL_TABS.AUTOPLATE },
    { name: 'the files when there is no job', job: null, tab: REQUEST_DETAIL_TABS.FILES },
  ])('opens on $name', ({ job, tab }) => {
    vi.mocked(getAutoplateJob).mockReturnValue({ current: job } as ReturnType<
      typeof getAutoplateJob
    >);

    expect(detailFor({}).detail.activeTab).toBe(tab);
  });

  it('offers a new payment until one exists', () => {
    const { detail } = detailFor({});

    expect(detail.canCreatePayment).toBe(true);
    expect(detail.canEditPayment).toBe(false);
    expect(detail.billingType).toBe(BILLING_TYPE.PAYMENT);
  });

  it('edits an unpaid payment but not a paid or void one', () => {
    expect(detailFor({ payment: PAYMENT_STATUS.PENDING }).detail.canEditPayment).toBe(true);
    expect(detailFor({ payment: PAYMENT_STATUS.PAID }).detail.canEditPayment).toBe(false);
    expect(detailFor({ payment: PAYMENT_STATUS.CANCELED }).detail.canEditPayment).toBe(false);
  });

  it('blocks payment changes on a canceled request', () => {
    const { detail } = detailFor({ status: PRINT_REQUEST_STATUS.CANCELED });

    expect(detail.canCreatePayment).toBe(false);
    expect(detail.canCancel).toBe(false);
    expect(detail.hasFooterActions).toBe(false);
  });

  it('cancels open requests, paid or not', () => {
    expect(detailFor({}).detail.canCancel).toBe(true);
    expect(detailFor({ payment: PAYMENT_STATUS.PAID }).detail.canCancel).toBe(true);
    expect(detailFor({ status: PRINT_REQUEST_STATUS.DONE }).detail.canCancel).toBe(false);
  });

  it('asks for a quote before one is sent', () => {
    const { detail } = detailFor({ isQuote: true });

    expect(detail.billingType).toBe(BILLING_TYPE.QUOTE);
    expect(detail.quoteNotice?.title).toBe('Quote requested');
  });

  it('waits for approval once the quote is sent', () => {
    const { detail } = detailFor({ isQuote: true, payment: PAYMENT_STATUS.QUOTE });

    expect(detail.billingType).toBe(BILLING_TYPE.QUOTE);
    expect(detail.quoteNotice?.title).toBe('Quote sent, awaiting approval');
  });

  it('treats an approved quote as a payment', () => {
    const { detail } = detailFor({ isQuote: true, payment: PAYMENT_STATUS.PENDING });

    expect(detail.billingType).toBe(BILLING_TYPE.PAYMENT);
    expect(detail.quoteNotice).toBeUndefined();
  });

  it('waits for payment before pickup', () => {
    const { detail } = detailFor({
      status: PRINT_REQUEST_STATUS.DONE,
      payment: PAYMENT_STATUS.PENDING,
    });

    expect(detail.readyForPickup).toBe(true);
    expect(detail.awaitingPayment).toBe(true);
  });

  it('closes once marked picked up', async () => {
    vi.mocked(changeStatus).mockResolvedValue(true);
    const { detail, onClose } = detailFor({ status: PRINT_REQUEST_STATUS.DONE });

    await detail.markPickedUp();

    expect(changeStatus).toHaveBeenCalledWith(
      expect.objectContaining({ id: REQUEST_ID }),
      PRINT_REQUEST_STATUS.PICKED_UP,
    );
    expect(goto).toHaveBeenCalledWith('?printer=p1s-1', expect.anything());
    expect(onClose).toHaveBeenCalled();
    expect(detail.updatingStatus).toBe(false);
  });

  it('stays open when the cancel is not confirmed', async () => {
    vi.mocked(cancelRequest).mockResolvedValue(false);
    const { detail, onClose } = detailFor({});

    await detail.cancel();

    expect(onClose).not.toHaveBeenCalled();
  });

  describe('with plates', () => {
    it('sends the price of Orion in place of a typed price', () => {
      const { detail } = detailFor({ plates: [PLATE_STATUS.HELD] });

      expect(detail.canSendBill).toBe(true);
      expect(detail.canHoldForPayment).toBe(true);
      expect(detail.canTypePayment).toBe(false);
    });

    it('sends no price after the payment', () => {
      const { detail } = detailFor({ plates: [PLATE_STATUS.DONE], feeEditable: false });

      expect(detail.canSendBill).toBe(false);
      expect(detail.canHoldForPayment).toBe(false);
    });

    it('asks staff to look at the parts when each plate is done', () => {
      const status = PRINT_REQUEST_STATUS.PRINTING;
      const { DONE, CANCELED, PRINTING } = PLATE_STATUS;

      expect(detailFor({ status, plates: [DONE, CANCELED] }).detail.needsCheck).toBe(true);
      expect(detailFor({ status, plates: [DONE, PRINTING] }).detail.needsCheck).toBe(false);
      expect(detailFor({ status, plates: [CANCELED] }).detail.needsCheck).toBe(false);
    });

    it('opens the plates first, until staff select a tab', () => {
      const { detail } = detailFor({ plates: [PLATE_STATUS.HELD] });
      expect(detail.activeTab).toBe(REQUEST_DETAIL_TABS.PLATES);

      detail.activeTab = REQUEST_DETAIL_TABS.FILES;
      expect(detail.activeTab).toBe(REQUEST_DETAIL_TABS.FILES);
    });
  });

  describe('fuckmeshUrl', () => {
    const ORIGIN = 'https://orion.test';
    const DOWNLOAD_PATH = `/api/prints/download/${REQUEST_ID}?expires=1&signature=abc`;

    beforeEach(() => {
      vi.stubEnv('PUBLIC_FUCKMESH_URL', 'https://fuckmesh.example.com');
      vi.stubGlobal('window', { location: { origin: ORIGIN } });
      vi.mocked(getPrintRequestDownloadUrl).mockReturnValue({
        current: DOWNLOAD_PATH,
      } as unknown as ReturnType<typeof getPrintRequestDownloadUrl>);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('opens the signed request ZIP when the request has a model file', () => {
      const { detail } = detailFor({ fileNames: ['part.step', 'part.3mf'] });

      const url = new URL(detail.fuckmeshUrl!);

      expect(url.searchParams.get('url')).toBe(`${ORIGIN}${DOWNLOAD_PATH}`);
    });

    it('is hidden when no file opens in Fuckmesh', () => {
      const { detail } = detailFor({ fileNames: ['part.step', 'part.stp'] });

      expect(detail.fuckmeshUrl).toBeUndefined();
    });
  });
});

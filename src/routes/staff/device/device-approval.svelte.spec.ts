import { answerDeviceSignIn, findDeviceSignIn } from '$lib/remotes/endpoints/farm-settings.remote';
import { DateTime } from 'luxon';
import { describe, expect, it, vi } from 'vitest';
import { DeviceApproval } from './device-approval.svelte';

vi.mock('$lib/remotes/endpoints/farm-settings.remote', () => ({
  answerDeviceSignIn: vi.fn(),
  findDeviceSignIn: vi.fn(),
}));

const DEVICE = { deviceName: 'Laptop 3', createdDate: DateTime.now() };

describe(DeviceApproval.name, () => {
  it('shows the device before staff answer', async () => {
    vi.mocked(findDeviceSignIn).mockResolvedValue(DEVICE as never);
    const approval = new DeviceApproval();
    approval.code = 'WDJBMJHT';

    await approval.find();
    expect(approval.device?.deviceName).toBe('Laptop 3');
    expect(answerDeviceSignIn).not.toHaveBeenCalled();

    await approval.answer(false);
    expect(answerDeviceSignIn).toHaveBeenCalledWith({ code: 'WDJBMJHT', approve: false });
    expect(approval.approved).toBe(false);
  });

  it('asks for the code again after a wrong code', async () => {
    vi.mocked(findDeviceSignIn).mockRejectedValue({ body: { message: 'This code is wrong' } });
    const approval = new DeviceApproval();
    approval.code = 'BBBBCCCC';

    await approval.find();

    expect(approval.error).toBe('This code is wrong');
    expect(approval.code).toBe('');
  });
});

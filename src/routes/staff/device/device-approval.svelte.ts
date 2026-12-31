import { errorDescription } from '$lib/frontend/form-submit';
import type { DeviceRequest } from '$lib/remotes/dtos/print-farm.dto';
import { answerDeviceSignIn, findDeviceSignIn } from '$lib/remotes/endpoints/farm-settings.remote';

export const CODE_LENGTH = 8;

/** Staff type the code of the slicer, see the device, and then allow or refuse it. */
export class DeviceApproval {
  code = $state('');
  device = $state<DeviceRequest>();
  /** Empty until staff answer. */
  approved = $state<boolean>();
  error = $state<string>();
  busy = $state(false);

  async find() {
    await this.attempt(async () => {
      this.device = await findDeviceSignIn({ code: this.code });
    });
  }

  async answer(approve: boolean) {
    await this.attempt(async () => {
      await answerDeviceSignIn({ code: this.code, approve });
      this.approved = approve;
    });
  }

  /** After a problem staff type the code again. */
  private async attempt(action: () => Promise<void>) {
    this.busy = true;
    this.error = undefined;
    try {
      await action();
    } catch (error) {
      this.error = errorDescription(error) ?? 'The sign-in failed';
      this.code = '';
      this.device = undefined;
    } finally {
      this.busy = false;
    }
  }
}

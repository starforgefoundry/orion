import { submitWithToast } from '$lib/frontend/form-submit';
import {
  PRINTER_MODELS,
  type AddPrinterDto,
  type PrinterConnection,
} from '$lib/remotes/dtos/print-farm.dto';
import { addPrinter, changePrinter } from '$lib/remotes/endpoints/farm-settings.remote';

export type PrinterSubject = { id: string; connection: PrinterConnection };

/** Adds a printer, or changes the name and the address of `subject`. */
export class PrinterEditor {
  name = $state('');
  model = $state<AddPrinterDto['model']>(PRINTER_MODELS[0]);
  host = $state('');
  serial = $state('');
  accessCode = $state('');
  saving = $state(false);

  constructor(readonly subject?: PrinterSubject) {
    if (subject) Object.assign(this, subject.connection);
  }

  get canSave() {
    const filled = [this.name, this.host, this.serial].every((text) => text.trim());
    return filled && (!!this.subject || !!this.accessCode.trim()) && !this.saving;
  }

  async save() {
    const { subject, name, model, host, serial, accessCode } = this;
    const connection = { name, host, serial, accessCode };
    this.saving = true;
    const saved = await submitWithToast(
      () =>
        subject
          ? changePrinter({ id: subject.id, ...connection })
          : addPrinter({ model, ...connection }),
      { success: `${name.trim()} saved`, error: 'Failed to save the printer' },
    );
    this.saving = false;
    return saved;
  }
}

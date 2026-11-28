import type { EnumValue } from '$lib/utils/enum';
import { goto } from '$app/navigation';
import type { PrintRequestFileDto } from '$lib/remotes/dtos/print-request.dto';
import type { PublicPrintMaterialDto } from '$lib/remotes/dtos/settings.dto';
import { submitPrintRequestForm } from '$lib/remotes/endpoints/print-request.remote';
import { SAME_AS_PROJECT } from './material-picker.svelte';
import { BYTES_PER_MB, isSameFilename } from '$lib/utils/print-request';
import { toast } from 'svelte-sonner';

export const STEPS = { CONTACT: 'contact', PROJECT: 'project' } as const;
export type Step = EnumValue<typeof STEPS>;

const PERCENT = 100;
const HTTP_OK = 200;
const SUCCESS_PATH = '/print_request/success';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type SubmitParameters = Parameters<Parameters<typeof submitPrintRequestForm.enhance>[0]>[0];

type PartFile = PrintRequestFileDto & { material: string };

export class PrintRequestForm {
  step = $state<Step>(STEPS.CONTACT);
  files = $state<PartFile[]>([]);
  isQuote = $state(false);
  material = $state('');
  submitting = $state(false);
  progress = $state(0);

  #maxUploadMB: number;
  #materials: PublicPrintMaterialDto[];

  constructor(maxUploadMB: number, materials: PublicPrintMaterialDto[]) {
    this.#maxUploadMB = maxUploadMB;
    this.#materials = materials;
  }

  /** What a part will be printed in, following the project's material unless it was changed. */
  materialFor(file: PartFile) {
    const id = file.material === SAME_AS_PROJECT ? this.material : file.material;
    return this.#materials.find((material) => material.id === id);
  }

  get totalBytes() {
    return this.files.reduce((total, entry) => total + entry.file.size, 0);
  }

  get exceedsSizeLimit() {
    return this.totalBytes > this.#maxUploadMB * BYTES_PER_MB;
  }

  get contactValid() {
    const { name, email } = submitPrintRequestForm.fields.customer;
    return name.value()?.trim().length > 0 && EMAIL_PATTERN.test(email.value()?.trim() ?? '');
  }

  get canSubmit() {
    const projectName = submitPrintRequestForm.fields.projectName.value()?.trim() ?? '';
    return (
      this.files.length > 0 &&
      !this.exceedsSizeLimit &&
      this.material !== '' &&
      projectName.length > 0 &&
      !this.submitting
    );
  }

  next() {
    if (this.contactValid) this.step = STEPS.PROJECT;
  }

  back() {
    this.step = STEPS.CONTACT;
  }

  addFile(file: File) {
    if (this.files.some((entry) => isSameFilename(entry.filename, file.name))) {
      toast.error(`A file named ${file.name} is already attached.`);
      return;
    }
    this.files.push({ file, filename: file.name, quantity: 1, material: SAME_AS_PROJECT });
  }

  removeFile(index: number) {
    this.files.splice(index, 1);
  }

  setQuantity(index: number, quantity: number) {
    this.files[index].quantity = quantity;
  }

  /** Posts with XHR instead of fetch so upload progress can be shown for large models. */
  submit({ form }: SubmitParameters) {
    this.submitting = true;
    this.progress = 0;

    const xhr = new XMLHttpRequest();
    xhr.open(form.method, form.action, true);
    xhr.setRequestHeader('Accept', 'text/html');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        this.progress = Math.round((event.loaded / event.total) * PERCENT);
      }
    };

    const fail = () => {
      this.submitting = false;
      this.progress = 0;
      toast.error('Failed to submit print request. Please try again later.');
    };

    xhr.onload = () => {
      if (xhr.status !== HTTP_OK) return fail();
      this.submitting = false;
      this.progress = PERCENT;
      goto(SUCCESS_PATH);
    };
    xhr.onerror = fail;

    xhr.send(new FormData(form));
  }
}

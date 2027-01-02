import { NotFoundError, UserError } from '$lib/errors';
import { HTTP_STATUS } from '$lib/http';
import type { Job, JobState } from '$lib/server/autoplate/client';
import type { AutoplateJob } from '$lib/server/db/schema';
import {
  autoplateErrorMessage,
  isAutoplateConfigured,
  type AutoplateConfig,
} from '$lib/server/repositories/autoplate.repository';
import { BaseService } from '$lib/server/services/base.service';
import { REQUEST_METADATA } from '$lib/server/utils/sliced-file';
import { toAutoplatePrinters } from '$lib/server/utils/autoplate-printers';
import { forEachSettled, runInBackground } from '$lib/server/utils/background';
import { hostedPresets } from '$lib/server/utils/print-profiles';
import { notifyStaffOfPrintRequest } from '$lib/server/utils/print-request-notification';
import { storedFileUrl } from '$lib/server/utils/storage';
import {
  AUTOPLATE_STAGE,
  AUTOPLATE_STATUS,
  type AutoplateProject,
  type AutoplateStage,
} from '$lib/utils/autoplate';
import { materialLabel, partMaterial } from '$lib/utils/print-materials';
import { HttpError } from '@oazapfts/runtime';
import { DateTime, Duration } from 'luxon';
import { posix } from 'node:path';

const TIME_LIMIT = Duration.fromObject({ minutes: 30 });
const NOT_CONNECTED = 'Autoplate is not connected. Add the server and the key in the settings.';
const MAX_FILE_NAME_LENGTH = 100;
const PROJECT_EXTENSION = '.3mf';

type Outcome = Pick<AutoplateJob, 'status' | 'summary' | 'projects'>;

function stageOf(state: JobState): AutoplateStage {
  return state === 'queued' ? AUTOPLATE_STAGE.QUEUED : AUTOPLATE_STAGE.PLATING;
}

function failure(summary: string): Outcome {
  return { status: AUTOPLATE_STATUS.FAILED, summary, projects: [] };
}

/** A lost connection and a server error can pass. Autoplate repeats every other answer. */
function isPermanent(error: unknown) {
  return (
    error instanceof UserError ||
    (error instanceof HttpError && error.status < HTTP_STATUS.INTERNAL_SERVER_ERROR)
  );
}

/** Inside the folder of the request, so the results go away with its uploads. */
function resultKey(printRequestId: string, name: string) {
  return `print_requests/${printRequestId}/autoplate/${name}`;
}

function safeFileName(name: string) {
  return name.replace(/[^\p{L}\p{N} _-]+/gu, '_').slice(0, MAX_FILE_NAME_LENGTH);
}

export class AutoplateService extends BaseService {
  async getJob(printRequestId: string) {
    const job = await this.autoplateJobRepository.getForRequest(printRequestId);
    if (!job) return null;

    return {
      status: job.status,
      stage: job.stage,
      startedAt: job.startedDate.toMillis(),
      summary: job.summary,
      projects: await Promise.all(
        job.projects.map(async ({ name, fileKey, plates }) => ({
          name,
          fileUrl: await storedFileUrl(fileKey),
          plates: await Promise.all(
            plates.map(async ({ pictureKey, ...plate }) => ({
              ...plate,
              pictureUrl: await storedFileUrl(pictureKey),
            })),
          ),
        })),
      ),
    };
  }

  async cancel(printRequestId: string) {
    const [config, job] = await Promise.all([
      this.settingsRepository.getSetting('autoplate'),
      this.autoplateJobRepository.getForRequest(printRequestId),
    ]);
    if (!job) throw new NotFoundError('Autoplate has no job for this request');

    const canceled = await this.settle(job, {
      status: AUTOPLATE_STATUS.CANCELED,
      summary: 'Canceled by staff.',
      projects: [],
    });
    if (canceled && job.jobId) this.stopRemoteJob(config, job.jobId);
  }

  /** Moves each job one step forward. The state is in the database, so a restart loses no job. */
  async advanceJobs(now: DateTime = DateTime.now()) {
    const jobs = await this.autoplateJobRepository.getWorking();
    if (jobs.length === 0) return;

    const config = await this.settingsRepository.getSetting('autoplate');
    await forEachSettled(
      jobs,
      (job) => this.advance(config, job, now),
      (job) => `advance the Autoplate job of print request ${job.printRequestId}`,
    );
  }

  private async advance(config: AutoplateConfig, job: AutoplateJob, now: DateTime) {
    const outcome = await this.nextOutcome(config, job).catch((error: unknown) => {
      if (isPermanent(error)) return failure(autoplateErrorMessage(error));
      console.error(`Autoplate is not available for ${job.printRequestId}:`, error);
    });

    if (outcome) await this.settle(job, outcome);
    else if (now > job.startedDate.plus(TIME_LIMIT)) {
      await this.settle(job, failure('Autoplate did not finish in time.'));
    }
  }

  private async settle(job: AutoplateJob, outcome: Outcome) {
    const settled = await this.autoplateJobRepository.updateWorking(job.printRequestId, outcome);
    if (settled && job.notifyStaff) {
      runInBackground(
        notifyStaffOfPrintRequest(this, job.printRequestId, outcome),
        'send print request discord',
      );
    }
    return settled;
  }

  private stopRemoteJob(config: AutoplateConfig, jobId: string) {
    runInBackground(this.autoplateRepository.stopJob(config, jobId), 'stop Autoplate job');
  }

  /** Undefined while Autoplate still works. */
  private async nextOutcome(
    config: AutoplateConfig,
    { printRequestId, jobId, stage }: AutoplateJob,
  ): Promise<Outcome | undefined> {
    if (!isAutoplateConfigured(config)) throw new UserError(NOT_CONNECTED);
    if (!jobId) {
      const { id, state } = await this.submit(config, printRequestId);
      const accepted = await this.autoplateJobRepository.updateWorking(printRequestId, {
        jobId: id,
        stage: stageOf(state),
      });
      if (!accepted) this.stopRemoteJob(config, id);
      return;
    }

    const job = await this.autoplateRepository.getJob(config, jobId);
    if (job.state === 'stopped') return failure('The job was stopped in Autoplate.');
    if (!job.result) {
      const newStage = stageOf(job.state);
      if (newStage !== stage) {
        await this.autoplateJobRepository.updateWorking(printRequestId, { stage: newStage });
      }
      return;
    }

    const { status, summary, flags } = job.result;
    const newFlags = flags.map(({ text }) => text).filter((text) => !summary.includes(text));
    return {
      status,
      summary: [summary, ...newFlags].join('\n'),
      projects: await this.saveProjects(config, printRequestId, job),
    };
  }

  private async submit(config: AutoplateConfig, printRequestId: string) {
    const [request, available] = await Promise.all([
      this.printRequestRepository.getById(printRequestId),
      this.printMaterialsRepository.getAvailable(),
    ]);
    if (!request) throw new NotFoundError('Print request not found');

    const used = request.files.map((file) => partMaterial(file, request.material));
    const materials = new Map([...available, ...used].map((material) => [material.id, material]));

    const files = [];
    for (const file of request.files) {
      const { id } = await this.autoplateRepository.uploadFile(config, file.fileName, file.fileUrl);
      const filament = partMaterial(file, request.material).id;
      files.push({ id, filament, quantity: file.quantity });
    }

    return await this.autoplateRepository.submitJob(config, {
      name: request.projectName,
      notes: request.specialRequests,
      redact: [request.customerName],
      metadata: { [REQUEST_METADATA]: request.id },
      files,
      filaments: [...materials.values()].map((material) => ({
        id: material.id,
        type: material.materialType,
        color: material.colorName,
        hex: material.colorHex,
        vendor: material.vendor,
      })),
      printers: await this.hostedPrinters(new Set(materials.keys())),
    });
  }

  /** Undefined when Orion hosts no printer. Autoplate then uses the list in its settings. */
  private async hostedPrinters(filamentIds: ReadonlySet<string>) {
    const printers = toAutoplatePrinters(await hostedPresets(this), filamentIds);
    return printers.length > 0 ? printers : undefined;
  }

  private async saveProjects(config: AutoplateConfig, printRequestId: string, job: Job) {
    const save = (path: string, name: string) =>
      this.autoplateRepository.downloadFile(config, path, resultKey(printRequestId, name));

    const projects: AutoplateProject[] = [];
    for (const { url, plates } of job.result?.projects ?? []) {
      projects.push({
        name: posix.basename(url, PROJECT_EXTENSION),
        fileKey: await save(url, `${safeFileName(job.name)} ${posix.basename(url)}`),
        plates: await Promise.all(
          plates.map(async ({ number, picture, filament, parts }) => {
            const used = job.filaments.find(({ id }) => id === filament);
            return {
              number,
              pictureKey: await save(picture, posix.basename(picture)),
              filament: used
                ? materialLabel({ materialType: used.type, colorName: used.color })
                : '',
              colorHex: used?.hex ?? '',
              partCount: parts.reduce((total, { copies }) => total + copies, 0),
            };
          }),
        ),
      });
    }
    return projects;
  }
}

export const autoplateService = new AutoplateService();

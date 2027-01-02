import type { Job } from '$lib/server/autoplate/client';
import type { AutoplateJob } from '$lib/server/db/schema';
import type { HostedProfile } from '$lib/server/repositories/print-profile.repository';
import { AutoplateService } from '$lib/server/services/autoplate.service';
import { AUTOPLATE_STAGE, AUTOPLATE_STATUS } from '$lib/utils/autoplate';
import { PRESET_KIND } from '$lib/utils/print-farm';
import { factory } from '$test/factory';
import { newTestService, stubSettings, type ServiceMocks } from '$test/utils';
import { HttpError } from '@oazapfts/runtime';
import { DateTime } from 'luxon';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const AUTOPLATE = { serverUrl: 'https://autoplate.test', apiKey: 'key', notifyAfter: true };
const WEBHOOK_URL = 'https://discord.test/webhook';
const RED = factory.printMaterial({ colorName: 'Red', colorHex: '#FF0000' });
const WHITE = factory.printMaterial({ colorName: 'White', colorHex: '#FFFFFF' });

function remoteJob(overrides: Partial<Job> = {}): Job {
  return {
    id: 'job-1',
    name: 'Lid / box',
    state: 'finished',
    sender: { kind: 'key', name: 'Orion' },
    costUsd: 0,
    seconds: 1,
    createdAt: '',
    startedAt: null,
    finishedAt: null,
    notes: '',
    files: [],
    filaments: [{ id: RED.id, type: RED.materialType, color: 'Red', hex: '#FF0000' }],
    result: {
      status: 'check',
      summary: 'Look at the lid',
      flags: [
        { code: 'lid', text: 'the lid' },
        { code: 'color', text: 'The color is not in stock' },
      ],
      parts: [],
      projects: [
        {
          printer: 'P1S',
          url: '/api/jobs/job-1/projects/P1S-2.3mf',
          plates: [
            {
              number: 1,
              filament: RED.id,
              picture: '/api/jobs/job-1/plates/P1S-1.png',
              model: '',
              parts: [
                { id: '1', file: 'lid.stl', copies: 2 },
                { id: '2', file: 'box.stl', copies: 1 },
              ],
            },
          ],
        },
      ],
    },
    ...overrides,
  };
}

function hostedProfile(overrides: Partial<HostedProfile>): HostedProfile {
  return {
    id: '',
    kind: PRESET_KIND.MACHINE,
    name: '',
    printerModel: 'P1S',
    parentName: '',
    settings: {},
    actorEmail: '',
    updatedDate: DateTime.now(),
    materialId: null,
    material: null,
    product: null,
    ...overrides,
  };
}

function hostedFilament(material: typeof RED): HostedProfile {
  return hostedProfile({
    kind: PRESET_KIND.FILAMENT,
    name: `${material.colorName} P1S`,
    parentName: 'Bambu PLA Basic @BBL P1S',
    materialId: material.id,
    material,
    product: factory.printFilamentProduct({ id: material.productId }),
  });
}

const H2S_MACHINE = hostedProfile({
  name: 'Farm H2S Printer',
  printerModel: 'H2S',
  parentName: 'Bambu Lab H2S 0.4 nozzle',
});
const P1S_PROCESS = hostedProfile({
  kind: PRESET_KIND.PROCESS,
  name: 'Farm P1S Process',
  parentName: '0.20mm Standard @BBL X1C',
  settings: { brim_type: 'no_brim' },
});
const PROFILES = [
  hostedFilament(RED),
  hostedFilament(WHITE),
  H2S_MACHINE,
  hostedProfile({
    name: 'Farm P1S Printer',
    parentName: 'Bambu Lab P1S 0.4 nozzle',
    settings: { machine_start_gcode: 'G28' },
  }),
  P1S_PROCESS,
];

describe(AutoplateService.name, () => {
  let sut: AutoplateService;
  let mocks: ServiceMocks;

  function stubWorking(overrides: Partial<AutoplateJob> = {}) {
    const job = factory.autoplateJob({ jobId: 'job-1', ...overrides });
    mocks.autoplateJobRepository.getWorking.mockResolvedValue([job]);
    return job;
  }

  function stubFarm(enabled: boolean) {
    stubSettings(mocks.settingsRepository, {
      autoplate: AUTOPLATE,
      farm: { enabled },
      printRequest: { discordWebhookUrl: WEBHOOK_URL } as never,
    });
  }

  beforeEach(() => {
    ({ sut, mocks } = newTestService(AutoplateService));
    mocks.autoplateJobRepository.updateWorking.mockResolvedValue(true);
    stubFarm(false);
  });

  describe('advanceJobs', () => {
    it('uploads the files and submits the order with each material', async () => {
      const files = [
        { ...factory.printRequestFile({ quantity: 2 }), material: null },
        { ...factory.printRequestFile(), material: WHITE },
      ];
      const request = factory.printRequestDetail({
        customerName: 'Ada',
        specialRequests: 'Strong',
        material: RED,
        files,
      });
      stubWorking({ printRequestId: request.id, jobId: null });
      mocks.printRequestRepository.getById.mockResolvedValue(request);
      mocks.printMaterialsRepository.getAvailable.mockResolvedValue([WHITE]);
      mocks.autoplateRepository.uploadFile
        .mockResolvedValueOnce({ id: 'upload-1', name: '', bytes: 1 })
        .mockResolvedValueOnce({ id: 'upload-2', name: '', bytes: 1 });
      mocks.autoplateRepository.submitJob.mockResolvedValue(remoteJob({ state: 'queued' }));

      await sut.advanceJobs();

      expect(mocks.autoplateRepository.submitJob).toHaveBeenCalledWith(
        AUTOPLATE,
        expect.objectContaining({
          notes: 'Strong',
          redact: ['Ada'],
          files: [
            { id: 'upload-1', quantity: 2, filament: RED.id },
            { id: 'upload-2', quantity: 1, filament: WHITE.id },
          ],
          filaments: [
            expect.objectContaining({ id: WHITE.id }),
            expect.objectContaining({ id: RED.id, hex: '#FF0000' }),
          ],
        }),
      );
      expect(mocks.autoplateJobRepository.updateWorking).toHaveBeenCalledWith(request.id, {
        jobId: 'job-1',
        stage: AUTOPLATE_STAGE.QUEUED,
      });
    });

    describe('the printers of the order', () => {
      async function submittedPrinters(profiles: HostedProfile[]) {
        const request = factory.printRequestDetail({ material: RED });
        stubWorking({ printRequestId: request.id, jobId: null });
        mocks.printRequestRepository.getById.mockResolvedValue(request);
        mocks.printMaterialsRepository.getAvailable.mockResolvedValue([RED]);
        mocks.autoplateRepository.uploadFile.mockResolvedValue({ id: '', name: '', bytes: 1 });
        mocks.autoplateRepository.submitJob.mockResolvedValue(remoteJob({ state: 'queued' }));
        mocks.printProfileRepository.getAll.mockResolvedValue(profiles);
        mocks.printProductRepository.getPrices.mockResolvedValue(
          new Map([[RED.productId, { sale: 4000, purchase: 1100 }]]),
        );

        await sut.advanceJobs();

        return mocks.autoplateRepository.submitJob.mock.calls[0][1].printers;
      }

      it('has the hosted presets, for the filaments of the job only', async () => {
        stubFarm(true);

        const printers = await submittedPrinters(PROFILES);

        expect(printers).toEqual([
          {
            name: 'P1S',
            machine: 'Bambu Lab P1S 0.4 nozzle',
            preset: '_local/orionfarm/Farm P1S Printer',
            machineSettings: expect.objectContaining({
              machine_start_gcode: 'G28',
              printer_agent: 'orion',
            }),
            profile: '0.20mm Standard @BBL X1C',
            profileSettings: expect.objectContaining({ brim_type: 'no_brim', time_cost: '0' }),
            filaments: [
              {
                id: RED.id,
                inherits: 'Bambu PLA Basic @BBL P1S',
                preset: '_local/orionfarm/Red P1S',
                settings: expect.objectContaining({
                  default_filament_colour: ['#FF0000'],
                  filament_cost: ['40'],
                }),
              },
            ],
          },
          {
            name: 'H2S',
            machine: 'Bambu Lab H2S 0.4 nozzle',
            preset: '_local/orionfarm/Farm H2S Printer',
            machineSettings: expect.objectContaining({ printer_agent: 'orion' }),
            filaments: [],
          },
        ]);
      });

      it('leaves out the values that Autoplate refuses', async () => {
        stubFarm(true);
        const settings = { printable_height: '240', brim_type: 'outer_only', wall_loops: '3' };

        const [printer] = (await submittedPrinters(
          PROFILES.map((profile) => ({ ...profile, settings })),
        ))!;

        expect(printer.machineSettings).not.toHaveProperty('printable_height');
        expect(printer.profileSettings).not.toHaveProperty('brim_type');
        expect(printer.profileSettings).toMatchObject({ wall_loops: '3' });
        expect(printer.filaments![0].settings).not.toHaveProperty('printable_height');
      });

      it.each([
        { name: 'the farm is off', enabled: false, profiles: PROFILES },
        { name: 'Orion hosts no machine', enabled: true, profiles: [P1S_PROCESS] },
      ])('are those of Autoplate when $name', async ({ enabled, profiles }) => {
        stubFarm(enabled);

        expect(await submittedPrinters(profiles)).toBeUndefined();
      });
    });

    it('saves the result and then tells staff on Discord', async () => {
      const { printRequestId } = stubWorking({ notifyStaff: true });
      mocks.autoplateRepository.getJob.mockResolvedValue(remoteJob());
      mocks.autoplateRepository.downloadFile.mockImplementation(async (_config, _path, key) => key);
      mocks.printRequestRepository.getById.mockResolvedValue(factory.printRequestDetail());
      mocks.discordRepository.notify.mockResolvedValue(undefined);

      await sut.advanceJobs();

      const summary = 'Look at the lid\nThe color is not in stock';
      const folder = `print_requests/${printRequestId}/autoplate`;
      expect(mocks.autoplateJobRepository.updateWorking).toHaveBeenCalledWith(printRequestId, {
        status: AUTOPLATE_STATUS.CHECK,
        summary,
        projects: [
          {
            name: 'P1S-2',
            fileKey: `${folder}/Lid _ box P1S-2.3mf`,
            plates: [
              {
                number: 1,
                pictureKey: `${folder}/P1S-1.png`,
                filament: 'PLA Basic · Red',
                colorHex: '#FF0000',
                partCount: 3,
              },
            ],
          },
        ],
      });
      await vi.waitFor(() =>
        expect(mocks.discordRepository.notify).toHaveBeenCalledWith(WEBHOOK_URL, {
          content: expect.any(String),
          embeds: [
            expect.objectContaining({
              fields: expect.arrayContaining([
                { name: 'Autoplate', value: `Check\n${summary}`, inline: false },
              ]),
            }),
          ],
        }),
      );
    });

    it('saves the stage one time while Autoplate works', async () => {
      const job = stubWorking({ stage: AUTOPLATE_STAGE.QUEUED });
      mocks.autoplateRepository.getJob.mockResolvedValue(
        remoteJob({ state: 'working', result: null }),
      );

      await sut.advanceJobs();
      stubWorking({ ...job, stage: AUTOPLATE_STAGE.PLATING });
      await sut.advanceJobs();

      expect(mocks.autoplateJobRepository.updateWorking).toHaveBeenCalledExactlyOnceWith(
        job.printRequestId,
        { stage: AUTOPLATE_STAGE.PLATING },
      );
    });

    it('tries again after a server error, until the time limit', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const job = stubWorking();
      mocks.autoplateRepository.getJob.mockRejectedValue(new HttpError(503, {}, new Headers()));

      await sut.advanceJobs();
      expect(mocks.autoplateJobRepository.updateWorking).not.toHaveBeenCalled();

      await sut.advanceJobs(DateTime.now().plus({ hours: 1 }));
      expect(mocks.autoplateJobRepository.updateWorking).toHaveBeenCalledWith(
        job.printRequestId,
        expect.objectContaining({ status: AUTOPLATE_STATUS.FAILED }),
      );
    });

    it.each([
      {
        name: 'a rejected order',
        answer: () =>
          Promise.reject(new HttpError(422, { detail: 'The file is empty' }, new Headers())),
        summary: 'The file is empty',
      },
      {
        name: 'a stopped job',
        answer: () => Promise.resolve(remoteJob({ state: 'stopped', result: null })),
        summary: 'The job was stopped in Autoplate.',
      },
    ])('fails at once after $name', async ({ answer, summary }) => {
      const job = stubWorking();
      mocks.autoplateRepository.getJob.mockImplementation(answer);

      await sut.advanceJobs();

      expect(mocks.autoplateJobRepository.updateWorking).toHaveBeenCalledWith(job.printRequestId, {
        status: AUTOPLATE_STATUS.FAILED,
        summary,
        projects: [],
      });
    });
  });

  describe('cancel', () => {
    it('stops the job in Autoplate and sends the message that waited for it', async () => {
      const job = factory.autoplateJob({ jobId: 'job-1', notifyStaff: true });
      mocks.autoplateJobRepository.getForRequest.mockResolvedValue(job);
      mocks.autoplateRepository.stopJob.mockResolvedValue(undefined);
      mocks.printRequestRepository.getById.mockResolvedValue(factory.printRequestDetail());
      mocks.discordRepository.notify.mockResolvedValue(undefined);

      await sut.cancel(job.printRequestId);

      expect(mocks.autoplateRepository.stopJob).toHaveBeenCalledWith(AUTOPLATE, 'job-1');
      await vi.waitFor(() => expect(mocks.discordRepository.notify).toHaveBeenCalledOnce());
    });

    it('stops a job that Autoplate accepts after the cancel', async () => {
      const request = factory.printRequestDetail();
      stubWorking({ printRequestId: request.id, jobId: null });
      mocks.printRequestRepository.getById.mockResolvedValue(request);
      mocks.printMaterialsRepository.getAvailable.mockResolvedValue([]);
      mocks.autoplateRepository.submitJob.mockResolvedValue(remoteJob());
      mocks.autoplateRepository.stopJob.mockResolvedValue(undefined);
      mocks.autoplateJobRepository.updateWorking.mockResolvedValue(false);

      await sut.advanceJobs();

      expect(mocks.autoplateRepository.stopJob).toHaveBeenCalledWith(AUTOPLATE, 'job-1');
    });
  });
});

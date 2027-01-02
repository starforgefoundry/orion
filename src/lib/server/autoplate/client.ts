/**
 * autoplate
 * (devel)
 * DO NOT MODIFY - This file has been generated using oazapfts.
 * See https://www.npmjs.com/package/oazapfts
 */
import * as Oazapfts from '@oazapfts/runtime';
import * as QS from '@oazapfts/runtime/query';
export const defaults: Oazapfts.Defaults<Oazapfts.CustomHeaders> = {
  headers: {},
  baseUrl: '/',
};
const oazapfts = Oazapfts.runtime(defaults);
export const servers = {};
export type Upload = {
  bytes: number;
  id: string;
  name: string;
};
export type Field = {
  /** Name of the JSON field or parameter, such as members[0].userId */
  field: string;
  message: string;
};
export type Problem = {
  /** Stable text for programs */
  code: string;
  /** Text for a person */
  detail?: string;
  /** Wrong fields of the input */
  errors?: Field[];
  requestId: string;
  status: number;
  title: string;
};
export type JobState = 'queued' | 'working' | 'finished' | 'stopped';
export type Verdict = 'ready' | 'check' | 'failed';
export type OrderFilament = {
  color: string;
  hex?: string;
  /** The client selects it, and the result uses it again */
  id: string;
  /** Name of the preset in OrcaSlicer */
  preset?: string;
  type: string;
  vendor?: string;
};
export type SenderKind = 'key' | 'user';
export type Sender = {
  kind: SenderKind;
  name: string;
};
export type JobSummary = {
  costUsd: number;
  createdAt: string;
  /** The filaments of the plates, or of the files when there is no result */
  filaments: OrderFilament[];
  files: number;
  finishedAt: string | null;
  id: string;
  name: string;
  /** The first plate, or empty */
  picture: string;
  printers: string[];
  seconds: number;
  sender: Sender;
  startedAt: string | null;
  state: JobState;
  status: Verdict | null;
  summary: string;
};
export type JobPage = {
  items: JobSummary[];
  next: string;
  /** Number of jobs on all pages */
  total: number;
};
export type SubmitFile = {
  /** ID of a filament of this job */
  filament: string;
  /** From the upload */
  id: string;
  quantity: number;
};
export type OrderPrinterFilament = {
  /** A filament of this job */
  id: string;
  /** The system preset in OrcaSlicer. Without it, autoplate selects one */
  inherits?: string;
  /** The filament preset that OrcaSlicer selects when it opens a project */
  preset?: string;
  /** Values of OrcaSlicer that replace the ones of the system preset */
  settings?: {
    [key: string]: unknown;
  };
};
export type OrderPrinter = {
  /** The filament presets of this printer. Without one, autoplate selects a system preset */
  filaments?: OrderPrinterFilament[];
  /** The system preset in OrcaSlicer, with its nozzle, such as Bambu Lab P1S 0.4 nozzle */
  machine: string;
  /** Values of OrcaSlicer that replace the ones of machine. Each value is a text or a list of texts */
  machineSettings?: {
    [key: string]: unknown;
  };
  /** The name in the result, different for each printer */
  name: string;
  /** The printer preset that OrcaSlicer selects when it opens a project. Without it, the system preset */
  preset?: string;
  /** The standard print profile. Without it, the profile that the vendor recommends */
  profile?: string;
  /** Values of OrcaSlicer that replace the ones of profile */
  profileSettings?: {
    [key: string]: unknown;
  };
};
export type SubmitJob = {
  /** The filaments that the job can use. Without it, autoplate uses the list in its settings */
  filaments?: OrderFilament[];
  files: SubmitFile[];
  /** Names and values for the 3MF metadata of each project. OrcaSlicer keeps them in the sliced file */
  metadata?: {
    [key: string]: string;
  };
  /** Without it, the job gets the name of its first file */
  name?: string;
  /** Text of the customer */
  notes?: string;
  /** The printers that the job can use, the preferred one first. Without it, autoplate uses the list in its settings */
  printers?: OrderPrinter[];
  /** Names that must not go to the model */
  redact?: string[];
};
export type OrderFile = {
  filament: string;
  id: string;
  name: string;
  quantity: number;
};
export type Flag = {
  code: string;
  text: string;
};
export type Part = {
  copies: number;
  filament: string;
  file: string;
  id: string;
  infill: number;
  layerHeight: number;
  name: string;
  printer: string;
  support: boolean;
  walls: number;
};
export type PlatePart = {
  copies: number;
  file: string;
  id: string;
};
export type Plate = {
  filament: string;
  /** 3D model of the plate (glTF binary) */
  model: string;
  number: number;
  parts: PlatePart[];
  picture: string;
};
export type Project = {
  plates: Plate[];
  printer: string;
  url: string;
};
export type Result = {
  flags: Flag[];
  parts: Part[];
  projects: Project[];
  /** ready: print it. check: a person must look at the summary. failed: there is no complete project */
  status: Verdict;
  summary: string;
};
export type Job = {
  costUsd: number;
  createdAt: string;
  filaments: OrderFilament[];
  files: OrderFile[];
  finishedAt: string | null;
  id: string;
  name: string;
  notes: string;
  result: Result | null;
  seconds: number;
  sender: Sender;
  startedAt: string | null;
  state: JobState;
};
export type JobLimits = {
  /** Days until autoplate deletes a finished job */
  keepDays: number;
  /** Time limit for each run of a job */
  minutes: number;
  /** Largest number of jobs that work at the same time */
  parallel: number;
  /** USD for each run of a job. 0 is no limit */
  spendLimit: number;
};
export type Queue = {
  /** Largest number of jobs that work at the same time */
  limit: number;
  queued: number;
  working: number;
};
export type Day = {
  checks: number;
  /** Such as 2026-12-28 */
  date: string;
  failures: number;
  ready: number;
  spendUsd: number;
};
export type Statistics = {
  checks: number;
  days: Day[];
  failures: number;
  /** Runs with a result */
  finished: number;
  medianSeconds: number;
  /** 95 of 100 runs are faster */
  slowestSeconds: number;
  spendUsd: number;
};
export function uploadFile(name: string, body: Blob, opts?: Oazapfts.RequestOpts) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 201;
          data: Upload;
        }
      | {
          status: number;
          data: Problem;
        }
    >(
      `/api/files${QS.query(
        QS.explode({
          name,
        }),
      )}`,
      oazapfts.json({
        ...opts,
        method: 'POST',
        body,
      }),
    ),
  );
}
export function getJobs(
  {
    state,
    status,
    search,
    limit,
    cursor,
  }: {
    state?: JobState[];
    status?: Verdict[];
    search?: string;
    limit?: number;
    cursor?: string;
  } = {},
  opts?: Oazapfts.RequestOpts,
) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 200;
          data: JobPage;
        }
      | {
          status: number;
          data: Problem;
        }
    >(
      `/api/jobs${QS.query(
        QS.explode({
          state,
          status,
          search,
          limit,
          cursor,
        }),
      )}`,
      {
        ...opts,
      },
    ),
  );
}
export function submitJob(submitJob: SubmitJob, opts?: Oazapfts.RequestOpts) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 202;
          data: Job;
        }
      | {
          status: number;
          data: Problem;
        }
    >(
      '/api/jobs',
      oazapfts.json({
        ...opts,
        method: 'POST',
        body: submitJob,
      }),
    ),
  );
}
export function deleteJob(id: string, opts?: Oazapfts.RequestOpts) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 204;
        }
      | {
          status: number;
          data: Problem;
        }
    >(`/api/jobs/${encodeURIComponent(id)}`, {
      ...opts,
      method: 'DELETE',
    }),
  );
}
export function getJob(id: string, opts?: Oazapfts.RequestOpts) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 200;
          data: Job;
        }
      | {
          status: number;
          data: Problem;
        }
    >(`/api/jobs/${encodeURIComponent(id)}`, {
      ...opts,
    }),
  );
}
export function getPlateModel(id: string, name: string, opts?: Oazapfts.RequestOpts) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 200;
          data: Blob;
        }
      | {
          status: number;
          data: Problem;
        }
    >(`/api/jobs/${encodeURIComponent(id)}/models/${encodeURIComponent(name)}`, {
      ...opts,
    }),
  );
}
export function getPlate(id: string, name: string, opts?: Oazapfts.RequestOpts) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 200;
          data: Blob;
        }
      | {
          status: number;
          data: Problem;
        }
    >(`/api/jobs/${encodeURIComponent(id)}/plates/${encodeURIComponent(name)}`, {
      ...opts,
    }),
  );
}
export function getProject(id: string, name: string, opts?: Oazapfts.RequestOpts) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 200;
          data: Blob;
        }
      | {
          status: number;
          data: Problem;
        }
    >(`/api/jobs/${encodeURIComponent(id)}/projects/${encodeURIComponent(name)}`, {
      ...opts,
    }),
  );
}
export function runJobAgain(id: string, opts?: Oazapfts.RequestOpts) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 202;
          data: Job;
        }
      | {
          status: number;
          data: Problem;
        }
    >(`/api/jobs/${encodeURIComponent(id)}/run`, {
      ...opts,
      method: 'POST',
    }),
  );
}
export function stopJob(id: string, opts?: Oazapfts.RequestOpts) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 200;
          data: Job;
        }
      | {
          status: number;
          data: Problem;
        }
    >(`/api/jobs/${encodeURIComponent(id)}/stop`, {
      ...opts,
      method: 'POST',
    }),
  );
}
export function getLimits(opts?: Oazapfts.RequestOpts) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 200;
          data: JobLimits;
        }
      | {
          status: number;
          data: Problem;
        }
    >('/api/limits', {
      ...opts,
    }),
  );
}
export function changeLimits(jobLimits: JobLimits, opts?: Oazapfts.RequestOpts) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 200;
          data: JobLimits;
        }
      | {
          status: number;
          data: Problem;
        }
    >(
      '/api/limits',
      oazapfts.json({
        ...opts,
        method: 'PUT',
        body: jobLimits,
      }),
    ),
  );
}
export function getQueue(opts?: Oazapfts.RequestOpts) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 200;
          data: Queue;
        }
      | {
          status: number;
          data: Problem;
        }
    >('/api/queue', {
      ...opts,
    }),
  );
}
export function getStatistics(
  {
    days,
    timeZone,
  }: {
    days?: number;
    timeZone?: string;
  } = {},
  opts?: Oazapfts.RequestOpts,
) {
  return oazapfts.ok(
    oazapfts.fetchJson<
      | {
          status: 200;
          data: Statistics;
        }
      | {
          status: number;
          data: Problem;
        }
    >(
      `/api/statistics${QS.query(
        QS.explode({
          days,
          timeZone,
        }),
      )}`,
      {
        ...opts,
      },
    ),
  );
}

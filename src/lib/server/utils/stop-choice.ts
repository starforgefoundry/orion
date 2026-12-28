import { ConflictError } from '$lib/errors';
import type { StopChoice } from '$lib/server/db/schema';
import { FarmRefusedError } from '$lib/server/repositories/farm.repository';
import type { ServiceRepositories } from '$lib/server/services/base.service';
import type { JobRecord } from '$lib/server/utils/print-jobs';

/** Stores what follows a stop. Commit it before the stop command, so a fast end finds it. */
export async function storeStopChoice(
  repos: ServiceRepositories,
  job: JobRecord,
  choice: StopChoice,
) {
  if (job.outcome !== null || !job.printId) throw new ConflictError('This plate does not print');
  return { job, stopId: await repos.printPlateRepository.addStop(job.id, choice) };
}

/**
 * Sends a stop command after its choice. A refusal means that nothing went to the printer, so this
 * choice goes away. After a timeout the printer can still stop, so the choice stays.
 */
export async function sendStop<T>(
  repos: ServiceRepositories,
  stopId: number,
  send: () => Promise<T>,
) {
  try {
    return await send();
  } catch (error) {
    if (error instanceof FarmRefusedError) await repos.printPlateRepository.deleteStop(stopId);
    throw error;
  }
}

import { command, query } from '$app/server';
import {
  closureConflictsQueryDto,
  hoursExceptionIdDto,
  saveHoursExceptionDto,
  weeklyHoursDto,
} from '$lib/remotes/dtos/hours.dto';
import { exposeUserErrors, staffOnly, verifyAuth } from '$lib/server/remote-utils';
import { hoursService } from '$lib/server/services/hours.service';

// ── Public ──

/** The regular hours and upcoming exceptions, which public pages use to show closed days. */
export const getSpaceHours = query(
  exposeUserErrors(async () => {
    const [weekly, exceptions] = await Promise.all([
      hoursService.getWeeklyHours(),
      hoursService.getUpcomingExceptions(),
    ]);
    return { weekly, exceptions };
  }),
);

// ── Staff ──

export const getSquareHoursSync = query(staffOnly(() => hoursService.getSquareSyncStatus()));

export const getNeedsAttention = query(staffOnly(() => hoursService.getNeedsAttention()));

export const getClosureConflicts = query(
  closureConflictsQueryDto,
  staffOnly((dto) => hoursService.getConflicts(dto)),
);

async function refreshHours() {
  await Promise.all([
    getSpaceHours().refresh(),
    getNeedsAttention().refresh(),
    getSquareHoursSync().refresh(),
  ]);
}

export const setWeeklyHours = command(
  weeklyHoursDto,
  staffOnly(async (dto) => {
    const result = await hoursService.setWeeklyHours(dto);
    await refreshHours();
    return result;
  }),
);

export const saveHoursException = command(
  saveHoursExceptionDto,
  staffOnly(async ({ exception, cancelShifts }) => {
    const user = verifyAuth();
    const result = await hoursService.saveException(exception, cancelShifts, user.email);
    await refreshHours();
    return result;
  }),
);

export const deleteHoursException = command(
  hoursExceptionIdDto,
  staffOnly(async ({ id }) => {
    const result = await hoursService.deleteException(id);
    await refreshHours();
    return result;
  }),
);

export const syncHoursToSquare = command(
  staffOnly(async () => {
    const result = await hoursService.syncSquare();
    await getSquareHoursSync().refresh();
    return result;
  }),
);

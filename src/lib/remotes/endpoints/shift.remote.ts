import { command, query } from '$app/server';
import {
  removeShiftDto,
  saveShiftDto,
  semesterDto,
  shiftWeekDto,
  staffColorDto,
} from '$lib/remotes/dtos/shift.dto';
import { staffOnly, verifyAuth } from '$lib/server/remote-utils';
import { classService } from '$lib/server/services/class.service';
import { hoursService } from '$lib/server/services/hours.service';
import { runInBackground } from '$lib/server/utils/background';
import { shiftService } from '$lib/server/services/shift.service';

export const getShiftStaff = query(staffOnly(() => shiftService.getStaff()));

export const getShiftSchedule = query(
  shiftWeekDto,
  staffOnly(({ startDate, endDate }) => shiftService.getSchedule(startDate, endDate)),
);

export const saveShift = command(
  saveShiftDto,
  staffOnly(async (dto) => {
    await shiftService.saveShift(dto);
  }),
);

export const removeShift = command(
  removeShiftDto,
  staffOnly(async (dto) => {
    await shiftService.removeShift(dto);
  }),
);

export const saveSemester = command(
  semesterDto,
  staffOnly((dto) => shiftService.saveSemester(dto)),
);

/** "Add to Google Calendar" links. Each is null when Google Calendar is not set up. */
export const getCalendarLinks = query(
  staffOnly(async () => {
    const user = verifyAuth();
    const [mine, staff, hours] = await Promise.all([
      classService.getCalendarLinkFor(user.email),
      shiftService.getStaffScheduleLink(),
      hoursService.getHoursCalendarLink(),
    ]);
    if (mine) {
      runInBackground(
        shiftService.backfillPersonalCalendar(user.email),
        'put shifts on a personal calendar',
      );
    }
    return { mine, staff, hours };
  }),
);

export const setStaffColor = command(
  staffColorDto,
  staffOnly(async ({ email, color }) => {
    await shiftService.setStaffColor(email, color);
    await getShiftStaff().refresh();
  }),
);

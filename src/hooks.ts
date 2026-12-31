import { SPACE_ZONE } from '$lib/utils/space';
import type { Transport } from '@sveltejs/kit';
import { DateTime } from 'luxon';

export const transport: Transport = {
  DateTime: {
    encode: (value) => value instanceof DateTime && value.toISO(),
    decode: (value) => DateTime.fromISO(value, { zone: SPACE_ZONE }),
  },
};

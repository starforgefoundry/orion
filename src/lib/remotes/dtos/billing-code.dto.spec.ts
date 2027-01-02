import * as v from 'valibot';
import { expect, it } from 'vitest';
import { updateBillingCodeDto } from './billing-code.dto';

it('ignores a new name of a group code, because requests store the name', () => {
  const update = { id: 'code-1', code: 'ACME-2027', description: 'Rover team' };

  expect(v.parse(updateBillingCodeDto, update)).toEqual({
    id: 'code-1',
    description: 'Rover team',
  });
});

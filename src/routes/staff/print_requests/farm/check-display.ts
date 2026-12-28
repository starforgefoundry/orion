import type { PrinterView } from '$lib/remotes/dtos/print-farm.dto';

type Check = PrinterView['checks'][number];
export type CheckAnswer = Check['answers'][number];

export const CHECK_DISPLAY: Record<
  Check['reason'],
  { question: string; answers: { value: CheckAnswer; label: string }[] }
> = {
  print_unknown: {
    question: 'Did it finish?',
    answers: [
      { value: 'printed', label: 'Printed' },
      { value: 'failed', label: 'Failed' },
      { value: 'stopped', label: 'Stopped' },
    ],
  },
  start_unknown: {
    question: 'Did it start?',
    answers: [
      { value: 'did_not_start', label: 'Did not start' },
      { value: 'printed', label: 'Printed' },
      { value: 'failed', label: 'Failed' },
    ],
  },
  print_found: {
    question: 'Keep this print?',
    answers: [
      { value: 'stop', label: 'Stop it' },
      { value: 'keep', label: 'Let it print' },
    ],
  },
  start_up: { question: 'First connection', answers: [{ value: 'checked', label: 'Checked' }] },
};

const REPRINT = 'Reprint · #1';

/** What Orion does with the plate after an answer. */
export const ANSWER_RESULT: Partial<Record<CheckAnswer, string>> = {
  printed: 'Done',
  failed: REPRINT,
  did_not_start: '#1 in queue',
};

/** Answers for a print that did not finish, where staff can correct the grams. */
export const PARTIAL_ANSWERS: CheckAnswer[] = ['failed', 'stopped'];

import { describe, expect, it } from 'vitest';
import {
  BYTES_PER_MB,
  MAX_PRINT_REQUEST_FILES,
  PRINT_SUBMISSION_PROBLEM,
  numberedFileName,
  parseFileExtensions,
  printSubmissionProblem,
} from './print-request';

const OPEN = { isOpen: true, maxUploadMB: 1, allowedFileTypes: '.stl, .3MF' };

function upload(filename: string, size = 1) {
  return { filename, file: { size } };
}

describe('parseFileExtensions', () => {
  it('normalizes a comma separated list', () => {
    expect(parseFileExtensions(' .STL, 3mf ,, .step')).toEqual(['stl', '3mf', 'step']);
  });
});

describe('numberedFileName', () => {
  it('numbers the file before its extension', () => {
    expect(numberedFileName('arm.stl', 2)).toBe('arm_2.stl');
    expect(numberedFileName('plate.3MF', 3)).toBe('plate_3.3MF');
  });

  it('appends the number when there is no extension', () => {
    expect(numberedFileName('arm', 1)).toBe('arm_1');
  });

  it('keeps a leading-dot name recognized as a model', () => {
    expect(numberedFileName('.stl', 2)).toBe('_2.stl');
  });
});

describe('printSubmissionProblem', () => {
  it('accepts allowed files within the size limit', () => {
    expect(printSubmissionProblem(OPEN, [upload('arm.STL'), upload('base.3mf')])).toBeUndefined();
  });

  it('rejects submissions while the form is closed', () => {
    expect(printSubmissionProblem({ ...OPEN, isOpen: false }, [upload('arm.stl')])).toBe(
      PRINT_SUBMISSION_PROBLEM.CLOSED,
    );
  });

  it('requires at least one file', () => {
    expect(printSubmissionProblem(OPEN, [])).toBe(PRINT_SUBMISSION_PROBLEM.NO_FILES);
  });

  it('caps the number of files', () => {
    const files = Array.from({ length: MAX_PRINT_REQUEST_FILES + 1 }, () => upload('a.stl'));
    expect(printSubmissionProblem(OPEN, files)).toBe(PRINT_SUBMISSION_PROBLEM.TOO_MANY_FILES);
  });

  it('rejects files over the total size limit', () => {
    expect(printSubmissionProblem(OPEN, [upload('a.stl', BYTES_PER_MB), upload('b.stl', 1)])).toBe(
      PRINT_SUBMISSION_PROBLEM.TOO_LARGE,
    );
  });

  it('rejects files that share a name, ignoring case', () => {
    expect(printSubmissionProblem(OPEN, [upload('arm.stl'), upload('ARM.STL')])).toBe(
      PRINT_SUBMISSION_PROBLEM.DUPLICATE_NAME,
    );
  });

  it.each(['payload.exe', 'stl', 'arm.stl.html'])('rejects disallowed file %s', (filename) => {
    expect(printSubmissionProblem(OPEN, [upload(filename)])).toBe(
      PRINT_SUBMISSION_PROBLEM.FILE_TYPE,
    );
  });
});

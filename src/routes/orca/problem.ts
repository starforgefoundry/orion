import type { components } from '$lib/server/farm/plugin-api';

type PluginErrorCode = 'unavailable' | 'blocked' | 'canceled' | 'failed';

export interface Problem {
  type: components['schemas']['ErrorCode'] | PluginErrorCode;
  title: string;
  detail?: string;
}

export class ProblemError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.detail ?? problem.title);
  }
}

const TITLES: Partial<Record<Problem['type'], string>> = {
  unavailable: 'Orion does not answer',
  farm_off: 'The farm is off in Orion',
  quote_version_changed: 'The price changed',
  request_closed: 'The request is closed',
  not_staff: 'This account is not a staff account',
  access_denied: 'Sign-in denied',
  expired_token: 'The code expired',
};

export function problemText({ type, detail, title }: Problem): string {
  return TITLES[type] ?? detail ?? title;
}

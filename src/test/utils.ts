import type { Database, Transaction } from '$lib/server/db';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import type { HoursRepository } from '$lib/server/repositories/hours.repository';
import type { SettingsMap, SettingsRepository } from '$lib/server/repositories/settings.repository';
import {
  REPOSITORIES,
  type BaseService,
  type ServiceRepositories,
} from '$lib/server/services/base.service';
import { vi, type Mocked } from 'vitest';

type Constructor<T> = abstract new (...args: never[]) => T;

export type ServiceMocks = { [K in keyof ServiceRepositories]: Mocked<ServiceRepositories[K]> };

function methodNames(Dependency: Constructor<unknown>) {
  const names = new Set<string>();
  for (
    let prototype = Dependency.prototype;
    prototype && prototype !== BaseRepository.prototype && prototype !== Object.prototype;
    prototype = Object.getPrototypeOf(prototype)
  ) {
    for (const name of Object.getOwnPropertyNames(prototype)) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
      if (name !== 'constructor' && typeof descriptor?.value === 'function') {
        names.add(name);
      }
    }
  }
  return names;
}

function unimplemented(label: string) {
  return vi.fn(() => {
    throw new Error(`${label} was called without a mock implementation`);
  });
}

/**
 * Mocks every method of a class. With `strict` (the default) a method throws until the test
 * gives it an implementation, so an unexpected call fails instead of returning undefined.
 */
export function automock<T>(Dependency: Constructor<T>, { strict = true } = {}): Mocked<T> {
  const mock: Record<string, unknown> = {};
  for (const name of methodNames(Dependency)) {
    mock[name] = strict ? unimplemented(`${Dependency.name}.${name}`) : vi.fn();
  }
  return mock as Mocked<T>;
}

export function newServiceMocks(): ServiceMocks {
  const entries = Object.entries(REPOSITORIES).map(([key, Repository]) => [
    key,
    automock(Repository as Constructor<unknown>),
  ]);
  return Object.fromEntries(entries) as ServiceMocks;
}

/** Many services check for holidays first. Tests run on regular days unless they say otherwise. */
export function stubNoHolidays(hoursRepository: Mocked<HoursRepository>) {
  hoursRepository.getAreaClosure.mockResolvedValue(undefined);
  hoursRepository.getExceptionsInRange.mockResolvedValue([]);
  hoursRepository.getExceptionsFrom.mockResolvedValue([]);
}

/** Print requests have no plates, and materials go to Bambuddy, unless a test says otherwise. */
export function stubNoFarm(mocks: ServiceMocks) {
  mocks.transactionRepository.run.mockImplementation((work) => work({} as Transaction));
  mocks.printPlateRepository.getByRequests.mockResolvedValue([]);
  mocks.farmJobRepository.getByIds.mockResolvedValue([]);
  mocks.printRequestRepository.lock.mockResolvedValue(undefined as never);
  mocks.printRequestRepository.getIdByPayment.mockResolvedValue(undefined as never);
}

export function newTestService<T extends BaseService>(
  Service: new (repositories: Partial<ServiceRepositories>) => T,
) {
  const mocks = newServiceMocks();
  stubNoHolidays(mocks.hoursRepository);
  stubNoFarm(mocks);
  const sut = new Service(mocks as unknown as ServiceRepositories);
  return { sut, mocks };
}

/** The real repositories on a test database. Calls to other services need a mock in `overrides`. */
export function databaseRepositories(
  db: Database,
  overrides: Partial<ServiceMocks> = {},
): ServiceRepositories {
  const entries = Object.entries(REPOSITORIES).map(([key, Repository]) => [
    key,
    overrides[key as keyof ServiceMocks] ??
      new (Repository as new (db: Database) => BaseRepository)(db),
  ]);
  return Object.fromEntries(entries) as ServiceRepositories;
}

export function stubSettings(
  settingsRepository: Mocked<SettingsRepository>,
  settings: Partial<SettingsMap>,
) {
  settingsRepository.getSetting.mockImplementation(async <K extends keyof SettingsMap>(key: K) => {
    const setting = settings[key];
    if (!setting) {
      throw new Error(`Setting "${key}" was read without a stub`);
    }
    return setting as SettingsMap[K];
  });
}

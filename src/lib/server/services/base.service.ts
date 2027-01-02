import type { Transaction } from '$lib/server/db';
import { AutoplateRepository } from '$lib/server/repositories/autoplate.repository';
import { AutoplateJobRepository } from '$lib/server/repositories/autoplate-job.repository';
import { BambuddyRepository } from '$lib/server/repositories/bambuddy.repository';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { BillingCodeRepository } from '$lib/server/repositories/billing-code.repository';
import { CarBayRepository } from '$lib/server/repositories/car-bay.repository';
import { ClassRepository } from '$lib/server/repositories/class.repository';
import { DayPassRepository } from '$lib/server/repositories/day-pass.repository';
import { DiscordRepository } from '$lib/server/repositories/discord.repository';
import { EmailTemplateRepository } from '$lib/server/repositories/email-template.repository';
import { FarmRepository } from '$lib/server/repositories/farm.repository';
import { FarmJobRepository } from '$lib/server/repositories/farm-job.repository';
import { FarmOutboxRepository } from '$lib/server/repositories/farm-outbox.repository';
import { FilamentLedgerRepository } from '$lib/server/repositories/filament-ledger.repository';
import { GoogleCalendarRepository } from '$lib/server/repositories/google-calendar.repository';
import { HoursRepository } from '$lib/server/repositories/hours.repository';
import { InventoryRepository } from '$lib/server/repositories/inventory.repository';
import { MemberRepository } from '$lib/server/repositories/member.repository';
import { MemberEmailRepository } from '$lib/server/repositories/member-email.repository';
import { MemberSubscriptionRepository } from '$lib/server/repositories/member-subscription.repository';
import { OrganizationRepository } from '$lib/server/repositories/organization.repository';
import { OrganizationMemberRepository } from '$lib/server/repositories/organization-member.repository';
import { PassRepository } from '$lib/server/repositories/pass.repository';
import { PaymentRepository } from '$lib/server/repositories/payment.repository';
import { PluginAuthRepository } from '$lib/server/repositories/plugin-auth.repository';
import { PrintBudgetRepository } from '$lib/server/repositories/print-budget.repository';
import { PrintFilesRepository } from '$lib/server/repositories/print-files.repository';
import { PrintMaterialsRepository } from '$lib/server/repositories/print-materials.repository';
import { PrintPlateRepository } from '$lib/server/repositories/print-plate.repository';
import { PrintPlateFileRepository } from '$lib/server/repositories/print-plate-file.repository';
import { PrintProductRepository } from '$lib/server/repositories/print-product.repository';
import { PrintProfileRepository } from '$lib/server/repositories/print-profile.repository';
import { PrintRequestRepository } from '$lib/server/repositories/print-request.repository';
import { PrintRequestCommentRepository } from '$lib/server/repositories/print-request-comment.repository';
import { ResendRepository } from '$lib/server/repositories/resend.repository';
import { ServiceRepository } from '$lib/server/repositories/service.repository';
import { SettingsRepository } from '$lib/server/repositories/settings.repository';
import { ShiftRepository } from '$lib/server/repositories/shift.repository';
import { SquareRepository } from '$lib/server/repositories/square.repository';
import { TransactionRepository } from '$lib/server/repositories/transaction.repository';
import { UserRepository } from '$lib/server/repositories/user.repository';
import { VisitRepository } from '$lib/server/repositories/visit.repository';
import { WaiverRepository } from '$lib/server/repositories/waiver.repository';

export const REPOSITORIES = {
  autoplateJobRepository: AutoplateJobRepository,
  autoplateRepository: AutoplateRepository,
  bambuddyRepository: BambuddyRepository,
  billingCodeRepository: BillingCodeRepository,
  carBayRepository: CarBayRepository,
  classRepository: ClassRepository,
  dayPassRepository: DayPassRepository,
  discordRepository: DiscordRepository,
  emailTemplateRepository: EmailTemplateRepository,
  farmJobRepository: FarmJobRepository,
  farmOutboxRepository: FarmOutboxRepository,
  farmRepository: FarmRepository,
  filamentLedgerRepository: FilamentLedgerRepository,
  googleCalendarRepository: GoogleCalendarRepository,
  hoursRepository: HoursRepository,
  inventoryRepository: InventoryRepository,
  memberEmailRepository: MemberEmailRepository,
  memberRepository: MemberRepository,
  memberSubscriptionRepository: MemberSubscriptionRepository,
  organizationMemberRepository: OrganizationMemberRepository,
  organizationRepository: OrganizationRepository,
  passRepository: PassRepository,
  paymentRepository: PaymentRepository,
  pluginAuthRepository: PluginAuthRepository,
  printBudgetRepository: PrintBudgetRepository,
  printFilesRepository: PrintFilesRepository,
  printMaterialsRepository: PrintMaterialsRepository,
  printPlateFileRepository: PrintPlateFileRepository,
  printPlateRepository: PrintPlateRepository,
  printProductRepository: PrintProductRepository,
  printProfileRepository: PrintProfileRepository,
  printRequestCommentRepository: PrintRequestCommentRepository,
  printRequestRepository: PrintRequestRepository,
  resendRepository: ResendRepository,
  serviceRepository: ServiceRepository,
  settingsRepository: SettingsRepository,
  shiftRepository: ShiftRepository,
  squareRepository: SquareRepository,
  transactionRepository: TransactionRepository,
  userRepository: UserRepository,
  visitRepository: VisitRepository,
  waiverRepository: WaiverRepository,
};

type Registry = typeof REPOSITORIES;
export type ServiceRepositories = { [K in keyof Registry]: InstanceType<Registry[K]> };
type RepositoryKey = keyof ServiceRepositories;

function buildRepositories(overrides: Partial<ServiceRepositories>) {
  const entries = (Object.keys(REPOSITORIES) as RepositoryKey[]).map((key) => {
    const Repository = REPOSITORIES[key] as new () => ServiceRepositories[RepositoryKey];
    return [key, overrides[key] ?? new Repository()];
  });
  return Object.fromEntries(entries) as ServiceRepositories;
}

/** The same repositories, inside one transaction. Test doubles stay as they are. */
function bindRepositories(repositories: ServiceRepositories, tx: Transaction) {
  const entries = (Object.keys(REPOSITORIES) as RepositoryKey[]).map((key) => {
    const repository = repositories[key];
    const Repository = REPOSITORIES[key] as new (db: Transaction) => typeof repository;
    return [key, repository instanceof BaseRepository ? new Repository(tx) : repository];
  });
  return Object.fromEntries(entries) as ServiceRepositories;
}

/** Runs `work` in one transaction. Do not call Square, email or a printer in it. */
export async function inTransaction<T>(
  repositories: ServiceRepositories,
  work: (repositories: ServiceRepositories) => Promise<T>,
) {
  return await repositories.transactionRepository.run((tx) =>
    work(bindRepositories(repositories, tx)),
  );
}

// The registry above declares one field per repository on every service.
// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging, @typescript-eslint/no-empty-object-type
export interface BaseService extends ServiceRepositories {}

// eslint-disable-next-line @typescript-eslint/no-unsafe-declaration-merging
export class BaseService {
  constructor(repositories: Partial<ServiceRepositories> = {}) {
    Object.assign(this, buildRepositories(repositories));
  }

  protected async inTransaction<T>(work: (repositories: ServiceRepositories) => Promise<T>) {
    return await inTransaction(this, work);
  }
}

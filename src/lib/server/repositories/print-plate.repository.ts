import { schema, type PrintJob, type StopChoice } from '$lib/server/db/schema';
import { BaseRepository } from '$lib/server/repositories/base.repository';
import { isGroupCode } from '$lib/server/repositories/billing-code.repository';
import type { JobRecord, PlateRecord } from '$lib/server/utils/print-jobs';
import { AFTER_STOP, JOB_OUTCOME, type JobOutcome } from '$lib/utils/print-farm';
import { CLOSED_STATUSES } from '$lib/utils/print-request';
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  lt,
  notExists,
  notInArray,
  or,
  sql,
  type InferInsertModel,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { DateTime } from 'luxon';

export type NewPlate = InferInsertModel<typeof schema.printPlate>;
export type NewPlateFilament = InferInsertModel<typeof schema.printPlateFilament>;
export type NewJob = InferInsertModel<typeof schema.printJob>;

const isOpenRequest = notInArray(schema.printRequest.status, CLOSED_STATUSES);

type StoredPlate = Omit<PlateRecord, 'jobs'> & { jobs: Omit<JobRecord, 'farm'>[] };

/** The plates of requests and personal prints, with their jobs. */
export class PrintPlateRepository extends BaseRepository {
  /** The lock of a personal print. The lock of its request orders the changes of each other plate. */
  async lock(id: string) {
    await this.db
      .select({ id: schema.printPlate.id })
      .from(schema.printPlate)
      .where(eq(schema.printPlate.id, id))
      .for('update');
  }

  async getJob(id: string) {
    const [job] = await this.db.select().from(schema.printJob).where(eq(schema.printJob.id, id));
    return job;
  }

  async getJobByPrint(printId: string) {
    const [job] = await this.db
      .select()
      .from(schema.printJob)
      .where(eq(schema.printJob.printId, printId));
    return job;
  }

  async getByIds(ids: string[]) {
    return ids.length === 0 ? [] : await this.load(inArray(schema.printPlate.id, ids));
  }

  async getByJobs(jobIds: string[]) {
    if (jobIds.length === 0) return [];
    const rows = await this.db
      .selectDistinct({ id: schema.printJob.plateId })
      .from(schema.printJob)
      .where(inArray(schema.printJob.id, jobIds));
    return await this.getByIds(rows.map((row) => row.id));
  }

  async getByRequests(requestIds: string[]) {
    if (requestIds.length === 0) return [];
    return await this.load(inArray(schema.printPlate.printRequestId, requestIds));
  }

  async getBySubmission(submissionId: string) {
    return await this.load(eq(schema.printPlate.submissionId, submissionId));
  }

  async getByOwner(email?: string) {
    return await this.load(
      email ? eq(schema.printPlate.ownerEmail, email) : isNotNull(schema.printPlate.ownerEmail),
    );
  }

  /** The plates that have a job with no end, or a failed job that waits for a person. */
  async getOpen() {
    const next = alias(schema.printJob, 'next');
    const lastChoice = this.db
      .select({ afterStop: schema.printJobStop.afterStop })
      .from(schema.printJobStop)
      .where(eq(schema.printJobStop.jobId, schema.printJob.id))
      .orderBy(desc(schema.printJobStop.id))
      .limit(1);
    const rows = await this.db
      .selectDistinct({ id: schema.printJob.plateId })
      .from(schema.printJob)
      .leftJoin(schema.printPlate, eq(schema.printJob.plateId, schema.printPlate.id))
      .leftJoin(schema.printRequest, eq(schema.printPlate.printRequestId, schema.printRequest.id))
      .where(
        or(
          isNull(schema.printJob.outcome),
          and(
            inArray(schema.printJob.outcome, [JOB_OUTCOME.FAILED, JOB_OUTCOME.STOPPED]),
            sql`${lastChoice} is distinct from ${AFTER_STOP.CANCEL}`,
            or(isNull(schema.printRequest.id), isOpenRequest),
            notExists(
              this.db.select().from(next).where(eq(next.reprintOfJobId, schema.printJob.id)),
            ),
          ),
        ),
      );
    return await this.getByIds(rows.map((row) => row.id));
  }

  /** The newest jobs that have an end. */
  async getEnded({
    before,
    printerId,
    limit,
  }: {
    before?: DateTime;
    printerId?: string;
    limit: number;
  }) {
    return await this.db
      .select()
      .from(schema.printJob)
      .where(
        and(
          isNotNull(schema.printJob.endedDate),
          before && lt(schema.printJob.endedDate, before),
          printerId ? eq(schema.printJob.printerId, printerId) : undefined,
        ),
      )
      .orderBy(desc(schema.printJob.endedDate))
      .limit(limit);
  }

  async getOfOpenRequests() {
    return await this.load(isOpenRequest);
  }

  private async load(where: SQL): Promise<StoredPlate[]> {
    const rows = await this.db
      .select({
        plate: schema.printPlate,
        file: schema.printPlateFile,
        request: schema.printRequest,
        payment: schema.payment,
        organizationId: schema.billingCode.organizationId,
      })
      .from(schema.printPlate)
      .innerJoin(schema.printPlateFile, eq(schema.printPlate.plateFileId, schema.printPlateFile.id))
      .leftJoin(schema.printRequest, eq(schema.printPlate.printRequestId, schema.printRequest.id))
      .leftJoin(schema.payment, eq(schema.printRequest.paymentId, schema.payment.id))
      .leftJoin(schema.billingCode, isGroupCode(schema.printRequest.billingCode))
      .where(where)
      .orderBy(
        asc(schema.printPlate.createdDate),
        asc(schema.printPlate.submissionId),
        asc(schema.printPlate.plateIndex),
      );
    if (rows.length === 0) return [];

    const plateIds = rows.map(({ plate }) => plate.id);
    const [filaments, jobs, uses, stops] = await Promise.all([
      this.db
        .select({ ...getTableColumns(schema.printPlateFilament), material: schema.printMaterial })
        .from(schema.printPlateFilament)
        .innerJoin(
          schema.printMaterial,
          eq(schema.printPlateFilament.materialId, schema.printMaterial.id),
        )
        .where(inArray(schema.printPlateFilament.plateId, plateIds))
        .orderBy(asc(schema.printPlateFilament.filamentIndex)),
      this.db
        .select()
        .from(schema.printJob)
        .where(inArray(schema.printJob.plateId, plateIds))
        .orderBy(asc(schema.printJob.createdDate), asc(schema.printJob.copyNumber)),
      this.db
        .select(getTableColumns(schema.printJobUse))
        .from(schema.printJobUse)
        .innerJoin(schema.printJob, eq(schema.printJobUse.jobId, schema.printJob.id))
        .where(inArray(schema.printJob.plateId, plateIds))
        .orderBy(asc(schema.printJobUse.filamentIndex)),
      this.db
        .select(getTableColumns(schema.printJobStop))
        .from(schema.printJobStop)
        .innerJoin(schema.printJob, eq(schema.printJobStop.jobId, schema.printJob.id))
        .where(inArray(schema.printJob.plateId, plateIds))
        .orderBy(asc(schema.printJobStop.id)),
    ]);

    const filamentsOf = Map.groupBy(filaments, (row) => row.plateId);
    const jobsOf = Map.groupBy(jobs, (row) => row.plateId);
    const usesOf = Map.groupBy(uses, (row) => row.jobId);
    const lastStopOf = new Map(stops.map((row) => [row.jobId, row]));
    return rows.map(({ plate, file, request, payment, organizationId }) => ({
      plate,
      file,
      request: request && { ...request, payment, organizationId },
      filaments: filamentsOf.get(plate.id) ?? [],
      jobs: (jobsOf.get(plate.id) ?? []).map((job) => ({
        ...job,
        stopReason: lastStopOf.get(job.id)?.stopReason ?? null,
        afterStop: lastStopOf.get(job.id)?.afterStop ?? null,
        use: usesOf.get(job.id) ?? [],
      })),
    }));
  }

  async create(plates: NewPlate[], filaments: NewPlateFilament[], jobs: NewJob[]) {
    await this.db.insert(schema.printPlate).values(plates);
    await this.db.insert(schema.printPlateFilament).values(filaments);
    await this.db.insert(schema.printJob).values(jobs);
  }

  /** Returns undefined when the job already has a next job. */
  async createNextJob(job: NewJob) {
    const [created] = await this.db
      .insert(schema.printJob)
      .values(job)
      .onConflictDoNothing({ target: schema.printJob.reprintOfJobId })
      .returning();
    return created as PrintJob | undefined;
  }

  async updateJob(id: string, updates: Partial<NewJob>) {
    await this.db.update(schema.printJob).set(updates).where(eq(schema.printJob.id, id));
  }

  /** Changes the outcome only when it is still one of `from`. `null` is a job with no end. */
  async moveOutcome(id: string, from: (JobOutcome | null)[], updates: Partial<NewJob>) {
    const known = from.filter((outcome) => outcome !== null);
    const [job] = await this.db
      .update(schema.printJob)
      .set(updates)
      .where(
        and(
          eq(schema.printJob.id, id),
          or(
            known.length > 0 ? inArray(schema.printJob.outcome, known) : undefined,
            from.includes(null) ? isNull(schema.printJob.outcome) : undefined,
          ),
        ),
      )
      .returning();
    return job as PrintJob | undefined;
  }

  /** Returns the id of this choice. */
  async addStop(jobId: string, choice: StopChoice) {
    const [stop] = await this.db
      .insert(schema.printJobStop)
      .values({ jobId, ...choice })
      .returning({ id: schema.printJobStop.id });
    return stop.id;
  }

  /** Keeps the choice of a job that ended, because the end used it. */
  async deleteStop(id: number) {
    const openJobs = this.db
      .select({ id: schema.printJob.id })
      .from(schema.printJob)
      .where(isNull(schema.printJob.outcome));
    await this.db
      .delete(schema.printJobStop)
      .where(and(eq(schema.printJobStop.id, id), inArray(schema.printJobStop.jobId, openJobs)));
  }

  async addUse(use: InferInsertModel<typeof schema.printJobUse>[]) {
    if (use.length > 0) await this.db.insert(schema.printJobUse).values(use);
  }

  async setUse(use: InferInsertModel<typeof schema.printJobUse>) {
    await this.db
      .insert(schema.printJobUse)
      .values(use)
      .onConflictDoUpdate({
        target: [
          schema.printJobUse.jobId,
          schema.printJobUse.printId,
          schema.printJobUse.filamentIndex,
        ],
        set: { milligrams: use.milligrams, source: use.source },
      });
  }
}

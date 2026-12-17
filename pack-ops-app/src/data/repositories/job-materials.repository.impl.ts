import type { SupabaseClient } from "@supabase/supabase-js";
import { localDb } from "@/data/dexie/db";
import { createSyncQueueEntry } from "@/data/dexie/outbox";
import { isOffline } from "@/data/offline/cache";

import { jobMaterialsMapper } from "@/data/mappers/job-materials.mapper";
import type { RepositoryContext } from "@/data/repositories/contracts";
import type {
  CreateJobMaterialInput,
  JobMaterialFilter,
  JobMaterialsRepository,
  UpdateJobMaterialInput,
} from "@/data/repositories/job-materials.repo";
import type { Database } from "@/data/supabase/types";
import type { JobMaterialEntry } from "@/domain/jobs/types";
import { createId } from "@/lib/create-id";

export class JobMaterialsRepositoryImpl implements JobMaterialsRepository {
  constructor(
    private readonly context: RepositoryContext,
    private readonly client: SupabaseClient<Database>,
  ) {}

  async list(options?: { filter?: JobMaterialFilter }): Promise<JobMaterialEntry[]> {
    const matches = (row: JobMaterialEntry) => row.orgId === this.context.orgId && !row.deletedAt
      && (!options?.filter?.jobId || row.jobId === options.filter.jobId) && (!options?.filter?.kind || row.kind === options.filter.kind);
    if (isOffline()) return localDb.jobMaterials.filter(matches).toArray();
    const rows: Database["public"]["Tables"]["job_materials"]["Row"][] = [];
    let total: number | null = null;
    while (true) {
      let query = this.client.from("job_materials")
        .select("*", rows.length === 0 ? { count: "exact" } : {})
        .eq("org_id", this.context.orgId)
        .is("deleted_at", null)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });
      if (options?.filter?.jobId) query = query.eq("job_id", options.filter.jobId);
      if (options?.filter?.kind) query = query.eq("kind", options.filter.kind);
      const { data, error, count } = await query.range(rows.length, rows.length + 499);
      if (error) throw error;
      if (rows.length === 0) total = count ?? null;
      const page = data ?? [];
      if (!page.length) {
        if (total !== null && rows.length < total) {
          throw new Error("Job materials changed while loading. Please retry.");
        }
        break;
      }
      rows.push(...page);
      if (total !== null ? rows.length >= total : page.length < 500) break;
    }
    const materials = rows.map((row) => jobMaterialsMapper.toDomain(row));
    const pending = await localDb.syncQueue.filter(row => row.orgId === this.context.orgId && row.actorUserId === this.context.actorUserId && row.entityType === "job_materials").toArray();
    const ids = new Set(pending.map(row => row.entityId));
    const serverIds = new Set(materials.map(row => row.id));
    await localDb.jobMaterials.filter(row => matches(row) && !ids.has(row.id) && !serverIds.has(row.id)).delete();
    await localDb.jobMaterials.bulkPut(materials.filter(row => !ids.has(row.id)));
    const merged = new Map(materials.map(row => [row.id, row]));
    (ids.size ? await localDb.jobMaterials.where("id").anyOf([...ids]).filter(row => row.orgId === this.context.orgId).toArray() : []).forEach(row => merged.set(row.id, row));
    return [...merged.values()].filter(row => !row.deletedAt && (!ids.has(row.id) || matches(row)));
  }

  async create(input: CreateJobMaterialInput): Promise<JobMaterialEntry> {
    const now = new Date().toISOString();
    const payload = {
        id: input.requestId || createId(),
        ...jobMaterialsMapper.toInsert({
          orgId: this.context.orgId,
          jobId: input.jobId,
          catalogItemId: input.catalogItemId,
          kind: input.kind,
          quantity: input.quantity,
          note: input.note?.trim() || null,
          displayName: input.displayName ?? null,
          skuSnapshot: input.skuSnapshot ?? null,
          unitSnapshot: input.unitSnapshot ?? null,
          unitCost: input.unitCost ?? null,
          unitSell: input.unitSell ?? null,
          markupPercent: input.markupPercent ?? null,
          sectionName: input.sectionName ?? null,
          sourceAssemblyId: input.sourceAssemblyId ?? null,
          sourceAssemblyName: input.sourceAssemblyName ?? null,
          sourceAssemblyMultiplier: input.sourceAssemblyMultiplier ?? null,
          actorUserId: this.context.actorUserId,
        }),
        created_at: now,
        updated_at: now,
      };
    if (isOffline() || await this.hasPending(payload.id)) {
      const existing = await localDb.jobMaterials.get(payload.id);
      const entry = jobMaterialsMapper.toDomain({ ...payload, deleted_at: null } as Database["public"]["Tables"]["job_materials"]["Row"]);
      if (existing) {
        const keys = ["orgId", "jobId", "catalogItemId", "kind", "quantity", "note", "sectionName", "displayName", "unitCost", "unitSell"] as const;
        if (!keys.every(key => existing[key] === entry[key])) throw new Error("This entry was already saved with different details.");
        return existing;
      }
      await this.queueOfflineMaterial(entry, payload);
      return entry;
    }
    const { data, error } = await this.client.from("job_materials").insert(payload)
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505" && input.requestId) {
        const { data: existing, error: lookupError } = await this.client.from("job_materials")
          .select("*").eq("org_id", this.context.orgId).eq("id", input.requestId).single();
        if (lookupError || !existing || existing.deleted_at) throw error;
        const keys = ["job_id", "catalog_item_id", "kind", "quantity", "note", "display_name", "sku_snapshot", "unit_snapshot", "unit_cost", "unit_sell", "markup_percent", "section_name", "created_by"] as const;
        const same = keys.every(key => String(existing[key] ?? "") === String(payload[key] ?? ""));
        if (!same) throw new Error("This entry was already saved with different details. Check Saved entries before adding another.");
        return jobMaterialsMapper.toDomain(existing);
      }
      throw error;
    }

    return jobMaterialsMapper.toDomain(data);
  }

  async update(id: string, input: UpdateJobMaterialInput): Promise<JobMaterialEntry> {
    if (isOffline() || await this.hasPending(id)) {
      const existing = await localDb.jobMaterials.get(id);
      if (!existing || existing.orgId !== this.context.orgId || existing.deletedAt) throw new Error("Open this job online before editing this material offline.");
      const entry = { ...existing, ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)), updatedAt: new Date().toISOString() } as JobMaterialEntry;
      await this.queueOfflineMaterial(entry, { ...jobMaterialsMapper.toPatch({ ...input, actorUserId: this.context.actorUserId }), id, org_id: this.context.orgId }, "upsert");
      return entry;
    }
    const patchInput = {
      ...(input.catalogItemId !== undefined ? { catalogItemId: input.catalogItemId } : {}),
      ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
      ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
      ...(input.displayName !== undefined ? { displayName: input.displayName?.trim() || null } : {}),
      ...(input.skuSnapshot !== undefined ? { skuSnapshot: input.skuSnapshot?.trim() || null } : {}),
      ...(input.unitSnapshot !== undefined ? { unitSnapshot: input.unitSnapshot?.trim() || null } : {}),
      ...(input.unitCost !== undefined ? { unitCost: input.unitCost } : {}),
      ...(input.unitSell !== undefined ? { unitSell: input.unitSell } : {}),
      ...(input.markupPercent !== undefined ? { markupPercent: input.markupPercent } : {}),
      ...(input.sectionName !== undefined ? { sectionName: input.sectionName?.trim() || null } : {}),
      ...(input.sourceAssemblyId !== undefined ? { sourceAssemblyId: input.sourceAssemblyId } : {}),
      ...(input.sourceAssemblyName !== undefined ? { sourceAssemblyName: input.sourceAssemblyName?.trim() || null } : {}),
      ...(input.sourceAssemblyMultiplier !== undefined ? { sourceAssemblyMultiplier: input.sourceAssemblyMultiplier } : {}),
      actorUserId: this.context.actorUserId,
    };

    const { data, error } = await this.client
      .from("job_materials")
      .update(jobMaterialsMapper.toPatch(patchInput))
      .eq("org_id", this.context.orgId)
      .eq("id", id)
      .is("deleted_at", null)
      .select("*")
      .single();

    if (error) {
      throw error;
    }

    return jobMaterialsMapper.toDomain(data);
  }

  async softDelete(id: string): Promise<void> {
    if (isOffline() || await this.hasPending(id)) {
      const existing = await localDb.jobMaterials.get(id);
      if (!existing || existing.orgId !== this.context.orgId) throw new Error("This material is not saved on this device.");
      await this.queueOfflineMaterial({ ...existing, deletedAt: new Date().toISOString() }, { id, org_id: this.context.orgId }, "soft_delete");
      return;
    }
    const deletedAt = new Date().toISOString();
    const { error } = await (this.client as SupabaseClient<Database> & {
      rpc: (
        fn: string,
        args?: Record<string, unknown>,
      ) => Promise<{ data: unknown; error: { code?: string | null; message?: string | null; details?: string | null } | null }>;
    }).rpc("fn_soft_delete_job_material", {
      p_job_material_id: id,
      p_deleted_at: deletedAt,
    });

    if (error) {
      throw error;
    }
  }

  private async queueOfflineMaterial(entry: JobMaterialEntry, payload: Record<string, unknown>, operation: "upsert" | "soft_delete" = "upsert") {
    await localDb.transaction("rw", localDb.jobMaterials, localDb.syncQueue, async () => {
      await localDb.jobMaterials.put(entry);
      await localDb.syncQueue.put(createSyncQueueEntry({ orgId: entry.orgId, actorUserId: this.context.actorUserId,
        entityType: "job_materials", entityId: entry.id, operation, clientUpdatedAt: entry.updatedAt, payload }));
    });
  }

  private async hasPending(id: string): Promise<boolean> {
    return (await localDb.syncQueue.filter(row => row.orgId === this.context.orgId && row.actorUserId === this.context.actorUserId && row.entityType === "job_materials" && row.entityId === id).count()) > 0;
  }
}

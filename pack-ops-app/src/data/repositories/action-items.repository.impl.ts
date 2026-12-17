import type { SupabaseClient } from "@supabase/supabase-js";

import { localDb } from "@/data/dexie/db";
import { isOffline } from "@/data/offline/cache";
import { actionItemsMapper } from "@/data/mappers/action-items.mapper";
import type { RepositoryContext } from "@/data/repositories/contracts";
import type {
  ActionItemFilter,
  ActionItemsRepository,
  CreateActionItemInput,
  UpdateActionItemInput,
} from "@/data/repositories/action-items.repo";
import { WorkbenchRepositoryBase } from "@/data/repositories/workbench-repository-base";
import type { Database } from "@/data/supabase/types";
import type { ActionItem } from "@/domain/action-items/types";
import { createId } from "@/lib/create-id";

export class ActionItemsRepositoryImpl
  extends WorkbenchRepositoryBase<ActionItem>
  implements ActionItemsRepository
{
  constructor(
    context: RepositoryContext,
    private readonly client: SupabaseClient<Database>,
  ) {
    super(context);
  }

  async list(options?: { filter?: ActionItemFilter }): Promise<ActionItem[]> {
    let query = this.client
      .from("action_items")
      .select("*")
      .eq("org_id", this.context.orgId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false });

    if (options?.filter?.entityId) {
      query = query.eq("entity_id", options.filter.entityId);
    }
    if (options?.filter?.entityType) {
      query = query.eq("entity_type", options.filter.entityType);
    }
    if (options?.filter?.assignedTo) {
      query = query.eq("assigned_to", options.filter.assignedTo);
    }
    if (options?.filter?.statuses?.length) {
      query = query.in("status", options.filter.statuses);
    }

    const { data, error } = await query;
    if (error) {
      throw error;
    }

    const items = (data ?? []).map((row) => actionItemsMapper.toDomain(row));
    // A refresh must not overwrite an action still waiting to sync on this device.
    const queued = await localDb.syncQueue.filter(entry => entry.orgId === this.context.orgId && entry.actorUserId === this.context.actorUserId && entry.entityType === "action_items").toArray();
    const queuedIds = new Set(queued.map(entry => entry.entityId));
    await localDb.actionItems.bulkPut(items.filter(item => !queuedIds.has(item.id)));
    const pendingItems = queuedIds.size ? await localDb.actionItems.where("id").anyOf([...queuedIds]).filter(item => item.orgId === this.context.orgId).toArray() : [];
    const merged = new Map(items.map(item => [item.id, item]));
    pendingItems.forEach(item => merged.set(item.id,item));
    const filter = options?.filter;
    return [...merged.values()].filter(item => !item.deletedAt
      && (!filter?.entityId || item.entityId === filter.entityId)
      && (!filter?.entityType || item.entityType === filter.entityType)
      && (!filter?.assignedTo || item.assignedTo === filter.assignedTo)
      && (!filter?.statuses?.length || filter.statuses.includes(item.status)));
  }

  async getById(id: string): Promise<ActionItem | null> {
    if (isOffline()) {
      const item = await localDb.actionItems.get(id);
      return item?.orgId === this.context.orgId && !item.deletedAt ? item : null;
    }
    const { data, error } = await this.client
      .from("action_items")
      .select("*")
      .eq("org_id", this.context.orgId)
      .eq("id", id)
      .maybeSingle();

    if (error) {
      throw error;
    }
    if (!data) {
      return null;
    }

    const item = actionItemsMapper.toDomain(data);
    return item;
  }

  async create(input: CreateActionItemInput): Promise<ActionItem> {
    const now = this.now();
    const id = input.requestId || createId();
    if (input.requestId) {
      const existing = await localDb.actionItems.get(id);
      if (existing) {
        const same = existing.orgId === this.context.orgId && existing.entityId === input.entityId && existing.entityType === input.entityType
          && existing.title === input.title && existing.description === (input.description ?? null)
          && existing.assignedTo === (input.assignedTo ?? null) && existing.dueAt === (input.dueAt ?? null) && !existing.deletedAt;
        if (!same) throw new Error("This task is already queued with different details. Restore the original text and retry, or check the job tasks after syncing.");
        return existing;
      }
    }
    const item: ActionItem = {
      id: id as ActionItem["id"],
      orgId: this.context.orgId as ActionItem["orgId"],
      entityType: input.entityType,
      entityId: input.entityId,
      automationRuleId: null,
      category: input.category,
      priority: input.priority ?? "normal",
      status: "open",
      title: input.title,
      description: input.description ?? null,
      assignedTo: (input.assignedTo ?? null) as ActionItem["assignedTo"],
      createdBy: (input.createdBy ?? this.context.actorUserId) as ActionItem["createdBy"],
      dueAt: input.dueAt ?? null,
      snoozedUntil: null,
      resolvedAt: null,
      resolvedBy: null,
      dismissedAt: null,
      dismissedBy: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    console.info("[ActionItemsRepository] create input", input);
    console.info("[ActionItemsRepository] local action item result", item);

    const queuePayload = {
      id,
      org_id: this.context.orgId,
      status: "open",
      created_at: now,
      updated_at: now,
      deleted_at: null,
      ...actionItemsMapper.toInsert(input),
    };
    console.info("[ActionItemsRepository] queued SyncEnvelope", {
      entityType: "action_items",
      entityId: id,
      operation: "upsert",
      payload: queuePayload,
    });
    await localDb.transaction("rw", localDb.actionItems, localDb.syncQueue, async () => {
      await localDb.transaction("rw", localDb.actionItems, localDb.syncQueue, async () => {
      await localDb.actionItems.put(item);
    await this.enqueue({
      entityType: "action_items",
      entityId: id,
      operation: "upsert",
      payload: queuePayload,
    });
    });
    });

    return item;
  }

  async update(id: string, input: UpdateActionItemInput): Promise<ActionItem> {
    const existing = await localDb.actionItems.get(id);
    if (!existing) {
      throw new Error(`Action item ${id} not found in local cache.`);
    }

    const updatedAt = this.now();
    const item: ActionItem = {
      ...existing,
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.assignedTo !== undefined ? { assignedTo: input.assignedTo } : {}),
      ...(input.snoozedUntil !== undefined ? { snoozedUntil: input.snoozedUntil } : {}),
      ...(input.resolvedAt !== undefined ? { resolvedAt: input.resolvedAt } : {}),
      ...(input.resolvedBy !== undefined ? { resolvedBy: input.resolvedBy } : {}),
      ...(input.dismissedAt !== undefined ? { dismissedAt: input.dismissedAt } : {}),
      ...(input.dismissedBy !== undefined ? { dismissedBy: input.dismissedBy } : {}),
      ...(input.deletedAt !== undefined ? { deletedAt: input.deletedAt } : {}),
      updatedAt,
    };

    console.info("[ActionItemsRepository] update input", { id, input });
    console.info("[ActionItemsRepository] local updated action item", item);

    const queuePayload = {
      id,
      org_id: item.orgId,
      entity_type: item.entityType,
      entity_id: item.entityId,
      automation_rule_id: item.automationRuleId,
      category: item.category,
      priority: item.priority,
      status: item.status,
      title: item.title,
      description: item.description,
      assigned_to: item.assignedTo,
      created_by: item.createdBy,
      due_at: item.dueAt,
      snoozed_until: item.snoozedUntil,
      resolved_at: item.resolvedAt,
      resolved_by: item.resolvedBy,
      dismissed_at: item.dismissedAt,
      dismissed_by: item.dismissedBy,
      created_at: item.createdAt,
      updated_at: updatedAt,
      deleted_at: item.deletedAt,
    };
    console.info("[ActionItemsRepository] queued SyncEnvelope", {
      entityType: "action_items",
      entityId: id,
      operation: item.deletedAt ? "soft_delete" : "upsert",
      payload: queuePayload,
    });
    await localDb.transaction("rw", localDb.actionItems, localDb.syncQueue, async () => {
      await localDb.actionItems.put(item);
    await this.enqueue({
      entityType: "action_items",
      entityId: id,
      operation: item.deletedAt ? "soft_delete" : "upsert",
      payload: queuePayload,
    });
    });

    return item;
  }

  async softDelete(id: string): Promise<void> {
    await this.update(id, { deletedAt: this.now() });
  }
}

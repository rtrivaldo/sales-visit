import { relations, sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  sqliteView,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

export const databaseMetadata = sqliteTable(
  "database_metadata",
  {
    singleton: integer("singleton").primaryKey().notNull(),
    realm: text("realm", { enum: ["real", "demo"] }).notNull(),
    maintenance: integer("maintenance").notNull().default(0),
  },
  (table) => [
    check("database_metadata_singleton", sql`${table.singleton}=1`),
    check("database_metadata_realm", sql`${table.realm} IN ('real','demo')`),
    check(
      "database_metadata_maintenance",
      sql`${table.maintenance} IN (0,1) AND (${table.realm}='demo' OR ${table.maintenance}=0)`
    ),
  ]
);
export const maintenanceArchive = sqliteTable(
  "maintenance_archive",
  {
    operationId: text("operation_id").notNull(),
    tableName: text("table_name").notNull(),
    recordKey: text("record_key").notNull(),
    recordJson: text("record_json").notNull(),
    createdAt: integer("created_at")
      .notNull()
      .default(sql`(unixepoch()*1000)`),
  },
  (table) => [
    primaryKey({
      columns: [table.operationId, table.tableName, table.recordKey],
    }),
    check("maintenance_archive_json", sql`json_valid(${table.recordJson})`),
  ]
);
export const telegramRealmRoutes = sqliteTable("telegram_realm_routes", {
  telegramUserId: text("telegram_user_id").primaryKey().notNull(),
  sessionKey: text("session_key").notNull(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

export const demoFixtureState = sqliteTable(
  "demo_fixture_state",
  {
    tableName: text("table_name").notNull(),
    recordKey: text("record_key").notNull(),
    recordJson: text("record_json").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.tableName, table.recordKey] }),
    check(
      "demo_fixture_state_table",
      sql`${table.tableName} IN ('users','sales_force','sales_force_supervisors','outlets','products','visit_schedules','visits','stock_reports','stock_report_items')`
    ),
    check("demo_fixture_state_json", sql`json_valid(${table.recordJson})`),
  ]
);

// IDs are supplied by the caller (for example crypto.randomUUID()).
const id = () => text("id").primaryKey().notNull();
const demoOnly = () => integer("demo_only").notNull().default(0);
const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`);

export const salesForce = sqliteTable(
  "sales_force",
  {
    id: id(),
    name: text("name").notNull(),
    demoOnly: demoOnly(),
    createdAt: createdAt(),
  },
  (table) => [
    check("sales_force_demo_only", sql`${table.demoOnly} IN (0,1)`),
    index("sales_force_id_nocase_idx").on(sql`${table.id} COLLATE NOCASE`),
    check("sales_force_id_nonblank", sql`length(trim(${table.id})) > 0`),
    check("sales_force_name_nonblank", sql`length(trim(${table.name})) > 0`),
  ]
);

export const users = sqliteTable(
  "users",
  {
    id: id().default(sql`(lower(hex(randomblob(16))))`),
    displayName: text("display_name"),
    status: text("status", {
      enum: ["pending", "active", "rejected", "disabled"],
    })
      .notNull()
      .default("pending"),
    role: text("role", {
      enum: ["owner", "admin", "supervisor", "sales_force"],
    }),
    salesForceId: text("sales_force_id").references(() => salesForce.id, {
      onDelete: "restrict",
      onUpdate: "restrict",
    }),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    check("users_id_nonblank", sql`length(trim(${table.id})) > 0`),
    check(
      "users_status_valid",
      sql`${table.status} in ('pending', 'active', 'rejected', 'disabled')`
    ),
    check(
      "users_role_valid",
      sql`${table.role} is null or ${table.role} in ('owner','admin', 'supervisor', 'sales_force')`
    ),
    check(
      "users_approved_role_required",
      sql`${table.status} not in ('active', 'disabled') or ${table.role} is not null`
    ),
    check(
      "users_timestamps_integer",
      sql`typeof(${table.createdAt}) = 'integer' and typeof(${table.updatedAt}) = 'integer'`
    ),
    index("users_sales_force_idx").on(table.salesForceId),
  ]
);

export const firstAdminBootstrap = sqliteTable(
  "first_admin_bootstrap",
  {
    singleton: integer("singleton").primaryKey().notNull(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "restrict" }),
    telegramUserId: text("telegram_user_id").notNull().unique(),
    createdAt: createdAt(),
  },
  (table) => [
    check("first_admin_singleton", sql`${table.singleton} = 1`),
    check(
      "first_admin_telegram_id",
      sql`length(${table.telegramUserId}) > 0 AND ${table.telegramUserId} NOT GLOB '*[^0-9]*' AND substr(${table.telegramUserId}, 1, 1) BETWEEN '1' AND '9'`
    ),
  ]
);

export const firstOwnerBootstrap = sqliteTable(
  "first_owner_bootstrap",
  {
    singleton: integer("singleton").primaryKey().notNull(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "restrict" }),
    telegramUserId: text("telegram_user_id").notNull(),
    kind: text("kind", { enum: ["fresh", "upgrade"] }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    check("first_owner_singleton", sql`${table.singleton}=1`),
    check("first_owner_kind", sql`${table.kind} IN ('fresh','upgrade')`),
  ]
);

// Operator recovery is new authority, never a fabricated first-Admin event.
export const ownerRecoveryEpoch = sqliteTable(
  "owner_recovery_epoch",
  {
    singleton: integer("singleton").primaryKey().notNull(),
    revision: integer("revision").notNull().default(0),
    authorizationJson: text("authorization_json"),
    windowUntil: integer("window_until").notNull().default(0),
  },
  (t) => [
    check("recovery_epoch_singleton", sql`${t.singleton}=1`),
    check(
      "recovery_window_authorization",
      sql`${t.authorizationJson} IS NULL OR json_valid(${t.authorizationJson})`
    ),
    check("recovery_window_until", sql`${t.windowUntil}>=0`),
    check(
      "recovery_epoch_revision",
      sql`${t.revision} BETWEEN 0 AND 9007199254740991`
    ),
  ]
);
export const ownerRecoveryReceipt = sqliteTable(
  "owner_recovery_receipt",
  {
    singleton: integer("singleton").primaryKey().notNull(),
    recoveryId: text("recovery_id").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "restrict" }),
    telegramUserId: text("telegram_user_id").notNull(),
    planSha256: text("plan_sha256").notNull(),
    snapshotSha256: text("snapshot_sha256").notNull(),
    expectedRevision: integer("expected_revision").notNull(),
    authorizationJson: text("authorization_json").notNull(),
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at")
      .notNull()
      .default(sql`(unixepoch('subsec')*1000)`),
  },
  (t) => [
    check("recovery_singleton", sql`${t.singleton}=1`),
    check("recovery_plan_hash", sql`length(${t.planSha256})=64`),
    check("recovery_snapshot_hash", sql`length(${t.snapshotSha256})=64`),
    check("recovery_authorization", sql`json_valid(${t.authorizationJson})`),
  ]
);
export const ownerRecoveryAudit = sqliteTable(
  "owner_recovery_audit",
  {
    id: text("id")
      .primaryKey()
      .notNull()
      .references(() => ownerRecoveryReceipt.recoveryId, {
        onDelete: "restrict",
      }),
    targetUserId: text("target_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    authorizationJson: text("authorization_json").notNull(),
    beforeState: text("before_state").notNull(),
    afterState: text("after_state").notNull(),
    createdAt: integer("created_at")
      .notNull()
      .default(sql`(unixepoch('subsec')*1000)`),
  },
  (t) => [
    check(
      "recovery_audit_authorization",
      sql`json_valid(${t.authorizationJson})`
    ),
    check("recovery_before", sql`json_valid(${t.beforeState})`),
    check("recovery_after", sql`json_valid(${t.afterState})`),
  ]
);

export const demoUserOwnership = sqliteTable("demo_user_ownership", {
  userId: text("user_id")
    .primaryKey()
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  sandboxIdentity: text("sandbox_identity").unique(),
  createdAt: createdAt(),
});

// The definition is hand-authored in 0019; UNION isolates bounded ownership
// evidence from D1's expression-depth limit in administrative predicates.
export const demoOwnedUserIds = sqliteView("demo_owned_user_ids", {
  userId: text("user_id"),
}).existing();
export const managementUserScopeView = sqliteView("management_user_scope", {
  userId: text("user_id"),
  demoMode: integer("demo_mode"),
}).existing();
export const managementSalesForceScopeView = sqliteView(
  "management_sales_force_scope",
  {
    salesForceId: text("sales_force_id"),
    demoMode: integer("demo_mode"),
  }
).existing();

// Demo credentials never create or replace Telegram identity associations.
export const telegramDemoSessions = sqliteTable(
  "telegram_demo_sessions",
  {
    telegramUserId: text("telegram_user_id").primaryKey().notNull(),
    sessionKey: text("session_key").notNull().default(""),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (table) => [
    check(
      "telegram_demo_session_duration",
      sql`${table.expiresAt} = ${table.createdAt} + 3600000`
    ),
  ]
);

// Session-scoped demo draft state, separate from real-account drafts and receipts.
export const telegramDemoVisitDrafts = sqliteTable(
  "telegram_demo_visit_drafts",
  {
    userId: text("user_id")
      .primaryKey()
      .notNull()
      .references(() => telegramDemoSessions.telegramUserId, {
        onDelete: "cascade",
      }),
    sessionKey: text("session_key").notNull(),
    visitId: text("visit_id").references(() => visits.id, {
      onDelete: "restrict",
    }),
    submissionKey: text("submission_key").notNull(),
    salesForceId: text("sales_force_id").notNull(),
    step: text("step").notNull(),
    payload: text("payload").notNull().default("{}"),
    revision: integer("revision").notNull().default(0),
    lastMessage: integer("last_message").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (t) => [
    check(
      "demo_visit_step",
      sql`${t.step} IN ('outlet','time','notes','followUp','stockChoice','stockItems','review','submitting','submitted','cancelled','expired')`
    ),
    check("demo_visit_payload", sql`json_valid(${t.payload})`),
    check(
      "demo_visit_revision",
      sql`typeof(${t.revision})='integer' AND ${t.revision}>=0`
    ),
    check(
      "demo_visit_message",
      sql`typeof(${t.lastMessage})='integer' AND ${t.lastMessage}>0`
    ),
    check(
      "demo_visit_keys",
      sql`length(${t.sessionKey})>0 AND length(${t.submissionKey})>0`
    ),
  ]
);

export const demoWriteAudit = sqliteTable(
  "demo_write_audit",
  {
    id: id(),
    actorId: text("actor_id").notNull(),
    effectiveUserId: text("effective_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    effectiveRole: text("effective_role").notNull(),
    operation: text("operation").notNull(),
    targetId: text("target_id").notNull(),
    sessionId: text("session_id").notNull(),
    environment: text("environment").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("demo_write_audit_target").on(t.targetId),
    check(
      "demo_write_role",
      sql`${t.effectiveRole} IN ('owner','admin','supervisor','sales_force')`
    ),
    check(
      "demo_write_environment",
      sql`${t.environment} IN ('local','staging')`
    ),
    check("demo_write_time", sql`typeof(${t.createdAt})='integer'`),
  ]
);

// Current monitoring responsibility, not a group or an identity association.
export const salesForceSupervisors = sqliteTable(
  "sales_force_supervisors",
  {
    salesForceId: text("sales_force_id")
      .primaryKey()
      .notNull()
      .references(() => salesForce.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    supervisorUserId: text("supervisor_user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("sales_force_supervisors_user_idx").on(table.supervisorUserId),
  ]
);

export const supervisorAssignmentAudit = sqliteTable(
  "supervisor_assignment_audit",
  {
    id: id(),
    actorUserId: text("actor_user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    salesForceId: text("sales_force_id")
      .notNull()
      .references(() => salesForce.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    previousSupervisorUserId: text("previous_supervisor_user_id").references(
      () => users.id,
      { onDelete: "restrict", onUpdate: "restrict" }
    ),
    newSupervisorUserId: text("new_supervisor_user_id").references(
      () => users.id,
      { onDelete: "restrict", onUpdate: "restrict" }
    ),
    action: text("action", {
      enum: ["assign", "reassign", "unassign"],
    }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("supervisor_assignment_audit_sf_idx").on(table.salesForceId),
    check(
      "supervisor_assignment_audit_transition",
      sql`(${table.action} = 'assign' and ${table.previousSupervisorUserId} is null and ${table.newSupervisorUserId} is not null) or (${table.action} = 'reassign' and ${table.previousSupervisorUserId} is not null and ${table.newSupervisorUserId} is not null and ${table.previousSupervisorUserId} <> ${table.newSupervisorUserId}) or (${table.action} = 'unassign' and ${table.previousSupervisorUserId} is not null and ${table.newSupervisorUserId} is null)`
    ),
  ]
);

export const salesForceSupervisorsRelations = relations(
  salesForceSupervisors,
  ({ one }) => ({
    salesForce: one(salesForce, {
      fields: [salesForceSupervisors.salesForceId],
      references: [salesForce.id],
    }),
    supervisor: one(users, {
      fields: [salesForceSupervisors.supervisorUserId],
      references: [users.id],
    }),
  })
);

export const supervisorAssignmentAuditRelations = relations(
  supervisorAssignmentAudit,
  ({ one }) => ({
    actor: one(users, {
      fields: [supervisorAssignmentAudit.actorUserId],
      references: [users.id],
      relationName: "assignmentActor",
    }),
    salesForce: one(salesForce, {
      fields: [supervisorAssignmentAudit.salesForceId],
      references: [salesForce.id],
    }),
    previousSupervisor: one(users, {
      fields: [supervisorAssignmentAudit.previousSupervisorUserId],
      references: [users.id],
      relationName: "previousSupervisor",
    }),
    newSupervisor: one(users, {
      fields: [supervisorAssignmentAudit.newSupervisorUserId],
      references: [users.id],
      relationName: "newSupervisor",
    }),
  })
);

export const telegramIdentities = sqliteTable(
  "telegram_identities",
  {
    userId: text("user_id")
      .primaryKey()
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    telegramUserId: text("telegram_user_id").notNull(),
    username: text("username"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    unique("telegram_identities_telegram_user_unique").on(table.telegramUserId),
    check(
      "telegram_identities_id_canonical",
      sql`typeof(${table.telegramUserId}) = 'text' and ${table.telegramUserId} glob '[1-9]*' and ${table.telegramUserId} not glob '*[^0-9]*' and instr(${table.telegramUserId}, char(0)) = 0`
    ),
    check(
      "telegram_identities_timestamps_integer",
      sql`typeof(${table.createdAt}) = 'integer' and typeof(${table.updatedAt}) = 'integer'`
    ),
  ]
);

// Web credentials are opaque; only session token hashes are persisted.
export const webLoginChallenges = sqliteTable(
  "web_login_challenges",
  {
    id: id(),
    nonce: text("nonce").notNull().unique(),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    consumedAt: integer("consumed_at"),
  },
  (table) => [
    check("web_challenge_expiry", sql`${table.expiresAt} > ${table.createdAt}`),
    index("web_challenge_expiry_idx").on(table.expiresAt),
  ]
);

export const webSessions = sqliteTable(
  "web_sessions",
  {
    tokenHash: text("token_hash").primaryKey().notNull(),
    demoMode: integer("demo_mode").notNull().default(0),
    telegramActorId: text("telegram_actor_id"),
    telegramSessionKey: text("telegram_session_key"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    revokedAt: integer("revoked_at"),
  },
  (table) => [
    check(
      "web_session_hash",
      sql`length(${table.tokenHash}) = 64 and ${table.tokenHash} not glob '*[^0-9a-f]*'`
    ),
    check("web_session_expiry", sql`${table.expiresAt} > ${table.createdAt}`),
    check("web_session_demo_mode", sql`${table.demoMode} IN (0,1)`),
    index("web_session_user_idx").on(table.userId),
    index("web_session_expiry_idx").on(table.expiresAt),
  ]
);

// Restricted access-management history; never included in public business reads.
export const accessAudit = sqliteTable(
  "access_audit",
  {
    id: id(),
    actorUserId: text("actor_user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    targetUserId: text("target_user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    action: text("action", {
      enum: ["register", "approve", "reject", "setrole", "disable", "enable"],
    }).notNull(),
    before: text("before_state").notNull(),
    after: text("after_state").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    check(
      "access_audit_action_valid",
      sql`${table.action} in ('register', 'approve', 'reject', 'setrole', 'disable', 'enable')`
    ),
    check(
      "access_audit_states_json",
      sql`json_valid(${table.before}) and json_valid(${table.after})`
    ),
    check(
      "access_audit_time_integer",
      sql`typeof(${table.createdAt}) = 'integer'`
    ),
    index("access_audit_target_idx").on(table.targetUserId),
  ]
);

// Business history survives deletion of an unused master; deliberately no SF FK.
export const salesForceMasterAudit = sqliteTable(
  "sales_force_master_audit",
  {
    id: id(),
    actorUserId: text("actor_user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    salesForceId: text("sales_force_id").notNull(),
    action: text("action", { enum: ["create", "rename", "delete"] }).notNull(),
    previousName: text("previous_name"),
    newName: text("new_name"),
    createdAt: createdAt(),
  },
  (table) => [
    index("sales_force_master_audit_sf_idx").on(table.salesForceId),
    check(
      "sales_force_master_audit_transition",
      sql`(${table.action} = 'create' and ${table.previousName} is null and ${table.newName} is not null) or (${table.action} = 'rename' and ${table.previousName} is not null and ${table.newName} is not null and ${table.previousName} <> ${table.newName}) or (${table.action} = 'delete' and ${table.previousName} is not null and ${table.newName} is null)`
    ),
  ]
);

// Web master-data history; no Outlet FK so permitted deletion retains evidence.
export const outletMasterAudit = sqliteTable(
  "outlet_master_audit",
  {
    id: id(),
    actorUserId: text("actor_user_id")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    outletId: text("outlet_id").notNull(),
    action: text("action", { enum: ["create", "update", "delete"] }).notNull(),
    before: text("before", { mode: "json" }),
    after: text("after", { mode: "json" }),
    createdAt: createdAt(),
  },
  (table) => [
    index("outlet_master_audit_outlet_idx").on(table.outletId),
    check(
      "outlet_master_audit_transition",
      sql`(${table.action} = 'create' and ${table.before} is null and ${table.after} is not null) or (${table.action} = 'update' and ${table.before} is not null and ${table.after} is not null) or (${table.action} = 'delete' and ${table.before} is not null and ${table.after} is null)`
    ),
    check(
      "outlet_master_audit_json",
      sql`(${table.before} is null or json_valid(${table.before})) and (${table.after} is null or json_valid(${table.after}))`
    ),
  ]
);

export const usersRelations = relations(users, ({ one, many }) => ({
  supervisedSalesForce: many(salesForceSupervisors),
  assignmentActions: many(supervisorAssignmentAudit, {
    relationName: "assignmentActor",
  }),
  previousAssignments: many(supervisorAssignmentAudit, {
    relationName: "previousSupervisor",
  }),
  newAssignments: many(supervisorAssignmentAudit, {
    relationName: "newSupervisor",
  }),
  salesForce: one(salesForce, {
    fields: [users.salesForceId],
    references: [salesForce.id],
  }),
  telegramIdentity: one(telegramIdentities),
}));

export const telegramIdentitiesRelations = relations(
  telegramIdentities,
  ({ one }) => ({
    user: one(users, {
      fields: [telegramIdentities.userId],
      references: [users.id],
    }),
  })
);

export const outlets = sqliteTable(
  "outlets",
  {
    id: id(),
    name: text("name").notNull(),
    createdAt: createdAt(),
    demoOnly: demoOnly(),
    businessId: text("business_id"),
    noRs: text("no_rs"),
    // Null for legacy rows whose last modification time is unknown.
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    check("outlets_demo_only", sql`${table.demoOnly} IN (0,1)`),
    unique("outlets_business_id_unique").on(table.businessId),
    index("outlets_business_id_nocase_idx").on(
      sql`${table.businessId} COLLATE NOCASE`
    ),
    check("outlets_id_nonblank", sql`length(trim(${table.id})) > 0`),
    check("outlets_name_nonblank", sql`length(trim(${table.name})) > 0`),
  ]
);

// ISO weekday: Monday=1 (senin), Sunday=7 (minggu). A plan, never a Visit.
export const visitSchedules = sqliteTable(
  "visit_schedules",
  {
    id: id(),
    salesForceId: text("sales_force_id")
      .notNull()
      .references(() => salesForce.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    outletId: text("outlet_id")
      .notNull()
      .references(() => outlets.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    weekday: integer("weekday").notNull(),
    demoOnly: demoOnly(),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    check("visit_schedules_demo_only", sql`${table.demoOnly} IN (0,1)`),
    check("visit_schedules_id_nonblank", sql`length(trim(${table.id})) > 0`),
    check(
      "visit_schedules_weekday_valid",
      sql`typeof(${table.weekday}) = 'integer' and ${table.weekday} between 1 and 7`
    ),
    check(
      "visit_schedules_timestamps_integer",
      sql`typeof(${table.createdAt}) = 'integer' and typeof(${table.updatedAt}) = 'integer'`
    ),
    unique("visit_schedules_assignment_unique").on(
      table.salesForceId,
      table.outletId,
      table.weekday
    ),
    index("visit_schedules_outlet_idx").on(table.outletId),
    index("visit_schedules_weekday_idx").on(table.weekday),
  ]
);

export const visitSchedulesRelations = relations(visitSchedules, ({ one }) => ({
  salesForce: one(salesForce, {
    fields: [visitSchedules.salesForceId],
    references: [salesForce.id],
  }),
  outlet: one(outlets, {
    fields: [visitSchedules.outletId],
    references: [outlets.id],
  }),
}));

export const products = sqliteTable(
  "products",
  {
    id: id(),
    name: text("name").notNull(),
    createdAt: createdAt(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
    revision: integer("revision").notNull().default(0),
  },
  (table) => [
    check("products_id_nonblank", sql`length(trim(${table.id})) > 0`),
    check("products_name_nonblank", sql`length(trim(${table.name})) > 0`),
    check("products_active_valid", sql`${table.active} IN (0,1)`),
    check("products_revision_valid", sql`${table.revision} >= 0`),
  ]
);

// Immutable snapshots deliberately have no cascading business foreign keys.
export const operationalMutationReceipts = sqliteTable(
  "operational_mutation_receipts",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").notNull(),
    actorRole: text("actor_role").notNull(),
    realm: text("realm").notNull(),
    kind: text("kind").notNull(),
    payload: text("payload").notNull(),
    createdAt: createdAt(),
  }
);
export const operationalWriteContext = sqliteTable(
  "operational_write_context",
  {
    id: integer("id").primaryKey(),
    actorUserId: text("actor_user_id").notNull(),
    actorRole: text("actor_role").notNull(),
    batchId: text("batch_id").notNull(),
  }
);
export const visitScheduleAudit = sqliteTable(
  "visit_schedule_audit",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").notNull(),
    actorRole: text("actor_role").notNull(),
    scheduleId: text("schedule_id").notNull(),
    salesForceId: text("sales_force_id").notNull(),
    outletId: text("outlet_id").notNull(),
    action: text("action").notNull(),
    beforeState: text("before_state"),
    afterState: text("after_state"),
    batchId: text("batch_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("visit_schedule_audit_batch_idx").on(t.batchId)]
);
export const productMasterAudit = sqliteTable(
  "product_master_audit",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").notNull(),
    actorRole: text("actor_role").notNull(),
    productId: text("product_id").notNull(),
    action: text("action").notNull(),
    beforeState: text("before_state"),
    afterState: text("after_state"),
    batchId: text("batch_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("product_master_audit_batch_idx").on(t.batchId)]
);

export const visits = sqliteTable(
  "visits",
  {
    id: id(),
    reportingWeek: integer("reporting_week"),
    reportingMonth: integer("reporting_month"),
    reportingYear: integer("reporting_year"),
    digiposBalance: integer("digipos_balance"),
    perdanaSaStock: integer("perdana_sa_stock"),
    perdanaSaSelling: integer("perdana_sa_selling"),
    perdanaSaSellout: integer("perdana_sa_sellout"),
    vfDataStock: integer("vf_data_stock"),
    vfDataSelling: integer("vf_data_selling"),
    vfDataSellout: integer("vf_data_sellout"),
    vfVoiceStock: integer("vf_voice_stock"),
    vfVoiceSelling: integer("vf_voice_selling"),
    vfVoiceSellout: integer("vf_voice_sellout"),
    isCvmActive: integer("is_cvm_active", { mode: "boolean" }),
    isVoiceActive: integer("is_voice_active", { mode: "boolean" }),
    isDigitalActive: integer("is_digital_active", { mode: "boolean" }),
    totalPurchase: integer("total_purchase"),
    outletId: text("outlet_id")
      .notNull()
      .references(() => outlets.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    salesForceId: text("sales_force_id")
      .notNull()
      .references(() => salesForce.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    visitedAt: integer("visited_at", { mode: "timestamp_ms" }).notNull(),
    submissionChannel: text("submission_channel", {
      enum: ["web", "telegram"],
    }).notNull(),
    notes: text("notes"),
    followUp: text("follow_up"),
    createdAt: createdAt(),
  },
  (table) => [
    check("visits_id_nonblank", sql`length(trim(${table.id})) > 0`),
    ...(
      [
        ["reporting_week", table.reportingWeek, 1, 4],
        ["reporting_month", table.reportingMonth, 1, 12],
        ["reporting_year", table.reportingYear, 1, 9999],
        ["digipos_balance", table.digiposBalance, 0, Number.MAX_SAFE_INTEGER],
        ["perdana_sa_stock", table.perdanaSaStock, 0, Number.MAX_SAFE_INTEGER],
        [
          "perdana_sa_selling",
          table.perdanaSaSelling,
          0,
          Number.MAX_SAFE_INTEGER,
        ],
        [
          "perdana_sa_sellout",
          table.perdanaSaSellout,
          0,
          Number.MAX_SAFE_INTEGER,
        ],
        ["vf_data_stock", table.vfDataStock, 0, Number.MAX_SAFE_INTEGER],
        ["vf_data_selling", table.vfDataSelling, 0, Number.MAX_SAFE_INTEGER],
        ["vf_data_sellout", table.vfDataSellout, 0, Number.MAX_SAFE_INTEGER],
        ["vf_voice_stock", table.vfVoiceStock, 0, Number.MAX_SAFE_INTEGER],
        ["vf_voice_selling", table.vfVoiceSelling, 0, Number.MAX_SAFE_INTEGER],
        ["vf_voice_sellout", table.vfVoiceSellout, 0, Number.MAX_SAFE_INTEGER],
        ["total_purchase", table.totalPurchase, 0, Number.MAX_SAFE_INTEGER],
        ["is_cvm_active", table.isCvmActive, 0, 1],
        ["is_voice_active", table.isVoiceActive, 0, 1],
        ["is_digital_active", table.isDigitalActive, 0, 1],
      ] as const
    ).map(([name, column, min, max]) =>
      check(
        `visits_${name}_valid`,
        sql`${column} is null or (typeof(${column}) = 'integer' and ${column} between ${sql.raw(String(min))} and ${sql.raw(String(max))})`
      )
    ),
    check(
      "visits_channel_valid",
      sql`${table.submissionChannel} in ('web', 'telegram')`
    ),
    check("visits_time_integer", sql`typeof(${table.visitedAt}) = 'integer'`),
    unique("visits_id_outlet_unique").on(table.id, table.outletId),
    index("visits_outlet_time_idx").on(table.outletId, table.visitedAt),
    index("visits_sales_force_time_idx").on(
      table.salesForceId,
      table.visitedAt
    ),
  ]
);

// One latest workflow/receipt per registered User. Submitting payloads are frozen.
export const telegramVisitDrafts = sqliteTable(
  "telegram_visit_drafts",
  {
    userId: text("user_id")
      .primaryKey()
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    key: text("submission_key").notNull(),
    salesForceId: text("sales_force_id")
      .notNull()
      .references(() => salesForce.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    step: text("step", {
      enum: [
        "outlet",
        "time",
        "notes",
        "followUp",
        "stockChoice",
        "stockItems",
        "review",
        "submitting",
        "submitted",
        "cancelled",
        "expired",
      ],
    }).notNull(),
    payload: text("payload").notNull().default("{}"),
    revision: integer("revision").notNull().default(0),
    lastMessage: integer("last_message").notNull(),
    expiresAt: integer("expires_at").notNull(),
    visitId: text("visit_id").references(() => visits.id, {
      onDelete: "restrict",
      onUpdate: "restrict",
    }),
  },
  (table) => [
    unique("telegram_visit_drafts_key_unique").on(table.key),
    check(
      "telegram_visit_drafts_step_valid",
      sql`${table.step} in ('outlet','time','notes','followUp','stockChoice','stockItems','review','submitting','submitted','cancelled','expired')`
    ),
    check(
      "telegram_visit_drafts_payload_json",
      sql`json_valid(${table.payload})`
    ),
    check(
      "telegram_visit_drafts_revision_valid",
      sql`typeof(${table.revision}) = 'integer' and ${table.revision} >= 0`
    ),
    check(
      "telegram_visit_drafts_message_valid",
      sql`typeof(${table.lastMessage}) = 'integer' and ${table.lastMessage} > 0`
    ),
    check(
      "telegram_visit_drafts_expiry_valid",
      sql`typeof(${table.expiresAt}) = 'integer'`
    ),
  ]
);

export const stockReports = sqliteTable(
  "stock_reports",
  {
    id: id(),
    outletId: text("outlet_id")
      .notNull()
      .references(() => outlets.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    reporterSalesForceId: text("reporter_sales_force_id")
      .notNull()
      .references(() => salesForce.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    visitId: text("visit_id"),
    reportedAt: integer("reported_at", { mode: "timestamp_ms" }).notNull(),
    submissionChannel: text("submission_channel", {
      enum: ["web", "telegram"],
    }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    check("stock_reports_id_nonblank", sql`length(trim(${table.id})) > 0`),
    check(
      "stock_reports_channel_valid",
      sql`${table.submissionChannel} in ('web', 'telegram')`
    ),
    check(
      "stock_reports_time_integer",
      sql`typeof(${table.reportedAt}) = 'integer'`
    ),
    // A linked Visit must be for this Outlet. Reporter need not equal visitor.
    foreignKey({
      name: "stock_reports_visit_outlet_fk",
      columns: [table.visitId, table.outletId],
      foreignColumns: [visits.id, visits.outletId],
    })
      .onDelete("restrict")
      .onUpdate("restrict"),
    index("stock_reports_outlet_time_idx").on(table.outletId, table.reportedAt),
    index("stock_reports_reporter_time_idx").on(
      table.reporterSalesForceId,
      table.reportedAt
    ),
    index("stock_reports_visit_outlet_idx").on(table.visitId, table.outletId),
  ]
);

export const stockReportItems = sqliteTable(
  "stock_report_items",
  {
    stockReportId: text("stock_report_id")
      .notNull()
      .references(() => stockReports.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, {
        onDelete: "restrict",
        onUpdate: "restrict",
      }),
    quantity: integer("quantity").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.stockReportId, table.productId] }),
    check(
      "stock_report_items_quantity_valid",
      sql`typeof(${table.quantity}) = 'integer' and ${table.quantity} >= 0 and ${table.quantity} <= 9007199254740991`
    ),
    index("stock_report_items_product_idx").on(table.productId),
  ]
);

export const salesForceRelations = relations(salesForce, ({ one, many }) => ({
  supervisorAssignment: one(salesForceSupervisors),
  assignmentHistory: many(supervisorAssignmentAudit),
  users: many(users),
  visitSchedules: many(visitSchedules),
  visits: many(visits),
  stockReports: many(stockReports),
}));

export const outletsRelations = relations(outlets, ({ many }) => ({
  visitSchedules: many(visitSchedules),
  visits: many(visits),
  stockReports: many(stockReports),
}));

export const productsRelations = relations(products, ({ many }) => ({
  stockReportItems: many(stockReportItems),
}));

export const visitsRelations = relations(visits, ({ one, many }) => ({
  outlet: one(outlets, { fields: [visits.outletId], references: [outlets.id] }),
  salesForce: one(salesForce, {
    fields: [visits.salesForceId],
    references: [salesForce.id],
  }),
  stockReports: many(stockReports),
}));

export const stockReportsRelations = relations(
  stockReports,
  ({ one, many }) => ({
    outlet: one(outlets, {
      fields: [stockReports.outletId],
      references: [outlets.id],
    }),
    reporterSalesForce: one(salesForce, {
      fields: [stockReports.reporterSalesForceId],
      references: [salesForce.id],
    }),
    visit: one(visits, {
      fields: [stockReports.visitId, stockReports.outletId],
      references: [visits.id, visits.outletId],
    }),
    items: many(stockReportItems),
  })
);

export const stockReportItemsRelations = relations(
  stockReportItems,
  ({ one }) => ({
    stockReport: one(stockReports, {
      fields: [stockReportItems.stockReportId],
      references: [stockReports.id],
    }),
    product: one(products, {
      fields: [stockReportItems.productId],
      references: [products.id],
    }),
  })
);

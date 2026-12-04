import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export interface ResourceDependency {
  target: string;
  type: string;
  verified: boolean;
}

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash'),
    role: text('role').notNull().default('user'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('users_email_idx').on(table.email)]
);

export const awsConnections = pgTable(
  'aws_connections',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountIdentifier: text('account_identifier').notNull(),
    roleArn: text('role_arn').notNull(),
    externalIdReference: text('external_id_reference').notNull(),
    region: text('region').notNull().default('us-east-1'),
    connectionStatus: text('connection_status').notNull().default('connected'),
    permissionScope: text('permission_scope').notNull().default('read_only'),
    isDemo: boolean('is_demo').notNull().default(false),
    lastSyncAt: timestamp('last_sync_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('aws_connections_user_idx').on(table.userId)]
);

export const awsSyncHistory = pgTable(
  'aws_sync_history',
  {
    id: serial('id').primaryKey(),
    awsConnectionId: integer('aws_connection_id')
      .notNull()
      .references(() => awsConnections.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    resourcesDiscovered: integer('resources_discovered').notNull().default(0),
    costRecordsSynced: integer('cost_records_synced').notNull().default(0),
    dataFreshnessNote: text('data_freshness_note').notNull(),
    errorMessage: text('error_message'),
    syncedAt: timestamp('synced_at').notNull().defaultNow(),
  },
  (table) => [index('aws_sync_history_conn_idx').on(table.awsConnectionId)]
);

export const projects = pgTable(
  'projects',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    monthlyBudget: doublePrecision('monthly_budget').notNull(),
    currency: text('currency').notNull().default('USD'),
    environment: text('environment').notNull().default('production'),
    criticality: text('criticality').notNull().default('medium'),
    protectionMode: text('protection_mode').notNull().default('ASSISTED'),
    protectionThreshold: integer('protection_threshold').notNull().default(130),
    status: text('status').notNull().default('healthy'),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('projects_user_idx').on(table.userId),
    index('projects_status_idx').on(table.status),
  ]
);

export const projectResources = pgTable(
  'project_resources',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    awsConnectionId: integer('aws_connection_id').references(() => awsConnections.id, {
      onDelete: 'set null',
    }),
    resourceIdentifier: text('resource_identifier').notNull(),
    resourceName: text('resource_name').notNull(),
    resourceType: text('resource_type').notNull(),
    awsService: text('aws_service').notNull(),
    region: text('region').notNull().default('us-east-1'),
    tags: jsonb('tags').$type<Record<string, string>>().notNull().default({}),
    criticality: text('criticality').notNull().default('medium'),
    lifecycleStatus: text('lifecycle_status').notNull().default('running'),
    estimatedMonthlyCost: doublePrecision('estimated_monthly_cost').notNull().default(0),
    cpuUtilization: doublePrecision('cpu_utilization').notNull().default(0),
    isShared: boolean('is_shared').notNull().default(false),
    dependencies: jsonb('dependencies').$type<ResourceDependency[]>().notNull().default([]),
    lastSeenAt: timestamp('last_seen_at').notNull().defaultNow(),
  },
  (table) => [
    index('project_resources_project_idx').on(table.projectId),
    uniqueIndex('project_resources_proj_ident_uidx').on(table.projectId, table.resourceIdentifier),
  ]
);

export const costRecords = pgTable(
  'cost_records',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    resourceIdentifier: text('resource_identifier').notNull(),
    awsService: text('aws_service').notNull(),
    usageDate: text('usage_date').notNull(),
    actualCost: doublePrecision('actual_cost').notNull(),
    currency: text('currency').notNull().default('USD'),
    dataSource: text('data_source').notNull().default('demo_simulated'),
    recordedAt: timestamp('recorded_at').notNull().defaultNow(),
  },
  (table) => [
    index('cost_records_project_date_idx').on(table.projectId, table.usageDate),
    index('cost_records_service_idx').on(table.awsService),
  ]
);

export const budgetHistory = pgTable(
  'budget_history',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    oldBudget: doublePrecision('old_budget').notNull(),
    newBudget: doublePrecision('new_budget').notNull(),
    reason: text('reason').notNull(),
    approvedBy: text('approved_by').notNull(),
    isTemporaryException: boolean('is_temporary_exception').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('budget_history_project_idx').on(table.projectId)]
);

export const budgetAlerts = pgTable(
  'budget_alerts',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    threshold: integer('threshold').notNull(),
    actualCost: doublePrecision('actual_cost').notNull(),
    alertType: text('alert_type').notNull(),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('budget_alerts_project_idx').on(table.projectId)]
);

export const optimizationFindings = pgTable(
  'optimization_findings',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    resourceIdentifier: text('resource_identifier').notNull(),
    findingType: text('finding_type').notNull(),
    problem: text('problem').notNull(),
    evidence: text('evidence').notNull(),
    recommendation: text('recommendation').notNull(),
    implementationSteps: jsonb('implementation_steps').$type<string[]>().notNull().default([]),
    potentialRisks: text('potential_risks').notNull().default(''),
    approvalRequired: boolean('approval_required').notNull().default(true),
    estimatedSavings: doublePrecision('estimated_savings').notNull().default(0),
    riskLevel: text('risk_level').notNull().default('low'),
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('optimization_findings_project_idx').on(table.projectId)]
);

export const protectionPolicies = pgTable(
  'protection_policies',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .notNull()
      .unique()
      .references(() => projects.id, { onDelete: 'cascade' }),
    protectionMode: text('protection_mode').notNull().default('ASSISTED'),
    thresholdPercentage: integer('threshold_percentage').notNull().default(130),
    warningThresholds: jsonb('warning_thresholds')
      .$type<number[]>()
      .notNull()
      .default([50, 75, 90, 100, 120, 130]),
    allowedResourceTypes: jsonb('allowed_resource_types')
      .$type<string[]>()
      .notNull()
      .default(['EC2_NON_PROD', 'EC2_DEV', 'EC2_STAGING', 'IDLE_COMPUTE']),
    protectedResources: jsonb('protected_resources').$type<string[]>().notNull().default([]),
    autoActionEnabled: boolean('auto_action_enabled').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('protection_policies_project_uidx').on(table.projectId)]
);

export const resourceActions = pgTable(
  'resource_actions',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    resourceIdentifier: text('resource_identifier').notNull(),
    actionType: text('action_type').notNull(),
    previousState: text('previous_state').notNull(),
    requestedState: text('requested_state').notNull(),
    executionStatus: text('execution_status').notNull().default('pending_approval'),
    approvedBy: text('approved_by'),
    reason: text('reason').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    isSimulated: boolean('is_simulated').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    completedAt: timestamp('completed_at'),
  },
  (table) => [
    index('resource_actions_project_idx').on(table.projectId),
    uniqueIndex('resource_actions_idempotency_uidx').on(table.idempotencyKey),
  ]
);

export const aiConversations = pgTable(
  'ai_conversations',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('ai_conversations_project_user_idx').on(table.projectId, table.userId)]
);

export const aiMessages = pgTable(
  'ai_messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .notNull()
      .references(() => aiConversations.id, { onDelete: 'cascade' }),
    sender: text('sender').notNull(),
    message: text('message').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('ai_messages_conv_idx').on(table.conversationId)]
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    severity: text('severity').notNull().default('info'),
    category: text('category').notNull().default('budget_warning'),
    readStatus: boolean('read_status').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('notifications_user_read_idx').on(table.userId, table.readStatus)]
);

export const notificationPreferences = pgTable('notification_preferences', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  budgetWarnings: boolean('budget_warnings').notNull().default(true),
  criticalAlerts: boolean('critical_alerts').notNull().default(true),
  optimizationFindings: boolean('optimization_findings').notNull().default(true),
  protectionActions: boolean('protection_actions').notNull().default(true),
  restorationUpdates: boolean('restoration_updates').notNull().default(true),
  awsErrors: boolean('aws_errors').notNull().default(true),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('audit_logs_user_idx').on(table.userId),
    index('audit_logs_project_idx').on(table.projectId),
  ]
);

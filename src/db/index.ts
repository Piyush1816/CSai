import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function buildPoolConfig(): PoolConfig {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    const needsSsl =
      databaseUrl.includes('neon.tech') ||
      databaseUrl.includes('sslmode=require') ||
      process.env.PGSSLMODE === 'require' ||
      process.env.NODE_ENV === 'production';

    return {
      connectionString: databaseUrl,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
    };
  }

  return {
    host: process.env.SQL_HOST,
    user: process.env.SQL_USER,
    password: process.env.SQL_PASSWORD,
    database: process.env.SQL_DB_NAME,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool(buildPoolConfig());

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle PostgreSQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });

export async function initializeDatabaseSchema(): Promise<boolean> {
  const hasDbConfig = Boolean(process.env.DATABASE_URL?.trim() || process.env.SQL_HOST?.trim());
  if (!hasDbConfig) {
    console.warn(
      'DATABASE_URL is not set. Configure your Neon PostgreSQL connection string in DATABASE_URL to enable database persistence.'
    );
    return false;
  }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        uid TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT,
        role TEXT NOT NULL DEFAULT 'user',
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS users_email_idx ON users(email);

      CREATE TABLE IF NOT EXISTS aws_connections (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        account_identifier TEXT NOT NULL,
        role_arn TEXT NOT NULL,
        external_id_reference TEXT NOT NULL,
        region TEXT NOT NULL DEFAULT 'us-east-1',
        connection_status TEXT NOT NULL DEFAULT 'connected',
        permission_scope TEXT NOT NULL DEFAULT 'read_only',
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        last_sync_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS aws_connections_user_idx ON aws_connections(user_id);

      CREATE TABLE IF NOT EXISTS aws_sync_history (
        id SERIAL PRIMARY KEY,
        aws_connection_id INTEGER NOT NULL REFERENCES aws_connections(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        resources_discovered INTEGER NOT NULL DEFAULT 0,
        cost_records_synced INTEGER NOT NULL DEFAULT 0,
        data_freshness_note TEXT NOT NULL,
        error_message TEXT,
        synced_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS aws_sync_history_conn_idx ON aws_sync_history(aws_connection_id);

      CREATE TABLE IF NOT EXISTS projects (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        monthly_budget DOUBLE PRECISION NOT NULL,
        currency TEXT NOT NULL DEFAULT 'USD',
        environment TEXT NOT NULL DEFAULT 'production',
        criticality TEXT NOT NULL DEFAULT 'medium',
        protection_mode TEXT NOT NULL DEFAULT 'ASSISTED',
        protection_threshold INTEGER NOT NULL DEFAULT 130,
        status TEXT NOT NULL DEFAULT 'healthy',
        tags JSONB NOT NULL DEFAULT '[]'::jsonb,
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS projects_user_idx ON projects(user_id);
      CREATE INDEX IF NOT EXISTS projects_status_idx ON projects(status);

      CREATE TABLE IF NOT EXISTS project_resources (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        aws_connection_id INTEGER REFERENCES aws_connections(id) ON DELETE SET NULL,
        resource_identifier TEXT NOT NULL,
        resource_name TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        aws_service TEXT NOT NULL,
        region TEXT NOT NULL DEFAULT 'us-east-1',
        tags JSONB NOT NULL DEFAULT '{}'::jsonb,
        criticality TEXT NOT NULL DEFAULT 'medium',
        lifecycle_status TEXT NOT NULL DEFAULT 'running',
        estimated_monthly_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
        cpu_utilization DOUBLE PRECISION NOT NULL DEFAULT 0,
        is_shared BOOLEAN NOT NULL DEFAULT FALSE,
        dependencies JSONB NOT NULL DEFAULT '[]'::jsonb,
        last_seen_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS project_resources_project_idx ON project_resources(project_id);
      CREATE UNIQUE INDEX IF NOT EXISTS project_resources_proj_ident_uidx ON project_resources(project_id, resource_identifier);

      CREATE TABLE IF NOT EXISTS cost_records (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        resource_identifier TEXT NOT NULL,
        aws_service TEXT NOT NULL,
        usage_date TEXT NOT NULL,
        actual_cost DOUBLE PRECISION NOT NULL,
        currency TEXT NOT NULL DEFAULT 'USD',
        data_source TEXT NOT NULL DEFAULT 'demo_simulated',
        recorded_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS cost_records_project_date_idx ON cost_records(project_id, usage_date);
      CREATE INDEX IF NOT EXISTS cost_records_service_idx ON cost_records(aws_service);

      CREATE TABLE IF NOT EXISTS budget_history (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        old_budget DOUBLE PRECISION NOT NULL,
        new_budget DOUBLE PRECISION NOT NULL,
        reason TEXT NOT NULL,
        approved_by TEXT NOT NULL,
        is_temporary_exception BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS budget_history_project_idx ON budget_history(project_id);

      CREATE TABLE IF NOT EXISTS budget_alerts (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        threshold INTEGER NOT NULL,
        actual_cost DOUBLE PRECISION NOT NULL,
        alert_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS budget_alerts_project_idx ON budget_alerts(project_id);

      CREATE TABLE IF NOT EXISTS optimization_findings (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        resource_identifier TEXT NOT NULL,
        finding_type TEXT NOT NULL,
        problem TEXT NOT NULL,
        evidence TEXT NOT NULL,
        recommendation TEXT NOT NULL,
        implementation_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
        potential_risks TEXT NOT NULL DEFAULT '',
        approval_required BOOLEAN NOT NULL DEFAULT TRUE,
        estimated_savings DOUBLE PRECISION NOT NULL DEFAULT 0,
        risk_level TEXT NOT NULL DEFAULT 'low',
        status TEXT NOT NULL DEFAULT 'open',
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS optimization_findings_project_idx ON optimization_findings(project_id);

      CREATE TABLE IF NOT EXISTS protection_policies (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
        protection_mode TEXT NOT NULL DEFAULT 'ASSISTED',
        threshold_percentage INTEGER NOT NULL DEFAULT 130,
        warning_thresholds JSONB NOT NULL DEFAULT '[50, 75, 90, 100, 120, 130]'::jsonb,
        allowed_resource_types JSONB NOT NULL DEFAULT '["EC2_NON_PROD", "EC2_DEV", "EC2_STAGING", "IDLE_COMPUTE"]'::jsonb,
        protected_resources JSONB NOT NULL DEFAULT '[]'::jsonb,
        auto_action_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS protection_policies_project_uidx ON protection_policies(project_id);

      CREATE TABLE IF NOT EXISTS resource_actions (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        resource_identifier TEXT NOT NULL,
        action_type TEXT NOT NULL,
        previous_state TEXT NOT NULL,
        requested_state TEXT NOT NULL,
        execution_status TEXT NOT NULL DEFAULT 'pending_approval',
        approved_by TEXT,
        reason TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS resource_actions_project_idx ON resource_actions(project_id);
      CREATE UNIQUE INDEX IF NOT EXISTS resource_actions_idempotency_uidx ON resource_actions(idempotency_key);

      CREATE TABLE IF NOT EXISTS ai_conversations (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS ai_conversations_project_user_idx ON ai_conversations(project_id, user_id);

      CREATE TABLE IF NOT EXISTS ai_messages (
        id SERIAL PRIMARY KEY,
        conversation_id INTEGER NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
        sender TEXT NOT NULL,
        message TEXT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS ai_messages_conv_idx ON ai_messages(conversation_id);

      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'info',
        category TEXT NOT NULL DEFAULT 'budget_warning',
        read_status BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS notifications_user_read_idx ON notifications(user_id, read_status);

      CREATE TABLE IF NOT EXISTS notification_preferences (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        budget_warnings BOOLEAN NOT NULL DEFAULT TRUE,
        critical_alerts BOOLEAN NOT NULL DEFAULT TRUE,
        optimization_findings BOOLEAN NOT NULL DEFAULT TRUE,
        protection_actions BOOLEAN NOT NULL DEFAULT TRUE,
        restoration_updates BOOLEAN NOT NULL DEFAULT TRUE,
        aws_errors BOOLEAN NOT NULL DEFAULT TRUE,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
        action TEXT NOT NULL,
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS audit_logs_user_idx ON audit_logs(user_id);
      CREATE INDEX IF NOT EXISTS audit_logs_project_idx ON audit_logs(project_id);
    `);
    return true;
  } catch (error) {
    console.error('Database schema initialization check failed:', error);
    return false;
  }
}

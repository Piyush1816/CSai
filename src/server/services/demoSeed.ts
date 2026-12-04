import { and, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  awsConnections,
  awsSyncHistory,
  projects,
  projectResources,
  costRecords,
  budgetHistory,
  budgetAlerts,
  optimizationFindings,
  protectionPolicies,
  resourceActions,
  notifications,
  notificationPreferences,
  auditLogs,
} from '../../db/schema.ts';
import { roundCurrency } from './budgetEngine.ts';

function getPastDateIso(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function distributeDailyCosts(totalAmount: number, days = 14): number[] {
  const weights = Array.from({ length: days }, (_, idx) => 0.82 + ((idx * 7) % 5) * 0.09);
  const weightSum = weights.reduce((s, w) => s + w, 0);
  const raw = weights.map((w) => roundCurrency((totalAmount * w) / weightSum));
  const diff = roundCurrency(totalAmount - raw.reduce((s, v) => s + v, 0));
  raw[raw.length - 1] = roundCurrency(raw[raw.length - 1] + diff);
  return raw;
}

export async function ensureDemoWorkspaceForUser(userId: number, userName: string) {
  const existing = await db
    .select()
    .from(projects)
    .where(and(eq(projects.userId, userId), eq(projects.isDemo, true)));

  if (existing.length > 0) {
    return existing;
  }

  return await db.transaction(async (tx) => {
    // 1. Demo AWS Connection
    const [demoConn] = await tx
      .insert(awsConnections)
      .values({
        userId,
        accountIdentifier: '000011112222',
        roleArn: 'arn:aws:iam::000011112222:role/CloudShieldDemoReadOnlyRole',
        externalIdReference: `cloudshield-demo-${userId}`,
        region: 'us-east-1',
        connectionStatus: 'connected',
        permissionScope: 'scoped_protection',
        isDemo: true,
        lastSyncAt: new Date(),
      })
      .returning();

    await tx.insert(awsSyncHistory).values({
      awsConnectionId: demoConn.id,
      status: 'completed_demo',
      resourcesDiscovered: 12,
      costRecordsSynced: 56,
      dataFreshnessNote:
        'DEMO DATA: Isolated 14-day synthetic AWS billing and resource telemetry seeded for interactive evaluation.',
    });

    // 2. Notification Preferences
    await tx
      .insert(notificationPreferences)
      .values({ userId })
      .onConflictDoNothing({ target: notificationPreferences.userId });

    // 3. Seed 4 Realistic Demo Projects
    const [ecoTrack] = await tx
      .insert(projects)
      .values({
        userId,
        name: 'EcoTrack',
        description:
          'Carbon telemetry ingestion API and scheduled analytics pipeline running in us-east-1.',
        monthlyBudget: 50,
        currency: 'USD',
        environment: 'production',
        criticality: 'high',
        protectionMode: 'ASSISTED',
        protectionThreshold: 130,
        status: 'healthy',
        tags: ['finops', 'sustainability', 'api'],
        isDemo: true,
      })
      .returning();

    const [projAlpha] = await tx
      .insert(projects)
      .values({
        userId,
        name: 'Project Alpha',
        description:
          'Staging ML batch workload that crossed 130% budget threshold and entered Protected Mode.',
        monthlyBudget: 30,
        currency: 'USD',
        environment: 'staging',
        criticality: 'medium',
        protectionMode: 'ASSISTED',
        protectionThreshold: 130,
        status: 'protected',
        tags: ['staging', 'ml-batch', 'protected-mode'],
        isDemo: true,
      })
      .returning();

    const [projBeta] = await tx
      .insert(projects)
      .values({
        userId,
        name: 'Project Beta',
        description:
          'Customer checkout & billing core platform with production-critical RDS and shared egress NAT.',
        monthlyBudget: 100,
        currency: 'USD',
        environment: 'production',
        criticality: 'production-critical',
        protectionMode: 'MONITOR',
        protectionThreshold: 130,
        status: 'healthy',
        tags: ['checkout', 'tier-0', 'shared-network'],
        isDemo: true,
      })
      .returning();

    const [projGamma] = await tx
      .insert(projects)
      .values({
        userId,
        name: 'Project Gamma',
        description:
          'Developer sandbox environment configured for Autonomous off-hours cost containment.',
        monthlyBudget: 25,
        currency: 'USD',
        environment: 'development',
        criticality: 'low',
        protectionMode: 'AUTONOMOUS',
        protectionThreshold: 130,
        status: 'healthy',
        tags: ['sandbox', 'dev', 'autonomous'],
        isDemo: true,
      })
      .returning();

    // 4. Protection Policies
    await tx.insert(protectionPolicies).values([
      {
        projectId: ecoTrack.id,
        protectionMode: 'ASSISTED',
        thresholdPercentage: 130,
        warningThresholds: [50, 75, 90, 100, 120, 130],
        allowedResourceTypes: ['EC2_NON_PROD', 'EC2_STAGING', 'IDLE_COMPUTE'],
        protectedResources: ['db-ecotrack-pg'],
        autoActionEnabled: false,
      },
      {
        projectId: projAlpha.id,
        protectionMode: 'ASSISTED',
        thresholdPercentage: 130,
        warningThresholds: [50, 75, 90, 100, 120, 130],
        allowedResourceTypes: ['EC2_STAGING', 'EC2_NON_PROD', 'IDLE_COMPUTE'],
        protectedResources: ['db-alpha-meta'],
        autoActionEnabled: false,
      },
      {
        projectId: projBeta.id,
        protectionMode: 'MONITOR',
        thresholdPercentage: 130,
        warningThresholds: [50, 75, 90, 100, 120, 130],
        allowedResourceTypes: [],
        protectedResources: ['db-beta-ledger', 'nat-beta-shared-01'],
        autoActionEnabled: false,
      },
      {
        projectId: projGamma.id,
        protectionMode: 'AUTONOMOUS',
        thresholdPercentage: 130,
        warningThresholds: [50, 75, 90, 100, 120, 130],
        allowedResourceTypes: ['EC2_DEV', 'EC2_NON_PROD', 'IDLE_COMPUTE'],
        protectedResources: [],
        autoActionEnabled: true,
      },
    ]);

    // 5. Resources (with verified/inferred dependencies for Blast-Radius graph)
    await tx.insert(projectResources).values([
      // EcoTrack
      {
        projectId: ecoTrack.id,
        awsConnectionId: demoConn.id,
        resourceIdentifier: 'i-eco-api-01',
        resourceName: 'EcoTrack API Server (t3.medium)',
        resourceType: 'EC2_PROD',
        awsService: 'Amazon EC2',
        region: 'us-east-1',
        tags: { Project: 'EcoTrack', Environment: 'production' },
        criticality: 'high',
        lifecycleStatus: 'running',
        estimatedMonthlyCost: 18.4,
        cpuUtilization: 24.5,
        isShared: false,
        dependencies: [
          { target: 'db-ecotrack-pg', type: 'reads_writes', verified: true },
          { target: 'nat-beta-shared-01', type: 'egress_route', verified: true },
        ],
      },
      {
        projectId: ecoTrack.id,
        awsConnectionId: demoConn.id,
        resourceIdentifier: 'i-eco-worker-idle',
        resourceName: 'EcoTrack Legacy Poller (t3.small)',
        resourceType: 'EC2_NON_PROD',
        awsService: 'Amazon EC2',
        region: 'us-east-1',
        tags: { Project: 'EcoTrack', Environment: 'staging' },
        criticality: 'low',
        lifecycleStatus: 'running',
        estimatedMonthlyCost: 11.2,
        cpuUtilization: 1.4,
        isShared: false,
        dependencies: [{ target: 'db-ecotrack-pg', type: 'reads', verified: true }],
      },
      {
        projectId: ecoTrack.id,
        awsConnectionId: demoConn.id,
        resourceIdentifier: 'vol-eco-orphan-88',
        resourceName: 'Detached Telemetry Snapshot Vol (100GB)',
        resourceType: 'EBS_VOLUME',
        awsService: 'EBS',
        region: 'us-east-1',
        tags: {},
        criticality: 'low',
        lifecycleStatus: 'unattached',
        estimatedMonthlyCost: 8.5,
        cpuUtilization: 0,
        isShared: false,
        dependencies: [],
      },
      // Project Alpha (Protected Mode)
      {
        projectId: projAlpha.id,
        awsConnectionId: demoConn.id,
        resourceIdentifier: 'i-alpha-gpu-01',
        resourceName: 'Alpha Staging Batch Worker A',
        resourceType: 'EC2_STAGING',
        awsService: 'Amazon EC2',
        region: 'us-east-1',
        tags: { Project: 'Project Alpha', Environment: 'staging' },
        criticality: 'medium',
        lifecycleStatus: 'stopped',
        estimatedMonthlyCost: 19.5,
        cpuUtilization: 0,
        isShared: false,
        dependencies: [{ target: 'db-alpha-meta', type: 'writes_results', verified: true }],
      },
      {
        projectId: projAlpha.id,
        awsConnectionId: demoConn.id,
        resourceIdentifier: 'i-alpha-gpu-02',
        resourceName: 'Alpha Staging Batch Worker B',
        resourceType: 'EC2_STAGING',
        awsService: 'Amazon EC2',
        region: 'us-east-1',
        tags: { Project: 'Project Alpha', Environment: 'staging' },
        criticality: 'low',
        lifecycleStatus: 'stopped',
        estimatedMonthlyCost: 14.0,
        cpuUtilization: 0,
        isShared: false,
        dependencies: [{ target: 'db-alpha-meta', type: 'writes_results', verified: true }],
      },
      {
        projectId: projAlpha.id,
        awsConnectionId: demoConn.id,
        resourceIdentifier: 'db-alpha-meta',
        resourceName: 'Alpha Metadata RDS (db.t4g.micro)',
        resourceType: 'RDS_INSTANCE',
        awsService: 'Amazon RDS',
        region: 'us-east-1',
        tags: { Project: 'Project Alpha', Environment: 'staging' },
        criticality: 'high',
        lifecycleStatus: 'running',
        estimatedMonthlyCost: 12.8,
        cpuUtilization: 14.2,
        isShared: false,
        dependencies: [],
      },
      // Project Beta
      {
        projectId: projBeta.id,
        awsConnectionId: demoConn.id,
        resourceIdentifier: 'i-beta-checkout-01',
        resourceName: 'Beta Checkout App Cluster',
        resourceType: 'EC2_PROD',
        awsService: 'Amazon EC2',
        region: 'us-east-1',
        tags: { Project: 'Project Beta', Environment: 'production' },
        criticality: 'production-critical',
        lifecycleStatus: 'running',
        estimatedMonthlyCost: 34.0,
        cpuUtilization: 42.1,
        isShared: false,
        dependencies: [
          { target: 'db-beta-ledger', type: 'transactions', verified: true },
          { target: 'nat-beta-shared-01', type: 'payment_egress', verified: true },
        ],
      },
      {
        projectId: projBeta.id,
        awsConnectionId: demoConn.id,
        resourceIdentifier: 'db-beta-ledger',
        resourceName: 'Beta Production Ledger RDS',
        resourceType: 'RDS_INSTANCE',
        awsService: 'Amazon RDS',
        region: 'us-east-1',
        tags: { Project: 'Project Beta', Environment: 'production' },
        criticality: 'production-critical',
        lifecycleStatus: 'running',
        estimatedMonthlyCost: 42.5,
        cpuUtilization: 36.8,
        isShared: false,
        dependencies: [],
      },
      {
        projectId: projBeta.id,
        awsConnectionId: demoConn.id,
        resourceIdentifier: 'nat-beta-shared-01',
        resourceName: 'Shared Core Egress NAT Gateway',
        resourceType: 'NAT_GATEWAY',
        awsService: 'Amazon VPC',
        region: 'us-east-1',
        tags: { Project: 'Project Beta', Shared: 'true' },
        criticality: 'production-critical',
        lifecycleStatus: 'running',
        estimatedMonthlyCost: 32.0,
        cpuUtilization: 18.0,
        isShared: true,
        dependencies: [],
      },
      {
        projectId: projBeta.id,
        awsConnectionId: demoConn.id,
        resourceIdentifier: 'i-beta-qa-mirror',
        resourceName: 'Beta Idle QA Mirror (t3.medium)',
        resourceType: 'EC2_NON_PROD',
        awsService: 'Amazon EC2',
        region: 'us-east-1',
        tags: { Project: 'Project Beta', Environment: 'qa' },
        criticality: 'low',
        lifecycleStatus: 'running',
        estimatedMonthlyCost: 16.5,
        cpuUtilization: 2.2,
        isShared: false,
        dependencies: [],
      },
      // Project Gamma
      {
        projectId: projGamma.id,
        awsConnectionId: demoConn.id,
        resourceIdentifier: 'i-gamma-dev-01',
        resourceName: 'Gamma Sandbox Dev Box',
        resourceType: 'EC2_DEV',
        awsService: 'Amazon EC2',
        region: 'us-east-1',
        tags: { Project: 'Project Gamma', Environment: 'development' },
        criticality: 'low',
        lifecycleStatus: 'running',
        estimatedMonthlyCost: 9.8,
        cpuUtilization: 8.4,
        isShared: false,
        dependencies: [],
      },
      {
        projectId: projGamma.id,
        awsConnectionId: demoConn.id,
        resourceIdentifier: 's3-gamma-artifacts',
        resourceName: 'Gamma Build Artifacts Bucket',
        resourceType: 'S3_BUCKET',
        awsService: 'Amazon S3',
        region: 'us-east-1',
        tags: { Project: 'Project Gamma', Environment: 'development' },
        criticality: 'low',
        lifecycleStatus: 'running',
        estimatedMonthlyCost: 2.4,
        cpuUtilization: 0,
        isShared: false,
        dependencies: [],
      },
    ]);

    // 6. 14-day Realistic Cost Series per Project
    const seedCosts = async (
      projectId: number,
      total: number,
      primaryResId: string,
      primaryService: string,
      secondaryResId: string,
      secondaryService: string
    ) => {
      const primaryDaily = distributeDailyCosts(roundCurrency(total * 0.68), 14);
      const secondaryDaily = distributeDailyCosts(roundCurrency(total * 0.32), 14);
      const rows: Array<typeof costRecords.$inferInsert> = [];
      for (let i = 0; i < 14; i++) {
        const usageDate = getPastDateIso(13 - i);
        rows.push({
          projectId,
          resourceIdentifier: primaryResId,
          awsService: primaryService,
          usageDate,
          actualCost: primaryDaily[i],
          currency: 'USD',
          dataSource: 'demo_simulated',
        });
        rows.push({
          projectId,
          resourceIdentifier: secondaryResId,
          awsService: secondaryService,
          usageDate,
          actualCost: secondaryDaily[i],
          currency: 'USD',
          dataSource: 'demo_simulated',
        });
      }
      await tx.insert(costRecords).values(rows);
    };

    await seedCosts(ecoTrack.id, 32, 'i-eco-api-01', 'Amazon EC2', 'vol-eco-orphan-88', 'EBS');
    await seedCosts(projAlpha.id, 39, 'i-alpha-gpu-01', 'Amazon EC2', 'db-alpha-meta', 'Amazon RDS');
    await seedCosts(projBeta.id, 41, 'db-beta-ledger', 'Amazon RDS', 'i-beta-checkout-01', 'Amazon EC2');
    await seedCosts(projGamma.id, 8, 'i-gamma-dev-01', 'Amazon EC2', 's3-gamma-artifacts', 'Amazon S3');

    // 7. Optimization Findings
    await tx.insert(optimizationFindings).values([
      {
        projectId: ecoTrack.id,
        resourceIdentifier: 'i-eco-worker-idle',
        findingType: 'IDLE_COMPUTE_CANDIDATE',
        problem: 'Legacy Poller EC2 instance averaged 1.4% CPU over the last 14 days.',
        evidence: 'CloudWatch CPUUtilization remained below 2% while incurring $11.20/mo.',
        recommendation: 'Consolidate polling job into AWS EventBridge + Lambda or stop off-hours.',
        implementationSteps: [
          'Verify no active cron jobs depend on local disk state on i-eco-worker-idle.',
          'Export polling script to scheduled Lambda or EventBridge target.',
          'Stop instance and observe API telemetry for 48 hours before termination.',
        ],
        potentialRisks: 'Low — non-critical staging poller with stateless queue consumer.',
        approvalRequired: true,
        estimatedSavings: 7.84,
        riskLevel: 'low',
        status: 'open',
      },
      {
        projectId: ecoTrack.id,
        resourceIdentifier: 'vol-eco-orphan-88',
        findingType: 'UNATTACHED_EBS_VOLUME',
        problem: 'Detached 100GB gp3 EBS volume has no attached instance and no Project tag.',
        evidence: 'Volume state is available/unattached for >14 days costing $8.50/mo.',
        recommendation: 'Create a compressed EBS snapshot and remove the unattached volume.',
        implementationSteps: [
          'Confirm last mount date with EcoTrack engineering lead.',
          'Create archival snapshot tagged Project=EcoTrack.',
          'Delete orphaned volume vol-eco-orphan-88.',
        ],
        potentialRisks: 'Low — volume is already detached from all instances.',
        approvalRequired: true,
        estimatedSavings: 8.5,
        riskLevel: 'low',
        status: 'open',
      },
      {
        projectId: projAlpha.id,
        resourceIdentifier: 'i-alpha-gpu-02',
        findingType: 'RIGHTSIZING_OPPORTUNITY',
        problem: 'Duplicate staging worker B ran continuously during idle overnight hours.',
        evidence: 'Batch queue runs only 4 hours/day; stopping worker B saves $13.50/mo.',
        recommendation: 'Use Spot capacity or Auto Scaling scheduled actions for staging batch runs.',
        implementationSteps: [
          'Configure Auto Scaling desired capacity = 0 outside 09:00–17:00 UTC.',
          'Switch non-critical batch worker to EC2 Spot with checkpointing.',
        ],
        potentialRisks: 'Low — staging workload tolerates interruption and retry.',
        approvalRequired: true,
        estimatedSavings: 13.5,
        riskLevel: 'low',
        status: 'open',
      },
      {
        projectId: projBeta.id,
        resourceIdentifier: 'i-beta-qa-mirror',
        findingType: 'IDLE_COMPUTE_CANDIDATE',
        problem: 'QA Mirror t3.medium instance runs 24/7 with 2.2% average CPU utilization.',
        evidence: 'QA traffic occurs strictly during weekday business hours.',
        recommendation: 'Apply automated Instance Scheduler (Mon–Fri 08:00–19:00 UTC).',
        implementationSteps: [
          'Tag i-beta-qa-mirror with Schedule=office-hours.',
          'Enable scheduled stop/start policy.',
        ],
        potentialRisks: 'Low — isolated QA environment with zero checkout traffic.',
        approvalRequired: true,
        estimatedSavings: 11.55,
        riskLevel: 'low',
        status: 'open',
      },
    ]);

    // 8. Budget Alerts & Resource Actions for Project Alpha (Protected Mode demonstration)
    await tx.insert(budgetAlerts).values([
      {
        projectId: projAlpha.id,
        threshold: 130,
        actualCost: 39,
        alertType: 'protection_threshold_reached',
        status: 'active',
      },
      {
        projectId: ecoTrack.id,
        threshold: 50,
        actualCost: 32,
        alertType: 'informational',
        status: 'active',
      },
    ]);

    await tx.insert(resourceActions).values([
      {
        projectId: projAlpha.id,
        resourceIdentifier: 'i-alpha-gpu-01',
        actionType: 'STOP_EC2_INSTANCE',
        previousState: 'running',
        requestedState: 'stopped',
        executionStatus: 'completed_simulated',
        approvedBy: userName,
        reason: 'Project Alpha reached 130% ($39/$30). Stopped eligible staging worker while preserving db-alpha-meta.',
        idempotencyKey: `demo-seed-stop-alpha-1-${projAlpha.id}`,
        isSimulated: true,
        completedAt: new Date(),
      },
      {
        projectId: projAlpha.id,
        resourceIdentifier: 'i-alpha-gpu-02',
        actionType: 'STOP_EC2_INSTANCE',
        previousState: 'running',
        requestedState: 'stopped',
        executionStatus: 'completed_simulated',
        approvedBy: userName,
        reason: 'Project Alpha reached 130% ($39/$30). Stopped eligible staging worker B.',
        idempotencyKey: `demo-seed-stop-alpha-2-${projAlpha.id}`,
        isSimulated: true,
        completedAt: new Date(),
      },
    ]);

    await tx.insert(budgetHistory).values({
      projectId: ecoTrack.id,
      oldBudget: 40,
      newBudget: 50,
      reason: 'Initial Q4 telemetry expansion approved during workspace setup.',
      approvedBy: userName,
      isTemporaryException: false,
    });

    await tx.insert(notifications).values([
      {
        userId,
        projectId: projAlpha.id,
        title: 'Project Alpha entered Protected Mode (130% Budget)',
        description:
          '2 staging EC2 workers were safely stopped while Alpha Metadata RDS remained online. Review Service Restoration to resume.',
        severity: 'critical',
        category: 'protection_actions',
      },
      {
        userId,
        projectId: ecoTrack.id,
        title: 'Forgotten resources detected in EcoTrack ($16.34/mo savings)',
        description:
          'Found 1 idle EC2 poller (1.4% CPU) and 1 unattached 100GB EBS volume missing a Project tag.',
        severity: 'warning',
        category: 'optimization_findings',
      },
      {
        userId,
        projectId: projBeta.id,
        title: 'Shared NAT Gateway coupling flagged in Project Beta',
        description:
          'nat-beta-shared-01 serves both Project Beta and EcoTrack. Automatically safeguarded in Blast-Radius matrix.',
        severity: 'info',
        category: 'budget_warnings',
      },
    ]);

    await tx.insert(auditLogs).values({
      userId,
      projectId: null,
      action: 'DEMO_WORKSPACE_INITIALIZED',
      details: {
        isDemo: true,
        projectsSeeded: [ecoTrack.name, projAlpha.name, projBeta.name, projGamma.name],
      },
    });

    return [ecoTrack, projAlpha, projBeta, projGamma];
  });
}

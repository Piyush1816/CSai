import crypto from 'crypto';
import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  awsConnections,
  awsSyncHistory,
  projects,
  projectResources,
  costRecords,
  optimizationFindings,
  notifications,
  notificationPreferences,
  auditLogs,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  assumeCrossAccountRole,
  fetchLiveAwsDiscovery,
  getIamPolicyTemplates,
  validateRoleArn,
} from '../services/awsService.ts';
import {
  calculateBudgetMetrics,
  checkDataFreshness,
  deduplicateResources,
  roundCurrency,
} from '../services/budgetEngine.ts';
import { ensureDemoWorkspaceForUser } from '../services/demoSeed.ts';

const router = Router();
router.use(
  ['/aws', '/demo', '/analytics', '/notifications', '/audit-logs', '/reports'],
  requireAuth
);

const connectAwsSchema = z.object({
  roleArn: z.string().trim().min(20),
  externalId: z.string().trim().min(6).max(120),
  region: z.string().trim().min(4).max(30).default('us-east-1'),
  permissionScope: z.enum(['read_only', 'scoped_protection']).default('read_only'),
});

router.get('/aws/iam-templates', (req: AuthRequest, res) => {
  const externalId = `cloudshield-ext-${req.user!.id}-${crypto
    .createHash('sha256')
    .update(req.user!.uid)
    .digest('hex')
    .slice(0, 12)}`;
  const templates = getIamPolicyTemplates(externalId);
  return res.json({ externalId, templates });
});

router.post('/aws/connect', async (req: AuthRequest, res) => {
  try {
    const parsed = connectAwsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid AWS role parameters.' });
    }

    const { valid, accountId } = validateRoleArn(parsed.data.roleArn);
    if (!valid || !accountId) {
      return res.status(400).json({
        error:
          'Invalid IAM Role ARN format. Expected arn:aws:iam::<12-digit-account-id>:role/<RoleName>. Never submit permanent access keys.',
      });
    }

    try {
      await assumeCrossAccountRole(parsed.data.roleArn, parsed.data.externalId, parsed.data.region);
    } catch (stsErr: unknown) {
      const msg = stsErr instanceof Error ? stsErr.message : 'STS AssumeRole handshake failed.';
      await db.insert(notifications).values({
        userId: req.user!.id,
        projectId: null,
        title: 'AWS Cross-Account Role Verification Failed',
        description: `Could not assume ${parsed.data.roleArn}: ${msg}`,
        severity: 'warning',
        category: 'aws_errors',
      });
      return res.status(422).json({
        error: `Unable to assume IAM role via AWS STS: ${msg}. Verify your Trust Policy External ID and host AWS credentials, or use the isolated Demo Mode.`,
        verified: false,
      });
    }

    const [connection] = await db
      .insert(awsConnections)
      .values({
        userId: req.user!.id,
        accountIdentifier: accountId,
        roleArn: parsed.data.roleArn,
        externalIdReference: parsed.data.externalId,
        region: parsed.data.region,
        connectionStatus: 'connected',
        permissionScope: parsed.data.permissionScope,
        isDemo: false,
        lastSyncAt: null,
      })
      .returning();

    await db.insert(auditLogs).values({
      userId: req.user!.id,
      projectId: null,
      action: 'AWS_ACCOUNT_CONNECTED',
      details: {
        accountIdentifier: accountId,
        region: parsed.data.region,
        permissionScope: parsed.data.permissionScope,
      },
    });

    return res.status(201).json({ connection, verified: true });
  } catch (error) {
    console.error('AWS connect error:', error);
    return res.status(500).json({ error: 'Unable to save AWS connection.' });
  }
});

router.get('/aws/connections', async (req: AuthRequest, res) => {
  try {
    const connections = await db
      .select()
      .from(awsConnections)
      .where(eq(awsConnections.userId, req.user!.id))
      .orderBy(desc(awsConnections.createdAt));

    const connIds = connections.map((c) => c.id);
    const history =
      connIds.length > 0
        ? await db
            .select()
            .from(awsSyncHistory)
            .where(inArray(awsSyncHistory.awsConnectionId, connIds))
            .orderBy(desc(awsSyncHistory.syncedAt))
            .limit(20)
        : [];

    const enriched = connections.map((c) => ({
      ...c,
      freshness: checkDataFreshness(c.lastSyncAt),
      syncHistory: history.filter((h) => h.awsConnectionId === c.id).slice(0, 6),
    }));

    return res.json({ connections: enriched });
  } catch (error) {
    console.error('Failed to list AWS connections:', error);
    return res.status(500).json({ error: 'Unable to load AWS connections.' });
  }
});

router.post('/aws/sync', async (req: AuthRequest, res) => {
  try {
    const connectionId = Number(req.body?.connectionId);
    const rows = await db
      .select()
      .from(awsConnections)
      .where(and(eq(awsConnections.id, connectionId), eq(awsConnections.userId, req.user!.id)))
      .limit(1);

    const conn = rows[0];
    if (!conn) return res.status(404).json({ error: 'AWS connection not found.' });

    if (conn.isDemo) {
      await db
        .update(awsConnections)
        .set({ lastSyncAt: new Date() })
        .where(eq(awsConnections.id, conn.id));

      const [syncLog] = await db
        .insert(awsSyncHistory)
        .values({
          awsConnectionId: conn.id,
          status: 'completed_demo',
          resourcesDiscovered: 12,
          costRecordsSynced: 56,
          dataFreshnessNote:
            'DEMO MODE REFRESH: Re-verified simulated EC2, RDS, EBS, and Cost Explorer telemetry. Never mixed with live AWS accounts.',
        })
        .returning();

      return res.json({ synced: true, isDemo: true, syncLog });
    }

    try {
      const discovery = await fetchLiveAwsDiscovery(
        conn.roleArn,
        conn.externalIdReference,
        conn.region
      );
      const uniqueResources = deduplicateResources(discovery.discoveredResources);

      const userProjects = await db
        .select()
        .from(projects)
        .where(and(eq(projects.userId, req.user!.id), eq(projects.isDemo, false)));

      let mappedResources = 0;
      let mappedCosts = 0;

      if (userProjects.length > 0) {
        const byName = new Map(userProjects.map((p) => [p.name.toLowerCase(), p]));
        const fallbackProject = userProjects[0];

        for (const resItem of uniqueResources) {
          const tagProjectName = resItem.tags['Project']?.toLowerCase();
          const targetProject = (tagProjectName && byName.get(tagProjectName)) || fallbackProject;

          await db
            .insert(projectResources)
            .values({
              projectId: targetProject.id,
              awsConnectionId: conn.id,
              resourceIdentifier: resItem.resourceIdentifier,
              resourceName: resItem.resourceName,
              resourceType: resItem.resourceType,
              awsService: resItem.awsService,
              region: resItem.region,
              tags: resItem.tags,
              criticality: resItem.criticality,
              lifecycleStatus: resItem.lifecycleStatus,
              estimatedMonthlyCost: resItem.estimatedMonthlyCost,
              cpuUtilization: resItem.cpuUtilization,
              isShared: false,
            })
            .onConflictDoUpdate({
              target: [projectResources.projectId, projectResources.resourceIdentifier],
              set: {
                lifecycleStatus: resItem.lifecycleStatus,
                cpuUtilization: resItem.cpuUtilization,
                tags: resItem.tags,
                lastSeenAt: new Date(),
              },
            });
          mappedResources++;
        }

        for (const cost of discovery.costEntries) {
          await db.insert(costRecords).values({
            projectId: fallbackProject.id,
            resourceIdentifier: 'aws-service-aggregate',
            awsService: cost.awsService,
            usageDate: cost.usageDate,
            actualCost: cost.actualCost,
            currency: cost.currency,
            dataSource: 'aws_cost_explorer',
          });
          mappedCosts++;
        }
      }

      await db
        .update(awsConnections)
        .set({ lastSyncAt: new Date(), connectionStatus: 'connected' })
        .where(eq(awsConnections.id, conn.id));

      const [syncLog] = await db
        .insert(awsSyncHistory)
        .values({
          awsConnectionId: conn.id,
          status: 'completed',
          resourcesDiscovered: mappedResources,
          costRecordsSynced: mappedCosts,
          dataFreshnessNote: discovery.dataFreshnessNote,
        })
        .returning();

      return res.json({ synced: true, isDemo: false, syncLog });
    } catch (syncErr: unknown) {
      const msg = syncErr instanceof Error ? syncErr.message : 'AWS sync error';
      await db.insert(awsSyncHistory).values({
        awsConnectionId: conn.id,
        status: 'failed',
        resourcesDiscovered: 0,
        costRecordsSynced: 0,
        dataFreshnessNote: 'Synchronization failed.',
        errorMessage: msg,
      });
      await db.insert(notifications).values({
        userId: req.user!.id,
        projectId: null,
        title: `AWS Sync Failed (${conn.accountIdentifier})`,
        description: msg,
        severity: 'warning',
        category: 'aws_errors',
      });
      return res.status(500).json({ error: `AWS synchronization failed: ${msg}` });
    }
  } catch (error) {
    console.error('AWS sync route failed:', error);
    return res.status(500).json({ error: 'Unable to synchronize AWS account.' });
  }
});

router.get('/aws/resources', async (req: AuthRequest, res) => {
  try {
    const userProjects = await db.select().from(projects).where(eq(projects.userId, req.user!.id));
    if (userProjects.length === 0) return res.json({ resources: [] });

    const projMap = new Map(userProjects.map((p) => [p.id, p]));
    const resources = await db
      .select()
      .from(projectResources)
      .where(inArray(projectResources.projectId, userProjects.map((p) => p.id)));

    return res.json({
      resources: resources.map((r) => ({
        ...r,
        projectName: projMap.get(r.projectId)?.name ?? 'Unknown',
        isDemo: projMap.get(r.projectId)?.isDemo ?? false,
      })),
    });
  } catch (error) {
    console.error('Failed to list AWS resources:', error);
    return res.status(500).json({ error: 'Unable to load resources.' });
  }
});

router.get('/aws/costs', async (req: AuthRequest, res) => {
  try {
    const userProjects = await db.select().from(projects).where(eq(projects.userId, req.user!.id));
    if (userProjects.length === 0) return res.json({ costs: [] });

    const rows = await db
      .select()
      .from(costRecords)
      .where(inArray(costRecords.projectId, userProjects.map((p) => p.id)))
      .orderBy(desc(costRecords.usageDate))
      .limit(500);

    return res.json({ costs: rows });
  } catch (error) {
    console.error('Failed to list AWS costs:', error);
    return res.status(500).json({ error: 'Unable to load cost records.' });
  }
});

router.post('/demo/initialize', async (req: AuthRequest, res) => {
  try {
    const seeded = await ensureDemoWorkspaceForUser(req.user!.id, req.user!.name);
    return res.json({ initialized: true, count: seeded.length });
  } catch (error) {
    console.error('Demo init error:', error);
    return res.status(500).json({ error: 'Unable to initialize demo workspace.' });
  }
});

router.get('/analytics/overview', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const userProjects = await db.select().from(projects).where(eq(projects.userId, userId));
    const ids = userProjects.map((p) => p.id);

    const [allCosts, allResources, allFindings, recentNotifications, connections] =
      await Promise.all([
        ids.length ? db.select().from(costRecords).where(inArray(costRecords.projectId, ids)) : [],
        ids.length
          ? db.select().from(projectResources).where(inArray(projectResources.projectId, ids))
          : [],
        ids.length
          ? db.select().from(optimizationFindings).where(inArray(optimizationFindings.projectId, ids))
          : [],
        db
          .select()
          .from(notifications)
          .where(eq(notifications.userId, userId))
          .orderBy(desc(notifications.createdAt))
          .limit(8),
        db.select().from(awsConnections).where(eq(awsConnections.userId, userId)),
      ]);

    let totalMonthlyBudget = 0;
    let totalActualSpend = 0;
    let totalForecastSpend = 0;
    let warningCount = 0;
    let criticalCount = 0;
    let protectedCount = 0;

    const projectSummaries = userProjects.map((proj) => {
      const pCosts = allCosts.filter((c) => c.projectId === proj.id);
      const actualSpend = roundCurrency(pCosts.reduce((sum, c) => sum + c.actualCost, 0));
      const daysObserved = Math.max(1, new Set(pCosts.map((c) => c.usageDate)).size || 14);
      const metrics = calculateBudgetMetrics({
        monthlyBudget: proj.monthlyBudget,
        actualSpend,
        currency: proj.currency,
        daysElapsed: daysObserved,
        protectionThreshold: proj.protectionThreshold,
      });

      const effectiveStatus = proj.status === 'protected' ? 'protected' : metrics.computedStatus;

      totalMonthlyBudget += proj.monthlyBudget;
      totalActualSpend += metrics.actualSpend;
      totalForecastSpend += metrics.forecastMonthlySpend;
      if (effectiveStatus === 'warning') warningCount++;
      if (effectiveStatus === 'critical') criticalCount++;
      if (effectiveStatus === 'protected') protectedCount++;

      const pRes = allResources.filter((r) => r.projectId === proj.id);
      const pFindings = allFindings.filter((f) => f.projectId === proj.id && f.status === 'open');

      return {
        id: proj.id,
        name: proj.name,
        description: proj.description,
        environment: proj.environment,
        criticality: proj.criticality,
        protectionMode: proj.protectionMode,
        status: effectiveStatus,
        isDemo: proj.isDemo,
        monthlyBudget: proj.monthlyBudget,
        actualSpend: metrics.actualSpend,
        forecastMonthlySpend: metrics.forecastMonthlySpend,
        percentageConsumed: metrics.percentageConsumed,
        remainingBudget: metrics.remainingBudget,
        resourceCount: pRes.length,
        activeResourceCount: pRes.filter((r) => r.lifecycleStatus === 'running').length,
        stoppedResourceCount: pRes.filter((r) => r.lifecycleStatus === 'stopped').length,
        estimatedSavings: roundCurrency(pFindings.reduce((s, f) => s + f.estimatedSavings, 0)),
      };
    });

    const totalEstimatedSavings = roundCurrency(
      allFindings
        .filter((f) => f.status === 'open')
        .reduce((sum, f) => sum + f.estimatedSavings, 0)
    );

    const latestSync =
      connections
        .map((c) => c.lastSyncAt)
        .filter(Boolean)
        .sort((a, b) => new Date(b!).getTime() - new Date(a!).getTime())[0] ?? null;

    return res.json({
      totals: {
        totalMonthlyBudget: roundCurrency(totalMonthlyBudget),
        totalActualSpend: roundCurrency(totalActualSpend),
        totalForecastSpend: roundCurrency(totalForecastSpend),
        registeredProjects: userProjects.length,
        warningProjects: warningCount,
        criticalProjects: criticalCount,
        protectedProjects: protectedCount,
        estimatedOptimizationSavings: totalEstimatedSavings,
        totalResources: allResources.length,
        stoppedResources: allResources.filter((r) => r.lifecycleStatus === 'stopped').length,
      },
      dataContext: {
        hasDemoProjects: userProjects.some((p) => p.isDemo),
        hasLiveProjects: userProjects.some((p) => !p.isDemo),
        freshness: checkDataFreshness(latestSync),
      },
      projects: projectSummaries,
      recentNotifications,
    });
  } catch (error) {
    console.error('Overview analytics error:', error);
    return res.status(500).json({ error: 'Unable to compute command centre overview.' });
  }
});

router.get('/analytics/project-comparison', async (req: AuthRequest, res) => {
  try {
    const userProjects = await db.select().from(projects).where(eq(projects.userId, req.user!.id));
    const ids = userProjects.map((p) => p.id);
    const allCosts = ids.length
      ? await db.select().from(costRecords).where(inArray(costRecords.projectId, ids))
      : [];

    const comparison = userProjects.map((p) => {
      const pCosts = allCosts.filter((c) => c.projectId === p.id);
      const actualSpend = roundCurrency(pCosts.reduce((s, c) => s + c.actualCost, 0));
      const days = Math.max(1, new Set(pCosts.map((c) => c.usageDate)).size || 14);
      const metrics = calculateBudgetMetrics({
        monthlyBudget: p.monthlyBudget,
        actualSpend,
        currency: p.currency,
        daysElapsed: days,
        protectionThreshold: p.protectionThreshold,
      });
      return {
        projectId: p.id,
        name: p.name,
        monthlyBudget: p.monthlyBudget,
        actualSpend: metrics.actualSpend,
        forecastSpend: metrics.forecastMonthlySpend,
        percentageConsumed: metrics.percentageConsumed,
        status: p.status === 'protected' ? 'protected' : metrics.computedStatus,
        isDemo: p.isDemo,
      };
    });

    return res.json({ comparison });
  } catch (error) {
    console.error('Project comparison error:', error);
    return res.status(500).json({ error: 'Unable to compare projects.' });
  }
});

router.get('/analytics/blast-radius', async (req: AuthRequest, res) => {
  try {
    const userProjects = await db.select().from(projects).where(eq(projects.userId, req.user!.id));
    const ids = userProjects.map((p) => p.id);
    const allResources = ids.length
      ? await db.select().from(projectResources).where(inArray(projectResources.projectId, ids))
      : [];

    const nodes: Array<{
      id: string;
      label: string;
      category: 'project' | 'compute' | 'database' | 'storage' | 'networking' | 'shared';
      projectId?: number;
      status: string;
      criticality: string;
      isShared?: boolean;
      cost?: number;
    }> = [];

    const edges: Array<{
      source: string;
      target: string;
      relationship: string;
      verified: boolean;
    }> = [];

    const resourceIdToNodeId = new Map<string, string>();
    const projectMap = new Map(userProjects.map((p) => [p.id, p]));

    for (const proj of userProjects) {
      nodes.push({
        id: `project:${proj.id}`,
        label: proj.name,
        category: 'project',
        projectId: proj.id,
        status: proj.status,
        criticality: proj.criticality,
        cost: proj.monthlyBudget,
      });
    }

    for (const resItem of allResources) {
      const nodeId = `res:${resItem.resourceIdentifier}`;
      resourceIdToNodeId.set(resItem.resourceIdentifier, nodeId);

      let category: 'compute' | 'database' | 'storage' | 'networking' | 'shared' = 'compute';
      if (resItem.isShared) category = 'shared';
      else if (resItem.resourceType.includes('RDS') || resItem.awsService.includes('RDS'))
        category = 'database';
      else if (resItem.resourceType.includes('EBS') || resItem.resourceType.includes('S3'))
        category = 'storage';
      else if (resItem.resourceType.includes('NAT') || resItem.resourceType.includes('LOAD_BALANCER'))
        category = 'networking';

      if (!nodes.some((n) => n.id === nodeId)) {
        nodes.push({
          id: nodeId,
          label: resItem.resourceName,
          category,
          projectId: resItem.projectId,
          status: resItem.lifecycleStatus,
          criticality: resItem.criticality,
          isShared: resItem.isShared,
          cost: resItem.estimatedMonthlyCost,
        });
      }

      edges.push({
        source: `project:${resItem.projectId}`,
        target: nodeId,
        relationship: 'owns_resource',
        verified: true,
      });
    }

    for (const resItem of allResources) {
      const sourceNodeId = `res:${resItem.resourceIdentifier}`;
      for (const dep of resItem.dependencies ?? []) {
        const targetNodeId = resourceIdToNodeId.get(dep.target) || `res:${dep.target}`;
        if (!nodes.some((n) => n.id === targetNodeId)) {
          nodes.push({
            id: targetNodeId,
            label: dep.target,
            category: 'storage',
            status: 'running',
            criticality: 'medium',
          });
        }
        edges.push({
          source: sourceNodeId,
          target: targetNodeId,
          relationship: dep.type,
          verified: dep.verified,
        });
      }
    }

    const sharedImpacts = userProjects.map((proj) => {
      const pRes = allResources.filter((r) => r.projectId === proj.id);
      const sharedOwned = pRes.filter((r) => r.isShared).map((r) => r.resourceIdentifier);
      const referencedTargets = new Set(
        pRes.flatMap((r) => (r.dependencies ?? []).map((d) => d.target))
      );

      const affectedProjects = new Set<string>();
      for (const other of allResources) {
        if (other.projectId === proj.id) continue;
        const otherProjName = projectMap.get(other.projectId)?.name;
        if (!otherProjName) continue;
        const dependsOnOurShared = (other.dependencies ?? []).some((d) =>
          sharedOwned.includes(d.target)
        );
        const sharesTargetWithUs = (other.dependencies ?? []).some((d) =>
          referencedTargets.has(d.target)
        );
        if (dependsOnOurShared || sharesTargetWithUs || referencedTargets.has(other.resourceIdentifier)) {
          affectedProjects.add(otherProjName);
        }
      }

      const recommendations: string[] = [];
      if (sharedOwned.length > 0) {
        recommendations.push(
          `Isolate shared resources (${sharedOwned.join(', ')}) into a dedicated AWS Shared Services account using AWS Organizations.`
        );
      }
      if (affectedProjects.size > 0) {
        recommendations.push(
          `Enable explicit protected-resource allowlists so financial actions on ${proj.name} cannot disrupt ${Array.from(affectedProjects).join(', ')}.`
        );
      }
      if (recommendations.length === 0) {
        recommendations.push(
          `${proj.name} has low blast-radius coupling. Maintain dedicated IAM roles and Project cost-allocation tags.`
        );
      }

      return {
        projectId: proj.id,
        projectName: proj.name,
        status: proj.status,
        sharedResourcesOwned: sharedOwned,
        connectedProjects: Array.from(affectedProjects),
        riskScore: sharedOwned.length > 0 ? 'high' : affectedProjects.size > 0 ? 'medium' : 'low',
        recommendations,
      };
    });

    return res.json({ nodes, edges, sharedImpacts });
  } catch (error) {
    console.error('Blast radius analysis failed:', error);
    return res.status(500).json({ error: 'Unable to compute cross-project blast radius.' });
  }
});

router.get('/notifications', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.user!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    const [prefs] = await db
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, req.user!.id))
      .limit(1);

    return res.json({ notifications: rows, preferences: prefs ?? null });
  } catch (error) {
    console.error('Failed to load notifications:', error);
    return res.status(500).json({ error: 'Unable to load notifications.' });
  }
});

router.put('/notifications/:id/read', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [updated] = await db
      .update(notifications)
      .set({ readStatus: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.user!.id)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Notification not found.' });
    return res.json({ notification: updated });
  } catch (error) {
    console.error('Failed to mark notification read:', error);
    return res.status(500).json({ error: 'Unable to update notification.' });
  }
});

router.put('/notifications/preferences', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      budgetWarnings: z.boolean().optional(),
      criticalAlerts: z.boolean().optional(),
      optimizationFindings: z.boolean().optional(),
      protectionActions: z.boolean().optional(),
      restorationUpdates: z.boolean().optional(),
      awsErrors: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid preference settings.' });

    const [updated] = await db
      .insert(notificationPreferences)
      .values({ userId: req.user!.id, ...parsed.data })
      .onConflictDoUpdate({
        target: notificationPreferences.userId,
        set: { ...parsed.data, updatedAt: new Date() },
      })
      .returning();

    return res.json({ preferences: updated });
  } catch (error) {
    console.error('Failed to save notification preferences:', error);
    return res.status(500).json({ error: 'Unable to save preferences.' });
  }
});

router.get('/audit-logs', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.userId, req.user!.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);
    return res.json({ auditLogs: rows });
  } catch (error) {
    console.error('Failed to load audit logs:', error);
    return res.status(500).json({ error: 'Unable to fetch audit trail.' });
  }
});

router.get('/reports/export.csv', async (req: AuthRequest, res) => {
  try {
    const userProjects = await db.select().from(projects).where(eq(projects.userId, req.user!.id));
    const ids = userProjects.map((p) => p.id);
    const [allCosts, allFindings] = await Promise.all([
      ids.length ? db.select().from(costRecords).where(inArray(costRecords.projectId, ids)) : [],
      ids.length
        ? db.select().from(optimizationFindings).where(inArray(optimizationFindings.projectId, ids))
        : [],
    ]);

    const csvEscape = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const header = [
      'Project ID',
      'Project Name',
      'Data Context',
      'Environment',
      'Criticality',
      'Protection Mode',
      'Status',
      'Monthly Budget (USD)',
      'Actual Spend (USD)',
      'Consumed (%)',
      'Forecast Spend (USD)',
      'Open Est. Savings (USD)',
    ].join(',');

    const lines = userProjects.map((p) => {
      const pCosts = allCosts.filter((c) => c.projectId === p.id);
      const actual = roundCurrency(pCosts.reduce((s, c) => s + c.actualCost, 0));
      const days = Math.max(1, new Set(pCosts.map((c) => c.usageDate)).size || 14);
      const metrics = calculateBudgetMetrics({
        monthlyBudget: p.monthlyBudget,
        actualSpend: actual,
        currency: p.currency,
        daysElapsed: days,
        protectionThreshold: p.protectionThreshold,
      });
      const savings = roundCurrency(
        allFindings
          .filter((f) => f.projectId === p.id && f.status === 'open')
          .reduce((s, f) => s + f.estimatedSavings, 0)
      );

      return [
        p.id,
        p.name,
        p.isDemo ? 'DEMO_SIMULATED' : 'CONNECTED_AWS',
        p.environment,
        p.criticality,
        p.protectionMode,
        p.status === 'protected' ? 'protected' : metrics.computedStatus,
        p.monthlyBudget.toFixed(2),
        metrics.actualSpend.toFixed(2),
        metrics.percentageConsumed.toFixed(1),
        metrics.forecastMonthlySpend.toFixed(2),
        savings.toFixed(2),
      ]
        .map(csvEscape)
        .join(',');
    });

    const csv = [header, ...lines].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="cloudshield-monthly-report-${new Date().toISOString().slice(0, 10)}.csv"`
    );
    return res.send(csv);
  } catch (error) {
    console.error('CSV export error:', error);
    return res.status(500).json({ error: 'Unable to export monthly CSV report.' });
  }
});

export default router;

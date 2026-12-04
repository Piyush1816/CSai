import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  projects,
  projectResources,
  costRecords,
  budgetHistory,
  budgetAlerts,
  optimizationFindings,
  protectionPolicies,
  resourceActions,
  notifications,
  auditLogs,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  calculateBudgetMetrics,
  calculateUnallocatedSpend,
  detectForgottenResources,
  roundCurrency,
} from '../services/budgetEngine.ts';

const router = Router();
router.use(requireAuth);

const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).optional().default(''),
  monthlyBudget: z.number().positive('Monthly budget must be greater than 0'),
  currency: z.string().trim().length(3).optional().default('USD'),
  environment: z.enum(['production', 'staging', 'development', 'sandbox']).optional().default('production'),
  criticality: z.enum(['low', 'medium', 'high', 'production-critical']).optional().default('medium'),
  protectionMode: z.enum(['MONITOR', 'ASSISTED', 'AUTONOMOUS']).optional().default('ASSISTED'),
  protectionThreshold: z.number().int().min(100).max(300).optional().default(130),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).optional().default([]),
  isDemo: z.boolean().optional().default(false),
});

const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(500).optional(),
  monthlyBudget: z.number().positive().optional(),
  environment: z.enum(['production', 'staging', 'development', 'sandbox']).optional(),
  criticality: z.enum(['low', 'medium', 'high', 'production-critical']).optional(),
  protectionMode: z.enum(['MONITOR', 'ASSISTED', 'AUTONOMOUS']).optional(),
  protectionThreshold: z.number().int().min(100).max(300).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
});

const updateBudgetSchema = z.object({
  monthlyBudget: z.number().positive('Monthly budget must be positive'),
  reason: z.string().trim().min(3, 'Please provide a reason for this budget change').max(300),
  isTemporaryException: z.boolean().optional().default(false),
});

const simulateSpendSchema = z.object({
  targetPercentage: z.number().min(10).max(250).optional(),
  additionalAmount: z.number().positive().max(10000).optional(),
  awsService: z.string().trim().min(2).max(60).optional().default('Amazon EC2'),
});

const createResourceSchema = z.object({
  resourceIdentifier: z.string().trim().min(3).max(120),
  resourceName: z.string().trim().min(2).max(120),
  resourceType: z.string().trim().min(2).max(40),
  awsService: z.string().trim().min(2).max(60),
  region: z.string().trim().min(3).max(30).default('us-east-1'),
  criticality: z.enum(['low', 'medium', 'high', 'production-critical']).default('medium'),
  estimatedMonthlyCost: z.number().min(0).default(0),
  cpuUtilization: z.number().min(0).max(100).default(15),
  isShared: z.boolean().default(false),
  tags: z.record(z.string(), z.string()).optional().default({}),
});

export async function getOwnedProject(projectId: number, userId: number) {
  if (!Number.isInteger(projectId) || projectId <= 0) return null;
  const rows = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getProjectSpendSummary(projectId: number) {
  const costs = await db
    .select()
    .from(costRecords)
    .where(eq(costRecords.projectId, projectId))
    .orderBy(costRecords.usageDate);

  const totalActual = roundCurrency(costs.reduce((sum, c) => sum + c.actualCost, 0));
  const byDateMap = new Map<string, number>();
  const byServiceMap = new Map<string, number>();
  const byResourceMap = new Map<string, { cost: number; service: string }>();

  for (const row of costs) {
    byDateMap.set(row.usageDate, roundCurrency((byDateMap.get(row.usageDate) ?? 0) + row.actualCost));
    byServiceMap.set(
      row.awsService,
      roundCurrency((byServiceMap.get(row.awsService) ?? 0) + row.actualCost)
    );
    const prev = byResourceMap.get(row.resourceIdentifier);
    byResourceMap.set(row.resourceIdentifier, {
      cost: roundCurrency((prev?.cost ?? 0) + row.actualCost),
      service: row.awsService,
    });
  }

  return {
    costs,
    totalActual,
    dailySeries: Array.from(byDateMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, actualCost]) => ({ date, actualCost })),
    serviceBreakdown: Array.from(byServiceMap.entries())
      .map(([service, actualCost]) => ({ service, actualCost }))
      .sort((a, b) => b.actualCost - a.actualCost),
    resourceBreakdown: Array.from(byResourceMap.entries())
      .map(([resourceIdentifier, info]) => ({
        resourceIdentifier,
        awsService: info.service,
        actualCost: info.cost,
      }))
      .sort((a, b) => b.actualCost - a.actualCost),
    daysObserved: Math.max(1, byDateMap.size),
  };
}

router.get('/', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const userProjects = await db
      .select()
      .from(projects)
      .where(eq(projects.userId, userId))
      .orderBy(desc(projects.createdAt));

    if (userProjects.length === 0) return res.json({ projects: [] });

    const ids = userProjects.map((p) => p.id);
    const [allCosts, allResources, allFindings, allPolicies] = await Promise.all([
      db.select().from(costRecords).where(inArray(costRecords.projectId, ids)),
      db.select().from(projectResources).where(inArray(projectResources.projectId, ids)),
      db.select().from(optimizationFindings).where(inArray(optimizationFindings.projectId, ids)),
      db.select().from(protectionPolicies).where(inArray(protectionPolicies.projectId, ids)),
    ]);

    const enriched = userProjects.map((proj) => {
      const pCosts = allCosts.filter((c) => c.projectId === proj.id);
      const pResources = allResources.filter((r) => r.projectId === proj.id);
      const pFindings = allFindings.filter((f) => f.projectId === proj.id && f.status === 'open');
      const policy = allPolicies.find((pol) => pol.projectId === proj.id);

      const actualSpend = roundCurrency(pCosts.reduce((sum, c) => sum + c.actualCost, 0));
      const daysElapsed = Math.max(1, new Set(pCosts.map((c) => c.usageDate)).size || 14);

      const metrics = calculateBudgetMetrics({
        monthlyBudget: proj.monthlyBudget,
        actualSpend,
        currency: proj.currency,
        daysElapsed,
        protectionThreshold: policy?.thresholdPercentage ?? proj.protectionThreshold,
        warningThresholds: policy?.warningThresholds ?? [50, 75, 90, 100, 120, 130],
      });

      return {
        ...proj,
        status: proj.status === 'protected' ? 'protected' : metrics.computedStatus,
        metrics,
        resourceCount: pResources.length,
        activeResourceCount: pResources.filter((r) => r.lifecycleStatus === 'running').length,
        stoppedResourceCount: pResources.filter((r) => r.lifecycleStatus === 'stopped').length,
        openFindingsCount: pFindings.length,
        estimatedSavings: roundCurrency(pFindings.reduce((sum, f) => sum + f.estimatedSavings, 0)),
      };
    });

    return res.json({ projects: enriched });
  } catch (error) {
    console.error('Failed to list projects:', error);
    return res.status(500).json({ error: 'Failed to retrieve projects.' });
  }
});

router.post('/', async (req: AuthRequest, res) => {
  try {
    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project data.' });
    }
    const userId = req.user!.id;

    const created = await db.transaction(async (tx) => {
      const [proj] = await tx
        .insert(projects)
        .values({
          userId,
          name: parsed.data.name,
          description: parsed.data.description,
          monthlyBudget: roundCurrency(parsed.data.monthlyBudget),
          currency: parsed.data.currency.toUpperCase(),
          environment: parsed.data.environment,
          criticality: parsed.data.criticality,
          protectionMode: parsed.data.protectionMode,
          protectionThreshold: parsed.data.protectionThreshold,
          status: 'healthy',
          tags: parsed.data.tags,
          isDemo: parsed.data.isDemo,
        })
        .returning();

      await tx.insert(protectionPolicies).values({
        projectId: proj.id,
        protectionMode: parsed.data.protectionMode,
        thresholdPercentage: parsed.data.protectionThreshold,
        warningThresholds: [50, 75, 90, 100, 120, 130],
        allowedResourceTypes: ['EC2_NON_PROD', 'EC2_DEV', 'EC2_STAGING', 'IDLE_COMPUTE'],
        protectedResources: [],
        autoActionEnabled: parsed.data.protectionMode === 'AUTONOMOUS',
      });

      await tx.insert(auditLogs).values({
        userId,
        projectId: proj.id,
        action: 'PROJECT_CREATED',
        details: {
          name: proj.name,
          monthlyBudget: proj.monthlyBudget,
          protectionMode: proj.protectionMode,
          isDemo: proj.isDemo,
        },
      });

      return proj;
    });

    return res.status(201).json({ project: created });
  } catch (error) {
    console.error('Failed to create project:', error);
    return res.status(500).json({ error: 'Unable to create project.' });
  }
});

router.get('/:id', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const [spendSummary, resources, history, alerts, findings, policyRows, actions] =
      await Promise.all([
        getProjectSpendSummary(projectId),
        db.select().from(projectResources).where(eq(projectResources.projectId, projectId)),
        db
          .select()
          .from(budgetHistory)
          .where(eq(budgetHistory.projectId, projectId))
          .orderBy(desc(budgetHistory.createdAt)),
        db
          .select()
          .from(budgetAlerts)
          .where(eq(budgetAlerts.projectId, projectId))
          .orderBy(desc(budgetAlerts.createdAt)),
        db
          .select()
          .from(optimizationFindings)
          .where(eq(optimizationFindings.projectId, projectId))
          .orderBy(desc(optimizationFindings.createdAt)),
        db
          .select()
          .from(protectionPolicies)
          .where(eq(protectionPolicies.projectId, projectId))
          .limit(1),
        db
          .select()
          .from(resourceActions)
          .where(eq(resourceActions.projectId, projectId))
          .orderBy(desc(resourceActions.createdAt)),
      ]);

    const policy = policyRows[0] ?? null;
    const metrics = calculateBudgetMetrics({
      monthlyBudget: project.monthlyBudget,
      actualSpend: spendSummary.totalActual,
      currency: project.currency,
      daysElapsed: spendSummary.daysObserved,
      protectionThreshold: policy?.thresholdPercentage ?? project.protectionThreshold,
      warningThresholds: policy?.warningThresholds ?? [50, 75, 90, 100, 120, 130],
    });

    const taggedIds = new Set(
      resources.filter((r) => r.tags && Boolean(r.tags['Project'])).map((r) => r.resourceIdentifier)
    );
    const unallocatedSpend = calculateUnallocatedSpend(
      spendSummary.costs.map((c) => ({
        resourceIdentifier: c.resourceIdentifier,
        actualCost: c.actualCost,
      })),
      taggedIds
    );

    return res.json({
      project: {
        ...project,
        status: project.status === 'protected' ? 'protected' : metrics.computedStatus,
      },
      metrics,
      unallocatedSpend,
      dailySeries: spendSummary.dailySeries,
      serviceBreakdown: spendSummary.serviceBreakdown,
      resourceBreakdown: spendSummary.resourceBreakdown,
      resources,
      budgetHistory: history,
      alerts,
      findings,
      forgottenCandidates: detectForgottenResources(resources),
      policy,
      actions,
    });
  } catch (error) {
    console.error('Failed to fetch project detail:', error);
    return res.status(500).json({ error: 'Unable to load project details.' });
  }
});

router.put('/:id', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const parsed = updateProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload.' });
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(projects)
        .set({
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
          ...(parsed.data.monthlyBudget !== undefined
            ? { monthlyBudget: roundCurrency(parsed.data.monthlyBudget) }
            : {}),
          ...(parsed.data.environment !== undefined ? { environment: parsed.data.environment } : {}),
          ...(parsed.data.criticality !== undefined ? { criticality: parsed.data.criticality } : {}),
          ...(parsed.data.protectionMode !== undefined
            ? { protectionMode: parsed.data.protectionMode }
            : {}),
          ...(parsed.data.protectionThreshold !== undefined
            ? { protectionThreshold: parsed.data.protectionThreshold }
            : {}),
          ...(parsed.data.tags !== undefined ? { tags: parsed.data.tags } : {}),
          updatedAt: new Date(),
        })
        .where(eq(projects.id, projectId))
        .returning();

      if (parsed.data.protectionMode || parsed.data.protectionThreshold) {
        await tx
          .update(protectionPolicies)
          .set({
            ...(parsed.data.protectionMode ? { protectionMode: parsed.data.protectionMode } : {}),
            ...(parsed.data.protectionThreshold
              ? { thresholdPercentage: parsed.data.protectionThreshold }
              : {}),
            ...(parsed.data.protectionMode
              ? { autoActionEnabled: parsed.data.protectionMode === 'AUTONOMOUS' }
              : {}),
          })
          .where(eq(protectionPolicies.projectId, projectId));
      }

      await tx.insert(auditLogs).values({
        userId: req.user!.id,
        projectId,
        action: 'PROJECT_UPDATED',
        details: parsed.data as Record<string, unknown>,
      });

      return row;
    });

    return res.json({ project: updated });
  } catch (error) {
    console.error('Failed to update project:', error);
    return res.status(500).json({ error: 'Unable to update project.' });
  }
});

router.delete('/:id', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    await db.transaction(async (tx) => {
      await tx.insert(auditLogs).values({
        userId: req.user!.id,
        projectId: null,
        action: 'PROJECT_DELETED',
        details: { deletedProjectId: projectId, projectName: project.name },
      });
      await tx.delete(projects).where(eq(projects.id, projectId));
    });

    return res.json({ deleted: true, projectId });
  } catch (error) {
    console.error('Failed to delete project:', error);
    return res.status(500).json({ error: 'Unable to delete project.' });
  }
});

router.get('/:id/budget', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const spendSummary = await getProjectSpendSummary(projectId);
    const metrics = calculateBudgetMetrics({
      monthlyBudget: project.monthlyBudget,
      actualSpend: spendSummary.totalActual,
      currency: project.currency,
      daysElapsed: spendSummary.daysObserved,
      protectionThreshold: project.protectionThreshold,
    });
    return res.json({ budget: metrics });
  } catch (error) {
    console.error('Failed to fetch budget:', error);
    return res.status(500).json({ error: 'Unable to load project budget.' });
  }
});

router.put('/:id/budget', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const parsed = updateBudgetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid budget payload.' });
    }

    const newBudget = roundCurrency(parsed.data.monthlyBudget);
    const spendSummary = await getProjectSpendSummary(projectId);
    const newMetrics = calculateBudgetMetrics({
      monthlyBudget: newBudget,
      actualSpend: spendSummary.totalActual,
      currency: project.currency,
      daysElapsed: spendSummary.daysObserved,
      protectionThreshold: project.protectionThreshold,
    });

    const result = await db.transaction(async (tx) => {
      const [updatedProject] = await tx
        .update(projects)
        .set({
          monthlyBudget: newBudget,
          status: project.status === 'protected' ? 'protected' : newMetrics.computedStatus,
          updatedAt: new Date(),
        })
        .where(eq(projects.id, projectId))
        .returning();

      const [revision] = await tx
        .insert(budgetHistory)
        .values({
          projectId,
          oldBudget: project.monthlyBudget,
          newBudget,
          reason: parsed.data.reason,
          approvedBy: req.user!.name,
          isTemporaryException: parsed.data.isTemporaryException,
        })
        .returning();

      await tx.insert(auditLogs).values({
        userId: req.user!.id,
        projectId,
        action: 'BUDGET_REVISED',
        details: {
          oldBudget: project.monthlyBudget,
          newBudget,
          reason: parsed.data.reason,
          isTemporaryException: parsed.data.isTemporaryException,
        },
      });

      await tx.insert(notifications).values({
        userId: req.user!.id,
        projectId,
        title: `Budget revised for ${project.name}`,
        description: `Monthly allocation updated from $${project.monthlyBudget} to $${newBudget}. Reason: ${parsed.data.reason}`,
        severity: 'info',
        category: 'budget_warnings',
      });

      return { updatedProject, revision };
    });

    return res.json({ project: result.updatedProject, revision: result.revision, metrics: newMetrics });
  } catch (error) {
    console.error('Failed to update budget:', error);
    return res.status(500).json({ error: 'Unable to revise budget.' });
  }
});

router.get('/:id/costs', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const daysParam = Math.min(90, Math.max(1, Number(req.query.days) || 30));
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - daysParam);
    const cutoffIso = cutoff.toISOString().slice(0, 10);

    const summary = await getProjectSpendSummary(projectId);
    return res.json({
      projectId,
      isDemo: project.isDemo,
      currency: project.currency,
      totalActual: summary.totalActual,
      dailySeries: summary.dailySeries.filter((d) => d.date >= cutoffIso),
      serviceBreakdown: summary.serviceBreakdown,
      resourceBreakdown: summary.resourceBreakdown,
    });
  } catch (error) {
    console.error('Failed to fetch costs:', error);
    return res.status(500).json({ error: 'Unable to fetch project costs.' });
  }
});

router.get('/:id/forecast', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const summary = await getProjectSpendSummary(projectId);
    const metrics = calculateBudgetMetrics({
      monthlyBudget: project.monthlyBudget,
      actualSpend: summary.totalActual,
      currency: project.currency,
      daysElapsed: summary.daysObserved,
      protectionThreshold: project.protectionThreshold,
    });

    return res.json({
      projectId,
      actualSpend: metrics.actualSpend,
      dailyAverage: metrics.dailyAverage,
      forecastMonthlySpend: metrics.forecastMonthlySpend,
      estimatedExhaustionDate: metrics.estimatedExhaustionDate,
      note: 'Forecast is calculated deterministically from observed daily burn rate and never triggers automated resource shutdown.',
    });
  } catch (error) {
    console.error('Failed to calculate forecast:', error);
    return res.status(500).json({ error: 'Unable to calculate forecast.' });
  }
});

router.get('/:id/budget-history', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const rows = await db
      .select()
      .from(budgetHistory)
      .where(eq(budgetHistory.projectId, projectId))
      .orderBy(desc(budgetHistory.createdAt));

    return res.json({ history: rows });
  } catch (error) {
    console.error('Failed to load budget history:', error);
    return res.status(500).json({ error: 'Unable to fetch budget history.' });
  }
});

router.post('/:id/resources', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const parsed = createResourceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid resource data.' });
    }

    const [created] = await db
      .insert(projectResources)
      .values({
        projectId,
        resourceIdentifier: parsed.data.resourceIdentifier,
        resourceName: parsed.data.resourceName,
        resourceType: parsed.data.resourceType,
        awsService: parsed.data.awsService,
        region: parsed.data.region,
        criticality: parsed.data.criticality,
        lifecycleStatus: 'running',
        estimatedMonthlyCost: roundCurrency(parsed.data.estimatedMonthlyCost),
        cpuUtilization: parsed.data.cpuUtilization,
        isShared: parsed.data.isShared,
        tags: { Project: project.name, ...parsed.data.tags },
      })
      .returning();

    await db.insert(auditLogs).values({
      userId: req.user!.id,
      projectId,
      action: 'RESOURCE_MAPPED',
      details: { resourceIdentifier: created.resourceIdentifier, awsService: created.awsService },
    });

    return res.status(201).json({ resource: created });
  } catch (error) {
    console.error('Failed to map resource:', error);
    return res.status(500).json({ error: 'Unable to map resource (identifier may already exist).' });
  }
});

router.put('/:id/findings/:findingId', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const findingId = Number(req.params.findingId);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const status = req.body?.status;
    if (!['approved', 'dismissed', 'applied'].includes(status)) {
      return res.status(400).json({ error: 'Status must be approved, dismissed, or applied.' });
    }

    const [updated] = await db
      .update(optimizationFindings)
      .set({ status })
      .where(
        and(eq(optimizationFindings.id, findingId), eq(optimizationFindings.projectId, projectId))
      )
      .returning();

    if (!updated) return res.status(404).json({ error: 'Optimization finding not found.' });

    await db.insert(auditLogs).values({
      userId: req.user!.id,
      projectId,
      action: `OPTIMIZATION_FINDING_${status.toUpperCase()}`,
      details: {
        findingId,
        resourceIdentifier: updated.resourceIdentifier,
        estimatedSavings: updated.estimatedSavings,
      },
    });

    return res.json({ finding: updated });
  } catch (error) {
    console.error('Failed to update finding:', error);
    return res.status(500).json({ error: 'Unable to update optimization finding.' });
  }
});

router.post('/:id/demo/simulate-spend', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    if (!project.isDemo) {
      return res.status(400).json({
        error: 'Spend simulation is strictly restricted to DEMO MODE projects and never touches connected AWS records.',
      });
    }

    const parsed = simulateSpendSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid simulation parameters.' });
    }

    const spendSummary = await getProjectSpendSummary(projectId);
    let delta = parsed.data.additionalAmount ?? 0;

    if (parsed.data.targetPercentage !== undefined) {
      const targetAmount = roundCurrency((project.monthlyBudget * parsed.data.targetPercentage) / 100);
      delta = roundCurrency(Math.max(1, targetAmount - spendSummary.totalActual));
    }
    if (delta <= 0) delta = roundCurrency(project.monthlyBudget * 0.15);

    const resources = await db
      .select()
      .from(projectResources)
      .where(eq(projectResources.projectId, projectId));
    const targetResourceId =
      resources.find((r) => r.lifecycleStatus === 'running')?.resourceIdentifier ||
      resources[0]?.resourceIdentifier ||
      'demo-compute-burst';

    const todayIso = new Date().toISOString().slice(0, 10);

    const result = await db.transaction(async (tx) => {
      await tx.insert(costRecords).values({
        projectId,
        resourceIdentifier: targetResourceId,
        awsService: parsed.data.awsService,
        usageDate: todayIso,
        actualCost: delta,
        currency: project.currency,
        dataSource: 'demo_simulated',
      });

      const newTotal = roundCurrency(spendSummary.totalActual + delta);
      const metrics = calculateBudgetMetrics({
        monthlyBudget: project.monthlyBudget,
        actualSpend: newTotal,
        currency: project.currency,
        daysElapsed: spendSummary.daysObserved,
        protectionThreshold: project.protectionThreshold,
      });

      const newStatus = project.status === 'protected' ? 'protected' : metrics.computedStatus;

      await tx
        .update(projects)
        .set({ status: newStatus, updatedAt: new Date() })
        .where(eq(projects.id, projectId));

      if (metrics.highestAlert) {
        await tx.insert(budgetAlerts).values({
          projectId,
          threshold: metrics.highestAlert.threshold,
          actualCost: newTotal,
          alertType: metrics.highestAlert.alertType,
          status: 'active',
        });

        await tx.insert(notifications).values({
          userId: req.user!.id,
          projectId,
          title: `DEMO SPIKE: ${project.name} — ${metrics.highestAlert.label}`,
          description: `Simulated +$${delta} surge brought actual spend to $${newTotal} (${metrics.percentageConsumed}% of $${project.monthlyBudget} budget).`,
          severity: metrics.highestAlert.severity,
          category: metrics.highestAlert.severity === 'critical' ? 'critical_alerts' : 'budget_warnings',
        });
      }

      await tx.insert(auditLogs).values({
        userId: req.user!.id,
        projectId,
        action: 'DEMO_SPEND_SIMULATED',
        details: {
          isSimulated: true,
          addedAmount: delta,
          newActualSpend: newTotal,
          percentageConsumed: metrics.percentageConsumed,
        },
      });

      return { newTotal, delta, metrics };
    });

    return res.json({ isSimulated: true, addedAmount: result.delta, metrics: result.metrics });
  } catch (error) {
    console.error('Demo spend simulation failed:', error);
    return res.status(500).json({ error: 'Unable to simulate spend spike.' });
  }
});

export default router;

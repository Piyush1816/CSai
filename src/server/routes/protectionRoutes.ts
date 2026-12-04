import crypto from 'crypto';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  awsConnections,
  budgetHistory,
  optimizationFindings,
  projectResources,
  projects,
  protectionPolicies,
  resourceActions,
  notifications,
  auditLogs,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { getOwnedProject, getProjectSpendSummary } from './projectRoutes.ts';
import { buildIsolatedProjectAIContext } from './aiRoutes.ts';
import {
  calculateRestorationEstimate,
  evaluateProtectionPlan,
  roundCurrency,
} from '../services/budgetEngine.ts';
import { executeEc2LifecycleAction } from '../services/awsService.ts';
import { generateRestorationGuidance } from '../services/geminiService.ts';

const router = Router();
router.use(requireAuth);

const updatePolicySchema = z.object({
  protectionMode: z.enum(['MONITOR', 'ASSISTED', 'AUTONOMOUS']).optional(),
  thresholdPercentage: z.number().int().min(100).max(300).optional(),
  warningThresholds: z.array(z.number().int().min(10).max(300)).optional(),
  allowedResourceTypes: z.array(z.string().trim().min(1).max(60)).optional(),
  protectedResources: z.array(z.string().trim().min(1).max(120)).optional(),
  autoActionEnabled: z.boolean().optional(),
});

const approveProtectionSchema = z.object({
  reason: z.string().trim().min(3).max(300).optional().default('Operator approved Budget Guard containment.'),
});

const restoreEstimateSchema = z.object({
  includeAiGuidance: z.boolean().optional().default(true),
});

const restoreApproveSchema = z.object({
  revisedBudget: z.number().positive().optional(),
  budgetReason: z.string().trim().max(300).optional(),
  isTemporaryException: z.boolean().optional().default(false),
  applyOpenOptimizations: z.boolean().optional().default(false),
  confirmedApproval: z.boolean(),
});

async function getOrCreatePolicy(projectId: number, fallbackMode = 'ASSISTED', fallbackThreshold = 130) {
  const existing = await db
    .select()
    .from(protectionPolicies)
    .where(eq(protectionPolicies.projectId, projectId))
    .limit(1);
  if (existing[0]) return existing[0];

  const [created] = await db
    .insert(protectionPolicies)
    .values({
      projectId,
      protectionMode: fallbackMode,
      thresholdPercentage: fallbackThreshold,
      warningThresholds: [50, 75, 90, 100, 120, 130],
      allowedResourceTypes: ['EC2_NON_PROD', 'EC2_DEV', 'EC2_STAGING', 'IDLE_COMPUTE'],
      protectedResources: [],
      autoActionEnabled: fallbackMode === 'AUTONOMOUS',
    })
    .returning();
  return created;
}

router.get('/:id/protection', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const [policy, actions, resources, spendSummary] = await Promise.all([
      getOrCreatePolicy(projectId, project.protectionMode, project.protectionThreshold),
      db
        .select()
        .from(resourceActions)
        .where(eq(resourceActions.projectId, projectId))
        .orderBy(desc(resourceActions.createdAt)),
      db.select().from(projectResources).where(eq(projectResources.projectId, projectId)),
      getProjectSpendSummary(projectId),
    ]);

    const evaluation = evaluateProtectionPlan({
      projectName: project.name,
      projectCriticality: project.criticality,
      monthlyBudget: project.monthlyBudget,
      actualSpend: spendSummary.totalActual,
      resources,
      policy,
    });

    return res.json({ policy, actions, evaluation });
  } catch (error) {
    console.error('Failed to load protection details:', error);
    return res.status(500).json({ error: 'Unable to load protection configuration.' });
  }
});

router.put('/:id/protection', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const parsed = updatePolicySchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message || 'Invalid protection policy.' });
    }

    await getOrCreatePolicy(projectId, project.protectionMode, project.protectionThreshold);

    const [updatedPolicy] = await db
      .update(protectionPolicies)
      .set({
        ...(parsed.data.protectionMode !== undefined
          ? { protectionMode: parsed.data.protectionMode }
          : {}),
        ...(parsed.data.thresholdPercentage !== undefined
          ? { thresholdPercentage: parsed.data.thresholdPercentage }
          : {}),
        ...(parsed.data.warningThresholds !== undefined
          ? { warningThresholds: parsed.data.warningThresholds }
          : {}),
        ...(parsed.data.allowedResourceTypes !== undefined
          ? { allowedResourceTypes: parsed.data.allowedResourceTypes }
          : {}),
        ...(parsed.data.protectedResources !== undefined
          ? { protectedResources: parsed.data.protectedResources }
          : {}),
        ...(parsed.data.autoActionEnabled !== undefined
          ? { autoActionEnabled: parsed.data.autoActionEnabled }
          : {}),
      })
      .where(eq(protectionPolicies.projectId, projectId))
      .returning();

    if (parsed.data.protectionMode || parsed.data.thresholdPercentage) {
      await db
        .update(projects)
        .set({
          ...(parsed.data.protectionMode ? { protectionMode: parsed.data.protectionMode } : {}),
          ...(parsed.data.thresholdPercentage
            ? { protectionThreshold: parsed.data.thresholdPercentage }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(projects.id, projectId));
    }

    await db.insert(auditLogs).values({
      userId: req.user!.id,
      projectId,
      action: 'PROTECTION_POLICY_UPDATED',
      details: parsed.data as Record<string, unknown>,
    });

    return res.json({ policy: updatedPolicy });
  } catch (error) {
    console.error('Failed to update protection policy:', error);
    return res.status(500).json({ error: 'Unable to save protection policy.' });
  }
});

router.post('/:id/protection/evaluate', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const [policy, resources, spendSummary] = await Promise.all([
      getOrCreatePolicy(projectId, project.protectionMode, project.protectionThreshold),
      db.select().from(projectResources).where(eq(projectResources.projectId, projectId)),
      getProjectSpendSummary(projectId),
    ]);

    const evaluation = evaluateProtectionPlan({
      projectName: project.name,
      projectCriticality: project.criticality,
      monthlyBudget: project.monthlyBudget,
      actualSpend: spendSummary.totalActual,
      resources,
      policy,
    });

    const createdActions: Array<typeof resourceActions.$inferSelect> = [];

    if (evaluation.shouldTrigger && evaluation.eligibleToStop.length > 0) {
      for (const resItem of evaluation.eligibleToStop) {
        const key = `eval-${projectId}-${resItem.resourceIdentifier}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

        if (evaluation.canAutoExecute) {
          let executedOk = false;
          let statusLabel = project.isDemo ? 'completed_simulated' : 'completed';

          if (project.isDemo) {
            executedOk = true;
          } else {
            const conns = await db
              .select()
              .from(awsConnections)
              .where(and(eq(awsConnections.userId, req.user!.id), eq(awsConnections.isDemo, false)))
              .limit(1);
            if (conns[0] && conns[0].permissionScope === 'scoped_protection') {
              try {
                await executeEc2LifecycleAction({
                  roleArn: conns[0].roleArn,
                  externalId: conns[0].externalIdReference,
                  region: resItem.region,
                  instanceIds: [resItem.resourceIdentifier],
                  action: 'stop',
                });
                executedOk = true;
              } catch {
                statusLabel = 'failed_aws_api';
              }
            } else {
              statusLabel = 'pending_approval';
            }
          }

          if (executedOk) {
            await db
              .update(projectResources)
              .set({ lifecycleStatus: 'stopped' })
              .where(
                and(
                  eq(projectResources.projectId, projectId),
                  eq(projectResources.resourceIdentifier, resItem.resourceIdentifier)
                )
              );
          }

          const [actionRow] = await db
            .insert(resourceActions)
            .values({
              projectId,
              resourceIdentifier: resItem.resourceIdentifier,
              actionType: 'STOP_EC2_INSTANCE',
              previousState: resItem.lifecycleStatus,
              requestedState: 'stopped',
              executionStatus: statusLabel,
              approvedBy: executedOk ? 'AUTONOMOUS_POLICY' : null,
              reason: evaluation.summary,
              idempotencyKey: key,
              isSimulated: project.isDemo,
              completedAt: executedOk ? new Date() : null,
            })
            .returning();
          createdActions.push(actionRow);
        } else {
          const [actionRow] = await db
            .insert(resourceActions)
            .values({
              projectId,
              resourceIdentifier: resItem.resourceIdentifier,
              actionType: 'STOP_EC2_INSTANCE',
              previousState: resItem.lifecycleStatus,
              requestedState: 'stopped',
              executionStatus: 'pending_approval',
              approvedBy: null,
              reason: evaluation.summary,
              idempotencyKey: key,
              isSimulated: project.isDemo,
              completedAt: null,
            })
            .returning();
          createdActions.push(actionRow);
        }
      }

      if (evaluation.canAutoExecute && createdActions.some((a) => a.executionStatus.startsWith('completed'))) {
        await db
          .update(projects)
          .set({ status: 'protected', updatedAt: new Date() })
          .where(eq(projects.id, projectId));
      }
    }

    await db.insert(auditLogs).values({
      userId: req.user!.id,
      projectId,
      action: 'PROTECTION_EVALUATED',
      details: {
        shouldTrigger: evaluation.shouldTrigger,
        canAutoExecute: evaluation.canAutoExecute,
        eligibleCount: evaluation.eligibleToStop.length,
      },
    });

    return res.json({ evaluation, actions: createdActions });
  } catch (error) {
    console.error('Protection evaluation failed:', error);
    return res.status(500).json({ error: 'Unable to evaluate protection rules.' });
  }
});

router.post('/:id/protection/approve', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const parsed = approveProtectionSchema.safeParse(req.body ?? {});
    const reason = parsed.success ? parsed.data.reason : 'Operator approved Budget Guard protection stop.';

    const [policy, resources, spendSummary] = await Promise.all([
      getOrCreatePolicy(projectId, project.protectionMode, project.protectionThreshold),
      db.select().from(projectResources).where(eq(projectResources.projectId, projectId)),
      getProjectSpendSummary(projectId),
    ]);

    const evaluation = evaluateProtectionPlan({
      projectName: project.name,
      projectCriticality: project.criticality,
      monthlyBudget: project.monthlyBudget,
      actualSpend: spendSummary.totalActual,
      resources,
      policy,
    });

    const executedActions: Array<typeof resourceActions.$inferSelect> = [];
    let stoppedAny = false;

    for (const resItem of evaluation.eligibleToStop) {
      let ok = false;
      let statusLabel = project.isDemo ? 'completed_simulated' : 'completed';

      if (project.isDemo) {
        ok = true;
      } else {
        const conns = await db
          .select()
          .from(awsConnections)
          .where(and(eq(awsConnections.userId, req.user!.id), eq(awsConnections.isDemo, false)))
          .limit(1);
        if (conns[0] && conns[0].permissionScope === 'scoped_protection') {
          try {
            await executeEc2LifecycleAction({
              roleArn: conns[0].roleArn,
              externalId: conns[0].externalIdReference,
              region: resItem.region,
              instanceIds: [resItem.resourceIdentifier],
              action: 'stop',
            });
            ok = true;
          } catch {
            statusLabel = 'failed_aws_api';
          }
        } else {
          statusLabel = 'blocked_read_only_role';
        }
      }

      if (ok) {
        stoppedAny = true;
        await db
          .update(projectResources)
          .set({ lifecycleStatus: 'stopped' })
          .where(
            and(
              eq(projectResources.projectId, projectId),
              eq(projectResources.resourceIdentifier, resItem.resourceIdentifier)
            )
          );
      }

      const [actionRow] = await db
        .insert(resourceActions)
        .values({
          projectId,
          resourceIdentifier: resItem.resourceIdentifier,
          actionType: 'STOP_EC2_INSTANCE',
          previousState: resItem.lifecycleStatus,
          requestedState: 'stopped',
          executionStatus: statusLabel,
          approvedBy: req.user!.name,
          reason,
          idempotencyKey: `approve-${projectId}-${resItem.resourceIdentifier}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          isSimulated: project.isDemo,
          completedAt: ok ? new Date() : null,
        })
        .returning();
      executedActions.push(actionRow);
    }

    if (stoppedAny) {
      await db
        .update(projects)
        .set({ status: 'protected', updatedAt: new Date() })
        .where(eq(projects.id, projectId));

      await db.insert(notifications).values({
        userId: req.user!.id,
        projectId,
        title: `${project.name} entered Protected Mode`,
        description: `Stopped ${executedActions.length} eligible non-critical resource(s). Databases and shared assets remain protected.`,
        severity: 'critical',
        category: 'protection_actions',
      });
    }

    await db.insert(auditLogs).values({
      userId: req.user!.id,
      projectId,
      action: 'PROTECTION_APPROVED',
      details: {
        stoppedCount: executedActions.length,
        protectedModeActive: stoppedAny,
        isSimulated: project.isDemo,
      },
    });

    return res.json({
      protectedModeActive: stoppedAny,
      isSimulated: project.isDemo,
      actions: executedActions,
    });
  } catch (error) {
    console.error('Protection approval failed:', error);
    return res.status(500).json({ error: 'Unable to execute protection approval.' });
  }
});

router.post('/:id/restore/estimate', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const parsed = restoreEstimateSchema.safeParse(req.body ?? {});
    const includeAiGuidance = parsed.success ? parsed.data.includeAiGuidance : true;

    const [spendSummary, resources, openFindings] = await Promise.all([
      getProjectSpendSummary(projectId),
      db.select().from(projectResources).where(eq(projectResources.projectId, projectId)),
      db
        .select()
        .from(optimizationFindings)
        .where(
          and(
            eq(optimizationFindings.projectId, projectId),
            eq(optimizationFindings.status, 'open')
          )
        ),
    ]);

    const stoppedResources = resources.filter((r) => r.lifecycleStatus === 'stopped');
    const openOptimizationSavings = roundCurrency(
      openFindings.reduce((sum, f) => sum + f.estimatedSavings, 0)
    );

    const estimate = calculateRestorationEstimate({
      monthlyBudget: project.monthlyBudget,
      currentActualSpend: spendSummary.totalActual,
      stoppedResources,
      openOptimizationSavings,
      daysElapsed: spendSummary.daysObserved,
    });

    let aiGuidance: string | null = null;
    if (includeAiGuidance) {
      try {
        const aiCtx = await buildIsolatedProjectAIContext(projectId, req.user!.id);
        if (aiCtx) {
          aiGuidance = await generateRestorationGuidance(aiCtx, {
            originalBudget: project.monthlyBudget,
            currentActualSpend: spendSummary.totalActual,
            estimatedRestartMonthlyCost: estimate.estimatedRestartMonthlyCost,
            projectedMonthlyWithRestart: estimate.projectedMonthlyWithRestart,
            potentialOptimizationSavings: estimate.potentialOptimizationSavings,
            projectedMonthlyAfterOptimization: estimate.projectedMonthlyAfterOptimization,
            canFitExistingBudgetWithOptimization: estimate.canFitExistingBudgetWithOptimization,
            recommendedBudget: estimate.recommendedBudget,
          });
        }
      } catch (aiErr) {
        console.warn('Restoration AI guidance skipped:', aiErr);
        aiGuidance = null;
      }
    }

    return res.json({
      estimate,
      openFindings,
      aiGuidance,
      isDemo: project.isDemo,
    });
  } catch (error) {
    console.error('Restoration estimate failed:', error);
    return res.status(500).json({ error: 'Unable to calculate service restoration estimate.' });
  }
});

router.post('/:id/restore/approve', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const parsed = restoreApproveSchema.safeParse(req.body);
    if (!parsed.success || !parsed.data.confirmedApproval) {
      return res
        .status(400)
        .json({ error: 'Explicit operator confirmation is required before restoring services.' });
    }

    const resources = await db
      .select()
      .from(projectResources)
      .where(eq(projectResources.projectId, projectId));
    const stoppedResources = resources.filter((r) => r.lifecycleStatus === 'stopped');

    let finalBudget = project.monthlyBudget;
    if (
      parsed.data.revisedBudget !== undefined &&
      roundCurrency(parsed.data.revisedBudget) !== roundCurrency(project.monthlyBudget)
    ) {
      finalBudget = roundCurrency(parsed.data.revisedBudget);
      await db.insert(budgetHistory).values({
        projectId,
        oldBudget: project.monthlyBudget,
        newBudget: finalBudget,
        reason:
          parsed.data.budgetReason ||
          'Budget adjusted during approved CloudShield Service Restoration.',
        approvedBy: req.user!.name,
        isTemporaryException: parsed.data.isTemporaryException,
      });
    }

    if (parsed.data.applyOpenOptimizations) {
      await db
        .update(optimizationFindings)
        .set({ status: 'applied' })
        .where(
          and(
            eq(optimizationFindings.projectId, projectId),
            eq(optimizationFindings.status, 'open')
          )
        );
    }

    let restoredAll = true;
    const restartActions: Array<typeof resourceActions.$inferSelect> = [];

    for (const resItem of stoppedResources) {
      let ok = false;
      let statusLabel = project.isDemo ? 'completed_simulated' : 'completed';

      if (project.isDemo) {
        ok = true;
      } else {
        const conns = await db
          .select()
          .from(awsConnections)
          .where(and(eq(awsConnections.userId, req.user!.id), eq(awsConnections.isDemo, false)))
          .limit(1);
        if (conns[0] && conns[0].permissionScope === 'scoped_protection') {
          try {
            await executeEc2LifecycleAction({
              roleArn: conns[0].roleArn,
              externalId: conns[0].externalIdReference,
              region: resItem.region,
              instanceIds: [resItem.resourceIdentifier],
              action: 'start',
            });
            ok = true;
          } catch {
            statusLabel = 'failed_aws_api';
            restoredAll = false;
          }
        } else {
          statusLabel = 'blocked_read_only_role';
          restoredAll = false;
        }
      }

      if (ok) {
        await db
          .update(projectResources)
          .set({ lifecycleStatus: 'running' })
          .where(
            and(
              eq(projectResources.projectId, projectId),
              eq(projectResources.resourceIdentifier, resItem.resourceIdentifier)
            )
          );
      }

      const [actionRow] = await db
        .insert(resourceActions)
        .values({
          projectId,
          resourceIdentifier: resItem.resourceIdentifier,
          actionType: 'START_EC2_INSTANCE',
          previousState: 'stopped',
          requestedState: 'running',
          executionStatus: statusLabel,
          approvedBy: req.user!.name,
          reason:
            parsed.data.budgetReason ||
            'Operator approved controlled Service Restoration.',
          idempotencyKey: `restore-${projectId}-${resItem.resourceIdentifier}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          isSimulated: project.isDemo,
          completedAt: ok ? new Date() : null,
        })
        .returning();
      restartActions.push(actionRow);
    }

    if (restoredAll) {
      await db
        .update(projects)
        .set({
          monthlyBudget: finalBudget,
          status: 'healthy',
          updatedAt: new Date(),
        })
        .where(eq(projects.id, projectId));

      await db.insert(notifications).values({
        userId: req.user!.id,
        projectId,
        title: `Service Restoration completed for ${project.name}`,
        description: `Restored ${restartActions.length} resource(s). Active monthly budget is $${finalBudget.toFixed(2)}.`,
        severity: 'info',
        category: 'restoration_updates',
      });
    }

    await db.insert(auditLogs).values({
      userId: req.user!.id,
      projectId,
      action: 'SERVICE_RESTORATION_APPROVED',
      details: {
        restored: restoredAll,
        restoredCount: restartActions.length,
        finalBudget,
        applyOpenOptimizations: parsed.data.applyOpenOptimizations,
        isSimulated: project.isDemo,
      },
    });

    return res.json({
      restored: restoredAll,
      isSimulated: project.isDemo,
      finalBudget,
      actions: restartActions,
    });
  } catch (error) {
    console.error('Service restoration failed:', error);
    return res.status(500).json({ error: 'Unable to complete service restoration.' });
  }
});

export default router;

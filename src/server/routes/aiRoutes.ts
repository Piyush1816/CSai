import { Router } from 'express';
import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  projectResources,
  optimizationFindings,
  resourceActions,
  budgetHistory,
  aiConversations,
  aiMessages,
  notifications,
  auditLogs,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { getOwnedProject, getProjectSpendSummary } from './projectRoutes.ts';
import { calculateBudgetMetrics, detectForgottenResources } from '../services/budgetEngine.ts';
import {
  chatWithProjectAssistant,
  generateGeminiOptimizations,
  type ProjectAIContext,
} from '../services/geminiService.ts';

const router = Router();
router.use(requireAuth);

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty').max(2000),
  conversationId: z.coerce.number().int().positive().nullish(),
});

export async function buildIsolatedProjectAIContext(
  projectId: number,
  userId: number
): Promise<ProjectAIContext | null> {
  const project = await getOwnedProject(projectId, userId);
  if (!project) return null;

  const [spendSummary, resources, findings, actions, revisions] = await Promise.all([
    getProjectSpendSummary(projectId),
    db.select().from(projectResources).where(eq(projectResources.projectId, projectId)),
    db
      .select()
      .from(optimizationFindings)
      .where(eq(optimizationFindings.projectId, projectId))
      .orderBy(desc(optimizationFindings.createdAt))
      .limit(12),
    db
      .select()
      .from(resourceActions)
      .where(eq(resourceActions.projectId, projectId))
      .orderBy(desc(resourceActions.createdAt))
      .limit(10),
    db
      .select()
      .from(budgetHistory)
      .where(eq(budgetHistory.projectId, projectId))
      .orderBy(desc(budgetHistory.createdAt))
      .limit(8),
  ]);

  const metrics = calculateBudgetMetrics({
    monthlyBudget: project.monthlyBudget,
    actualSpend: spendSummary.totalActual,
    currency: project.currency,
    daysElapsed: spendSummary.daysObserved,
    protectionThreshold: project.protectionThreshold,
  });

  return {
    projectId: project.id,
    projectName: project.name,
    description: project.description,
    environment: project.environment,
    criticality: project.criticality,
    status: project.status,
    isDemo: project.isDemo,
    currency: project.currency,
    monthlyBudget: metrics.monthlyBudget,
    actualSpend: metrics.actualSpend,
    remainingBudget: metrics.remainingBudget,
    percentageConsumed: metrics.percentageConsumed,
    dailyAverage: metrics.dailyAverage,
    forecastMonthlySpend: metrics.forecastMonthlySpend,
    estimatedExhaustionDate: metrics.estimatedExhaustionDate,
    protectionMode: project.protectionMode,
    protectionThreshold: project.protectionThreshold,
    serviceBreakdown: spendSummary.serviceBreakdown,
    resources: resources.map((r) => ({
      resourceIdentifier: r.resourceIdentifier,
      resourceName: r.resourceName,
      resourceType: r.resourceType,
      awsService: r.awsService,
      region: r.region,
      criticality: r.criticality,
      lifecycleStatus: r.lifecycleStatus,
      estimatedMonthlyCost: r.estimatedMonthlyCost,
      cpuUtilization: r.cpuUtilization,
      isShared: r.isShared,
    })),
    findings: findings.map((f) => ({
      resourceIdentifier: f.resourceIdentifier,
      findingType: f.findingType,
      problem: f.problem,
      estimatedSavings: f.estimatedSavings,
      status: f.status,
    })),
    recentActions: actions.map((a) => ({
      resourceIdentifier: a.resourceIdentifier,
      actionType: a.actionType,
      executionStatus: a.executionStatus,
      reason: a.reason,
      createdAt: a.createdAt.toISOString(),
    })),
    budgetRevisions: revisions.map((b) => ({
      oldBudget: b.oldBudget,
      newBudget: b.newBudget,
      reason: b.reason,
      createdAt: b.createdAt.toISOString(),
    })),
  };
}

router.get('/:id/ai/conversations', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const project = await getOwnedProject(projectId, req.user!.id);
    if (!project) return res.status(404).json({ error: 'Project not found.' });

    const conversations = await db
      .select()
      .from(aiConversations)
      .where(
        and(eq(aiConversations.projectId, projectId), eq(aiConversations.userId, req.user!.id))
      )
      .orderBy(desc(aiConversations.createdAt), desc(aiConversations.id));

    const enriched = await Promise.all(
      conversations.map(async (conv) => {
        const msgs = await db
          .select()
          .from(aiMessages)
          .where(eq(aiMessages.conversationId, conv.id))
          .orderBy(asc(aiMessages.createdAt), asc(aiMessages.id));
        return { ...conv, messages: msgs };
      })
    );

    return res.status(200).json({ conversations: enriched });
  } catch (error) {
    console.error('Failed to load AI conversations:', error);
    return res.status(500).json({ error: 'Unable to load project AI history.' });
  }
});

router.post('/:id/ai/chat', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat prompt.' });
    }

    const context = await buildIsolatedProjectAIContext(projectId, req.user!.id);
    if (!context) return res.status(404).json({ error: 'Project not found or unauthorized.' });

    // Resolve an existing conversation strictly scoped to (projectId, userId).
    // If a passed conversationId belongs to a different project, ignore it and resolve this project's own conversation.
    let activeConversation: typeof aiConversations.$inferSelect | null = null;
    if (parsed.data.conversationId) {
      const existing = await db
        .select()
        .from(aiConversations)
        .where(
          and(
            eq(aiConversations.id, parsed.data.conversationId),
            eq(aiConversations.projectId, projectId),
            eq(aiConversations.userId, req.user!.id)
          )
        )
        .limit(1);

      if (existing.length > 0) {
        activeConversation = existing[0];
      }
    }

    if (!activeConversation) {
      const latestForProject = await db
        .select()
        .from(aiConversations)
        .where(
          and(
            eq(aiConversations.projectId, projectId),
            eq(aiConversations.userId, req.user!.id)
          )
        )
        .orderBy(desc(aiConversations.createdAt), desc(aiConversations.id))
        .limit(1);

      if (latestForProject.length > 0) {
        activeConversation = latestForProject[0];
      }
    }

    const previousMessages = activeConversation
      ? await db
          .select()
          .from(aiMessages)
          .where(eq(aiMessages.conversationId, activeConversation.id))
          .orderBy(asc(aiMessages.createdAt), asc(aiMessages.id))
      : [];

    // Execute Gemini request BEFORE mutating conversation messages so a failed call never leaves broken state
    const { reply, model } = await chatWithProjectAssistant(
      context,
      previousMessages.map((m) => ({ sender: m.sender, message: m.message })),
      parsed.data.message
    );

    const persisted = await db.transaction(async (tx) => {
      let conv = activeConversation;
      if (!conv) {
        const [createdConv] = await tx
          .insert(aiConversations)
          .values({
            projectId,
            userId: req.user!.id,
            title: parsed.data.message.slice(0, 64),
          })
          .returning();
        conv = createdConv;
      }

      const [savedUserMsg] = await tx
        .insert(aiMessages)
        .values({
          conversationId: conv.id,
          sender: 'user',
          message: parsed.data.message,
          metadata: { projectId },
        })
        .returning();

      const [savedAiMsg] = await tx
        .insert(aiMessages)
        .values({
          conversationId: conv.id,
          sender: 'assistant',
          message: reply,
          metadata: {
            projectId,
            model,
            actualSpendAtQuery: context.actualSpend,
            budgetAtQuery: context.monthlyBudget,
          },
        })
        .returning();

      const allMessages = await tx
        .select()
        .from(aiMessages)
        .where(eq(aiMessages.conversationId, conv.id))
        .orderBy(asc(aiMessages.createdAt), asc(aiMessages.id));

      return {
        conversation: conv,
        savedUserMsg,
        savedAiMsg,
        allMessages,
      };
    });

    return res.status(200).json({
      conversationId: persisted.conversation.id,
      conversationTitle: persisted.conversation.title,
      userMessage: persisted.savedUserMsg,
      assistantMessage: persisted.savedAiMsg,
      messages: persisted.allMessages,
    });
  } catch (error: unknown) {
    console.error('Project AI chat error:', error);
    const msg = error instanceof Error ? error.message : 'Gemini AI service error.';
    // Return 500 (never 502/503/504/403) so the container Nginx reverse proxy never intercepts the JSON response with warmup.html
    return res.status(500).json({ error: msg });
  }
});

router.post('/:id/ai/optimise', async (req: AuthRequest, res) => {
  try {
    const projectId = Number(req.params.id);
    const context = await buildIsolatedProjectAIContext(projectId, req.user!.id);
    if (!context) return res.status(404).json({ error: 'Project not found.' });

    const resources = await db
      .select()
      .from(projectResources)
      .where(eq(projectResources.projectId, projectId));

    const deterministicCandidates = detectForgottenResources(resources);

    const recommendations = await generateGeminiOptimizations(
      context,
      deterministicCandidates.map((c) => ({
        resourceIdentifier: c.resourceIdentifier,
        resourceType: c.resourceType,
        findingType: c.findingType,
        estimatedMonthlyCost: c.estimatedMonthlyCost,
        estimatedSavings: c.estimatedSavings,
        evidence: c.evidence,
      }))
    );

    const inserted = await db.transaction(async (tx) => {
      const saved = [];
      for (const rec of recommendations) {
        const [row] = await tx
          .insert(optimizationFindings)
          .values({
            projectId,
            resourceIdentifier: rec.resourceIdentifier,
            findingType: rec.findingType,
            problem: rec.problem,
            evidence: rec.evidence,
            recommendation: rec.recommendation,
            implementationSteps: rec.implementationSteps,
            potentialRisks: rec.potentialRisks,
            approvalRequired: rec.approvalRequired,
            estimatedSavings: rec.estimatedSavings,
            riskLevel: rec.riskLevel,
            status: 'open',
          })
          .returning();
        saved.push(row);
      }

      const totalSavings = saved.reduce((s, f) => s + f.estimatedSavings, 0);
      await tx.insert(notifications).values({
        userId: req.user!.id,
        projectId,
        title: `Gemini generated ${saved.length} optimization plan(s) for ${context.projectName}`,
        description: `Identified up to $${totalSavings.toFixed(2)}/mo in evidence-backed potential savings.`,
        severity: 'info',
        category: 'optimization_findings',
      });

      await tx.insert(auditLogs).values({
        userId: req.user!.id,
        projectId,
        action: 'AI_OPTIMIZATION_GENERATED',
        details: { count: saved.length, totalEstimatedSavings: totalSavings },
      });

      return saved;
    });

    return res.status(200).json({ findings: inserted, deterministicCandidates });
  } catch (error: unknown) {
    console.error('AI optimization error:', error);
    const msg = error instanceof Error ? error.message : 'Unable to generate Gemini optimizations.';
    return res.status(500).json({ error: msg });
  }
});

export default router;

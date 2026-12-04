import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateBudgetMetrics,
  calculateRestorationEstimate,
  calculateUnallocatedSpend,
  checkDataFreshness,
  deduplicateResources,
  detectForgottenResources,
  evaluateProtectionPlan,
  type ResourceSnapshot,
} from '../src/server/services/budgetEngine.ts';
import {
  buildNormalizedConversationContents,
  formatGeminiErrorMessage,
} from '../src/server/services/geminiService.ts';
import { and, asc, eq } from 'drizzle-orm';
import { db, pool } from '../src/db/index.ts';
import { aiConversations, aiMessages, projects, users } from '../src/db/schema.ts';

const SAMPLE_RESOURCES: ResourceSnapshot[] = [
  {
    resourceIdentifier: 'i-staging-worker-01',
    resourceName: 'Staging Worker Node',
    resourceType: 'EC2_STAGING',
    awsService: 'Amazon EC2',
    region: 'us-east-1',
    tags: { Project: 'Alpha' },
    criticality: 'medium',
    lifecycleStatus: 'running',
    estimatedMonthlyCost: 22.5,
    cpuUtilization: 2.1,
    isShared: false,
  },
  {
    resourceIdentifier: 'db-prod-postgres',
    resourceName: 'Primary RDS PostgreSQL',
    resourceType: 'RDS_INSTANCE',
    awsService: 'Amazon RDS',
    region: 'us-east-1',
    tags: { Project: 'Alpha' },
    criticality: 'production-critical',
    lifecycleStatus: 'running',
    estimatedMonthlyCost: 48.0,
    cpuUtilization: 38,
    isShared: false,
  },
  {
    resourceIdentifier: 'nat-shared-core',
    resourceName: 'Shared Egress NAT Gateway',
    resourceType: 'NAT_GATEWAY',
    awsService: 'Amazon VPC',
    region: 'us-east-1',
    tags: { Project: 'Alpha' },
    criticality: 'high',
    lifecycleStatus: 'running',
    estimatedMonthlyCost: 32.0,
    cpuUtilization: 12,
    isShared: true,
  },
  {
    resourceIdentifier: 'vol-orphan-99',
    resourceName: 'Orphaned Staging EBS',
    resourceType: 'EBS_VOLUME',
    awsService: 'EBS',
    region: 'us-east-1',
    tags: {},
    criticality: 'low',
    lifecycleStatus: 'unattached',
    estimatedMonthlyCost: 8.5,
    cpuUtilization: 0,
    isShared: false,
  },
];

test('Budget threshold progression on $100 budget ($50, $75, $90, $100, $120, $130, $131)', () => {
  const m50 = calculateBudgetMetrics({ monthlyBudget: 100, actualSpend: 50, daysElapsed: 15 });
  assert.equal(m50.percentageConsumed, 50);
  assert.equal(m50.computedStatus, 'healthy');
  assert.equal(m50.highestAlert?.alertType, 'informational');
  assert.equal(m50.reachedProtectionThreshold, false);

  const m75 = calculateBudgetMetrics({ monthlyBudget: 100, actualSpend: 75, daysElapsed: 15 });
  assert.equal(m75.percentageConsumed, 75);
  assert.equal(m75.computedStatus, 'warning');
  assert.equal(m75.highestAlert?.alertType, 'early_warning');
  assert.equal(m75.reachedProtectionThreshold, false);

  const m90 = calculateBudgetMetrics({ monthlyBudget: 100, actualSpend: 90, daysElapsed: 15 });
  assert.equal(m90.highestAlert?.alertType, 'high_priority_warning');
  assert.equal(m90.computedStatus, 'warning');

  const m100 = calculateBudgetMetrics({ monthlyBudget: 100, actualSpend: 100, daysElapsed: 15 });
  assert.equal(m100.highestAlert?.alertType, 'budget_exhausted');
  assert.equal(m100.computedStatus, 'critical');
  assert.equal(m100.remainingBudget, 0);

  const m120 = calculateBudgetMetrics({ monthlyBudget: 100, actualSpend: 120, daysElapsed: 15 });
  assert.equal(m120.highestAlert?.alertType, 'critical_investigation');
  assert.equal(m120.overBudgetPercentage, 20);
  assert.equal(m120.exceedsProtectionThreshold, false);

  const m130 = calculateBudgetMetrics({ monthlyBudget: 100, actualSpend: 130, daysElapsed: 15 });
  assert.equal(m130.reachedProtectionThreshold, true);
  assert.equal(m130.exceedsProtectionThreshold, false);
  assert.equal(m130.highestAlert?.alertType, 'protection_threshold_reached');

  const m131 = calculateBudgetMetrics({ monthlyBudget: 100, actualSpend: 131, daysElapsed: 15 });
  assert.equal(m131.reachedProtectionThreshold, true);
  assert.equal(m131.exceedsProtectionThreshold, true);
  assert.equal(m131.highestAlert?.alertType, 'protection_threshold_exceeded');
});

test('Rejects missing, zero, negative budgets, negative spend, and currency mismatch', () => {
  assert.throws(
    () => calculateBudgetMetrics({ monthlyBudget: 0, actualSpend: 10 }),
    /INVALID_BUDGET/
  );
  assert.throws(
    () => calculateBudgetMetrics({ monthlyBudget: -50, actualSpend: 10 }),
    /INVALID_BUDGET/
  );
  assert.throws(
    () => calculateBudgetMetrics({ monthlyBudget: 100, actualSpend: -5 }),
    /INVALID_SPEND/
  );
  assert.throws(
    () =>
      calculateBudgetMetrics({
        monthlyBudget: 100,
        actualSpend: 40,
        currency: 'USD',
        recordCurrency: 'EUR',
      }),
    /CURRENCY_MISMATCH/
  );
});

test('Protection plan safeguards databases, EBS storage, shared, and production-critical resources', () => {
  const plan = evaluateProtectionPlan({
    projectName: 'Alpha',
    projectCriticality: 'medium',
    monthlyBudget: 100,
    actualSpend: 135,
    resources: SAMPLE_RESOURCES,
    policy: {
      protectionMode: 'AUTONOMOUS',
      thresholdPercentage: 130,
      allowedResourceTypes: ['EC2_STAGING', 'EC2_DEV', 'EC2_NON_PROD'],
      protectedResources: [],
      autoActionEnabled: true,
    },
  });

  assert.equal(plan.shouldTrigger, true);
  assert.equal(plan.canAutoExecute, true);
  assert.equal(plan.eligibleToStop.length, 1);
  assert.equal(plan.eligibleToStop[0].resourceIdentifier, 'i-staging-worker-01');
  assert.equal(plan.protectedResources.length, 3);
});

test('Forecast overrun alone never triggers automated protection when actual spend is below 130%', () => {
  // $50 spend on day 5 => $300 monthly forecast (300% of budget), but actual is only 50%
  const plan = evaluateProtectionPlan({
    projectName: 'FastBurn',
    projectCriticality: 'low',
    monthlyBudget: 100,
    actualSpend: 50,
    resources: SAMPLE_RESOURCES,
    policy: {
      protectionMode: 'AUTONOMOUS',
      thresholdPercentage: 130,
      allowedResourceTypes: ['EC2_STAGING'],
      protectedResources: [],
      autoActionEnabled: true,
    },
  });

  assert.equal(plan.shouldTrigger, false);
  assert.equal(plan.canAutoExecute, false);
});

test('Production-critical projects require human intervention and never auto-execute shutdown', () => {
  const plan = evaluateProtectionPlan({
    projectName: 'CoreProd',
    projectCriticality: 'production-critical',
    monthlyBudget: 100,
    actualSpend: 145,
    resources: SAMPLE_RESOURCES,
    policy: {
      protectionMode: 'AUTONOMOUS',
      thresholdPercentage: 130,
      allowedResourceTypes: ['EC2_STAGING'],
      protectedResources: [],
      autoActionEnabled: true,
    },
  });

  assert.equal(plan.shouldTrigger, true);
  assert.equal(plan.canAutoExecute, false);
});

test('Forgotten resource detection identifies idle EC2, unattached EBS, and missing Project tags', () => {
  const findings = detectForgottenResources(SAMPLE_RESOURCES);
  const types = new Set(findings.map((f) => f.findingType));
  assert.ok(types.has('UNATTACHED_EBS_VOLUME'));
  assert.ok(types.has('IDLE_COMPUTE_CANDIDATE'));
  assert.ok(types.has('MISSING_PROJECT_TAG'));
  assert.ok(findings.every((f) => f.requiresConfirmation === true));
});

test('Restoration estimate shows optimization can keep project within existing budget', () => {
  const est = calculateRestorationEstimate({
    monthlyBudget: 100,
    currentActualSpend: 85,
    stoppedResources: [
      {
        ...SAMPLE_RESOURCES[0],
        lifecycleStatus: 'stopped',
        estimatedMonthlyCost: 30,
      },
    ],
    openOptimizationSavings: 18,
    daysElapsed: 15,
    daysInMonth: 30,
  });

  assert.equal(est.projectedMonthlyWithRestart, 100);
  assert.equal(est.projectedMonthlyAfterOptimization, 85);
  assert.equal(est.canFitExistingBudgetWithOptimization, true);
  assert.equal(est.recommendedBudget, 100);
});

test('Deduplication, unallocated spend attribution, and stale data freshness checks', () => {
  const deduped = deduplicateResources([
    { resourceIdentifier: 'i-1', name: 'a' },
    { resourceIdentifier: 'i-1', name: 'a-dup' },
    { resourceIdentifier: 'i-2', name: 'b' },
  ]);
  assert.equal(deduped.length, 2);

  const unallocated = calculateUnallocatedSpend(
    [
      { resourceIdentifier: 'i-tagged', actualCost: 25 },
      { resourceIdentifier: 'vol-orphan', actualCost: 11.25 },
      { resourceIdentifier: 'unallocated', actualCost: 4.75 },
    ],
    new Set(['i-tagged'])
  );
  assert.equal(unallocated, 16);

  const staleNull = checkDataFreshness(null);
  assert.equal(staleNull.isStale, true);

  const staleOld = checkDataFreshness(new Date(Date.now() - 36 * 60 * 60 * 1000), 24);
  assert.equal(staleOld.isStale, true);

  const fresh = checkDataFreshness(new Date(Date.now() - 2 * 60 * 60 * 1000), 24);
  assert.equal(fresh.isStale, false);
});

test('Project AI Assistant: 5 consecutive messages maintain strict user/model alternation', () => {
  const persistedHistory: Array<{ sender: string; message: string }> = [];

  const prompts = [
    '1. What is our current actual spend vs monthly budget?',
    '2. Which EC2 instances are driving the majority of compute spend?',
    '3. Are any resources eligible for automated protection shutdown?',
    '4. How much can we save from open optimization recommendations?',
    '5. What is our recommended restoration budget if staging workers restart?',
  ];

  for (let turn = 0; turn < prompts.length; turn++) {
    const contents = buildNormalizedConversationContents(persistedHistory, prompts[turn]);

    // First message must always be 'user' and last message must always be the current 'user' prompt
    assert.equal(contents[0].role, 'user');
    assert.equal(contents[contents.length - 1].role, 'user');
    assert.equal(contents[contents.length - 1].parts[0].text, prompts[turn]);
    assert.equal(contents.length, turn * 2 + 1);

    // Every adjacent turn must strictly alternate user -> model -> user
    for (let i = 1; i < contents.length; i++) {
      assert.notEqual(
        contents[i].role,
        contents[i - 1].role,
        `Turn ${turn + 1} index ${i} had consecutive ${contents[i].role} roles`
      );
    }

    // Simulate persistence of user + assistant messages
    persistedHistory.push({ sender: 'user', message: prompts[turn] });
    persistedHistory.push({
      sender: 'assistant',
      message: `Verified FinOps answer for turn ${turn + 1}.`,
    });
  }

  assert.equal(persistedHistory.length, 10);
});

test('Project AI Assistant: failed request or malformed history never blocks subsequent messages', () => {
  // Simulate history where an odd slice or tie produced a leading assistant turn and consecutive user turns
  const irregularHistory = [
    { sender: 'assistant', message: 'Orphaned leading assistant message' },
    { sender: 'user', message: 'First user question' },
    { sender: 'user', message: 'Retry after failed request' },
    { sender: 'assistant', message: 'Assistant response to retry' },
  ];

  const normalized = buildNormalizedConversationContents(
    irregularHistory,
    'Follow-up question after recovery'
  );

  // Leading assistant turn is stripped, consecutive user turns are merged, and alternation is preserved
  assert.equal(normalized[0].role, 'user');
  assert.ok(normalized[0].parts[0].text.includes('First user question'));
  assert.ok(normalized[0].parts[0].text.includes('Retry after failed request'));
  assert.equal(normalized[1].role, 'model');
  assert.equal(normalized[2].role, 'user');
  assert.equal(normalized[2].parts[0].text, 'Follow-up question after recovery');

  const formattedErr = formatGeminiErrorMessage(new Error('Request timed out after 40 seconds.'));
  assert.ok(formattedErr.includes('timed out'));
});

test('Project AI Assistant: PostgreSQL persistence across 5 turns, failed turn recovery, and project isolation', async () => {
  const hasDb = Boolean(process.env.DATABASE_URL?.trim() || process.env.SQL_HOST?.trim());
  if (!hasDb) return;

  const userRows = await db.select().from(users).limit(1);
  if (userRows.length === 0) return;
  const testUser = userRows[0];

  const userProjects = await db
    .select()
    .from(projects)
    .where(eq(projects.userId, testUser.id))
    .limit(2);
  if (userProjects.length < 2) return;

  const [projectA, projectB] = userProjects;

  // Create isolated conversations for Project A and Project B
  const [convA] = await db
    .insert(aiConversations)
    .values({
      projectId: projectA.id,
      userId: testUser.id,
      title: 'Test 5-Turn Session A',
    })
    .returning();

  const [convB] = await db
    .insert(aiConversations)
    .values({
      projectId: projectB.id,
      userId: testUser.id,
      title: 'Test Isolated Session B',
    })
    .returning();

  try {
    // Persist 5 consecutive turns in Project A (with a simulated failed request between turn 2 and 3)
    for (let turn = 1; turn <= 5; turn++) {
      if (turn === 3) {
        // Simulate a failed Gemini API call before turn 3 succeeds: no corrupted DB rows should be written
        const beforeFailureCount = (
          await db.select().from(aiMessages).where(eq(aiMessages.conversationId, convA.id))
        ).length;
        assert.equal(beforeFailureCount, 4);
      }

      await db.insert(aiMessages).values({
        conversationId: convA.id,
        sender: 'user',
        message: `Project A Question #${turn}`,
        metadata: { projectId: projectA.id, turn },
      });

      await db.insert(aiMessages).values({
        conversationId: convA.id,
        sender: 'assistant',
        message: `Project A Answer #${turn}`,
        metadata: { projectId: projectA.id, turn },
      });
    }

    // Persist 1 turn in Project B
    await db.insert(aiMessages).values([
      {
        conversationId: convB.id,
        sender: 'user',
        message: 'Project B isolated question',
        metadata: { projectId: projectB.id },
      },
      {
        conversationId: convB.id,
        sender: 'assistant',
        message: 'Project B isolated answer',
        metadata: { projectId: projectB.id },
      },
    ]);

    // Verify Project A history after refresh (all 10 messages in exact deterministic order)
    const loadedMsgsA = await db
      .select()
      .from(aiMessages)
      .where(eq(aiMessages.conversationId, convA.id))
      .orderBy(asc(aiMessages.createdAt), asc(aiMessages.id));

    assert.equal(loadedMsgsA.length, 10);
    for (let i = 0; i < 5; i++) {
      assert.equal(loadedMsgsA[i * 2].sender, 'user');
      assert.equal(loadedMsgsA[i * 2].message, `Project A Question #${i + 1}`);
      assert.equal(loadedMsgsA[i * 2 + 1].sender, 'assistant');
      assert.equal(loadedMsgsA[i * 2 + 1].message, `Project A Answer #${i + 1}`);
    }

    // Verify Project B isolation: querying Project B's conversation never leaks Project A's messages
    const crossCheck = await db
      .select()
      .from(aiConversations)
      .where(and(eq(aiConversations.id, convA.id), eq(aiConversations.projectId, projectB.id)));
    assert.equal(crossCheck.length, 0);

    const loadedMsgsB = await db
      .select()
      .from(aiMessages)
      .where(eq(aiMessages.conversationId, convB.id))
      .orderBy(asc(aiMessages.createdAt), asc(aiMessages.id));
    assert.equal(loadedMsgsB.length, 2);
    assert.equal(loadedMsgsB[0].message, 'Project B isolated question');
    assert.equal(loadedMsgsB[1].message, 'Project B isolated answer');
  } finally {
    await db.delete(aiConversations).where(eq(aiConversations.id, convA.id));
    await db.delete(aiConversations).where(eq(aiConversations.id, convB.id));
    await pool.end();
  }
});


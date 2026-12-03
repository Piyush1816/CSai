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

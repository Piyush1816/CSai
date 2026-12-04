export interface ResourceSnapshot {
  resourceIdentifier: string;
  resourceName: string;
  resourceType: string;
  awsService: string;
  region: string;
  tags: Record<string, string>;
  criticality: string;
  lifecycleStatus: string;
  estimatedMonthlyCost: number;
  cpuUtilization: number;
  isShared: boolean;
}

export interface ThresholdAlertInfo {
  threshold: number;
  alertType: string;
  label: string;
  severity: 'info' | 'warning' | 'critical';
}

export interface BudgetMetricsInput {
  monthlyBudget: number;
  actualSpend: number;
  currency?: string;
  recordCurrency?: string;
  daysElapsed?: number;
  daysInMonth?: number;
  protectionThreshold?: number;
  warningThresholds?: number[];
}

export interface BudgetMetricsResult {
  monthlyBudget: number;
  actualSpend: number;
  remainingBudget: number;
  percentageConsumed: number;
  overBudgetAmount: number;
  overBudgetPercentage: number;
  dailyAverage: number;
  forecastMonthlySpend: number;
  estimatedExhaustionDate: string | null;
  computedStatus: 'healthy' | 'warning' | 'critical';
  highestAlert: ThresholdAlertInfo | null;
  triggeredThresholds: ThresholdAlertInfo[];
  reachedProtectionThreshold: boolean;
  exceedsProtectionThreshold: boolean;
  currency: string;
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateBudgetMetrics(input: BudgetMetricsInput): BudgetMetricsResult {
  const {
    monthlyBudget,
    actualSpend,
    currency = 'USD',
    recordCurrency,
    daysElapsed = 14,
    daysInMonth = 30,
    protectionThreshold = 130,
  } = input;

  if (!Number.isFinite(monthlyBudget) || monthlyBudget <= 0) {
    throw new Error('INVALID_BUDGET: Monthly budget must be a positive number.');
  }
  if (!Number.isFinite(actualSpend) || actualSpend < 0) {
    throw new Error('INVALID_SPEND: Actual spend cannot be negative.');
  }
  if (recordCurrency && recordCurrency.toUpperCase() !== currency.toUpperCase()) {
    throw new Error(
      `CURRENCY_MISMATCH: Cost record currency (${recordCurrency}) does not match project currency (${currency}).`
    );
  }

  const normalizedBudget = roundCurrency(monthlyBudget);
  const normalizedSpend = roundCurrency(actualSpend);
  const percentageConsumed = roundCurrency((normalizedSpend / normalizedBudget) * 100);
  const remainingBudget = roundCurrency(Math.max(0, normalizedBudget - normalizedSpend));
  const overBudgetAmount = roundCurrency(Math.max(0, normalizedSpend - normalizedBudget));
  const overBudgetPercentage = roundCurrency(Math.max(0, percentageConsumed - 100));

  const safeDaysElapsed = Math.max(1, Math.min(daysInMonth, daysElapsed));
  const dailyAverage = roundCurrency(normalizedSpend / safeDaysElapsed);
  const forecastMonthlySpend = roundCurrency(dailyAverage * daysInMonth);

  let estimatedExhaustionDate: string | null = null;
  if (remainingBudget > 0 && dailyAverage > 0) {
    const daysLeft = Math.ceil(remainingBudget / dailyAverage);
    const target = new Date();
    target.setDate(target.getDate() + daysLeft);
    estimatedExhaustionDate = target.toISOString().slice(0, 10);
  } else if (remainingBudget === 0) {
    estimatedExhaustionDate = new Date().toISOString().slice(0, 10);
  }

  const reachedProtectionThreshold = percentageConsumed >= protectionThreshold;
  const exceedsProtectionThreshold = percentageConsumed > protectionThreshold;

  const triggeredThresholds: ThresholdAlertInfo[] = [];
  if (percentageConsumed >= 50) {
    triggeredThresholds.push({
      threshold: 50,
      alertType: 'informational',
      label: '50% Budget Check-In',
      severity: 'info',
    });
  }
  if (percentageConsumed >= 75) {
    triggeredThresholds.push({
      threshold: 75,
      alertType: 'early_warning',
      label: '75% Early Warning',
      severity: 'warning',
    });
  }
  if (percentageConsumed >= 90) {
    triggeredThresholds.push({
      threshold: 90,
      alertType: 'high_priority_warning',
      label: '90% High-Priority Warning',
      severity: 'warning',
    });
  }
  if (percentageConsumed >= 100) {
    triggeredThresholds.push({
      threshold: 100,
      alertType: 'budget_exhausted',
      label: '100% Budget Exhausted',
      severity: 'critical',
    });
  }
  if (percentageConsumed >= 120) {
    triggeredThresholds.push({
      threshold: 120,
      alertType: 'critical_investigation',
      label: '120% Critical Overrun Investigation',
      severity: 'critical',
    });
  }
  if (reachedProtectionThreshold && !exceedsProtectionThreshold) {
    triggeredThresholds.push({
      threshold: protectionThreshold,
      alertType: 'protection_threshold_reached',
      label: `${protectionThreshold}% Protection Threshold Reached`,
      severity: 'critical',
    });
  }
  if (exceedsProtectionThreshold) {
    triggeredThresholds.push({
      threshold: protectionThreshold,
      alertType: 'protection_threshold_exceeded',
      label: `${protectionThreshold}% Protection Threshold Exceeded`,
      severity: 'critical',
    });
  }

  const highestAlert =
    triggeredThresholds.length > 0 ? triggeredThresholds[triggeredThresholds.length - 1] : null;

  const computedStatus: 'healthy' | 'warning' | 'critical' =
    percentageConsumed >= 100 ? 'critical' : percentageConsumed >= 75 ? 'warning' : 'healthy';

  return {
    monthlyBudget: normalizedBudget,
    actualSpend: normalizedSpend,
    remainingBudget,
    percentageConsumed,
    overBudgetAmount,
    overBudgetPercentage,
    dailyAverage,
    forecastMonthlySpend,
    estimatedExhaustionDate,
    computedStatus,
    highestAlert,
    triggeredThresholds,
    reachedProtectionThreshold,
    exceedsProtectionThreshold,
    currency: currency.toUpperCase(),
  };
}

const NEVER_STOP_KEYWORDS = [
  'RDS',
  'DATABASE',
  'DYNAMODB',
  'ELASTICACHE',
  'EBS',
  'S3',
  'EFS',
  'STORAGE',
  'NAT',
  'LOAD_BALANCER',
  'ROUTE53',
];

function isSafeguardedResourceType(resourceType: string, awsService: string): string | null {
  const combined = `${resourceType} ${awsService}`.toUpperCase();
  if (combined.includes('RDS') || combined.includes('DATABASE') || combined.includes('DYNAMODB')) {
    return 'Database workload is permanently safeguarded against automated shutdown.';
  }
  if (combined.includes('EBS') || combined.includes('S3') || combined.includes('EFS')) {
    return 'Persistent storage volume/bucket is permanently safeguarded against shutdown.';
  }
  if (combined.includes('NAT') || combined.includes('LOAD_BALANCER')) {
    return 'Core networking infrastructure is safeguarded to prevent cascading downtime.';
  }
  for (const kw of NEVER_STOP_KEYWORDS) {
    if (combined.includes(kw)) {
      return `Resource category (${kw}) is safeguarded by default policy.`;
    }
  }
  return null;
}

export interface ProtectionPlanInput {
  projectName: string;
  projectCriticality: string;
  monthlyBudget: number;
  actualSpend: number;
  resources: ResourceSnapshot[];
  policy: {
    protectionMode: string;
    thresholdPercentage: number;
    allowedResourceTypes: string[];
    protectedResources: string[];
    autoActionEnabled: boolean;
  };
}

export interface ProtectionPlanResult {
  shouldTrigger: boolean;
  mode: string;
  canAutoExecute: boolean;
  requiresHumanIntervention: boolean;
  summary: string;
  eligibleToStop: ResourceSnapshot[];
  protectedResources: Array<{
    resource: ResourceSnapshot;
    reason: string;
  }>;
}

export function evaluateProtectionPlan(input: ProtectionPlanInput): ProtectionPlanResult {
  const { projectName, projectCriticality, monthlyBudget, actualSpend, resources, policy } = input;
  const metrics = calculateBudgetMetrics({
    monthlyBudget,
    actualSpend,
    protectionThreshold: policy.thresholdPercentage,
  });

  // Forecast overrun alone NEVER triggers automated protection — only verified actual spend >= threshold
  const shouldTrigger = metrics.reachedProtectionThreshold;

  const allowedSet = new Set(policy.allowedResourceTypes.map((t) => t.toUpperCase()));
  const explicitProtected = new Set(policy.protectedResources);

  const eligibleToStop: ResourceSnapshot[] = [];
  const protectedList: Array<{ resource: ResourceSnapshot; reason: string }> = [];

  for (const resource of resources) {
    if (resource.lifecycleStatus !== 'running') {
      protectedList.push({
        resource,
        reason: `Resource is currently ${resource.lifecycleStatus} (not eligible for stop action).`,
      });
      continue;
    }

    if (explicitProtected.has(resource.resourceIdentifier)) {
      protectedList.push({
        resource,
        reason: 'Explicitly listed on project protected-resource allowlist.',
      });
      continue;
    }

    if (resource.isShared) {
      protectedList.push({
        resource,
        reason: 'Shared cross-project resource safeguarded to prevent blast-radius disruption.',
      });
      continue;
    }

    if (resource.criticality === 'production-critical') {
      protectedList.push({
        resource,
        reason: 'Marked production-critical and exempt from automated shutdown.',
      });
      continue;
    }

    const typeReason = isSafeguardedResourceType(resource.resourceType, resource.awsService);
    if (typeReason) {
      protectedList.push({ resource, reason: typeReason });
      continue;
    }

    if (allowedSet.size > 0 && !allowedSet.has(resource.resourceType.toUpperCase())) {
      protectedList.push({
        resource,
        reason: `Resource type ${resource.resourceType} is outside allowed protection types.`,
      });
      continue;
    }

    eligibleToStop.push(resource);
  }

  const isProdCriticalProject = projectCriticality === 'production-critical';
  const canAutoExecute =
    shouldTrigger &&
    policy.protectionMode === 'AUTONOMOUS' &&
    policy.autoActionEnabled &&
    !isProdCriticalProject &&
    eligibleToStop.length > 0;

  const requiresHumanIntervention = shouldTrigger && !canAutoExecute;

  let summary: string;
  if (!shouldTrigger) {
    summary = `${projectName} actual spend (${metrics.percentageConsumed}%) is below the ${policy.thresholdPercentage}% protection threshold. Monitoring continues without disruption.`;
  } else if (isProdCriticalProject) {
    summary = `${projectName} reached ${metrics.percentageConsumed}% of budget, but is marked production-critical. Human review is required before stopping any compute.`;
  } else if (eligibleToStop.length === 0) {
    summary = `${projectName} exceeded ${policy.thresholdPercentage}%, but all active resources are safeguarded or already stopped.`;
  } else if (canAutoExecute) {
    summary = `${projectName} reached ${metrics.percentageConsumed}% in AUTONOMOUS mode. ${eligibleToStop.length} eligible non-critical resource(s) ready for immediate containment.`;
  } else {
    summary = `${projectName} reached ${metrics.percentageConsumed}% in ${policy.protectionMode} mode. ${eligibleToStop.length} eligible non-critical resource(s) await operator approval.`;
  }

  return {
    shouldTrigger,
    mode: policy.protectionMode,
    canAutoExecute,
    requiresHumanIntervention,
    summary,
    eligibleToStop,
    protectedResources: protectedList,
  };
}

export interface ForgottenFinding {
  resourceIdentifier: string;
  resourceName: string;
  resourceType: string;
  findingType: string;
  problem: string;
  evidence: string;
  recommendation: string;
  recommendedAction: string;
  estimatedMonthlyCost: number;
  estimatedSavings: number;
  riskLevel: 'low' | 'medium' | 'high';
  requiresConfirmation: true;
}

export function detectForgottenResources(resources: ResourceSnapshot[]): ForgottenFinding[] {
  const findings: ForgottenFinding[] = [];

  for (const r of resources) {
    const typeUpper = r.resourceType.toUpperCase();
    const serviceUpper = r.awsService.toUpperCase();

    if (
      r.lifecycleStatus === 'unattached' ||
      ((typeUpper.includes('EBS') || serviceUpper.includes('EBS')) &&
        r.lifecycleStatus !== 'running' &&
        r.lifecycleStatus !== 'attached')
    ) {
      const rec = 'Create a final EBS snapshot for archival, then delete the orphaned volume.';
      findings.push({
        resourceIdentifier: r.resourceIdentifier,
        resourceName: r.resourceName,
        resourceType: r.resourceType,
        findingType: 'UNATTACHED_EBS_VOLUME',
        problem: `Unattached storage volume ${r.resourceIdentifier} continues accruing monthly EBS charges.`,
        evidence: `Lifecycle state is "${r.lifecycleStatus}" with estimated spend of $${roundCurrency(r.estimatedMonthlyCost)}/mo.`,
        recommendation: rec,
        recommendedAction: rec,
        estimatedMonthlyCost: roundCurrency(r.estimatedMonthlyCost),
        estimatedSavings: roundCurrency(r.estimatedMonthlyCost),
        riskLevel: 'low',
        requiresConfirmation: true,
      });
    }

    if (
      r.lifecycleStatus === 'running' &&
      (typeUpper.includes('EC2') || serviceUpper.includes('EC2')) &&
      r.cpuUtilization < 5 &&
      !r.isShared &&
      r.criticality !== 'production-critical'
    ) {
      const rec =
        'Verify active workloads with the service owner, then schedule off-hours shutdown or downsize instance class.';
      findings.push({
        resourceIdentifier: r.resourceIdentifier,
        resourceName: r.resourceName,
        resourceType: r.resourceType,
        findingType: 'IDLE_COMPUTE_CANDIDATE',
        problem: `Compute instance ${r.resourceName} is running with near-zero utilization (${r.cpuUtilization}% CPU).`,
        evidence: `Observed average CPU is ${r.cpuUtilization}% while costing ~$${roundCurrency(r.estimatedMonthlyCost)}/mo.`,
        recommendation: rec,
        recommendedAction: rec,
        estimatedMonthlyCost: roundCurrency(r.estimatedMonthlyCost),
        estimatedSavings: roundCurrency(r.estimatedMonthlyCost * 0.7),
        riskLevel: 'low',
        requiresConfirmation: true,
      });
    }

    const hasProjectTag = Boolean(r.tags && typeof r.tags['Project'] === 'string' && r.tags['Project'].trim());
    if (!hasProjectTag) {
      const rec = 'Apply standardized Project, Environment, and Owner tags via AWS Tag Editor or Terraform.';
      findings.push({
        resourceIdentifier: r.resourceIdentifier,
        resourceName: r.resourceName,
        resourceType: r.resourceType,
        findingType: 'MISSING_PROJECT_TAG',
        problem: `Resource ${r.resourceIdentifier} is missing a mandatory AWS "Project" cost-allocation tag.`,
        evidence: `Current tag keys: ${Object.keys(r.tags || {}).join(', ') || 'none'}. Untagged resources leak into unallocated spend.`,
        recommendation: rec,
        recommendedAction: rec,
        estimatedMonthlyCost: roundCurrency(r.estimatedMonthlyCost),
        estimatedSavings: 0,
        riskLevel: 'medium',
        requiresConfirmation: true,
      });
    }
  }

  return findings;
}

export interface RestorationEstimateInput {
  monthlyBudget: number;
  currentActualSpend: number;
  stoppedResources: ResourceSnapshot[];
  openOptimizationSavings: number;
  daysElapsed?: number;
  daysInMonth?: number;
}

export interface RestorationEstimateResult {
  stoppedResources: ResourceSnapshot[];
  estimatedRestartMonthlyCost: number;
  projectedMonthlyWithRestart: number;
  projectedMonthlyAfterOptimization: number;
  potentialOptimizationSavings: number;
  canFitExistingBudgetWithOptimization: boolean;
  recommendedBudget: number;
  awsAccountNotice: string;
}

export function calculateRestorationEstimate(
  input: RestorationEstimateInput
): RestorationEstimateResult {
  const {
    monthlyBudget,
    currentActualSpend,
    stoppedResources,
    openOptimizationSavings,
    daysElapsed = 15,
    daysInMonth = 30,
  } = input;

  const remainingFraction = Math.max(0, Math.min(1, (daysInMonth - daysElapsed) / Math.max(1, daysInMonth)));
  const fullMonthRestartCost = roundCurrency(
    stoppedResources.reduce((sum, r) => sum + Math.max(0, r.estimatedMonthlyCost), 0)
  );
  const proratedRestartCost = roundCurrency(fullMonthRestartCost * remainingFraction);

  const projectedMonthlyWithRestart = roundCurrency(currentActualSpend + proratedRestartCost);
  const projectedMonthlyAfterOptimization = roundCurrency(
    Math.max(currentActualSpend, projectedMonthlyWithRestart - Math.max(0, openOptimizationSavings))
  );

  const canFitExistingBudgetWithOptimization = projectedMonthlyAfterOptimization <= monthlyBudget;
  const recommendedBudget = canFitExistingBudgetWithOptimization
    ? roundCurrency(monthlyBudget)
    : roundCurrency(Math.ceil(projectedMonthlyAfterOptimization / 5) * 5);

  return {
    stoppedResources,
    estimatedRestartMonthlyCost: fullMonthRestartCost,
    projectedMonthlyWithRestart,
    projectedMonthlyAfterOptimization,
    potentialOptimizationSavings: roundCurrency(Math.max(0, openOptimizationSavings)),
    canFitExistingBudgetWithOptimization,
    recommendedBudget,
    awsAccountNotice:
      'Restarting compute instances resumes hourly AWS billing. Confirm revised budget or apply open optimizations before approving restoration.',
  };
}

export function deduplicateResources<T extends { resourceIdentifier: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (!seen.has(item.resourceIdentifier)) {
      seen.add(item.resourceIdentifier);
      out.push(item);
    }
  }
  return out;
}

export function calculateUnallocatedSpend(
  records: Array<{ resourceIdentifier: string; actualCost: number }>,
  taggedResourceIds: Set<string>
): number {
  let total = 0;
  for (const rec of records) {
    if (rec.resourceIdentifier === 'unallocated' || !taggedResourceIds.has(rec.resourceIdentifier)) {
      total += rec.actualCost;
    }
  }
  return roundCurrency(total);
}

export function checkDataFreshness(
  lastSyncAt: Date | string | null,
  maxAgeHours = 24
): { isStale: boolean; hoursOld: number | null; note: string } {
  if (!lastSyncAt) {
    return {
      isStale: true,
      hoursOld: null,
      note: 'No verified AWS synchronization recorded yet. Connect an IAM role or refresh demo telemetry.',
    };
  }
  const ts = typeof lastSyncAt === 'string' ? new Date(lastSyncAt).getTime() : lastSyncAt.getTime();
  if (!Number.isFinite(ts)) {
    return {
      isStale: true,
      hoursOld: null,
      note: 'Invalid synchronization timestamp.',
    };
  }
  const hoursOld = Math.round(((Date.now() - ts) / (1000 * 60 * 60)) * 10) / 10;
  const isStale = hoursOld > maxAgeHours;
  return {
    isStale,
    hoursOld,
    note: isStale
      ? `Telemetry is ${hoursOld}h old (exceeds ${maxAgeHours}h freshness window). Run AWS sync to refresh.`
      : `Synchronized ${hoursOld}h ago. AWS Cost Explorer typically has up to 24h billing lag.`,
  };
}

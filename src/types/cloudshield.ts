export interface AuthUser {
  id: number;
  uid: string;
  name: string;
  email: string;
  role: string;
}

export interface BudgetAlertThreshold {
  threshold: number;
  alertType: string;
  label: string;
  severity: 'info' | 'warning' | 'critical';
}

export interface BudgetMetrics {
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
  highestAlert: BudgetAlertThreshold | null;
  triggeredThresholds: BudgetAlertThreshold[];
  reachedProtectionThreshold: boolean;
  exceedsProtectionThreshold: boolean;
  currency: string;
}

export interface ProjectSummary {
  id: number;
  name: string;
  description: string;
  monthlyBudget: number;
  actualSpend?: number;
  forecastMonthlySpend?: number;
  percentageConsumed?: number;
  remainingBudget?: number;
  currency?: string;
  environment: string;
  criticality: string;
  protectionMode: string;
  protectionThreshold?: number;
  status: string;
  tags?: string[];
  isDemo: boolean;
  metrics?: BudgetMetrics;
  resourceCount: number;
  activeResourceCount: number;
  stoppedResourceCount: number;
  openFindingsCount?: number;
  estimatedSavings: number;
}

export interface ProjectResourceItem {
  id: number;
  projectId: number;
  awsConnectionId?: number | null;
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
  dependencies?: Array<{ target: string; type: string; verified: boolean }>;
  lastSeenAt?: string;
}

export interface BudgetHistoryRecord {
  id: number;
  projectId: number;
  oldBudget: number;
  newBudget: number;
  reason: string;
  approvedBy: string;
  isTemporaryException: boolean;
  createdAt: string;
}

export interface BudgetAlertRecord {
  id: number;
  projectId: number;
  threshold: number;
  actualCost: number;
  alertType: string;
  status: string;
  createdAt: string;
}

export interface OptimizationFinding {
  id: number;
  projectId: number;
  resourceIdentifier: string;
  findingType: string;
  problem: string;
  evidence: string;
  recommendation: string;
  implementationSteps: string[];
  potentialRisks: string;
  approvalRequired: boolean;
  estimatedSavings: number;
  riskLevel: string;
  status: string;
  createdAt: string;
}

export interface ForgottenCandidate {
  resourceIdentifier: string;
  resourceName: string;
  resourceType?: string;
  findingType: string;
  problem: string;
  evidence: string;
  recommendation: string;
  recommendedAction: string;
  estimatedMonthlyCost?: number;
  estimatedSavings: number;
  riskLevel: string;
  requiresConfirmation: boolean;
}

export interface ProtectionPolicy {
  id: number;
  projectId: number;
  protectionMode: 'MONITOR' | 'ASSISTED' | 'AUTONOMOUS' | string;
  thresholdPercentage: number;
  warningThresholds: number[];
  allowedResourceTypes: string[];
  protectedResources: string[];
  autoActionEnabled: boolean;
  createdAt?: string;
}

export interface ResourceActionRecord {
  id: number;
  projectId: number;
  resourceIdentifier: string;
  actionType: string;
  previousState: string;
  requestedState: string;
  executionStatus: string;
  approvedBy: string | null;
  reason: string;
  idempotencyKey: string;
  isSimulated: boolean;
  createdAt: string;
  completedAt: string | null;
}

export interface ProjectDetailResponse {
  project: ProjectSummary & {
    currency: string;
    protectionThreshold: number;
    tags: string[];
  };
  metrics: BudgetMetrics;
  unallocatedSpend: number;
  dailySeries: Array<{ date: string; actualCost: number }>;
  serviceBreakdown: Array<{ service: string; actualCost: number }>;
  resourceBreakdown: Array<{
    resourceIdentifier: string;
    awsService: string;
    actualCost: number;
  }>;
  resources: ProjectResourceItem[];
  budgetHistory: BudgetHistoryRecord[];
  alerts: BudgetAlertRecord[];
  findings: OptimizationFinding[];
  forgottenCandidates: ForgottenCandidate[];
  policy: ProtectionPolicy | null;
  actions: ResourceActionRecord[];
}

export interface NotificationItem {
  id: number;
  userId: number;
  projectId: number | null;
  title: string;
  description: string;
  severity: string;
  category: string;
  readStatus: boolean;
  createdAt: string;
}

export interface NotificationPreferences {
  budgetWarnings: boolean;
  criticalAlerts: boolean;
  optimizationFindings: boolean;
  protectionActions: boolean;
  restorationUpdates: boolean;
  awsErrors: boolean;
}

export interface AuditLogItem {
  id: number;
  userId: number | null;
  projectId: number | null;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface OverviewResponse {
  totals: {
    totalMonthlyBudget: number;
    totalActualSpend: number;
    totalForecastSpend: number;
    registeredProjects: number;
    warningProjects: number;
    criticalProjects: number;
    protectedProjects: number;
    estimatedOptimizationSavings: number;
    totalResources: number;
    stoppedResources: number;
  };
  dataContext: {
    hasDemoProjects: boolean;
    hasLiveProjects: boolean;
    freshness: {
      isStale: boolean;
      hoursOld: number | null;
      note: string;
    };
  };
  projects: ProjectSummary[];
  recentNotifications: NotificationItem[];
}

export interface BlastRadiusNode {
  id: string;
  label: string;
  category: 'project' | 'compute' | 'database' | 'storage' | 'networking' | 'shared';
  projectId?: number;
  status: string;
  criticality: string;
  isShared?: boolean;
  cost?: number;
}

export interface BlastRadiusEdge {
  source: string;
  target: string;
  relationship: string;
  verified: boolean;
}

export interface SharedProjectImpact {
  projectId: number;
  projectName: string;
  status: string;
  sharedResourcesOwned: string[];
  connectedProjects: string[];
  riskScore: 'low' | 'medium' | 'high';
  recommendations: string[];
}

export interface BlastRadiusResponse {
  nodes: BlastRadiusNode[];
  edges: BlastRadiusEdge[];
  sharedImpacts: SharedProjectImpact[];
}

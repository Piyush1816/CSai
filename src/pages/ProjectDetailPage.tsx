import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Cpu,
  DollarSign,
  Plus,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../services/api';
import type {
  OptimizationFinding,
  ProjectDetailResponse,
  ProtectionPolicy,
  ResourceActionRecord,
} from '../types/cloudshield';

type WorkspaceTab =
  | 'financials'
  | 'guard'
  | 'restoration'
  | 'resources'
  | 'optimise'
  | 'assistant';

interface ProtectionEvaluation {
  shouldTrigger: boolean;
  mode: string;
  canAutoExecute: boolean;
  requiresHumanIntervention: boolean;
  summary: string;
  eligibleToStop: Array<{
    resourceIdentifier: string;
    resourceName: string;
    resourceType: string;
    region: string;
    estimatedMonthlyCost: number;
  }>;
  protectedResources: Array<{
    resource: {
      resourceIdentifier: string;
      resourceName: string;
    };
    reason: string;
  }>;
}

interface RestorationEstimatePayload {
  estimate: {
    stoppedResources: Array<{
      resourceIdentifier: string;
      resourceName: string;
      resourceType: string;
      region: string;
      estimatedMonthlyCost: number;
    }>;
    estimatedRestartMonthlyCost: number;
    projectedMonthlyWithRestart: number;
    projectedMonthlyAfterOptimization: number;
    potentialOptimizationSavings: number;
    canFitExistingBudgetWithOptimization: boolean;
    recommendedBudget: number;
    awsAccountNotice: string;
  };
  openFindings: OptimizationFinding[];
  aiGuidance: string | null;
  isDemo: boolean;
}

interface AiConversation {
  id: number;
  title: string;
  messages: Array<{
    id: number;
    sender: string;
    message: string;
    createdAt: string;
  }>;
}

export const ProjectDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const projectId = Number(id);

  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [evaluation, setEvaluation] = useState<ProtectionEvaluation | null>(null);
  const [restorationData, setRestorationData] = useState<RestorationEstimatePayload | null>(null);
  const [conversations, setConversations] = useState<AiConversation[]>([]);

  const [tab, setTab] = useState<WorkspaceTab>('financials');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  // Cost range filter
  const [daysRange, setDaysRange] = useState<7 | 14 | 30>(14);
  const [dailySeries, setDailySeries] = useState<Array<{ date: string; actualCost: number }>>([]);

  // Budget revision form
  const [newBudgetVal, setNewBudgetVal] = useState('');
  const [budgetReason, setBudgetReason] = useState('');
  const [isTempException, setIsTempException] = useState(false);
  const [revisingBudget, setRevisingBudget] = useState(false);

  // Protection policy form
  const [policyMode, setPolicyMode] = useState<'MONITOR' | 'ASSISTED' | 'AUTONOMOUS'>('ASSISTED');
  const [policyThreshold, setPolicyThreshold] = useState('130');
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [executingGuard, setExecutingGuard] = useState(false);

  // Restoration form
  const [loadingEstimate, setLoadingEstimate] = useState(false);
  const [restoreBudgetInput, setRestoreBudgetInput] = useState('');
  const [restoreBudgetReason, setRestoreBudgetReason] = useState('');
  const [restoreTempException, setRestoreTempException] = useState(false);
  const [applyOpenOpts, setApplyOpenOpts] = useState(true);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Map resource form
  const [showAddRes, setShowAddRes] = useState(false);
  const [resForm, setResForm] = useState({
    resourceIdentifier: '',
    resourceName: '',
    resourceType: 'EC2_STAGING',
    awsService: 'Amazon EC2',
    region: 'us-east-1',
    criticality: 'medium',
    estimatedMonthlyCost: '12',
    cpuUtilization: '8',
    isShared: false,
  });
  const [addingRes, setAddingRes] = useState(false);

  // Gemini Optimization & Chat
  const [runningAiOpt, setRunningAiOpt] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [activeConvId, setActiveConvId] = useState<number | undefined>(undefined);
  const [sendingChat, setSendingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const sendingChatRef = useRef(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const [simulating, setSimulating] = useState(false);

  // Reset isolated project chat state whenever switching between projects
  useEffect(() => {
    setActiveConvId(undefined);
    setConversations([]);
    setChatError(null);
    setChatInput('');
    sendingChatRef.current = false;
    setSendingChat(false);
  }, [projectId]);

  const loadAll = useCallback(async () => {
    if (!Number.isInteger(projectId) || projectId <= 0) {
      setError('Invalid project identifier.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [detailResp, protResp, convResp] = await Promise.all([
        apiFetch<ProjectDetailResponse>(`/api/projects/${projectId}`),
        apiFetch<{ evaluation: ProtectionEvaluation; policy: ProtectionPolicy }>(
          `/api/projects/${projectId}/protection`
        ),
        apiFetch<{ conversations: AiConversation[] }>(`/api/projects/${projectId}/ai/conversations`),
      ]);
      setDetail(detailResp);
      setDailySeries(detailResp.dailySeries);
      setEvaluation(protResp.evaluation);
      setNewBudgetVal(String(detailResp.project.monthlyBudget));
      setRestoreBudgetInput(String(detailResp.project.monthlyBudget));
      setPolicyMode(
        (protResp.policy?.protectionMode as 'MONITOR' | 'ASSISTED' | 'AUTONOMOUS') || 'ASSISTED'
      );
      setPolicyThreshold(String(protResp.policy?.thresholdPercentage ?? 130));
      setConversations(convResp.conversations);
      setActiveConvId((prev) => {
        if (prev && convResp.conversations.some((c) => c.id === prev)) {
          return prev;
        }
        return convResp.conversations[0]?.id;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load project workspace.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleDaysChange = async (days: 7 | 14 | 30) => {
    setDaysRange(days);
    try {
      const resp = await apiFetch<{ dailySeries: Array<{ date: string; actualCost: number }> }>(
        `/api/projects/${projectId}/costs?days=${days}`
      );
      setDailySeries(resp.dailySeries);
    } catch {
      // Keep current series on transient fetch error
    }
  };

  const handleSimulateThreshold = async (targetPercentage: number) => {
    setSimulating(true);
    setBannerMsg(null);
    try {
      const resp = await apiFetch<{
        addedAmount: number;
        metrics: { actualSpend: number; percentageConsumed: number };
      }>(`/api/projects/${projectId}/demo/simulate-spend`, {
        method: 'POST',
        body: JSON.stringify({ targetPercentage }),
      });
      setBannerMsg(
        `DEMO SPIKE: Added +$${resp.addedAmount.toFixed(2)}. Actual spend is now $${resp.metrics.actualSpend.toFixed(2)} (${resp.metrics.percentageConsumed.toFixed(1)}% of monthly budget).`
      );
      await loadAll();
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setSimulating(false);
    }
  };

  const handleReviseBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(newBudgetVal);
    if (!Number.isFinite(val) || val <= 0 || budgetReason.trim().length < 3) return;
    setRevisingBudget(true);
    setBannerMsg(null);
    try {
      await apiFetch(`/api/projects/${projectId}/budget`, {
        method: 'PUT',
        body: JSON.stringify({
          monthlyBudget: val,
          reason: budgetReason.trim(),
          isTemporaryException: isTempException,
        }),
      });
      setBudgetReason('');
      setIsTempException(false);
      setBannerMsg(`Monthly budget updated to $${val.toFixed(2)} and recorded in budget history.`);
      await loadAll();
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Budget revision failed.');
    } finally {
      setRevisingBudget(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPolicy(true);
    setBannerMsg(null);
    try {
      await apiFetch(`/api/projects/${projectId}/protection`, {
        method: 'PUT',
        body: JSON.stringify({
          protectionMode: policyMode,
          thresholdPercentage: Number(policyThreshold) || 130,
          autoActionEnabled: policyMode === 'AUTONOMOUS',
        }),
      });
      setBannerMsg(`Protection policy updated to ${policyMode} mode (${policyThreshold}%).`);
      await loadAll();
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Failed to save policy.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleEvaluateGuard = async () => {
    setExecutingGuard(true);
    setBannerMsg(null);
    try {
      const resp = await apiFetch<{ evaluation: ProtectionEvaluation; actions: ResourceActionRecord[] }>(
        `/api/projects/${projectId}/protection/evaluate`,
        { method: 'POST' }
      );
      setEvaluation(resp.evaluation);
      setBannerMsg(resp.evaluation.summary);
      await loadAll();
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Protection evaluation failed.');
    } finally {
      setExecutingGuard(false);
    }
  };

  const handleApproveProtection = async () => {
    setExecutingGuard(true);
    setBannerMsg(null);
    try {
      const resp = await apiFetch<{ protectedModeActive: boolean; isSimulated: boolean; actions: ResourceActionRecord[] }>(
        `/api/projects/${projectId}/protection/approve`,
        {
          method: 'POST',
          body: JSON.stringify({
            reason: 'Operator approved Budget Guard protection stop for eligible non-critical compute.',
          }),
        }
      );
      setBannerMsg(
        resp.protectedModeActive
          ? `${resp.isSimulated ? 'DEMO ' : ''}Protected Mode activated. Stopped ${resp.actions.length} eligible non-critical resource(s).`
          : 'No eligible resources were stopped. Check action status details below.'
      );
      await loadAll();
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Protection approval failed.');
    } finally {
      setExecutingGuard(false);
    }
  };

  const loadRestorationEstimate = useCallback(async () => {
    setLoadingEstimate(true);
    try {
      const data = await apiFetch<RestorationEstimatePayload>(
        `/api/projects/${projectId}/restore/estimate`,
        {
          method: 'POST',
          body: JSON.stringify({ includeAiGuidance: true }),
        }
      );
      setRestorationData(data);
      if (data.estimate.recommendedBudget > 0) {
        setRestoreBudgetInput(String(data.estimate.recommendedBudget));
      }
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Failed to calculate restoration estimate.');
    } finally {
      setLoadingEstimate(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (tab === 'restoration' && !restorationData && detail) {
      loadRestorationEstimate();
    }
  }, [tab, restorationData, detail, loadRestorationEstimate]);

  const handleApproveRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmRestore) return;
    setRestoring(true);
    setBannerMsg(null);
    try {
      const parsedBudget = Number(restoreBudgetInput);
      const resp = await apiFetch<{ restored: boolean; isSimulated: boolean; finalBudget: number }>(
        `/api/projects/${projectId}/restore/approve`,
        {
          method: 'POST',
          body: JSON.stringify({
            revisedBudget:
              Number.isFinite(parsedBudget) && parsedBudget > 0 ? parsedBudget : undefined,
            budgetReason: restoreBudgetReason.trim() || undefined,
            isTemporaryException: restoreTempException,
            applyOpenOptimizations: applyOpenOpts,
            confirmedApproval: true,
          }),
        }
      );
      setConfirmRestore(false);
      setRestorationData(null);
      setBannerMsg(
        resp.restored
          ? `${resp.isSimulated ? 'DEMO ' : ''}Service restoration confirmed. Monitoring resumed at $${resp.finalBudget.toFixed(2)}/mo.`
          : 'Restoration attempted but AWS did not confirm running state. Inspect action log.'
      );
      await loadAll();
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Service restoration failed.');
    } finally {
      setRestoring(false);
    }
  };

  const handleAddResource = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingRes(true);
    setBannerMsg(null);
    try {
      await apiFetch(`/api/projects/${projectId}/resources`, {
        method: 'POST',
        body: JSON.stringify({
          resourceIdentifier: resForm.resourceIdentifier.trim(),
          resourceName: resForm.resourceName.trim(),
          resourceType: resForm.resourceType,
          awsService: resForm.awsService,
          region: resForm.region,
          criticality: resForm.criticality,
          estimatedMonthlyCost: Number(resForm.estimatedMonthlyCost) || 0,
          cpuUtilization: Number(resForm.cpuUtilization) || 0,
          isShared: resForm.isShared,
        }),
      });
      setShowAddRes(false);
      setResForm({
        resourceIdentifier: '',
        resourceName: '',
        resourceType: 'EC2_STAGING',
        awsService: 'Amazon EC2',
        region: 'us-east-1',
        criticality: 'medium',
        estimatedMonthlyCost: '12',
        cpuUtilization: '8',
        isShared: false,
      });
      setBannerMsg('Resource mapped to project and logged in audit trail.');
      await loadAll();
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Unable to map resource.');
    } finally {
      setAddingRes(false);
    }
  };

  const handleRunGeminiOptimization = async () => {
    setRunningAiOpt(true);
    setBannerMsg(null);
    try {
      const resp = await apiFetch<{ findings: OptimizationFinding[] }>(
        `/api/projects/${projectId}/ai/optimise`,
        { method: 'POST' }
      );
      setBannerMsg(
        `Gemini generated ${resp.findings.length} structured optimization plan(s) anchored to deterministic savings bounds.`
      );
      await loadAll();
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Gemini optimization failed.');
    } finally {
      setRunningAiOpt(false);
    }
  };

  const handleFindingStatus = async (
    findingId: number,
    status: 'approved' | 'dismissed' | 'applied'
  ) => {
    try {
      await apiFetch(`/api/projects/${projectId}/findings/${findingId}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      await loadAll();
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Unable to update finding status.');
    }
  };

  const handleSendChat = async (promptOverride?: string) => {
    if (sendingChatRef.current || sendingChat) return;
    const text = (promptOverride ?? chatInput).trim();
    if (!text) return;

    sendingChatRef.current = true;
    setSendingChat(true);
    setChatError(null);
    setBannerMsg(null);

    const validConvId =
      activeConvId && conversations.some((c) => c.id === activeConvId)
        ? activeConvId
        : conversations[0]?.id;

    try {
      const resp = await apiFetch<{
        conversationId: number;
        conversationTitle?: string;
        userMessage: { id: number; sender: string; message: string; createdAt: string };
        assistantMessage: { id: number; sender: string; message: string; createdAt: string };
        messages?: Array<{ id: number; sender: string; message: string; createdAt: string }>;
      }>(`/api/projects/${projectId}/ai/chat`, {
        method: 'POST',
        timeoutMs: 45000,
        body: JSON.stringify({
          message: text,
          conversationId: validConvId,
        }),
      });

      if (promptOverride === undefined) {
        setChatInput('');
      }
      setActiveConvId(resp.conversationId);

      setConversations((prev) => {
        const updatedMessages =
          resp.messages && resp.messages.length > 0
            ? resp.messages
            : [
                ...(prev.find((c) => c.id === resp.conversationId)?.messages ?? []),
                resp.userMessage,
                resp.assistantMessage,
              ];

        const exists = prev.some((c) => c.id === resp.conversationId);
        if (exists) {
          return prev.map((c) =>
            c.id === resp.conversationId ? { ...c, messages: updatedMessages } : c
          );
        }
        return [
          {
            id: resp.conversationId,
            title: resp.conversationTitle || text.slice(0, 64),
            messages: updatedMessages,
          },
          ...prev,
        ];
      });
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Gemini project assistant is currently unavailable.';
      setChatError(errMsg);
    } finally {
      sendingChatRef.current = false;
      setSendingChat(false);
    }
  };

  useEffect(() => {
    if (tab !== 'assistant') return;
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [tab, conversations, activeConvId, sendingChat, chatError]);

  if (loading && !detail) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-16 rounded-2xl bg-white/5" />
        <div className="h-96 rounded-2xl bg-white/5" />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="rounded-2xl border border-red-500/35 bg-red-950/30 p-6 text-sm text-red-200 space-y-3">
        <div>{error || 'Project could not be loaded.'}</div>
        <Link to="/projects" className="inline-flex items-center gap-1.5 text-cyan-300 text-xs">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Projects
        </Link>
      </div>
    );
  }

  const { project, metrics, resources, findings, forgottenCandidates, actions, budgetHistory } =
    detail;
  const activeConv = conversations.find((c) => c.id === activeConvId) ?? conversations[0] ?? null;
  const stoppedCount = resources.filter((r) => r.lifecycleStatus === 'stopped').length;
  const lastAction = actions[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Project Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <Link
            to="/projects"
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Projects
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">
              {project.name}
            </h1>
            <span className="text-slate-600">·</span>
            <span
              className={`text-xs font-semibold uppercase tracking-wider ${
                project.isDemo ? 'text-amber-300' : 'text-emerald-300'
              }`}
            >
              {project.isDemo ? 'DEMO DATA (SIMULATED)' : 'CONNECTED AWS DATA'}
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-xs uppercase text-slate-400">
              {project.environment} · {project.criticality} · {project.protectionMode}
            </span>
          </div>
          {project.description && (
            <p className="mt-1 text-xs text-slate-400">{project.description}</p>
          )}
        </div>

        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-white/10 bg-[#0a1026] px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white lg:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Sync View
        </button>
      </div>

      {/* Dramatic Protected Mode Banner */}
      {project.status === 'protected' && (
        <div className="rounded-2xl border border-violet-500/45 bg-gradient-to-r from-[#1c103b] via-[#131136] to-[#0d122d] p-6 shadow-xl">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-violet-300">
                <ShieldAlert className="h-4 w-4" />
                Protected Mode Active {project.isDemo ? '· Demo Simulation' : ''}
              </div>
              <h2 className="font-display text-xl font-bold text-white">
                Non-critical compute halted to arrest budget overrun ({metrics.percentageConsumed}%
                consumed)
              </h2>
              <p className="text-xs leading-relaxed text-violet-100/80 max-w-2xl">
                Actual spend reached{' '}
                <strong className="font-mono">${metrics.actualSpend.toFixed(2)}</strong> against the{' '}
                <strong className="font-mono">${metrics.monthlyBudget.toFixed(2)}</strong> budget (
                {metrics.overBudgetPercentage}% over budget). {stoppedCount} eligible compute
                resource(s) stopped; databases, persistent storage, and shared services remain
                safeguarded.
                {lastAction && (
                  <> Last action: {new Date(lastAction.createdAt).toLocaleString()}.</>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setTab('restoration')}
                className="inline-flex items-center gap-2 rounded-xl bg-violet-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-400 transition-colors whitespace-nowrap"
              >
                <RefreshCw className="h-4 w-4" />
                Plan Service Restoration
              </button>
              <button
                type="button"
                onClick={() => setTab('optimise')}
                className="inline-flex items-center gap-2 rounded-xl border border-violet-400/40 bg-violet-500/15 px-4 py-2.5 text-xs font-semibold text-violet-100 hover:bg-violet-500/25 transition-colors whitespace-nowrap"
              >
                <Sparkles className="h-4 w-4" />
                View Savings Plans
              </button>
            </div>
          </div>
        </div>
      )}

      {bannerMsg && (
        <div className="rounded-xl border border-cyan-500/35 bg-cyan-950/35 px-4 py-3 text-sm text-cyan-100 flex items-center justify-between gap-4">
          <span>{bannerMsg}</span>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            className="text-xs text-cyan-300 hover:text-white shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Workspace Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-white/10 pb-3">
        {(
          [
            { id: 'financials', label: 'Financials & Forecast', icon: DollarSign },
            { id: 'guard', label: 'Budget Guard', icon: Shield },
            { id: 'restoration', label: `Restoration (${stoppedCount})`, icon: RefreshCw },
            {
              id: 'resources',
              label: `Resources & Waste (${resources.length})`,
              icon: Cpu,
            },
            {
              id: 'optimise',
              label: `Gemini Optimisation (${findings.filter((f) => f.status === 'open').length})`,
              icon: Sparkles,
            },
            { id: 'assistant', label: 'Project AI Assistant', icon: Bot },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                  : 'border border-transparent text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: FINANCIALS & FORECAST */}
      {tab === 'financials' && (
        <div className="space-y-6">
          {/* 4 Metric Cards */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-5">
              <div className="text-xs text-slate-400">Monthly Budget</div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-white">
                ${metrics.monthlyBudget.toFixed(2)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Remaining:{' '}
                <span className={metrics.remainingBudget < 0 ? 'text-red-400' : 'text-emerald-300'}>
                  ${metrics.remainingBudget.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-5">
              <div className="text-xs text-slate-400">Actual Spend</div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-cyan-300">
                ${metrics.actualSpend.toFixed(2)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {metrics.percentageConsumed.toFixed(1)}% consumed · Avg ${metrics.dailyAverage.toFixed(2)}
                /day
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-5">
              <div className="text-xs text-slate-400">Month-End Forecast</div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-300">
                ${metrics.forecastMonthlySpend.toFixed(2)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {metrics.estimatedExhaustionDate
                  ? `Est. exhaustion: ${metrics.estimatedExhaustionDate}`
                  : 'Within budget trajectory'}
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-5">
              <div className="text-xs text-slate-400">Unallocated / Untagged Spend</div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-100">
                ${detail.unallocatedSpend.toFixed(2)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Resources missing mandatory Project tag
              </div>
            </div>
          </div>

          {/* Demo Threshold Simulator (ONLY for DEMO projects) */}
          {project.isDemo && (
            <div className="rounded-2xl border border-amber-500/30 bg-[#101325] p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                    Isolated Demo Spend Threshold Simulator
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    Simulate cloud spend surges on this demo project to test 75%, 90%, 100%, 120%,
                    130%, and &gt;130% Budget Guard escalation in real time.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {[75, 90, 100, 120, 130, 135].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      disabled={simulating}
                      onClick={() => handleSimulateThreshold(pct)}
                      className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 font-mono text-xs font-semibold transition-colors disabled:opacity-50 ${
                        pct > 130
                          ? 'border-violet-400/45 bg-violet-500/20 text-violet-200 hover:bg-violet-500/30'
                          : pct >= 100
                            ? 'border-red-400/35 bg-red-500/15 text-red-200 hover:bg-red-500/25'
                            : 'border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                      }`}
                    >
                      <Zap className="h-3 w-3" />
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Charts Row */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#0a1026] p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    Daily Expenditure Curve
                  </h3>
                  <p className="text-xs text-slate-400">
                    {project.isDemo ? 'Simulated daily spend ledger' : 'AWS Cost Explorer daily spend'}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {([7, 14, 30] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => handleDaysChange(d)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-mono ${
                        daysRange === d
                          ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/35'
                          : 'text-slate-400 hover:text-white border border-transparent'
                      }`}
                    >
                      {d}D
                    </button>
                  ))}
                </div>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dailySeries}>
                    <defs>
                      <linearGradient id="spendGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.38} />
                        <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis
                      dataKey="date"
                      stroke="#64748b"
                      tick={{ fontSize: 11 }}
                      tickFormatter={(v: string) => v.slice(5)}
                    />
                    <YAxis stroke="#64748b" tick={{ fontSize: 11 }} tickFormatter={(v) => `$${v}`} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#091026',
                        borderColor: 'rgba(255,255,255,0.12)',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown) => [`$${Number(val).toFixed(2)}`, 'Daily Spend']}
                    />
                    <Area
                      type="monotone"
                      dataKey="actualCost"
                      stroke="#22d3ee"
                      strokeWidth={2}
                      fill="url(#spendGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#0a1026] p-5">
              <h3 className="font-display text-base font-semibold text-white">
                Spend by AWS Service
              </h3>
              <p className="text-xs text-slate-400 mb-4">Aggregated cost distribution</p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={detail.serviceBreakdown} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis type="number" stroke="#64748b" tick={{ fontSize: 11 }} tickFormatter={(v) => `$${v}`} />
                    <YAxis
                      type="category"
                      dataKey="service"
                      width={110}
                      stroke="#94a3b8"
                      tick={{ fontSize: 11 }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#091026',
                        borderColor: 'rgba(255,255,255,0.12)',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown) => [`$${Number(val).toFixed(2)}`, 'Actual Cost']}
                    />
                    <Bar dataKey="actualCost" fill="#8b5cf6" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Revise Budget + Budget History */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleReviseBudget}
              className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#0a1026] p-5 space-y-4"
            >
              <h3 className="font-display text-base font-semibold text-white">
                Revise Monthly Budget
              </h3>
              <div>
                <label className="block text-xs text-slate-400 mb-1">New Allocation (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={newBudgetVal}
                  onChange={(e) => setNewBudgetVal(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 font-mono text-sm text-white focus:border-cyan-400/50 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Revision Rationale</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={budgetReason}
                  onChange={(e) => setBudgetReason(e.target.value)}
                  placeholder="e.g., Seasonal traffic growth approved by FinOps"
                  className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 text-sm text-white focus:border-cyan-400/50 focus:outline-none"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isTempException}
                  onChange={(e) => setIsTempException(e.target.checked)}
                  className="rounded border-white/20 bg-transparent text-cyan-500"
                />
                Record as a temporary budget exception
              </label>
              <button
                type="submit"
                disabled={revisingBudget}
                className="w-full rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                {revisingBudget ? 'Updating Budget...' : 'Save Budget Revision'}
              </button>
            </form>

            <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#0a1026] p-5">
              <h3 className="font-display text-base font-semibold text-white mb-4">
                Budget Revision History
              </h3>
              {budgetHistory.length === 0 ? (
                <p className="text-xs text-slate-500">No budget revisions recorded yet.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {budgetHistory.map((h) => (
                    <div key={h.id} className="py-3 flex items-start justify-between gap-4 text-xs">
                      <div>
                        <div className="font-mono font-semibold text-white tabular-nums">
                          ${h.oldBudget.toFixed(2)} → ${h.newBudget.toFixed(2)}
                          {h.isTemporaryException && (
                            <span className="ml-2 text-amber-300 font-sans">
                              · Temporary Exception
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-slate-400">{h.reason}</div>
                      </div>
                      <div className="text-right text-slate-500 shrink-0">
                        <div>{h.approvedBy}</div>
                        <div>{new Date(h.createdAt).toLocaleDateString()}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BUDGET GUARD & PROTECTED MODE */}
      {tab === 'guard' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-xs text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" />
            <span>
              AWS Cost Explorer data can lag by up to 24 hours, and stopping an EC2 instance halts
              compute charges while attached EBS volumes and Elastic IPs still accrue storage fees.
              CloudShield AI never claims a live AWS stop succeeded until the AWS EC2 API confirms it.
            </span>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Policy Settings */}
            <form
              onSubmit={handleSavePolicy}
              className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#0a1026] p-6 space-y-4"
            >
              <h3 className="font-display text-lg font-semibold text-white">
                Protection Policy Controls
              </h3>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Enforcement Mode</label>
                <select
                  value={policyMode}
                  onChange={(e) =>
                    setPolicyMode(e.target.value as 'MONITOR' | 'ASSISTED' | 'AUTONOMOUS')
                  }
                  className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2.5 text-sm text-white"
                >
                  <option value="MONITOR">MONITOR — Alerts &amp; audit only</option>
                  <option value="ASSISTED">ASSISTED — Default; requires operator approval</option>
                  <option value="AUTONOMOUS">
                    AUTONOMOUS — Auto-stop eligible non-prod over threshold
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Hard Protection Threshold (%)
                </label>
                <input
                  type="number"
                  min={100}
                  max={300}
                  value={policyThreshold}
                  onChange={(e) => setPolicyThreshold(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2.5 font-mono text-sm text-white"
                />
                <p className="mt-1.5 text-[11px] text-slate-500">
                  Protection triggers strictly when actual spend exceeds this percentage (e.g.,
                  actualSpend &gt; 130%). Forecasts never trigger shutdowns.
                </p>
              </div>
              <button
                type="submit"
                disabled={savingPolicy}
                className="w-full rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                {savingPolicy ? 'Saving Policy...' : 'Update Protection Policy'}
              </button>
            </form>

            {/* Live Policy Evaluation */}
            <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#0a1026] p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-white">
                    Deterministic Protection Plan
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {evaluation?.summary || 'Evaluate policy to inspect stop eligibility.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={executingGuard}
                    onClick={handleEvaluateGuard}
                    className="rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
                  >
                    Re-Evaluate Guard
                  </button>
                  {evaluation && evaluation.eligibleToStop.length > 0 && (
                    <button
                      type="button"
                      disabled={executingGuard}
                      onClick={handleApproveProtection}
                      className="rounded-xl bg-violet-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-violet-400 disabled:opacity-50"
                    >
                      Approve Protection Stop
                    </button>
                  )}
                </div>
              </div>

              {evaluation && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-white/10 bg-[#060b1c] p-4 space-y-2">
                    <div className="text-xs font-semibold text-violet-300">
                      Eligible Non-Critical Targets ({evaluation.eligibleToStop.length})
                    </div>
                    {evaluation.eligibleToStop.length === 0 ? (
                      <div className="text-xs text-slate-500">
                        No running non-critical compute eligible right now.
                      </div>
                    ) : (
                      evaluation.eligibleToStop.map((r) => (
                        <div
                          key={r.resourceIdentifier}
                          className="text-xs flex items-center justify-between border-t border-white/5 pt-2"
                        >
                          <div>
                            <div className="text-white font-medium">{r.resourceName}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {r.resourceIdentifier} · {r.resourceType}
                            </div>
                          </div>
                          <span className="font-mono text-slate-300">
                            ${r.estimatedMonthlyCost.toFixed(2)}/mo
                          </span>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="rounded-xl border border-white/10 bg-[#060b1c] p-4 space-y-2">
                    <div className="text-xs font-semibold text-emerald-300">
                      Safeguarded / Never Stopped ({evaluation.protectedResources.length})
                    </div>
                    {evaluation.protectedResources.map((entry) => (
                      <div
                        key={entry.resource.resourceIdentifier}
                        className="text-xs border-t border-white/5 pt-2"
                      >
                        <div className="text-white font-medium">{entry.resource.resourceName}</div>
                        <div className="text-[11px] text-slate-400">{entry.reason}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Resource Action Audit Log */}
          <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-6">
            <h3 className="font-display text-base font-semibold text-white mb-4">
              Resource Protection &amp; Lifecycle Action Log
            </h3>
            {actions.length === 0 ? (
              <p className="text-xs text-slate-500">No resource lifecycle actions logged yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/10 text-slate-400">
                    <tr>
                      <th className="pb-2.5 pr-4">Resource</th>
                      <th className="pb-2.5 pr-4">Action</th>
                      <th className="pb-2.5 pr-4">Status</th>
                      <th className="pb-2.5 pr-4">Approved By</th>
                      <th className="pb-2.5 pr-4">Reason</th>
                      <th className="pb-2.5">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {actions.map((a) => (
                      <tr key={a.id}>
                        <td className="py-3 pr-4 font-mono text-slate-200">{a.resourceIdentifier}</td>
                        <td className="py-3 pr-4 text-slate-300">{a.actionType}</td>
                        <td className="py-3 pr-4 font-mono text-cyan-300">
                          {a.executionStatus} {a.isSimulated ? '(DEMO)' : ''}
                        </td>
                        <td className="py-3 pr-4 text-slate-300">{a.approvedBy || 'Pending'}</td>
                        <td className="py-3 pr-4 text-slate-400 max-w-xs">{a.reason}</td>
                        <td className="py-3 text-slate-500 whitespace-nowrap">
                          {new Date(a.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: CONTROLLED SERVICE RESTORATION */}
      {tab === 'restoration' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-lg font-semibold text-white">
                Controlled Service Restoration Workflow
              </h3>
              <p className="text-xs text-slate-400">
                Review restart cost impact, evaluate optimization-first alternatives, and restore
                stopped resources in dependency order.
              </p>
            </div>
            <button
              type="button"
              onClick={loadRestorationEstimate}
              disabled={loadingEstimate}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0a1026] px-3.5 py-2 text-xs text-slate-200 hover:border-cyan-400/40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingEstimate ? 'animate-spin' : ''}`} />
              Recalculate Estimate
            </button>
          </div>

          {loadingEstimate ? (
            <div className="h-56 rounded-2xl bg-white/5 animate-pulse" />
          ) : !restorationData || restorationData.estimate.stoppedResources.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-8 text-center space-y-2">
              <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-400" />
              <div className="font-display text-base font-semibold text-white">
                All project resources are currently running
              </div>
              <p className="text-xs text-slate-400">
                No stopped resources require restoration at this time.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7 space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-4">
                    <div className="text-xs text-slate-400">Restart Cost</div>
                    <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-white">
                      +${restorationData.estimate.estimatedRestartMonthlyCost.toFixed(2)}/mo
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-4">
                    <div className="text-xs text-slate-400">Projected (No Optim.)</div>
                    <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-amber-300">
                      ${restorationData.estimate.projectedMonthlyWithRestart.toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-4">
                    <div className="text-xs text-slate-400">Projected (With Optim.)</div>
                    <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-emerald-300">
                      ${restorationData.estimate.projectedMonthlyAfterOptimization.toFixed(2)}
                    </div>
                  </div>
                </div>

                {restorationData.estimate.canFitExistingBudgetWithOptimization && (
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
                    Applying open optimization findings saves $
                    {restorationData.estimate.potentialOptimizationSavings.toFixed(2)}/mo—allowing
                    restoration without raising the current ${project.monthlyBudget.toFixed(2)}{' '}
                    monthly budget.
                  </div>
                )}

                {restorationData.aiGuidance && (
                  <div className="rounded-2xl border border-cyan-500/30 bg-[#09122b] p-5 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
                      <Sparkles className="h-4 w-4" />
                      Gemini Restoration Advisory
                    </div>
                    <p className="text-xs leading-relaxed text-slate-200 whitespace-pre-line">
                      {restorationData.aiGuidance}
                    </p>
                  </div>
                )}

                <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-5 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Dependency-Ordered Restoration Sequence
                  </div>
                  {restorationData.estimate.stoppedResources.map((r, idx) => (
                    <div
                      key={r.resourceIdentifier}
                      className="flex items-center justify-between rounded-xl border border-white/10 bg-[#060b1c] px-4 py-3 text-xs"
                    >
                      <div>
                        <span className="font-mono text-cyan-300 mr-2">#{idx + 1}</span>
                        <span className="font-semibold text-white">{r.resourceName}</span>
                        <span className="ml-2 font-mono text-slate-500">{r.resourceIdentifier}</span>
                      </div>
                      <span className="font-mono text-slate-300">
                        ${r.estimatedMonthlyCost.toFixed(2)}/mo
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <form
                onSubmit={handleApproveRestore}
                className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#0a1026] p-6 space-y-4 h-fit"
              >
                <h4 className="font-display text-base font-semibold text-white">
                  Approve Restoration &amp; Budget Controls
                </h4>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Revised Monthly Budget (USD — recommended floor: $
                    {restorationData.estimate.recommendedBudget.toFixed(2)})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={restoreBudgetInput}
                    onChange={(e) => setRestoreBudgetInput(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 font-mono text-sm text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Budget Revision / Exception Note
                  </label>
                  <input
                    type="text"
                    value={restoreBudgetReason}
                    onChange={(e) => setRestoreBudgetReason(e.target.value)}
                    placeholder="Approved after reviewing optimization savings"
                    className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 text-sm text-white"
                  />
                </div>

                <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyOpenOpts}
                    onChange={(e) => setApplyOpenOpts(e.target.checked)}
                    className="mt-0.5 rounded border-white/20 bg-transparent text-cyan-500"
                  />
                  <span>
                    Approve all open optimization recommendations (est. saving $
                    {restorationData.estimate.potentialOptimizationSavings.toFixed(2)}/mo) alongside
                    restoration.
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={restoreTempException}
                    onChange={(e) => setRestoreTempException(e.target.checked)}
                    className="mt-0.5 rounded border-white/20 bg-transparent text-cyan-500"
                  />
                  <span>Mark budget adjustment as a temporary exception.</span>
                </label>

                <label className="flex items-start gap-2.5 rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-3 text-xs text-cyan-100 cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={confirmRestore}
                    onChange={(e) => setConfirmRestore(e.target.checked)}
                    className="mt-0.5 rounded border-cyan-400/50 bg-transparent text-cyan-500"
                  />
                  <span>
                    I explicitly approve restoring the {restorationData.estimate.stoppedResources.length}{' '}
                    stopped resource(s) and resuming budget guard monitoring.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={restoring || !confirmRestore}
                  className="w-full rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-45"
                >
                  {restoring ? 'Verifying & Restoring...' : 'Approve & Restore Services'}
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: RESOURCES & FORGOTTEN RESOURCE DETECTION */}
      {tab === 'resources' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-lg font-semibold text-white">
                Mapped Project Resources
              </h3>
              <p className="text-xs text-slate-400">
                Inspect running vs stopped status, CPU utilization, criticality, and shared flags.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddRes((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
            >
              <Plus className="h-3.5 w-3.5" />
              Map Resource
            </button>
          </div>

          {showAddRes && (
            <form
              onSubmit={handleAddResource}
              className="rounded-2xl border border-cyan-500/30 bg-[#0a1026] p-5 grid grid-cols-1 gap-3 sm:grid-cols-3"
            >
              <input
                type="text"
                required
                placeholder="Resource ID (e.g. i-09f87a12bc)"
                value={resForm.resourceIdentifier}
                onChange={(e) => setResForm({ ...resForm, resourceIdentifier: e.target.value })}
                className="rounded-xl border border-white/10 bg-[#060a19] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                required
                placeholder="Display Name"
                value={resForm.resourceName}
                onChange={(e) => setResForm({ ...resForm, resourceName: e.target.value })}
                className="rounded-xl border border-white/10 bg-[#060a19] px-3 py-2 text-xs text-white"
              />
              <select
                value={resForm.resourceType}
                onChange={(e) => setResForm({ ...resForm, resourceType: e.target.value })}
                className="rounded-xl border border-white/10 bg-[#060a19] px-3 py-2 text-xs text-white"
              >
                <option value="EC2_STAGING">EC2_STAGING</option>
                <option value="EC2_DEV">EC2_DEV</option>
                <option value="EC2_NON_PROD">EC2_NON_PROD</option>
                <option value="EBS_UNATTACHED">EBS_UNATTACHED</option>
                <option value="RDS">RDS (Database)</option>
                <option value="S3">S3 (Storage)</option>
                <option value="NAT_GATEWAY">NAT_GATEWAY</option>
              </select>
              <input
                type="text"
                placeholder="AWS Service"
                value={resForm.awsService}
                onChange={(e) => setResForm({ ...resForm, awsService: e.target.value })}
                className="rounded-xl border border-white/10 bg-[#060a19] px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Est. Monthly Cost ($)"
                value={resForm.estimatedMonthlyCost}
                onChange={(e) => setResForm({ ...resForm, estimatedMonthlyCost: e.target.value })}
                className="rounded-xl border border-white/10 bg-[#060a19] px-3 py-2 font-mono text-xs text-white"
              />
              <input
                type="number"
                placeholder="Avg CPU %"
                value={resForm.cpuUtilization}
                onChange={(e) => setResForm({ ...resForm, cpuUtilization: e.target.value })}
                className="rounded-xl border border-white/10 bg-[#060a19] px-3 py-2 font-mono text-xs text-white"
              />
              <div className="sm:col-span-3 flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={resForm.isShared}
                    onChange={(e) => setResForm({ ...resForm, isShared: e.target.checked })}
                    className="rounded border-white/20 bg-transparent text-cyan-500"
                  />
                  Shared across multiple projects (safeguarded from auto-stop)
                </label>
                <button
                  type="submit"
                  disabled={addingRes}
                  className="rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950"
                >
                  {addingRes ? 'Mapping...' : 'Save Resource'}
                </button>
              </div>
            </form>
          )}

          <div className="rounded-2xl border border-white/10 bg-[#0a1026] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400">
                <tr>
                  <th className="p-4">Resource</th>
                  <th className="p-4">Type / Service</th>
                  <th className="p-4">State</th>
                  <th className="p-4">CPU</th>
                  <th className="p-4">Criticality</th>
                  <th className="p-4 text-right">Est. Monthly</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {resources.map((r) => (
                  <tr key={r.id}>
                    <td className="p-4">
                      <div className="font-semibold text-white">{r.resourceName}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {r.resourceIdentifier} · {r.region}
                      </div>
                    </td>
                    <td className="p-4 text-slate-300">
                      {r.resourceType} · {r.awsService}
                    </td>
                    <td className="p-4 font-mono">
                      <span
                        className={
                          r.lifecycleStatus === 'stopped'
                            ? 'text-violet-300'
                            : r.lifecycleStatus === 'unattached'
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                        }
                      >
                        {r.lifecycleStatus}
                      </span>
                    </td>
                    <td className="p-4 font-mono tabular-nums text-slate-300">
                      {r.cpuUtilization.toFixed(1)}%
                    </td>
                    <td className="p-4 text-slate-300">
                      {r.criticality} {r.isShared ? '· Shared' : ''}
                    </td>
                    <td className="p-4 text-right font-mono tabular-nums text-white">
                      ${r.estimatedMonthlyCost.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Forgotten Resource Candidates */}
          <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-6 space-y-4">
            <div>
              <h4 className="font-display text-base font-semibold text-white">
                Forgotten &amp; Waste Resource Candidates ({forgottenCandidates.length})
              </h4>
              <p className="text-xs text-slate-400 mt-0.5">
                Multi-signal heuristic detection (idle compute, unattached EBS, missing Project
                tags). All actions require human confirmation.
              </p>
            </div>
            {forgottenCandidates.length === 0 ? (
              <p className="text-xs text-slate-500">
                No forgotten or untagged resource candidates detected on this project.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {forgottenCandidates.map((c) => (
                  <div
                    key={`${c.resourceIdentifier}-${c.findingType}`}
                    className="rounded-xl border border-amber-500/25 bg-[#060b1c] p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-white">{c.resourceName}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {c.resourceIdentifier} · {c.findingType}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold text-emerald-300">
                        Save ${c.estimatedSavings.toFixed(2)}/mo
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">{c.evidence}</p>
                    <div className="text-xs text-cyan-300">{c.recommendedAction}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: GEMINI STRUCTURED OPTIMISATION */}
      {tab === 'optimise' && (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-display text-lg font-semibold text-white">
                Gemini AI Optimization Recommendations
              </h3>
              <p className="text-xs text-slate-400">
                Every recommendation includes Problem, Evidence, Solution, Deterministic Savings
                Estimate, Implementation Steps, Potential Risks, and Approval status.
              </p>
            </div>
            <button
              type="button"
              disabled={runningAiOpt}
              onClick={handleRunGeminiOptimization}
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap self-start sm:self-auto"
            >
              <Sparkles className="h-4 w-4" />
              {runningAiOpt ? 'Running Gemini Analysis...' : 'Run Gemini Analysis'}
            </button>
          </div>

          {findings.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-8 text-center text-xs text-slate-400">
              No optimization findings stored yet. Run Gemini Analysis to generate structured savings
              plans for {project.name}.
            </div>
          ) : (
            <div className="space-y-4">
              {findings.map((f) => (
                <div
                  key={f.id}
                  className="rounded-2xl border border-white/10 bg-[#0a1026] p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono text-cyan-300">
                        {f.resourceIdentifier} · {f.findingType} · Risk: {f.riskLevel} · Status:{' '}
                        <span className="uppercase text-white">{f.status}</span>
                      </div>
                      <h4 className="mt-1 font-display text-base font-bold text-white">
                        {f.problem}
                      </h4>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-lg font-bold text-emerald-300">
                        ${f.estimatedSavings.toFixed(2)}/mo
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {f.approvalRequired ? 'Operator Approval Required' : 'Low-Risk Guidance'}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
                    <div className="rounded-xl border border-white/10 bg-[#060b1c] p-3.5 space-y-1">
                      <div className="font-semibold text-slate-300">Observed Evidence</div>
                      <p className="text-slate-400 leading-relaxed">{f.evidence}</p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-[#060b1c] p-3.5 space-y-1">
                      <div className="font-semibold text-slate-300">Recommended Solution</div>
                      <p className="text-slate-200 leading-relaxed">{f.recommendation}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
                    <div className="space-y-1.5">
                      <div className="font-semibold text-slate-300">Implementation Steps</div>
                      <ol className="list-decimal list-inside space-y-1 text-slate-400">
                        {(f.implementationSteps || []).map((step, i) => (
                          <li key={i}>{step}</li>
                        ))}
                      </ol>
                    </div>
                    <div className="space-y-1.5">
                      <div className="font-semibold text-slate-300">Potential Risks</div>
                      <p className="text-slate-400 leading-relaxed">{f.potentialRisks}</p>
                    </div>
                  </div>

                  {f.status === 'open' && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
                      <button
                        type="button"
                        onClick={() => handleFindingStatus(f.id, 'approved')}
                        className="rounded-xl bg-emerald-500/20 border border-emerald-400/40 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30"
                      >
                        Approve Plan
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFindingStatus(f.id, 'applied')}
                        className="rounded-xl bg-cyan-500/15 border border-cyan-400/35 px-3.5 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25"
                      >
                        Mark Applied
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFindingStatus(f.id, 'dismissed')}
                        className="inline-flex items-center gap-1 rounded-xl border border-white/10 px-3.5 py-1.5 text-xs text-slate-400 hover:text-white"
                      >
                        <Trash2 className="h-3 w-3" />
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: ISOLATED PROJECT GEMINI AI ASSISTANT */}
      {tab === 'assistant' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-2xl border border-cyan-500/25 bg-[#0a1026] p-5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
                <Bot className="h-4 w-4" />
                Strictly Isolated Project Context
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                This Gemini assistant only accesses <strong>{project.name}</strong>’s budget ($
                {metrics.monthlyBudget.toFixed(2)}), spend (${metrics.actualSpend.toFixed(2)}),{' '}
                {resources.length} mapped resources, and persisted conversation history.
              </p>
              <div className="space-y-2 pt-1">
                <div className="text-[11px] uppercase tracking-wider text-slate-500">
                  Quick FinOps Prompts
                </div>
                {[
                  `Why is ${project.name} spending $${metrics.actualSpend.toFixed(2)} this month?`,
                  'Which resources are safe to stop vs safeguarded?',
                  'How can we cut monthly costs without breaking production?',
                  'Summarize my current budget exhaustion timeline.',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={sendingChat}
                    onClick={() => handleSendChat(q)}
                    className="w-full rounded-xl border border-white/10 bg-[#060b1c] px-3 py-2 text-left text-xs text-slate-300 hover:border-cyan-400/40 hover:text-white transition-colors disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 flex flex-col rounded-2xl border border-white/10 bg-[#0a1026] overflow-hidden min-h-[480px]">
            <div className="border-b border-white/10 px-5 py-3.5 flex items-center justify-between">
              <div className="text-sm font-semibold text-white">
                {project.name} · Gemini FinOps Advisor
              </div>
              <span className="text-[11px] text-slate-400">Persisted in PostgreSQL</span>
            </div>

            <div
              ref={chatScrollRef}
              className="flex-1 space-y-4 overflow-y-auto p-5 max-h-[440px]"
            >
              {!activeConv || activeConv.messages.length === 0 ? (
                <div className="my-auto py-16 text-center text-xs text-slate-400 space-y-2">
                  <Bot className="mx-auto h-7 w-7 text-cyan-400/70" />
                  <p>
                    Ask a question about {project.name}’s AWS expenditure, idle resources, or
                    restoration plan.
                  </p>
                </div>
              ) : (
                activeConv.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                        m.sender === 'user'
                          ? 'bg-cyan-500/20 border border-cyan-400/35 text-cyan-50'
                          : 'bg-[#060b1c] border border-white/10 text-slate-200'
                      }`}
                    >
                      {m.message}
                    </div>
                  </div>
                ))
              )}
              {sendingChat && (
                <div className="text-xs text-cyan-300 animate-pulse">
                  Gemini is analyzing {project.name}’s financial context...
                </div>
              )}
              {chatError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/40 bg-red-950/40 px-4 py-3 text-xs text-red-200 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                    <span>{chatError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setChatError(null)}
                    className="text-[11px] font-medium text-red-300 hover:text-white shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendChat();
              }}
              className="border-t border-white/10 p-3.5 flex items-center gap-2.5 bg-[#070c1e]"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendChat();
                  }
                }}
                placeholder={`Ask Gemini about ${project.name}'s budget, waste, or restoration...`}
                className="flex-1 rounded-xl border border-white/10 bg-[#050814] px-4 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sendingChat || !chatInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-45"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Cloud,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import { CloudCommandScene } from '../components/3d/CloudCommandScene';
import { apiFetch } from '../services/api';
import type { OverviewResponse, ProjectSummary } from '../types/cloudshield';

function statusAccent(status: string): string {
  switch (status) {
    case 'protected':
      return 'text-violet-300';
    case 'critical':
      return 'text-red-400';
    case 'warning':
      return 'text-amber-300';
    default:
      return 'text-sky-300';
  }
}

export const CommandCentrePage: React.FC = () => {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [simulatingId, setSimulatingId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<OverviewResponse>('/api/analytics/overview');
      setOverview(data);
      setSelectedProjectId((prev) => {
        if (prev && data.projects.some((p) => p.id === prev)) return prev;
        return data.projects[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load command centre overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const selectedProject: ProjectSummary | null =
    overview?.projects.find((p) => p.id === selectedProjectId) ?? overview?.projects[0] ?? null;

  const handleQuickDemoSurge = async (project: ProjectSummary, targetPercentage: number) => {
    setSimulatingId(project.id);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        addedAmount: number;
        metrics: { actualSpend: number; percentageConsumed: number };
      }>(`/api/projects/${project.id}/demo/simulate-spend`, {
        method: 'POST',
        body: JSON.stringify({ targetPercentage }),
      });
      setFeedback(
        `DEMO SPIKE: Added +$${res.addedAmount.toFixed(2)} to ${project.name}. Actual spend is now $${res.metrics.actualSpend.toFixed(2)} (${res.metrics.percentageConsumed.toFixed(1)}% of budget).`
      );
      await loadOverview();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setSimulatingId(null);
    }
  };

  if (loading && !overview) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-12 rounded-2xl bg-white/5" />
        <div className="h-[520px] rounded-2xl bg-white/5" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-white/5" />
          ))}
        </div>
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="rounded-2xl border border-red-500/35 bg-red-950/30 p-6 text-sm text-red-200 flex items-center justify-between gap-4">
        <span>{error}</span>
        <button
          type="button"
          onClick={loadOverview}
          className="rounded-xl border border-red-400/40 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500/20"
        >
          Retry
        </button>
      </div>
    );
  }

  const totals = overview?.totals;
  const projects = overview?.projects ?? [];
  const dataContext = overview?.dataContext;

  return (
    <div className="space-y-6">
      {/* Header & Honest Data Provenance Strip */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            3D Cloud Command Centre
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
            {dataContext?.hasLiveProjects && (
              <span className="font-semibold text-emerald-300">CONNECTED AWS DATA ACTIVE</span>
            )}
            {dataContext?.hasDemoProjects && (
              <span className="font-semibold text-amber-300">
                ISOLATED DEMO DATA PRESENT (SIMULATED BILLING)
              </span>
            )}
            <span>·</span>
            <span>{dataContext?.freshness.note}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadOverview}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0b1228] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/40 hover:text-white transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Telemetry
          </button>
          <Link
            to="/aws"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0b1228] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/40 hover:text-white transition-colors whitespace-nowrap"
          >
            <Cloud className="h-3.5 w-3.5 text-cyan-400" />
            Connect AWS Role
          </Link>
          <Link
            to="/projects"
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap"
          >
            Manage Projects
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-cyan-500/35 bg-cyan-950/35 px-4 py-3 text-sm text-cyan-100 flex items-center justify-between gap-4">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs text-cyan-300 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Flagship 3D Spatial Viewport + Contextual Node Inspector */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <CloudCommandScene
            projects={projects}
            selectedProjectId={selectedProjectId}
            onSelectProject={(p) => setSelectedProjectId(p.id)}
            interactive
            heightClassName="h-[440px] sm:h-[520px]"
          />
        </div>

        <div className="xl:col-span-4 flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0a1026] p-6">
          {selectedProject ? (
            <>
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs uppercase tracking-[0.18em] text-cyan-400">
                      Selected Project Node
                    </div>
                    <h2 className="mt-1 font-display text-2xl font-bold text-white">
                      {selectedProject.name}
                    </h2>
                    <div className="mt-1 text-xs text-slate-400">
                      {selectedProject.environment} · {selectedProject.criticality} ·{' '}
                      {selectedProject.isDemo ? 'DEMO DATA' : 'LIVE AWS'}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold uppercase tracking-wider ${statusAccent(
                      selectedProject.status
                    )}`}
                  >
                    {selectedProject.status}
                  </span>
                </div>

                {selectedProject.description && (
                  <p className="mt-3 text-xs leading-relaxed text-slate-400">
                    {selectedProject.description}
                  </p>
                )}

                {/* Financial Meter */}
                <div className="mt-5 rounded-xl border border-white/10 bg-[#060b1c] p-4 space-y-3">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs text-slate-400">Actual Spend / Budget</span>
                    <span className="font-mono text-lg font-bold tabular-nums text-white">
                      ${(selectedProject.actualSpend ?? 0).toFixed(2)}{' '}
                      <span className="text-xs font-normal text-slate-400">
                        / ${selectedProject.monthlyBudget.toFixed(2)}
                      </span>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full transition-all ${
                        selectedProject.status === 'protected'
                          ? 'bg-violet-500'
                          : (selectedProject.percentageConsumed ?? 0) >= 100
                            ? 'bg-red-500'
                            : (selectedProject.percentageConsumed ?? 0) >= 75
                              ? 'bg-amber-400'
                              : 'bg-cyan-400'
                      }`}
                      style={{
                        width: `${Math.min(100, Math.max(4, selectedProject.percentageConsumed ?? 0))}%`,
                      }}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-xs tabular-nums">
                    <div>
                      <div className="text-slate-500">Consumed</div>
                      <div className="text-slate-100 font-semibold">
                        {(selectedProject.percentageConsumed ?? 0).toFixed(1)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Forecast</div>
                      <div className="text-slate-100 font-semibold">
                        ${(selectedProject.forecastMonthlySpend ?? 0).toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Est. Savings</div>
                      <div className="text-emerald-300 font-semibold">
                        ${selectedProject.estimatedSavings.toFixed(2)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Resource & Protection Snapshot */}
                <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl border border-white/10 bg-[#060b1c] p-3.5">
                    <div className="text-slate-500">Resources</div>
                    <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-white">
                      {selectedProject.activeResourceCount} active · {selectedProject.stoppedResourceCount}{' '}
                      stopped
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-[#060b1c] p-3.5">
                    <div className="text-slate-500">Protection Policy</div>
                    <div className="mt-1 font-mono text-sm font-semibold text-cyan-200">
                      {selectedProject.protectionMode}
                    </div>
                  </div>
                </div>

                {selectedProject.status === 'protected' && (
                  <div className="mt-4 rounded-xl border border-violet-500/40 bg-violet-950/35 p-3.5 text-xs text-violet-200 flex items-start gap-2.5">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-violet-300 mt-0.5" />
                    <span>
                      Protected Mode active. Eligible non-critical compute was halted while databases
                      and storage remain safeguarded.
                    </span>
                  </div>
                )}
              </div>

              <div className="mt-6 space-y-2.5">
                <Link
                  to={`/projects/${selectedProject.id}`}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 transition-colors"
                >
                  Open Project Workspace
                  <ArrowUpRight className="h-4 w-4" />
                </Link>

                {selectedProject.isDemo && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={simulatingId === selectedProject.id}
                      onClick={() => handleQuickDemoSurge(selectedProject, 90)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Demo 90% Burn
                    </button>
                    <button
                      type="button"
                      disabled={simulatingId === selectedProject.id}
                      onClick={() => handleQuickDemoSurge(selectedProject, 135)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-500/35 bg-violet-500/15 px-3 py-2 text-xs font-medium text-violet-200 hover:bg-violet-500/25 disabled:opacity-50"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      Demo 135% Breach
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="my-auto text-center space-y-3 py-10">
              <p className="text-sm text-slate-400">No projects registered yet.</p>
              <Link
                to="/projects"
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950"
              >
                Create First Project
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Key Financial Telemetry Strip (Tabular Numerals) */}
      {totals && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-5">
            <div className="text-xs text-slate-400">Total Monthly Budget</div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-white">
              ${totals.totalMonthlyBudget.toFixed(2)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {totals.registeredProjects} registered projects
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-5">
            <div className="text-xs text-slate-400">Current Actual Spend</div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-cyan-300">
              ${totals.totalActualSpend.toFixed(2)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {totals.totalMonthlyBudget > 0
                ? `${((totals.totalActualSpend / totals.totalMonthlyBudget) * 100).toFixed(1)}% of portfolio budget`
                : 'No budget allocated'}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-5">
            <div className="text-xs text-slate-400">Month-End Forecast</div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-300">
              ${totals.totalForecastSpend.toFixed(2)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Linear burn projection</div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-5">
            <div className="text-xs text-slate-400">Guard Status</div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-violet-300">
              {totals.protectedProjects} protected
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {totals.warningProjects} warning · {totals.criticalProjects} critical
            </div>
          </div>

          <div className="col-span-2 lg:col-span-1 rounded-2xl border border-white/10 bg-[#0a1026] p-5">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              Est. Monthly Savings
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-300">
              ${totals.estimatedOptimizationSavings.toFixed(2)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {totals.totalResources} mapped · {totals.stoppedResources} stopped
            </div>
          </div>
        </div>
      )}

      {/* Project Constellation Grid & Recent Alerts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">Active Project Nodes</h2>
            <Link to="/projects" className="text-xs text-cyan-400 hover:text-cyan-300">
              View all projects →
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {projects.map((proj) => {
              const isSelected = selectedProject?.id === proj.id;
              return (
                <div
                  key={proj.id}
                  onClick={() => setSelectedProjectId(proj.id)}
                  className={`cursor-pointer rounded-2xl border p-5 transition-colors ${
                    isSelected
                      ? 'border-cyan-400/55 bg-[#0d1735]'
                      : 'border-white/10 bg-[#0a1026] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display text-base font-semibold text-white">
                        {proj.name}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-400">
                        {proj.environment} · {proj.protectionMode} ·{' '}
                        {proj.isDemo ? 'DEMO' : 'LIVE AWS'}
                      </div>
                    </div>
                    <span className={`text-xs font-semibold uppercase ${statusAccent(proj.status)}`}>
                      {proj.status}
                    </span>
                  </div>
                  <div className="mt-4 flex items-baseline justify-between font-mono text-sm tabular-nums">
                    <span className="text-white font-semibold">
                      ${(proj.actualSpend ?? 0).toFixed(2)}
                    </span>
                    <span className="text-xs text-slate-400">
                      of ${proj.monthlyBudget.toFixed(2)} ({(proj.percentageConsumed ?? 0).toFixed(0)}%)
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full ${
                        proj.status === 'protected'
                          ? 'bg-violet-500'
                          : (proj.percentageConsumed ?? 0) >= 100
                            ? 'bg-red-500'
                            : (proj.percentageConsumed ?? 0) >= 75
                              ? 'bg-amber-400'
                              : 'bg-cyan-400'
                      }`}
                      style={{
                        width: `${Math.min(100, Math.max(3, proj.percentageConsumed ?? 0))}%`,
                      }}
                    />
                  </div>
                  <div className="mt-4 flex items-center justify-between text-xs text-slate-400">
                    <span>
                      {proj.activeResourceCount} active · {proj.stoppedResourceCount} stopped
                    </span>
                    <Link
                      to={`/projects/${proj.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-cyan-300 hover:text-cyan-200"
                    >
                      Inspect →
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">Recent Alerts</h2>
            <Link to="/reports" className="text-xs text-cyan-400 hover:text-cyan-300">
              All notifications →
            </Link>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#0a1026] divide-y divide-white/10">
            {(overview?.recentNotifications ?? []).length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No recent alerts recorded.
              </div>
            ) : (
              (overview?.recentNotifications ?? []).slice(0, 6).map((n) => (
                <div key={n.id} className="p-4 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-white">
                      <Bell
                        className={`h-3.5 w-3.5 shrink-0 ${
                          n.severity === 'critical'
                            ? 'text-red-400'
                            : n.severity === 'warning'
                              ? 'text-amber-400'
                              : 'text-cyan-400'
                        }`}
                      />
                      <span>{n.title}</span>
                    </div>
                    <span className="text-[11px] uppercase text-slate-500">{n.severity}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-400">{n.description}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Edit3,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../services/api';
import type { ProjectSummary } from '../types/cloudshield';

type FilterMode = 'all' | 'healthy' | 'warning' | 'protected' | 'demo' | 'live';

interface ProjectFormState {
  name: string;
  description: string;
  monthlyBudget: string;
  environment: 'production' | 'staging' | 'development' | 'sandbox';
  criticality: 'low' | 'medium' | 'high' | 'production-critical';
  protectionMode: 'MONITOR' | 'ASSISTED' | 'AUTONOMOUS';
  protectionThreshold: string;
  tags: string;
  isDemo: boolean;
}

const DEFAULT_FORM: ProjectFormState = {
  name: '',
  description: '',
  monthlyBudget: '100',
  environment: 'staging',
  criticality: 'medium',
  protectionMode: 'ASSISTED',
  protectionThreshold: '130',
  tags: 'finops, aws',
  isDemo: false,
};

function statusTone(status: string): string {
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

export const ProjectsPage: React.FC = () => {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectSummary | null>(null);
  const [form, setForm] = useState<ProjectFormState>(DEFAULT_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ProjectSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ projects: ProjectSummary[] }>('/api/projects');
      setProjects(data.projects);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch projects.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const filtered = useMemo(() => {
    return projects.filter((p) => {
      if (filter === 'healthy' && p.status !== 'healthy') return false;
      if (filter === 'warning' && p.status !== 'warning' && p.status !== 'critical') return false;
      if (filter === 'protected' && p.status !== 'protected') return false;
      if (filter === 'demo' && !p.isDemo) return false;
      if (filter === 'live' && p.isDemo) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        const hay = `${p.name} ${p.description} ${p.environment} ${(p.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [projects, filter, query]);

  const openCreateModal = () => {
    setEditingProject(null);
    setForm(DEFAULT_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (proj: ProjectSummary) => {
    setEditingProject(proj);
    setForm({
      name: proj.name,
      description: proj.description || '',
      monthlyBudget: String(proj.monthlyBudget),
      environment: (proj.environment as ProjectFormState['environment']) || 'staging',
      criticality: (proj.criticality as ProjectFormState['criticality']) || 'medium',
      protectionMode: (proj.protectionMode as ProjectFormState['protectionMode']) || 'ASSISTED',
      protectionThreshold: String(proj.protectionThreshold ?? 130),
      tags: (proj.tags || []).join(', '),
      isDemo: proj.isDemo,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const budgetVal = Number(form.monthlyBudget);
    const thresholdVal = Number(form.protectionThreshold);
    if (!Number.isFinite(budgetVal) || budgetVal <= 0) {
      setFormError('Monthly budget must be a positive number.');
      return;
    }
    if (!Number.isFinite(thresholdVal) || thresholdVal < 100 || thresholdVal > 300) {
      setFormError('Protection threshold must be between 100% and 300%.');
      return;
    }

    const tagsArray = form.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 12);

    setSubmitting(true);
    try {
      if (editingProject) {
        await apiFetch(`/api/projects/${editingProject.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: form.name.trim(),
            description: form.description.trim(),
            monthlyBudget: budgetVal,
            environment: form.environment,
            criticality: form.criticality,
            protectionMode: form.protectionMode,
            protectionThreshold: Math.round(thresholdVal),
            tags: tagsArray,
          }),
        });
      } else {
        await apiFetch('/api/projects', {
          method: 'POST',
          body: JSON.stringify({
            name: form.name.trim(),
            description: form.description.trim(),
            monthlyBudget: budgetVal,
            environment: form.environment,
            criticality: form.criticality,
            protectionMode: form.protectionMode,
            protectionThreshold: Math.round(thresholdVal),
            tags: tagsArray,
            isDemo: form.isDemo,
          }),
        });
      }
      setModalOpen(false);
      await loadProjects();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save project.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/projects/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadProjects();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete project.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Projects &amp; Budget Governance
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Allocate project budgets, inspect spend velocity, and manage protection policies across
            connected AWS and isolated demo environments.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          New Project
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All Projects' },
              { id: 'healthy', label: 'Healthy' },
              { id: 'warning', label: 'Warning / Critical' },
              { id: 'protected', label: 'Protected Mode' },
              { id: 'live', label: 'Live AWS' },
              { id: 'demo', label: 'Demo Data' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'border border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                  : 'border border-white/10 bg-[#0a1026] text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name, env, tag..."
            className="w-full rounded-xl border border-white/10 bg-[#0a1026] py-2 pl-9 pr-4 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400/50 focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-950/35 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* Project Cards Grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-56 rounded-2xl bg-white/5" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-10 text-center space-y-3">
          <p className="text-sm text-slate-300">No projects match the active filter.</p>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950"
          >
            <Plus className="h-4 w-4" />
            Create Project
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((proj) => {
            const actual = proj.metrics?.actualSpend ?? proj.actualSpend ?? 0;
            const pct = proj.metrics?.percentageConsumed ?? proj.percentageConsumed ?? 0;
            const forecast = proj.metrics?.forecastMonthlySpend ?? proj.forecastMonthlySpend ?? 0;

            return (
              <div
                key={proj.id}
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0a1026] p-5 transition-colors hover:border-cyan-500/35"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link
                        to={`/projects/${proj.id}`}
                        className="font-display text-lg font-bold text-white hover:text-cyan-300 transition-colors"
                      >
                        {proj.name}
                      </Link>
                      <div className="mt-1 text-xs text-slate-400">
                        {proj.environment} · {proj.criticality} ·{' '}
                        <span className={proj.isDemo ? 'text-amber-300' : 'text-emerald-300'}>
                          {proj.isDemo ? 'DEMO DATA' : 'LIVE AWS'}
                        </span>
                      </div>
                    </div>
                    <span className={`text-xs font-semibold uppercase ${statusTone(proj.status)}`}>
                      {proj.status}
                    </span>
                  </div>

                  {proj.description && (
                    <p className="mt-2.5 text-xs leading-relaxed text-slate-400 line-clamp-2">
                      {proj.description}
                    </p>
                  )}

                  {proj.status === 'protected' && (
                    <div className="mt-3 flex items-center gap-2 rounded-lg border border-violet-500/35 bg-violet-950/35 px-3 py-2 text-xs text-violet-200">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                      <span>Protected Mode · {proj.stoppedResourceCount} resource(s) halted</span>
                    </div>
                  )}

                  <div className="mt-4 space-y-2 rounded-xl border border-white/10 bg-[#060b1c] p-3.5">
                    <div className="flex items-baseline justify-between font-mono text-sm tabular-nums">
                      <span className="font-semibold text-white">${actual.toFixed(2)}</span>
                      <span className="text-xs text-slate-400">
                        / ${proj.monthlyBudget.toFixed(2)} ({pct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className={`h-full rounded-full ${
                          proj.status === 'protected'
                            ? 'bg-violet-500'
                            : pct >= 100
                              ? 'bg-red-500'
                              : pct >= 75
                                ? 'bg-amber-400'
                                : 'bg-cyan-400'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(3, pct))}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between pt-1 text-[11px] font-mono tabular-nums text-slate-400">
                      <span>Forecast: ${forecast.toFixed(2)}</span>
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <Sparkles className="h-3 w-3" />
                        Save ${proj.estimatedSavings.toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-4">
                  <div className="text-xs text-slate-400">
                    {proj.protectionMode} ({proj.protectionThreshold ?? 130}%) · {proj.resourceCount}{' '}
                    res
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(proj)}
                      title="Edit Project"
                      className="rounded-lg border border-white/10 p-1.5 text-slate-400 hover:border-cyan-400/40 hover:text-white transition-colors"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(proj)}
                      title="Delete Project"
                      className="rounded-lg border border-white/10 p-1.5 text-slate-400 hover:border-red-400/40 hover:text-red-300 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <Link
                      to={`/projects/${proj.id}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 border border-cyan-400/35 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 transition-colors whitespace-nowrap"
                    >
                      Open
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Project Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-white/15 bg-[#0a1026] p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-white">
                {editingProject ? `Edit ${editingProject.name}` : 'Create Cloud Project'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 rounded-xl border border-red-500/35 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
                {formError}
              </div>
            )}

            <form onSubmit={handleSave} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Project Name
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Analytics Pipeline"
                    className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 text-sm text-white focus:border-cyan-400/50 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Monthly Budget (USD)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={form.monthlyBudget}
                    onChange={(e) => setForm({ ...form, monthlyBudget: e.target.value })}
                    className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 font-mono text-sm text-white focus:border-cyan-400/50 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Services, business purpose, and cost ownership notes"
                  className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 text-sm text-white focus:border-cyan-400/50 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Environment
                  </label>
                  <select
                    value={form.environment}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        environment: e.target.value as ProjectFormState['environment'],
                      })
                    }
                    className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 text-sm text-white focus:border-cyan-400/50 focus:outline-none"
                  >
                    <option value="production">Production</option>
                    <option value="staging">Staging</option>
                    <option value="development">Development</option>
                    <option value="sandbox">Sandbox</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Criticality Tier
                  </label>
                  <select
                    value={form.criticality}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        criticality: e.target.value as ProjectFormState['criticality'],
                      })
                    }
                    className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 text-sm text-white focus:border-cyan-400/50 focus:outline-none"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="production-critical">Production-Critical (Never Auto-Stop)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Protection Policy Mode
                  </label>
                  <select
                    value={form.protectionMode}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        protectionMode: e.target.value as ProjectFormState['protectionMode'],
                      })
                    }
                    className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 text-sm text-white focus:border-cyan-400/50 focus:outline-none"
                  >
                    <option value="MONITOR">MONITOR (Alert only)</option>
                    <option value="ASSISTED">ASSISTED (Recommended — Requires approval)</option>
                    <option value="AUTONOMOUS">AUTONOMOUS (Auto-stop eligible non-prod)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Protection Threshold (%)
                  </label>
                  <input
                    type="number"
                    min="100"
                    max="300"
                    required
                    value={form.protectionThreshold}
                    onChange={(e) => setForm({ ...form, protectionThreshold: e.target.value })}
                    className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 font-mono text-sm text-white focus:border-cyan-400/50 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  AWS Tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={form.tags}
                  onChange={(e) => setForm({ ...form, tags: e.target.value })}
                  placeholder="team-core, api, staging"
                  className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 text-sm text-white focus:border-cyan-400/50 focus:outline-none"
                />
              </div>

              {!editingProject && (
                <label className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-[#060a19] p-3.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isDemo}
                    onChange={(e) => setForm({ ...form, isDemo: e.target.checked })}
                    className="mt-0.5 rounded border-white/20 bg-transparent text-cyan-500"
                  />
                  <span>
                    Mark as an isolated <strong>DEMO MODE</strong> project (enables safe spend-spike
                    simulation without touching real AWS resources).
                  </span>
                </label>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-cyan-500 px-5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                >
                  {submitting
                    ? 'Saving...'
                    : editingProject
                      ? 'Save Changes'
                      : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-red-500/35 bg-[#0a1026] p-6 shadow-2xl space-y-4">
            <h3 className="font-display text-lg font-bold text-white">
              Delete {deleteTarget.name}?
            </h3>
            <p className="text-xs leading-relaxed text-slate-300">
              This removes the project record, mapped resources, cost history, and AI conversations
              from CloudShield AI. It does not terminate live AWS infrastructure.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="rounded-xl bg-red-500 px-4 py-2 text-xs font-semibold text-white hover:bg-red-400 disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete Project'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bell, Check, Download, FileSpreadsheet, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiFetch, downloadCsvReport } from '../services/api';
import type {
  AuditLogItem,
  NotificationItem,
  NotificationPreferences,
} from '../types/cloudshield';

interface ComparisonItem {
  projectId: number;
  name: string;
  monthlyBudget: number;
  actualSpend: number;
  forecastSpend: number;
  percentageConsumed: number;
  status: string;
  isDemo: boolean;
}

const DEFAULT_PREFS: NotificationPreferences = {
  budgetWarnings: true,
  criticalAlerts: true,
  optimizationFindings: true,
  protectionActions: true,
  restorationUpdates: true,
  awsErrors: true,
};

export const ReportsAndAlertsPage: React.FC = () => {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [prefs, setPrefs] = useState<NotificationPreferences>(DEFAULT_PREFS);
  const [comparison, setComparison] = useState<ComparisonItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [notifRes, compRes, auditRes] = await Promise.all([
        apiFetch<{ notifications: NotificationItem[]; preferences: NotificationPreferences | null }>(
          '/api/notifications'
        ),
        apiFetch<{ comparison: ComparisonItem[] }>('/api/analytics/project-comparison'),
        apiFetch<{ auditLogs: AuditLogItem[] }>('/api/audit-logs'),
      ]);
      setNotifications(notifRes.notifications);
      if (notifRes.preferences) {
        setPrefs({
          budgetWarnings: notifRes.preferences.budgetWarnings,
          criticalAlerts: notifRes.preferences.criticalAlerts,
          optimizationFindings: notifRes.preferences.optimizationFindings,
          protectionActions: notifRes.preferences.protectionActions,
          restorationUpdates: notifRes.preferences.restorationUpdates,
          awsErrors: notifRes.preferences.awsErrors,
        });
      }
      setComparison(compRes.comparison);
      setAuditLogs(auditRes.auditLogs);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to load reports and alerts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleMarkRead = async (id: number) => {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PUT' });
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, readStatus: true } : n))
      );
    } catch {
      // Ignore transient error
    }
  };

  const handleTogglePref = async (key: keyof NotificationPreferences) => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    setSavingPrefs(true);
    try {
      await apiFetch('/api/notifications/preferences', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to save preferences.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    setFeedback(null);
    try {
      await downloadCsvReport();
      setFeedback('Monthly portfolio financial report downloaded as CSV.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'CSV export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Alerts, Reports &amp; Audit Trail
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Cross-project budget comparisons, alert routing controls, CSV reporting, and immutable
            financial governance logs.
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0a1026] px-3.5 py-2 text-xs text-slate-300 hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? 'Exporting...' : 'Export Monthly CSV'}
          </button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-cyan-500/35 bg-cyan-950/35 px-4 py-3 text-sm text-cyan-100">
          {feedback}
        </div>
      )}

      {/* Cross-Project Financial Comparison Chart */}
      <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Cross-Project Budget vs Actual vs Forecast
            </h2>
            <p className="text-xs text-slate-400">
              Portfolio comparison across all active projects (USD)
            </p>
          </div>
          <FileSpreadsheet className="h-5 w-5 text-cyan-400" />
        </div>

        {comparison.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">No projects available to compare.</p>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparison}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="name" stroke="#94a3b8" tick={{ fontSize: 11 }} />
                <YAxis stroke="#64748b" tick={{ fontSize: 11 }} tickFormatter={(v) => `$${v}`} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#091026',
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="monthlyBudget" name="Monthly Budget" fill="#334155" radius={[4, 4, 0, 0]} />
                <Bar dataKey="actualSpend" name="Actual Spend" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                <Bar dataKey="forecastSpend" name="Forecast" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Notifications Inbox + Preferences */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8 rounded-2xl border border-white/10 bg-[#0a1026] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">
              Notifications Inbox ({notifications.filter((n) => !n.readStatus).length} unread)
            </h2>
          </div>

          {notifications.length === 0 ? (
            <p className="text-xs text-slate-500">No alerts or notifications recorded yet.</p>
          ) : (
            <div className="divide-y divide-white/10">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`py-3.5 flex items-start justify-between gap-4 ${
                    n.readStatus ? 'opacity-65' : ''
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold text-white">
                      <Bell
                        className={`h-3.5 w-3.5 ${
                          n.severity === 'critical'
                            ? 'text-red-400'
                            : n.severity === 'warning'
                              ? 'text-amber-300'
                              : n.severity === 'success'
                                ? 'text-emerald-300'
                                : 'text-cyan-400'
                        }`}
                      />
                      <span>{n.title}</span>
                      <span className="text-[11px] font-normal uppercase text-slate-500">
                        · {n.severity}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{n.description}</p>
                    <div className="text-[11px] text-slate-500">
                      {new Date(n.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {!n.readStatus && (
                    <button
                      type="button"
                      onClick={() => handleMarkRead(n.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-slate-300 hover:border-cyan-400/40 hover:text-white shrink-0"
                    >
                      <Check className="h-3 w-3" />
                      Mark Read
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 rounded-2xl border border-white/10 bg-[#0a1026] p-6 space-y-4 h-fit">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Alert Preferences
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {savingPrefs ? 'Saving changes...' : 'Persisted per operator account'}
            </p>
          </div>

          <div className="space-y-3">
            {(
              [
                ['budgetWarnings', 'Budget threshold warnings (75%, 90%, 100%)'],
                ['criticalAlerts', 'Critical overruns (120%, 130%+)'],
                ['optimizationFindings', 'New Gemini optimization plans'],
                ['protectionActions', 'Protected Mode & stop executions'],
                ['restorationUpdates', 'Controlled service restoration events'],
                ['awsErrors', 'AWS STS / Cost Explorer sync errors'],
              ] as Array<[keyof NotificationPreferences, string]>
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#060b1c] px-3.5 py-3 text-xs text-slate-200 cursor-pointer"
              >
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={prefs[key]}
                  onChange={() => handleTogglePref(key)}
                  className="h-4 w-4 rounded border-white/20 bg-transparent text-cyan-500"
                />
              </label>
            ))}
          </div>
        </div>
      </div>

      {/* Immutable Audit Trail */}
      <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-cyan-400" />
          <h2 className="font-display text-lg font-semibold text-white">
            Immutable Governance Audit Log ({auditLogs.length})
          </h2>
        </div>

        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500">No audit events recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400">
                <tr>
                  <th className="pb-2.5 pr-4">Action</th>
                  <th className="pb-2.5 pr-4">Project ID</th>
                  <th className="pb-2.5 pr-4">Details</th>
                  <th className="pb-2.5">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {auditLogs.slice(0, 40).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-4 font-mono text-cyan-300 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-400">
                      {log.projectId ?? '—'}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[11px] text-slate-300 max-w-md truncate">
                      {JSON.stringify(log.details)}
                    </td>
                    <td className="py-2.5 text-slate-500 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

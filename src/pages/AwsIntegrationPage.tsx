import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  KeyRound,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
} from 'lucide-react';
import { apiFetch } from '../services/api';

interface IamTemplatesResponse {
  externalId: string;
  templates: {
    trustPolicy: Record<string, unknown>;
    readOnlyPolicy: Record<string, unknown>;
    scopedProtectionPolicy: Record<string, unknown>;
  };
}

interface AwsConnectionItem {
  id: number;
  accountIdentifier: string;
  roleArn: string;
  externalIdReference: string;
  region: string;
  connectionStatus: string;
  permissionScope: string;
  isDemo: boolean;
  lastSyncAt: string | null;
  freshness: {
    isStale: boolean;
    hoursOld: number | null;
    note: string;
  };
  syncHistory: Array<{
    id: number;
    status: string;
    resourcesDiscovered: number;
    costRecordsSynced: number;
    dataFreshnessNote: string;
    errorMessage: string | null;
    syncedAt: string;
  }>;
}

export const AwsIntegrationPage: React.FC = () => {
  const [templatesData, setTemplatesData] = useState<IamTemplatesResponse | null>(null);
  const [connections, setConnections] = useState<AwsConnectionItem[]>([]);
  const [activeTemplate, setActiveTemplate] = useState<'trust' | 'readonly' | 'protection'>('trust');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [roleArn, setRoleArn] = useState('');
  const [externalId, setExternalId] = useState('');
  const [region, setRegion] = useState('us-east-1');
  const [permissionScope, setPermissionScope] = useState<'read_only' | 'scoped_protection'>(
    'read_only'
  );

  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [seedingDemo, setSeedingDemo] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [tpl, conns] = await Promise.all([
        apiFetch<IamTemplatesResponse>('/api/aws/iam-templates'),
        apiFetch<{ connections: AwsConnectionItem[] }>('/api/aws/connections'),
      ]);
      setTemplatesData(tpl);
      setExternalId((prev) => prev || tpl.externalId);
      setConnections(conns.connections);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load AWS configuration.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCopy = async (label: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedKey(label);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnecting(true);
    setFeedback(null);
    try {
      const resp = await apiFetch<{ verified: boolean }>('/api/aws/connect', {
        method: 'POST',
        body: JSON.stringify({
          roleArn: roleArn.trim(),
          externalId: externalId.trim(),
          region: region.trim(),
          permissionScope,
        }),
      });
      if (resp.verified) {
        setRoleArn('');
        setFeedback({
          type: 'ok',
          text: 'AWS cross-account IAM role verified via STS AssumeRole and connected.',
        });
        await loadData();
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to assume AWS IAM role.',
      });
    } finally {
      setConnecting(false);
    }
  };

  const handleSync = async (connectionId: number) => {
    setSyncingId(connectionId);
    setFeedback(null);
    try {
      const resp = await apiFetch<{
        synced: boolean;
        isDemo: boolean;
        syncLog: { resourcesDiscovered: number; costRecordsSynced: number };
      }>('/api/aws/sync', {
        method: 'POST',
        body: JSON.stringify({ connectionId }),
      });
      setFeedback({
        type: 'ok',
        text: `${resp.isDemo ? 'DEMO SYNC: ' : 'AWS SYNC: '}Discovered ${resp.syncLog.resourcesDiscovered} resource(s) and synced ${resp.syncLog.costRecordsSynced} cost record(s).`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'AWS synchronization failed.',
      });
    } finally {
      setSyncingId(null);
    }
  };

  const handleInitializeDemo = async () => {
    setSeedingDemo(true);
    setFeedback(null);
    try {
      const resp = await apiFetch<{ initialized: boolean; count: number }>('/api/demo/initialize', {
        method: 'POST',
      });
      setFeedback({
        type: 'ok',
        text: `Isolated Demo Sandbox ready (${resp.count} demo projects provisioned, kept separate from live AWS accounts).`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to initialize demo sandbox.',
      });
    } finally {
      setSeedingDemo(false);
    }
  };

  const currentPolicyJson = templatesData
    ? JSON.stringify(
        activeTemplate === 'trust'
          ? templatesData.templates.trustPolicy
          : activeTemplate === 'readonly'
            ? templatesData.templates.readOnlyPolicy
            : templatesData.templates.scopedProtectionPolicy,
        null,
        2
      )
    : '';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            AWS Cross-Account Integration
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Connect AWS accounts strictly via STS AssumeRole + External ID. Permanent IAM access keys
            are never requested or stored.
          </p>
        </div>

        <button
          type="button"
          onClick={handleInitializeDemo}
          disabled={seedingDemo}
          className="inline-flex items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50 self-start sm:self-auto whitespace-nowrap"
        >
          <Play className="h-3.5 w-3.5" />
          {seedingDemo ? 'Initializing Demo...' : 'Initialize Isolated Demo Sandbox'}
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-500/35 bg-emerald-950/30 text-emerald-200'
              : 'border-red-500/35 bg-red-950/35 text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* IAM Role Setup Wizard + Connection Form */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Step 1: Copy-ready IAM Policy JSON */}
        <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#0a1026] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                Step 1 · Create Least-Privilege AWS IAM Role
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Attach the Trust Policy and either Read-Only or Scoped Protection permissions in AWS
                IAM.
              </p>
            </div>
            {templatesData && (
              <button
                type="button"
                onClick={() => handleCopy('externalId', templatesData.externalId)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#060b1c] px-3 py-1.5 font-mono text-[11px] text-cyan-300 hover:border-cyan-400/40"
              >
                {copiedKey === 'externalId' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Ext ID: {templatesData.externalId}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'trust', label: 'Trust Policy (STS)' },
                { id: 'readonly', label: 'Read-Only Discovery' },
                { id: 'protection', label: 'Scoped Protection (Non-Prod)' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTemplate(t.id)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  activeTemplate === t.id
                    ? 'border border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                    : 'border border-white/10 bg-[#060b1c] text-slate-400 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => handleCopy(activeTemplate, currentPolicyJson)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-1.5 text-xs text-slate-300 hover:border-cyan-400/40 hover:text-white"
            >
              {copiedKey === activeTemplate ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy JSON
                </>
              )}
            </button>
          </div>

          <pre className="max-h-72 overflow-auto rounded-xl border border-white/10 bg-[#050814] p-4 font-mono text-[11px] leading-relaxed text-cyan-100/90">
            {currentPolicyJson || 'Loading IAM templates...'}
          </pre>
        </div>

        {/* Step 2: Verify & Connect Role */}
        <form
          onSubmit={handleConnect}
          className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#0a1026] p-6 space-y-4 h-fit"
        >
          <div className="flex items-center gap-2 text-cyan-300">
            <KeyRound className="h-4 w-4" />
            <h2 className="font-display text-lg font-semibold text-white">
              Step 2 · Verify Cross-Account Role
            </h2>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">AWS IAM Role ARN</label>
            <input
              type="text"
              required
              value={roleArn}
              onChange={(e) => setRoleArn(e.target.value)}
              placeholder="arn:aws:iam::123456789012:role/CloudShieldReadOnlyRole"
              className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2.5 font-mono text-xs text-white placeholder:text-slate-600 focus:border-cyan-400/50 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-300 mb-1">External ID</label>
              <input
                type="text"
                required
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 font-mono text-xs text-white focus:border-cyan-400/50 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Primary Region</label>
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 text-xs text-white"
              >
                <option value="us-east-1">us-east-1 (N. Virginia)</option>
                <option value="us-west-2">us-west-2 (Oregon)</option>
                <option value="eu-west-1">eu-west-1 (Ireland)</option>
                <option value="ap-southeast-1">ap-southeast-1 (Singapore)</option>
                <option value="ap-south-1">ap-south-1 (Mumbai)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Permission Scope</label>
            <select
              value={permissionScope}
              onChange={(e) =>
                setPermissionScope(e.target.value as 'read_only' | 'scoped_protection')
              }
              className="w-full rounded-xl border border-white/10 bg-[#060a19] px-3.5 py-2 text-xs text-white"
            >
              <option value="read_only">Read-Only (Cost Explorer + EC2/CloudWatch Discovery)</option>
              <option value="scoped_protection">
                Scoped Protection (Includes tagged non-prod EC2 Stop/Start)
              </option>
            </select>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#060b1c] p-3 text-[11px] text-slate-400 flex items-start gap-2">
            <Shield className="h-4 w-4 shrink-0 text-cyan-400 mt-0.5" />
            <span>
              CloudShield AI validates the role with an immediate AWS STS AssumeRole handshake before
              saving. No long-lived AWS keys are accepted.
            </span>
          </div>

          <button
            type="submit"
            disabled={connecting}
            className="w-full rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            {connecting ? 'Verifying via AWS STS...' : 'Verify & Connect AWS Account'}
          </button>
        </form>
      </div>

      {/* Connected Accounts & Sync History */}
      <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Connected Accounts &amp; Sync History
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Live AWS connections and isolated Demo sandboxes are strictly separated.
            </p>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3 py-1.5 text-xs text-slate-300 hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {connections.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#060b1c] p-8 text-center text-xs text-slate-400">
            No AWS accounts connected yet. Complete the IAM Role wizard above or initialize the
            isolated Demo Sandbox.
          </div>
        ) : (
          <div className="space-y-4">
            {connections.map((conn) => (
              <div
                key={conn.id}
                className="rounded-xl border border-white/10 bg-[#060b1c] p-5 space-y-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
                      <Cloud className="h-4 w-4 text-cyan-400" />
                      <span className="font-mono">{conn.accountIdentifier}</span>
                      <span className="text-slate-600">·</span>
                      <span
                        className={`text-xs uppercase ${
                          conn.isDemo ? 'text-amber-300' : 'text-emerald-300'
                        }`}
                      >
                        {conn.isDemo ? 'DEMO SANDBOX' : 'LIVE AWS ACCOUNT'}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-400 break-all">
                      {conn.roleArn} · {conn.region} · {conn.permissionScope}
                    </div>
                    <div className="mt-1.5 text-xs text-slate-400 flex items-center gap-1.5">
                      {conn.freshness.isStale && (
                        <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                      )}
                      <span>{conn.freshness.note}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={syncingId === conn.id}
                    onClick={() => handleSync(conn.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/15 border border-cyan-400/35 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 self-start sm:self-auto whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${syncingId === conn.id ? 'animate-spin' : ''}`}
                    />
                    {syncingId === conn.id ? 'Syncing...' : 'Sync Now'}
                  </button>
                </div>

                {conn.syncHistory.length > 0 && (
                  <div className="border-t border-white/10 pt-3 overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="text-slate-500">
                        <tr>
                          <th className="pb-1.5 pr-4">Status</th>
                          <th className="pb-1.5 pr-4">Resources</th>
                          <th className="pb-1.5 pr-4">Cost Records</th>
                          <th className="pb-1.5 pr-4">Freshness Note</th>
                          <th className="pb-1.5">Synced At</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5 text-slate-300">
                        {conn.syncHistory.map((h) => (
                          <tr key={h.id}>
                            <td className="py-1.5 pr-4 font-mono text-cyan-300">{h.status}</td>
                            <td className="py-1.5 pr-4 font-mono">{h.resourcesDiscovered}</td>
                            <td className="py-1.5 pr-4 font-mono">{h.costRecordsSynced}</td>
                            <td className="py-1.5 pr-4 text-slate-400">
                              {h.errorMessage || h.dataFreshnessNote}
                            </td>
                            <td className="py-1.5 text-slate-500 whitespace-nowrap">
                              {new Date(h.syncedAt).toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

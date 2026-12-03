import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, GitBranch, Network, RefreshCw, Shield } from 'lucide-react';
import { apiFetch } from '../services/api';
import type { BlastRadiusResponse } from '../types/cloudshield';

const CATEGORY_COLOR: Record<string, string> = {
  project: '#22d3ee',
  compute: '#3b82f6',
  database: '#a78bfa',
  storage: '#34d399',
  networking: '#f59e0b',
  shared: '#f43f5e',
};

export const BlastRadiusPage: React.FC = () => {
  const [data, setData] = useState<BlastRadiusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [crisisProjectId, setCrisisProjectId] = useState<number | null>(null);

  const loadGraph = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await apiFetch<BlastRadiusResponse>('/api/analytics/blast-radius');
      setData(resp);
      if (resp.sharedImpacts.length > 0) {
        const highRisk = resp.sharedImpacts.find((s) => s.riskScore === 'high');
        setCrisisProjectId((prev) => prev ?? highRisk?.projectId ?? resp.sharedImpacts[0].projectId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to compute blast radius.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGraph();
  }, [loadGraph]);

  // Compute deterministic 3-column SVG layout: Projects -> Compute/Networking -> Shared/Databases/Storage
  const positioned = useMemo(() => {
    if (!data) return { coords: new Map<string, { x: number; y: number }>(), height: 420 };
    const col0 = data.nodes.filter((n) => n.category === 'project');
    const col1 = data.nodes.filter(
      (n) => n.category === 'compute' || n.category === 'networking'
    );
    const col2 = data.nodes.filter(
      (n) => n.category === 'shared' || n.category === 'database' || n.category === 'storage'
    );

    const maxRows = Math.max(col0.length, col1.length, col2.length, 3);
    const height = Math.max(420, maxRows * 74 + 60);
    const coords = new Map<string, { x: number; y: number }>();

    const placeCol = (list: typeof col0, x: number) => {
      const step = height / (list.length + 1);
      list.forEach((node, idx) => {
        coords.set(node.id, { x, y: Math.round(step * (idx + 1)) });
      });
    };

    placeCol(col0, 125);
    placeCol(col1, 430);
    placeCol(col2, 745);

    return { coords, height };
  }, [data]);

  // Highlight nodes connected to the selected crisis project (2 hops)
  const impactedNodeIds = useMemo(() => {
    const set = new Set<string>();
    if (!data || crisisProjectId === null) return set;
    const rootId = `project:${crisisProjectId}`;
    set.add(rootId);

    const hop1 = new Set<string>();
    for (const e of data.edges) {
      if (e.source === rootId) {
        set.add(e.target);
        hop1.add(e.target);
      }
    }
    for (const e of data.edges) {
      if (hop1.has(e.source)) set.add(e.target);
      if (hop1.has(e.target)) set.add(e.source);
    }
    return set;
  }, [data, crisisProjectId]);

  const selectedNode = data?.nodes.find((n) => n.id === selectedNodeId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Cross-Project Blast-Radius Analysis
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Inspect verified and inferred infrastructure dependencies across projects so financial
            actions never cascade into shared databases or production gateways.
          </p>
        </div>

        <button
          type="button"
          onClick={loadGraph}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0a1026] px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Recompute Graph
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-950/35 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="h-[460px] rounded-2xl bg-white/5 animate-pulse" />
      ) : data && data.nodes.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-10 text-center text-sm text-slate-400">
          No mapped project resources available to build a dependency graph yet.
        </div>
      ) : (
        data && (
          <>
            {/* Financial Crisis Focus Bar */}
            <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-white">Simulate Budget Crisis Focus:</span>
                {data.sharedImpacts.map((imp) => (
                  <button
                    key={imp.projectId}
                    type="button"
                    onClick={() => setCrisisProjectId(imp.projectId)}
                    className={`rounded-xl px-3 py-1.5 font-medium transition-colors ${
                      crisisProjectId === imp.projectId
                        ? 'border border-rose-400/50 bg-rose-500/20 text-rose-200'
                        : 'border border-white/10 bg-[#060b1c] text-slate-300 hover:text-white'
                    }`}
                  >
                    {imp.projectName} ({imp.riskScore} risk)
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                <span>Solid edge: Verified</span>
                <span>·</span>
                <span>Dashed edge: Inferred</span>
              </div>
            </div>

            {/* Interactive SVG Topology Graph + Node Inspector */}
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
              <div className="xl:col-span-9 rounded-2xl border border-white/10 bg-[#070c1e] p-4 overflow-x-auto">
                <svg
                  viewBox={`0 0 900 ${positioned.height}`}
                  className="w-full min-w-[720px] h-auto"
                >
                  {/* Column headers */}
                  <text x="125" y="24" textAnchor="middle" fill="#94a3b8" fontSize="11">
                    PROJECTS
                  </text>
                  <text x="430" y="24" textAnchor="middle" fill="#94a3b8" fontSize="11">
                    COMPUTE &amp; NETWORKING
                  </text>
                  <text x="745" y="24" textAnchor="middle" fill="#94a3b8" fontSize="11">
                    SHARED, DATABASES &amp; STORAGE
                  </text>

                  {/* Edges */}
                  {data.edges.map((edge, idx) => {
                    const p1 = positioned.coords.get(edge.source);
                    const p2 = positioned.coords.get(edge.target);
                    if (!p1 || !p2) return null;
                    const highlighted =
                      impactedNodeIds.has(edge.source) && impactedNodeIds.has(edge.target);
                    return (
                      <line
                        key={`${edge.source}-${edge.target}-${idx}`}
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke={highlighted ? '#f43f5e' : '#334155'}
                        strokeWidth={highlighted ? 2.2 : 1.2}
                        strokeDasharray={edge.verified ? undefined : '5 4'}
                        opacity={highlighted ? 0.92 : 0.45}
                      />
                    );
                  })}

                  {/* Nodes */}
                  {data.nodes.map((node) => {
                    const pt = positioned.coords.get(node.id);
                    if (!pt) return null;
                    const fill = CATEGORY_COLOR[node.category] || '#38bdf8';
                    const isImpacted = impactedNodeIds.has(node.id);
                    const isSelected = selectedNodeId === node.id;

                    return (
                      <g
                        key={node.id}
                        transform={`translate(${pt.x}, ${pt.y})`}
                        onClick={() => setSelectedNodeId(node.id)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={-98}
                          y={-22}
                          width={196}
                          height={44}
                          rx={10}
                          fill={isSelected ? '#132046' : '#0b1228'}
                          stroke={isSelected ? '#22d3ee' : isImpacted ? fill : '#1e293b'}
                          strokeWidth={isSelected ? 2.2 : isImpacted ? 1.8 : 1}
                        />
                        <circle cx={-82} cy={0} r={5} fill={fill} />
                        <text
                          x={-70}
                          y={-3}
                          fill="#f8fafc"
                          fontSize="11"
                          fontWeight="600"
                        >
                          {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
                        </text>
                        <text x={-70} y={12} fill="#94a3b8" fontSize="9.5">
                          {node.category.toUpperCase()} · {node.status}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-white/10 pt-3 text-[11px] text-slate-400">
                  {Object.entries(CATEGORY_COLOR).map(([cat, hex]) => (
                    <span key={cat} className="inline-flex items-center gap-1.5 capitalize">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: hex }}
                      />
                      {cat}
                    </span>
                  ))}
                </div>
              </div>

              {/* Selected Node Detail */}
              <div className="xl:col-span-3 rounded-2xl border border-white/10 bg-[#0a1026] p-5 space-y-4 h-fit">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
                  <Network className="h-4 w-4" />
                  Node Inspector
                </div>
                {selectedNode ? (
                  <div className="space-y-3 text-xs">
                    <div>
                      <div className="font-display text-base font-bold text-white">
                        {selectedNode.label}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                        {selectedNode.id}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-lg border border-white/10 bg-[#060b1c] p-2.5">
                        <div className="text-slate-500">Category</div>
                        <div className="mt-0.5 capitalize text-white font-medium">
                          {selectedNode.category}
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-[#060b1c] p-2.5">
                        <div className="text-slate-500">Status</div>
                        <div className="mt-0.5 capitalize text-cyan-300 font-mono">
                          {selectedNode.status}
                        </div>
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#060b1c] p-2.5">
                      <div className="text-slate-500">Criticality &amp; Guard Safety</div>
                      <div className="mt-0.5 text-slate-200">
                        {selectedNode.criticality}
                        {selectedNode.isShared || selectedNode.category === 'database'
                          ? ' · Safeguarded from automated shutdown'
                          : ''}
                      </div>
                    </div>
                    {selectedNode.cost !== undefined && (
                      <div className="rounded-lg border border-white/10 bg-[#060b1c] p-2.5">
                        <div className="text-slate-500">Monthly Cost / Budget</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-white">
                          ${selectedNode.cost.toFixed(2)}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">
                    Click any project or infrastructure node in the dependency graph to inspect its
                    criticality, shared status, and protection boundary.
                  </p>
                )}
              </div>
            </div>

            {/* Project Coupling & Isolation Recommendations */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {data.sharedImpacts.map((imp) => (
                <div
                  key={imp.projectId}
                  className="rounded-2xl border border-white/10 bg-[#0a1026] p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {imp.riskScore === 'high' ? (
                        <AlertTriangle className="h-4 w-4 text-rose-400" />
                      ) : imp.riskScore === 'medium' ? (
                        <GitBranch className="h-4 w-4 text-amber-300" />
                      ) : (
                        <Shield className="h-4 w-4 text-emerald-300" />
                      )}
                      <h3 className="font-display text-base font-bold text-white">
                        {imp.projectName}
                      </h3>
                    </div>
                    <span
                      className={`text-xs font-semibold uppercase ${
                        imp.riskScore === 'high'
                          ? 'text-rose-400'
                          : imp.riskScore === 'medium'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      {imp.riskScore} coupling risk
                    </span>
                  </div>

                  <div className="text-xs text-slate-400 space-y-1">
                    <div>
                      Shared resources owned:{' '}
                      <span className="font-mono text-slate-200">
                        {imp.sharedResourcesOwned.length > 0
                          ? imp.sharedResourcesOwned.join(', ')
                          : 'None'}
                      </span>
                    </div>
                    <div>
                      Connected projects:{' '}
                      <span className="text-slate-200">
                        {imp.connectedProjects.length > 0
                          ? imp.connectedProjects.join(', ')
                          : 'Isolated'}
                      </span>
                    </div>
                  </div>

                  <ul className="space-y-1.5 border-t border-white/10 pt-3 text-xs text-slate-300">
                    {imp.recommendations.map((rec, i) => (
                      <li key={i}>• {rec}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </>
        )
      )}
    </div>
  );
};

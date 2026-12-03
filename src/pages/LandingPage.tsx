import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Bot,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  GitBranch,
  Layers,
  Lock,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { CloudCommandScene } from '../components/3d/CloudCommandScene';
import { useAuth } from '../contexts/AuthContext';
import type { ProjectSummary } from '../types/cloudshield';

const SHOWCASE_PROJECTS: ProjectSummary[] = [
  {
    id: 1,
    name: 'EcoTrack',
    description: 'Carbon telemetry API and IoT ingestion pipeline',
    monthlyBudget: 50,
    actualSpend: 32,
    percentageConsumed: 64,
    remainingBudget: 18,
    environment: 'production',
    criticality: 'high',
    protectionMode: 'ASSISTED',
    status: 'healthy',
    isDemo: true,
    resourceCount: 3,
    activeResourceCount: 3,
    stoppedResourceCount: 0,
    estimatedSavings: 16.34,
  },
  {
    id: 2,
    name: 'Project Alpha',
    description: 'Staging inference cluster in Protected Mode',
    monthlyBudget: 30,
    actualSpend: 39,
    percentageConsumed: 130,
    remainingBudget: -9,
    environment: 'staging',
    criticality: 'medium',
    protectionMode: 'ASSISTED',
    status: 'protected',
    isDemo: true,
    resourceCount: 3,
    activeResourceCount: 1,
    stoppedResourceCount: 2,
    estimatedSavings: 13.5,
  },
  {
    id: 3,
    name: 'Project Beta',
    description: 'Core customer billing and PostgreSQL data tier',
    monthlyBudget: 100,
    actualSpend: 41,
    percentageConsumed: 41,
    remainingBudget: 59,
    environment: 'production',
    criticality: 'production-critical',
    protectionMode: 'MONITOR',
    status: 'healthy',
    isDemo: true,
    resourceCount: 4,
    activeResourceCount: 4,
    stoppedResourceCount: 0,
    estimatedSavings: 16.5,
  },
  {
    id: 4,
    name: 'Project Gamma',
    description: 'Developer sandbox with autonomous spend protection',
    monthlyBudget: 25,
    actualSpend: 8,
    percentageConsumed: 32,
    remainingBudget: 17,
    environment: 'development',
    criticality: 'low',
    protectionMode: 'AUTONOMOUS',
    status: 'healthy',
    isDemo: true,
    resourceCount: 2,
    activeResourceCount: 2,
    stoppedResourceCount: 0,
    estimatedSavings: 0,
  },
];

const FAQ_ITEMS = [
  {
    q: 'Does CloudShield AI ever store permanent AWS access keys?',
    a: 'No. CloudShield AI uses cross-account AWS IAM roles with STS AssumeRole and an External ID so credentials stay temporary, revocable, and scoped to least privilege.',
  },
  {
    q: 'Will Budget Guard ever shut down production databases or shared infrastructure?',
    a: 'Never. Databases, persistent EBS/S3 storage, shared dependencies, and resources marked production-critical are strictly protected by deterministic policy rules before any stop action is considered.',
  },
  {
    q: 'Can CloudShield AI distinguish real AWS billing from sample data?',
    a: 'Yes. Demo environments are stored in isolated database records explicitly flagged as DEMO DATA and never mixed with connected AWS Cost Explorer or EC2 telemetry.',
  },
  {
    q: 'How do individual project Gemini AI assistants maintain context?',
    a: 'Every project has its own persisted conversation thread and receives only that project’s budget, spend history, mapped resources, and open optimization findings—preventing cross-project context leakage.',
  },
  {
    q: 'Can I restore a protected project without increasing its monthly budget?',
    a: 'Yes. The restoration planner calculates projected post-restart spend both with and without open optimizations so you can downsize or remove waste to fit within your original budget, or approve a revised budget.',
  },
];

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, launchDemo, isLoading } = useAuth();
  const [selectedShowcaseId, setSelectedShowcaseId] = useState<number | null>(2);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [demoError, setDemoError] = useState<string | null>(null);

  const selectedShowcase =
    SHOWCASE_PROJECTS.find((p) => p.id === selectedShowcaseId) ?? SHOWCASE_PROJECTS[1];

  const handleExploreDemo = async () => {
    setDemoError(null);
    try {
      await launchDemo();
      navigate('/command-centre');
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Unable to initialize demo workspace.');
    }
  };

  return (
    <div className="min-h-screen bg-[#050814] text-slate-100 selection:bg-cyan-500/30 selection:text-cyan-100">
      {/* Ambient Radial Backdrops */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse 75% 50% at 50% -10%, rgba(14,165,233,0.16), transparent 65%), radial-gradient(ellipse 55% 45% at 88% 20%, rgba(139,92,246,0.12), transparent 60%)',
        }}
      />

      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#050814]/88 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/35 bg-gradient-to-br from-cyan-500/20 to-violet-500/20 text-cyan-300">
              <Shield className="h-5 w-5" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
              CloudShield AI
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm text-slate-300">
            <a href="#capabilities" className="hover:text-white transition-colors whitespace-nowrap">
              Capabilities
            </a>
            <a href="#budget-guard" className="hover:text-white transition-colors whitespace-nowrap">
              Budget Guard
            </a>
            <a href="#architecture" className="hover:text-white transition-colors whitespace-nowrap">
              Architecture
            </a>
            <a href="#faq" className="hover:text-white transition-colors whitespace-nowrap">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <Link
                to="/command-centre"
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap"
              >
                Command Centre
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  to="/auth"
                  className="hidden sm:inline-flex items-center px-3 py-2 text-sm font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap"
                >
                  Sign In
                </Link>
                <Link
                  to="/auth"
                  className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap"
                >
                  Get Started
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="mx-auto max-w-[1380px] px-5 pt-14 pb-16 sm:px-8 lg:pt-20">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-5 space-y-6"
          >
            <div className="text-xs font-medium uppercase tracking-[0.2em] text-cyan-400">
              AI-Powered Cloud Financial Intelligence
            </div>
            <h1 className="font-display text-4xl font-bold leading-[1.06] tracking-tight text-white sm:text-5xl lg:text-6xl">
              Your Cloud.
              <br />
              <span className="bg-gradient-to-r from-cyan-300 via-sky-400 to-violet-400 bg-clip-text text-transparent">
                Under Control.
              </span>
            </h1>
            <p className="text-base leading-relaxed text-slate-300 sm:text-lg">
              Monitor Every Project. Predict Every Expense. Optimise Every Resource. Protect Your
              Infrastructure.
            </p>
            <p className="text-sm leading-relaxed text-slate-400">
              Map real AWS expenditure to individual projects, uncover forgotten compute and storage
              waste, deploy project-isolated Gemini AI advisors, and enforce deterministic budget
              protection before runaway spend hits production budgets.
            </p>

            {demoError && (
              <div className="rounded-xl border border-red-500/35 bg-red-950/40 px-4 py-3 text-sm text-red-200">
                {demoError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <Link
                to="/auth"
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-6 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 hover:bg-cyan-400 transition-colors whitespace-nowrap"
              >
                Get Started
                <ArrowRight className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={handleExploreDemo}
                disabled={isLoading}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-6 py-3 text-sm font-semibold text-white hover:border-cyan-400/45 hover:bg-white/[0.08] transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="h-4 w-4 text-cyan-400" />
                {isLoading ? 'Launching Demo...' : 'Explore Demo'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-4 border-t border-white/10 pt-6">
              <div>
                <div className="font-mono text-xl font-bold tabular-nums text-white">130%</div>
                <div className="mt-0.5 text-xs text-slate-400">Hard Protection Guard</div>
              </div>
              <div>
                <div className="font-mono text-xl font-bold tabular-nums text-cyan-300">IAM Role</div>
                <div className="mt-0.5 text-xs text-slate-400">Zero Permanent Keys</div>
              </div>
              <div>
                <div className="font-mono text-xl font-bold tabular-nums text-violet-300">1:1 AI</div>
                <div className="mt-0.5 text-xs text-slate-400">Isolated Project Context</div>
              </div>
            </div>
          </motion.div>

          {/* Interactive 3D Command Centre Preview */}
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.55, delay: 0.08 }}
            className="lg:col-span-7 space-y-3"
          >
            <CloudCommandScene
              projects={SHOWCASE_PROJECTS}
              selectedProjectId={selectedShowcaseId}
              onSelectProject={(proj) => setSelectedShowcaseId(proj.id)}
              interactive
              heightClassName="h-[440px] sm:h-[510px]"
            />

            {/* Interactive Node Inspector Strip beneath 3D Viewport */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#0a1026] px-5 py-3.5 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-display font-semibold text-white">{selectedShowcase.name}</span>
                <span className="text-slate-600">·</span>
                <span className="text-xs uppercase tracking-wider text-slate-400">
                  {selectedShowcase.environment} · {selectedShowcase.protectionMode}
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-xs font-medium text-amber-300">
                  SAMPLE TOPOLOGY PREVIEW
                </span>
              </div>
              <div className="flex items-center gap-5 font-mono text-xs tabular-nums">
                <span className="text-slate-300">
                  ${(selectedShowcase.actualSpend ?? 0).toFixed(2)} / ${selectedShowcase.monthlyBudget}
                </span>
                <span
                  className={
                    selectedShowcase.status === 'protected'
                      ? 'text-violet-300 font-semibold'
                      : 'text-cyan-300 font-semibold'
                  }
                >
                  {selectedShowcase.percentageConsumed}% used · {selectedShowcase.status}
                </span>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Problem Statement & How It Works */}
      <section id="capabilities" className="border-t border-white/10 bg-[#070c1c] py-20">
        <div className="mx-auto max-w-[1380px] px-5 sm:px-8">
          <div className="max-w-2xl">
            <div className="text-xs font-medium uppercase tracking-[0.2em] text-cyan-400">
              Why CloudShield AI
            </div>
            <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Cloud bills fail quietly between services, forgotten staging nodes, and untagged spend.
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-slate-400 sm:text-base">
              Native billing consoles report account totals days after an experiment spirals. CloudShield
              AI shifts financial visibility down to individual projects, connects cost anomalies to
              specific EC2, EBS, and networking resources, and pairs deterministic safety guardrails
              with Gemini-powered root-cause analysis.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Layers,
                title: '1. Map Projects & Budgets',
                desc: 'Assign monthly budgets, environment tiers, and AWS resources to each engineering initiative while flagging unallocated account spend.',
              },
              {
                icon: TrendingUp,
                title: '2. Predict & Detect Waste',
                desc: 'Track daily burn rate, projected month-end exhaustion dates, idle EC2 instances, unattached EBS volumes, and missing cost tags.',
              },
              {
                icon: ShieldAlert,
                title: '3. Enforce Budget Guard',
                desc: 'Escalate alerts at 75%, 90%, 100%, 120%, and 130%. Automatically halt eligible non-critical workloads once actual spend exceeds 130%.',
              },
              {
                icon: RefreshCw,
                title: '4. Optimise & Restore',
                desc: 'Estimate post-restart costs with and without Gemini optimizations, revise budgets if needed, and restore resources in dependency order.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-white/10 bg-[#0b1228] p-6 transition-colors hover:border-cyan-500/35"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/12 text-cyan-300">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-5 font-display text-lg font-semibold text-white">{item.title}</h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-slate-400">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Budget Guard + Gemini Assistants + Blast Radius */}
      <section id="budget-guard" className="py-20">
        <div className="mx-auto max-w-[1380px] px-5 sm:px-8 space-y-12">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Deterministic Protection Ladder */}
            <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#0a1026] p-7 sm:p-9">
              <div className="text-xs font-medium uppercase tracking-[0.2em] text-violet-400">
                Intelligent Budget Guard
              </div>
              <h3 className="mt-2.5 font-display text-2xl font-bold text-white sm:text-3xl">
                Deterministic protection that never touches production databases.
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                Forecasts trigger early warnings—never shutdowns. Protection actions evaluate strictly
                against confirmed actual expenditure with idempotency locks, operator approval in
                ASSISTED mode, and immutable audit trails.
              </p>

              <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  { pct: '75%', label: 'Early Warning', tone: 'text-sky-300 border-sky-500/25' },
                  { pct: '90%', label: 'High Burn Alert', tone: 'text-amber-300 border-amber-500/25' },
                  { pct: '100%', label: 'Budget Reached', tone: 'text-amber-400 border-amber-500/35' },
                  { pct: '120%', label: 'Critical Overrun', tone: 'text-red-300 border-red-500/30' },
                  { pct: '130%', label: 'Threshold Reached', tone: 'text-red-400 border-red-500/40' },
                  { pct: '> 130%', label: 'Protected Mode', tone: 'text-violet-300 border-violet-500/40' },
                ].map((tier) => (
                  <div
                    key={tier.pct}
                    className={`rounded-xl border bg-[#060b1b] p-4 ${tier.tone}`}
                  >
                    <div className="font-mono text-lg font-bold tabular-nums">{tier.pct}</div>
                    <div className="mt-1 text-xs text-slate-300">{tier.label}</div>
                  </div>
                ))}
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/10 pt-5 text-xs text-slate-400">
                <span className="text-slate-200 font-medium">Always Protected:</span>
                <span>RDS &amp; Databases</span>
                <span>·</span>
                <span>EBS &amp; S3 Persistent Storage</span>
                <span>·</span>
                <span>Shared Cross-Project Services</span>
                <span>·</span>
                <span>Production-Critical Nodes</span>
              </div>
            </div>

            {/* Individual Project Gemini AI + Blast Radius */}
            <div className="lg:col-span-5 flex flex-col gap-6">
              <div className="flex-1 rounded-2xl border border-white/10 bg-[#0a1026] p-7">
                <div className="flex items-center gap-2.5 text-cyan-300">
                  <Bot className="h-5 w-5" />
                  <span className="text-xs font-medium uppercase tracking-[0.2em]">
                    Project-Isolated Gemini AI
                  </span>
                </div>
                <h3 className="mt-3 font-display text-xl font-bold text-white">
                  Dedicated AI FinOps engineer for every project.
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-400">
                  Every project runs an isolated Gemini conversation scoped strictly to its own
                  cost records, resources, and savings bounds—returning structured 7-part optimization
                  plans with evidence, implementation steps, and risk assessments.
                </p>
              </div>

              <div className="flex-1 rounded-2xl border border-white/10 bg-[#0a1026] p-7">
                <div className="flex items-center gap-2.5 text-amber-300">
                  <GitBranch className="h-5 w-5" />
                  <span className="text-xs font-medium uppercase tracking-[0.2em]">
                    Cross-Project Blast Radius
                  </span>
                </div>
                <h3 className="mt-3 font-display text-xl font-bold text-white">
                  See shared database and NAT risks before acting.
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-400">
                  Visualize verified and inferred resource dependencies across projects so a staging
                  budget overrun never cascades into production services sharing common infrastructure.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Architecture Overview */}
      <section id="architecture" className="border-t border-white/10 bg-[#070c1c] py-20">
        <div className="mx-auto max-w-[1380px] px-5 sm:px-8">
          <div className="max-w-2xl">
            <div className="text-xs font-medium uppercase tracking-[0.2em] text-cyan-400">
              Production Architecture
            </div>
            <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-white">
              Zero client secrets. End-to-end PostgreSQL persistence.
            </h2>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
            <div className="rounded-2xl border border-white/10 bg-[#0b1228] p-6">
              <Lock className="h-5 w-5 text-cyan-400" />
              <h3 className="mt-4 font-display text-lg font-semibold text-white">
                AWS IAM Cross-Account Roles
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Uses AWS SDK v3 STS AssumeRole, Cost Explorer, EC2, and CloudWatch with ready-to-copy
                least-privilege Trust, Read-Only, and Scoped Protection JSON templates.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#0b1228] p-6">
              <Database className="h-5 w-5 text-violet-400" />
              <h3 className="mt-4 font-display text-lg font-semibold text-white">
                16-Table Relational Ledger
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Projects, daily cost records, budget revisions, optimization findings, resource action
                locks, AI conversations, notifications, and audit logs persist in PostgreSQL.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#0b1228] p-6">
              <Sparkles className="h-5 w-5 text-sky-400" />
              <h3 className="mt-4 font-display text-lg font-semibold text-white">
                Server-Side Gemini Intelligence
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                All Gemini API calls execute exclusively on the Express backend, anchoring AI savings
                proposals to deterministic cost bounds so estimates stay honest and actionable.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section id="faq" className="py-20">
        <div className="mx-auto max-w-[920px] px-5 sm:px-8">
          <div className="text-center">
            <div className="text-xs font-medium uppercase tracking-[0.2em] text-cyan-400">FAQ</div>
            <h2 className="mt-2.5 font-display text-3xl font-bold text-white">
              Common engineering &amp; security questions
            </h2>
          </div>

          <div className="mt-10 divide-y divide-white/10 rounded-2xl border border-white/10 bg-[#0a1026]">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left"
                  >
                    <span className="font-display text-base font-semibold text-white">{item.q}</span>
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-cyan-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="px-6 pb-5 text-sm leading-relaxed text-slate-400">{item.a}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Final CTA & Quiet Footer */}
      <footer className="border-t border-white/10 bg-[#040712] py-14">
        <div className="mx-auto max-w-[1380px] px-5 sm:px-8">
          <div className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-cyan-500/20 bg-gradient-to-r from-[#0b132e] to-[#0e102c] p-8 md:flex-row md:items-center">
            <div>
              <h3 className="font-display text-2xl font-bold text-white">
                Step inside the 3D Cloud Command Centre.
              </h3>
              <p className="mt-1.5 text-sm text-slate-400">
                Launch the pre-populated Demo Mode workspace or register an account to connect your
                AWS IAM Role.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handleExploreDemo}
                disabled={isLoading}
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap"
              >
                <Cpu className="h-4 w-4" />
                {isLoading ? 'Loading Demo...' : 'Launch Demo'}
              </button>
              <Link
                to="/auth"
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/5 transition-colors whitespace-nowrap"
              >
                Create Account
              </Link>
            </div>
          </div>

          <div className="mt-10 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-8 text-xs text-slate-500 sm:flex-row">
            <div className="flex items-center gap-2 text-slate-300">
              <Shield className="h-4 w-4 text-cyan-400" />
              <span className="font-display font-semibold">CloudShield AI</span>
              <span className="text-slate-600">·</span>
              <span>Cloud Financial Intelligence &amp; Protection Platform</span>
            </div>
            <div>Demo datasets are isolated and labelled separately from live AWS connections.</div>
          </div>
        </div>
      </footer>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useMotionValue, useSpring, useTransform } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Play,
  Radar,
  Shield,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { HolographicShieldScene } from '../components/3d/HolographicShieldScene';

type AuthMode = 'login' | 'register';

interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  barClass: string;
  textClass: string;
  checks: {
    length: boolean;
    mixedCase: boolean;
    number: boolean;
    symbol: boolean;
  };
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function evaluatePasswordStrength(value: string): PasswordStrength {
  const checks = {
    length: value.length >= 8,
    mixedCase: /[a-z]/.test(value) && /[A-Z]/.test(value),
    number: /\d/.test(value),
    symbol: /[^A-Za-z0-9]/.test(value),
  };

  if (!value) {
    return {
      score: 0,
      label: 'Enter a password',
      barClass: 'bg-slate-700',
      textClass: 'text-slate-500',
      checks,
    };
  }

  let score = 0;
  if (checks.length) score += 1;
  if (checks.mixedCase) score += 1;
  if (checks.number) score += 1;
  if (checks.symbol) score += 1;
  if (value.length >= 12 && score < 4 && checks.length) {
    score = Math.min(4, score + 1);
  }

  const clamped = Math.max(1, Math.min(4, score)) as 1 | 2 | 3 | 4;

  const meta: Record<1 | 2 | 3 | 4, { label: string; barClass: string; textClass: string }> = {
    1: { label: 'Weak', barClass: 'bg-red-500', textClass: 'text-red-400' },
    2: { label: 'Fair', barClass: 'bg-amber-400', textClass: 'text-amber-300' },
    3: { label: 'Good', barClass: 'bg-cyan-400', textClass: 'text-cyan-300' },
    4: { label: 'Strong', barClass: 'bg-emerald-400', textClass: 'text-emerald-300' },
  };

  return {
    score: clamped,
    ...meta[clamped],
    checks,
  };
}

const FEATURE_HIGHLIGHTS = [
  {
    icon: ShieldCheck,
    title: 'Intelligent Budget Protection',
    description: 'Project-level spend guardrails and automated containment policies.',
  },
  {
    icon: Cpu,
    title: 'AI-Powered Cost Optimisation',
    description: 'Context-aware Gemini insights tailored to each AWS workload.',
  },
  {
    icon: Radar,
    title: 'Automated Cloud Resource Monitoring',
    description: 'Continuous anomaly detection and forgotten resource discovery.',
  },
] as const;

const AMBIENT_NODES = [
  { id: 'n1', x: 10, y: 18, r: 2.2 },
  { id: 'n2', x: 24, y: 34, r: 1.8 },
  { id: 'n3', x: 16, y: 68, r: 2.0 },
  { id: 'n4', x: 35, y: 82, r: 1.6 },
  { id: 'n5', x: 52, y: 14, r: 1.9 },
  { id: 'n6', x: 68, y: 28, r: 2.1 },
  { id: 'n7', x: 86, y: 18, r: 2.3 },
  { id: 'n8', x: 92, y: 54, r: 1.8 },
  { id: 'n9', x: 78, y: 78, r: 2.2 },
  { id: 'n10', x: 58, y: 88, r: 1.7 },
];

const AMBIENT_EDGES: Array<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [1, 4],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [8, 9],
  [5, 8],
  [3, 9],
];

export const AuthPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, login, register, launchDemo, isLoading } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [includeDemoData, setIncludeDemoData] = useState(true);
  const [acceptTerms, setAcceptTerms] = useState(true);

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [demoLoading, setDemoLoading] = useState(false);

  // Subtle ambient background pointer parallax
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const smoothX = useSpring(mouseX, { stiffness: 65, damping: 24 });
  const smoothY = useSpring(mouseY, { stiffness: 65, damping: 24 });
  const gridShiftX = useTransform(smoothX, [-1, 1], [-14, 14]);
  const gridShiftY = useTransform(smoothY, [-1, 1], [-10, 10]);
  const glowShiftX = useTransform(smoothX, [-1, 1], [18, -18]);
  const glowShiftY = useTransform(smoothY, [-1, 1], [14, -14]);

  useEffect(() => {
    if (user) {
      navigate('/command-centre', { replace: true });
    }
  }, [user, navigate]);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const handleMove = (e: PointerEvent) => {
      const nx = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const ny = (e.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
      mouseX.set(nx);
      mouseY.set(ny);
    };
    window.addEventListener('pointermove', handleMove, { passive: true });
    return () => window.removeEventListener('pointermove', handleMove);
  }, [mouseX, mouseY]);

  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);

  const fieldErrors = useMemo(() => {
    const errors: Record<string, string | null> = {
      name: null,
      email: null,
      password: null,
      confirmPassword: null,
      terms: null,
    };

    if (mode === 'register' && touched.name && name.trim().length < 2) {
      errors.name = 'Enter your full name (at least 2 characters).';
    }
    if (touched.email && !EMAIL_PATTERN.test(email.trim())) {
      errors.email = 'Enter a valid work email address.';
    }
    if (touched.password) {
      if (!password) {
        errors.password = 'Password is required.';
      } else if (mode === 'register' && password.length < 8) {
        errors.password = 'Password must be at least 8 characters.';
      }
    }
    if (mode === 'register' && touched.confirmPassword) {
      if (!confirmPassword) {
        errors.confirmPassword = 'Please confirm your password.';
      } else if (confirmPassword !== password) {
        errors.confirmPassword = 'Passwords do not match.';
      }
    }
    if (mode === 'register' && touched.terms && !acceptTerms) {
      errors.terms = 'Please accept the workspace terms to continue.';
    }
    return errors;
  }, [mode, touched, name, email, password, confirmPassword, acceptTerms]);

  const switchMode = (nextMode: AuthMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    setError(null);
    setSuccessMessage(null);
    setTouched({});
    setShowPassword(false);
    setShowConfirmPassword(false);
    setConfirmPassword('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    if (mode === 'register') {
      setTouched({
        name: true,
        email: true,
        password: true,
        confirmPassword: true,
        terms: true,
      });

      if (trimmedName.length < 2) {
        setError('Please enter your full name (at least 2 characters).');
        return;
      }
      if (!EMAIL_PATTERN.test(trimmedEmail)) {
        setError('Please enter a valid work email address.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match. Please verify both fields.');
        return;
      }
      if (!acceptTerms) {
        setError('Please accept the workspace terms to create your account.');
        return;
      }

      try {
        await register(trimmedName, trimmedEmail, password, includeDemoData);
        setSuccessMessage('Workspace provisioned. Entering Command Centre...');
        navigate('/command-centre', { replace: true });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to create account.');
      }
      return;
    }

    setTouched({ email: true, password: true });
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Please enter a valid work email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    try {
      await login(trimmedEmail, password);
      setSuccessMessage('Identity verified. Entering Command Centre...');
      navigate('/command-centre', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid email or password.');
    }
  };

  const handleDemo = async () => {
    if (isLoading || demoLoading) return;
    setError(null);
    setSuccessMessage(null);
    setDemoLoading(true);
    try {
      await launchDemo();
      setSuccessMessage('Isolated demo workspace ready...');
      navigate('/command-centre', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start demo workspace.');
    } finally {
      setDemoLoading(false);
    }
  };

  const busy = isLoading || demoLoading;

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#040712] text-slate-100 flex flex-col justify-between selection:bg-cyan-500/30 selection:text-cyan-100">
      {/* Cinematic Dark Cybersecurity Environment Backdrop */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {/* Base atmospheric radial lighting (Cyan, Electric Blue, Violet) */}
        <motion.div
          style={{ x: glowShiftX, y: glowShiftY }}
          className="absolute -inset-12"
        >
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 58% 48% at 22% 24%, rgba(6, 182, 212, 0.17), transparent 62%), radial-gradient(ellipse 46% 42% at 84% 22%, rgba(59, 130, 246, 0.14), transparent 60%), radial-gradient(ellipse 52% 46% at 76% 84%, rgba(139, 92, 246, 0.16), transparent 62%), radial-gradient(ellipse 42% 38% at 14% 85%, rgba(14, 165, 233, 0.1), transparent 58%)',
            }}
          />
        </motion.div>

        {/* Subtle Holographic Grid with Depth Mask */}
        <motion.div
          style={{ x: gridShiftX, y: gridShiftY }}
          className="absolute -inset-8 opacity-[0.22]"
        >
          <div
            className="h-full w-full"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(56, 189, 248, 0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(56, 189, 248, 0.14) 1px, transparent 1px)',
              backgroundSize: '56px 56px',
              maskImage:
                'radial-gradient(ellipse 85% 75% at 50% 45%, rgba(0,0,0,0.95) 20%, transparent 82%)',
              WebkitMaskImage:
                'radial-gradient(ellipse 85% 75% at 50% 45%, rgba(0,0,0,0.95) 20%, transparent 82%)',
            }}
          />
        </motion.div>

        {/* Animated Network Connections & Subtle Floating Particles SVG Layer */}
        <motion.svg
          style={{ x: gridShiftX, y: gridShiftY }}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full opacity-45"
        >
          <defs>
            <linearGradient id="authNetGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.32" />
              <stop offset="50%" stopColor="#3b82f6" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.28" />
            </linearGradient>
          </defs>
          {AMBIENT_EDGES.map(([aIdx, bIdx], idx) => {
            const a = AMBIENT_NODES[aIdx];
            const b = AMBIENT_NODES[bIdx];
            return (
              <motion.line
                key={`edge-${idx}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="url(#authNetGrad)"
                strokeWidth="0.12"
                initial={{ opacity: 0.18 }}
                animate={{ opacity: [0.15, 0.45, 0.15] }}
                transition={{
                  duration: 6 + (idx % 4) * 1.6,
                  repeat: Infinity,
                  ease: 'easeInOut',
                  delay: idx * 0.4,
                }}
              />
            );
          })}
          {AMBIENT_NODES.map((node, idx) => (
            <motion.circle
              key={node.id}
              cx={node.x}
              cy={node.y}
              r={node.r * 0.16}
              fill={idx % 3 === 0 ? '#22d3ee' : idx % 3 === 1 ? '#60a5fa' : '#a78bfa'}
              initial={{ opacity: 0.25 }}
              animate={{ opacity: [0.22, 0.78, 0.22] }}
              transition={{
                duration: 4.5 + (idx % 5),
                repeat: Infinity,
                ease: 'easeInOut',
                delay: idx * 0.35,
              }}
            />
          ))}
        </motion.svg>

        {/* Soft bottom vignette for grounded depth */}
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#03060f] via-[#040712]/60 to-transparent" />
      </div>

      {/* Minimal Top Navigation Bar */}
      <header className="relative z-10 mx-auto flex w-full max-w-[1240px] items-center justify-between px-5 pt-6 sm:px-8">
        <Link
          to="/"
          className="group inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-slate-400 hover:text-cyan-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
        >
          <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
          <span>Back to Overview</span>
        </Link>

        <Link
          to="/"
          className="inline-flex items-center gap-2.5 text-sm font-semibold text-white lg:hidden"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-400/35 bg-cyan-500/15 text-cyan-300">
            <Shield className="h-4 w-4" />
          </span>
          <span className="tracking-tight">CloudShield AI</span>
        </Link>
      </header>

      {/* Main Split-Screen Auth Experience */}
      <main className="relative z-10 mx-auto flex w-full max-w-[1240px] flex-1 items-center px-5 py-8 sm:px-8 lg:py-10">
        <div className="grid w-full grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
          {/* LEFT PANEL: 3D Holographic Shield + Brand Narrative + Highlights */}
          <motion.section
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-6 flex flex-col justify-center"
          >
            {/* Brand Header (Desktop) */}
            <div className="hidden lg:flex items-center gap-3 mb-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-400/35 bg-gradient-to-br from-cyan-500/20 to-blue-600/20 text-cyan-300 shadow-[0_0_24px_-6px_rgba(34,211,238,0.5)]">
                <Shield className="h-5 w-5" />
              </div>
              <div>
                <div className="text-lg font-bold tracking-tight text-white leading-none">
                  CloudShield AI
                </div>
                <div className="mt-1 text-xs text-cyan-300/80">
                  Cloud Financial Intelligence & Protection
                </div>
              </div>
            </div>

            {/* Interactive 3D Holographic Shield Viewport (Dedicated container, zero backdrop-blur over WebGL) */}
            <div className="relative mx-auto w-full max-w-[460px] lg:mx-0 lg:max-w-none">
              <HolographicShieldScene
                mode={mode}
                className="h-[220px] sm:h-[260px] lg:h-[310px]"
              />
            </div>

            {/* Headline & Supporting Narrative */}
            <div className="mt-2 space-y-3 text-center lg:text-left">
              <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-[2.6rem] lg:leading-[1.12] [text-wrap:balance]">
                Your Cloud.{' '}
                <span className="bg-gradient-to-r from-cyan-300 via-sky-300 to-violet-300 bg-clip-text text-transparent">
                  Under Control.
                </span>
              </h1>
              <p className="mx-auto max-w-lg text-sm leading-relaxed text-slate-300/90 lg:mx-0">
                Monitor every AWS project, predict monthly spend trajectories, and enforce
                autonomous budget protection from a single encrypted command terminal.
              </p>
            </div>

            {/* Feature Highlights (Clean Unboxed Typographic List) */}
            <ul className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-3 lg:grid-cols-1 lg:gap-3.5">
              {FEATURE_HIGHLIGHTS.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.title} className="flex items-start gap-3.5 text-left">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-400/20 bg-cyan-500/10 text-cyan-300">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-100 leading-snug">
                        {item.title}
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                        {item.description}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Preserved Instant Demo Workspace Action */}
            <div className="mt-6 pt-5 border-t border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="text-xs text-slate-400">
                Want to inspect live 3D telemetry before creating an account?
              </div>
              <motion.button
                type="button"
                onClick={handleDemo}
                disabled={busy}
                whileHover={busy ? undefined : { scale: 1.015 }}
                whileTap={busy ? undefined : { scale: 0.985 }}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-4 py-2.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 hover:border-cyan-300/55 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
              >
                {demoLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" />
                ) : (
                  <Play className="h-3.5 w-3.5 text-cyan-300" />
                )}
                <span>
                  {demoLoading ? 'Preparing Demo...' : 'Launch Isolated Demo Workspace'}
                </span>
              </motion.button>
            </div>
          </motion.section>

          {/* RIGHT PANEL: Premium Glassmorphism Authentication Terminal Card */}
          <motion.section
            initial={{ opacity: 0, y: 24, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.55, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-6 w-full max-w-[520px] mx-auto lg:ml-auto lg:mr-0"
          >
            <div className="relative rounded-2xl p-[1px] bg-gradient-to-b from-cyan-400/35 via-blue-500/20 to-violet-500/25 shadow-[0_28px_80px_-24px_rgba(2,6,23,0.95),0_0_48px_-18px_rgba(34,211,238,0.22)]">
              {/* Top Specular Edge Sheen */}
              <div
                className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/80 to-transparent"
                aria-hidden="true"
              />

              <div className="relative rounded-2xl bg-[#080f24]/82 backdrop-blur-xl px-6 py-7 sm:px-9 sm:py-9">
                {/* Animated Mode Switcher */}
                <div
                  role="tablist"
                  aria-label="Authentication mode"
                  className="relative grid grid-cols-2 rounded-xl border border-white/10 bg-[#050918]/90 p-1"
                >
                  {(['login', 'register'] as const).map((tab) => {
                    const active = mode === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => switchMode(tab)}
                        className={`relative z-10 rounded-lg py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 ${
                          active ? 'text-cyan-100' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="auth-mode-indicator"
                            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                            className="absolute inset-0 -z-10 rounded-lg border border-cyan-400/35 bg-gradient-to-r from-cyan-500/20 via-sky-500/15 to-blue-500/20 shadow-[0_0_20px_-6px_rgba(34,211,238,0.5)]"
                          />
                        )}
                        {tab === 'login' ? 'Sign In' : 'Create Account'}
                      </button>
                    );
                  })}
                </div>

                {/* Card Header */}
                <div className="mt-6 flex items-center gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/10 text-cyan-300">
                    <Shield className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold tracking-tight text-white">
                      {mode === 'login' ? 'Welcome back' : 'Create your account'}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {mode === 'login'
                        ? 'Sign in to access your CloudShield AI command centre.'
                        : 'Set up your isolated cloud financial protection workspace.'}
                    </p>
                  </div>
                </div>

                {/* Feedback Banners (Error / Success) */}
                <AnimatePresence mode="popLayout">
                  {error && (
                    <motion.div
                      key="auth-error"
                      role="alert"
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.2 }}
                      className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-500/35 bg-red-950/50 px-3.5 py-3 text-xs leading-relaxed text-red-200"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                      <span>{error}</span>
                    </motion.div>
                  )}
                  {successMessage && !error && (
                    <motion.div
                      key="auth-success"
                      role="status"
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.2 }}
                      className="mt-5 flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-950/45 px-3.5 py-3 text-xs leading-relaxed text-emerald-200"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                      <span>{successMessage}</span>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Animated Form Transition Between Sign In & Create Account */}
                <AnimatePresence mode="wait" initial={false}>
                  <motion.form
                    key={mode}
                    onSubmit={handleSubmit}
                    noValidate
                    initial={{ opacity: 0, x: mode === 'login' ? -14 : 14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: mode === 'login' ? 14 : -14 }}
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                    className="mt-6 space-y-4"
                  >
                    {/* Full Name (Create Account only) */}
                    {mode === 'register' && (
                      <div>
                        <label
                          htmlFor="auth-name"
                          className="mb-1.5 block text-xs font-medium text-slate-300"
                        >
                          Full Name
                        </label>
                        <div className="group relative">
                          <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 transition-colors group-focus-within:text-cyan-300" />
                          <input
                            id="auth-name"
                            type="text"
                            autoComplete="name"
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            onBlur={() => setTouched((t) => ({ ...t, name: true }))}
                            placeholder="Alex Rivera"
                            aria-invalid={Boolean(fieldErrors.name)}
                            aria-describedby={fieldErrors.name ? 'auth-name-error' : undefined}
                            className={`w-full rounded-xl border bg-[#050a1a]/90 py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 transition-all focus:outline-none focus:ring-2 ${
                              fieldErrors.name
                                ? 'border-red-500/60 focus:border-red-400 focus:ring-red-500/20'
                                : 'border-white/10 hover:border-white/20 focus:border-cyan-400/70 focus:ring-cyan-400/20'
                            }`}
                          />
                        </div>
                        {fieldErrors.name && (
                          <p id="auth-name-error" className="mt-1.5 text-xs text-red-400">
                            {fieldErrors.name}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Work Email */}
                    <div>
                      <label
                        htmlFor="auth-email"
                        className="mb-1.5 block text-xs font-medium text-slate-300"
                      >
                        Work Email
                      </label>
                      <div className="group relative">
                        <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 transition-colors group-focus-within:text-cyan-300" />
                        <input
                          id="auth-email"
                          type="email"
                          autoComplete="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          onBlur={() => setTouched((t) => ({ ...t, email: true }))}
                          placeholder="engineer@company.com"
                          aria-invalid={Boolean(fieldErrors.email)}
                          aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                          className={`w-full rounded-xl border bg-[#050a1a]/90 py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 transition-all focus:outline-none focus:ring-2 ${
                            fieldErrors.email
                              ? 'border-red-500/60 focus:border-red-400 focus:ring-red-500/20'
                              : 'border-white/10 hover:border-white/20 focus:border-cyan-400/70 focus:ring-cyan-400/20'
                          }`}
                        />
                      </div>
                      {fieldErrors.email && (
                        <p id="auth-email-error" className="mt-1.5 text-xs text-red-400">
                          {fieldErrors.email}
                        </p>
                      )}
                    </div>

                    {/* Password with Show/Hide Toggle */}
                    <div>
                      <label
                        htmlFor="auth-password"
                        className="mb-1.5 block text-xs font-medium text-slate-300"
                      >
                        Password
                      </label>
                      <div className="group relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 transition-colors group-focus-within:text-cyan-300" />
                        <input
                          id="auth-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                          required
                          minLength={mode === 'register' ? 8 : 1}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                          placeholder={
                            mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'
                          }
                          aria-invalid={Boolean(fieldErrors.password)}
                          aria-describedby={
                            fieldErrors.password ? 'auth-password-error' : undefined
                          }
                          className={`w-full rounded-xl border bg-[#050a1a]/90 py-2.5 pl-10 pr-11 text-sm text-white placeholder:text-slate-500 transition-all focus:outline-none focus:ring-2 ${
                            fieldErrors.password
                              ? 'border-red-500/60 focus:border-red-400 focus:ring-red-500/20'
                              : 'border-white/10 hover:border-white/20 focus:border-cyan-400/70 focus:ring-cyan-400/20'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          aria-pressed={showPassword}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-cyan-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      {fieldErrors.password && (
                        <p id="auth-password-error" className="mt-1.5 text-xs text-red-400">
                          {fieldErrors.password}
                        </p>
                      )}

                      {/* Password Strength Meter & Requirements (Create Account) */}
                      {mode === 'register' && (
                        <div className="mt-3 space-y-2.5 rounded-xl border border-white/8 bg-[#050918]/70 p-3">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-400">Password strength</span>
                            <span className={`font-semibold ${strength.textClass}`}>
                              {strength.label}
                            </span>
                          </div>
                          <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
                            {[1, 2, 3, 4].map((segment) => (
                              <div
                                key={segment}
                                className="h-1.5 overflow-hidden rounded-full bg-slate-800/90"
                              >
                                <motion.div
                                  initial={false}
                                  animate={{
                                    scaleX: strength.score >= segment ? 1 : 0,
                                  }}
                                  transition={{ duration: 0.22 }}
                                  style={{ transformOrigin: 'left' }}
                                  className={`h-full w-full rounded-full ${strength.barClass}`}
                                />
                              </div>
                            ))}
                          </div>
                          <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-0.5 text-[11px]">
                            {[
                              { ok: strength.checks.length, label: '8+ characters (required)' },
                              { ok: strength.checks.mixedCase, label: 'Upper & lowercase' },
                              { ok: strength.checks.number, label: 'At least one number' },
                              { ok: strength.checks.symbol, label: 'Special character' },
                            ].map((req) => (
                              <div
                                key={req.label}
                                className={`flex items-center gap-1.5 transition-colors ${
                                  req.ok ? 'text-emerald-300' : 'text-slate-500'
                                }`}
                              >
                                <Check
                                  className={`h-3 w-3 shrink-0 ${
                                    req.ok ? 'opacity-100' : 'opacity-35'
                                  }`}
                                />
                                <span>{req.label}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Confirm Password (Create Account only) */}
                    {mode === 'register' && (
                      <div>
                        <label
                          htmlFor="auth-confirm-password"
                          className="mb-1.5 block text-xs font-medium text-slate-300"
                        >
                          Confirm Password
                        </label>
                        <div className="group relative">
                          <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 transition-colors group-focus-within:text-cyan-300" />
                          <input
                            id="auth-confirm-password"
                            type={showConfirmPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            onBlur={() => setTouched((t) => ({ ...t, confirmPassword: true }))}
                            placeholder="Re-enter your password"
                            aria-invalid={Boolean(fieldErrors.confirmPassword)}
                            aria-describedby={
                              fieldErrors.confirmPassword ? 'auth-confirm-error' : undefined
                            }
                            className={`w-full rounded-xl border bg-[#050a1a]/90 py-2.5 pl-10 pr-11 text-sm text-white placeholder:text-slate-500 transition-all focus:outline-none focus:ring-2 ${
                              fieldErrors.confirmPassword
                                ? 'border-red-500/60 focus:border-red-400 focus:ring-red-500/20'
                                : confirmPassword && confirmPassword === password
                                  ? 'border-emerald-500/50 focus:border-emerald-400 focus:ring-emerald-400/20'
                                  : 'border-white/10 hover:border-white/20 focus:border-cyan-400/70 focus:ring-cyan-400/20'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword((prev) => !prev)}
                            aria-label={
                              showConfirmPassword
                                ? 'Hide confirm password'
                                : 'Show confirm password'
                            }
                            aria-pressed={showConfirmPassword}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-cyan-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70"
                          >
                            {showConfirmPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                        {fieldErrors.confirmPassword && (
                          <p id="auth-confirm-error" className="mt-1.5 text-xs text-red-400">
                            {fieldErrors.confirmPassword}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Create Account Options: Seed Demo Data + Terms */}
                    {mode === 'register' && (
                      <div className="space-y-2.5 pt-1">
                        <label className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-[#050a1a]/80 p-3 text-xs leading-relaxed text-slate-300 cursor-pointer hover:border-cyan-400/25 transition-colors">
                          <input
                            type="checkbox"
                            checked={includeDemoData}
                            onChange={(e) => setIncludeDemoData(e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-white/20 bg-slate-900 text-cyan-400 accent-cyan-400 focus:ring-cyan-400"
                          />
                          <span>
                            Seed isolated, clearly labelled{' '}
                            <strong className="font-semibold text-cyan-200">DEMO DATA</strong>{' '}
                            projects to explore Budget Guard and Gemini optimisation right away.
                          </span>
                        </label>

                        <label className="flex items-start gap-2.5 px-1 text-xs leading-relaxed text-slate-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={acceptTerms}
                            onChange={(e) => {
                              setAcceptTerms(e.target.checked);
                              setTouched((t) => ({ ...t, terms: true }));
                            }}
                            className="mt-0.5 h-4 w-4 rounded border-white/20 bg-slate-900 text-cyan-400 accent-cyan-400 focus:ring-cyan-400"
                          />
                          <span>
                            I agree to workspace telemetry isolation and in-memory session security
                            policies.
                          </span>
                        </label>
                        {fieldErrors.terms && (
                          <p className="px-1 text-xs text-red-400">{fieldErrors.terms}</p>
                        )}
                      </div>
                    )}

                    {/* Primary Submit Button */}
                    <motion.button
                      type="submit"
                      disabled={busy}
                      whileHover={busy ? undefined : { scale: 1.01 }}
                      whileTap={busy ? undefined : { scale: 0.985 }}
                      className="group relative mt-2 inline-flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-cyan-400 via-sky-400 to-blue-500 px-5 py-3 text-sm font-semibold text-slate-950 shadow-[0_10px_30px_-8px_rgba(34,211,238,0.55)] transition-all hover:brightness-110 disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#080f24]"
                    >
                      {isLoading && !demoLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>
                            {mode === 'login' ? 'Authenticating...' : 'Creating Workspace...'}
                          </span>
                        </>
                      ) : (
                        <>
                          <span>
                            {mode === 'login' ? 'Sign In to CloudShield AI' : 'Create Account'}
                          </span>
                          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                        </>
                      )}
                    </motion.button>
                  </motion.form>
                </AnimatePresence>

                {/* Inline Mode Switch Footer */}
                <div className="mt-6 border-t border-white/10 pt-5 text-center text-xs text-slate-400">
                  {mode === 'login' ? (
                    <>
                      New to CloudShield AI?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('register')}
                        className="font-semibold text-cyan-300 hover:text-cyan-200 transition-colors focus-visible:outline-none focus-visible:underline"
                      >
                        Create an account
                      </button>
                    </>
                  ) : (
                    <>
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        className="font-semibold text-cyan-300 hover:text-cyan-200 transition-colors focus-visible:outline-none focus-visible:underline"
                      >
                        Sign in
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </motion.section>
        </div>
      </main>

      {/* Subtle Security Architecture Footer */}
      <footer className="relative z-10 py-5 px-5 text-center text-xs text-slate-500">
        Bcrypt password hashing · In-memory JWT Bearer sessions · Zero localStorage token storage
      </footer>
    </div>
  );
};

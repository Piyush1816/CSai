import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Lock, Mail, Play, Shield, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const AuthPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, login, register, launchDemo, isLoading } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [includeDemoData, setIncludeDemoData] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      navigate('/command-centre', { replace: true });
    }
  }, [user, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (mode === 'register') {
        if (name.trim().length < 2) {
          setError('Please enter your name (at least 2 characters).');
          return;
        }
        if (password.length < 8) {
          setError('Password must be at least 8 characters long.');
          return;
        }
        await register(name.trim(), email.trim(), password, includeDemoData);
      } else {
        await login(email.trim(), password);
      }
      navigate('/command-centre', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    }
  };

  const handleDemo = async () => {
    setError(null);
    try {
      await launchDemo();
      navigate('/command-centre', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start demo workspace.');
    }
  };

  return (
    <div className="min-h-screen bg-[#050814] text-slate-100 flex flex-col justify-between">
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse 65% 50% at 25% 15%, rgba(6,182,212,0.16), transparent 60%), radial-gradient(ellipse 50% 45% at 80% 80%, rgba(139,92,246,0.14), transparent 60%)',
        }}
      />

      <div className="mx-auto w-full max-w-[1200px] px-5 pt-6 sm:px-8">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Overview
        </Link>
      </div>

      <main className="mx-auto flex w-full max-w-[1060px] flex-1 items-center px-5 py-10 sm:px-8">
        <div className="grid w-full grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
          {/* Left Context Column */}
          <div className="lg:col-span-5 space-y-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/15 text-cyan-300">
                <Shield className="h-5 w-5" />
              </div>
              <span className="font-display text-xl font-bold text-white">CloudShield AI</span>
            </div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              {mode === 'login' ? 'Sign in to Command Centre' : 'Create your FinOps workspace'}
            </h1>
            <p className="text-sm leading-relaxed text-slate-400">
              Your session token is kept strictly in browser memory—never written to localStorage—and
              all accounts, projects, and audit trails persist in PostgreSQL.
            </p>

            <div className="rounded-2xl border border-cyan-500/25 bg-[#091128] p-5 space-y-3">
              <div className="text-xs font-medium uppercase tracking-wider text-cyan-300">
                Instant Evaluation
              </div>
              <p className="text-xs leading-relaxed text-slate-300">
                Explore EcoTrack, Project Alpha (in Protected Mode), Project Beta, and Project Gamma
                with realistic 14-day spend series, forgotten resource alerts, and Gemini analysis.
              </p>
              <button
                type="button"
                onClick={handleDemo}
                disabled={isLoading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-4 py-2.5 text-sm font-semibold text-cyan-100 hover:bg-cyan-500/25 transition-colors disabled:opacity-50"
              >
                <Play className="h-4 w-4 text-cyan-300" />
                {isLoading ? 'Preparing Demo...' : 'Launch Isolated Demo Workspace'}
              </button>
            </div>
          </div>

          {/* Right Form Card */}
          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-white/10 bg-[#0a1026] p-6 sm:p-8 shadow-2xl">
              {/* Mode Switcher */}
              <div className="grid grid-cols-2 rounded-xl border border-white/10 bg-[#060a19] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`rounded-lg py-2 text-sm font-semibold transition-colors ${
                    mode === 'login'
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30'
                      : 'text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`rounded-lg py-2 text-sm font-semibold transition-colors ${
                    mode === 'register'
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30'
                      : 'text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  Create Account
                </button>
              </div>

              {error && (
                <div className="mt-5 rounded-xl border border-red-500/35 bg-red-950/40 px-4 py-3 text-sm text-red-200">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Alex Rivera"
                        className="w-full rounded-xl border border-white/10 bg-[#060a19] py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Work Email
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="engineer@company.com"
                      className="w-full rounded-xl border border-white/10 bg-[#060a19] py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      type="password"
                      required
                      minLength={mode === 'register' ? 8 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter password'}
                      className="w-full rounded-xl border border-white/10 bg-[#060a19] py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
                    />
                  </div>
                </div>

                {mode === 'register' && (
                  <label className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-[#060a19] p-3.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeDemoData}
                      onChange={(e) => setIncludeDemoData(e.target.checked)}
                      className="mt-0.5 rounded border-white/20 bg-transparent text-cyan-500 focus:ring-cyan-500"
                    />
                    <span>
                      Seed isolated, clearly labelled <strong>DEMO DATA</strong> projects so I can
                      explore Budget Guard and Gemini optimisation right away before connecting AWS.
                    </span>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={isLoading}
                  className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500 px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-400 transition-colors disabled:opacity-50"
                >
                  {isLoading
                    ? 'Authenticating...'
                    : mode === 'login'
                      ? 'Sign In to CloudShield AI'
                      : 'Create Account & Enter'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      </main>

      <div className="py-5 text-center text-xs text-slate-500">
        Passwords hashed with bcrypt · Authenticated via in-memory JWT Bearer tokens
      </div>
    </div>
  );
};

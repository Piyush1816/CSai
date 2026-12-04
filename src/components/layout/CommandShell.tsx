import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Cloud,
  FileBarChart2,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  Shield,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

const NAV_ITEMS = [
  { to: '/command-centre', label: 'Command Centre', icon: LayoutDashboard },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/aws', label: 'AWS Integration', icon: Cloud },
  { to: '/blast-radius', label: 'Blast Radius', icon: Network },
  { to: '/reports', label: 'Reports & Alerts', icon: FileBarChart2 },
];

export const CommandShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isDemoSession, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLogout = () => {
    logout();
    navigate('/auth', { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#050814] text-slate-100 flex flex-col">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#070c1e]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-6">
            <Link to="/command-centre" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/15 text-cyan-300">
                <Shield className="h-5 w-5" />
              </div>
              <div className="flex flex-col">
                <span className="font-display text-base font-bold tracking-tight text-white leading-none">
                  CloudShield AI
                </span>
                {isDemoSession && (
                  <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
                    Isolated Demo Workspace
                  </span>
                )}
              </div>
            </Link>

            <nav className="hidden lg:flex items-center gap-1" aria-label="Primary navigation">
              {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${
                      isActive
                        ? 'border border-cyan-400/30 bg-cyan-500/15 text-cyan-100'
                        : 'border border-transparent text-slate-400 hover:bg-white/5 hover:text-white'
                    }`
                  }
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {user && (
              <div className="hidden sm:flex flex-col items-end text-right">
                <span className="text-xs font-semibold text-white">{user.name}</span>
                <span className="text-[11px] text-slate-400">{user.email}</span>
              </div>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#0b1229] px-3 py-2 text-xs font-medium text-slate-300 hover:border-cyan-400/35 hover:text-white transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="inline-flex lg:hidden items-center justify-center rounded-xl border border-white/10 bg-[#0b1229] p-2 text-slate-300 hover:text-white"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav className="border-t border-white/10 bg-[#070c1e] px-4 py-3 lg:hidden space-y-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'border border-cyan-400/30 bg-cyan-500/15 text-cyan-100'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        )}
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {children}
      </main>
    </div>
  );
};

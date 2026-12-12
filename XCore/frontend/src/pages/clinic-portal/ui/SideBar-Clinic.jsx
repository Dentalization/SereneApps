import React, { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import AppIcon from '../../../components/AppIcon';
import { useAuth } from '../../../contexts/AuthContext';

const ClinicSideBar = () => {
  const { user, isEmbedMode, logout } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (!isEmbedMode) return undefined;
    const prev = document.documentElement.style.getPropertyValue('--sidebar-width');
    document.documentElement.style.setProperty('--sidebar-width', '0px');
    return () => {
      if (prev) {
        document.documentElement.style.setProperty('--sidebar-width', prev);
      } else {
        document.documentElement.style.removeProperty('--sidebar-width');
      }
    };
  }, [isEmbedMode]);

  if (isEmbedMode) {
    return null;
  }

  return (
    <aside className="flex h-screen w-full flex-col border-r border-slate-800 bg-slate-950 text-slate-100">
      <div className="flex items-center gap-3 border-b border-slate-800 px-6 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
          <AppIcon name="Building2" size={20} />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold tracking-tight text-white">X-Core Clinic</p>
          <p className="truncate text-xs text-amber-300/80">Read-Only Portal</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-4">
        <Link
          to="/clinic"
          className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition ${
            location.pathname === '/clinic'
              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
              : 'text-slate-300 hover:bg-slate-900 hover:text-white'
          }`}
        >
          <AppIcon name="Cpu" size={18} />
          <span>Clinic Studies</span>
        </Link>
        <Link
          to="/"
          className="flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-slate-300 transition hover:bg-slate-900 hover:text-white"
        >
          <AppIcon name="ArrowLeft" size={18} />
          <span>Dentist Workspace</span>
        </Link>
      </nav>

      <div className="border-t border-slate-800 p-4">
        {user && (
          <div className="mb-3 rounded-xl bg-slate-900/80 px-3 py-2.5 border border-slate-800">
            <p className="truncate text-sm font-semibold text-white">{user.name || user.email}</p>
            <p className="truncate text-xs text-slate-400">{user.email}</p>
          </div>
        )}
        <button
          type="button"
          onClick={logout}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-4 py-2.5 text-sm font-medium text-slate-300 transition hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300"
        >
          <AppIcon name="LogOut" size={16} />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
};

export default ClinicSideBar;

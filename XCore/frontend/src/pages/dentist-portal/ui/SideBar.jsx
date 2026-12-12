import React, { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import AppIcon from '../../../components/AppIcon';
import { useAuth } from '../../../contexts/AuthContext';

const SideBar = () => {
  const { user, memberships, activeClinic, storageQuota, isEmbedMode, logout } = useAuth();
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
  const hasClinicReadOnly = memberships.some((m) =>
    ['clinic_owner', 'clinical_director', 'authorized_clinic_doctor', 'clinic_admin_xcore'].includes(
      m.role,
    ),
  );

  const formatGb = (bytes) => `${((Number(bytes) || 0) / (1024 ** 3)).toFixed(2)} GB`;

  const navItems = [
    { to: '/', label: 'X-Core Workspace', icon: 'Cpu' },
    { to: '/patients', label: 'Patients', icon: 'Users' },
    ...(hasClinicReadOnly ? [{ to: '/clinic', label: 'Clinic Portal (Read-Only)', icon: 'Building2' }] : []),
  ];

  return (
    <aside className="flex h-screen w-full flex-col border-r border-slate-800 bg-slate-950 text-slate-100">
      <div className="flex items-center gap-3 border-b border-slate-800 px-6 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
          <AppIcon name="Cpu" size={20} />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-bold tracking-tight text-white">X-Core Standalone</p>
          <p className="truncate text-xs text-slate-400">Clinical Imaging Workspace</p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-4">
        {navItems.map((item) => {
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition ${
                active
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-white'
              }`}
            >
              <AppIcon name={item.icon} size={18} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-slate-800 p-4 space-y-3">
        {storageQuota && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-300">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-400">Storage Quota</span>
              <span className="font-mono text-cyan-300">{storageQuota.percent}%</span>
            </div>
            <p className="mt-1 font-mono text-[11px] text-slate-400">
              {formatGb(storageQuota.usage)} / {formatGb(storageQuota.limit)}
            </p>
          </div>
        )}
        {user && (
          <div className="rounded-xl bg-slate-900/80 px-3 py-2.5 border border-slate-800">
            <p className="truncate text-sm font-semibold text-white">{user.name || user.email}</p>
            <p className="truncate text-xs text-slate-400">{user.email}</p>
            {activeClinic && (
              <p className="mt-1 truncate text-[11px] font-medium text-cyan-300">
                {activeClinic.clinic_name} ({activeClinic.role})
              </p>
            )}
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

export default SideBar;

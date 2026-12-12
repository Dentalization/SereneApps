import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Icon from '../../../components/AppIcon';
import { useAuth } from '../../../contexts/AuthContext';

const SIDEBAR_WIDTH_TRANSITION = 'width 620ms cubic-bezier(0.16, 1, 0.3, 1)';

const ClinicSideBar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, activeClinic, isEmbedMode, logout } = useAuth();
  const [isCollapsed, setIsCollapsed] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches,
  );

  useEffect(() => {
    if (isEmbedMode) {
      document.documentElement.style.setProperty('--sidebar-width', '0px');
      return undefined;
    }
    const frame = requestAnimationFrame(() => {
      document.documentElement.style.setProperty('--sidebar-width', isCollapsed ? '7rem' : '20rem');
    });
    return () => cancelAnimationFrame(frame);
  }, [isCollapsed, isEmbedMode]);

  if (isEmbedMode) {
    return null;
  }

  const menuItems = [
    {
      path: '/clinic',
      label: 'Clinic X-Core',
      icon: 'Building2',
      description: 'Read-only Clinic Studies',
    },
    {
      path: '/',
      label: 'Dentist Workspace',
      icon: 'Cpu',
      description: 'Switch to Full Workspace',
    },
  ];

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="sticky top-0 h-screen p-4">
      <div
        className={`h-full flex flex-col ${isCollapsed ? 'overflow-visible' : 'overflow-hidden'} rounded-3xl bg-surface-elevated border border-primary shadow-theme-lg theme-transition ${isCollapsed ? 'w-20' : 'w-72'}`}
        style={{
          transition: SIDEBAR_WIDTH_TRANSITION,
          willChange: 'width',
        }}
      >
        <div className={`border-b border-primary theme-transition ${isCollapsed ? 'px-2 py-3' : 'px-6 py-4'}`}>
          <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'justify-between'}`}>
            <div className="flex items-center space-x-3">
              <div className="flex flex-col items-center">
                <div
                  className={`flex items-center justify-center rounded-2xl bg-amber-500/15 text-amber-500 border border-amber-500/30 ${
                    isCollapsed ? 'w-11 h-11' : 'w-12 h-12'
                  }`}
                >
                  <Icon name="Building2" size={isCollapsed ? 22 : 24} />
                </div>
                {isCollapsed && (
                  <button
                    type="button"
                    onClick={() => setIsCollapsed(false)}
                    className="mt-2 p-1 rounded text-muted hover:bg-accent hover:bg-opacity-15"
                    title="Expand sidebar"
                  >
                    <Icon name="ChevronRight" size={16} />
                  </button>
                )}
              </div>
              {!isCollapsed && (
                <div>
                  <h1 className="text-lg font-semibold text-primary">X-Core Clinic</h1>
                  <p className="text-xs text-secondary">Read-Only Portal</p>
                </div>
              )}
            </div>

            {!isCollapsed && (
              <button
                type="button"
                onClick={() => setIsCollapsed(true)}
                className="p-2 rounded-lg text-muted hover:bg-accent hover:bg-opacity-15 ml-1"
                title="Collapse sidebar"
              >
                <Icon name="ChevronLeft" size={18} />
              </button>
            )}
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 overflow-y-auto bg-surface-elevated">
          <div className={isCollapsed ? 'space-y-2' : 'space-y-1'}>
            {menuItems.map((item) => {
              const active = location.pathname === item.path;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className={`w-full flex items-center rounded-lg transition-colors ${
                    isCollapsed ? 'justify-center p-3' : 'px-3 py-2.5 space-x-3'
                  } ${
                    active
                      ? 'bg-accent text-white'
                      : 'text-muted hover:bg-accent hover:bg-opacity-15 hover:text-primary'
                  }`}
                  title={isCollapsed ? item.label : undefined}
                >
                  <div className="w-5 h-5 flex items-center justify-center">
                    <Icon name={item.icon} size={20} />
                  </div>
                  {!isCollapsed && (
                    <div className="flex-1 text-left">
                      <div className="font-medium text-sm">{item.label}</div>
                      <div className="text-xs opacity-70">{item.description}</div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        <div className="border-t border-primary p-4 space-y-3 bg-surface-elevated">
          {!isCollapsed && user && (
            <div className="rounded-lg border border-primary bg-surface px-3 py-2">
              <p className="truncate text-sm font-medium text-primary">{user.name || user.email}</p>
              <p className="truncate text-xs text-secondary">
                {activeClinic?.clinic_name || 'Clinic Scope'}
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className={`w-full flex items-center rounded-lg text-red-500 hover:bg-red-500 hover:bg-opacity-15 ${
              isCollapsed ? 'justify-center p-2.5' : 'px-3 py-2.5 space-x-3'
            }`}
            title={isCollapsed ? 'Sign Out' : undefined}
          >
            <Icon name="LogOut" size={18} />
            {!isCollapsed && <span className="text-sm font-medium">Sign Out</span>}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ClinicSideBar;

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { clearTokens, getAccessToken, setTokens } from '../utils/auth/tokenStorage';
import { API_BASE_URL } from '../config/api';

const AuthContext = createContext(null);

function normalizeUserPayload(data) {
  if (!data?.user) return null;
  const memberships = data.memberships || [];
  return {
    ...data.user,
    name: data.user.full_name || data.user.name || data.user.email,
    roles: [...new Set([...(data.user.roles || []), ...memberships.map((m) => m.role)])],
    memberships,
  };
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [memberships, setMemberships] = useState([]);
  const [activeClinicId, setActiveClinicId] = useState(null);
  const [storageQuota, setStorageQuota] = useState(null);
  const [loading, setLoading] = useState(true);

  const applySessionPayload = useCallback((data) => {
    const normalized = normalizeUserPayload(data);
    const list = data?.memberships || [];
    setUser(normalized);
    setMemberships(list);
    setActiveClinicId((prev) => prev || list[0]?.clinic_id || null);
    setStorageQuota(data?.storageQuota || data?.storage_quota || null);
    return normalized;
  }, []);

  const refreshProfile = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setUser(null);
      setMemberships([]);
      setActiveClinicId(null);
      setStorageQuota(null);
      setLoading(false);
      return null;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        clearTokens();
        setUser(null);
        setMemberships([]);
        setActiveClinicId(null);
        setStorageQuota(null);
        return null;
      }
      const data = await response.json();
      return applySessionPayload(data);
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, [applySessionPayload]);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const login = useCallback(
    async ({ email, password }) => {
      const response = await fetch(`${API_BASE_URL}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Email atau password tidak valid.');
      }
      const accessToken = data.accessToken || data.token;
      setTokens({ accessToken });
      return applySessionPayload(data);
    },
    [applySessionPayload],
  );

  const register = useCallback(
    async (payload) => {
      const response = await fetch(`${API_BASE_URL}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Registrasi gagal.');
      }
      const accessToken = data.accessToken || data.token;
      setTokens({ accessToken });
      return applySessionPayload(data);
    },
    [applySessionPayload],
  );

  const logout = useCallback(() => {
    clearTokens();
    setUser(null);
    setMemberships([]);
    setActiveClinicId(null);
    setStorageQuota(null);
  }, []);

  const activeClinic = useMemo(
    () => memberships.find((m) => m.clinic_id === activeClinicId) || memberships[0] || null,
    [memberships, activeClinicId],
  );

  const value = useMemo(
    () => ({
      user,
      memberships,
      activeClinic,
      setActiveClinicId,
      storageQuota,
      loading,
      isAuthenticated: Boolean(user),
      refreshProfile,
      login,
      register,
      logout,
    }),
    [user, memberships, activeClinic, storageQuota, loading, refreshProfile, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
};

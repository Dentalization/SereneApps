import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { clearTokens, getAccessToken, setTokens } from '../utils/auth/tokenStorage';
import { API_BASE_URL } from '../config/api';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [memberships, setMemberships] = useState([]);
  const [storageQuota, setStorageQuota] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setUser(null);
      setMemberships([]);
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
        setStorageQuota(null);
        return null;
      }
      const data = await response.json();
      const loadedUser = data.user
        ? {
            ...data.user,
            name: data.user.full_name || data.user.name || data.user.email,
            roles: (data.memberships || []).map((m) => m.role),
            memberships: data.memberships || [],
          }
        : null;
      setUser(loadedUser);
      setMemberships(data.memberships || []);
      setStorageQuota(data.storage_quota || null);
      return loadedUser;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshProfile();
  }, [refreshProfile]);

  const loginWithToken = useCallback(
    async (accessToken) => {
      setTokens({ accessToken });
      return refreshProfile();
    },
    [refreshProfile],
  );

  const logout = useCallback(() => {
    clearTokens();
    setUser(null);
    setMemberships([]);
    setStorageQuota(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      memberships,
      storageQuota,
      loading,
      isAuthenticated: Boolean(user),
      refreshProfile,
      loginWithToken,
      logout,
    }),
    [user, memberships, storageQuota, loading, refreshProfile, loginWithToken, logout],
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

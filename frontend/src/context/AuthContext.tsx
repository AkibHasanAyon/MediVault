import React, { createContext, useContext, useState, useEffect } from 'react';
import { UserProfile, RegisterPayload, AuthTokens, authApi } from '../api/auth';

interface AuthContextType {
  user: UserProfile | null;
  role: 'PATIENT' | 'DOCTOR' | 'ASSISTANT' | 'ADMIN' | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  /** Resolves with the sign-in reply (e.g. whether it cancelled an account deletion). */
  loginWithOtp: (identifier: string, otp: string) => Promise<AuthTokens>;
  register: (payload: RegisterPayload) => Promise<void>;
  logout: () => Promise<void>;
  /** Forget this device's session without calling the server (its tokens were already revoked). */
  endSession: () => void;
  /** Replace the cached profile (e.g. after accepting the terms). */
  updateUser: (profile: UserProfile) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // A cached profile only counts when there is also a token; the profile is re-fetched on load.
  const [user, setUser] = useState<UserProfile | null>(() => {
    const saved = localStorage.getItem('user');
    if (!saved || !localStorage.getItem('access_token')) return null;
    try {
      return JSON.parse(saved);
    } catch {
      return null;
    }
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    const initAuth = async () => {
      const token = localStorage.getItem('access_token');
      if (token) {
        try {
          const profile = await authApi.getProfile();
          setUser(profile);
          localStorage.setItem('user', JSON.stringify(profile));
        } catch {
          localStorage.removeItem('access_token');
          localStorage.removeItem('refresh_token');
          localStorage.removeItem('user');
          setUser(null);
        }
      } else {
        localStorage.removeItem('user');
        setUser(null);
      }
      setIsLoading(false);
    };

    initAuth();
  }, []);

  const loginWithOtp = async (identifier: string, otp: string) => {
    setIsLoading(true);
    try {
      const tokens = await authApi.verifyOtp(identifier, otp);
      if (tokens.access) {
        localStorage.setItem('access_token', tokens.access);
      }
      if (tokens.refresh) {
        localStorage.setItem('refresh_token', tokens.refresh);
      }
      if (tokens.user) {
        localStorage.setItem('user', JSON.stringify(tokens.user));
        setUser(tokens.user);
      }
      return tokens;
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (payload: RegisterPayload) => {
    setIsLoading(true);
    try {
      await authApi.register(payload);
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    setIsLoading(true);
    try {
      await authApi.logout();
    } finally {
      setUser(null);
      setIsLoading(false);
    }
  };

  const endSession = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('user');
    setUser(null);
  };

  const updateUser = (profile: UserProfile) => {
    localStorage.setItem('user', JSON.stringify(profile));
    setUser(profile);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user ? user.role : null,
        isAuthenticated: !!user,
        isLoading,
        loginWithOtp,
        register,
        logout,
        endSession,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

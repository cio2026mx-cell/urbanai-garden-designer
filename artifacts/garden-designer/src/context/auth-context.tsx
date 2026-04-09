import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import {
  fetchMe,
  login  as apiLogin,
  logout as apiLogout,
  clearAuth,
  getCachedUser,
} from "@/services/auth";
import type { AuthUser } from "@/services/auth";
import { setCRMUser, clearCRMUser } from "@/services/crm-db";

interface AuthContextValue {
  user:    AuthUser | null;
  loading: boolean;
  isAdmin: boolean;
  login:   (username: string, password: string) => Promise<void>;
  logout:  () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Inicializamos con el caché local para evitar parpadeo
  const [user,    setUser]    = useState<AuthUser | null>(getCachedUser);
  const [loading, setLoading] = useState(true);

  // Inicializar CRM con el userId del caché local (si existe) para evitar
  // el error "CRM no inicializado" durante la hidratación inicial del componente
  useEffect(() => {
    const cached = getCachedUser();
    if (cached) setCRMUser(cached.id);
  }, []);

  // Validar sesión contra el servidor al montar
  useEffect(() => {
    fetchMe()
      .then(u => {
        if (u) setCRMUser(u.id);
        setUser(u);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const u = await apiLogin(username, password);
    setCRMUser(u.id);
    setUser(u);
  }, []);

  const logout = useCallback(async () => {
    await apiLogout();
    clearCRMUser();
    clearAuth();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{
      user,
      loading,
      isAdmin: user?.role === "admin",
      login,
      logout,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}

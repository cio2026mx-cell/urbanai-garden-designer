import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Leaf, LogIn, Shield } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import AdminPanel from "@/components/admin-panel";

export default function LoginScreen() {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error,    setError]    = useState("");
  const [loading,  setLoading]  = useState(false);

  // Panel de administrador (módulo independiente)
  const [showAdmin, setShowAdmin] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(username, password);
    } catch (err: any) {
      setError(err?.message ?? "Credenciales incorrectas");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-stone-50 px-4 gap-4">
        {/* ── Tarjeta de login ── */}
        <div className="w-full max-w-sm">
          <form onSubmit={handleSubmit} className="bg-white rounded-2xl shadow-lg border border-border p-8 space-y-6">
            <div className="flex flex-col items-center gap-3">
              <div className="w-16 h-16 bg-primary rounded-2xl flex items-center justify-center shadow-md">
                <Leaf className="w-8 h-8 text-white" />
              </div>
              <h1 className="text-2xl font-bold text-foreground">Urban AI</h1>
              <p className="text-sm text-muted-foreground">Ingresa tus credenciales para continuar</p>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Usuario</label>
                <Input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Usuario"
                  autoComplete="username"
                  autoFocus
                  className="h-12 rounded-xl"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">Contraseña</label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Contraseña"
                  autoComplete="current-password"
                  className="h-12 rounded-xl"
                />
              </div>
            </div>

            {error && (
              <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-center font-medium">
                {error}
              </div>
            )}

            <Button
              type="submit"
              disabled={!username || !password || loading}
              className="w-full h-12 rounded-xl text-base font-semibold gap-2"
            >
              <LogIn className="w-5 h-5" />
              {loading ? "Verificando..." : "Entrar"}
            </Button>
          </form>
        </div>

        {/* ── Botón ADMINISTRADOR (módulo independiente) ── */}
        <div className="w-full max-w-sm">
          <button
            onClick={() => setShowAdmin(true)}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-stone-300 bg-white/70 text-stone-500 hover:text-stone-700 hover:border-stone-400 hover:bg-white text-xs font-semibold uppercase tracking-widest transition-all shadow-sm"
          >
            <Shield className="w-3.5 h-3.5" />
            Administrador
          </button>
        </div>
      </div>

      {/* ── Panel admin — módulo completamente independiente ── */}
      {showAdmin && (
        <AdminPanel onClose={() => setShowAdmin(false)} />
      )}
    </>
  );
}

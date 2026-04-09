import { useState, useEffect } from "react";
import { useAuth } from "@/context/auth-context";
import { authHeaders } from "@/services/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useLocation } from "wouter";
import {
  UserPlus,
  Trash2,
  Shield,
  User,
  Loader2,
  ArrowLeft,
} from "lucide-react";

interface UserRow {
  id:        number;
  username:  string;
  role:      "admin" | "user";
  createdAt: string;
}

export default function AdminPage() {
  const { isAdmin } = useAuth();
  const [, navigate] = useLocation();
  const { toast } = useToast();

  const [users,   setUsers]   = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [newUser, setNewUser] = useState({ username: "", password: "" });
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!isAdmin) { navigate("/"); return; }
    loadUsers();
  }, [isAdmin]);

  async function loadUsers() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users", { headers: authHeaders() });
      if (!res.ok) throw new Error();
      setUsers(await res.json());
    } catch {
      toast({ title: "Error", description: "No se pudieron cargar los usuarios", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  async function createUser(e: React.FormEvent) {
    e.preventDefault();
    if (!newUser.username || !newUser.password) return;
    setCreating(true);
    try {
      const res = await fetch("/api/admin/users", {
        method:  "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body:    JSON.stringify({ ...newUser, role: "user" }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Error");
      toast({ title: "Usuario creado", description: `@${newUser.username} creado correctamente` });
      setNewUser({ username: "", password: "" });
      loadUsers();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setCreating(false);
    }
  }

  async function deleteUser(id: number, username: string) {
    if (!confirm(`¿Eliminar al usuario @${username}? Esta acción no se puede deshacer.`)) return;
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method:  "DELETE",
        headers: authHeaders(),
      });
      if (!res.ok && res.status !== 204) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Error");
      }
      toast({ title: "Usuario eliminado", description: `@${username} eliminado` });
      loadUsers();
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  }

  if (!isAdmin) return null;

  return (
    <div className="min-h-[100dvh] bg-stone-50 p-4 md:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate("/")}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-foreground">Panel de Administración</h1>
            <p className="text-sm text-muted-foreground">Gestión de usuarios Urban AI</p>
          </div>
        </div>

        {/* Create user form */}
        <div className="bg-white border border-border rounded-2xl shadow-sm p-6">
          <h2 className="text-base font-semibold mb-4 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-primary" />
            Crear nuevo usuario
          </h2>
          <form onSubmit={createUser} className="flex flex-col sm:flex-row gap-3">
            <Input
              placeholder="Usuario"
              value={newUser.username}
              onChange={(e) => setNewUser(u => ({ ...u, username: e.target.value }))}
              className="rounded-xl h-10"
              required
            />
            <Input
              type="password"
              placeholder="Contraseña"
              value={newUser.password}
              onChange={(e) => setNewUser(u => ({ ...u, password: e.target.value }))}
              className="rounded-xl h-10"
              required
            />
            <Button
              type="submit"
              disabled={creating || !newUser.username || !newUser.password}
              className="h-10 rounded-xl px-5 shrink-0"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : "Crear"}
            </Button>
          </form>
        </div>

        {/* Users list */}
        <div className="bg-white border border-border rounded-2xl shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-border">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Shield className="w-4 h-4 text-primary" />
              Usuarios registrados
              {!loading && (
                <span className="ml-auto text-xs font-normal text-muted-foreground">
                  {users.length} total
                </span>
              )}
            </h2>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : users.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-10">No hay usuarios</p>
          ) : (
            <ul className="divide-y divide-border">
              {users.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-6 py-4">
                  <div className="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center shrink-0">
                    {u.role === "admin"
                      ? <Shield className="w-4 h-4 text-primary" />
                      : <User   className="w-4 h-4 text-muted-foreground" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{u.username}</p>
                    <p className="text-xs text-muted-foreground">
                      {u.role === "admin" ? "Administrador" : "Usuario"} · creado {new Date(u.createdAt).toLocaleDateString("es-MX")}
                    </p>
                  </div>
                  {u.role !== "admin" && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-destructive shrink-0"
                      onClick={() => deleteUser(u.id, u.username)}
                      title={`Eliminar @${u.username}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

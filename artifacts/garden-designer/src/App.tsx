import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { AppProvider } from "@/context/app-context";
import { AuthProvider, useAuth } from "@/context/auth-context";
import ClientFormPage from "@/pages/client-form";
import ClientesPage from "@/pages/clientes";
import DesignPage from "@/pages/design";
import Inventario from "@/pages/inventario";
import PresentacionPage from "@/pages/presentacion";
import LoginScreen from "@/components/login-screen";
import CadDesignerPage from "@/pages/cad-designer";
import BrushPage from "@/pages/brush";
import AdminPage from "@/pages/admin";
import { OfflineBanner } from "@/components/offline-banner";
import { Shield } from "lucide-react";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 3,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 10000),
      staleTime: 60 * 1000,
      refetchOnWindowFocus: true,
    },
  },
});

function Router() {
  return (
    <Switch>
      <Route path="/"            component={ClientFormPage} />
      <Route path="/clientes"    component={ClientesPage} />
      <Route path="/design"      component={DesignPage} />
      <Route path="/inventario"  component={Inventario} />
      <Route path="/presentacion" component={PresentacionPage} />
      <Route path="/cad"         component={CadDesignerPage} />
      <Route path="/brush"       component={BrushPage} />
      <Route path="/admin"       component={AdminPage} />
      <Route component={NotFound} />
    </Switch>
  );
}

function LogoutButton() {
  const { user, logout, isAdmin } = useAuth();

  const handleLogout = async () => {
    await logout();
  };

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2">
      {isAdmin && (
        <a
          href="/admin"
          className="bg-card border border-border text-primary hover:bg-stone-50 px-3 py-1.5 rounded-lg text-xs font-medium shadow-sm transition-colors flex items-center gap-1.5"
        >
          <Shield className="w-3.5 h-3.5" />
          Admin
        </a>
      )}
      <button
        onClick={handleLogout}
        className="bg-card border border-border text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-lg text-xs font-medium shadow-sm transition-colors"
        title={user ? `@${user.username}` : ""}
      >
        {user ? `@${user.username} · Salir` : "Salir"}
      </button>
    </div>
  );
}

function AppShell() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-stone-50">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        {/* key={user.id} garantiza remount completo del estado de la app al cambiar usuario */}
        <AppProvider key={user.id}>
          <OfflineBanner />
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Router />
          </WouterRouter>
          <Toaster />
          <LogoutButton />
        </AppProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}

export default App;

import React from "react";
import { useLocation } from "wouter";
import { useAppContext } from "@/context/app-context";
import { Button } from "@/components/ui/button";
import { ChevronLeft, Save, Loader2, CheckCircle2, Package, Leaf } from "lucide-react";
import { useCreateProject, useUpdateProject } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { useDeviceType } from "@/hooks/use-device";
import DesignCanvas from "@/components/design-canvas";

export default function PresentacionPage() {
  const {
    clientInfo,
    gardenImage,
    designItems,
    totalEstimate,
    projectId,
    setProjectId,
    pricePerM2,
    grassAreaM2,
    grassCost,
  } = useAppContext();

  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const deviceType = useDeviceType();

  const createProject = useCreateProject();
  const updateProject = useUpdateProject();

  if (!clientInfo) {
    setLocation("/");
    return null;
  }

  const handleConfirm = () => {
    const data = {
      clientName: clientInfo.name,
      clientPhone: clientInfo.phone,
      clientAddress: clientInfo.address,
      gardenImageData: gardenImage || null,
      designData: JSON.stringify(designItems),
      totalEstimate,
    };

    if (projectId) {
      updateProject.mutate({ id: projectId, data }, {
        onSuccess: () => {
          toast({
            title: "¡Proyecto confirmado!",
            description: "El diseño se ha guardado correctamente.",
            action: <CheckCircle2 className="w-5 h-5 text-green-500" />,
          });
        },
        onError: () => {
          toast({ title: "Error", description: "No se pudo confirmar el proyecto.", variant: "destructive" });
        },
      });
    } else {
      createProject.mutate({ data }, {
        onSuccess: (res) => {
          setProjectId(res.id);
          toast({
            title: "¡Proyecto confirmado!",
            description: "El diseño se ha guardado correctamente.",
            action: <CheckCircle2 className="w-5 h-5 text-green-500" />,
          });
        },
        onError: () => {
          toast({ title: "Error", description: "No se pudo confirmar el proyecto.", variant: "destructive" });
        },
      });
    }
  };

  const isPending = createProject.isPending || updateProject.isPending;
  const showInventorySide = deviceType === "desktop";

  return (
    /*
     * CRITICAL: This layout must be IDENTICAL to design.tsx so that DesignCanvas's
     * containerRef has the EXACT same pixel dimensions in both views.
     * Item x/y percentages are relative to containerRef — any difference = visual offset.
     *
     * Layout mirror:
     *   design.tsx:      h-14 header  →  flex-1 { [sidebar] + main { [info-bar] + DesignCanvas } }
     *   presentacion.tsx: h-14 header  →  flex-1 {           + main { [info-bar] + DesignCanvas readOnly } }
     */
    <div className="flex flex-col h-[100dvh] w-full overflow-hidden relative">

      {/*
       * ── Header (h-14 md:h-16) — same height as design.tsx header ─────────
       * Contains presentation controls; styled dark to signal "view mode".
       */}
      <header className="h-14 md:h-16 shrink-0 z-50 flex items-center justify-between px-4 md:px-6 bg-black/80 backdrop-blur border-b border-white/10">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setLocation("/design")}
            className="text-white hover:bg-white/10 rounded-full"
          >
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center">
            <Leaf className="w-5 h-5 text-primary-foreground" />
          </div>
          <div className="hidden sm:flex flex-col">
            <span className="font-semibold text-sm text-white leading-tight">{clientInfo.name}</span>
            <span className="text-xs text-white/50 truncate max-w-[200px]">{clientInfo.address}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setLocation("/design")}
            className="h-9 rounded-xl text-xs border-white/20 text-white bg-white/10 hover:bg-white/20 hidden sm:flex"
          >
            Editar Diseño
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={isPending}
            className="h-9 rounded-xl text-xs shadow-lg shadow-primary/20"
          >
            {isPending
              ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
              : <Save className="w-4 h-4 mr-1.5" />}
            Confirmar
          </Button>
        </div>
      </header>

      {/*
       * ── Main body — mirrors design.tsx flex structure exactly ─────────────
       * No sidebar (same as mobile in design.tsx → same containerRef width).
       */}
      <div className="flex flex-1 overflow-hidden relative">
        <main className="flex-1 relative flex flex-col min-w-0 bg-black">

          {/*
           * ── Mobile info-bar spacer (invisible) ───────────────────────────
           * design.tsx renders a `px-3 py-1.5` info-bar on non-desktop.
           * We render it invisible here so DesignCanvas gets the same height.
           */}
          {!showInventorySide && (
            <div
              className="shrink-0 flex items-center px-3 py-1.5 border-b border-transparent"
              style={{ visibility: "hidden" }}
              aria-hidden
            >
              <span className="text-xs">&nbsp;</span>
            </div>
          )}

          {/*
           * ── DesignCanvas in readOnly mode ─────────────────────────────────
           * Uses the SAME containerRef → SAME pixel dimensions → SAME %→px mapping.
           * Toolbar is invisible (not hidden) to preserve its height contribution.
           */}
          <DesignCanvas readOnly />
        </main>
      </div>

      {/*
       * ── Floating budget panel ─────────────────────────────────────────────
       * Absolute overlay — does NOT affect the flex layout / canvas dimensions.
       */}
      <div className="absolute bottom-6 left-4 right-4 md:left-auto md:right-6 md:w-[420px] bg-card/95 backdrop-blur-xl border border-white/10 rounded-3xl shadow-2xl p-5 z-50 text-card-foreground">
        <div className="mb-4">
          <h2 className="text-xl font-bold tracking-tight mb-0.5 truncate">{clientInfo.name}</h2>
          <p className="text-xs text-muted-foreground truncate">{clientInfo.address}</p>
        </div>

        <div className="bg-background/50 rounded-2xl p-3 mb-4 max-h-[160px] overflow-y-auto">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5" /> Desglose del presupuesto
          </h3>
          {designItems.length === 0 && grassAreaM2 === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-2">Sin elementos</p>
          ) : (
            <ul className="space-y-1.5">
              {designItems.map((item, idx) => (
                <li key={idx} className="flex justify-between items-center text-sm">
                  <span className="truncate pr-3 font-medium">
                    {item.name}
                    {item.quantity != null && item.unitPrice != null && (
                      <span className="text-xs text-muted-foreground font-normal ml-1">
                        ({item.quantity} × ${item.unitPrice.toLocaleString()})
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-primary font-semibold">${item.price.toLocaleString()}</span>
                </li>
              ))}
              {grassAreaM2 > 0 && (
                <li className="flex justify-between items-center text-sm border-t border-border/40 pt-1.5 mt-1">
                  <span className="font-medium text-emerald-700">
                    Pasto ({grassAreaM2.toFixed(1)} m² × ${pricePerM2.toLocaleString()}/m²)
                  </span>
                  <span className="shrink-0 text-emerald-700 font-semibold">${grassCost.toLocaleString()}</span>
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="flex items-end justify-between mb-4">
          <div>
            <span className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Total Estimado</span>
            <div className="text-3xl font-bold text-primary tracking-tight">
              ${(totalEstimate + grassCost).toLocaleString()}
            </div>
          </div>
          {grassAreaM2 > 0 && (
            <div className="text-right">
              <span className="text-xs text-muted-foreground block">Incl. pasto IA</span>
              <span className="text-sm text-emerald-700 font-semibold">{grassAreaM2.toFixed(1)} m²</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:hidden">
          <Button
            variant="outline"
            onClick={() => setLocation("/design")}
            className="h-12 rounded-xl text-sm bg-background/50 border-border"
          >
            Editar
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={isPending}
            className="h-12 rounded-xl text-sm shadow-lg shadow-primary/20"
          >
            {isPending ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Save className="w-4 h-4 mr-1.5" />}
            Confirmar
          </Button>
        </div>
      </div>
    </div>
  );
}

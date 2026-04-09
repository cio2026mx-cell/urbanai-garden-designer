import React, { useState, useEffect } from 'react';
import { useListInventoryItems } from '@workspace/api-client-react';
import { useAppContext } from '@/context/app-context';
import { Input } from '@/components/ui/input';
import { Search, Plus, Loader2, RefreshCw, WifiOff } from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Link } from 'wouter';

const LS_CACHE_KEY = "urbanai_inventory_cache";

function loadCachedInventory(): any[] {
  try {
    const raw = localStorage.getItem(LS_CACHE_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export default function InventoryPanel() {
  const { data: items, isLoading, isError, refetch, isFetching } = useListInventoryItems();
  const [search, setSearch] = useState('');
  const { addDesignItem } = useAppContext();
  const [cachedItems, setCachedItems] = useState<any[]>([]);

  useEffect(() => {
    setCachedItems(loadCachedInventory());
  }, []);

  useEffect(() => {
    if (items && items.length >= 0) {
      try {
        localStorage.setItem(LS_CACHE_KEY, JSON.stringify(items));
      } catch { /* quota */ }
    }
  }, [items]);

  const displayItems = items ?? cachedItems;
  const isCached = !items && cachedItems.length > 0;

  const filteredItems = displayItems.filter((item: any) =>
    item.name.toLowerCase().includes(search.toLowerCase())
  );

  const handleDragStart = (e: React.DragEvent, item: any) => {
    e.dataTransfer.setData('application/json', JSON.stringify({
      inventoryItemId: item.id,
      name: item.name,
      imageData: item.imageData,
      price: item.price || 0,
    }));
  };

  const handleTap = (item: any) => {
    addDesignItem({
      inventoryItemId: item.id,
      name: item.name,
      imageData: item.imageData || null,
      price: item.price || 0,
      x: 45 + Math.random() * 10,
      y: 45 + Math.random() * 10,
      scale: 1,
      rotation: 0
    });
  };

  const renderList = (categoryFilter?: string[]) => {
    const list = categoryFilter
      ? filteredItems.filter((i: any) => categoryFilter.includes(i.category))
      : filteredItems;

    if (list.length === 0) return (
      <div className="p-8 text-center text-muted-foreground text-sm">
        No se encontraron artículos
      </div>
    );

    return (
      <div className="grid grid-cols-2 gap-3 p-4">
        {list.map((item: any) => (
          <div
            key={item.id}
            draggable
            onDragStart={(e) => handleDragStart(e, item)}
            onClick={() => handleTap(item)}
            className="bg-card border border-border rounded-2xl p-3 flex flex-col items-center text-center cursor-pointer hover:border-primary/50 transition-colors shadow-sm active:scale-95"
          >
            {item.imageData ? (
              <img src={item.imageData} alt={item.name} className="w-14 h-14 object-cover rounded-full mb-3 shadow-inner bg-muted" />
            ) : (
              <div className="w-14 h-14 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xl font-bold mb-3 shadow-inner">
                {item.name.charAt(0).toUpperCase()}
              </div>
            )}
            <span className="text-xs font-semibold text-foreground line-clamp-2 leading-tight mb-1">{item.name}</span>
            <span className="text-[10px] text-muted-foreground mb-1">{item.itemType || 'Artículo'}</span>
            <span className="text-xs font-bold text-primary mt-auto">${(item.price || 0).toLocaleString()}</span>
          </div>
        ))}
      </div>
    );
  };

  const showLoading = isLoading && cachedItems.length === 0;

  return (
    <div className="w-full md:w-[320px] lg:w-[380px] flex flex-col bg-background/50 backdrop-blur border-r border-border h-full">
      <div className="p-4 border-b border-border bg-card/80 shrink-0 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-lg">Catálogo</h2>
          <Link href="/inventario" className="text-xs font-medium text-primary hover:underline flex items-center">
            Gestionar <Plus className="w-3 h-3 ml-1" />
          </Link>
        </div>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar plantas, materiales..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9 h-10 bg-background rounded-xl border-border"
          />
        </div>

        {isError && (
          <div className="flex items-center justify-between gap-2 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
            <div className="flex items-center gap-1.5 text-[11px] text-amber-700 font-medium">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              {isCached ? "Datos guardados localmente" : "Error al conectar"}
            </div>
            <button
              onClick={() => refetch()}
              disabled={isFetching}
              className="text-[11px] text-amber-700 hover:text-amber-900 flex items-center gap-1 font-medium"
            >
              {isFetching ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
              Reintentar
            </button>
          </div>
        )}
      </div>

      <Tabs defaultValue="todos" className="flex-1 flex flex-col overflow-hidden">
        <TabsList className="w-full justify-start rounded-none border-b border-border h-12 bg-transparent px-4 shrink-0 overflow-x-auto hide-scrollbar">
          <TabsTrigger value="todos" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-4">Todos</TabsTrigger>
          <TabsTrigger value="plantas" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-4">Plantas</TabsTrigger>
          <TabsTrigger value="materiales" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-4">Materiales</TabsTrigger>
        </TabsList>
        <ScrollArea className="flex-1">
          {showLoading ? (
            <div className="p-8 text-center text-muted-foreground text-sm flex flex-col items-center gap-2">
              <Loader2 className="w-6 h-6 animate-spin" />
              Cargando catálogo...
            </div>
          ) : (
            <>
              <TabsContent value="todos" className="m-0 border-none outline-none">{renderList()}</TabsContent>
              <TabsContent value="plantas" className="m-0 border-none outline-none">{renderList(['plant'])}</TabsContent>
              <TabsContent value="materiales" className="m-0 border-none outline-none">{renderList(['material', 'other'])}</TabsContent>
            </>
          )}
        </ScrollArea>
      </Tabs>
    </div>
  );
}

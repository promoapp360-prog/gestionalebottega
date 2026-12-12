import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Bell, CheckCheck } from "lucide-react";
import { api } from "@/lib/api";
import { dataOra } from "@shared/formati";
import { cx, PulsanteIcona } from "./ui";

interface Notifica { id: number; testo: string; link: string | null; letta: boolean; creatoIl: string; tipo: string }

export function Campanella() {
  const [aperta, setAperta] = useState(false);
  const [, vai] = useLocation();
  const qc = useQueryClient();
  const ref = useRef<HTMLDivElement>(null);
  const q = useQuery<{ voci: Notifica[]; nonLette: number }>({
    queryKey: ["notifiche"],
    queryFn: () => api.get("/api/notifiche"),
    refetchInterval: 5 * 60_000,
    staleTime: 60_000,
  });
  useEffect(() => {
    if (!aperta) return;
    const f = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setAperta(false);
    document.addEventListener("mousedown", f);
    return () => document.removeEventListener("mousedown", f);
  }, [aperta]);

  const apri = async (n: Notifica) => {
    setAperta(false);
    if (!n.letta) await api.post(`/api/notifiche/${n.id}/letta`).catch(() => {});
    qc.invalidateQueries({ queryKey: ["notifiche"] });
    if (n.link) vai(n.link);
  };
  const n = q.data?.nonLette ?? 0;

  return (
    <div className="relative" ref={ref}>
      <PulsanteIcona etichetta={n ? `Notifiche: ${n} da leggere` : "Notifiche"} onClick={() => setAperta(!aperta)} className="relative">
        <Bell className="h-5 w-5" />
        {n > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{n > 99 ? "99+" : n}</span>}
      </PulsanteIcona>
      {aperta && (
        <div className="fixed inset-x-2 top-14 z-50 max-h-[70vh] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-96 lg:left-0 lg:right-auto dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2 dark:border-slate-800">
            <p className="text-sm font-semibold">Notifiche</p>
            {n > 0 && (
              <button className="flex items-center gap-1 text-xs text-brand-600" onClick={async () => { await api.post("/api/notifiche/tutte-lette"); qc.invalidateQueries({ queryKey: ["notifiche"] }); }}>
                <CheckCheck className="h-4 w-4" /> Segna tutte come lette
              </button>
            )}
          </div>
          <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {q.data?.voci.length === 0 && <li className="p-6 text-center text-sm text-slate-500">Nessuna notifica. Tutto in ordine.</li>}
            {q.data?.voci.map((v) => (
              <li key={v.id}>
                <button onClick={() => apri(v)} className={cx("block w-full px-4 py-3 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800", !v.letta && "bg-brand-50/60 dark:bg-brand-900/20")}>
                  <p className={cx(!v.letta && "font-medium")}>{v.testo}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{dataOra(v.creatoIl)}</p>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// Lavagna a colonne con trascinamento (mouse, dito e tastiera).
// Sul telefono ogni scheda ha anche il menu "Sposta in…" per non dover trascinare.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, closestCorners, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { cx } from "./ui";

export interface ColonnaKanban { id: string; titolo: string; colore?: string }
export interface ElementoKanban { id: number; colonna: string }

type Mappa = Record<string, number[]>;

function Scheda({ id, children, colonne, colonna, onSpostaIn }: { id: number; children: ReactNode; colonne: ColonnaKanban[]; colonna: string; onSpostaIn: (c: string) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cx("group relative rounded-lg border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900", isDragging && "opacity-40")}
    >
      <div className="flex">
        <button
          type="button"
          className="flex w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-l-lg text-slate-300 hover:bg-slate-50 hover:text-slate-500 active:cursor-grabbing dark:hover:bg-slate-800"
          aria-label="Trascina per spostare"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1 py-2 pr-2">{children}</div>
      </div>
      <select
        aria-label="Sposta in"
        className="absolute right-1 top-1 h-7 w-7 cursor-pointer appearance-none rounded bg-transparent text-transparent opacity-60 md:hidden"
        value={colonna}
        onChange={(e) => onSpostaIn(e.target.value)}
        style={{ backgroundImage: "radial-gradient(circle, #94a3b8 1.5px, transparent 2px)", backgroundSize: "6px 6px", backgroundPosition: "center", backgroundRepeat: "repeat-x" }}
      >
        {colonne.map((c) => <option key={c.id} value={c.id} className="text-slate-900">Sposta in: {c.titolo}</option>)}
      </select>
    </div>
  );
}

function Colonna({ c, ids, children, conteggio, piede }: { c: ColonnaKanban; ids: number[]; children: ReactNode; conteggio: number; piede?: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${c.id}` });
  return (
    <div className="flex w-[85vw] max-w-[320px] shrink-0 snap-start flex-col rounded-xl bg-slate-100 sm:w-72 dark:bg-slate-900/60">
      <div className="flex items-center justify-between px-3 py-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <span className={cx("h-2.5 w-2.5 rounded-full", c.colore ?? "bg-slate-400")} />
          {c.titolo}
        </p>
        <span className="rounded-full bg-white px-2 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">{conteggio}</span>
      </div>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div ref={setNodeRef} className={cx("flex min-h-[80px] flex-1 flex-col gap-2 px-2 pb-2", isOver && "rounded-lg bg-brand-50 dark:bg-brand-900/20")}>
          {children}
          {ids.length === 0 && <p className="py-6 text-center text-xs text-slate-400">Trascina qui</p>}
        </div>
      </SortableContext>
      {piede}
    </div>
  );
}

export function Kanban<T extends ElementoKanban>({
  colonne, elementi, scheda, onSposta, piedeColonna,
}: {
  colonne: ColonnaKanban[];
  elementi: T[];
  scheda: (e: T) => ReactNode;
  /** chiamata a fine trascinamento: elemento, colonna di arrivo, ordine completo degli id della colonna */
  onSposta: (id: number, colonna: string, ordine: number[]) => void;
  piedeColonna?: (c: ColonnaKanban) => ReactNode;
}) {
  const iniziale = useMemo(() => {
    const m: Mappa = Object.fromEntries(colonne.map((c) => [c.id, []]));
    for (const e of elementi) (m[e.colonna] ??= []).push(e.id);
    return m;
  }, [elementi, colonne]);
  const [mappa, setMappa] = useState<Mappa>(iniziale);
  const [attivo, setAttivo] = useState<number | null>(null);
  useEffect(() => setMappa(iniziale), [iniziale]);
  const perId = useMemo(() => new Map(elementi.map((e) => [e.id, e])), [elementi]);

  const sensori = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const colonnaDi = (id: string | number, m: Mappa) => {
    if (typeof id === "string" && id.startsWith("col:")) return id.slice(4);
    return Object.keys(m).find((k) => m[k].includes(Number(id)));
  };

  const inizio = (e: DragStartEvent) => setAttivo(Number(e.active.id));
  const sopra = (e: DragOverEvent) => {
    const { active, over } = e;
    if (!over) return;
    setMappa((m) => {
      const da = colonnaDi(active.id, m);
      const a = colonnaDi(over.id, m);
      if (!da || !a || da === a) return m;
      const id = Number(active.id);
      const dest = [...m[a]];
      const idx = typeof over.id === "number" ? dest.indexOf(Number(over.id)) : dest.length;
      dest.splice(idx < 0 ? dest.length : idx, 0, id);
      return { ...m, [da]: m[da].filter((x) => x !== id), [a]: dest };
    });
  };
  const fine = (e: DragEndEvent) => {
    setAttivo(null);
    const { active, over } = e;
    if (!over) return setMappa(iniziale);
    const id = Number(active.id);
    let finale = mappa;
    const col = colonnaDi(active.id, mappa)!;
    if (typeof over.id === "number" && mappa[col].includes(over.id)) {
      const ordine = arrayMove(mappa[col], mappa[col].indexOf(id), mappa[col].indexOf(over.id));
      finale = { ...mappa, [col]: ordine };
      setMappa(finale);
    }
    const prima = elementi.find((x) => x.id === id);
    if (prima?.colonna !== col || JSON.stringify(finale[col]) !== JSON.stringify(iniziale[col])) onSposta(id, col, finale[col]);
  };
  const spostaIn = (id: number, col: string) => {
    const da = colonnaDi(id, mappa)!;
    if (da === col) return;
    const nuova = { ...mappa, [da]: mappa[da].filter((x) => x !== id), [col]: [id, ...mappa[col]] };
    setMappa(nuova);
    onSposta(id, col, nuova[col]);
  };

  return (
    <DndContext sensors={sensori} collisionDetection={closestCorners} onDragStart={inizio} onDragOver={sopra} onDragEnd={fine} onDragCancel={() => { setAttivo(null); setMappa(iniziale); }}>
      <div className="scorri-x -mx-3 flex snap-x gap-3 overflow-x-auto px-3 pb-4 sm:mx-0 sm:px-0">
        {colonne.map((c) => (
          <Colonna key={c.id} c={c} ids={mappa[c.id] ?? []} conteggio={(mappa[c.id] ?? []).length} piede={piedeColonna?.(c)}>
            {(mappa[c.id] ?? []).map((id) => {
              const el = perId.get(id);
              return el ? (
                <Scheda key={id} id={id} colonne={colonne} colonna={c.id} onSpostaIn={(col) => spostaIn(id, col)}>
                  {scheda(el)}
                </Scheda>
              ) : null;
            })}
          </Colonna>
        ))}
      </div>
      <DragOverlay>{attivo && perId.get(attivo) ? <div className="rotate-1 rounded-lg border border-brand-300 bg-white p-2 pl-8 shadow-xl dark:bg-slate-900">{scheda(perId.get(attivo)!)}</div> : null}</DragOverlay>
    </DndContext>
  );
}

/** Elenco ordinabile semplice (righe trascinabili in verticale). */
export function ElencoOrdinabile<T extends { id: number }>({ elementi, riga, onOrdina }: { elementi: T[]; riga: (e: T, maniglia: ReactNode) => ReactNode; onOrdina: (ids: number[]) => void }) {
  const [ids, setIds] = useState(elementi.map((e) => e.id));
  useEffect(() => setIds(elementi.map((e) => e.id)), [elementi]);
  const sensori = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const perId = new Map(elementi.map((e) => [e.id, e]));
  return (
    <DndContext
      sensors={sensori}
      collisionDetection={closestCorners}
      onDragEnd={({ active, over }) => {
        if (!over || active.id === over.id) return;
        const n = arrayMove(ids, ids.indexOf(Number(active.id)), ids.indexOf(Number(over.id)));
        setIds(n);
        onOrdina(n);
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {ids.map((id) => perId.get(id) && <RigaOrdinabile key={id} id={id} render={(m) => riga(perId.get(id)!, m)} />)}
      </SortableContext>
    </DndContext>
  );
}

function RigaOrdinabile({ id, render }: { id: number; render: (maniglia: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const maniglia = (
    <button type="button" className="flex h-10 w-8 shrink-0 cursor-grab touch-none items-center justify-center text-slate-400 hover:text-slate-600" aria-label="Trascina per riordinare" {...attributes} {...listeners}>
      <GripVertical className="h-4 w-4" />
    </button>
  );
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cx(isDragging && "relative z-10 opacity-70")}>
      {render(maniglia)}
    </div>
  );
}

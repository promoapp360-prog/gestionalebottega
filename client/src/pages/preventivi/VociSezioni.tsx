// Sezioni numerate e voci del preventivo, con trascinamento delle voci anche tra sezioni.
import { useMemo, useState, type ReactNode } from "react";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, closestCorners, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown, ArrowUp, BookOpen, Copy, GripVertical, Highlighter, MoreVertical, Pencil, Plus, Ruler, Trash2, Type, FolderInput,
} from "lucide-react";
import { Menu, Pulsante, PulsanteIcona, VoceMenu, cx, useConferma } from "@/components/ui";
import { prezzoCliente, totaleVoce } from "@shared/calcoli";
import { euro, numero } from "@shared/formati";
import { nuovoId, numeriVoci, voceVuota, type Sezione, type Voce } from "./tipi";

interface Props {
  sezioni: Sezione[];
  onCambia: (s: Sezione[]) => void;
  scrivi: boolean;
  maggiorazione: number;
  onApriVoce: (sezioneId: number, voce: Voce, nuova?: boolean) => void;
  onApriPrezzario: (sezioneId: number) => void;
}

const idSez = (id: number) => `sez:${id}`;

function RigaVoce({
  v, n, scrivi, magg, maniglia, onApri, azioni,
}: { v: Voce; n?: string; scrivi: boolean; magg: number; maniglia: ReactNode; onApri: () => void; azioni: ReactNode }) {
  const pc = prezzoCliente(v.prezzo, magg);
  const tot = totaleVoce(pc, v.quantita);
  if (v.tipo === "testo") {
    return (
      <div className={cx("flex items-start gap-1 border-b border-slate-100 py-1 pr-1 dark:border-slate-800", v.evidenziata && "bg-amber-50 dark:bg-amber-900/20")}>
        {maniglia}
        <button type="button" onClick={onApri} className="min-h-[40px] min-w-0 flex-1 whitespace-pre-line py-2 text-left text-sm italic text-slate-600 dark:text-slate-300">
          {v.descrizione || <span className="text-slate-400">Riga di testo vuota</span>}
        </button>
        {azioni}
      </div>
    );
  }
  return (
    <div className={cx("flex items-start gap-1 border-b border-slate-100 py-1 pr-1 dark:border-slate-800", v.evidenziata && "bg-amber-50 dark:bg-amber-900/20")}>
      {maniglia}
      <button type="button" onClick={onApri} className="grid min-h-[44px] min-w-0 flex-1 grid-cols-1 gap-x-2 py-1.5 text-left md:grid-cols-[2.5rem_minmax(0,1fr)_3rem_5rem_6.5rem_7rem] md:items-start">
        <span className="hidden text-sm font-medium text-slate-500 md:block">{n}</span>
        <span className="min-w-0">
          <span className={cx("block whitespace-pre-line text-sm", v.evidenziata && "font-semibold")}>
            <span className="mr-1 text-slate-500 md:hidden">{n}</span>
            {v.descrizione || <span className="text-slate-400">Senza descrizione</span>}
          </span>
          <span className="flex flex-wrap gap-x-2 text-xs text-slate-500">
            {v.codice && <span>Cod. {v.codice}</span>}
            {v.usaMisure && <span className="inline-flex items-center gap-0.5"><Ruler className="h-3 w-3" />misure ({v.misure.length})</span>}
            {v.prezzoSub != null && scrivi && <span>sub {euro(v.prezzoSub)}</span>}
          </span>
          {/* telefono: riga riassuntiva */}
          <span className="mt-0.5 block text-xs tabular-nums text-slate-600 md:hidden dark:text-slate-300">
            {numero(v.quantita, 3)} {v.um ?? ""} × {euro(pc)} = <strong>{euro(tot)}</strong>
          </span>
        </span>
        <span className="hidden text-center text-sm md:block">{v.um}</span>
        <span className="hidden text-right text-sm tabular-nums md:block">{numero(v.quantita, 3)}</span>
        <span className="hidden text-right text-sm tabular-nums md:block">
          {euro(v.prezzo)}
          {magg > 0 && <span className="block text-xs text-slate-500">cliente {euro(pc)}</span>}
        </span>
        <span className="hidden text-right text-sm font-medium tabular-nums md:block">{euro(tot)}</span>
      </button>
      {azioni}
    </div>
  );
}

function VoceOrdinabile({ id, render }: { id: number; render: (maniglia: ReactNode) => ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const maniglia = (
    <button type="button" className="mt-1 flex h-10 w-7 shrink-0 cursor-grab touch-none items-center justify-center text-slate-300 hover:text-slate-600 active:cursor-grabbing" aria-label="Trascina per spostare" {...attributes} {...listeners}>
      <GripVertical className="h-4 w-4" />
    </button>
  );
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cx(isDragging && "opacity-40")}>
      {render(maniglia)}
    </div>
  );
}

function ZonaSezione({ id, children, vuota }: { id: number; children: ReactNode; vuota: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: idSez(id) });
  return (
    <div ref={setNodeRef} className={cx("min-h-[12px]", isOver && "bg-brand-50 dark:bg-brand-900/20")}>
      {children}
      {vuota && <p className="py-4 text-center text-xs text-slate-400">Nessuna voce: aggiungine una o trascinala qui.</p>}
    </div>
  );
}

export function VociSezioni({ sezioni, onCambia, scrivi, maggiorazione, onApriVoce, onApriPrezzario }: Props) {
  const conferma = useConferma();
  const [attiva, setAttiva] = useState<number | null>(null);
  const numeri = useMemo(() => numeriVoci(sezioni), [sezioni]);
  const sensori = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const sezioneDi = (id: string | number, s: Sezione[] = sezioni) => {
    if (typeof id === "string" && id.startsWith("sez:")) return s.find((x) => x.id === Number(id.slice(4)));
    return s.find((x) => x.voci.some((v) => v.id === Number(id)));
  };
  const trovaVoce = (id: number) => sezioni.flatMap((s) => s.voci).find((v) => v.id === id);

  const aggiornaSezione = (id: number, f: (s: Sezione) => Sezione) => onCambia(sezioni.map((s) => (s.id === id ? f(s) : s)));
  const aggiornaVoce = (id: number, f: (v: Voce) => Voce) => onCambia(sezioni.map((s) => ({ ...s, voci: s.voci.map((v) => (v.id === id ? f(v) : v)) })));

  // ---------- trascinamento ----------
  const inizio = (e: DragStartEvent) => setAttiva(Number(e.active.id));
  const sopra = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    const da = sezioneDi(active.id);
    const a = sezioneDi(over.id);
    if (!da || !a || da.id === a.id) return;
    const voce = da.voci.find((v) => v.id === Number(active.id))!;
    const idx = typeof over.id === "number" ? a.voci.findIndex((v) => v.id === over.id) : a.voci.length;
    const nuoveA = [...a.voci];
    nuoveA.splice(idx < 0 ? nuoveA.length : idx, 0, voce);
    onCambia(sezioni.map((s) => (s.id === da.id ? { ...s, voci: s.voci.filter((v) => v.id !== voce.id) } : s.id === a.id ? { ...s, voci: nuoveA } : s)));
  };
  const fine = ({ active, over }: DragEndEvent) => {
    setAttiva(null);
    if (!over || active.id === over.id || typeof over.id !== "number") return;
    const s = sezioneDi(active.id);
    if (!s || !s.voci.some((v) => v.id === over.id)) return;
    const ids = s.voci.map((v) => v.id);
    const ordinate = arrayMove(s.voci, ids.indexOf(Number(active.id)), ids.indexOf(over.id));
    aggiornaSezione(s.id, (x) => ({ ...x, voci: ordinate }));
  };

  // ---------- azioni ----------
  const spostaVoce = (s: Sezione, v: Voce, passo: number) => {
    const i = s.voci.findIndex((x) => x.id === v.id);
    const j = i + passo;
    if (j < 0 || j >= s.voci.length) return;
    aggiornaSezione(s.id, (x) => ({ ...x, voci: arrayMove(x.voci, i, j) }));
  };
  const spostaInSezione = (v: Voce, destId: number) => {
    onCambia(sezioni.map((s) => (s.id === destId ? { ...s, voci: [...s.voci.filter((x) => x.id !== v.id), v] } : { ...s, voci: s.voci.filter((x) => x.id !== v.id) })));
  };
  const duplicaVoce = (s: Sezione, v: Voce) => {
    const i = s.voci.findIndex((x) => x.id === v.id);
    const copia: Voce = { ...v, id: nuovoId(), misure: v.misure.map((m) => ({ ...m })) };
    aggiornaSezione(s.id, (x) => ({ ...x, voci: [...x.voci.slice(0, i + 1), copia, ...x.voci.slice(i + 1)] }));
  };
  const eliminaVoce = async (s: Sezione, v: Voce) => {
    if (!(await conferma({ titolo: "Eliminare la riga?", testo: v.descrizione ? `"${v.descrizione.slice(0, 120)}"` : undefined, conferma: "Elimina", pericolo: true }))) return;
    aggiornaSezione(s.id, (x) => ({ ...x, voci: x.voci.filter((y) => y.id !== v.id) }));
  };
  const spostaSezione = (i: number, passo: number) => {
    const j = i + passo;
    if (j < 0 || j >= sezioni.length) return;
    onCambia(arrayMove(sezioni, i, j));
  };
  const eliminaSezione = async (s: Sezione) => {
    const n = s.voci.length;
    if (!(await conferma({ titolo: `Eliminare la sezione "${s.titolo}"?`, testo: n ? `Verranno eliminate anche le ${n} righe che contiene.` : undefined, conferma: "Elimina", pericolo: true }))) return;
    onCambia(sezioni.filter((x) => x.id !== s.id));
  };

  const azioniVoce = (s: Sezione, v: Voce) => scrivi ? (
    <Menu pulsante={(apri) => <PulsanteIcona etichetta="Azioni sulla riga" onClick={apri}><MoreVertical className="h-4 w-4" /></PulsanteIcona>}>
      {(chiudi) => (
        <>
          <VoceMenu icona={<Pencil className="h-4 w-4" />} onClick={() => { chiudi(); onApriVoce(s.id, v); }}>Modifica</VoceMenu>
          <VoceMenu icona={<Highlighter className="h-4 w-4" />} onClick={() => { chiudi(); aggiornaVoce(v.id, (x) => ({ ...x, evidenziata: !x.evidenziata })); }}>{v.evidenziata ? "Togli evidenziazione" : "Evidenzia"}</VoceMenu>
          <VoceMenu icona={<Copy className="h-4 w-4" />} onClick={() => { chiudi(); duplicaVoce(s, v); }}>Duplica</VoceMenu>
          <VoceMenu icona={<ArrowUp className="h-4 w-4" />} onClick={() => { chiudi(); spostaVoce(s, v, -1); }}>Sposta su</VoceMenu>
          <VoceMenu icona={<ArrowDown className="h-4 w-4" />} onClick={() => { chiudi(); spostaVoce(s, v, 1); }}>Sposta giù</VoceMenu>
          {sezioni.filter((x) => x.id !== s.id).map((x) => (
            <VoceMenu key={x.id} icona={<FolderInput className="h-4 w-4" />} onClick={() => { chiudi(); spostaInSezione(v, x.id); }}>
              Sposta in {sezioni.indexOf(x) + 1}. {x.titolo || "Sezione"}
            </VoceMenu>
          ))}
          <VoceMenu pericolo icona={<Trash2 className="h-4 w-4" />} onClick={() => { chiudi(); eliminaVoce(s, v); }}>Elimina</VoceMenu>
        </>
      )}
    </Menu>
  ) : <span className="w-2" />;

  const voceAttiva = attiva !== null ? trovaVoce(attiva) : undefined;

  return (
    <DndContext sensors={sensori} collisionDetection={closestCorners} onDragStart={inizio} onDragOver={sopra} onDragEnd={fine} onDragCancel={() => setAttiva(null)}>
      <div className="space-y-4">
        {sezioni.map((s, i) => {
          const subtotale = s.voci.filter((v) => v.tipo === "voce").reduce((t, v) => t + totaleVoce(prezzoCliente(v.prezzo, maggiorazione), v.quantita), 0);
          return (
            <section key={s.id} className="scheda overflow-hidden">
              <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                <span className="text-base font-bold text-brand-600 dark:text-brand-300">{i + 1}.</span>
                {scrivi ? (
                  <input className="min-h-[40px] min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-base font-semibold hover:border-slate-300 focus:border-brand-500 focus:bg-white focus:outline-none dark:focus:bg-slate-900"
                    value={s.titolo} placeholder="Titolo della sezione" aria-label="Titolo della sezione"
                    onChange={(e) => aggiornaSezione(s.id, (x) => ({ ...x, titolo: e.target.value }))} />
                ) : <h3 className="min-w-0 flex-1 text-base font-semibold">{s.titolo}</h3>}
                <span className="shrink-0 text-sm font-semibold tabular-nums">{euro(subtotale)}</span>
                {scrivi && (
                  <Menu pulsante={(apri) => <PulsanteIcona etichetta="Azioni sulla sezione" onClick={apri}><MoreVertical className="h-4 w-4" /></PulsanteIcona>}>
                    {(chiudi) => (
                      <>
                        <VoceMenu icona={<ArrowUp className="h-4 w-4" />} onClick={() => { chiudi(); spostaSezione(i, -1); }}>Sposta su</VoceMenu>
                        <VoceMenu icona={<ArrowDown className="h-4 w-4" />} onClick={() => { chiudi(); spostaSezione(i, 1); }}>Sposta giù</VoceMenu>
                        <VoceMenu pericolo icona={<Trash2 className="h-4 w-4" />} onClick={() => { chiudi(); eliminaSezione(s); }}>Elimina sezione</VoceMenu>
                      </>
                    )}
                  </Menu>
                )}
              </div>
              <div className="hidden grid-cols-[1.5rem_2.5rem_minmax(0,1fr)_3rem_5rem_6.5rem_7rem_2.25rem] gap-x-2 border-b border-slate-100 py-1 pr-1 text-xs font-semibold uppercase tracking-wide text-slate-500 md:grid dark:border-slate-800">
                <span /><span>N.</span><span>Descrizione</span><span className="text-center">UM</span><span className="text-right">Quantità</span><span className="text-right">Prezzo</span><span className="text-right">{maggiorazione > 0 ? "Totale cliente" : "Totale"}</span><span />
              </div>
              <SortableContext items={s.voci.map((v) => v.id)} strategy={verticalListSortingStrategy}>
                <ZonaSezione id={s.id} vuota={!s.voci.length}>
                  {s.voci.map((v) => (
                    <VoceOrdinabile key={v.id} id={v.id} render={(maniglia) => (
                      <RigaVoce v={v} n={numeri.get(v.id)} scrivi={scrivi} magg={maggiorazione} maniglia={scrivi ? maniglia : <span className="w-2" />}
                        onApri={() => onApriVoce(s.id, v)} azioni={azioniVoce(s, v)} />
                    )} />
                  ))}
                </ZonaSezione>
              </SortableContext>
              {scrivi && (
                <div className="flex flex-wrap gap-2 p-2">
                  <Pulsante piccolo variante="secondario" icona={<BookOpen className="h-4 w-4" />} onClick={() => onApriPrezzario(s.id)}>Dal prezzario</Pulsante>
                  <Pulsante piccolo variante="secondario" icona={<Plus className="h-4 w-4" />} onClick={() => onApriVoce(s.id, voceVuota("voce"), true)}>Voce libera</Pulsante>
                  <Pulsante piccolo variante="fantasma" icona={<Type className="h-4 w-4" />} onClick={() => onApriVoce(s.id, voceVuota("testo"), true)}>Riga di testo</Pulsante>
                </div>
              )}
            </section>
          );
        })}
      </div>
      <DragOverlay>
        {voceAttiva ? (
          <div className="rounded-lg border border-brand-300 bg-white px-3 py-2 text-sm shadow-xl dark:bg-slate-900">
            {voceAttiva.descrizione || "Riga"}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

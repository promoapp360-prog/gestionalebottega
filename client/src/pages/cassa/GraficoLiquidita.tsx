// Grafico della proiezione di liquidità, in SVG fatto a mano (nessuna libreria):
// per ogni mese una barra verde delle entrate e una barra delle uscite (cantiere + costi fissi impilati),
// più la linea del saldo a fine mese. Scorre in orizzontale sul telefono; colori adatti al tema scuro.
import { euro, NOMI_MESI } from "@shared/formati";

export interface MeseGrafico { mese: string; entrate: number; uscite: number; costiFissi: number; saldoFinale: number }

function passoTondo(grezzo: number) {
  const p = 10 ** Math.floor(Math.log10(grezzo || 1));
  const n = grezzo / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

function breve(v: number) {
  const a = Math.abs(v);
  const s = v < 0 ? "−" : "";
  if (a >= 1_000_000) return `${s}${(a / 1_000_000).toLocaleString("it-IT", { maximumFractionDigits: 1 })} mln`;
  if (a >= 1000) return `${s}${(a / 1000).toLocaleString("it-IT", { maximumFractionDigits: 1 })}k`;
  return `${s}${Math.round(a)}`;
}

const etichettaMese = (m: string) => `${NOMI_MESI[Number(m.slice(5, 7)) - 1].slice(0, 3)} ${m.slice(2, 4)}`;

export function GraficoLiquidita({ mesi }: { mesi: MeseGrafico[] }) {
  const W = 760, H = 320, sx = 58, dx = 14, su = 16, giu = 42;
  const larg = W - sx - dx, alt = H - su - giu;
  const massimo = Math.max(1, ...mesi.flatMap((m) => [m.entrate, m.uscite + m.costiFissi, m.saldoFinale]));
  const minimo = Math.min(0, ...mesi.map((m) => m.saldoFinale));
  const passo = passoTondo((massimo - minimo) / 5);
  const top = Math.ceil(massimo / passo) * passo;
  const bottom = Math.floor(minimo / passo) * passo;
  const y = (v: number) => su + alt - ((v - bottom) / (top - bottom || 1)) * alt;
  const tacche: number[] = [];
  for (let v = bottom; v <= top + passo / 2; v += passo) tacche.push(Math.round(v * 100) / 100);
  const colonna = larg / mesi.length;
  const barra = Math.min(22, colonna * 0.32);
  const cx = (i: number) => sx + colonna * i + colonna / 2;
  const punti = mesi.map((m, i) => `${cx(i)},${y(m.saldoFinale)}`).join(" ");

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-emerald-500" />Entrate attese</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-red-500" />Uscite previste</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-amber-400" />Costi fissi</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-4 bg-brand-500 dark:bg-brand-300" />Saldo a fine mese</span>
      </div>
      <div className="scorri-x -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[620px]" role="img" aria-label="Grafico della proiezione di liquidità a 12 mesi">
          {tacche.map((v) => (
            <g key={v}>
              <line x1={sx} x2={W - dx} y1={y(v)} y2={y(v)} className={v === 0 ? "stroke-slate-400 dark:stroke-slate-500" : "stroke-slate-200 dark:stroke-slate-800"} strokeWidth={v === 0 ? 1.2 : 1} />
              <text x={sx - 6} y={y(v) + 4} textAnchor="end" className="fill-slate-500 dark:fill-slate-400" fontSize="11">{breve(v)}</text>
            </g>
          ))}
          {mesi.map((m, i) => {
            const x0 = cx(i);
            const zero = y(0);
            const usc = m.uscite, fis = m.costiFissi;
            return (
              <g key={m.mese}>
                <rect x={x0 - barra - 1} width={barra} y={y(m.entrate)} height={Math.max(0, zero - y(m.entrate))} rx={2} className="fill-emerald-500">
                  <title>{`${etichettaMese(m.mese)} · entrate ${euro(m.entrate)}`}</title>
                </rect>
                <rect x={x0 + 1} width={barra} y={y(usc)} height={Math.max(0, zero - y(usc))} rx={2} className="fill-red-500">
                  <title>{`${etichettaMese(m.mese)} · uscite ${euro(usc)}`}</title>
                </rect>
                <rect x={x0 + 1} width={barra} y={y(usc + fis)} height={Math.max(0, y(usc) - y(usc + fis))} rx={2} className="fill-amber-400">
                  <title>{`${etichettaMese(m.mese)} · costi fissi ${euro(fis)}`}</title>
                </rect>
                <text x={x0} y={H - giu + 18} textAnchor="middle" className="fill-slate-600 dark:fill-slate-300" fontSize="11">{etichettaMese(m.mese)}</text>
              </g>
            );
          })}
          <polyline points={punti} fill="none" className="stroke-brand-500 dark:stroke-brand-300" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          {mesi.map((m, i) => (
            <circle key={m.mese} cx={cx(i)} cy={y(m.saldoFinale)} r={4}
              className={m.saldoFinale < 0 ? "fill-red-600 stroke-white dark:stroke-slate-900" : "fill-brand-500 stroke-white dark:fill-brand-300 dark:stroke-slate-900"} strokeWidth={1.5}>
              <title>{`${etichettaMese(m.mese)} · saldo ${euro(m.saldoFinale)}`}</title>
            </circle>
          ))}
        </svg>
      </div>
    </div>
  );
}

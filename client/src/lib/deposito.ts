// Deposito sul dispositivo (IndexedDB): ultimi dati visti, modifiche in attesa di rete, bozze dei sopralluoghi.
// Se il browser non lo permette (es. navigazione privata) le funzioni falliscono e chi le usa prosegue senza.
export type Scomparto = "cache" | "coda" | "bozze";

let apertura: Promise<IDBDatabase> | null = null;

function apri(): Promise<IDBDatabase> {
  if (!apertura) {
    apertura = new Promise<IDBDatabase>((ok, ko) => {
      const r = indexedDB.open("bottega", 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains("cache")) d.createObjectStore("cache");
        if (!d.objectStoreNames.contains("coda")) d.createObjectStore("coda", { keyPath: "id", autoIncrement: true });
        if (!d.objectStoreNames.contains("bozze")) d.createObjectStore("bozze");
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
    apertura.catch(() => (apertura = null));
  }
  return apertura;
}

async function fai<T>(scomparto: Scomparto, modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await apri();
  return new Promise<T>((ok, ko) => {
    const t = d.transaction(scomparto, modo);
    const r = f(t.objectStore(scomparto));
    t.oncomplete = () => ok(r.result);
    t.onerror = () => ko(t.error);
    t.onabort = () => ko(t.error);
  });
}

export const deposito = {
  leggi: <T = any>(s: Scomparto, chiave: IDBValidKey) => fai<T | undefined>(s, "readonly", (x) => x.get(chiave)),
  tutti: <T = any>(s: Scomparto) => fai<T[]>(s, "readonly", (x) => x.getAll()),
  chiavi: (s: Scomparto) => fai<IDBValidKey[]>(s, "readonly", (x) => x.getAllKeys()),
  /** Con chiave per gli scomparti liberi; senza chiave per la coda (la chiave è il campo id). */
  scrivi: (s: Scomparto, valore: unknown, chiave?: IDBValidKey) => fai<IDBValidKey>(s, "readwrite", (x) => (chiave === undefined ? x.put(valore) : x.put(valore, chiave))),
  togli: (s: Scomparto, chiave: IDBValidKey) => fai<undefined>(s, "readwrite", (x) => x.delete(chiave)),
  svuota: (s: Scomparto) => fai<undefined>(s, "readwrite", (x) => x.clear()),
};

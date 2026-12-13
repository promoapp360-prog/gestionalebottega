import {
  LayoutDashboard, Users, ClipboardList, FileText, BookOpen, HardHat, ShoppingCart, Warehouse, Truck, Wrench,
  Building2, Library, Palette, FolderOpen, Handshake, UserCog, Hammer, CalendarDays, Receipt, Wallet, Bell, History,
  Trash2, Settings, FileSignature, Briefcase, Files, Sparkles, UserPlus, type LucideIcon,
} from "lucide-react";
import type { Permesso } from "@shared/permessi";

export interface VoceMenu { href: string; etichetta: string; icona: LucideIcon; permesso: Permesso }
export interface GruppoMenu { titolo?: string; voci: VoceMenu[] }

export const MENU: GruppoMenu[] = [
  {
    voci: [
      { href: "/", etichetta: "Bacheca", icona: LayoutDashboard, permesso: "bacheca" },
      { href: "/contatti", etichetta: "Contatti", icona: UserPlus, permesso: "contatti" },
      { href: "/clienti", etichetta: "Clienti", icona: Users, permesso: "clienti" },
      { href: "/pratiche", etichetta: "Pratiche", icona: ClipboardList, permesso: "pratiche" },
      { href: "/preventivi", etichetta: "Preventivi", icona: FileText, permesso: "preventiviLeggi" },
      { href: "/prezzario", etichetta: "Prezzario", icona: BookOpen, permesso: "prezzario" },
      { href: "/cantieri", etichetta: "Cantieri", icona: HardHat, permesso: "cantieri" },
    ],
  },
  {
    titolo: "Ordini e magazzino",
    voci: [
      { href: "/ordini", etichetta: "Ordini", icona: ShoppingCart, permesso: "ordini" },
      { href: "/materiali", etichetta: "Scelta materiali", icona: Palette, permesso: "ordini" },
      { href: "/magazzino", etichetta: "Magazzino", icona: Warehouse, permesso: "magazzino" },
      { href: "/fornitori", etichetta: "Fornitori", icona: Building2, permesso: "ordini" },
      { href: "/cataloghi", etichetta: "Cataloghi", icona: Library, permesso: "ordini" },
      { href: "/mezzi", etichetta: "Mezzi", icona: Truck, permesso: "mezzi" },
      { href: "/attrezzature", etichetta: "Attrezzature", icona: Wrench, permesso: "mezzi" },
    ],
  },
  {
    titolo: "Amministrazione",
    voci: [
      { href: "/documenti-azienda", etichetta: "Documenti aziendali", icona: FolderOpen, permesso: "amministrazione" },
      { href: "/pratiche-amministrative", etichetta: "Pratiche amministrative", icona: Briefcase, permesso: "amministrazione" },
      { href: "/contratti", etichetta: "Contratti", icona: FileSignature, permesso: "amministrazione" },
      { href: "/subappaltatori", etichetta: "Subappaltatori", icona: Handshake, permesso: "personale" },
      { href: "/artigiani", etichetta: "Artigiani", icona: Hammer, permesso: "personale" },
      { href: "/operai", etichetta: "Operai", icona: UserCog, permesso: "personale" },
      { href: "/presenze", etichetta: "Presenze", icona: CalendarDays, permesso: "presenze" },
      { href: "/documenti-cantiere", etichetta: "Documenti cantiere", icona: Files, permesso: "amministrazione" },
      { href: "/fatture", etichetta: "Fatture", icona: Receipt, permesso: "fatture" },
    ],
  },
  {
    titolo: "Altro",
    voci: [
      { href: "/cassa", etichetta: "Cassa", icona: Wallet, permesso: "cassa" },
      { href: "/promemoria", etichetta: "Promemoria", icona: Bell, permesso: "promemoria" },
      { href: "/assistente", etichetta: "Assistente", icona: Sparkles, permesso: "assistente" },
      { href: "/cronologia", etichetta: "Cronologia", icona: History, permesso: "cronologia" },
      { href: "/cestino", etichetta: "Cestino", icona: Trash2, permesso: "cestino" },
      { href: "/impostazioni", etichetta: "Impostazioni", icona: Settings, permesso: "bacheca" },
    ],
  },
];

/** Voci della barra in basso sul telefono (le prime 4 permesse; la quinta è "Menu"). */
export const BARRA_TELEFONO = ["/", "/pratiche", "/cantieri", "/preventivi", "/contatti", "/clienti", "/presenze", "/promemoria"];

import {
  CalendarDays,
  Car,
  FileSpreadsheet,
  FileText,
  Gift,
  HeartPulse,
  House,
  LayoutDashboard,
  ListChecks,
  ListTree,
  MessagesSquare,
  Settings,
  ShieldCheck,
  Siren,
  Sparkles,
  Ticket,
  Utensils,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";

/** Menu entries with icon and colour token in the order of spec 04 "Navigation". */
export interface ModuleDef {
  id: ModuleId;
  to: string;
  label: string;
  Icon: LucideIcon;
  /** CSS custom property, e.g. "--c-food". */
  token: string;
}

export type ModuleId =
  | "overview"
  | "tasks"
  | "calendar"
  | "events"
  | "gifts"
  | "home"
  | "maintenance"
  | "vehicle"
  | "finance"
  | "food"
  | "insurance"
  | "health"
  | "documents"
  | "communication"
  | "preparedness"
  | "ai"
  | "lists"
  | "export"
  | "settings";

export const MODULES: ModuleDef[] = [
  { id: "overview", to: "/", label: "Overblik", Icon: LayoutDashboard, token: "--c-overview" },
  { id: "tasks", to: "/opgaver", label: "Opgaver", Icon: ListChecks, token: "--c-tasks" },
  { id: "calendar", to: "/kalender", label: "Kalender", Icon: CalendarDays, token: "--c-calendar" },
  { id: "events", to: "/events", label: "Events", Icon: Ticket, token: "--c-events" },
  { id: "gifts", to: "/gaver", label: "Gaver og gavekort", Icon: Gift, token: "--c-gifts" },
  { id: "home", to: "/bolig", label: "Bolig og inventar", Icon: House, token: "--c-home" },
  { id: "maintenance", to: "/arbejdsordrer", label: "Arbejdsordrer", Icon: Wrench, token: "--c-maintenance" },
  { id: "vehicle", to: "/bil", label: "Bil", Icon: Car, token: "--c-vehicle" },
  { id: "finance", to: "/okonomi", label: "Økonomi", Icon: Wallet, token: "--c-finance" },
  { id: "food", to: "/madplan", label: "Madplan", Icon: Utensils, token: "--c-food" },
  { id: "insurance", to: "/forsikring", label: "Forsikring", Icon: ShieldCheck, token: "--c-insurance" },
  { id: "health", to: "/helbred", label: "Helbred", Icon: HeartPulse, token: "--c-health" },
  { id: "documents", to: "/dokumenter", label: "Dokumenter", Icon: FileText, token: "--c-documents" },
  { id: "communication", to: "/kommunikation", label: "Kommunikation", Icon: MessagesSquare, token: "--c-communication" },
  { id: "preparedness", to: "/beredskab", label: "Beredskab", Icon: Siren, token: "--c-preparedness" },
  { id: "ai", to: "/ai", label: "AI-indbakke", Icon: Sparkles, token: "--c-ai" },
  { id: "lists", to: "/lister", label: "Lister", Icon: ListTree, token: "--c-lists" },
  { id: "export", to: "/eksport", label: "Eksport", Icon: FileSpreadsheet, token: "--c-export" },
  { id: "settings", to: "/indstillinger", label: "Indstillinger", Icon: Settings, token: "--c-settings" },
];

export const moduleDef = (id: ModuleId): ModuleDef => MODULES.find((m) => m.id === id)!;

/** Core modules (search_index.module, task.module) → UI module. */
export function uiModuleOf(coreModule: string): ModuleId {
  switch (coreModule) {
    case "home":
    case "maintenance":
    case "vehicle":
    case "finance":
    case "food":
    case "insurance":
    case "health":
    case "documents":
    case "communication":
    case "events":
    case "gifts":
      return coreModule;
    case "custom":
      return "tasks";
    default:
      return "settings";
  }
}

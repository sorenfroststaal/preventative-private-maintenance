import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  colorWarnings,
  effectiveColor,
  MODULE_DESCRIPTIONS,
  setAppearance,
  setModuleEnabled,
  TOGGLEABLE_MODULES,
  type ToggleableModule,
  THEME_MODE_LABELS,
  THEME_MODES,
  type Appearance,
  type ColorToken,
  type ResolvedTheme,
  type ThemeMode,
} from "@ppm/core";
import { errorText, useSession } from "../app/session";
import { useToast } from "../layout/Shell";
import { appearanceQueryKey, currentTheme, useAppearance } from "../lib/theme";
import { MODULES } from "../lib/modules";
import { enabledModulesKey, useEnabledModules } from "../lib/moduleSwitches";
import { ModuleIcon } from "./visual";

const THEME_LABELS: Record<ResolvedTheme, string> = { light: "Lyst tema", dark: "Mørkt tema" };
const SAVE_DELAY_MS = 500;

const isToggleable = (id: string): id is ToggleableModule => (TOGGLEABLE_MODULES as readonly string[]).includes(id);

/**
 * Indstillinger › "Moduler og udseende" (wish 09.12.2026): theme, and one row per module with its
 * icon, whether it is shown (household-wide, admin only) and its colour (per user).
 */
export function AppearancePanel() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const appearance = useAppearance();
  const [editTheme, setEditTheme] = useState<ResolvedTheme>(() => currentTheme(appearance));
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; value: Appearance } | null>(null);
  const key = appearanceQueryKey(session.user.id);
  const enabled = useEnabledModules();
  const canToggle = session.user.is_admin === 1 && !session.archive.readOnly;

  const toggle = async (m: ToggleableModule, on: boolean) => {
    qc.setQueryData(enabledModulesKey, { ...enabled, [m]: on });
    try {
      qc.setQueryData(enabledModulesKey, await setModuleEnabled(session.ctx(), m, on));
      // Overblik, kalender, søgning and the task list follow the switches.
      for (const k of ["dashboard", "calendar", "timeline", "search"]) await qc.invalidateQueries({ queryKey: [k] });
    } catch (e) {
      toast(errorText(e), "error");
      await qc.invalidateQueries({ queryKey: enabledModulesKey });
    }
  };

  const persist = (value: Appearance) => {
    if (session.archive.readOnly) return;
    setAppearance(session.ctx(), session.user.id, value).catch((e: unknown) =>
      toast(errorText(e), "error"),
    );
  };

  // Saves a pending change when the panel closes (e.g. leaving the page while dragging a colour).
  useEffect(
    () => () => {
      if (pending.current) {
        clearTimeout(pending.current.timer);
        persist(pending.current.value);
        pending.current = null;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  /** Applies at once (the shell follows the query data) and saves shortly after, so dragging a colour writes once. */
  const update = (next: Appearance, immediate = false) => {
    qc.setQueryData(key, next);
    if (pending.current) clearTimeout(pending.current.timer);
    if (immediate) {
      pending.current = null;
      persist(next);
      return;
    }
    const timer = setTimeout(() => {
      pending.current = null;
      persist(next);
    }, SAVE_DELAY_MS);
    pending.current = { timer, value: next };
  };

  const setMode = (mode: ThemeMode) => {
    update({ ...appearance, mode }, true);
    if (mode !== "system") setEditTheme(mode);
  };

  const setColor = (token: ColorToken, hex: string | null) => {
    const colors = { ...appearance.colors[editTheme] };
    if (hex) colors[token] = hex.toLowerCase();
    else delete colors[token];
    update({ ...appearance, colors: { ...appearance.colors, [editTheme]: colors } }, hex === null);
  };

  const resetAll = () =>
    update({ ...appearance, colors: { ...appearance.colors, [editTheme]: {} } }, true);

  const overrides = appearance.colors[editTheme];
  const warnings = new Map(colorWarnings(appearance, editTheme).map((w) => [w.token, w.message]));
  const rows: { token: ColorToken; label: string; icon?: (typeof MODULES)[number]["id"] }[] = [
    { token: "accent", label: "Accentfarve (knapper, links og valgte faner)" },
    ...MODULES.map((m) => ({ token: m.id as ColorToken, label: m.label, icon: m.id })),
  ];
  const showing = currentTheme(appearance);

  return (
    <div className="panel appearance" id="moduler">
      <h2>Moduler og udseende</h2>
      <div className="row appearance-head">
        <div className="segmented" role="group" aria-label="Tema">
          {THEME_MODES.map((m) => (
            <button key={m} type="button" aria-pressed={appearance.mode === m} onClick={() => setMode(m)}>
              {THEME_MODE_LABELS[m]}
            </button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label="Rediger farver for">
          {(["light", "dark"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={editTheme === t} onClick={() => setEditTheme(t)}>
              {THEME_LABELS[t]}
            </button>
          ))}
        </div>
        <button type="button" onClick={resetAll} disabled={Object.keys(overrides).length === 0}>
          Nulstil farver
        </button>
      </div>
      <p className="small muted">
        Et modul, der er slået fra, forsvinder fra menuen, overblikket, kalenderen og søgningen for hele husstanden; data bliver liggende.
        {canToggle ? "" : " Kun en administrator kan slå moduler til og fra."} Farverne gælder for dig ({session.user.name}), og lyst og mørkt
        tema har hver sine.
        {editTheme !== showing && ` Du ser ${THEME_LABELS[showing].toLowerCase()} nu, så ændringerne ses, når appen viser ${THEME_LABELS[editTheme].toLowerCase()}.`}
      </p>
      <ul className="plain color-list">
        {rows.map(({ token, label, icon }) => {
          const value = effectiveColor(appearance, editTheme, token);
          const custom = token in overrides;
          const warning = warnings.get(token);
          const id = `color-${token}`;
          const toggleable = icon && isToggleable(icon) ? icon : null;
          return (
            <li key={token} className={`color-row${toggleable && !enabled[toggleable] ? " off" : ""}`}>
              {toggleable ? (
                <input
                  id={`module-switch-${toggleable}`}
                  type="checkbox"
                  role="switch"
                  aria-label={`Vis ${label}`}
                  title={enabled[toggleable] ? "Vises – klik for at skjule" : "Skjult – klik for at vise"}
                  checked={enabled[toggleable]}
                  disabled={!canToggle}
                  onChange={(e) => void toggle(toggleable, e.target.checked)}
                />
              ) : (
                <span className="small muted" title={icon ? "Altid vist" : undefined}>
                  {icon ? "Altid" : ""}
                </span>
              )}
              <span className="color-name">
                {icon ? (
                  <ModuleIcon id={icon} />
                ) : (
                  <span className="color-dot" style={{ background: "var(--accent)" }} aria-hidden="true" />
                )}
                <span>
                  <label htmlFor={id} className="inline">
                    {label}
                  </label>
                  {toggleable && <span className="small muted color-desc">{MODULE_DESCRIPTIONS[toggleable]}</span>}
                </span>
              </span>
              <input id={id} type="color" value={value} onChange={(e) => setColor(token, e.target.value)} />
              {custom ? (
                <button type="button" className="link" onClick={() => setColor(token, null)} aria-label={`Nulstil ${label}`}>
                  Nulstil
                </button>
              ) : (
                <span className="small muted">Standard</span>
              )}
              {warning && (
                <p className="warning small color-warning" role="status">
                  {warning}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

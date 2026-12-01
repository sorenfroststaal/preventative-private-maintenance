import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  colorWarnings,
  effectiveColor,
  setAppearance,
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
import { ModuleIcon } from "./visual";

const THEME_LABELS: Record<ResolvedTheme, string> = { light: "Lyst tema", dark: "Mørkt tema" };
const SAVE_DELAY_MS = 500;

/** Settings panel "Udseende": light/dark mode and custom colours, per user. */
export function AppearancePanel() {
  const session = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const appearance = useAppearance();
  const [editTheme, setEditTheme] = useState<ResolvedTheme>(() => currentTheme(appearance));
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; value: Appearance } | null>(null);
  const key = appearanceQueryKey(session.user.id);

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
    <div className="panel appearance">
      <h2>Udseende</h2>
      <p className="small muted">
        Valgene gælder for dig ({session.user.name}) og huskes i arkivet.
      </p>
      <h3>Tema</h3>
      <div className="segmented" role="group" aria-label="Tema">
        {THEME_MODES.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={appearance.mode === m}
            onClick={() => setMode(m)}
          >
            {THEME_MODE_LABELS[m]}
          </button>
        ))}
      </div>

      <h3>Farver</h3>
      <p className="small muted">
        Lyst og mørkt tema har hver sine farver. Teksten og ikonerne på en farve bliver automatisk
        hvide eller mørke, så de kan læses.
      </p>
      <div className="row">
        <div className="segmented" role="group" aria-label="Rediger farver for">
          {(["light", "dark"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={editTheme === t}
              onClick={() => setEditTheme(t)}
            >
              {THEME_LABELS[t]}
            </button>
          ))}
        </div>
        <button type="button" onClick={resetAll} disabled={Object.keys(overrides).length === 0}>
          Nulstil farver for {THEME_LABELS[editTheme].toLowerCase()}
        </button>
      </div>
      {editTheme !== showing && (
        <p className="small muted">
          Du ser {THEME_LABELS[showing].toLowerCase()} nu. Ændringerne ses, når appen viser{" "}
          {THEME_LABELS[editTheme].toLowerCase()}.
        </p>
      )}
      <ul className="plain color-list">
        {rows.map(({ token, label, icon }) => {
          const value = effectiveColor(appearance, editTheme, token);
          const custom = token in overrides;
          const warning = warnings.get(token);
          const id = `color-${token}`;
          return (
            <li key={token} className="color-row">
              <span className="color-name">
                {icon ? (
                  <ModuleIcon id={icon} />
                ) : (
                  <span
                    className="color-dot"
                    style={{ background: "var(--accent)" }}
                    aria-hidden="true"
                  />
                )}
                <label htmlFor={id} className="inline">
                  {label}
                </label>
              </span>
              <input
                id={id}
                type="color"
                value={value}
                onChange={(e) => setColor(token, e.target.value)}
              />
              <span className="small muted">{custom ? "Egen farve" : "Standard"}</span>
              {custom ? (
                <button
                  type="button"
                  className="link"
                  onClick={() => setColor(token, null)}
                  aria-label={`Nulstil ${label}`}
                >
                  Nulstil
                </button>
              ) : (
                <span />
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

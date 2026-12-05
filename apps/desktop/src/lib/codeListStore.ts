import { applyCodeList, type CodeListOverrides } from "@ppm/core";

/**
 * The user's names and hidden values for the fixed value lists (Lister › Faste værdier), kept
 * here so optionLabel() and the dropdowns use them everywhere. The shell loads the setting and
 * calls setCodeListOverrides(); lists are found by their options array (lib/codeLists.ts).
 */
let overrides: CodeListOverrides = {};
const keys = new WeakMap<readonly (readonly [string, string])[], string>();

export function registerCodeList(options: readonly (readonly [string, string])[], key: string): void {
  if (!keys.has(options)) keys.set(options, key);
}

export function setCodeListOverrides(o: CodeListOverrides): void {
  overrides = o;
}

export function codeListKeyOf(options: readonly (readonly [string, string])[]): string | undefined {
  return keys.get(options);
}

/** The user's own name for a code, if the list has one. */
export function customLabel(options: readonly (readonly [string, string])[], code: string): string | undefined {
  const key = keys.get(options);
  return key ? overrides[key]?.labels[code] : undefined;
}

/** Options for a dropdown: own names applied, hidden values left out except the current value. */
export function codeOptions(options: [string, string][], current?: unknown): [string, string][] {
  const key = keys.get(options);
  return key ? applyCodeList(options, overrides[key], current) : options;
}

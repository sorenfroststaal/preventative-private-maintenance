/**
 * The fixed words of dropdowns, the same everywhere (review 11):
 * the empty choice of a required field, of an optional field and of a filter, and the option that creates a new record.
 */

/** The empty choice of a required field. */
export const CHOOSE_LABEL = "– vælg –";
/** The empty choice of an optional field (choosing it leaves the field empty). */
export const NONE_LABEL = "– ingen –";
/** The empty choice of a filter. */
export const ALL_LABEL = "Alle";

/** The empty choice of a field: "– vælg –" when it is required, otherwise "– ingen –". */
export const emptyChoice = (required: boolean | undefined) => (required ? CHOOSE_LABEL : NONE_LABEL);

/** The option that creates a new record from a dropdown: "+ Ny bolig…", "+ Nyt rum…". */
export const newOptionLabel = (newLabel: string) => `+ ${newLabel}…`;

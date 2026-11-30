/** Reads the TALLY_ENDPOINT build setting; both fields are empty when no receiver is set. */
export function readTallyEndpoint(value: string | undefined): { endpoint: string; origin: string };

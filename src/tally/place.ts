// Which of the seventeen places a time zone name is counted under
// (docs/TALLY-CONTRACT.md § 2, "Places"). A pure lookup in the generated table: no clock,
// storage or browser here. The table and how it is made: place-table.ts and
// tools/tally-places/.
import { PLACES } from './contract.js';
import { PLACE_ZONES } from './place-table.js';

export type Place = (typeof PLACES)[number];

let byName: ReadonlyMap<string, Place> | undefined;

/** Name → place, built from the table's one line per place the first time it is asked for. */
function names(): ReadonlyMap<string, Place> {
  byName ??= new Map(
    PLACES.flatMap((place) =>
      (Object.hasOwn(PLACE_ZONES, place) ? (PLACE_ZONES[place] ?? '') : '')
        .split(' ')
        .map((name) => [name, place] as const),
    ),
  );
  return byName;
}

/**
 * The place of a browser time zone such as `Europe/Lisbon`, by its whole name and exact
 * letter case. A name the table does not hold is `other`: a zone with no country (`UTC`),
 * Antarctica, a name newer than the table, and anything that is not a zone name.
 */
export function placeOf(timeZone: string): Place {
  return names().get(timeZone) ?? 'other';
}

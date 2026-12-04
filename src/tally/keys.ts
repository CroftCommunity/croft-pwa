// The one place a storage key or lock name begins. Everything the library stores for an
// app sits under `tally:<app>`; a build given a storage name sits under
// `tally:<app>:<name>` instead, so two builds served from one origin (a PR preview beside
// the published site) never read each other's counts, choice or remembered page.

/** Lower-case letters, digits and hyphens, starting with a letter or digit; at most 32. */
const STORAGE_NAME_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;

/**
 * What every stored key and the lock name start with. With no name it is `tally:<app>`,
 * the keys browsers already hold. A name that is not usable throws: a build that meant to
 * keep its counts apart must not fall back to the shared keys in silence.
 */
export function storagePrefix(app: string, storageName?: string): string {
  if (storageName === undefined) return `tally:${app}`;
  if (!STORAGE_NAME_RE.test(storageName)) {
    throw new Error(`tally: the storage name must be 1 to 32 lower-case letters, digits or hyphens, got ${JSON.stringify(storageName)}`);
  }
  return `tally:${app}:${storageName}`;
}

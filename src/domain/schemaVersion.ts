/**
 * The snapshot schema version the app writes today.
 *
 * Lives alone, with no imports, so BOTH runtimes can read it: the browser via
 * state/migrations.ts, and the Node-side store (db/) which refuses to import a
 * JSON file it would have to migrate. Bump it in the same commit as the
 * migration step that produces the new shape.
 */
export const CURRENT_SCHEMA_VERSION = 13;

/**
 * Which plan this DOCUMENT holds: the live one, or a scenario.
 * docs/design/2026-12-scenarios.md, "Scenario mode: the live save path is
 * unreachable", is the design; this is the latch it rests on.
 *
 * WHY A DOCUMENT-WIDE LATCH. The editors write the one module-scope store
 * (`useStore`), and src/state/persistence.ts saves that store to the LIVE plan.
 * A scenario is edited by loading its plan into the same store, so the one
 * thing that must never happen is the live save path seeing it. Rather than
 * trust every caller to check a mode, the save path checks this latch itself,
 * and the latch cannot be lowered: once a document has held a scenario it is a
 * scenario document until it is unloaded. A full page load is the only way
 * back to the live plan, and it gives a fresh module graph with the latch down.
 *
 * TWO DIRECTIONS, both refused:
 *   * a scenario document reaching live code (a soft navigation to a cockpit
 *     page): persistence refuses to adopt, save, sync or arm autosave, and
 *     StateProvider reloads the page so the cockpit boots in a fresh document;
 *   * a live document reaching the scenario editor (a soft navigation the
 *     other way): `enterScenarioDocument` refuses once the live store has been
 *     armed, and the editor reloads the page instead of loading the scenario
 *     over a store that live autosave is subscribed to.
 *
 * NO STATE BUT TWO FLAGS. Nothing here imports the store or persistence, so
 * both can import it without a cycle.
 */

let scenarioId: string | null = null;
let liveArmed = false;

/**
 * Latch this document onto a scenario. False, and nothing latched, when the
 * live plan has already been booted or saved from this document: the caller
 * must reload instead.
 */
export function enterScenarioDocument(id: string): boolean {
  if (liveArmed) return false;
  scenarioId = id;
  return true;
}

/** True once this document has held a scenario. Never goes back to false. */
export function inScenarioDocument(): boolean {
  return scenarioId !== null;
}

/** The scenario this document holds, or null in a live document. */
export function scenarioDocumentId(): string | null {
  return scenarioId;
}

/**
 * Persistence calls this when it boots or arms the live plan. From then on the
 * document may not become a scenario document.
 */
export function markLiveArmed(): void {
  liveArmed = true;
}

/** True once the live plan has been booted or armed in this document. */
export function isLiveArmed(): boolean {
  return liveArmed;
}

/** What the save line says if the live path is ever reached from a scenario document. */
export const SCENARIO_DOCUMENT_REFUSAL =
  'This window is editing a scenario, so it never saves to the live plan. ' +
  'Leave the scenario to edit the live plan.';

/** Tests only: put the latch down. Never called by the app. */
export function resetScenarioModeForTests(): void {
  scenarioId = null;
  liveArmed = false;
}

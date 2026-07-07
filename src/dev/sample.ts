import { quarterKeyOf, weeksInQuarter } from '../engine';
import { useStore } from '../state/store';
import { buildWO04Q3State } from './wo04';
import { buildQ3CockpitState } from './dataset';

/**
 * Loads a realistic single-engagement dataset for manual QA / first-look demos:
 * ~6 resources across skills, full Q1+Q2 2026 staffing, three projects (one
 * spanning both quarters), demand by skill/month, two SOWs, and quarter
 * commitments that produce both a credit and a debit. Overwrites current state.
 */
export function loadSampleData(): void {
  const api = useStore.getState();
  api.resetToSeed();
  const data = useStore.getState().data;
  const cfg = data.fiscalConfig;
  const id = (n: string) => data.skillProfiles.find((p) => p.name === n)!.id;
  const de = id('Data Eng');
  const sme = id('SME');
  const fn = id('Functional');
  const dl = id('Delivery Lead');
  const dv = id('Data Viz');

  const sow1 = api.addSow({ name: 'SOW1', value: 500000, notes: 'Core platform' });
  const sow2 = api.addSow({ name: 'SOW2', value: 250000, notes: 'Change & adoption' });

  const alice = api.addResource({ name: 'Alice', skillProfileId: dl, resourceClass: 'Baseline', active: true });
  const bob = api.addResource({ name: 'Bob', skillProfileId: de, resourceClass: 'Baseline', active: true });
  const carol = api.addResource({ name: 'Carol', skillProfileId: de, resourceClass: 'Flex', active: true });
  const dan = api.addResource({ name: 'Dan', skillProfileId: fn, resourceClass: 'Baseline', active: true });
  const eve = api.addResource({ name: 'Eve', skillProfileId: dv, resourceClass: 'Flex', active: true });
  const sam = api.addResource({ name: 'Sam', skillProfileId: sme, resourceClass: 'Flex', active: true });

  const q1 = quarterKeyOf('2026-01', cfg);
  const q2 = quarterKeyOf('2026-04', cfg);
  const weeks = [...weeksInQuarter(q1, cfg), ...weeksInQuarter(q2, cfg)].map((w) => w.weekKey);
  const alloc = (rid: string, pct: number) => weeks.forEach((wk) => api.setAllocation(rid, wk, pct));
  alloc(alice.id, 50);
  alloc(bob.id, 100);
  alloc(carol.id, 80);
  alloc(dan.id, 100);
  alloc(eve.id, 60);
  alloc(sam.id, 40);

  const pA = api.addProject({ name: 'Data Platform', sowId: sow1.id, priced: true, startMonth: '2026-01', endMonth: '2026-06' });
  const pB = api.addProject({ name: 'Exec Dashboards', sowId: sow1.id, priced: true, startMonth: '2026-01', endMonth: '2026-03' });
  const pC = api.addProject({ name: 'Change Program', sowId: sow2.id, priced: false, startMonth: '2026-04', endMonth: '2026-06' });

  const months1 = ['2026-01', '2026-02', '2026-03'];
  const months2 = ['2026-04', '2026-05', '2026-06'];

  [...months1, ...months2].forEach((m) => api.upsertDemandLine({ projectId: pA.id, skillProfileId: de, monthKey: m, fte: 2, demandClass: 'Baseline' }));
  [...months1, ...months2].forEach((m) => api.upsertDemandLine({ projectId: pA.id, skillProfileId: dl, monthKey: m, fte: 0.5, demandClass: 'Baseline' }));
  months2.forEach((m) => api.upsertDemandLine({ projectId: pA.id, skillProfileId: sme, monthKey: m, fte: 1, demandClass: 'Flex' }));

  months1.forEach((m) => api.upsertDemandLine({ projectId: pB.id, skillProfileId: dv, monthKey: m, fte: 1, demandClass: 'Flex' }));
  months1.forEach((m) => api.upsertDemandLine({ projectId: pB.id, skillProfileId: de, monthKey: m, fte: 1, demandClass: 'Flex' }));

  months2.forEach((m) => api.upsertDemandLine({ projectId: pC.id, skillProfileId: fn, monthKey: m, fte: 2, demandClass: 'Baseline' }));
  months2.forEach((m) => api.upsertDemandLine({ projectId: pC.id, skillProfileId: sme, monthKey: m, fte: 0.5, demandClass: 'Flex' }));

  api.setCommitment(q1, 500000);
  api.setCommitment(q2, 450000);
}

/** Load the WO.04 Q3 team roster into the store (replaces current state). */
export function loadWO04Q3(): void {
  useStore.getState().replaceAll(buildWO04Q3State());
}

/** Load the full Q3 cockpit — WO.04 supply + WO.05/06 demand (replaces state). */
export function loadQ3Cockpit(): void {
  useStore.getState().replaceAll(buildQ3CockpitState());
}

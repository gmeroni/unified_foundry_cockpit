// Cockpit — supply/demand KPI tiles, the skill x month gap heatmap, the biggest
// deficits.
//
// This shape is all five route segments: a re-export, and nothing else. The view
// is unchanged and carries 'use client' itself, so a page adds no behaviour of
// its own — which is the point. Anything a route needs beyond its view (metadata,
// segment config, a loading boundary) belongs here and there is deliberately
// none of it yet.
export { default } from '@/views/Cockpit';

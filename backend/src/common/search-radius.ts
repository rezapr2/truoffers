import type { PipelineStage } from 'mongoose';

export const METRES_PER_MILE = 1609.344;

/**
 * How far from a visitor's postcode a takeaway is still shown, and its new offers still announced to app users
 * (platform/nearby-alerts.service.ts), unless an admin gave it its own distance.
 */
export const DEFAULT_SEARCH_RADIUS_MILES = 4;
export const MIN_SEARCH_RADIUS_MILES = 0.5;
export const MAX_SEARCH_RADIUS_MILES = 50;

/**
 * Aggregation stages (they must come first) for the takeaways shown to a visitor at `point` ([lng, lat]): those whose
 * own search radius reaches it, nearest first, each with its `distanceMeters`. `withinMeters` is the visitor's own
 * limit, when they chose one (the app's distance slider): it can only narrow the results.
 */
export function shownNear(point: [number, number], query: Record<string, unknown>, withinMeters = Infinity): PipelineStage[] {
  return [
    {
      $geoNear: {
        near: { type: 'Point', coordinates: point },
        distanceField: 'distanceMeters',
        maxDistance: Math.min(withinMeters, MAX_SEARCH_RADIUS_MILES * METRES_PER_MILE),
        query,
        spherical: true,
      },
    },
    { $match: { $expr: { $lte: ['$distanceMeters', { $multiply: [{ $ifNull: ['$searchRadiusMiles', DEFAULT_SEARCH_RADIUS_MILES] }, METRES_PER_MILE] }] } } },
  ];
}

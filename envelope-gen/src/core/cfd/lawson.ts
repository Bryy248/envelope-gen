// #011: pedestrian wind comfort classes shown under the pointer in the studio plan.
/**
 * #011: pedestrian wind comfort by the Lawson (LDDC) classes, applied to the mean speed as a simple screen (Lawson
 * uses the speed exceeded 5 % of the time; estimate).
 */
export const lawson = (v: number): string =>
  v < 4 ? 'comfortable for sitting' : v < 6 ? 'standing' : v < 8 ? 'strolling' : v < 10 ? 'walking' : 'uncomfortable';

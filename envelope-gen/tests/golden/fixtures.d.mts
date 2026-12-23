export function mulberry32(seed: number): () => number;
export const PRESET_NAMES: string[];
export const TYPES: string[];
export const CITIES: number[];
export const ORIENTS: number[];
export function physicsScenarios(): {
  id: string;
  preset: number | null;
  type: string;
  city: number;
  az: number;
  extra?: Record<string, unknown>;
}[];
export function syntheticEPW(): string;
export function syntheticImage(): { w: number; h: number; rgb: number[] };
export const CAL_TEXT: string;

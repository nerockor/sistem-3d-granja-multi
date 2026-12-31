import type { CanDispenserConfig } from './types';

export const DEFAULT_CAN_DISPENSER_CONFIG: CanDispenserConfig = {
  presetId: 'std-355',
  canDiameterMm: 66.0,
  canHeightMm: 122.0,
  clearanceMm: 1.0,
  wallThicknessMm: 3.0,
  topExposeMm: 18,
  tabCount: 6,
  bottomRetentionMm: 1.2,
  topRetentionMm: 0.8,
  bottomTabLengthMm: 36,
  midSupportEnabled: true,
  midSupportHeightMm: 133,
  midRetentionMm: 1.2,
  decorMode: 'smooth',
};

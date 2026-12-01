/**
 * The zustand document store (section 6 of `docs/PLAN.md`): React Flow
 * `nodes`/`edges`, selection, calc state and result. Stub; implemented in
 * T8. Later tasks consume this store and do not change its shape, except
 * T12.
 */
import { create } from 'zustand';

interface FluidStore {
  /** Placeholder flag so the store has a real field before T8 lands. */
  ready: boolean;
}

export const useFluidStore = create<FluidStore>(() => ({
  ready: false,
}));

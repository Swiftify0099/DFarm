import { create } from 'zustand';

interface BuyerFavoritesState {
  keys: Record<string, boolean>;
  toggleFavorite: (key: string) => void;
  isFavorite: (key: string) => boolean;
}

export const useBuyerFavoritesStore = create<BuyerFavoritesState>((set, get) => ({
  keys: {},
  toggleFavorite: (key) =>
    set((state) => ({
      keys: {
        ...state.keys,
        [key]: !state.keys[key],
      },
    })),
  isFavorite: (key) => Boolean(get().keys[key]),
}));

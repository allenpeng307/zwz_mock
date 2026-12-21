import type { PublicUser } from '@satmock/contracts';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

type AuthState = {
  token: string | null;
  user: PublicUser | null;
  setSession: (token: string, user: PublicUser) => void;
  setToken: (token: string) => void;
  clear: () => void;
};

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setSession: (token, user) => set({ token, user }),
      setToken: (token) => set({ token }),
      clear: () => set({ token: null, user: null }),
    }),
    { name: 'satmock.auth' }
  )
);

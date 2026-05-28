import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface User {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: string;
  avatarUrl?: string;
}

interface AuthState {
  token: string | null;
  user: User | null;
  setAuth: (token: string, user: User) => void;
  setToken: (token: string) => void;
  setUser: (user: User) => void;
  clearAuth: () => void;
  logout: () => void;
  isAdmin: () => boolean;
  isRequester: () => boolean;
  isDesigner: () => boolean;
  isDesignLeader: () => boolean;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      setAuth: (token, user) => set({ token, user }),
      setToken: (token) => set({ token }),
      setUser: (user) => set({ user }),
      clearAuth: () => set({ token: null, user: null }),
      logout: () => set({ token: null, user: null }),
      isAdmin: () => get().user?.role === 'admin',
      isRequester: () => get().user?.role === 'requester',
      isDesigner: () => get().user?.role === 'designer',
      isDesignLeader: () => get().user?.role === 'design_leader',
    }),
    { name: 'auth-storage' }
  )
);

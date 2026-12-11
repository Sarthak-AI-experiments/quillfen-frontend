"use client";

import { create } from "zustand";

export type DrawerKind = "lead" | "company" | "candidate" | "task" | "cadence" | "meeting" | "person";

interface DrawerState {
  open: { kind: DrawerKind; id: string } | null;
  openDrawer: (kind: DrawerKind, id: string) => void;
  closeDrawer: () => void;
}

export const useDrawer = create<DrawerState>((set) => ({
  open: null,
  openDrawer: (kind, id) => set({ open: { kind, id } }),
  closeDrawer: () => set({ open: null }),
}));

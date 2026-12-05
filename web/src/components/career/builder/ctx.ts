import { createContext, useContext } from 'react';
import type { Application, Doc, Store } from './model';

export type View =
  | { v: 'library' } | { v: 'trash' } | { v: 'apps' }
  | { v: 'doc'; id: string; tab?: string };

export interface BuilderCtx {
  store: Store;
  setStore: (fn: (s: Store) => Store) => void;
  /** Patch one document (stamps updatedAt). */
  updateDoc: (id: string, fn: (d: Doc) => Doc) => void;
  addDoc: (d: Doc, open?: boolean | string) => void;
  updateApp: (id: string, fn: (a: Application) => Application) => void;
  savedAt: Date | null;
  saveError: boolean;
  /** Account sync: loading · saving · synced · offline · error (+ a message for the last two). */
  sync: import('./tools').SyncState;
  syncMsg: string;
  nav: (v: View) => void;
  toast: (text: string, undo?: () => void) => void;
  /** Go to a studio page outside the builder (dashboard, editor…). */
  goStudio: (s: 'dashboard' | 'role' | 'sync') => void;
  /** The resume that is the member's main CV (masterCV, profile, Jobs), if one is chosen. */
  mainId: string | null;
  /** Make a resume the main CV: it replaces the master CV and the profile now, and its
   *  later edits keep syncing there. Resolves false if the save failed. */
  makeMain: (id: string) => Promise<boolean>;
  /** The Save button: save the workspace now and, for the main CV, the profile too. */
  saveDoc: (id: string) => Promise<{ ok: boolean; everywhere: boolean }>;
}
export const Ctx = createContext<BuilderCtx | null>(null);
export function useBuilder(): BuilderCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useBuilder must be used inside <ResumeBuilder>');
  return v;
}

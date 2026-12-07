// One confirmation popup for the whole app, replacing window.confirm.
//   if (!(await confirmDialog({ title: 'Delete job?', message: '…', danger: true }))) return;
// <ConfirmHost/> is mounted once (main.tsx). The popup traps focus, closes on Escape
// (= cancel), and can show extra content (an email preview, a note field) via `body`.
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';

export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  /** Extra content under the message, e.g. a preview or form fields. */
  body?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Wide layout for previews. */
  wide?: boolean;
}
interface Pending extends ConfirmOptions { id: number; resolve: (ok: boolean) => void }

let queue: Pending[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => queue;

/** Ask the user to confirm; resolves true on confirm, false on cancel / Escape / backdrop. */
export function confirmDialog(opts: ConfirmOptions | string): Promise<boolean> {
  const o = typeof opts === 'string' ? { title: opts } : opts;
  return new Promise((resolve) => {
    queue = [...queue, { ...o, id: ++seq, resolve }];
    emit();
  });
}

function settle(id: number, ok: boolean) {
  const p = queue.find((x) => x.id === id);
  queue = queue.filter((x) => x.id !== id);
  emit();
  p?.resolve(ok);
}

export function ConfirmHost() {
  const q = useSyncExternalStore(subscribe, snapshot, snapshot);
  const cur = q[0];
  if (!cur) return null;
  return <ConfirmModal key={cur.id} p={cur} />;
}

function ConfirmModal({ p }: { p: Pending }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const node = ref.current;
    node?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); settle(p.id, false); return; }
      if (e.key !== 'Tab' || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select, textarea')].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const a = items[0]!;
      const z = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [p.id]);
  return (
    <div className="cfm" data-testid="confirm-dialog">
      <div className="cfm__scrim" onClick={() => settle(p.id, false)} />
      <div ref={ref} className={`cfm__box${p.wide ? ' cfm__box--wide' : ''}`} role="alertdialog" aria-modal="true" aria-labelledby={`cfm-t-${p.id}`} aria-describedby={p.message ? `cfm-m-${p.id}` : undefined}>
        <h2 id={`cfm-t-${p.id}`} className="cfm__title">{p.title}</h2>
        {p.message && <div id={`cfm-m-${p.id}`} className="cfm__msg">{p.message}</div>}
        {p.body && <div className="cfm__body">{p.body}</div>}
        <div className="cfm__actions">
          <button type="button" className="cfm__btn" onClick={() => settle(p.id, false)} data-autofocus={p.danger ? true : undefined} data-testid="confirm-cancel">{p.cancelLabel ?? 'Cancel'}</button>
          <button type="button" className={`cfm__btn ${p.danger ? 'cfm__btn--danger' : 'cfm__btn--primary'}`} 
            onClick={() => settle(p.id, true)} data-autofocus={p.danger ? undefined : true} data-testid="confirm-ok">{p.confirmLabel ?? (p.danger ? 'Delete' : 'Confirm')}</button>
        </div>
      </div>
    </div>
  );
}

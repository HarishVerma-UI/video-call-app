import { lazy, useState, type ComponentType } from 'react';

/**
 * A screen that is downloaded only when it is first shown (its own JS file).
 * `preload()` starts the download early; once it has finished, the screen
 * renders straight away with no loading state, so a screen preloaded before
 * the first render (see main.tsx) never flashes a spinner.
 */
export type LazyPage<P> = ComponentType<P> & { preload: () => Promise<unknown> };

export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>): LazyPage<P> {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<ComponentType<P>> | null = null;
  const preload = () =>
    (pending ??= load().then(
      (c) => (loaded = c),
      (err) => {
        pending = null; // a failed download (bad network) can be retried
        throw err;
      },
    ));
  const Lazy = lazy(() => preload().then((c) => ({ default: c })));
  function Page(props: P) {
    // Chosen once per mount, so the screen never remounts (and loses its state)
    // when the download finishes.
    const [C] = useState<ComponentType<P>>(() => loaded ?? (Lazy as unknown as ComponentType<P>));
    return <C {...props} />;
  }
  return Object.assign(Page, { preload });
}

/** Shown in place of a screen while its file downloads. */
export function PageLoading() {
  return (
    <div className="page-loading" role="status" aria-busy="true" aria-label="Loading">
      <span className="page-loading__spinner" aria-hidden="true" />
    </div>
  );
}

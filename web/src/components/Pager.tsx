// Page controls for long lists in the main app: "21–40 of 312  ‹ Page 2 / 16 ›".
// Renders nothing when everything fits on one page.

export function Pager({ page, limit, total, onPage, label = 'Pages', testId }: {
  page: number; limit: number; total: number; onPage: (p: number) => void; label?: string; testId?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  const from = (page - 1) * limit + 1;
  const to = Math.min(total, page * limit);
  const go = (p: number) => {
    onPage(Math.min(pages, Math.max(1, p)));
  };
  return (
    <nav className="pager" aria-label={label} data-testid={testId}>
      <span className="pager__range">{from}–{to} of {total}</span>
      <div className="pager__btns">
        <button type="button" className="pager__btn" onClick={() => go(page - 1)} disabled={page <= 1} aria-label="Previous page">‹</button>
        <span className="pager__n" aria-current="page">Page {page} / {pages}</span>
        <button type="button" className="pager__btn" onClick={() => go(page + 1)} disabled={page >= pages} aria-label="Next page" data-testid={testId ? `${testId}-next` : undefined}>›</button>
      </div>
    </nav>
  );
}

// Path checks for the public pages. Kept apart from the pages themselves so the
// router can decide what to show without downloading every page.

/** Public CV links: /cv/<slug> or /<mobile number>. */
export function publicCvSlug(pathname: string): string | null {
  return pathname.match(/^\/cv\/([a-z0-9-]{3,40})\/?$/)?.[1] ?? pathname.match(/^\/(\d{7,15})\/?$/)?.[1] ?? null;
}

/** Privacy Policy and Terms of Service. */
export const isLegalPath = (p: string) => /^\/(privacy|terms)\/?$/.test(p);

/** A shared job posting: /jobs/<id>. */
export function publicJobId(pathname: string): string | null {
  return pathname.match(/^\/jobs\/([^/]+)\/?$/)?.[1] ?? null;
}

export type LandingRouteId =
  | 'home' | 'cv-builder' | 'ats-checker' | 'experts' | 'mock-interviews' | 'jobs' | 'community'
  | 'job-seekers' | 'recruiters' | 'public-cv-link';
export interface LandingRoute { path: string; title: string; description: string; keywords: string[]; crumb: string; appWhenSignedIn?: boolean }
export const SITE_NAME: string;
export const LANDING_ROUTES: Record<LandingRouteId, LandingRoute>;
export function routeFromPath(pathname: string): string | null;
export function isLandingPath(pathname: string): boolean;
export function appWhenSignedIn(pathname: string): boolean;
export function pathForRoute(id: string): string;
export function applyRouteMeta(id: string): void;

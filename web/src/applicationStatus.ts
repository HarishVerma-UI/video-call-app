// One set of words for the hiring pipeline, used by job seekers, recruiters and admins.
import { APPLICATION_STATUSES, type ApplicationStatus } from '@vca/shared';

export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  applied: 'Applied', viewed: 'Application viewed', shortlisted: 'Shortlisted', interview: 'Interview', on_hold: 'On hold', offer: 'Offer', hired: 'Selected', rejected: 'Not selected',
};
/** aa-pill tone in the consoles. */
export const STATUS_PILL: Record<ApplicationStatus, string> = {
  applied: 'muted', viewed: 'muted', shortlisted: 'recruiter', interview: 'warn', on_hold: 'warn', offer: 'good', hired: 'good', rejected: 'crit',
};
export const STATUS_OPTIONS: [ApplicationStatus, string][] = APPLICATION_STATUSES.map((s) => [s, STATUS_LABEL[s]]);
export const statusLabel = (s: string) => STATUS_LABEL[s as ApplicationStatus] ?? s;
export const statusPill = (s: string) => STATUS_PILL[s as ApplicationStatus] ?? 'muted';

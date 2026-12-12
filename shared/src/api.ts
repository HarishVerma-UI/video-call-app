import type { ChatMessage } from './protocol';

// Tiny typed client for the server's REST API, shared by web and mobile.

export type UserRole = 'member' | 'recruiter' | 'super_admin';

/** Normalize any stored/legacy role string ('user'→member, 'admin'→super_admin). */
export function normalizeRole(role?: string | null): UserRole {
  if (role === 'super_admin' || role === 'admin') return 'super_admin';
  if (role === 'recruiter') return 'recruiter';
  return 'member';
}
export const isSuperAdmin = (role?: string | null): boolean => normalizeRole(role) === 'super_admin';
export const isRecruiter = (role?: string | null): boolean => normalizeRole(role) === 'recruiter';
/** Recruiters and super-admins — anyone with a back-office dashboard. */
export const isStaff = (role?: string | null): boolean => {
  const r = normalizeRole(role);
  return r === 'recruiter' || r === 'super_admin';
};
export const ROLE_LABEL: Record<UserRole, string> = { member: 'Job Seeker', recruiter: 'Talent Partner', super_admin: 'Super Admin' };

export interface RecruiterApplication {
  status: 'pending' | 'approved' | 'rejected';
  company: string;
  website: string;
  reason: string;
  requestedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  /** 'super_admin' opens the platform console, 'recruiter' the talent dashboard; others are 'member'. */
  role?: UserRole;
  /** false for accounts created via social login only (they can add a password). */
  hasPassword?: boolean;
  /** OAuth provider when the account was created via social login, else null. */
  provider?: string | null;
  recruiterApplication?: RecruiterApplication | null;
  /** Talent-partner features switched on by an admin. */
  permissions?: TalentPermission[];
  createdAt: string;
  lastLoginAt?: string | null;
}

export interface CallRecord {
  id: string;
  roomId: string;
  startedAt: string;
  endedAt: string;
  durationSec: number;
  /** Names of the people you were with. */
  with: string[];
}

export interface ChatSummary {
  roomId: string;
  lastActiveAt: string;
  lastMessage: { userId: string; name: string; text: string; ts: number } | null;
  /** Who is in the call right now. */
  inCall: { userId: string; name: string }[];
}

/** /api/auth/email-code/verify for an email with no account yet. */
export interface EmailSignupNeeded { needsSignup: true; email: string; ticket: string }

export interface AuthResponse {
  user: AuthUser;
  token: string;
  expiresAt: string;
}

/** Which social sign-in buttons the server has configured. */
export type Providers = Record<string, boolean>;

export interface RoomInfo {
  roomId: string;
  participants: number;
  /** Names of the people in the call now. */
  people?: string[];
  maxPeers: number;
  full: boolean;
}

/** Error from the API, with per-field messages when the server sent them. */
// --- professional network ---
export type ConnectionState = 'self' | 'connected' | 'pending_outgoing' | 'pending_incoming' | 'none';

export interface Experience {
  title: string;
  company: string;
  start: string;
  end: string;
  description: string;
  /** Optional per-role tech/tools line, e.g. "Angular 18, Module Federation, Agentic AI". */
  stack?: string;
}
export interface Education {
  school: string;
  degree: string;
  year: string;
}

export interface Profile {
  userId: string;
  /** On connection lists: signed in with the app open right now. */
  online?: boolean;
  name: string;
  headline: string;
  location: string;
  skills: string[];
  mentor: boolean;
  mentee: boolean;
  focusAreas: string[];
  hasPhoto: boolean;
  photoUrl: string | null;
  connection: ConnectionState;
  updatedAt: string | null;
  // Public profile details are returned by getProfile; contact, salary, and CV fields
  // are present only when the viewer may see them (self or accepted connection).
  bio?: string;
  email?: string;
  experience?: Experience[];
  education?: Education[];
  mobile?: string;
  expectedSalary?: string;
  mutualConnections?: number;
  openToReferrals?: boolean;
  hasCv?: boolean;
  cvName?: string;
  /** Your own CV's storage key (only on your own profile; used to undo a CV upload). */
  cvKey?: string;
  cvUrl?: string | null;
  /** When the profile CV last changed (your own profile only). */
  cvUpdatedAt?: string | null;
}

/** A CV uploaded for one job, read by the server (POST /api/cv/analyze-for-job). */
export interface CvForJob {
  /** The stored file: pass it to applyToJob as `tempCvId`. */
  tempCvId: string;
  fileName: string;
  contentType: string;
  previewUrl: string | null;
  parsed: ParsedCv;
}
/** A mentor suggested for CV prep in the apply popup. */
export interface CvPrepMentor {
  userId: string; name: string; headline: string; photoUrl: string | null;
  skills: string[]; matchedSkills: string[];
  rating: { avg: number | null; count: number }; sessionsDone: number;
  price: MentorPrice | null; verified: boolean; nextSlot: string | null;
}
/** How CV prep mentors are chosen: one picked by an admin, or CV mentors in turn. */
export interface CvPrepConfig { mode: 'rotate' | 'pick'; mentorId: string; pool: { userId: string; name: string }[] }
export interface ApplyInput {
  /** Cover note (`note` is the older name). */
  coverNote?: string; note?: string;
  /** Send the CV on your profile. */
  useDefaultCv?: boolean;
  /** A CV uploaded for this job (from analyzeCvForJob). */
  tempCvId?: string;
  /** Make that upload your profile CV too. */
  setAsDefault?: boolean;
  /** The ATS match you saw for the CV you send (0-100). */
  atsScore?: number | null;
  /** A CV rendered and uploaded by the app (kind 'cv'). */
  cvKey?: string; cvName?: string;
}

/** Full candidate profile shown to staff in the people directory (read-only). */
export interface DirectoryProfile {
  headline: string;
  location: string;
  mobile: string;
  bio: string;
  expectedSalary: string;
  skills: string[];
  experience: Experience[];
  education: Education[];
  cvName: string;
  cvUrl: string | null;
}
export interface AdminUser extends AuthUser {
  profile?: DirectoryProfile | null;
}
/** A member as seen in the recruiter's read-only people directory. */
export interface DirectoryUser extends AuthUser {
  profile?: DirectoryProfile | null;
}

/** Best-effort fields parsed from an uploaded CV, for the member to review. */
export interface ParsedCv {
  name: string;
  email: string;
  phone: string;
  location: string;
  headline: string;
  /** The CV's Summary / Profile / About section — used as the profile bio. */
  summary: string;
  skills: string[];
  experience: Experience[];
  education: Education[];
  /** Detected professional domain (tech, sales, hr, …); '' when undetermined. */
  category?: JobCategory | '';
  /** True when little usable text was found (e.g. a scanned/image PDF). */
  lowConfidence: boolean;
}

/** A CV being built in the AI chat (same shape the Resume page edits). */
export interface CvDraft {
  name: string; title: string; email: string; phone: string; location: string;
  summary: string; skills: string[]; experience: Experience[]; education: Education[];
}
export interface CvChatMessage { role: 'user' | 'assistant'; text: string }
/** A CV published at <app>/<number> (the CV's phone, digits only). */
/** Your published CV link: /cv/<handle> (handle null = an older /<mobile number> link). */
export interface PublishedCv { slug: string; handle: string | null; template: string; showContact: boolean; hasDesign: boolean; updatedAt: string }
/** What anyone sees at a public CV link. `resume` = a New CV design (rendered as designed). */
export interface PublicCv { cv: CvDraft; template: string; resume?: unknown | null; showContact: boolean; updatedAt: string }
export interface HandleCheck { handle: string; available: boolean; problem: string }
export type WaitlistFeature = 'expert-review' | 'mock-interview';
export interface WaitlistEntry { feature: WaitlistFeature; userId: string; name: string; email: string; at: string }
/** New CV documents, letters and job tracker, synced to your account. */
export interface CareerWorkspace { store: unknown | null; rev: number; updatedAt: string | null }
/** The AI CV builder's master prompt, as the admin console edits it. */
export interface CvPromptSettings {
  prompt: string; isDefault: boolean; updatedAt: string | null; updatedBy: string | null;
  defaultPrompt: string; fixedRules: string; maxChars: number;
}
export interface CvChatReply { reply: string; progress: number; suggestions: string[]; cv: CvDraft }

export interface PostComment {
  id: string;
  userId: string;
  name: string;
  text: string;
  ts: number;
}
export interface Post {
  id: string;
  authorId: string;
  authorName: string;
  authorPhotoUrl: string | null;
  text: string;
  imageUrl: string | null;
  likeCount: number;
  likedByMe: boolean;
  comments: PostComment[];
  createdAt: string | null;
}

export interface Ad {
  id: string;
  title: string;
  body: string;
  imageKey?: string | null;
  imageUrl: string | null;
  linkUrl: string;
  active: boolean;
  createdAt: string | null;
}

// --- mentors: directory, 1:1 sessions, Mentor Studio ---
export type MentorCategory = 'cv' | 'ai' | 'frontend' | 'backend';
export const MENTOR_CATEGORIES: Record<MentorCategory, string> = { cv: 'CV Builder', ai: 'AI Coach', frontend: 'Frontend', backend: 'Backend' };
export const MENTOR_CATEGORY_IDS = Object.keys(MENTOR_CATEGORIES) as MentorCategory[];
export interface MentorCard {
  userId: string;
  name: string;
  headline: string;
  location: string;
  skills: string[];
  hasPhoto: boolean;
  photoUrl: string | null;
  tracks: MentorCategory[];
  rating: { avg: number | null; count: number };
  sessionsDone: number;
  /** Open start times (ISO), soonest first. */
  nextSlots: string[];
  isMe: boolean;
  /** Set by an admin; null when not set yet. */
  price?: MentorPrice | null;
  /** Blue tick, turned on by an admin. */
  verified?: boolean;
}
/** amount 0 = free. label e.g. "₹1,499 / session" or "Free". */
export interface MentorPrice { amount: number; currency: string; label: string }
/** The AI job assistant's draft (fields of a job post). */
export interface JobAiDraft {
  title: string; company: string; category: JobCategory; type: JobType; experience: JobExperience;
  country: string; remote: boolean; salaryMin: number | null; salaryMax: number | null; salaryCurrency: string;
  description: string; requirements: string[]; skills: string[];
}
export interface JobAiReply { reply: string; suggestions: string[]; missing: string[]; ready: boolean; draft: JobAiDraft }
/** Site-wide switches set by an admin. resume: show the Resume section (My CVs, CV builder, AI CV, Tailor my CV). */
export interface SiteSettings {
  resume: boolean;
  /** Job categories where members apply in one click with their profile CV (no apply popup). */
  directApply: JobCategory[];
  /** Live captions and a transcript in video calls (mentor session calls start with it on). */
  callTranscripts: boolean;
  /** An AI report from the transcript after each 1:1 mentor session, emailed to both as a PDF. */
  sessionReports: boolean;
}
/** A candidate email being written with the AI (status email templates). */
export interface MailAiDraft { subject: string; body: string; button: string }
export interface MailAiReply { reply: string; suggestions: string[]; missing: string[]; ready: boolean; draft: MailAiDraft }
export interface MentorReview { stars: number; comment: string; by: string; category: string; at: string }
/** One mentor's full profile page. */
export interface MentorProfileDetail {
  userId: string; name: string; headline: string; location: string; bio: string;
  skills: string[]; focusAreas: string[];
  experience: { title: string; company: string; start?: string; end?: string; description?: string }[];
  education: { school: string; degree?: string; start?: string; end?: string }[];
  photoUrl: string | null;
  tracks: MentorCategory[]; accepting: boolean; nextSlots: string[];
  rating: { avg: number | null; count: number; breakdown: number[] };
  sessionsDone: number; mentees: number; acceptRate: number | null; memberSince: string | null;
  googleMeet: boolean; price: MentorPrice | null; verified?: boolean; reviews: MentorReview[]; isMe: boolean;
}
export interface AdminMentorRow {
  userId: string; name: string; headline: string; tracks: MentorCategory[]; accepting: boolean;
  openSlots: number; sessionsDone: number; upcoming: number; rating: number | null; googleMeet: boolean; price: MentorPrice | null;
  verified: boolean; tz: string;
}
export interface MentorGoogleStatus { configured: boolean; connected: boolean; email: string | null; connectedAt: string | null }
export type MentorSessionStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'completed' | 'expired';
export interface MentorRating { stars: number; comment: string }
export interface MentorSession {
  id: string;
  /** Which side the viewer is on. */
  as: 'mentor' | 'mentee' | 'admin';
  status: MentorSessionStatus;
  category: MentorCategory;
  categoryLabel: string;
  startAt: string;
  durationMin: number;
  goal: string;
  roomId: string;
  joinUrl: string;
  /** 'google' = Google Meet (meetUrl once the mentor accepts); 'huddlex' = the in-app room. */
  meetProvider?: 'google' | 'huddlex';
  meetUrl?: string | null;
  mentorId: string;
  mentorName: string;
  mentorHeadline: string;
  menteeId: string;
  menteeName: string;
  menteeHeadline: string;
  menteeSkills: string[];
  ats: number | null;
  createdAt: string | null;
  completedAt: string | null;
  cancelledBy: 'mentor' | 'mentee' | null;
  /** Lines in the call transcript (huddlex video room only). */
  transcriptLines?: number;
  /** The AI session report, once the session is done. */
  report?: { status: 'pending' | 'ready' | 'failed' | 'skipped'; generatedAt: string | null; reason: string } | null;
  /** ratings.mentor = the mentee's rating of the mentor; ratings.mentee = the mentor's rating of the mentee. */
  ratings: { mentor: MentorRating | null; mentee: MentorRating | null };
  reminderSent?: boolean;
}
export interface MentorSettings { tracks: MentorCategory[]; accepting: boolean; slots: string[]; tz: string }
/** The AI report of a 1:1 mentor session (written from the call transcript). */
export interface SessionReport {
  title: string;
  overview: string;
  menteeGoal: string;
  topics: { topic: string; summary: string }[];
  guidance: { advice: string; why: string; how: string }[];
  actionItems: { owner: 'mentee' | 'mentor' | 'both'; task: string; when: string }[];
  strengths: string[];
  improve: string[];
  resources: string[];
  issues: { raisedBy: string; issue: string; outcome: string }[];
  quotes: { speaker: string; quote: string }[];
  nextSteps: string;
  /** False when the server has no AI key: a plain record with the transcript. */
  byAi: boolean;
  generatedAt: string;
}
export interface SessionTranscriptLine { name: string; role: 'mentor' | 'mentee' | 'guest'; text: string; ts: number }

/** A mentor's availability as an admin sees it (to open slots on their behalf). */
export interface AdminMentorSlots { name?: string; settings: MentorSettings; openSlots: string[]; booked: string[]; emailed?: boolean; opened?: number; closed?: number }
export interface MentorStudio {
  settings: MentorSettings;
  openSlots: string[];
  sessions: MentorSession[];
  stats: { completed: number; pending: number; avgAts: number | null; rating: { avg: number | null; count: number } };
  /** Set by an admin. */
  price?: MentorPrice | null;
}
export interface MenteeDetail {
  userId: string;
  name: string;
  headline: string;
  location: string;
  bio: string;
  skills: string[];
  experience: { title?: string; company?: string; start?: string; end?: string }[];
  education: { school?: string; degree?: string }[];
  ats: number | null;
  cvName: string;
  cvUrl: string | null;
}
export interface AdminCvProfileInput {
  name: string;
  email: string;
  role?: 'member' | 'recruiter';
  mentor?: boolean;
  headline?: string;
  bio?: string;
  location?: string;
  mobile?: string;
  skills?: string[];
  experience?: Experience[];
  education?: Education[];
  /** Email the member that their profile is ready and how to sign in. */
  sendWelcome?: boolean;
}
export interface AdminMentorSessions {
  sessions: MentorSession[];
  total: number;
  page: number;
  limit: number;
  summary: { total: number; byStatus: Partial<Record<MentorSessionStatus, number>>; avgMentorRating: number | null; avgMenteeRating: number | null; mentors: number };
}

export interface Notification {
  id: string;
  kind: 'like' | 'comment' | 'call' | 'application' | 'mentor';
  actorId: string;
  actorName: string;
  postId: string | null;
  /** For an 'application' notification: the job whose application moved. */
  jobId?: string | null;
  /** For a 'call' notification: the room to join. */
  roomId?: string | null;
  text: string;
  read: boolean;
  ts: number;
}

export interface DmMessage {
  id: string;
  from: string;
  fromName: string;
  to: string;
  text: string;
  /** Present on a call message: the room to join. */
  roomId?: string | null;
  ts: number;
}
export interface Conversation {
  other: string;
  profile: Profile;
  last: DmMessage;
}

// --- jobs & careers ---
// Shared job/CV domain taxonomy. 'non-tech' is the legacy catch-all, shown as
// "Other"; every other key is a specific professional domain. The CV parser
// classifies an uploaded resume into one of these, and jobs carry the same set,
// so a resume and the jobs board speak one language.
export type JobCategory =
  | 'tech' | 'data' | 'design' | 'product'
  | 'sales' | 'marketing' | 'hr' | 'finance'
  | 'operations' | 'support' | 'telecalling' | 'non-tech';

/** The taxonomy in display order, with human labels. Drives every category menu. */
export const JOB_CATEGORIES: { value: JobCategory; label: string }[] = [
  { value: 'tech', label: 'Tech' },
  { value: 'data', label: 'Data & Analytics' },
  { value: 'design', label: 'Design & UX' },
  { value: 'product', label: 'Product & Project' },
  { value: 'sales', label: 'Sales & BizDev' },
  { value: 'marketing', label: 'Marketing' },
  { value: 'hr', label: 'HR & Recruiting' },
  { value: 'finance', label: 'Finance & Accounting' },
  { value: 'operations', label: 'Operations' },
  { value: 'support', label: 'Customer Support' },
  { value: 'telecalling', label: 'Telecalling & BPO' },
  { value: 'non-tech', label: 'Other' },
];

const JOB_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  JOB_CATEGORIES.map((c) => [c.value, c.label]),
);
/** Human label for a category key; unknown/empty falls back to "Other". */
export function jobCategoryLabel(c: string | null | undefined): string {
  return JOB_CATEGORY_LABELS[String(c || '')] ?? 'Other';
}

export type JobType = 'full-time' | 'part-time' | 'contract' | 'internship';
export type JobExperience = 'entry' | 'mid' | 'senior' | 'lead';
/** Extra tools an admin can turn on for one talent partner. */
export type TalentPermission = 'talent.search' | 'talent.stats' | 'talent.create' | 'talent.templates';
export const TALENT_PERMISSIONS: { id: TalentPermission; label: string; hint: string }[] = [
  { id: 'talent.search', label: 'Query builder search', hint: 'Advanced Talent Pool search with rules and saved queries' },
  { id: 'talent.stats', label: 'Stats', hint: 'Dashboard KPIs, funnel and weekly applications' },
  { id: 'talent.create', label: 'Create candidates', hint: 'Add candidates and apply them to jobs' },
  { id: 'talent.templates', label: 'Custom email templates', hint: 'Edit the status emails candidates receive' },
];
/** Super admins have every talent-partner feature. */
export const hasTalentPermission = (u: { role?: string; permissions?: string[] } | null | undefined, p: TalentPermission) =>
  !!u && (u.role === 'super_admin' || u.role === 'admin' || (u.role === 'recruiter' && (u.permissions ?? []).includes(p)));
/** The hiring pipeline, in order; 'rejected' = not selected (at any stage). */
export type ApplicationStatus = 'applied' | 'viewed' | 'shortlisted' | 'interview' | 'on_hold' | 'offer' | 'hired' | 'rejected';
export const APPLICATION_STATUSES: ApplicationStatus[] = ['applied', 'viewed', 'shortlisted', 'interview', 'on_hold', 'offer', 'hired', 'rejected'];
export type StatusCounts = Record<ApplicationStatus, number>;

export interface Job {
  id: string;
  title: string;
  company: string;
  category: JobCategory;
  country: string;
  type: JobType;
  experience: JobExperience;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string;
  remote: boolean;
  description: string;
  requirements: string[];
  skills: string[];
  active: boolean;
  /** External application URL. When set, "apply" opens this instead of the in-app flow. */
  applyUrl: string;
  /** Where the job came from, e.g. "Remotive" or "Posted by admin". */
  source: string;
  /** User id of the recruiter/admin who posted this job. */
  postedBy?: string;
  /** Display name of the poster. */
  postedByName?: string;
  createdAt: string | null;
  /** 0–100 fit for the signed-in viewer, from skill overlap (list/detail only). */
  matchScore?: number;
  /** Which of the viewer's skills matched this job. */
  matchedSkills?: string[];
  /** Whether the signed-in viewer has already applied. */
  appliedByMe?: boolean;
  /** How many people applied (admin views only). */
  applicantCount?: number;
  /** How many people applied (public job list). */
  applicants?: number;
}

export interface JobApplication {
  id: string;
  jobId: string;
  userId: string;
  userName: string;
  note: string;
  status: ApplicationStatus;
  createdAt: string | null;
  /** File name of the CV sent with this application ('' = the profile CV was used). */
  cvName?: string;
  /** Link to that CV (Talent Partner and admin views; falls back to the profile CV). */
  cvUrl?: string | null;
  /** The job, included in "my applications". */
  job?: Job;
  /** The applicant's profile, included in the admin applicants list. */
  profile?: Profile;
  /** ATS match the applicant saw for the CV they sent (0-100). */
  atsScore?: number;
  /** Applied from the public site without an account: how to reach them. */
  guest?: { email: string; phone: string };
  /** A talent partner put this candidate forward. */
  addedBy?: { id: string; name: string } | null;
}

/** The email a candidate would get for a status change (preview). */
export interface StatusEmailPreview {
  to: string;
  subject: string;
  text: string;
  /** False when the template is switched off: nothing is sent. */
  enabled: boolean;
  source: 'partner' | 'admin' | 'default';
}
export interface StatusTemplate {
  enabled: boolean;
  subject: string;
  body: string;
  button: string;
  label: string;
  /** Changed from the default (admin) or the partner's own version. */
  custom: boolean;
}
export interface StatusTemplatesResponse {
  templates: Record<ApplicationStatus, StatusTemplate>;
  tags: string[];
  mailConfigured: boolean;
}

/** Talent Pool query builder. */
export type TalentQueryField = 'skills' | 'experience' | 'readiness' | 'location' | 'headline' | 'text' | 'has_cv' | 'mentor' | 'joined' | 'app_status';
export interface TalentRule { field: TalentQueryField; op: string; value: string | number | boolean }
export interface TalentQuery { rules: TalentRule[]; match: 'all' | 'any'; sort?: 'readiness' | 'newest' | 'experience' }
export interface SavedTalentQuery extends TalentQuery { id: string; name: string; at: string }
export interface TalentResult extends DirectoryUser { readiness: number; years: number }

/** Result of a Quick Apply from the public site. */
export interface QuickApplyResult {
  /** Job ids the CV was sent to. */
  applied: string[];
  /** Jobs that take applications on the company's own site. */
  external: { jobId: string; title: string; company: string; applyUrl: string }[];
  /** Job ids that are closed or gone. */
  missing: string[];
}

/** Admin bulk email: someone on the platform who can be picked as a recipient. */
export interface BulkAudienceUser {
  id: string;
  email: string;
  name: string;
  role: 'member' | 'recruiter' | 'super_admin';
  headline: string;
  skills: string[];
  mentor: boolean;
  unsubscribed: boolean;
  createdAt?: string;
}
export interface BulkRecipientInput { email: string; name?: string; userId?: string }
export interface BulkMessage { name?: string; template?: string; from?: string; subject: string; body: string; ctaLabel?: string; ctaUrl?: string }
export type BulkRecipientStatus = 'queued' | 'sent' | 'failed' | 'skipped';
export interface BulkRecipient {
  email: string;
  name: string;
  userId?: string;
  status: BulkRecipientStatus;
  error?: string;
  sentAt?: string;
  opens?: number;
  firstOpenAt?: string;
  lastOpenAt?: string;
  clicks?: number;
  lastClickAt?: string;
  unsubscribedAt?: string;
}
export interface BulkCampaign {
  id: string;
  name: string;
  template?: string;
  subject: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
  from?: string;
  status: 'sending' | 'done' | 'stopped';
  createdAt: string;
  finishedAt?: string;
  createdByName?: string;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  opened: number;
  opens: number;
  clicked: number;
  clicks: number;
  unsubscribed: number;
  recipients?: BulkRecipient[];
}
export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'won' | 'lost';
/** A Request Talent enquiry from the public site. */
export interface Lead {
  id: string;
  name: string;
  email: string;
  company: string;
  phone: string;
  service: string;
  roles: string;
  message: string;
  status: LeadStatus;
  note: string;
  at: string;
  updatedAt: string;
}
export interface EnquiryInput {
  name: string;
  email: string;
  company: string;
  phone?: string;
  service: string;
  roles?: string;
  message: string;
  consent: boolean;
  /** Honeypot: leave empty. */
  website?: string;
}

/** Fields an admin supplies to create or edit a job. */
export interface JobInput {
  title: string;
  company: string;
  category?: JobCategory;
  country?: string;
  type?: JobType;
  experience?: JobExperience;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string;
  remote?: boolean;
  description?: string;
  requirements?: string[];
  skills?: string[];
  active?: boolean;
  applyUrl?: string;
  source?: string;
}

/** Applicant funnel + jobs summary for a recruiter's dashboard. */
export interface RecruiterDashboard {
  jobCount: number;
  /** null unless an admin turned on stats for this partner. */
  funnel: ({ total: number } & StatusCounts) | null;
  statsLocked?: boolean;
  /** Applications per week, last 8 weeks (with stats). */
  weekly?: { weekStart: string; count: number }[];
  jobs: (Job & { statusCounts?: StatusCounts })[];
  recentApplicants: JobApplication[];
}

/** Filters for the jobs board. */
export interface JobFilters {
  q?: string;
  category?: JobCategory | '';
  country?: string;
  type?: JobType | '';
  experience?: JobExperience | '';
  remote?: boolean;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  fields: Record<string, string>;
  retryAfterSec?: number;
  /** The raw error body (e.g. a 409 carries the newer copy to merge). */
  body: any;
  constructor(status: number, body: any) {
    super(body?.error ?? (status === 0 ? 'Could not reach the server. Check your connection.' : `Request failed (${status})`));
    this.status = status;
    this.code = body?.code;
    this.fields = body?.fields ?? {};
    this.retryAfterSec = body?.retryAfterSec;
    this.body = body;
  }
}

export interface ActiveRoom {
  roomId: string;
  participants: { userId: string; name: string }[];
}

export interface AdminStats {
  totalUsers: number;
  byRole: { member: number; recruiter: number; super_admin: number };
  recentSignups: number;
  recentLogins: number;
  dailyActivity: { day: string; count: number }[];
  /** 12-month cumulative user growth for the admin dashboard. */
  userGrowth: { label: string; total: number }[];
  activeCalls: { rooms: number; participants: number };
  activeRooms: ActiveRoom[];
  /** People signed in with the app open right now. */
  online?: { count: number; users: { userId: string; name: string }[] };
  uptimeSec: number;
  // Platform (jobs & applications) metrics.
  jobsTotal: number;
  jobsActive: number;
  jobsByCategory: Record<JobCategory, number>;
  applicationsTotal: number;
  applicationsByStatus: StatusCounts;
  kpis?: AdminKpis;
}
/** Extra dashboard KPIs; a field is missing when its store isn't available. */
export interface AdminKpis {
  signups30d: number; activeToday: number; active30d: number;
  mentors?: number; jobReady?: number; withCv?: number;
  jobsNew7d?: number; jobsExternal?: number; applications7d?: number; applicants?: number; hireRate?: number | null;
  leads?: { total: number; open: number };
  sessions?: { total: number; upcoming: number; completed: number; avgRating: number | null };
}
export interface AdminUserActivity {
  jobsPosted: (Job & { applicantCount: number })[];
  applications: { id: string; jobId: string; title: string; company: string; status: ApplicationStatus; createdAt: string | null; addedBy: string | null }[];
  mentoring: { asMentor: number; asMentee: number; recent: { id: string; with: string; as: 'mentor' | 'mentee'; status: MentorSessionStatus; startAt: string }[] } | null;
}

/** Admin console content-list rows. */
export interface AdminPost extends Post {
  likeCount: number;
  commentCount: number;
}
export interface AdminComment {
  id: string;
  userId: string;
  name: string;
  text: string;
  ts: number;
  postId: string;
  postAuthor: string;
  postExcerpt: string;
}
export interface AdminConnection {
  pair: string;
  from: { id: string; name: string };
  to: { id: string; name: string };
  status: 'pending' | 'accepted';
  createdAt: string;
  updatedAt: string;
}
export interface AdminApplication extends JobApplication {
  jobTitle: string;
  company: string;
  jobCategory: string;
}

/** One entry in the platform audit log. */
export type AuditCategory = 'auth' | 'content' | 'jobs' | 'admin' | 'system';
export interface AuditEvent {
  id: string;
  actorId: string | null;
  actorName: string;
  action: string;
  category: AuditCategory;
  target: string;
  meta: string;
  ts: number;
}

/** A recruiter in the super-admin directory, with their posting activity. */
export interface RecruiterSummary extends AuthUser {
  jobCount: number;
  applicantCount: number;
}

export interface ApiClient {
  register(input: {
    name: string;
    email: string;
    password: string;
    profile?: {
      headline?: string;
      location?: string;
      expectedSalary?: string;
      mobile?: string;
      skills?: string[];
      experience?: Experience[];
      education?: Education[];
    };
    applyAsRecruiter?: boolean;
    recruiterApplication?: { company: string; website?: string; reason: string };
    /** Required: the person confirmed they are 18+ and agree to the Terms and Privacy Policy. */
    consent: boolean;
  }): Promise<AuthResponse>;
  login(input: { email: string; password: string; mode?: 'user' | 'recruiter' }): Promise<AuthResponse>;
  /** Email a 6-digit sign-in code. `devCode` only outside production when no mail provider is set. */
  emailCode(input: { email: string }): Promise<{ ok: boolean; expiresInSec: number; devCode?: string }>;
  /** Check the code: signs an existing account in, or returns a sign-up ticket for a new email. */
  verifyEmailCode(input: { email: string; code: string; mode?: 'user' | 'recruiter' }): Promise<AuthResponse | EmailSignupNeeded>;
  /** Create a passwordless account for an email proven by `ticket`. */
  emailSignup(input: Omit<Parameters<ApiClient['register']>[0], 'email' | 'password'> & { ticket: string }): Promise<AuthResponse>;
  me(): Promise<{ user: AuthUser }>;
  /** Change name and/or email (email needs currentPassword). Returns a fresh token. */
  updateProfile(input: { name?: string; email?: string; currentPassword?: string }): Promise<AuthResponse>;
  /** Change password (or set a first one: no currentPassword). Returns a fresh token; other devices are signed out on a change. */
  changePassword(input: { currentPassword?: string; newPassword: string }): Promise<AuthResponse>;
  /** Request a password reset. Always resolves the same way; `resetUrl` is only present in dev/demo without email. */
  forgotPassword(input: { email: string }): Promise<{ ok: boolean; message: string; resetUrl?: string }>;
  /** Finish a reset with the emailed token. Returns a fresh token (signs the member in). */
  resetPassword(input: { token: string; password: string }): Promise<AuthResponse>;
  /** Which social sign-in providers are configured on the server. */
  providers(): Promise<{ providers: Providers }>;

  // --- admin dashboard (admin role only) ---
  adminListUsers(input?: { page?: number; limit?: number; search?: string; role?: UserRole | '' }): Promise<{ users: AdminUser[]; total: number; page: number; limit: number }>;
  adminCreateUser(input: { name: string; email: string; password: string; role?: UserRole }): Promise<{ user: AuthUser }>;
  adminUpdateUser(id: string, patch: { name?: string; email?: string; role?: UserRole; password?: string; recruiterApplicationStatus?: 'approved' | 'rejected'; permissions?: TalentPermission[] }): Promise<{ user: AuthUser }>;
  adminDeleteUser(id: string): Promise<{ ok: boolean; id: string }>;
  adminStats(): Promise<AdminStats>;
  adminUserActivity(userId: string): Promise<AdminUserActivity>;
  adminListRecruiters(): Promise<{ recruiters: RecruiterSummary[] }>;
  adminListRecruiterRequests(): Promise<{ requests: AuthUser[] }>;
  /** Paginated audit log (super-admin only). */
  adminAudit(opts?: { category?: AuditCategory; page?: number; limit?: number }): Promise<{ events: AuditEvent[]; total: number; page: number; limit: number }>;
  adminBulkDeleteUsers(ids: string[]): Promise<{ ok: boolean; deleted: number }>;
  adminBulkDeleteJobs(ids: string[]): Promise<{ ok: boolean; deleted: number }>;
  adminListPosts(opts?: { page?: number; limit?: number; search?: string }): Promise<{ posts: AdminPost[]; total: number; page: number; limit: number }>;
  adminListComments(opts?: { page?: number; limit?: number; search?: string }): Promise<{ comments: AdminComment[]; total: number; page: number; limit: number }>;
  adminListConnections(opts?: { page?: number; limit?: number; status?: 'pending' | 'accepted' | '' }): Promise<{ connections: AdminConnection[]; total: number; page: number; limit: number }>;
  adminListApplications(opts?: { page?: number; limit?: number; search?: string; status?: string }): Promise<{ applications: AdminApplication[]; total: number; page: number; limit: number }>;
  adminBulkDeletePosts(ids: string[]): Promise<{ ok: boolean; deleted: number }>;
  adminDeleteComment(postId: string, commentId: string): Promise<{ ok: boolean }>;

  // --- ads (admin manages; everyone sees active ones in the feed) ---
  ads(): Promise<{ ads: Ad[] }>;
  /** Community stats shown on the home feed. */
  stats(): Promise<{ totalUsers: number; online: number }>;
  /** Your recent like/comment notifications, with the unread count. */
  notifications(): Promise<{ notifications: Notification[]; unread: number }>;
  markNotificationsRead(): Promise<{ ok: boolean }>;
  adminListAds(): Promise<{ ads: Ad[] }>;
  adminCreateAd(input: { title: string; body?: string; linkUrl?: string; imageKey?: string | null; active?: boolean }): Promise<{ ad: Ad }>;
  adminUpdateAd(id: string, patch: { title?: string; body?: string; linkUrl?: string; imageKey?: string | null; active?: boolean }): Promise<{ ad: Ad }>;
  adminDeleteAd(id: string): Promise<{ ok: boolean; id: string }>;

  /** Your recent calls, newest first. */
  calls(): Promise<{ calls: CallRecord[] }>;
  /** Rooms you've been in, latest activity first. */
  chats(): Promise<{ chats: ChatSummary[] }>;
  /** Send to a room's chat without joining the call; people in the call see it live. */
  sendRoomMessage(roomId: string, text: string): Promise<{ message: ChatMessage }>;
  roomInfo(roomId: string): Promise<RoomInfo>;
  /** Saved chat, newest page first in time order; pass `before` (a message ts) for older pages. */
  roomMessages(roomId: string, opts?: { before?: number; limit?: number }): Promise<{ messages: ChatMessage[]; hasMore: boolean }>;

  // --- professional network ---
  myProfile(): Promise<{ profile: Profile }>;
  saveProfile(input: Partial<Profile> & { photoKey?: string; cvKey?: string; cvName?: string }): Promise<{ profile: Profile }>;
  /** Parse an uploaded CV file into profile fields for review (nothing is saved). */
  /** Read a CV. During sign-up pass `ticket` (from verifyEmailCode) instead of being signed in. */
  parseCv(file: Blob, contentType?: string, opts?: { ticket?: string }): Promise<{ parsed: ParsedCv }>;
  /** AI CV builder chat (Gemini, server-side). */
  cvChatStatus(): Promise<{ configured: boolean }>;
  cvChat(input: { messages: CvChatMessage[]; cv: CvDraft }): Promise<CvChatReply>;
  /** Super-admin: the AI CV builder's master prompt. */
  adminCvPrompt(): Promise<CvPromptSettings>;
  adminSaveCvPrompt(prompt: string): Promise<CvPromptSettings>;
  adminResetCvPrompt(): Promise<CvPromptSettings>;
  /** Your public CV link, if published. */
  myPublicCv(): Promise<{ published: PublishedCv | null }>;
  /** Publish (or update) your CV at /cv/<handle>. Phone and email stay hidden unless showContact. */
  publishCv(input: { cv: CvDraft; template: string; handle?: string; showContact?: boolean; resume?: unknown }): Promise<{ published: PublishedCv }>;
  checkCvHandle(handle: string): Promise<HandleCheck>;
  unpublishCv(): Promise<{ published: null }>;
  /** Anyone (no sign-in): the CV published at this handle (or an older number link). */
  publicCv(slug: string): Promise<PublicCv>;
  /** New CV documents synced to your account. A 409 ApiError carries the newer copy in `body`. */
  careerWorkspace(): Promise<CareerWorkspace>;
  saveCareerWorkspace(input: { store: unknown; baseRev: number }): Promise<{ rev: number; updatedAt: string }>;
  myWaitlists(): Promise<{ joined: WaitlistFeature[] }>;
  joinWaitlist(feature: WaitlistFeature): Promise<{ joined: true; feature: WaitlistFeature }>;
  /** Super-admin: every waitlist sign-up, newest first. */
  adminWaitlist(): Promise<{ entries: WaitlistEntry[] }>;
  /** Everything Huddle holds about you (JSON). */
  exportMyData(): Promise<Record<string, unknown>>;
  /** Permanently delete your account and data. `password` is required for password accounts. */
  deleteMyAccount(input: { confirm: 'DELETE'; password?: string }): Promise<{ deleted: true }>;
  /** A shared job, viewable without an account. */
  publicJob(id: string): Promise<{ job: Job }>;
  /** Open jobs for the public /jobs page (no sign-in). */
  publicJobs(q?: string, opts?: { page?: number; limit?: number; remote?: boolean }): Promise<{ jobs: Job[]; total: number; page: number; limit: number; hasMore: boolean }>;
  /** Public site, no account: send one CV file to up to 10 jobs. */
  quickApply(input: { cv: File | Blob; fileName: string; name: string; email: string; phone?: string; jobIds: string[]; consent: boolean }): Promise<QuickApplyResult>;
  /** Public site: Request Talent form. */
  submitEnquiry(input: EnquiryInput): Promise<{ ok: true; id?: string }>;
  adminEnquiries(q?: { status?: string; search?: string; page?: number; limit?: number }): Promise<{ leads: Lead[]; total: number; page: number; limit: number; counts: Record<LeadStatus, number>; services: Record<string, string> }>;
  updateEnquiry(id: string, patch: { status?: LeadStatus; note?: string }): Promise<{ lead: Lead }>;
  bulkMailAudience(): Promise<{ users: BulkAudienceUser[]; senders: string[]; mailConfigured: boolean; perSec: number; maxRecipients: number }>;
  bulkMailTest(msg: BulkMessage): Promise<{ ok: true; to: string }>;
  bulkMailSend(msg: BulkMessage & { recipients: BulkRecipientInput[] }): Promise<{ campaign: BulkCampaign; invalid: number; duplicates: number }>;
  bulkMailCampaigns(page?: number): Promise<{ campaigns: BulkCampaign[]; total: number; page: number; limit: number; mailConfigured: boolean }>;
  bulkMailCampaign(id: string): Promise<{ campaign: BulkCampaign }>;
  bulkMailStop(id: string): Promise<{ campaign: BulkCampaign }>;
  getProfile(userId: string): Promise<{ profile: Profile; posts: Post[] }>;
  searchPeople(opts?: { q?: string; role?: string }): Promise<{ people: Profile[] }>;
  uploadUrl(input: { kind: 'photo' | 'cv' | 'post'; contentType: string }): Promise<{ uploadUrl: string; key: string }>;
  requestConnect(userId: string): Promise<{ status: ConnectionState }>;
  acceptConnect(userId: string): Promise<{ status: ConnectionState }>;
  declineConnect(userId: string): Promise<{ status: ConnectionState }>;
  removeConnect(userId: string): Promise<{ status: ConnectionState }>;
  /** One page of my connections. Search/filter run over all of them; counts are for all. */
  listConnections(opts?: { page?: number; limit?: number; q?: string; filter?: '' | 'mentors' | 'mentees' }): Promise<{ connections: Profile[]; page: number; limit: number; total: number; matched: number; mentors: number; online: number }>;
  listRequests(): Promise<{ requests: Profile[] }>;
  createPost(input: { text: string; imageKey?: string | null }): Promise<{ post: Post }>;
  getFeed(before?: number): Promise<{ posts: Post[] }>;
  likePost(id: string): Promise<{ post: Post }>;
  commentPost(id: string, text: string): Promise<{ post: Post }>;
  deletePost(id: string): Promise<{ ok: boolean }>;
  editPost(id: string, text: string): Promise<{ post: Post }>;
  deleteComment(postId: string, commentId: string): Promise<{ post: Post }>;
  searchPosts(q: string, page?: number): Promise<{ posts: Post[] }>;
  dmThread(userId: string): Promise<{ messages: DmMessage[] }>;
  sendDm(userId: string, text: string): Promise<{ message: DmMessage }>;
  /** Start a call with a connection: posts a call message in the thread and notifies them. */
  startCall(userId: string, roomId: string): Promise<{ ok: boolean; message: DmMessage }>;
  conversations(): Promise<{ conversations: Conversation[] }>;

  // --- jobs & careers ---
  /** Browse active jobs, with a per-viewer match score. */
  jobs(filters?: JobFilters): Promise<{ jobs: Job[]; total: number }>;
  /** A single job's full details (with match score + whether you applied). */
  job(id: string): Promise<{ job: Job }>;
  /** Apply to a job with an optional cover note. */
  /** One application per job (409 `already-applied` after that). See ApplyInput for the CV choices. */
  applyToJob(id: string, input?: ApplyInput): Promise<{ application: JobApplication; defaultCv?: { cvName: string; cvUpdatedAt: string | null } }>;
  /** Upload a CV for one job; the server stores and reads it. */
  analyzeCvForJob(file: File | Blob, fileName: string, jobId: string): Promise<CvForJob>;
  /** Up to `limit` CV prep mentors (empty when there are none). */
  recommendedMentors(skills: string[], limit?: number): Promise<{ mentors: CvPrepMentor[] }>;
  adminCvPrep(): Promise<CvPrepConfig>;
  adminSaveCvPrep(input: { mode: 'rotate' | 'pick'; mentorId?: string }): Promise<CvPrepConfig>;
  /** Jobs you've applied to, newest first, each with its status. */
  myApplications(): Promise<{ applications: JobApplication[] }>;

  // --- jobs admin (admin role only) ---
  adminListJobs(opts?: { page?: number; limit?: number; search?: string; status?: string; category?: string }): Promise<{ jobs: Job[]; total: number; page: number; limit: number }>;
  adminCreateJob(input: JobInput): Promise<{ job: Job }>;
  adminUpdateJob(id: string, patch: Partial<JobInput>): Promise<{ job: Job }>;
  adminDeleteJob(id: string): Promise<{ ok: boolean; id: string }>;
  adminJobApplicants(jobId: string): Promise<{ job: Job; applicants: JobApplication[] }>;
  adminSetApplicationStatus(id: string, status: ApplicationStatus, opts?: { note?: string; notify?: boolean }): Promise<{ application: JobApplication }>;
  /** Bulk-insert jobs (e.g. from the importer). Dedupes by default; pass { dedupe: false } to insert a curated batch verbatim. */
  adminImportJobs(jobs: JobInput[], opts?: { dedupe?: boolean }): Promise<{ created: number; skipped: number }>;

  // --- recruiter (recruiter or super_admin) — scoped to the caller's own jobs ---
  recruiterDashboard(): Promise<RecruiterDashboard>;
  recruiterJobs(opts?: { page?: number; limit?: number; q?: string }): Promise<{ jobs: Job[]; total: number; page: number; limit: number }>;
  recruiterCreateJob(input: JobInput): Promise<{ job: Job }>;
  recruiterUpdateJob(id: string, patch: Partial<JobInput>): Promise<{ job: Job }>;
  jobAiStatus(): Promise<{ configured: boolean }>;
  jobAi(input: { messages: { role: 'user' | 'assistant'; text: string }[]; draft?: Partial<JobAiDraft> }): Promise<JobAiReply>;
  siteSettings(): Promise<SiteSettings>;
  adminSiteSettings(): Promise<SiteSettings>;
  adminSaveSiteSettings(input: Partial<SiteSettings>): Promise<SiteSettings>;
  mailAi(input: { messages: { role: 'user' | 'assistant'; text: string }[]; draft?: Partial<MailAiDraft>; status?: string }): Promise<MailAiReply>;
  recruiterDeleteJob(id: string): Promise<{ ok: boolean; id: string }>;
  recruiterApplicants(jobId: string): Promise<{ job: Job; applicants: JobApplication[] }>;
  recruiterAllApplicants(params?: { page?: number; limit?: number; search?: string; status?: ApplicationStatus | '' }): Promise<{ applicants: JobApplication[]; total: number; page: number; limit: number }>;
  recruiterListUsers(params?: { page?: number; limit?: number; search?: string; role?: UserRole | '' }): Promise<{ users: DirectoryUser[]; total: number; page: number; limit: number }>;
  recruiterSetApplicationStatus(id: string, status: ApplicationStatus, opts?: { note?: string; notify?: boolean }): Promise<{ application: JobApplication }>;
  recruiterPreviewStatus(id: string, status: ApplicationStatus, note?: string): Promise<{ email: StatusEmailPreview | null }>;
  recruiterMarkViewed(id: string): Promise<{ application: JobApplication; changed: boolean }>;
  talentSearch(q: TalentQuery & { page?: number; limit?: number }): Promise<{ users: TalentResult[]; total: number; page: number; limit: number }>;
  talentQueries(): Promise<{ queries: SavedTalentQuery[] }>;
  saveTalentQuery(q: TalentQuery & { name: string }): Promise<{ query: SavedTalentQuery }>;
  deleteTalentQuery(id: string): Promise<{ ok: boolean }>;
  recruiterOpenJobs(q?: string): Promise<{ jobs: Job[]; total: number }>;
  recruiterCreateCandidate(input: AdminCvProfileInput): Promise<{ user: AuthUser; profile: Profile; emailed: boolean }>;
  recruiterAttachCandidateCv(userId: string, file: Blob, contentType: string, fileName: string): Promise<{ profile: Profile }>;
  recruiterApplyCandidate(userId: string, jobIds: string[], note?: string): Promise<{ applied: { id: string; title: string; applicationId: string }[]; skipped: { id: string; reason: 'closed' | 'external' | 'already'; title?: string }[] }>;
  statusTemplates(scope: 'admin' | 'recruiter'): Promise<StatusTemplatesResponse>;
  saveStatusTemplate(scope: 'admin' | 'recruiter', status: ApplicationStatus, t: { enabled: boolean; subject: string; body: string; button: string }): Promise<{ templates: StatusTemplatesResponse['templates'] }>;
  resetStatusTemplate(scope: 'admin' | 'recruiter', status: ApplicationStatus): Promise<{ templates: StatusTemplatesResponse['templates'] }>;
  testStatusTemplate(scope: 'admin' | 'recruiter', t: { status: ApplicationStatus; subject: string; body: string; button: string }): Promise<{ ok: true; to: string }>;

  // --- server logs (admin only) ---
  logs(opts?: { since?: number; level?: string; q?: string; limit?: number }): Promise<{ logs: { id: number; ts: number; level: string; message: string }[] }>;

  // --- mentors ---
  listMentors(opts?: { category?: MentorCategory | ''; q?: string; page?: number; limit?: number }): Promise<{ mentors: MentorCard[]; page: number; limit: number; total: number }>;
  bookMentorSession(input: { mentorId: string; category: MentorCategory; startAt: string; goal?: string; ats?: number | null; tz?: string }): Promise<{ session: MentorSession; emailed: { mentee: boolean; mentor: boolean } }>;
  myMentorSessions(): Promise<{ sessions: MentorSession[] }>;
  mentorSessionAction(id: string, action: 'accept' | 'decline' | 'cancel' | 'complete'): Promise<{ session: MentorSession }>;
  rateMentorSession(id: string, input: { stars: number; comment?: string }): Promise<{ session: MentorSession }>;
  /** The session report and transcript (mentor, mentee or admin). */
  sessionReport(id: string): Promise<{ session: MentorSession; report: SessionReport | null; transcript: SessionTranscriptLine[] }>;
  /** Write the report again (e.g. after it failed). */
  rewriteSessionReport(id: string): Promise<{ session: MentorSession }>;
  /** Download the report PDF or the transcript as text. */
  sessionFile(id: string, kind: 'report.pdf' | 'transcript.txt'): Promise<Blob>;
  /** Admin: delete a session's report and transcript. */
  adminDeleteSessionReport(id: string): Promise<{ session: MentorSession }>;
  mentorStudio(): Promise<MentorStudio>;
  saveMentorSettings(patch: Partial<MentorSettings>): Promise<{ settings: MentorSettings; openSlots: string[] }>;
  mentorMentee(sessionId: string): Promise<{ mentee: MenteeDetail }>;
  mentorProfile(userId: string): Promise<{ mentor: MentorProfileDetail }>;
  mentorGoogle(): Promise<MentorGoogleStatus>;
  mentorGoogleConnect(): Promise<{ url: string }>;
  mentorGoogleDisconnect(): Promise<{ ok: true }>;
  adminMentors(): Promise<{ mentors: AdminMentorRow[]; currencies: string[] }>;
  adminSetMentorPrice(userId: string, input: { amount: number; currency: string }): Promise<{ price: MentorPrice; emailed: boolean }>;
  adminSetMentorVerified(userId: string, verified: boolean): Promise<{ verified: boolean; emailed: boolean }>;
  adminMentorSlots(userId: string): Promise<AdminMentorSlots>;
  adminSaveMentorSlots(userId: string, input: { slots?: string[]; accepting?: boolean }): Promise<AdminMentorSlots>;
  adminCreateFromCv(input: AdminCvProfileInput): Promise<{ user: AuthUser; profile: Profile; emailed: boolean }>;
  adminAttachCv(userId: string, file: Blob, contentType: string, fileName: string): Promise<{ profile: Profile }>;
  adminListMentorSessions(opts?: { page?: number; limit?: number; search?: string; status?: string }): Promise<AdminMentorSessions>;
}

/**
 * @param baseUrl "" for same-origin (web), or "http://192.168.1.10:3001" (mobile)
 * @param getToken returns the current JWT, if signed in
 * @param onUnauthorized called when the server says the token is no longer valid
 */
export function createApi(baseUrl: string, getToken: () => string | null, onUnauthorized?: () => void): ApiClient {
  async function uploadCv(path: string, file: Blob, contentType: string, fileName: string): Promise<{ profile: Profile }> {
    const token = getToken();
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': contentType, 'X-File-Name': encodeURIComponent(fileName), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: file,
      });
    } catch {
      throw new ApiError(0, null);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, data);
    return data as { profile: Profile };
  }
  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = getToken();
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ApiError(0, null);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      // Only an authenticated call failing with 401 means "your session ended".
      if (res.status === 401 && token && !/^\/api\/auth\/login/.test(path)) onUnauthorized?.();
      throw new ApiError(res.status, data);
    }
    return data as T;
  }

  return {
    register: (input) => request('POST', '/api/auth/register', input),
    login: (input) => request('POST', '/api/auth/login', input),
    me: () => request('GET', '/api/auth/me'),
    updateProfile: (input) => request('PATCH', '/api/auth/me', input),
    changePassword: (input) => request('POST', '/api/auth/password', input),
    forgotPassword: (input) => request('POST', '/api/auth/forgot', input),
    emailCode: (input) => request('POST', '/api/auth/email-code', input),
    verifyEmailCode: (input) => request('POST', '/api/auth/email-code/verify', input),
    emailSignup: (input) => request('POST', '/api/auth/email-signup', input),
    resetPassword: (input) => request('POST', '/api/auth/reset', input),
    providers: () => request('GET', '/api/auth/providers'),
    adminListUsers: ({ page = 1, limit = 50, search = '', role = '' } = {}) => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search.trim()) params.set('search', search.trim());
      if (role) params.set('role', role);
      return request('GET', `/api/admin/users?${params}`);
    },
    adminCreateUser: (input) => request('POST', '/api/admin/users', input),
    adminUpdateUser: (id, patch) => request('PATCH', `/api/admin/users/${encodeURIComponent(id)}`, patch),
    adminDeleteUser: (id) => request('DELETE', `/api/admin/users/${encodeURIComponent(id)}`),
    adminStats: () => request('GET', '/api/admin/stats'),
    adminUserActivity: (userId) => request('GET', `/api/admin/users/${encodeURIComponent(userId)}/activity`),
    adminListRecruiters: () => request('GET', '/api/admin/recruiters'),
    adminListRecruiterRequests: () => request('GET', '/api/admin/recruiter-applications'),
    adminAudit: ({ page = 1, limit = 50, category } = {}) => {
      const q = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (category) q.set('category', category);
      return request('GET', `/api/admin/audit?${q}`);
    },
    adminBulkDeleteUsers: (ids) => request('POST', '/api/admin/users/bulk-delete', { ids }),
    adminBulkDeleteJobs: (ids) => request('POST', '/api/admin/jobs/bulk-delete', { ids }),
    adminListPosts: ({ page = 1, limit = 25, search = '' } = {}) => {
      const q = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search.trim()) q.set('search', search.trim());
      return request('GET', `/api/admin/posts?${q}`);
    },
    adminListComments: ({ page = 1, limit = 25, search = '' } = {}) => {
      const q = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search.trim()) q.set('search', search.trim());
      return request('GET', `/api/admin/comments?${q}`);
    },
    adminListConnections: ({ page = 1, limit = 25, status = '' } = {}) => {
      const q = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (status) q.set('status', status);
      return request('GET', `/api/admin/connections?${q}`);
    },
    adminListApplications: ({ page = 1, limit = 25, search = '', status = '' } = {}) => {
      const q = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search.trim()) q.set('search', search.trim());
      if (status) q.set('status', status);
      return request('GET', `/api/admin/applications?${q}`);
    },
    adminBulkDeletePosts: (ids) => request('POST', '/api/admin/posts/bulk-delete', { ids }),
    adminDeleteComment: (postId, commentId) => request('DELETE', `/api/admin/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`),
    ads: () => request('GET', '/api/ads'),
    stats: () => request('GET', '/api/stats'),
    notifications: () => request('GET', '/api/notifications'),
    markNotificationsRead: () => request('POST', '/api/notifications/read', {}),
    adminListAds: () => request('GET', '/api/admin/ads'),
    adminCreateAd: (input) => request('POST', '/api/admin/ads', input),
    adminUpdateAd: (id, patch) => request('PATCH', `/api/admin/ads/${encodeURIComponent(id)}`, patch),
    adminDeleteAd: (id) => request('DELETE', `/api/admin/ads/${encodeURIComponent(id)}`),
    calls: () => request('GET', '/api/calls'),
    chats: () => request('GET', '/api/chats'),
    sendRoomMessage: (roomId, text) => request('POST', `/api/rooms/${encodeURIComponent(roomId)}/messages`, { text }),
    roomInfo: (roomId) => request('GET', `/api/rooms/${encodeURIComponent(roomId)}`),
    roomMessages: (roomId, opts = {}) => {
      const q = new URLSearchParams();
      if (opts.before !== undefined) q.set('before', String(opts.before));
      if (opts.limit !== undefined) q.set('limit', String(opts.limit));
      const qs = q.toString();
      return request('GET', `/api/rooms/${encodeURIComponent(roomId)}/messages${qs ? `?${qs}` : ''}`);
    },
    myProfile: () => request('GET', '/api/profile/me'),
    saveProfile: (input) => request('PUT', '/api/profile', input),
    parseCv: async (file, contentType, opts) => {
      const token = opts?.ticket ? null : getToken();
      let res: Response;
      try {
        res = await fetch(`${baseUrl}/api/profile/cv/parse`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': contentType || (file as { type?: string }).type || 'application/octet-stream',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(opts?.ticket ? { 'X-Signup-Ticket': opts.ticket } : {}),
          },
          body: file,
        });
      } catch {
        throw new ApiError(0, null);
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 401 && token) onUnauthorized?.();
        throw new ApiError(res.status, data);
      }
      return data as { parsed: ParsedCv };
    },
    getProfile: (userId) => request('GET', `/api/profile/${encodeURIComponent(userId)}`),
    searchPeople: (opts = {}) => {
      const q = new URLSearchParams();
      if (opts.q) q.set('q', opts.q);
      if (opts.role) q.set('role', opts.role);
      const qs = q.toString();
      return request('GET', `/api/people${qs ? `?${qs}` : ''}`);
    },
    uploadUrl: (input) => request('POST', '/api/media/upload-url', input),
    cvChatStatus: () => request('GET', '/api/career/cv-chat/status'),
    cvChat: (input) => request('POST', '/api/career/cv-chat', input),
    adminCvPrompt: () => request('GET', '/api/admin/ai/cv-prompt'),
    adminSaveCvPrompt: (prompt) => request('PUT', '/api/admin/ai/cv-prompt', { prompt }),
    adminResetCvPrompt: () => request('DELETE', '/api/admin/ai/cv-prompt'),
    myPublicCv: () => request('GET', '/api/career/public-cv'),
    publishCv: (input) => request('PUT', '/api/career/public-cv', input),
    unpublishCv: () => request('DELETE', '/api/career/public-cv'),
    checkCvHandle: (handle) => request('GET', `/api/career/public-cv/check?handle=${encodeURIComponent(handle)}`),
    careerWorkspace: () => request('GET', '/api/career/workspace'),
    saveCareerWorkspace: (input) => request('PUT', '/api/career/workspace', input),
    myWaitlists: () => request('GET', '/api/waitlist'),
    joinWaitlist: (feature) => request('POST', '/api/waitlist', { feature }),
    adminWaitlist: () => request('GET', '/api/admin/waitlist'),
    exportMyData: () => request('GET', '/api/account/export'),
    deleteMyAccount: (input) => request('DELETE', '/api/account', input),
    publicCv: (slug) => request('GET', `/api/public/cv/${encodeURIComponent(slug)}`),
    publicJob: (id) => request('GET', `/api/public/jobs/${encodeURIComponent(id)}`),
    publicJobs: (q = '', opts = {}) => {
      const sp = new URLSearchParams();
      if (q) sp.set('q', q);
      if (opts.page) sp.set('page', String(opts.page));
      if (opts.limit) sp.set('limit', String(opts.limit));
      if (opts.remote) sp.set('remote', '1');
      const qs = sp.toString();
      return request('GET', `/api/public/jobs${qs ? `?${qs}` : ''}`);
    },
    quickApply: async ({ cv, fileName, name, email, phone, jobIds, consent }) => {
      const fd = new FormData();
      fd.append('name', name);
      fd.append('email', email);
      if (phone) fd.append('phone', phone);
      fd.append('consent', consent ? 'true' : 'false');
      for (const id of jobIds) fd.append('jobIds', id);
      fd.append('cv', cv, fileName);
      let res: Response;
      try {
        res = await fetch(`${baseUrl}/api/public/quick-apply`, { method: 'POST', headers: { Accept: 'application/json' }, body: fd });
      } catch {
        throw new ApiError(0, null);
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new ApiError(res.status, data);
      return data as QuickApplyResult;
    },
    submitEnquiry: (input) => request('POST', '/api/public/enquiries', input),
    adminEnquiries: (q = {}) => {
      const sp = new URLSearchParams();
      for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') sp.set(k, String(v));
      const qs = sp.toString();
      return request('GET', `/api/admin/enquiries${qs ? `?${qs}` : ''}`);
    },
    updateEnquiry: (id, patch) => request('PATCH', `/api/admin/enquiries/${encodeURIComponent(id)}`, patch),
    bulkMailAudience: () => request('GET', '/api/admin/bulk-mail/audience'),
    bulkMailTest: (msg) => request('POST', '/api/admin/bulk-mail/test', msg),
    bulkMailSend: (msg) => request('POST', '/api/admin/bulk-mail/campaigns', msg),
    bulkMailCampaigns: (page = 1) => request('GET', `/api/admin/bulk-mail/campaigns?page=${page}`),
    bulkMailCampaign: (id) => request('GET', `/api/admin/bulk-mail/campaigns/${encodeURIComponent(id)}`),
    bulkMailStop: (id) => request('POST', `/api/admin/bulk-mail/campaigns/${encodeURIComponent(id)}/stop`, {}),
    requestConnect: (userId) => request('POST', `/api/connections/${encodeURIComponent(userId)}/request`, {}),
    acceptConnect: (userId) => request('POST', `/api/connections/${encodeURIComponent(userId)}/accept`, {}),
    declineConnect: (userId) => request('POST', `/api/connections/${encodeURIComponent(userId)}/decline`, {}),
    removeConnect: (userId) => request('DELETE', `/api/connections/${encodeURIComponent(userId)}`),
    listConnections: ({ page = 1, limit = 20, q = '', filter = '' } = {}) => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (q.trim()) params.set('q', q.trim());
      if (filter) params.set('filter', filter);
      return request('GET', `/api/connections?${params}`);
    },
    listRequests: () => request('GET', '/api/connections/requests'),
    createPost: (input) => request('POST', '/api/posts', input),
    getFeed: (before) => request('GET', `/api/feed${before ? `?before=${before}` : ''}`),
    likePost: (id) => request('POST', `/api/posts/${encodeURIComponent(id)}/like`, {}),
    commentPost: (id, text) => request('POST', `/api/posts/${encodeURIComponent(id)}/comments`, { text }),
    deletePost: (id) => request('DELETE', `/api/posts/${encodeURIComponent(id)}`),
    editPost: (id, text) => request('PATCH', `/api/posts/${encodeURIComponent(id)}`, { text }),
    deleteComment: (postId, commentId) => request('DELETE', `/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`),
    searchPosts: (q, page) => {
      const params = new URLSearchParams({ q });
      if (page !== undefined) params.set('page', String(page));
      return request('GET', `/api/posts/search?${params.toString()}`);
    },
    dmThread: (userId) => request('GET', `/api/dm/${encodeURIComponent(userId)}`),
    sendDm: (userId, text) => request('POST', `/api/dm/${encodeURIComponent(userId)}`, { text }),
    startCall: (userId, roomId) => request('POST', `/api/call/${encodeURIComponent(userId)}/invite`, { roomId }),
    conversations: () => request('GET', '/api/dm'),
    jobs: (filters = {}) => {
      const q = new URLSearchParams();
      if (filters.q) q.set('q', filters.q);
      if (filters.category) q.set('category', filters.category);
      if (filters.country) q.set('country', filters.country);
      if (filters.type) q.set('type', filters.type);
      if (filters.experience) q.set('experience', filters.experience);
      if (filters.remote) q.set('remote', '1');
      const qs = q.toString();
      return request('GET', `/api/jobs${qs ? `?${qs}` : ''}`);
    },
    job: (id) => request('GET', `/api/jobs/${encodeURIComponent(id)}`),
    applyToJob: (id, input = {}) => request('POST', `/api/jobs/${encodeURIComponent(id)}/apply`, input),
    analyzeCvForJob: async (file, fileName, jobId) => {
      const fd = new FormData();
      fd.append('jobId', jobId);
      fd.append('file', file, fileName);
      const token = getToken();
      let res: Response;
      try {
        res = await fetch(`${baseUrl}/api/cv/analyze-for-job`, { method: 'POST', headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: fd });
      } catch {
        throw new ApiError(0, null);
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new ApiError(res.status, data);
      return data as CvForJob;
    },
    recommendedMentors: (skills, limit = 2) => request('GET', `/api/mentors/recommended?skills=${encodeURIComponent(skills.join(','))}&limit=${limit}`),
    adminCvPrep: () => request('GET', '/api/admin/mentors/cv-prep'),
    adminSaveCvPrep: (input) => request('PUT', '/api/admin/mentors/cv-prep', input),
    myApplications: () => request('GET', '/api/applications'),
    adminListJobs: ({ page = 1, limit = 25, search = '', status = '', category = '' } = {}) => {
      const q = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search.trim()) q.set('search', search.trim());
      if (status) q.set('status', status);
      if (category) q.set('category', category);
      return request('GET', `/api/admin/jobs?${q}`);
    },
    adminCreateJob: (input) => request('POST', '/api/admin/jobs', input),
    adminUpdateJob: (id, patch) => request('PATCH', `/api/admin/jobs/${encodeURIComponent(id)}`, patch),
    adminDeleteJob: (id) => request('DELETE', `/api/admin/jobs/${encodeURIComponent(id)}`),
    adminJobApplicants: (jobId) => request('GET', `/api/admin/jobs/${encodeURIComponent(jobId)}/applicants`),
    adminSetApplicationStatus: (id, status, opts = {}) => request('PATCH', `/api/admin/applications/${encodeURIComponent(id)}`, { status, ...opts }),
    adminImportJobs: (jobs, opts) => request('POST', '/api/admin/jobs/import', { jobs, dedupe: opts?.dedupe }),
    recruiterDashboard: () => request('GET', '/api/recruiter/dashboard'),
    recruiterJobs: (opts) => {
      if (!opts) return request('GET', '/api/recruiter/jobs');
      const params = new URLSearchParams({ page: String(opts.page ?? 1), limit: String(opts.limit ?? 25) });
      if (opts.q?.trim()) params.set('q', opts.q.trim());
      return request('GET', `/api/recruiter/jobs?${params}`);
    },
    recruiterCreateJob: (input) => request('POST', '/api/recruiter/jobs', input),
    recruiterUpdateJob: (id, patch) => request('PATCH', `/api/recruiter/jobs/${encodeURIComponent(id)}`, patch),
    jobAiStatus: () => request('GET', '/api/recruiter/job-ai'),
    jobAi: (input) => request('POST', '/api/recruiter/job-ai', input),
    mailAi: (input) => request('POST', '/api/recruiter/mail-ai', input),
    siteSettings: () => request('GET', '/api/site-settings'),
    adminSiteSettings: () => request('GET', '/api/admin/site-settings'),
    adminSaveSiteSettings: (input) => request('PUT', '/api/admin/site-settings', input),
    recruiterDeleteJob: (id) => request('DELETE', `/api/recruiter/jobs/${encodeURIComponent(id)}`),
    recruiterApplicants: (jobId) => request('GET', `/api/recruiter/jobs/${encodeURIComponent(jobId)}/applicants`),
    recruiterAllApplicants: ({ page = 1, limit = 25, search = '', status = '' } = {}) => {
      const q = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search.trim()) q.set('search', search.trim());
      if (status) q.set('status', status);
      return request('GET', `/api/recruiter/applicants?${q}`);
    },
    recruiterListUsers: ({ page = 1, limit = 25, search = '', role = '' } = {}) => {
      const q = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search.trim()) q.set('search', search.trim());
      if (role) q.set('role', role);
      return request('GET', `/api/recruiter/users?${q}`);
    },
    recruiterSetApplicationStatus: (id, status, opts = {}) => request('PATCH', `/api/recruiter/applications/${encodeURIComponent(id)}`, { status, ...opts }),
    recruiterPreviewStatus: (id, status, note = '') => request('POST', `/api/recruiter/applications/${encodeURIComponent(id)}/preview`, { status, note }),
    recruiterMarkViewed: (id) => request('POST', `/api/recruiter/applications/${encodeURIComponent(id)}/viewed`, {}),
    talentSearch: (q) => request('POST', '/api/recruiter/talent/search', q),
    talentQueries: () => request('GET', '/api/recruiter/talent/queries'),
    saveTalentQuery: (q) => request('POST', '/api/recruiter/talent/queries', q),
    deleteTalentQuery: (id) => request('DELETE', `/api/recruiter/talent/queries/${encodeURIComponent(id)}`),
    recruiterOpenJobs: (q = '') => request('GET', `/api/recruiter/open-jobs${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`),
    recruiterCreateCandidate: (input) => request('POST', '/api/recruiter/candidates', input),
    recruiterAttachCandidateCv: (userId, file, contentType, fileName) => uploadCv(`/api/recruiter/candidates/${encodeURIComponent(userId)}/cv`, file, contentType, fileName),
    recruiterApplyCandidate: (userId, jobIds, note = '') => request('POST', `/api/recruiter/candidates/${encodeURIComponent(userId)}/apply`, { jobIds, note }),
    statusTemplates: (scope) => request('GET', `/api/${scope}/status-templates`),
    saveStatusTemplate: (scope, status, t) => request('PUT', `/api/${scope}/status-templates/${status}`, t),
    resetStatusTemplate: (scope, status) => request('DELETE', `/api/${scope}/status-templates/${status}`),
    testStatusTemplate: (scope, t) => request('POST', `/api/${scope}/status-templates/test`, t),
    listMentors: ({ category = '', q = '', page = 1, limit = 12 } = {}) => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (category) params.set('category', category);
      if (q.trim()) params.set('q', q.trim());
      const qs = params.toString();
      return request('GET', `/api/mentors${qs ? `?${qs}` : ''}`);
    },
    bookMentorSession: (input) => request('POST', '/api/mentors/book-session', input),
    myMentorSessions: () => request('GET', '/api/mentors/sessions'),
    mentorSessionAction: (id, action) => request('POST', `/api/mentors/sessions/${encodeURIComponent(id)}/${action}`, {}),
    rateMentorSession: (id, input) => request('POST', `/api/mentors/sessions/${encodeURIComponent(id)}/rate`, input),
    sessionReport: (id) => request('GET', `/api/mentors/sessions/${encodeURIComponent(id)}/report`),
    rewriteSessionReport: (id) => request('POST', `/api/mentors/sessions/${encodeURIComponent(id)}/report`, {}),
    sessionFile: async (id, kind) => {
      const token = getToken();
      let res: Response;
      try {
        res = await fetch(`${baseUrl}/api/mentors/sessions/${encodeURIComponent(id)}/${kind}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      } catch {
        throw new ApiError(0, null);
      }
      if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
      return res.blob();
    },
    adminDeleteSessionReport: (id) => request('DELETE', `/api/admin/mentor-sessions/${encodeURIComponent(id)}/report`),
    mentorStudio: () => request('GET', '/api/mentor/studio'),
    saveMentorSettings: (patch) => request('PUT', '/api/mentor/studio/settings', patch),
    mentorMentee: (sessionId) => request('GET', `/api/mentor/sessions/${encodeURIComponent(sessionId)}/mentee`),
    mentorProfile: (userId) => request('GET', `/api/mentors/${encodeURIComponent(userId)}`),
    mentorGoogle: () => request('GET', '/api/mentor/google'),
    mentorGoogleConnect: () => request('POST', '/api/mentor/google/connect', {}),
    mentorGoogleDisconnect: () => request('DELETE', '/api/mentor/google'),
    adminMentors: () => request('GET', '/api/admin/mentors'),
    adminSetMentorPrice: (userId, input) => request('PUT', `/api/admin/mentors/${encodeURIComponent(userId)}/price`, input),
    adminSetMentorVerified: (userId, verified) => request('PUT', `/api/admin/mentors/${encodeURIComponent(userId)}/verified`, { verified }),
    adminMentorSlots: (userId) => request('GET', `/api/admin/mentors/${encodeURIComponent(userId)}/slots`),
    adminSaveMentorSlots: (userId, input) => request('PUT', `/api/admin/mentors/${encodeURIComponent(userId)}/slots`, input),
    adminCreateFromCv: (input) => request('POST', '/api/admin/users/from-cv', input),
    adminAttachCv: (userId, file, contentType, fileName) => uploadCv(`/api/admin/users/${encodeURIComponent(userId)}/cv`, file, contentType, fileName),
    adminListMentorSessions: ({ page = 1, limit = 25, search = '', status = '' } = {}) => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search.trim()) params.set('search', search.trim());
      if (status) params.set('status', status);
      return request('GET', `/api/admin/mentor-sessions?${params}`);
    },
    logs: (opts = {}) => {
      const q = new URLSearchParams();
      if (opts.since !== undefined) q.set('since', String(opts.since));
      if (opts.level) q.set('level', opts.level);
      if (opts.q) q.set('q', opts.q);
      if (opts.limit !== undefined) q.set('limit', String(opts.limit));
      const qs = q.toString();
      return request('GET', `/api/logs${qs ? `?${qs}` : ''}`);
    },
  };
}

/**
 * How complete a professional profile is, 0–100. Used to gate job applications
 * (the backlog's "70% rule") and to show a completeness meter. Weighted so a
 * usefully-complete profile (headline, bio, location, a few skills, one role and
 * one school) reaches 100.
 */
export function profileCompletion(p: Partial<Profile> | null | undefined): number {
  if (!p) return 0;
  let score = 0;
  if ((p.headline ?? '').trim()) score += 15;
  if ((p.bio ?? '').trim()) score += 15;
  if ((p.location ?? '').trim()) score += 10;
  const skills = new Set((p.skills ?? []).map((skill) => skill.trim().toLowerCase()).filter(Boolean)).size;
  score += Math.min(20, skills * 7); // 3+ skills → full 20
  if (p.experience?.some((item) => item.title.trim() || item.company.trim())) score += 20;
  if (p.education?.some((item) => item.school.trim() || item.degree.trim())) score += 10;
  if (p.hasCv) score += 10;
  return Math.min(100, score);
}

export function profileMissingItems(p: Partial<Profile> | null | undefined): string[] {
  if (!p) return ['Headline', 'Bio', 'Location', 'Skills', 'Experience', 'Education', 'CV / Resume'];
  return [
    ...(p.headline?.trim() ? [] : ['Headline']),
    ...(p.bio?.trim() ? [] : ['Bio']),
    ...(p.location?.trim() ? [] : ['Location']),
    ...(new Set((p.skills ?? []).map((skill) => skill.trim().toLowerCase()).filter(Boolean)).size >= 3 ? [] : ['Skills (add 3 or more)']),
    ...(p.experience?.some((item) => item.title.trim() || item.company.trim()) ? [] : ['Experience']),
    ...(p.education?.some((item) => item.school.trim() || item.degree.trim()) ? [] : ['Education']),
    ...(p.hasCv ? [] : ['CV / Resume']),
  ];
}

/** 0–4 score with a label, for the sign-up strength meter. */
export function passwordStrength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!pw) return { score: 0, label: '' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^a-zA-Z0-9]/.test(pw)) score++;
  if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) score = Math.min(score, 1);
  const s = Math.max(1, Math.min(4, score)) as 1 | 2 | 3 | 4;
  return { score: s, label: ['', 'Weak', 'Okay', 'Strong', 'Excellent'][s] };
}

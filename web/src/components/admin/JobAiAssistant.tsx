// "Write with AI" helpers for recruiters, in the corner chat box (AiChatBox):
//   · JobAiAssistant: writes a job post; every answer fills the job form behind it.
//   · MailAiAssistant: writes a candidate email (status templates) in detail.
// Nothing is posted or saved until the recruiter presses Post job / Save.
import type { ApiClient, JobAiDraft, MailAiDraft } from '@vca/shared';
import type { ReactNode } from 'react';
import { AiChatBox } from './AiChatBox';

/** How complete the post is: the parts a good job post needs. */
function jobProgress(d: Partial<JobAiDraft>): number {
  const parts = [
    !!d.title, !!d.company, !!d.country || !!d.remote, d.salaryMin != null || d.salaryMax != null,
    (d.description ?? '').length > 80, (d.requirements ?? []).length > 0, (d.skills ?? []).length > 0,
  ];
  return Math.round((parts.filter(Boolean).length / parts.length) * 100);
}

export function JobAiAssistant({ api, draft, onDraft, children }: {
  api: ApiClient;
  /** What the form has now (sent with each message so the AI edits the real draft). */
  draft: Partial<JobAiDraft>;
  onDraft: (d: JobAiDraft) => void;
  /** The job form, shown on the page behind the chat box. */
  children: ReactNode;
}) {
  return (
    <AiChatBox
      api={api} testId="job-ai" title="huddlex AI Job Writer"
      greeting={'Hi! 👋 I’m your AI job writer. Tell me about the role you’re hiring for: the job title, level and where it’s based.\n\nI’ll ask a few quick questions and write the description, requirements and keywords into the form.'}
      starters={['Senior Angular Developer in Bengaluru, hybrid', 'Remote Node.js backend engineer, 3-5 years', 'UI/UX designer, contract, Pune']}
      ask={(messages) => api.jobAi({ messages, draft })}
      onReply={(r) => onDraft(r.draft)}
      progress={jobProgress(draft)}
      busyText="Writing your job post…" readyText="Draft ready · check the form and post" idleText="Online · the form fills as you answer"
      fine="AI suggestions: check every detail before you post. It won’t invent salaries, benefits or requirements."
    >
      {children}
    </AiChatBox>
  );
}

export function MailAiAssistant({ api, draft, status, onDraft, onClose, children }: {
  api: ApiClient;
  draft: MailAiDraft;
  /** The status this email is sent for, e.g. "Interview". */
  status: string;
  onDraft: (d: MailAiDraft) => void;
  onClose: () => void;
  /** The template editor, shown behind the chat box. */
  children: ReactNode;
}) {
  const progress = Math.round(([!!draft.subject, draft.body.length > 80, draft.body.includes('{{first_name}}')].filter(Boolean).length / 3) * 100);
  return (
    <AiChatBox
      api={api} testId="mail-ai" title="huddlex AI Email Writer" onClose={onClose}
      greeting={`Hi! ✉️ I’ll write the “${status}” email candidates get, in detail: greeting, what happened, next steps and your sign-off.\n\nWhat should it say? For example the tone, or anything specific to include.`}
      starters={['Write it warm and detailed', 'Formal and short', 'Add clear next steps', 'Rewrite what’s there']}
      ask={(messages) => api.mailAi({ messages, draft, status })}
      onReply={(r) => onDraft(r.draft)}
      progress={progress}
      busyText="Writing your email…" readyText="Email ready · check it and save" idleText="Online · the email fills as you answer"
      fine="It uses tags like {{first_name}} and never invents dates or promises. Put specifics in the note when you change a status."
    >
      {children}
    </AiChatBox>
  );
}

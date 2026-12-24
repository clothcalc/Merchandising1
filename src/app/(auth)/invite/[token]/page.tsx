import Link from 'next/link';
import type { Metadata } from 'next';
import { getInvitationByToken } from '@/lib/team/invitations';
import { getCurrentSession } from '@/lib/auth/next';
import { formatDateTime } from '@/lib/dates';
import { acceptInvitationAction, logoutAction } from '@/app/actions/auth';
import { ActionForm } from '@/components/forms/action-form';
import { SubmitButton } from '@/components/forms/submit-button';
import { TextField } from '@/components/forms/fields';

export const metadata: Metadata = { title: 'Workspace invitation' };

const modeLabel: Record<string, string> = {
  FACTORY: 'Factory merchandising',
  BUYING_HOUSE: 'Buying house merchandising'
};

function StatusPanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="w-full max-w-[560px]">
      <div className="gmms-card p-7">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">Workspace invitation</p>
        <h1 className="mt-3 font-display text-[2rem] font-semibold leading-tight tracking-[-0.02em] text-ink">{title}</h1>
        <div className="mt-4 space-y-4 text-sm leading-6 text-muted">{children}</div>
      </div>
    </div>
  );
}

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [invitation, session] = await Promise.all([getInvitationByToken(token), getCurrentSession()]);
  if (!invitation) {
    return (
      <StatusPanel title="This invitation link is not valid">
        <p>Check that you opened the full link from the invitation email, or ask the workspace administrator to send a new invitation.</p>
        <p><Link href="/login" className="font-semibold text-ink underline underline-offset-4">Go to sign in</Link></p>
      </StatusPanel>
    );
  }
  if (invitation.status !== 'PENDING') {
    const messages: Record<string, { title: string; body: string }> = {
      ACCEPTED: { title: 'This invitation has already been accepted', body: 'The invited person can sign in to open the workspace.' },
      REVOKED: { title: 'This invitation was withdrawn', body: 'Ask the workspace administrator if you still need access.' },
      EXPIRED: { title: 'This invitation has expired', body: 'Ask the workspace administrator to send a fresh invitation.' }
    };
    const message = messages[invitation.status] ?? messages.EXPIRED;
    return (
      <StatusPanel title={message.title}>
        <p>{message.body}</p>
        <p><Link href="/login" className="font-semibold text-ink underline underline-offset-4">Go to sign in</Link></p>
      </StatusPanel>
    );
  }
  if (!invitation.acceptanceAllowed) {
    return (
      <StatusPanel title="This invitation cannot be accepted right now">
        <p>The workspace subscription may not currently allow team invitations, or one of the invited roles is no longer available. Contact the workspace administrator and ask them to resend or replace the invitation.</p>
        <p><Link href="/login" className="font-semibold text-ink underline underline-offset-4">Go to sign in</Link></p>
      </StatusPanel>
    );
  }

  const signedInEmailMatches = Boolean(session && session.user.email.toLowerCase() === invitation.email.toLowerCase());
  const signedInAsOther = Boolean(session && !signedInEmailMatches);
  const invitePath = '/invite/' + encodeURIComponent(token);

  return (
    <div className="w-full max-w-[600px] py-2">
      <div className="gmms-card overflow-hidden">
        <div className="border-b border-line bg-surface2 px-6 py-5 sm:px-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-faint">You are invited</p>
          <h1 className="mt-2 font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.02em] text-ink">
            Join {invitation.workspaceName} on GMMS
          </h1>
          <p className="mt-2 text-sm text-muted">
            {invitation.inviterName} invited <span className="font-semibold text-ink">{invitation.email}</span> to a {modeLabel[invitation.workspaceMode] ?? 'merchandising'} workspace.
          </p>
        </div>
        <div className="space-y-6 px-6 py-6 sm:px-8">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="gmms-label">Roles</dt>
              <dd className="mt-1 flex flex-wrap gap-1.5">
                {invitation.roleNames.map((name) => <span key={name} className="gmms-chip normal-case tracking-normal">{name}</span>)}
              </dd>
            </div>
            <div>
              <dt className="gmms-label">Department</dt>
              <dd className="mt-1 text-ink">{invitation.departmentName ?? 'Not assigned yet'}</dd>
            </div>
            <div>
              <dt className="gmms-label">Expires</dt>
              <dd className="mt-1 text-ink">{formatDateTime(invitation.expiresAt, invitation.workspaceTimezone)}</dd>
            </div>
            <div>
              <dt className="gmms-label">Workspace</dt>
              <dd className="mt-1 text-ink">{invitation.workspaceName}</dd>
            </div>
          </dl>
          {invitation.note ? (
            <div className="rounded-md border border-line bg-surface2 px-4 py-3 text-sm leading-6 text-muted">
              <p className="gmms-label">Message from {invitation.inviterName}</p>
              <p className="whitespace-pre-line">{invitation.note}</p>
            </div>
          ) : null}

          {signedInEmailMatches ? (
            <div className="border-t border-line pt-6">
              <p className="mb-4 text-sm text-muted">You are signed in as <span className="font-semibold text-ink">{session?.user.email}</span>.</p>
              <ActionForm action={acceptInvitationAction} name="acceptInvitation" className="space-y-4">
                <input type="hidden" name="token" value={token} />
                <SubmitButton className="gmms-button w-full" pendingText="Joining workspace…">Accept invitation</SubmitButton>
              </ActionForm>
            </div>
          ) : signedInAsOther ? (
            <div className="border-t border-line pt-6">
              <p className="text-sm leading-6 text-muted">
                You are signed in as <span className="font-semibold text-ink">{session?.user.email}</span>, but this invitation is for <span className="font-semibold text-ink">{invitation.email}</span>.
              </p>
              <form action={logoutAction} className="mt-4">
                <input type="hidden" name="next" value={invitePath} />
                <SubmitButton className="gmms-button w-full" pendingText="Signing out…">Sign out and continue with the invited address</SubmitButton>
              </form>
            </div>
          ) : invitation.accountExists ? (
            <div className="border-t border-line pt-6">
              <p className="text-sm leading-6 text-muted">An account already exists for this email address. Sign in to accept the invitation.</p>
              <Link href={'/login?next=' + encodeURIComponent(invitePath)} className="gmms-button mt-4 w-full">Sign in to accept</Link>
            </div>
          ) : (
            <div className="border-t border-line pt-6">
              <h2 className="font-display text-lg tracking-tight text-ink">Create your account and join</h2>
              <p className="mt-1 text-sm leading-6 text-muted">Your email address will be verified by this invitation. You will also receive a private personal workspace.</p>
              <ActionForm action={acceptInvitationAction} name="acceptInvitation" className="mt-5 space-y-4">
                <input type="hidden" name="token" value={token} />
                <TextField name="name" label="Your full name" required autoComplete="name" />
                <TextField name="password" label="Password" type="password" required autoComplete="new-password" hint="At least 10 characters." />
                <TextField name="confirmPassword" label="Confirm password" type="password" required autoComplete="new-password" />
                <SubmitButton className="gmms-button w-full" pendingText="Creating account and joining…">Create account and accept</SubmitButton>
              </ActionForm>
            </div>
          )}
        </div>
      </div>
      <p className="mt-5 text-center text-xs text-muted">
        Wrong invitation? <Link href="/login" className="font-semibold text-ink underline-offset-4 hover:underline">Go to sign in</Link>
      </p>
    </div>
  );
}

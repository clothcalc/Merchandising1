import { getSystemPrisma, type DbClient } from '../prisma';
import { env } from '../env';
import { formatDateTime } from '../dates';

export type MailInput = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  category: string;
  /** Workspace context; when INBOUND_EMAIL_DOMAIN is configured this sets the Reply-To address. */
  workspaceId?: string | null;
  replyTo?: string | null;
};

/**
 * Reply-To address used for inbound association. The workspace id is carried
 * in the local part so the inbound webhook can route a reply to its tenant.
 */
export function replyToForWorkspace(workspaceId: string): string | null {
  const domain = (process.env.INBOUND_EMAIL_DOMAIN ?? '').trim().replace(/^@/, '');
  if (!domain) return null;
  return 'reply+' + workspaceId + '@' + domain;
}

export async function enqueueMail(input: MailInput, db: DbClient = getSystemPrisma()): Promise<void> {
  const replyTo =
    input.replyTo !== undefined
      ? input.replyTo
      : input.workspaceId
        ? replyToForWorkspace(input.workspaceId)
        : null;
  await db.mailOutbox.create({
    data: {
      toEmail: input.to.trim().toLowerCase(),
      subject: input.subject,
      textBody: input.text,
      htmlBody: input.html ?? null,
      category: input.category,
      replyTo
    }
  });
}

function footer(): string {
  return '\n\n— GMMS\nThis message was sent by the Garments Merchandising Management System.';
}

export async function sendVerificationEmail(input: { to: string; name: string; token: string }, db: DbClient = getSystemPrisma()): Promise<void> {
  const link = env.APP_URL + '/verify-email?token=' + encodeURIComponent(input.token);
  await enqueueMail({
    to: input.to,
    subject: 'Verify your GMMS email address',
    category: 'AUTH_EMAIL_VERIFICATION',
    text:
      'Hello ' + input.name + ',\n\n' +
      'Confirm your email address to activate your GMMS account:\n' + link + '\n\n' +
      'This link expires in ' + env.EMAIL_TOKEN_TTL_HOURS + ' hours. If you did not create this account, you can ignore this email.' +
      footer()
  }, db);
}

export async function sendPasswordResetEmail(input: { to: string; name: string; token: string }, db: DbClient = getSystemPrisma()): Promise<void> {
  const link = env.APP_URL + '/reset-password?token=' + encodeURIComponent(input.token);
  await enqueueMail({
    to: input.to,
    subject: 'Reset your GMMS password',
    category: 'AUTH_PASSWORD_RESET',
    text:
      'Hello ' + input.name + ',\n\n' +
      'Use the link below to choose a new password:\n' + link + '\n\n' +
      'This link expires in ' + env.EMAIL_TOKEN_TTL_HOURS + ' hours and can be used once. If you did not request this, ignore this email.' +
      footer()
  }, db);
}

export async function sendInvitationEmail(input: {
  to: string;
  workspaceName: string;
  inviterName: string;
  token: string;
  expiresAt: Date;
  roles: string[];
  note?: string | null;
}, db: DbClient = getSystemPrisma()): Promise<void> {
  const link = env.APP_URL + '/invite/' + encodeURIComponent(input.token);
  await enqueueMail({
    to: input.to,
    subject: 'You are invited to ' + input.workspaceName + ' on GMMS',
    category: 'TEAM_INVITATION',
    text:
      'Hello,\n\n' +
      input.inviterName + ' invited you to join ' + input.workspaceName + ' on the Garments Merchandising Management System.\n\n' +
      'Role: ' + (input.roles.length ? input.roles.join(', ') : 'Team member') + '\n' +
      'Invitation expires: ' + formatDateTime(input.expiresAt) + '\n\n' +
      (input.note ? 'Message: ' + input.note + '\n\n' : '') +
      'Accept the invitation:\n' + link + '\n\n' +
      'If you were not expecting this invitation, you can ignore this email.' +
      footer()
  }, db);
}

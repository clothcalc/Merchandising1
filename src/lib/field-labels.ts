// Human labels for form fields. Server validation messages are turned into
// full sentences ("Password: Use at least 10 characters.") so a user never has
// to hunt for a generic "please check the highlighted fields" banner.

const FIELD_LABELS: Record<string, string> = {
  name: 'Your full name',
  email: 'Work email',
  password: 'Password',
  confirmPassword: 'Confirm password',
  newPassword: 'New password',
  currentPassword: 'Current password',
  companyName: 'Company name',
  accountType: 'Account type',
  mode: 'Operating mode',
  baseCurrency: 'Base currency',
  countryCode: 'Country code',
  timezone: 'Time zone',
  token: 'Link',
  form: 'Form',
  days: 'Trial extension',
  trialEndDate: 'Trial end date',
  role: 'Platform role',
  status: 'Workspace status',
  reason: 'Reason'
};

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? humanizeFieldName(field);
}

function humanizeFieldName(field: string): string {
  const last = field.split('.').pop() ?? field;
  const spaced = last
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!spaced) return 'This field';
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Turns `{ password: 'Use at least 10 characters.' }` into
 * "Password: Use at least 10 characters."
 */
export function describeFieldErrors(fieldErrors: Record<string, string> | undefined): string | null {
  const entries = Object.entries(fieldErrors ?? {}).filter(([, message]) => Boolean(message));
  if (entries.length === 0) return null;
  return entries.map(([field, message]) => fieldLabel(field) + ': ' + message).join(' ');
}

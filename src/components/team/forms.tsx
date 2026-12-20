'use client';

import { ActionForm, type FormAction } from '@/components/forms/action-form';
import {
  CheckboxField,
  CheckboxGroupField,
  FieldError,
  FormSection,
  SelectField,
  TextAreaField,
  TextField
} from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';

export type TeamRoleOption = {
  id: string;
  name: string;
  description: string | null;
  permissionCount: number;
};

export type TeamPermissionGroup = {
  resource: string;
  label: string;
  permissions: Array<{ key: string; name: string; action: string }>;
};

function roleOptions(roles: TeamRoleOption[]) {
  return roles.map((role) => ({
    value: role.id,
    label: role.name,
    description: [role.description, role.permissionCount + (role.permissionCount === 1 ? ' permission' : ' permissions')]
      .filter(Boolean)
      .join(' · ')
  }));
}

export function RoleForm({
  action,
  groups,
  initial,
  submitLabel = 'Save role'
}: {
  action: FormAction;
  groups: TeamPermissionGroup[];
  initial?: { name: string; description: string | null; permissions: string[] };
  submitLabel?: string;
}) {
  return (
    <ActionForm action={action} className="space-y-8">
      <FormSection title="Role identity" description="Use a name the workspace will recognise at invitation and review time.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="name" label="Role name" required defaultValue={initial?.name} placeholder="e.g. Senior merchandiser" />
          <TextField name="description" label="Short description" defaultValue={initial?.description} placeholder="What this role is responsible for" />
        </div>
      </FormSection>
      <FormSection title="Permissions" description="A role can only be granted permissions the person assigning it already holds. Select at least one permission.">
        <FieldError name="permissionKeys" />
        <div className="space-y-4">
          {groups.map((group) => (
            <CheckboxGroupField
              key={group.resource}
              name="permissionKey"
              label={group.label}
              defaultValue={initial?.permissions ?? []}
              options={group.permissions.map((permission) => ({
                value: permission.key,
                label: permission.name,
                description: permission.key
              }))}
            />
          ))}
        </div>
        <FieldError name="permissionKey" />
      </FormSection>
      <div className="border-t border-line pt-6">
        <SubmitButton pendingText="Saving…">{submitLabel}</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function DepartmentForm({
  action,
  initial,
  parentOptions,
  submitLabel = 'Save department'
}: {
  action: FormAction;
  initial?: { name: string; code: string; parentId: string | null; isActive: boolean };
  parentOptions: Array<{ value: string; label: string }>;
  submitLabel?: string;
}) {
  return (
    <ActionForm action={action} className="space-y-8">
      <FormSection title="Department" description="Departments group team members for filtering and future workflow assignment. Codes are unique regardless of case.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="name" label="Department name" required defaultValue={initial?.name} placeholder="e.g. Merchandising" />
          <TextField name="code" label="Code" required defaultValue={initial?.code} placeholder="e.g. MERCH" hint="Letters, numbers, hyphens or underscores." />
          <SelectField
            name="parentId"
            label="Parent department"
            defaultValue={initial?.parentId ?? ''}
            placeholder="No parent department"
            options={parentOptions}
            hint="Optional. Parent departments cannot create a cycle."
          />
        </div>
        <CheckboxField name="isActive" label="Active department" description="Inactive departments stay in history but are not offered for new assignments." defaultChecked={initial?.isActive ?? true} />
      </FormSection>
      <div className="border-t border-line pt-6">
        <SubmitButton pendingText="Saving…">{submitLabel}</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function MemberRolesForm({
  action,
  roles,
  selectedRoleIds,
  hint
}: {
  action: FormAction;
  roles: TeamRoleOption[];
  selectedRoleIds: string[];
  hint?: string;
}) {
  return (
    <ActionForm action={action} className="space-y-4">
      <CheckboxGroupField
        name="roleId"
        label="Assigned roles"
        options={roleOptions(roles)}
        defaultValue={selectedRoleIds}
        hint={hint ?? 'A member keeps the union of permissions from all assigned roles.'}
      />
      <FieldError name="roleIds" />
      <div>
        <SubmitButton pendingText="Saving…" className="gmms-button gmms-button-small">Save roles</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function MemberDepartmentForm({
  action,
  departments,
  selectedDepartmentId
}: {
  action: FormAction;
  departments: Array<{ value: string; label: string }>;
  selectedDepartmentId: string | null;
}) {
  return (
    <ActionForm action={action} className="space-y-4">
      <SelectField
        name="departmentId"
        label="Primary department"
        defaultValue={selectedDepartmentId ?? ''}
        placeholder="No department"
        options={departments}
        hint="Only active departments can be assigned."
      />
      <div>
        <SubmitButton pendingText="Saving…" className="gmms-button gmms-button-small">Save department</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function InviteMemberForm({
  action,
  roles,
  departments,
  allowed,
  blockedMessage
}: {
  action: FormAction;
  roles: TeamRoleOption[];
  departments: Array<{ value: string; label: string }>;
  allowed: boolean;
  blockedMessage?: string;
}) {
  if (!allowed) {
    return (
      <p className="rounded-md border border-line bg-surface2 px-4 py-3 text-sm leading-6 text-muted">
        {blockedMessage ?? 'Invitations are not available for this workspace subscription or your role. Inviting needs team management permission, invitation-capable access, at least one assignable role, and an available licence seat.'}
      </p>
    );
  }
  return (
    <ActionForm action={action} className="space-y-8">
      <FormSection title="Invite a team member" description="The invitation is queued in the local mail outbox and reserves a licence seat until it is accepted, revoked or expires.">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField name="email" label="Work email" type="email" required placeholder="name@company.com" autoComplete="off" />
          <SelectField
            name="departmentId"
            label="Department"
            defaultValue=""
            placeholder="No department"
            options={departments}
            hint="Optional. The invitee receives this or another active department at acceptance."
          />
        </div>
        <CheckboxGroupField name="roleId" label="Roles" options={roleOptions(roles)} hint="Select at least one role you can grant. Multiple roles are combined." />
        <FieldError name="roleIds" />
        <TextAreaField name="note" label="Personal note" rows={3} placeholder="Optional message included in the invitation email." />
      </FormSection>
      <div className="border-t border-line pt-6">
        <SubmitButton pendingText="Inviting…">Send invitation</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function TransferSeatForm({
  action,
  targets
}: {
  action: FormAction;
  targets: Array<{ value: string; label: string }>;
}) {
  return (
    <ActionForm action={action} className="space-y-4">
      <SelectField
        name="targetMembershipId"
        label="Transfer this seat to"
        required
        defaultValue=""
        placeholder="Choose a suspended member"
        options={targets}
        hint="The receiving member becomes active with this seat. Both people are signed out and must sign in again."
      />
      <div>
        <SubmitButton pendingText="Transferring…" className="gmms-button gmms-button-small">Transfer seat</SubmitButton>
      </div>
    </ActionForm>
  );
}
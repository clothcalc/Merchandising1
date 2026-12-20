'use client';

import { ActionForm, type FormAction } from '@/components/forms/action-form';
import {
  CheckboxGroupField,
  FieldError,
  FormSection,
  SelectField,
  TextAreaField,
  TextField
} from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';

type CommunicationInitial = {
  type: 'EMAIL' | 'CALL' | 'MEETING' | 'WHATSAPP' | 'OTHER';
  direction: 'INBOUND' | 'OUTBOUND' | null;
  occurredAt: string;
  subject: string | null;
  summary: string | null;
  decision: string | null;
  pendingAction: string | null;
  nextFollowUpAt: string;
  targets: string[];
};

type TargetGroup = {
  label: string;
  options: Array<{ value: string; label: string; description?: string }>;
};

const typeOptions = [
  { value: 'EMAIL', label: 'Email' },
  { value: 'CALL', label: 'Call' },
  { value: 'MEETING', label: 'Meeting' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'OTHER', label: 'Other' }
];

export function CommunicationForm({
  action,
  initial,
  targetGroups,
  submitLabel = 'Save communication'
}: {
  action: FormAction;
  initial?: CommunicationInitial;
  targetGroups: TargetGroup[];
  submitLabel?: string;
}) {
  return (
    <ActionForm action={action} className="space-y-8">
      <FormSection title="The conversation" description="Record what happened, the decision, and the next step while it is fresh.">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <SelectField name="type" label="Channel" required defaultValue={initial?.type ?? 'EMAIL'} options={typeOptions} />
          <SelectField
            name="direction"
            label="Direction"
            defaultValue={initial?.direction ?? ''}
            placeholder="Not specified"
            options={[
              { value: 'INBOUND', label: 'Inbound' },
              { value: 'OUTBOUND', label: 'Outbound' }
            ]}
          />
          <TextField name="occurredAt" label="Date and time" type="datetime-local" required defaultValue={initial?.occurredAt} hint="Interpreted in the workspace time zone." />
        </div>
        <TextField name="subject" label="Subject" defaultValue={initial?.subject} placeholder="e.g. Lab dip approval and bulk fabric window" />
        <TextAreaField name="summary" label="Summary" defaultValue={initial?.summary} rows={5} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextAreaField name="decision" label="Decision" defaultValue={initial?.decision} rows={4} />
          <TextAreaField name="pendingAction" label="Pending action" defaultValue={initial?.pendingAction} rows={4} />
        </div>
      </FormSection>

      <FormSection title="Next follow-up">
        <TextField name="nextFollowUpAt" label="Follow-up date and time" type="datetime-local" defaultValue={initial?.nextFollowUpAt} hint="Optional. Leave empty when there is no scheduled next step." />
      </FormSection>

      <FormSection title="Linked records" description="Link this communication to at least one buyer, factory or supplier. Only records you can view are selectable.">
        {targetGroups.length === 0 ? (
          <p className="rounded-md border border-line bg-surface2 px-4 py-3 text-sm text-muted">You do not have permission to view any active buyer, factory or supplier records to link.</p>
        ) : (
          <div className="space-y-4">
            {targetGroups.map((group) => (
              <CheckboxGroupField
                key={group.label}
                name="target"
                label={group.label}
                options={group.options}
                defaultValue={initial?.targets.filter((target) => group.options.some((option) => option.value === target)) ?? []}
              />
            ))}
          </div>
        )}
        <FieldError name="links" />
      </FormSection>

      <div className="border-t border-line pt-6">
        <SubmitButton pendingText="Saving…">{submitLabel}</SubmitButton>
      </div>
    </ActionForm>
  );
}

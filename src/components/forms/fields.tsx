'use client';

import type { ReactNode, InputHTMLAttributes, TextareaHTMLAttributes, SelectHTMLAttributes } from 'react';
import clsx from 'clsx';
import { useActionForm } from './form-context';

function errorFor(stateErrors: Record<string, string> | undefined, name: string): string | undefined {
  return stateErrors?.[name];
}

export function FieldError({ name }: { name: string }) {
  const { state } = useActionForm();
  const error = errorFor(state.fieldErrors, name);
  if (!error) return null;
  return <p className="mt-1.5 text-xs font-medium text-red-700">{error}</p>;
}

export function TextField({
  name,
  label,
  defaultValue,
  placeholder,
  type = 'text',
  required = false,
  autoComplete,
  hint,
  readOnly = false,
  disabled = false,
  step,
  min,
  max,
  maxLength
}: {
  name: string;
  label: string;
  defaultValue?: string | number | null;
  placeholder?: string;
  type?: string;
  required?: boolean;
  autoComplete?: string;
  hint?: string;
  readOnly?: boolean;
  disabled?: boolean;
  step?: string | number;
  min?: string | number;
  max?: string | number;
  maxLength?: number;
}) {
  const { state } = useActionForm();
  const error = errorFor(state.fieldErrors, name);
  const id = 'field-' + name;
  return (
    <div>
      <label htmlFor={id} className="gmms-label">
        {label}
        {required ? <span className="ml-1 text-accent">*</span> : null}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        defaultValue={defaultValue ?? ''}
        placeholder={placeholder}
        required={required}
        autoComplete={autoComplete}
        readOnly={readOnly}
        disabled={disabled}
        step={step}
        min={min}
        max={max}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? id + '-error' : hint ? id + '-hint' : undefined}
        className={clsx('gmms-input', error && 'border-red-400 focus:border-red-500 focus:ring-red-200', readOnly && 'bg-surface2 text-muted')}
      />
      {hint ? <p id={id + '-hint'} className="mt-1.5 text-xs text-faint">{hint}</p> : null}
      {error ? <p id={id + '-error'} className="mt-1.5 text-xs font-medium text-red-700">{error}</p> : null}
    </div>
  );
}

export function TextAreaField({
  name,
  label,
  defaultValue,
  placeholder,
  rows = 4,
  required = false,
  hint
}: {
  name: string;
  label: string;
  defaultValue?: string | null;
  placeholder?: string;
  rows?: number;
  required?: boolean;
  hint?: string;
}) {
  const { state } = useActionForm();
  const error = errorFor(state.fieldErrors, name);
  const id = 'field-' + name;
  return (
    <div>
      <label htmlFor={id} className="gmms-label">
        {label}
        {required ? <span className="ml-1 text-accent">*</span> : null}
      </label>
      <textarea
        id={id}
        name={name}
        rows={rows}
        required={required}
        defaultValue={defaultValue ?? ''}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? id + '-error' : hint ? id + '-hint' : undefined}
        className={clsx('gmms-textarea', error && 'border-red-400 focus:border-red-500 focus:ring-red-200')}
      />
      {hint ? <p id={id + '-hint'} className="mt-1.5 text-xs text-faint">{hint}</p> : null}
      {error ? <p id={id + '-error'} className="mt-1.5 text-xs font-medium text-red-700">{error}</p> : null}
    </div>
  );
}

export function SelectField({
  name,
  label,
  defaultValue,
  options,
  placeholder,
  required = false,
  disabled = false,
  hint
}: {
  name: string;
  label: string;
  defaultValue?: string | null;
  options: Array<{ value: string; label: string }>;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  hint?: string;
}) {
  const { state } = useActionForm();
  const error = errorFor(state.fieldErrors, name);
  const id = 'field-' + name;
  return (
    <div>
      <label htmlFor={id} className="gmms-label">
        {label}
        {required ? <span className="ml-1 text-accent">*</span> : null}
      </label>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue ?? ''}
        required={required}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? id + '-error' : hint ? id + '-hint' : undefined}
        className={clsx('gmms-input', error && 'border-red-400 focus:border-red-500 focus:ring-red-200')}
      >
        {placeholder ? <option value="">{placeholder}</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
      {hint ? <p id={id + '-hint'} className="mt-1.5 text-xs text-faint">{hint}</p> : null}
      {error ? <p id={id + '-error'} className="mt-1.5 text-xs font-medium text-red-700">{error}</p> : null}
    </div>
  );
}

export function CheckboxField({
  name,
  label,
  description,
  defaultChecked = false,
  value = 'true'
}: {
  name: string;
  label: string;
  description?: string;
  defaultChecked?: boolean;
  value?: string;
}) {
  const { state } = useActionForm();
  const error = errorFor(state.fieldErrors, name);
  const id = 'field-' + name;
  return (
    <div className="rounded-md border border-line bg-white/50 px-3 py-2.5">
      <label htmlFor={id} className="flex items-start gap-2.5 text-sm text-ink">
        <input id={id} name={name} type="checkbox" value={value} defaultChecked={defaultChecked} className="mt-0.5 h-4 w-4" />
        <span>
          <span className="font-medium">{label}</span>
          {description ? <span className="block text-xs text-faint">{description}</span> : null}
        </span>
      </label>
      {error ? <p className="mt-1.5 text-xs font-medium text-red-700">{error}</p> : null}
    </div>
  );
}

export function FormSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <div>
        <h2 className="font-display text-lg tracking-tight text-ink">{title}</h2>
        {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function CheckboxGroupField({
  name,
  label,
  options,
  defaultValue = [],
  hint
}: {
  name: string;
  label: string;
  options: Array<{ value: string; label: string; description?: string }>;
  defaultValue?: string[];
  hint?: string;
}) {
  const { state } = useActionForm();
  const error = errorFor(state.fieldErrors, name);
  return (
    <section>
      <p className="gmms-label">{label}</p>
      {options.length === 0 ? <p className="text-sm text-faint">No selectable records are available.</p> : (
        <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-md border border-line bg-white/50 p-2">
          {options.map((option) => (
            <label key={option.value} className="flex items-start gap-2.5 rounded px-2 py-1.5 text-sm hover:bg-surface2">
              <input
                type="checkbox"
                name={name}
                value={option.value}
                defaultChecked={defaultValue.includes(option.value)}
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <span className="font-medium text-ink">{option.label}</span>
                {option.description ? <span className="block text-xs text-faint">{option.description}</span> : null}
              </span>
            </label>
          ))}
        </div>
      )}
      {hint ? <p className="mt-1.5 text-xs text-faint">{hint}</p> : null}
      {error ? <p className="mt-1.5 text-xs font-medium text-red-700">{error}</p> : null}
    </section>
  );
}

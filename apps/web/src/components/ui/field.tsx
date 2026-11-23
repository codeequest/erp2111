'use client';

import { createContext, useContext, useId } from 'react';
import clsx from 'clsx';
import { ChevronDown, CircleAlert } from 'lucide-react';
import { useT } from '@/i18n/provider';

interface FieldContextValue {
  id: string;
  describedBy?: string;
  invalid: boolean;
  required: boolean;
}

const FieldContext = createContext<FieldContextValue | null>(null);

export interface FieldProps {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  required?: boolean;
  /** Use an existing id for the control (otherwise one is generated). */
  id?: string;
  className?: string;
  /** Hide the label visually (still read by screen readers). */
  hideLabel?: boolean;
  children: React.ReactNode;
}

/**
 * Wraps one control: <Field label="Name" required error={err}><Input … /></Field>.
 * Links the label (htmlFor), the hint and error (aria-describedby) and aria-invalid.
 */
export function Field({
  label,
  hint,
  error,
  required = false,
  id,
  className,
  hideLabel,
  children,
}: FieldProps) {
  const tc = useT('common');
  const generated = useId();
  const controlId = id ?? `f${generated}`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <FieldContext.Provider
      value={{ id: controlId, describedBy, invalid: Boolean(error), required }}
    >
      <div className={className}>
        <label
          htmlFor={controlId}
          className={clsx(
            'mb-1.5 block text-sm font-medium text-slate-700',
            hideLabel && 'sr-only',
          )}
        >
          {label}
          {required && (
            <>
              <span aria-hidden className="ms-0.5 text-red-700">
                *
              </span>
              <span className="sr-only"> ({tc('labels.required')})</span>
            </>
          )}
        </label>
        {children}
        {hint && !error && (
          <p id={hintId} className="mt-1.5 text-xs text-slate-500">
            {hint}
          </p>
        )}
        {hint && error && (
          <p id={hintId} className="sr-only">
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} className="mt-1.5 flex gap-1 text-xs text-red-700">
            <CircleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
            {error}
          </p>
        )}
      </div>
    </FieldContext.Provider>
  );
}

export const controlBase =
  'w-full rounded-lg border bg-white px-3 text-sm text-slate-900 shadow-xs transition duration-150 placeholder:text-slate-400 focus:ring-3 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500';
const controlOk = 'border-slate-300 focus:border-primary focus:ring-primary/20';
const controlError = 'border-red-600 focus:border-red-600 focus:ring-red-600/20';

/** Props wired by the surrounding <Field>, overridable by explicit props. */
function useFieldProps<P extends { id?: string; 'aria-invalid'?: unknown; required?: boolean }>(
  props: P & { invalid?: boolean; 'aria-describedby'?: string },
) {
  const field = useContext(FieldContext);
  const invalid = props.invalid ?? field?.invalid ?? false;
  const { invalid: _ignored, ...rest } = props;
  return {
    invalid,
    props: {
      ...rest,
      id: props.id ?? field?.id,
      required: props.required ?? (field?.required || undefined),
      'aria-invalid': invalid || undefined,
      'aria-describedby':
        [field?.describedBy, props['aria-describedby']].filter(Boolean).join(' ') || undefined,
    },
  };
}

export type InputProps = React.ComponentProps<'input'> & {
  invalid?: boolean;
  /** Right-aligned tabular numbers + decimal keypad. */
  numeric?: boolean;
};

export function Input({ className, numeric, ...rest }: InputProps) {
  const { invalid, props } = useFieldProps(rest);
  return (
    <input
      inputMode={numeric ? 'decimal' : undefined}
      {...props}
      className={clsx(
        controlBase,
        'h-11 pointer-fine:h-10',
        invalid ? controlError : controlOk,
        numeric && 'text-end tabular-nums',
        className,
      )}
    />
  );
}

export type TextareaProps = React.ComponentProps<'textarea'> & { invalid?: boolean };

export function Textarea({ className, ...rest }: TextareaProps) {
  const { invalid, props } = useFieldProps(rest);
  return (
    <textarea
      {...props}
      className={clsx(controlBase, 'min-h-24 py-2', invalid ? controlError : controlOk, className)}
    />
  );
}

export type SelectProps = React.ComponentProps<'select'> & { invalid?: boolean };

export function Select({ className, children, ...rest }: SelectProps) {
  const { invalid, props } = useFieldProps(rest);
  return (
    <div className="relative">
      <select
        {...props}
        className={clsx(
          controlBase,
          'h-11 appearance-none pe-9 pointer-fine:h-10',
          invalid ? controlError : controlOk,
          className,
        )}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
      />
    </div>
  );
}

export type CheckboxProps = Omit<React.ComponentProps<'input'>, 'type'> & {
  label: React.ReactNode;
};

/** Checkbox with its own label (44 px touch target). */
export function Checkbox({ label, className, id, ...props }: CheckboxProps) {
  const generated = useId();
  const controlId = id ?? `c${generated}`;
  return (
    <label
      htmlFor={controlId}
      className={clsx(
        'inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-slate-700 pointer-fine:min-h-9',
        className,
      )}
    >
      <input
        {...props}
        id={controlId}
        type="checkbox"
        className="size-4 rounded border-slate-300 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      />
      {label}
    </label>
  );
}

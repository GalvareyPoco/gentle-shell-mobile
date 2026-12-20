import { t } from '../../i18n';
import { makeEvent, type GenUiEvent } from '../events';
import type { FormField, FormSpec, FormValue, SurfaceOf } from '../types';
import { arr, clip, isObject, str } from '../util';

type Form = Pick<SurfaceOf<'form'>, 'id' | 'version' | 'kind' | 'spec'>;

export type Values = Record<string, FormValue>;

export const fieldsOf = (spec: FormSpec): FormField[] => arr<FormField>(spec.fields).filter((f) => isObject(f) && f.id != null);

export function initialValues(spec: FormSpec): Values {
  const values: Values = {};
  for (const f of fieldsOf(spec)) if (f.default !== undefined) values[f.id] = f.default;
  Object.assign(values, isObject(spec.values) ? spec.values : {});
  return values;
}

export const optionsOf = (f: FormField): { value: string; label: string }[] =>
  arr<unknown>(f.options).map((o) =>
    isObject(o) ? { value: str(o.value), label: str(o.label ?? o.value) } : { value: str(o), label: str(o) },
  );

const empty = (v: FormValue | undefined) => v == null || v === '' || (Array.isArray(v) && !v.length);

function problemOf(f: FormField, v: FormValue | undefined): string | null {
  if (empty(v)) return f.required ? t('native.genui.required', { label: str(f.label) }) : null;
  if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(str(v))) return t('native.genui.needs_date', { label: str(f.label) });
  if ((f.type === 'number' || f.type === 'slider') && !Number.isFinite(v)) return t('native.genui.needs_number', { label: str(f.label) });
  return null;
}

export function problems(fields: FormField[], values: Values): { id: string; message: string }[] {
  return fields.flatMap((f) => {
    const message = problemOf(f, values[f.id]);
    return message ? [{ id: f.id, message }] : [];
  });
}

export function validate(fields: FormField[], values: Values): string | null {
  const missing = fields.find((f) => f.required && empty(values[f.id]));
  if (missing) return problemOf(missing, values[missing.id]);
  return problems(fields, values)[0]?.message ?? null;
}

export function sliderRange(f: FormField): { min: number; max: number; step: number } {
  const n = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  const min = n(f.min, 0);
  const max = Math.max(min, n(f.max, 100));
  const step = n(f.step, Math.max((max - min) / 100, 0.01));
  return { min, max, step: step > 0 ? step : 1 };
}

export function formatNumber(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  return n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

const HAS_OPTIONS = new Set(['select', 'multiselect', 'radio']);

export const takesCustom = (f: FormField): boolean => f.custom === true && HAS_OPTIONS.has(str(f.type));

const isOption = (f: FormField, v: string) => optionsOf(f).some((o) => o.value === v);

export function withCustom(f: FormField, chosen: FormValue | undefined, custom: string): FormValue | undefined {
  const text = custom.trim();
  if (!takesCustom(f) || !text) return chosen;
  if (f.type === 'multiselect') {
    const picks = Array.isArray(chosen) ? chosen.filter((v) => isOption(f, str(v))) : [];
    return [...picks, text];
  }
  return text;
}

export function splitCustom(f: FormField, value: FormValue | undefined): { chosen: FormValue | undefined; custom: string } {
  if (!takesCustom(f)) return { chosen: value, custom: '' };
  if (typeof value === 'string' && f.type !== 'multiselect' && !isOption(f, value)) return { chosen: null, custom: value };
  if (Array.isArray(value)) {
    const custom = value.find((v) => !isOption(f, str(v)));
    return { chosen: value.filter((v) => isOption(f, str(v))), custom: custom === undefined ? '' : str(custom) };
  }
  return { chosen: value, custom: '' };
}

export function displayValue(field: FormField, value: FormValue | undefined): string {
  const label = (v: string) => optionsOf(field).find((o) => o.value === v)?.label ?? v;
  if (value == null) return '—';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return formatNumber(value);
  if (typeof value === 'string') return HAS_OPTIONS.has(str(field.type)) ? label(value) : value;
  if (Array.isArray(value)) return value.length ? value.filter((v): v is string => typeof v === 'string').map(label).join(', ') : '—';
  return JSON.stringify(value);
}

export function submitEvent(surface: Form, values: Values): GenUiEvent {
  const answers = fieldsOf(surface.spec).map((f) => `${str(f.label)}: ${clip(displayValue(f, values[f.id]), 120)}`);
  return makeEvent(surface, [{ op: 'submit', values }], [`submitted the form (${answers.join('; ')})`], { ...surface.spec, values, submitted: true });
}

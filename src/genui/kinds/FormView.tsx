import { useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { useT, type TextKey } from '../../i18n';
import { alpha, colors, radius, space, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { Button } from '../../ui/common';
import type { FormField, FormValue } from '../types';
import { fieldsOf, initialValues, optionsOf, problems as problemsOf, sliderRange, splitCustom, submitEvent, takesCustom, type Values, withCustom } from '../model/form';
import { str } from '../util';
import { CheckRow, ChoicePill, PillRow, RadioOption } from '../ui/Chips';
import { FieldSlider } from '../ui/Slider';
import { ErrorText, styles as parts, useSend } from '../ui/parts';
import type { KindProps } from './props';
import { themed, useTheme } from '../../theme/store';

const K = (key: string) => key as TextKey;

export function FormView({ surface, onEvent }: KindProps<'form'>) {
  useTheme();
  const t = useT();
  const spec = surface.spec;
  const fields = useMemo(() => fieldsOf(spec), [spec]);
  const [start] = useState(() => {
    const values = initialValues(spec);
    const customs: Record<string, string> = {};
    for (const f of fields) {
      if (!takesCustom(f)) continue;
      const split = splitCustom(f, values[f.id]);
      if (split.chosen === undefined) delete values[f.id];
      else values[f.id] = split.chosen;
      customs[f.id] = split.custom;
    }
    return { values, customs };
  });
  const [values, setValues] = useState<Values>(start.values);
  const [customs, setCustoms] = useState<Record<string, string>>(start.customs);
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<{ id: string; message: string }[]>([]);
  const { send, waiting, sent, error } = useSend(onEvent, null);
  const submitted = spec.submitted === true || sent;
  const disabled = submitted || !onEvent || surface.closed || waiting;
  const set = (id: string, v: FormValue) => {
    setValues((old) => ({ ...old, [id]: v }));
    setErrors((old) => old.filter((e) => e.id !== id));
  };
  const pickOne = (f: FormField, v: string) => {
    if (takesCustom(f)) setCustoms((old) => ({ ...old, [f.id]: '' }));
    set(f.id, v);
  };
  const typeOwn = (f: FormField, text: string) => {
    setCustoms((old) => ({ ...old, [f.id]: text }));
    if (f.type === 'multiselect') setErrors((old) => old.filter((e) => e.id !== f.id));
    else set(f.id, null);
  };

  const control = (f: FormField, problem: boolean) => {
    // A choice cleared by a typed answer stays cleared (not back to its default).
    const value = f.id in values ? values[f.id] : f.default;
    const label = str(f.label);
    const opts = optionsOf(f);
    switch (f.type) {
      case 'textarea':
      case 'date':
      case 'text':
      case undefined:
        return (
          <TextInput
            accessibilityLabel={label}
            value={str(value ?? '')}
            editable={!disabled}
            multiline={f.type === 'textarea'}
            placeholder={f.type === 'date' ? 'YYYY-MM-DD' : str(f.placeholder || '')}
            placeholderTextColor={colors.faint}
            autoComplete="off"
            onChangeText={(text) => set(f.id, text)}
            style={[styles.input, f.type === 'textarea' && styles.area, f.type === 'date' && styles.code, problem && styles.inputBad, disabled && styles.readOnly]}
          />
        );
      case 'number':
        return (
          <TextInput
            accessibilityLabel={label}
            value={numbers[f.id] ?? (value == null ? '' : str(value))}
            editable={!disabled}
            keyboardType="numeric"
            placeholder={str(f.placeholder || '0')}
            placeholderTextColor={colors.faint}
            onChangeText={(text) => {
              setNumbers((old) => ({ ...old, [f.id]: text }));
              set(f.id, text.trim() === '' ? null : Number(text));
            }}
            style={[styles.input, styles.code, problem && styles.inputBad, disabled && styles.readOnly]}
          />
        );
      case 'select':
      case 'multiselect': {
        const multiple = f.type === 'multiselect';
        const chosen = multiple ? (Array.isArray(value) ? value.map(str) : []) : [str(value ?? '')];
        return (
          <PillRow label={label}>
            {opts.map((o) => {
              const on = chosen.includes(o.value);
              return (
                <ChoicePill
                  key={o.value}
                  testID={`genui-option-${f.id}-${o.value}`}
                  checkTestID={`genui-check-${f.id}-${o.value}`}
                  label={o.label}
                  on={on}
                  multiple={multiple}
                  disabled={disabled}
                  onPress={() => (multiple ? set(f.id, on ? chosen.filter((v) => v !== o.value) : [...chosen, o.value]) : pickOne(f, o.value))}
                />
              );
            })}
          </PillRow>
        );
      }
      case 'radio':
        return (
          <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.radios}>
            {opts.map((o) => (
              <RadioOption
                key={o.value}
                testID={`genui-option-${f.id}-${o.value}`}
                markTestID={`genui-mark-${f.id}-${o.value}`}
                label={o.label}
                on={str(value ?? '') === o.value}
                disabled={disabled}
                onPress={() => pickOne(f, o.value)}
              />
            ))}
          </View>
        );
      case 'slider': {
        const { min, max, step } = sliderRange(f);
        const current = typeof value === 'number' && Number.isFinite(value) ? value : min;
        return (
          <FieldSlider
            testID={`genui-slider-${f.id}`}
            label={label}
            value={current}
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            decreaseLabel={t('native.genui.decrease', { label })}
            increaseLabel={t('native.genui.increase', { label })}
            onChange={(v) => set(f.id, v)}
          />
        );
      }
      default:
        return <Text style={parts.help}>{str(value ?? '')}</Text>;
    }
  };

  const submit = async () => {
    if (disabled) return;
    // What the reader sees is what is sent: a slider left alone sends where it stands.
    const answers: Values = { ...values };
    for (const f of fields) {
      if (f.type === 'slider' && answers[f.id] == null) answers[f.id] = sliderRange(f).min;
      if (takesCustom(f)) {
        const answer = withCustom(f, answers[f.id], customs[f.id] ?? '');
        if (answer === undefined) delete answers[f.id];
        else answers[f.id] = answer;
      }
    }
    const found = problemsOf(fields, answers);
    setErrors(found);
    if (found.length) return;
    await send(submitEvent(surface, answers));
  };

  const problemLine = (id: string) => {
    const message = errors.find((e) => e.id === id)?.message;
    return message ? (
      <View testID={`genui-problem-${id}`} style={styles.problem}>
        <Glyph name="circle-x" color={colors.error} size={12} />
        <Text style={styles.problemText}>{message}</Text>
      </View>
    ) : null;
  };

  return (
    <View style={styles.form}>
      {spec.description ? <Text style={parts.help}>{str(spec.description)}</Text> : null}
      {fields.map((f) => {
        const bad = errors.some((e) => e.id === f.id);
        if (f.type === 'checkbox') {
          const value = values[f.id] ?? f.default;
          return (
            <View key={f.id} style={styles.field}>
              <CheckRow testID={`genui-field-${f.id}`} label={str(f.label)} on={value === true} disabled={disabled} onPress={() => set(f.id, value !== true)} />
              {f.help ? <Text style={styles.help}>{str(f.help)}</Text> : null}
              {problemLine(f.id)}
            </View>
          );
        }
        return (
          <View key={f.id} style={styles.field}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>{str(f.label)}</Text>
              {f.required ? <Text style={styles.star}>*</Text> : null}
            </View>
            {f.help ? <Text style={styles.help}>{str(f.help)}</Text> : null}
            {control(f, bad)}
            {takesCustom(f) && (!submitted || customs[f.id]) ? (
              <TextInput
                testID={`genui-custom-${f.id}`}
                accessibilityLabel={`${str(f.label)}: ${str(f.placeholder || t(K('genui.form.custom')))}`}
                value={customs[f.id] ?? ''}
                editable={!disabled}
                placeholder={str(f.placeholder || t(K('genui.form.custom')))}
                placeholderTextColor={colors.faint}
                autoComplete="off"
                returnKeyType="done"
                onChangeText={(text) => typeOwn(f, text)}
                onSubmitEditing={() => void submit()}
                style={[styles.input, styles.custom, bad && styles.inputBad, disabled && styles.readOnly]}
              />
            ) : null}
            {problemLine(f.id)}
          </View>
        );
      })}
      <View style={styles.footer}>
        {errors.length ? (
          <Text testID="genui-form-problems" style={styles.count}>
            {`${errors.length} ${t(K(errors.length === 1 ? 'genui.form.problems.one' : 'genui.form.problems.other'))}`}
          </Text>
        ) : !submitted ? (
          <Text style={styles.hint}>{t(K('genui.form.all_at_once'))}</Text>
        ) : null}
      </View>
      <ErrorText text={error} />
      <Button
        kind="primary"
        label={submitted ? t('native.genui.submitted') : str(spec.submitLabel || t('native.genui.submit'))}
        disabled={disabled}
        onPress={() => void submit()}
      />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  form: { gap: space.inset },
  field: { gap: 6 },
  labelRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  label: { flexShrink: 1, color: colors.fg, fontWeight: '500', fontSize: type.tab },
  star: { color: colors.error, fontSize: type.tab },
  help: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  input: {
    minHeight: 40,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.row,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.well,
    color: colors.fg,
    fontSize: type.body,
  },
  inputBad: { borderColor: alpha(colors.error, 0.6) },
  readOnly: { color: colors.muted },
  code: { fontFamily: type.monoFamily },
  area: { minHeight: 84, textAlignVertical: 'top' },
  custom: { minHeight: 36, paddingVertical: 6, fontSize: type.tab },
  radios: { gap: 2 },
  problem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  problemText: { flex: 1, color: colors.error, fontSize: 12 },
  footer: { flexDirection: 'row', alignItems: 'center' },
  count: { color: colors.error, fontSize: 12 },
  hint: { color: colors.faint, fontSize: 12 },
}));

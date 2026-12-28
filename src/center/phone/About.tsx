import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import type { QuestionDetails, SessionCard } from '../../relay/protocol';
import { colors, space, type, well } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { Enter, type Way } from '../motion';
import { ABOUT } from '../QuestionBody';
import { Asked, Said } from '../Said';
import { Steps } from '../Steps';
import { clean } from '../text';

export interface AboutProps {
  card: SessionCard | null;
  context: QuestionDetails['context'];
  said: string | null;
  way: Way | null;
  onOpen(): void;
}

export function About({ card, context, said, way, onOpen }: AboutProps) {
  useTheme();
  const t = useT();
  const unexplained = context.length === 0;
  const last = unexplained ? said : null;
  const steps = unexplained ? (card?.steps ?? []) : [];
  if (!card?.asked && unexplained && !last && !steps.length) return null;
  return (
    <Enter way={way} order={1}>
      <View testID="center-about" accessibilityLabel={t('native.center.about')} style={styles.about}>
        {card?.asked ? (
          <Part label={t('native.center.you_asked')}>
            <Asked text={card.asked} />
          </Part>
        ) : null}
        {context.map(([name, text]) => (
          <Part key={name} label={t(ABOUT[name])}>
            <Text style={styles.text}>{clean(text)}</Text>
          </Part>
        ))}
        {last ? (
          <Part label={t('native.center.said_before')}>
            <Said text={last} on={colors.well} onOpen={onOpen} />
          </Part>
        ) : null}
        {steps.length ? (
          <Part label={t('native.center.did_before')}>
            <Steps steps={steps} />
          </Part>
        ) : null}
      </View>
    </Enter>
  );
}

function Part({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    about: { ...well(), gap: space.gap, padding: space.inset },
    label: { color: colors.muted, fontSize: type.tab, lineHeight: type.tab * 1.5 },
    text: { color: colors.fg, fontSize: type.body, lineHeight: type.body * 1.5 },
  }),
);

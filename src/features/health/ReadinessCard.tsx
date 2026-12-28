import { RefreshCw } from 'lucide-react';
import { useHealthDays, useSettings } from '@/data/stores';
import { addDays, relativeDayInText } from '@/domain/dates';
import { READINESS_TEXT, readinessOn } from '@/domain/readiness';
import { shows } from '@/domain/parts';
import { Button, Card, Section, SectionLink, useToday } from '@/ui';
import { RecoveryParts } from './RecoveryParts';
import { useSync } from './useSync';


/** Resting heart rate, HRV and sleep next to the user's own normal. Shows nothing without data. */
export function ReadinessCard() {
  const days = useHealthDays();
  const today = useToday();
  const settings = useSettings();
  const { googleClientId } = settings;
  const sync = useSync();
  if (!shows(settings, 'health') || !days || (days.length === 0 && !googleClientId)) return null;
  // In the morning there's often nothing for today yet.
  const day = days.some((d) => d.day === today) ? today : addDays(today, -1);
  const readiness = readinessOn(days, day);
  const known = readiness.metrics.filter((m) => m.value !== null);
  const fresh = days.some((d) => d.day === today);
  return (
    <Section title="Recovery" hint="The app’s own comparison with your last 28 days, not a Fitbit score." action={<SectionLink to="/health">Details</SectionLink>}>
      <Card>
        {known.length > 0 ? (
          <>
            <p><b>{READINESS_TEXT[readiness.level]}</b>{day === today ? '' : ` (${relativeDayInText(day, today)})`}</p>
            <RecoveryParts readiness={readiness} />
          </>
        ) : (
          <p>No data for the last two days.</p>
        )}
        {googleClientId && !fresh && (
          <Button size="s" busy={sync.busy} icon={<RefreshCw size={16} aria-hidden />} onClick={sync.run}>Get today’s data</Button>
        )}
        {sync.problem && <p role="alert">{sync.problem}</p>}
      </Card>
    </Section>
  );
}

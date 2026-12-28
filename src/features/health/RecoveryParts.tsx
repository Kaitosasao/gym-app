import { describeMetric, HEALTH_METRICS, SCORE_EXPLAINED, type Readiness } from '@/domain/readiness';
import styles from './Health.module.css';

/** Each reading on its own line, with what it was compared with. */
export function RecoveryParts({ readiness, explain = false }: { readiness: Readiness; explain?: boolean }) {
  return (
    <>
      <dl className={styles.parts}>
        {readiness.metrics.map((m) => (
          <div key={m.metric}>
            <dt>{HEALTH_METRICS[m.metric].name}</dt>
            <dd>
              {m.value !== null && <b>{HEALTH_METRICS[m.metric].format(m.value)}</b>}
              <span>{describeMetric(m)}</span>
            </dd>
          </div>
        ))}
      </dl>
      {(readiness.level === 'low' || readiness.level === 'somewhatLow') && (
        <p>How you feel decides. If you’re tired, a set less per exercise is fine today. The app doesn’t change your workout.</p>
      )}
      {explain && <p className={styles.quiet}>{SCORE_EXPLAINED} It’s a trend, not a diagnosis.</p>}
    </>
  );
}

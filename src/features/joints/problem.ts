import { useCheckIns, useDayChecks } from '@/data/stores';
import { openProblem } from '@/domain/impact';
import { useToday } from '@/ui';

/** A problem reported after training in the last days, or null. */
export function useProblem(): { day: string; text: string } | null {
  const checks = useDayChecks();
  const checkIns = useCheckIns();
  const today = useToday();
  return openProblem([...(checks ?? []), ...(checkIns ?? [])], today);
}

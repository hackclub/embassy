'use client';

import { useEffect, useState } from 'react';
import { checkUsernameAction, type Availability } from '@/app/actions/profile';

const debounceMs = 450;

// null while there is no answer for exactly what is typed
export function useAvailability(typed: string, wanted: boolean): Availability | null {
  const [checked, setChecked] = useState<(Availability & { input: string }) | null>(null);

  useEffect(() => {
    if (!wanted) return;
    let stale = false;
    const timer = setTimeout(async () => {
      // a failed check is only missing advice, the server checks again on submit
      const result = await checkUsernameAction(typed).catch(() => null);
      if (!stale && result) setChecked({ ...result, input: typed });
    }, debounceMs);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [typed, wanted]);

  return wanted && checked?.input === typed ? checked : null;
}

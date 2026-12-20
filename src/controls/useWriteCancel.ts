import { useCallback, useEffect, useRef } from 'react';

import { WriteCancel } from '../conversation/liveWait';

export function useWriteCancel(): () => WriteCancel {
  const ref = useRef<WriteCancel>(new WriteCancel());
  useEffect(() => {
    const cancel = new WriteCancel();
    ref.current = cancel;
    return () => cancel.cancel();
  }, []);
  return useCallback(() => ref.current, []);
}

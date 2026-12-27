'use client';

import { useCallback, useEffect, useState } from 'react';

export default function useSystems() {
  const [systems, setSystems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/user/systems');
      if (!response.ok) throw new Error('Could not load your systems.');
      const data = await response.json();
      setSystems(data.systems);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { systems, loading, error, reload };
}

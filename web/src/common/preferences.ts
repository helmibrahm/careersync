import { useState } from "react";

export function usePreference<T>(
  key: string,
  fallback: T,
  sanitize: (value: unknown) => T,
) {
  const storageKey = `careersync:${key}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved === null ? fallback : sanitize(JSON.parse(saved));
    } catch {
      return fallback;
    }
  });
  function setPreference(next: T) {
    const clean = sanitize(next);
    setValue(clean);
    try {
      localStorage.setItem(storageKey, JSON.stringify(clean));
    } catch {
      /* Storage is optional. */
    }
  }
  return [value, setPreference] as const;
}

'use client';

import { useEffect } from 'react';

export default function LangSetter({ locale }) {
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);
  return null;
}

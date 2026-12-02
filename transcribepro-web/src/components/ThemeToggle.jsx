'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Sun, Moon } from 'lucide-react';

export default function ThemeToggle() {
  const [mounted, setMounted] = useState(false);
  const [isDark, setIsDark] = useState(false);
  // The theme toggle is intentionally locale-agnostic: "Light" / "Dark" /
  // "Mode" are short and recognizable in every language we ship. We still
  // pull the labels through useTranslations so a future locale can localize
  // them without editing this component.
  const t = useTranslations('theme');

  useEffect(() => {
    setMounted(true);
    const dark = document.documentElement.classList.contains('dark');
    setIsDark(dark);
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    if (next) {
      document.documentElement.classList.add('dark');
      try { localStorage.setItem('transcribepro_theme', 'dark'); } catch {}
    } else {
      document.documentElement.classList.remove('dark');
      try { localStorage.setItem('transcribepro_theme', 'light'); } catch {}
    }
  };

  const label = isDark ? t('light') : t('dark');

  if (!mounted) {
    return (
      <div className="w-9 h-9 rounded-lg flex items-center justify-center text-gray-400" aria-hidden="true">
        <Sun className="h-4 w-4 opacity-50" />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-all cursor-pointer group"
      aria-label={label}
      title={label}
    >
      {isDark ? (
        <Sun className="h-4 w-4 text-amber-400 group-hover:rotate-45 transition-transform duration-300" />
      ) : (
        <Moon className="h-4 w-4 text-gray-600 group-hover:-rotate-12 transition-transform duration-300" />
      )}
    </button>
  );
}

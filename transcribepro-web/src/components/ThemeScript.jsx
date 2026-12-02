'use client';

import { useSyncExternalStore } from 'react';

const THEME_INIT_SCRIPT = `
(function() {
  try {
    var stored = localStorage.getItem('transcribepro_theme');
    var isDark = stored ? stored === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch (_) {}
})();
`;

const noopSubscribe = () => () => {};
// Server + hydration render -> true (script is in the streamed HTML).
// Every client render after hydration -> false (render null, no <script>).
const getServerSnapshot = () => true;
const getSnapshot = () => false;

/**
 * FOUC-proof theme bootstrap.
 *
 * The inline script is emitted during SSR (so it runs while the HTML is
 * being parsed, before first paint) and is dropped on the first client
 * render afterwards. React 19 warns ("Encountered a script tag while
 * rendering React component") whenever a <script> element is CREATED in a
 * client render — by returning null on client renders we never create one.
 * useSyncExternalStore keeps the hydration frame stable, so there is no
 * hydration mismatch. Pattern matches MUI's InitColorSchemeScript fix
 * (mui/material-ui#48671).
 */
export default function ThemeScript() {
  const emitScript = useSyncExternalStore(noopSubscribe, getSnapshot, getServerSnapshot);
  if (!emitScript) return null;
  return <script id="theme-init" dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />;
}

/**
 * Shared constants for TranscribePro Desktop
 * Centralizes values duplicated across components.
 */

/** Port used by the Python daemon server */
export const DAEMON_PORT = 18321;

/** Daemon base URL */
export const DAEMON_BASE = `http://127.0.0.1:${DAEMON_PORT}`;

// Language list + localized labels live in ./languages.ts
export { LANGUAGES, LANGUAGE_CODES, langLabel, languageOptions, colorOptions } from './languages';

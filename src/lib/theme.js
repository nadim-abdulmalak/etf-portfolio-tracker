import { useState } from 'react';

const KEY = 'nido-theme';
export const THEMES = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'Match device' },
];

const lightQuery = () => window.matchMedia?.('(prefers-color-scheme: light)');

function read() {
  try {
    const t = localStorage.getItem(KEY);
    return THEMES.some((x) => x.value === t) ? t : 'dark';
  } catch {
    return 'dark';
  }
}

function apply(theme) {
  const light = theme === 'light' || (theme === 'system' && lightQuery()?.matches);
  document.documentElement.className = light ? 'light' : 'dark';
}

/** Follow the device while the setting says to, e.g. when it goes dark at sunset. */
export function watchDeviceTheme() {
  lightQuery()?.addEventListener('change', () => apply(read()));
}

export function useTheme() {
  const [theme, setTheme] = useState(read);
  return [theme, (next) => {
    try { localStorage.setItem(KEY, next); } catch { /* applies for this visit only */ }
    apply(next);
    setTheme(next);
  }];
}

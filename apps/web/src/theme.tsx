import React, { useState } from 'react';
type Theme = 'light' | 'dark';
function stored(): Theme {
  try {
    return localStorage.getItem('theme') === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}
document.documentElement.dataset.theme = stored();

/** Light or dark colours, remembered in this browser. */
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(stored);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="theme"
      onClick={() => {
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem('theme', next);
        } catch {
          /* the choice then lasts for this page only */
        }
        setTheme(next);
      }}
    >
      {next === 'light' ? 'Light mode' : 'Dark mode'}
    </button>
  );
}

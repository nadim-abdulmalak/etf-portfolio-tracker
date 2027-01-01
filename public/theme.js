// Runs before the first paint so a light-theme user never sees a dark flash.
// A file rather than an inline script because the CSP forbids inline scripts.
// The real logic is src/lib/theme.js; keep the key and rule in step.
try {
  var t = localStorage.getItem('nido-theme');
  if (t === 'light' || (t === 'system' && matchMedia('(prefers-color-scheme: light)').matches)) {
    document.documentElement.className = 'light';
  }
} catch (e) { /* storage blocked: stay dark */ }

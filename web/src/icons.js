const paths = {
  brand: '<path d="M3 17 9 7M9 17l6-10m0 10 6-10" stroke-width="2.6"/>',
  play: '<path fill="currentColor" stroke="none" d="M8 4.8v14.4a1 1 0 0 0 1.5.86l11.35-7.2a1 1 0 0 0 0-1.72L9.5 3.94A1 1 0 0 0 8 4.8Z"/>',
  pause: '<path d="M9 5v14m6-14v14" stroke-width="3.2"/>',
  prev: '<path d="M5 5v14"/><path fill="currentColor" stroke="none" d="M18 5.8v12.4a.9.9 0 0 1-1.4.75L7.4 12.7a.85.85 0 0 1 0-1.4l9.2-6.25a.9.9 0 0 1 1.4.75Z"/>',
  next: '<path d="M19 5v14"/><path fill="currentColor" stroke="none" d="M6 5.8v12.4a.9.9 0 0 0 1.4.75l9.2-6.25a.85.85 0 0 0 0-1.4L7.4 5.05a.9.9 0 0 0-1.4.75Z"/>',
  shuffle: '<path d="M3 6h2c4.5 0 5.5 12 10 12h6m-4-4 4 4-4 4M3 18h2c1.4 0 2.5-1.2 3.4-3m4-6c.8-1.8 1.9-3 3.6-3h5m-4-4 4 4-4 4"/>',
  repeat: '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>',
  repeatOne: '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3m8.5-7 1.5-1v5"/>',
  heart: '<path d="M20.4 5.7c-2-2-5.2-2-7.2 0L12 6.9l-1.2-1.2a5.05 5.05 0 0 0-7.2 7.1l1.2 1.3L12 21l7.2-6.9 1.2-1.3c2-2 2-5.1 0-7.1Z"/>',
  list: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  history: '<path d="M4 4v5h5M4.6 9a8.5 8.5 0 1 1-.3 5M12 7v5l3 2"/>',
  album: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/>',
  artist: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  library: '<path d="M3 4v16m5-16v16m5-16v16m3-16 5 15"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  handset: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 17.8 17.8 0 0 1-7.8-2.8 17.5 17.5 0 0 1-5.4-5.4 17.8 17.8 0 0 1-2.8-7.8A2 2 0 0 1 5.8 4h3a2 2 0 0 1 2 1.7l.5 2.7a2 2 0 0 1-.5 2l-1.3 1.3a14 14 0 0 0 5.4 5.4l1.3-1.3a2 2 0 0 1 2-.5l2.1.5a2 2 0 0 1 1.7 1.1Z" transform="translate(-1 -1)"/>',
  hangup: '<path d="M2 14c0-3.1 4.5-5.5 10-5.5S22 10.9 22 14v2a1 1 0 0 1-1 1h-3.8a1 1 0 0 1-1-1v-2.1a13.6 13.6 0 0 0-8.4 0V16a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/>',
  message: '<path d="M20 3H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h2v4l5-4h9a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2ZM7 8h10M7 12h7"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m10 2-.6 2.8-2 .9-2.5-1.5-2.7 2.7 1.5 2.5-.9 2L0 12l.8 3.7 2.8.2 1.3 1.9-.8 2.7 3.2 1.6 1.9-2 2.3.2 1.5 2.4 3.5-.8.1-2.9 1.8-1.4 2.7.8 1.8-3.1-1.9-2.1.2-2.2 2.4-1.5-.8-3.6-2.9-.1-1.4-1.8.8-2.8-3.1-1.7-2 1.9-2.2-.2-1.5-2.4Z" transform="translate(2.4 2.4) scale(.8)"/>',
  drive: '<path d="m4 12 1.6-5A2 2 0 0 1 7.5 5h9A2 2 0 0 1 18.4 7L20 12M3 17v2m18-2v2M2.5 12h19v5h-19zM6 14.5h2m8 0h2"/>',
  note: '<path d="M10 17V5l10-2v12M10 8l10-2"/><ellipse cx="7" cy="17.5" rx="3" ry="2.5"/><ellipse cx="17" cy="15.5" rx="3" ry="2.5"/>',
  mic: '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-3 0h6"/>',
  back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  parking: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M10 17V7h3a2.5 2.5 0 0 1 0 5h-3"/>',
  folder: '<path d="M3 6h7l2 3h9v10H3z"/>',
  signal: '<path d="M5 19v-4m5 4v-7m5 7V8m5 11V4"/>',
  volume: '<path d="M3 9h4l5-5v16l-5-5H3zm13 0a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>',
  brightness: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  moon: '<path d="M20.9 14.1A9 9 0 0 1 9.9 3.1 9 9 0 1 0 20.9 14.1Z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};

export function icon(name, size = 24) {
  return '<svg aria-hidden="true" width="' + size + '" height="' + size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
    paths[name] + '</svg>';
}

// LarpCode Usage — icon set. Original 24px geometric paths, 1.6 stroke, no dependencies.

export const ICON_NAMES = Object.freeze([
  'overview', 'usage', 'activity', 'sessions', 'models', 'tools', 'records', 'settings',
  'refresh', 'sync', 'search', 'download', 'export', 'close',
  'chevronRight', 'chevronLeft', 'chevronDown', 'chevronUp',
  'arrowUp', 'arrowDown', 'arrowRight', 'arrowUpRight', 'arrowLeft', 'external',
  'filter', 'sun', 'moon', 'monitor', 'alert', 'check', 'clock', 'zap',
  'database', 'folder', 'bot', 'sparkles', 'plug', 'terminal', 'file', 'globe', 'code',
  'copy', 'info', 'calendar', 'barChart', 'layers', 'hash', 'x', 'circle',
  'sliders', 'list', 'grid', 'dot'
]);

const ICONS = {
  overview: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8"/>',
  usage: '<path d="M4.2 17.4a8.8 8.8 0 1 1 15.6 0"/><path d="M12 14.4l3.9-4.4"/><circle cx="12" cy="14.4" r="1.2"/>',
  activity: '<path d="M3 12h4l2.5-6.5 5 13L17 12h4"/>',
  sessions: '<path d="M4 6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-5.5L7 20v-4a3 3 0 0 1-3-3z"/><path d="M10 7.2l4.2 2.3L10 11.8z"/>',
  models: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
  tools: '<path d="M14.2 6.4a4.6 4.6 0 0 0-5.7 5.9l-4.9 4.9a2 2 0 0 0 2.8 2.8l4.9-4.9a4.6 4.6 0 0 0 5.9-5.7l-2.8 2.8-2.2-.6-.6-2.2z"/>',
  records: '<rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  settings: '<path d="M10.0 3.2L14.0 3.2L13.6 6.0L15.1 6.6L16.8 4.4L19.6 7.2L17.4 8.9L18.0 10.4L20.8 10.0L20.8 14.0L18.0 13.6L17.4 15.1L19.6 16.8L16.8 19.6L15.1 17.4L13.6 18.0L14.0 20.8L10.0 20.8L10.4 18.0L8.9 17.4L7.2 19.6L4.4 16.8L6.6 15.1L6.0 13.6L3.2 14.0L3.2 10.0L6.0 10.4L6.6 8.9L4.4 7.2L7.2 4.4L8.9 6.6L10.4 6.0Z"/><circle cx="12" cy="12" r="3"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.3L20 15.5"/><path d="M20 20v-4.5h-4.5"/>',
  sync: '<path d="M8 20V4M8 4L4.5 7.5M8 4l3.5 3.5"/><path d="M16 4v16M16 20l-3.5-3.5M16 20l3.5-3.5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  download: '<path d="M12 3v12"/><path d="M7 10.5l5 5 5-5"/><path d="M4 20h16"/>',
  export: '<path d="M12 15V3"/><path d="M7.5 7.5L12 3l4.5 4.5"/><path d="M4 14v4.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V14"/>',
  close: '<path d="M5 5l14 14M19 5L5 19"/>',
  chevronRight: '<path d="M9 5l7 7-7 7"/>',
  chevronLeft: '<path d="M15 5l-7 7 7 7"/>',
  chevronDown: '<path d="M5 9l7 7 7-7"/>',
  chevronUp: '<path d="M5 15l7-7 7 7"/>',
  arrowUp: '<path d="M12 20V4"/><path d="M5.5 10.5L12 4l6.5 6.5"/>',
  arrowDown: '<path d="M12 4v16"/><path d="M5.5 13.5L12 20l6.5-6.5"/>',
  arrowRight: '<path d="M4 12h16"/><path d="M13.5 5.5L20 12l-6.5 6.5"/>',
  arrowUpRight: '<path d="M6 18L18 6"/><path d="M8.5 6H18v9.5"/>',
  arrowLeft: '<path d="M20 12H4"/><path d="M10.5 5.5L4 12l6.5 6.5"/>',
  external: '<path d="M13 4h7v7"/><path d="M20 4l-9 9"/><path d="M9 5H6.5A2.5 2.5 0 0 0 4 7.5v10A2.5 2.5 0 0 0 6.5 20h10a2.5 2.5 0 0 0 2.5-2.5V15"/>',
  filter: '<path d="M3.5 5h17l-6.5 8v5.2l-4 2V13z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.8V5M12 19v2.2M2.8 12H5M19 12h2.2M5.5 5.5l1.6 1.6M16.9 16.9l1.6 1.6M18.5 5.5l-1.6 1.6M7.1 16.9l-1.6 1.6"/>',
  moon: '<path d="M20 14.2A8.5 8.5 0 0 1 9.8 4a8.5 8.5 0 1 0 10.2 10.2z"/>',
  monitor: '<rect x="3" y="4" width="18" height="12.5" rx="2.5"/><path d="M8.5 20.5h7M12 16.5v4"/>',
  alert: '<path d="M10.3 4.6L2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.5"/><path d="M12 16.9h.01"/>',
  check: '<path d="M4.5 12.5l5 5 10-11"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5.2l3.4 2"/>',
  zap: '<path d="M13 2.5L4.5 13.5H11l-1 8 8.5-11H12z"/>',
  database: '<ellipse cx="12" cy="5.5" rx="7.5" ry="3"/><path d="M4.5 5.5V12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V5.5"/><path d="M4.5 12v6.5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V12"/>',
  folder: '<path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h3.2a2 2 0 0 1 1.6.8l1 1.2H18a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 18 19H6a2.5 2.5 0 0 1-2.5-2.5z"/>',
  bot: '<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 4v4"/><circle cx="12" cy="3.4" r="1"/><path d="M9 13h.01M15 13h.01M9.5 16.2h5M2.5 12.5V15M21.5 12.5V15"/>',
  sparkles: '<path d="M11 3l1.7 4.8L17.5 9.5l-4.8 1.7L11 16l-1.7-4.8L4.5 9.5l4.8-1.7z"/><path d="M18 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/><path d="M5 16.5l.5 1.5 1.5.5-1.5.5L5 20.5 4.5 19 3 18.5l1.5-.5z"/>',
  plug: '<path d="M9 3v5M15 3v5"/><path d="M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0z"/><path d="M12 17v4"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7.5 9l3.2 3-3.2 3"/><path d="M13 15.5h4"/>',
  file: '<path d="M13.5 3H7a2.5 2.5 0 0 0-2.5 2.5v13A2.5 2.5 0 0 0 7 21h10a2.5 2.5 0 0 0 2.5-2.5V9z"/><path d="M13.5 3v6h6"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.6 2.5 4 5.3 4 8.5s-1.4 6-4 8.5c-2.6-2.5-4-5.3-4-8.5s1.4-6 4-8.5z"/>',
  code: '<path d="M8.5 7l-5 5 5 5"/><path d="M15.5 7l5 5-5 5"/><path d="M13.5 5l-3 14"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="12" rx="2.5"/><path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v8A2.5 2.5 0 0 0 6 16.5h2.5"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.2"/><path d="M12 7.8h.01"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17"/><path d="M8 3v4M16 3v4"/>',
  barChart: '<path d="M4 20h16"/><path d="M8 20v-7M12 20V4M16 20V10"/>',
  layers: '<path d="M12 3l9 4.8-9 4.8-9-4.8z"/><path d="M3 12.2l9 4.8 9-4.8"/><path d="M3 16.6l9 4.8 9-4.8"/>',
  hash: '<path d="M9.5 3.5L7 20.5M17 3.5l-2.5 17M4 8.5h16.5M3.5 15.5H20"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  circle: '<circle cx="12" cy="12" r="8.5"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  list: '<path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20"/><path d="M4 6.5h.01M4 12h.01M4 17.5h.01"/>',
  grid: '<rect x="4" y="4" width="4.5" height="4.5" rx="1"/><rect x="9.75" y="4" width="4.5" height="4.5" rx="1"/><rect x="15.5" y="4" width="4.5" height="4.5" rx="1"/><rect x="4" y="9.75" width="4.5" height="4.5" rx="1"/><rect x="9.75" y="9.75" width="4.5" height="4.5" rx="1"/><rect x="15.5" y="9.75" width="4.5" height="4.5" rx="1"/><rect x="4" y="15.5" width="4.5" height="4.5" rx="1"/><rect x="9.75" y="15.5" width="4.5" height="4.5" rx="1"/><rect x="15.5" y="15.5" width="4.5" height="4.5" rx="1"/>',
  dot: '<circle cx="12" cy="12" r="3.5"/>'
};

function escAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function icon(name, size = 18, cls = '') {
  const key = typeof name === 'string' && Object.prototype.hasOwnProperty.call(ICONS, name) ? name : 'circle';
  const n = Number(size);
  const px = Number.isFinite(n) && n > 0 ? n : 18;
  const extra = typeof cls === 'string' ? cls.trim() : '';
  const klass = extra ? `icon ${escAttr(extra)}` : 'icon';
  return `<svg class="${klass}" width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[key]}</svg>`;
}

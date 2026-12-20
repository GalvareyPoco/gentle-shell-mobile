export function parentPath(path: string | null | undefined): string | null {
  const trimmed = String(path || '').replace(/[\\/]+$/, '');
  if (!trimmed || /^[A-Za-z]:$/.test(trimmed)) return null;
  const at = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (at < 0) return null;
  const parent = trimmed.slice(0, at);
  const sep = trimmed[at];
  if (!parent) return sep; // `/a` -> `/`
  return /^[A-Za-z]:$/.test(parent) ? parent + sep : parent; // `C:\a` -> `C:\`
}

export function joinPath(path: string, name: string): string {
  const base = String(path || '');
  if (/[\\/]$/.test(base)) return base + name;
  const seps = base.match(/[\\/]/g);
  const sep = seps ? seps[seps.length - 1] : '/';
  return `${base}${sep}${name}`;
}

export function breadcrumb(path: string): { label: string; path: string }[] {
  const crumbs: { label: string; path: string }[] = [];
  let at: string | null = path.replace(/(.)[\\/]+$/, '$1');
  while (at) {
    const parent = parentPath(at);
    const label = parent === null ? at : at.slice(parent.replace(/[\\/]$/, '').length + 1) || at;
    crumbs.unshift({ label, path: at });
    at = parent;
  }
  return crumbs;
}

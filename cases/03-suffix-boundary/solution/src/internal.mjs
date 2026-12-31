export function isInternal(hostname) {
  if (typeof hostname !== 'string') return false;
  let host = hostname.toLowerCase();
  if (host.endsWith('.')) host = host.slice(0, -1);
  if (!host || host.startsWith('.') || host.includes('..')) return false;
  return host === 'corp.example' || host.endsWith('.corp.example');
}

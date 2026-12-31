export function isInternal(hostname) {
  return hostname.toLowerCase().replace(/\.$/, '').includes('corp.example');
}

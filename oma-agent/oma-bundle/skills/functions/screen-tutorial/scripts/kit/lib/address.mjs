// The web address a finished video may show (browser-chrome address bar, end card, carousel end card).
// A public video never shows a local or private address: a take recorded on a self-hosted copy
// (http://127.0.0.1:5000) shows the product's public host instead, or no address at all.

// "https://app.example.com:8080/x?y" -> "app.example.com:8080"
export const hostOf = u => String(u ?? '').trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^[^@/]*@/, '').replace(/[/?#].*$/, '');

// host without port and brackets: "[::1]:3000" -> "::1", "localhost:5173" -> "localhost"
const bare = h => { h = h.toLowerCase(); const v6 = h.match(/^\[([^\]]+)\]/); if (v6) return v6[1]; return (h.match(/:/g) ?? []).length > 1 ? h : h.replace(/:\d*$/, ''); };

export function isLocalHost(host) {
  const h = bare(hostOf(host)).replace(/\.$/, '');
  if (!h) return true;
  if (h.includes(':')) return h === '::1' || h === '::' || /^f[cd]|^fe[89ab]/.test(h) || /^::ffff:/.test(h); // loopback, unique local, link local, mapped v4
  const ip = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (ip) {
    const [a, b] = [+ip[1], +ip[2]];
    return a === 127 || a === 10 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (!h.includes('.')) return true; // localhost, a container or machine name
  return /\.(local|localhost|test|internal|lan|home\.arpa)$/.test(h);
}

// the product's public host: plan.site, then look.site, then look.cta.url (the first one that is public), or ''
export function publicHost(plan = {}, look = {}) {
  for (const c of [plan.site, look.site, look.cta?.url]) { const h = hostOf(c); if (h && !isLocalHost(h)) return h; }
  return '';
}

// the address-bar text: the recorded page's host when it is public, else the public host, else ''
export function addressText(plan = {}, look = {}) {
  const h = hostOf(plan.url ?? look.site);
  return h && !isLocalHost(h) ? h : publicHost(plan, look);
}

// the end-card address: look.cta.url (or look.site) as written when public, else the public host, else ''
export function ctaAddress(plan = {}, look = {}) {
  const u = String(look.cta?.url ?? look.site ?? '').trim();
  return u && !isLocalHost(u) ? u : publicHost(plan, look);
}

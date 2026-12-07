const KEY = 'ownora.cart';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const write = (c) => { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* ignore */ } window.dispatchEvent(new Event('ownora:cart')); };
export const cart = {
  items: read, count: () => read().reduce((s, i) => s + i.qty, 0),
  add(id, qty = 1) { const c = read(); const i = c.find((x) => x.id === id); if (i) i.qty = Math.min(5, i.qty + qty); else c.push({ id, qty }); write(c); },
  set(id, qty) { const c = read().map((x) => (x.id === id ? { ...x, qty: Math.max(1, Math.min(5, qty)) } : x)); write(c); },
  remove(id) { write(read().filter((x) => x.id !== id)); }, clear() { write([]); },
};

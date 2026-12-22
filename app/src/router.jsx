// Router minimo: lo stato della pagina (percorso e filtri) vive nell'URL.
import { useEffect, useState } from 'react';

// Parametri solo di interfaccia: il tema di ?tema= lo applica index.html, qui esce dall'URL prima di ogni chiamata alle API.
// Solo i valori del tema: ?tema= in Partner è un filtro vero e resta.
const TEMI = ['chiaro', 'scuro', 'sistema'];
const _u = new URL(location.href);
export const temaDaUrl = TEMI.includes(_u.searchParams.get('tema')) ? _u.searchParams.get('tema') : null;
if (temaDaUrl) { _u.searchParams.delete('tema'); history.replaceState(history.state, '', _u); }

const ascolta = new Set();
export function vai(url, { sostituisci = false } = {}) {
  history[sostituisci ? 'replaceState' : 'pushState'](null, '', url);
  ascolta.forEach(f => f());
}
window.addEventListener('popstate', () => ascolta.forEach(f => f()));

export function usePercorso() {
  const [, aggiorna] = useState(0);
  useEffect(() => { const f = () => aggiorna(n => n + 1); ascolta.add(f); return () => ascolta.delete(f); }, []);
  return { percorso: location.pathname, parametri: new URLSearchParams(location.search) };
}

// Cambia un filtro nell'URL senza aggiungere una voce di cronologia.
export function impostaParametro(chiave, valore) {
  const p = new URLSearchParams(location.search);
  if (valore) p.set(chiave, valore); else p.delete(chiave);
  vai(location.pathname + (p.toString() ? '?' + p : ''), { sostituisci: true });
}

export function Link({ a, children, ...resto }) {
  return <a href={a} onClick={e => { if (e.metaKey || e.ctrlKey || e.button) return; e.preventDefault(); vai(a); }} {...resto}>{children}</a>;
}

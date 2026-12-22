// Lavori periodici dentro il server: niente cron esterno, così l'open source gira da solo.
const lavori = [];
export const lavoro = (nome, ogniMinuti, fn) => lavori.push({ nome, ogniMinuti, fn, inCorso: false });

export function avviaLavori() {
  if (process.env.JG_LAVORI === 'off') return;
  for (const l of lavori) {
    const giro = async () => {
      if (l.inCorso) return;
      l.inCorso = true;
      try { await l.fn(); } catch (e) { console.error(`[${l.nome}]`, e.message); } finally { l.inCorso = false; }
    };
    setTimeout(giro, 15_000); // primo giro poco dopo l'avvio
    setInterval(giro, l.ogniMinuti * 60_000);
  }
}
export const elencoLavori = () => lavori.map(({ nome, ogniMinuti, inCorso }) => ({ nome, ogniMinuti, inCorso }));

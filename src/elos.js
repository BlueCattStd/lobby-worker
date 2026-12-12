// Elos do Valorant e as regras de cargos ligadas à conta vinculada.
export const ELOS = [
  ['ferro', 'Ferro', '1578616549277966436', '🌑'], ['bronze', 'Bronze', '1578616814710030377', '🥉'],
  ['prata', 'Prata', '1578617085771120700', '🥈'], ['ouro', 'Ouro', '1578617256882208879', '🥇'],
  ['platina', 'Platina', '1578617341451829298', '💠'], ['diamante', 'Diamante', '1578618079582359562', '💎'],
  ['ascendente', 'Ascendente', '1578618240186449982', '❇️'], ['imortal', 'Imortal', '1578824162347061308', '♦️'],
  ['radiante', 'Radiante', '1578824449833177099', '🌟'],
];
export const SEPARADOR_ELOS = '1578805973211160614';
export const CARGO_VALORANT = '1577861665129766912';
export const SEPARADOR_JOGOS = '1578805272087105686';
const OUTROS_JOGOS = ['1578616354066534441', '1578616398324695062']; // Fortnite e Roblox
const CARGOS_ELO = ELOS.map((e) => e[2]);
export const ELOS_POR_CHAVE = Object.fromEntries(ELOS.map(([k, nome, cargo, emoji]) => [k, [nome, emoji, cargo]]));

export const nomeDoElo = (chave) => ELOS.find((e) => e[0] === chave)?.[1];

// Conta vinculada: cargo Valorant e, se o rank é conhecido, o cargo de elo.
// Sem rank conhecido, os cargos de elo atuais ficam como estão.
export function aplicarValorant(cargos, elo) {
  const s = new Set(cargos);
  s.add(CARGO_VALORANT);
  s.add(SEPARADOR_JOGOS);
  const cargo = ELOS.find((e) => e[0] === elo)?.[2];
  if (cargo) {
    CARGOS_ELO.forEach((c) => s.delete(c));
    s.add(cargo);
    s.add(SEPARADOR_ELOS);
  }
  return [...s];
}

// Desvincular: remove só o que veio do Valorant.
export function removerValorant(cargos) {
  const s = new Set(cargos);
  CARGOS_ELO.forEach((c) => s.delete(c));
  s.delete(SEPARADOR_ELOS);
  s.delete(CARGO_VALORANT);
  if (!OUTROS_JOGOS.some((c) => s.has(c))) s.delete(SEPARADOR_JOGOS);
  return [...s];
}

// Aplica só a diferença de cargos via PUT/DELETE para evitar sobrescrever alterações concorrentes.
export async function sincronizarCargos(api, guild, user, atuais, novos) {
  const atual = new Set(atuais);
  const desejado = new Set(novos);
  const adicionar = [...desejado].filter((c) => !atual.has(c));
  const remover = [...atual].filter((c) => !desejado.has(c));
  if (!adicionar.length && !remover.length) return 'igual';
  const enviar = async (metodo, role) => {
    const r = await api(metodo, `/guilds/${guild}/members/${user}/roles/${role}`);
    if (r?.ok) return 'ok';
    if (r?.status === 404) {
      const j = await r.clone().json().catch(() => ({}));
      if (j.code === 10007) return 'saiu';
    }
    console.error('cargo', metodo, role, r?.status);
    return 'erro';
  };
  for (const role of adicionar) {
    const res = await enviar('PUT', role);
    if (res !== 'ok') return res;
  }
  for (const role of remover) {
    const res = await enviar('DELETE', role);
    if (res !== 'ok') return res;
  }
  return 'ok';
}

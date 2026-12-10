// Identidade visual dos painéis: cores, imagens e pequenos blocos reutilizáveis.
export const COR = { marca: 0xff4655, sucesso: 0x3ba55d, aviso: 0xf0b232, encerrado: 0x747f8d };

const MEDIA = 'https://media.valorant-api.com';
export const MIKS = `${MEDIA}/agents/7c8a4701-4de6-9355-b254-e09bc2a34b72/displayicon.png`;
export const TIERS_ICONES = `${MEDIA}/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04`;
export const RODAPE = 'Leclerc Community';

// Primeiro id de cada elo na API (Ferro 1 = 3, Bronze 1 = 6 ...). O ícone usa a divisão 2; o Radiante é único.
const BASE_TIER = { ferro: 3, bronze: 6, prata: 9, ouro: 12, platina: 15, diamante: 18, ascendente: 21, imortal: 24, radiante: 27 };
export const ORDEM_ELOS = Object.keys(BASE_TIER);
export const iconeDoElo = (elo) => (BASE_TIER[elo] ? `${TIERS_ICONES}/${elo === 'radiante' ? 27 : BASE_TIER[elo] + 1}/smallicon.png` : null);

export function avatarUrl(user, member, guildId) {
  if (member?.avatar) return `https://cdn.discordapp.com/guilds/${guildId}/users/${user.id}/avatars/${member.avatar}.png?size=128`;
  if (user.avatar) return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`;
  return `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(user.id) >> 22n) % 6n)}.png`;
}

// ●●○○ para vagas preenchidas e abertas.
export const barraDeVagas = (cheias, total) => `${'🟢'.repeat(cheias)}${'⚪'.repeat(Math.max(0, total - cheias))}`;

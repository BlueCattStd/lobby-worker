// Ranking dos membros que vincularam o Valorant: monta a mensagem (cartão) e a ordenação.
import { ELOS } from './elos.js';
import { COR, MIKS, TIERS_ICONES } from './visual.js';

const POR_ELO = (chave) => ELOS.findIndex((e) => e[0] === chave);

// Valor de ordenação: patamar (id do tier) e depois RR. Sem o patamar exato, usa o primeiro do elo.
function pontos(r) {
  const base = r.tier ?? (POR_ELO(r.elo) >= 0 ? POR_ELO(r.elo) * 3 + 3 : 0);
  return base * 10000 + (r.rr ?? 0);
}

export const ordenar = (lista) => lista.filter((r) => POR_ELO(r.elo) >= 0).sort((a, b) => pontos(b) - pontos(a));

function textoDoRank(r) {
  const i = POR_ELO(r.elo);
  const [, nome, , emoji] = ELOS[i];
  const divisao = r.tier && i < 8 && r.tier >= 3 ? ` ${((r.tier - 3) % 3) + 1}` : '';
  const rr = r.rr != null && r.tier && i !== 8 ? ` · ${r.rr} RR` : '';
  return `${emoji} **${nome}${divisao}**${rr}`;
}

const TOPO = 20;

export function mensagemRanking(lista, agora = Date.now()) {
  const ordenados = ordenar(lista).slice(0, TOPO);
  const linhas = ordenados.map((r, n) => `**${n + 1}.** ${textoDoRank(r)} — <@${r.discord}> · \`${r.nome}#${r.tag}\``);
  const total = lista.filter((r) => POR_ELO(r.elo) >= 0).length;
  const vazio = '*Ninguém vinculou o Valorant ainda. Seja o primeiro!*';
  const topo = ordenados[0];
  const icone = topo?.tier >= 3 ? `${TIERS_ICONES}/${topo.tier}/smallicon.png` : MIKS;
  const itens = [
    { type: 9, components: [{ type: 10, content: `## 🏆 Ranking Valorant\nOs melhores elos da comunidade.\n**${total}** ${total === 1 ? 'jogador' : 'jogadores'} no ranking.` }], accessory: { type: 11, media: { url: icone } } },
    { type: 14, divider: true, spacing: 2 },
    { type: 10, content: linhas.slice(0, 3).join('\n') || vazio },
  ];
  if (linhas.length > 3) itens.push({ type: 14, divider: true, spacing: 1 }, { type: 10, content: linhas.slice(3).join('\n') });
  itens.push({ type: 14, divider: true, spacing: 1 }, { type: 10, content: `-# Atualizado <t:${Math.floor(agora / 1000)}:R> · Quer aparecer? Faça o cadastro e vincule o seu Valorant.` });
  itens.push({ type: 1, components: [{ type: 2, style: 2, custom_id: 'cad:abrir', label: 'Entrar no ranking', emoji: { name: '📝' } }] });
  return { flags: 1 << 15, components: [{ type: 17, accent_color: COR.marca, components: itens }], allowed_mentions: { parse: [] } };
}

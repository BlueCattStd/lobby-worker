// Ranking dos membros que vincularam o Valorant: monta a mensagem (cartão) e a ordenação.
import { ELOS } from './elos.js';
import { COR, TIERS_ICONES } from './visual.js';

// Logo do Valorant (Wikimedia, versão PNG do SVG: o Discord não exibe SVG).
const LOGO = 'https://upload.wikimedia.org/wikipedia/commons/thumb/f/fc/Valorant_logo_-_pink_color_version.svg/512px-Valorant_logo_-_pink_color_version.svg.png';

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
  const icone = topo?.tier >= 3 ? `${TIERS_ICONES}/${topo.tier}/smallicon.png` : LOGO;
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

// ---- Painel de desempenho: três rankings separados no mesmo cartão.
const MEDALHAS = ['🥇', '🥈', '🥉'];
const pos = (n) => MEDALHAS[n] ?? `**${n + 1}.**`;
const SEM_DADOS = '*Ainda sem dados. Os números aparecem conforme o bot confere cada conta.*';

const MIN_JOGOS = 5; // menos que isso distorce médias
export function mensagemDesempenho(lista, agora = Date.now()) {
  const comDesemp = lista.filter((r) => r.desemp?.jogos >= MIN_JOGOS);
  const kd = [...comDesemp].sort((a, b) => b.desemp.kd - a.desemp.kd).slice(0, 5)
    .map((r, n) => `${pos(n)} <@${r.discord}> — **${r.desemp.kd.toFixed(2)} K/D** · ACS ${r.desemp.acs ?? '—'} · HS ${r.desemp.hs ?? '—'}%`);
  const subiu = lista.filter((r) => r.v != null && r.semana && r.v - r.semana.base > 0)
    .sort((a, b) => (b.v - b.semana.base) - (a.v - a.semana.base)).slice(0, 5)
    .map((r, n) => `${pos(n)} <@${r.discord}> — **+${r.v - r.semana.base} RR** · ${textoDoRank(r).replace(/^\S+ /, '')}`);
  const vitorias = comDesemp.filter((r) => r.desemp.vitorias > 0)
    .sort((a, b) => b.desemp.vitorias - a.desemp.vitorias || (b.desemp.vitorias / b.desemp.jogos) - (a.desemp.vitorias / a.desemp.jogos)).slice(0, 5)
    .map((r, n) => `${pos(n)} <@${r.discord}> — **${r.desemp.vitorias} ${r.desemp.vitorias === 1 ? 'vitória' : 'vitórias'}** em ${r.desemp.jogos} · ${Math.round((r.desemp.vitorias / r.desemp.jogos) * 100)}%`);
  const secao = (titulo, sub, linhas) => ({ type: 10, content: `### ${titulo}\n-# ${sub}\n${linhas.join('\n') || SEM_DADOS}` });
  const sep = { type: 14, divider: true, spacing: 2 };
  const itens = [
    { type: 9, components: [{ type: 10, content: '## 📊 Ranking de desempenho\nOs melhores da comunidade nas partidas ranqueadas.' }], accessory: { type: 11, media: { url: LOGO } } },
    sep, secao('🎯 Melhores de K/D', `Últimas 10 ranqueadas · mínimo de ${MIN_JOGOS} jogos`, kd),
    sep, secao('📈 Quem mais subiu', 'RR ganho na semana · zera toda segunda', subiu),
    sep, secao('🏅 Mais vitórias', 'Últimas 10 ranqueadas', vitorias),
    { type: 14, divider: true, spacing: 1 },
    { type: 10, content: `-# Atualizado <t:${Math.floor(agora / 1000)}:R> · Quer aparecer? Faça o cadastro e vincule o seu Valorant.` },
    { type: 1, components: [{ type: 2, style: 2, custom_id: 'cad:abrir', label: 'Entrar nos rankings', emoji: { name: '📝' } }] },
  ];
  return { flags: 1 << 15, components: [{ type: 17, accent_color: COR.marca, components: itens }], allowed_mentions: { parse: [] } };
}

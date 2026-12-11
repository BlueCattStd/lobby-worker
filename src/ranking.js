// Ranking dos membros que vincularam o Valorant: monta a mensagem (cartão) e a ordenação.
import { ELOS } from './elos.js';
import { COR, TIERS_ICONES, BANNERS } from './visual.js';

// Imagem do cabeçalho: ícone oficial do Radiante. Para usar uma logo própria, suba o PNG no repositório e troque o endereço.
const LOGO = `${TIERS_ICONES}/27/largeicon.png`;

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

// O limite de 40 componentes do Discord: 3 por ranking, cada um com um botão para ver o card.
const TOPO_PAINEL = 3;
const MIN_JOGOS = 5; // menos que isso distorce médias

// Posições dos três rankings (registros já ordenados). Usado pelo painel e pelos cargos semanais.
export function classificar(lista) {
  const comDesemp = lista.filter((r) => r.desemp?.jogos >= MIN_JOGOS);
  return {
    kd: [...comDesemp].sort((a, b) => b.desemp.kd - a.desemp.kd),
    hs: comDesemp.filter((r) => r.desemp.hs != null).sort((a, b) => b.desemp.hs - a.desemp.hs),
    acs: comDesemp.filter((r) => r.desemp.acs != null).sort((a, b) => b.desemp.acs - a.desemp.acs),
    subiu: lista.filter((r) => r.v != null && r.semana && r.v - r.semana.base > 0).sort((a, b) => (b.v - b.semana.base) - (a.v - a.semana.base)),
    vitorias: comDesemp.filter((r) => r.desemp.vitorias > 0)
      .sort((a, b) => b.desemp.vitorias - a.desemp.vitorias || (b.desemp.vitorias / b.desemp.jogos) - (a.desemp.vitorias / a.desemp.jogos)),
  };
}
export function mensagemDesempenho(lista, agora = Date.now()) {
  const top = classificar(lista);
  const linhas = (cat, formatar) => top[cat].slice(0, TOPO_PAINEL).map((r, n) => `${pos(n)} <@${r.discord}> · ${formatar(r)}`);
  const kd = linhas('kd', (r) => `**${r.desemp.kd.toFixed(2)} K/D**\n-# ${r.desemp.jogos} partidas  ·  ACS ${r.desemp.acs ?? '—'}  ·  HS ${r.desemp.hs ?? '—'}%`);
  const hs = linhas('hs', (r) => `**${r.desemp.hs}% HS**\n-# K/D ${r.desemp.kd.toFixed(2)}  ·  ACS ${r.desemp.acs ?? '—'}`);
  const subiu = linhas('subiu', (r) => `**+${r.v - r.semana.base} RR**\n-# ${textoDoRank(r).replace(/^\S+ /, '').replace(/\*\*/g, '')}`);
  const vitorias = linhas('vitorias', (r) => `**${r.desemp.vitorias} ${r.desemp.vitorias === 1 ? 'vitória' : 'vitórias'}**\n-# ${r.desemp.jogos} partidas  ·  ${Math.round((r.desemp.vitorias / r.desemp.jogos) * 100)}% de vitórias`);
  const acs = linhas('acs', (r) => `**${r.desemp.acs} ACS**\n-# K/D ${r.desemp.kd.toFixed(2)}  ·  HS ${r.desemp.hs ?? '—'}%`);
  const botoes = (cat) => {
    const lista = top[cat].slice(0, TOPO_PAINEL).map((r, n) => ({ type: 2, style: 2, custom_id: `rk:ver:${r.discord}`, label: String(r.nome).slice(0, 30), emoji: { name: MEDALHAS[n] } }));
    return lista.length ? [{ type: 1, components: lista }] : [];
  };
  const secao = (titulo, sub, ls, vazio = SEM_DADOS) => ({ type: 10, content: `### ${titulo}\n-# ${sub}\n\n${ls.join('\n') || vazio}` });
  const sep = { type: 14, divider: true, spacing: 2 };
  const itens = [
    { type: 12, items: [{ media: { url: BANNERS.ranking } }] },
    { type: 9, components: [{ type: 10, content: '## 🏆 Top Players\nOs destaques da comunidade nas partidas ranqueadas. Quem está em 1º leva a conquista e a perde se alguém passar à frente.' }], accessory: { type: 11, media: { url: LOGO } } },
    sep, secao('🎯 Headhunter', `Mais headshots (HS%) · últimas 10 ranqueadas · mínimo de ${MIN_JOGOS} jogos`, hs), ...botoes('hs'),
    sep, secao('💀 Ceifador', `Melhor K/D · últimas 10 ranqueadas · mínimo de ${MIN_JOGOS} jogos`, kd), ...botoes('kd'),
    sep, secao('🚀 Foguete', 'Quem mais subiu de RR · zera toda segunda', subiu, '*Ninguém subiu de RR ainda esta semana. Bora jogar ranqueada!*'), ...botoes('subiu'),
    sep, secao('🏆 Win Machine', 'Mais vitórias · últimas 10 ranqueadas', vitorias), ...botoes('vitorias'),
    sep, secao('🩹 Machuca mas Não Mata', 'Maior ACS (dano e pontos por round) · últimas 10 ranqueadas', acs), ...botoes('acs'),
    { type: 14, divider: true, spacing: 1 },
    { type: 10, content: `-# Atualizado <t:${Math.floor(agora / 1000)}:R> · Quer aparecer? Faça o cadastro e vincule o seu Valorant.` },
    { type: 1, components: [{ type: 2, style: 2, custom_id: 'cad:abrir', label: 'Entrar nos rankings', emoji: { name: '📝' } }] },
  ];
  return { flags: 1 << 15, components: [{ type: 17, accent_color: COR.marca, components: itens }], allowed_mentions: { parse: [] } };
}

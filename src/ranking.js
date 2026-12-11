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

// ---- Painéis de desempenho: uma mensagem por ranking.
const MEDALHAS = ['🥇', '🥈', '🥉'];
const pos = (n) => MEDALHAS[n] ?? `**${n + 1}.**`;
const SEM_DADOS = '*Ainda sem dados. Os números aparecem conforme o bot confere cada conta.*';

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
const TOPO_PAINEL = 10; // cada ranking tem a sua mensagem: 10 linhas × 3 componentes cabem nos 40 do Discord

// Cada ranking: título, critério, cor do cartão e como mostrar uma linha.
export const RANKINGS = {
  hs: { titulo: '🎯 Headhunter', criterio: `Mais headshots (HS%) · últimas 10 ranqueadas · mínimo de ${MIN_JOGOS} jogos`, cor: 0xff4655,
    linha: (r) => `**${r.desemp.hs}% HS**\n-# K/D ${r.desemp.kd.toFixed(2)}  ·  ACS ${r.desemp.acs ?? '—'}` },
  kd: { titulo: '💀 Ceifador', criterio: `Melhor K/D · últimas 10 ranqueadas · mínimo de ${MIN_JOGOS} jogos`, cor: 0x9b59b6,
    linha: (r) => `**${r.desemp.kd.toFixed(2)} K/D**\n-# ${r.desemp.jogos} partidas  ·  ACS ${r.desemp.acs ?? '—'}  ·  HS ${r.desemp.hs ?? '—'}%` },
  subiu: { titulo: '🚀 Foguete', criterio: 'Quem mais subiu de RR · zera toda segunda', cor: 0xff8c42, vazio: '*Ninguém subiu de RR ainda esta semana. Bora jogar ranqueada!*',
    linha: (r) => `**+${r.v - r.semana.base} RR**\n-# ${textoDoRank(r).replace(/^\S+ /, '').replace(/\*\*/g, '')}` },
  vitorias: { titulo: '🏆 Win Machine', criterio: 'Mais vitórias · últimas 10 ranqueadas', cor: 0xf5c542,
    linha: (r) => `**${r.desemp.vitorias} ${r.desemp.vitorias === 1 ? 'vitória' : 'vitórias'}**\n-# ${r.desemp.jogos} partidas  ·  ${Math.round((r.desemp.vitorias / r.desemp.jogos) * 100)}% de vitórias` },
  acs: { titulo: '🩹 Machuca mas Não Mata', criterio: 'Maior ACS (dano e pontos por round) · últimas 10 ranqueadas', cor: 0x4cc9f0,
    linha: (r) => `**${r.desemp.acs} ACS**\n-# K/D ${r.desemp.kd.toFixed(2)}  ·  HS ${r.desemp.hs ?? '—'}%` },
};
export const ORDEM_RANKINGS = ['hs', 'kd', 'subiu', 'vitorias', 'acs'];

const v2 = (cor, itens) => ({ flags: 1 << 15, components: [{ type: 17, accent_color: cor, components: itens }], allowed_mentions: { parse: [] } });
const sep = (spacing = 2) => ({ type: 14, divider: true, spacing });

// Mensagem de abertura: banner e explicação.
export function mensagemIntro() {
  return v2(COR.marca, [
    { type: 12, items: [{ media: { url: BANNERS.ranking } }] },
    { type: 9, components: [{ type: 10, content: '## 🏆 Top Players\nOs destaques da comunidade nas partidas ranqueadas.' }], accessory: { type: 11, media: { url: LOGO } } },
    sep(),
    { type: 10, content: '### Como funciona\n**1.** Cada ranking abaixo tem o seu painel e se atualiza sozinho.\n**2.** Quem está em **1º** leva a conquista (cargo) do ranking e a perde se alguém passar à frente.\n**3.** Clique em **Ver card** para abrir o card do Valorant de qualquer jogador, só para você.' },
    sep(1),
    { type: 10, content: '-# Quer aparecer? Faça o cadastro e vincule o seu Valorant. No cadastro você escolhe se participa dos rankings.' },
    { type: 1, components: [{ type: 2, style: 2, custom_id: 'cad:abrir', label: 'Entrar nos rankings', emoji: { name: '📝' } }] },
  ]);
}

// Uma mensagem por ranking, com um botão "Ver card" ao lado de cada jogador.
export function mensagemCategoria(cat, lista, agora = Date.now()) {
  const def = RANKINGS[cat];
  const topo = classificar(lista)[cat].slice(0, TOPO_PAINEL);
  const itens = [{ type: 10, content: `## ${def.titulo}\n-# ${def.criterio}` }, sep()];
  if (!topo.length) itens.push({ type: 10, content: def.vazio ?? SEM_DADOS });
  for (const [n, r] of topo.entries()) {
    itens.push({
      type: 9, components: [{ type: 10, content: `${pos(n)} <@${r.discord}> · ${def.linha(r)}` }],
      accessory: { type: 2, style: 2, custom_id: `rk:ver:${r.discord}`, label: 'Ver card', emoji: { name: '🔎' } },
    });
  }
  itens.push(sep(1), { type: 10, content: `-# Atualizado <t:${Math.floor(agora / 1000)}:R>` });
  return v2(def.cor, itens);
}

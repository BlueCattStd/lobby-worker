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
  if (i < 0) return 'Sem rank';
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

// Semanas contadas de segunda a segunda, à meia-noite de Brasília.
export const semanaDe = (t) => Math.floor((t - (4 * 24 + 3) * 3600 * 1000) / (7 * 24 * 3600 * 1000));

// Posições dos rankings (registros já ordenados). Usado pelo painel e pelos cargos disputados.
export function classificar(lista) {
  const comDesemp = lista.filter((r) => r.desemp?.jogos >= MIN_JOGOS);
  const porId = (a, b) => String(a.discord).localeCompare(String(b.discord));
  return {
    kd: [...comDesemp].sort((a, b) => b.desemp.kd - a.desemp.kd || b.desemp.jogos - a.desemp.jogos || (b.desemp.acs ?? 0) - (a.desemp.acs ?? 0) || porId(a, b)),
    hs: comDesemp.filter((r) => r.desemp.hs != null).sort((a, b) => b.desemp.hs - a.desemp.hs || b.desemp.jogos - a.desemp.jogos || b.desemp.kd - a.desemp.kd || porId(a, b)),
    acs: comDesemp.filter((r) => r.desemp.acs != null).sort((a, b) => b.desemp.acs - a.desemp.acs || b.desemp.jogos - a.desemp.jogos || b.desemp.kd - a.desemp.kd || porId(a, b)),
    subiu: lista.filter((r) => r.desemp?.rr10 > 0)
      .sort((a, b) => b.desemp.rr10 - a.desemp.rr10 || (b.v ?? 0) - (a.v ?? 0) || porId(a, b)),
    vitorias: comDesemp.filter((r) => r.desemp.maiorSequencia > 0)
      .sort((a, b) => b.desemp.maiorSequencia - a.desemp.maiorSequencia || (b.desemp.vitorias / b.desemp.jogos) - (a.desemp.vitorias / a.desemp.jogos) || b.desemp.kd - a.desemp.kd || porId(a, b)),
  };
}
const TOPO_PAINEL = 5; // painel curto: pouca rolagem

// Cada ranking: título, critério, cor do cartão e como mostrar um jogador (duas linhas).
const sem = (r) => textoDoRank(r).replace(/^\S+ /, '').replace(/\*\*/g, '');
export const RANKINGS = {
  hs: { titulo: '🎯 卄𝑒𝒶𝒹卄𝓊𝓃𝓉𝑒𝓇', banner: BANNERS.headhunter, criterio: `Mais headshots (HS%) · últimas 10 ranqueadas · mínimo de ${MIN_JOGOS} jogos`, cor: 0xff4655,
    linha: (r) => `**${r.desemp.hs}% HS**\n-# K/D ${r.desemp.kd.toFixed(2)}  ·  ACS ${r.desemp.acs ?? '—'}` },
  kd: { titulo: '💀 𝕮𝖊𝖎𝖋𝖆𝖉𝖔𝖗', banner: BANNERS.ceifador, criterio: `Melhor K/D · últimas 10 ranqueadas · mínimo de ${MIN_JOGOS} jogos`, cor: 0x9b59b6,
    linha: (r) => `**${r.desemp.kd.toFixed(2)} K/D**\n-# ${r.desemp.jogos} partidas  ·  ACS ${r.desemp.acs ?? '—'}  ·  HS ${r.desemp.hs ?? '—'}%` },
  subiu: { titulo: '🏔️ 𝑨𝒍𝒑𝒊𝒏𝒊𝒔𝒕𝒂', banner: BANNERS.alpinista, criterio: 'Saldo de RR · últimas 10 ranqueadas', cor: 0xff8c42, vazio: '*Ninguém subiu de RR nas últimas 10 ranqueadas ainda. Bora jogar!*',
    linha: (r) => `**+${r.desemp.rr10} RR**\n-# ${sem(r)}` },
  vitorias: { titulo: '🏆 𝙒𝙞𝙣 𝙈𝙖𝙘𝙝𝙞𝙣𝙚', banner: BANNERS.winmachine, criterio: 'Maior sequência de vitórias · últimas 10 ranqueadas · mínimo de 5 jogos', cor: 0xf5c542,
    linha: (r) => `**${r.desemp.maiorSequencia} ${r.desemp.maiorSequencia === 1 ? 'vitória' : 'vitórias seguidas'}**\n-# ${r.desemp.jogos} partidas  ·  ${Math.round((r.desemp.vitorias / r.desemp.jogos) * 100)}% de vitórias` },
  acs: { titulo: '🎖️ 𝗥𝗼𝘂𝗻𝗱 𝗕𝗿𝗲𝗮𝗸𝗲𝗿', banner: BANNERS.roundbreaker, criterio: 'Maior ACS (dano e pontos por round) · últimas 10 ranqueadas', cor: 0x4cc9f0,
    linha: (r) => `**${r.desemp.acs} ACS**\n-# K/D ${r.desemp.kd.toFixed(2)}  ·  HS ${r.desemp.hs ?? '—'}%` },
};
export const ORDEM_RANKINGS = ['hs', 'kd', 'subiu', 'vitorias', 'acs'];

const v2 = (cor, itens) => ({ flags: 1 << 15, components: [{ type: 17, accent_color: cor, components: itens }], allowed_mentions: { parse: [] } });
const sep = (spacing = 2) => ({ type: 14, divider: true, spacing });

// Mensagem de abertura: banner, título e o botão de cadastro.
export function mensagemIntro() {
  return v2(COR.marca, [
    { type: 12, items: [{ media: { url: BANNERS.ranking } }] },
    { type: 9, components: [{ type: 10, content: '## 🏆 Ranking da Comunidade\nOs destaques da ranqueada. Quem está em 1º leva a conquista.' }],
      accessory: { type: 2, style: 2, custom_id: 'cad:abrir', label: 'Entrar nos rankings', emoji: { name: '📝' } } },
  ]);
}

// Uma mensagem por ranking, com um botão "Ver card" ao lado de cada jogador.
export function mensagemCategoria(cat, lista, agora = Date.now()) {
  const def = RANKINGS[cat];
  const topo = classificar(lista)[cat].slice(0, TOPO_PAINEL);
  const cabecalho = def.banner
    ? [{ type: 12, items: [{ media: { url: def.banner } }] }, { type: 10, content: `-# ${def.criterio}` }]
    : [{ type: 10, content: `## ${def.titulo}\n-# ${def.criterio}` }];
  const itens = [...cabecalho, sep(1)];
  if (!topo.length) itens.push({ type: 10, content: def.vazio ?? SEM_DADOS });
  for (const [n, r] of topo.entries()) {
    itens.push({
      type: 9, components: [{ type: 10, content: `${pos(n)} <@${r.discord}> · ${def.linha(r)}` }],
      accessory: { type: 2, style: 2, custom_id: `rk:ver:${r.discord}`, label: 'Ver card', emoji: { name: '🔎' } },
    });
  }
  // Rodapé longo de propósito: deixa todos os painéis com a mesma largura do cartão de abertura.
  itens.push(sep(1), { type: 10, content: `-# Atualizado <t:${Math.floor(agora / 1000)}:R> · Só quem está em 1º leva a conquista (cargo) · Clique em Ver card para abrir o card do jogador` });
  return v2(def.cor, itens);
}

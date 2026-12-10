// Mini card do jogador de Valorant: painel, formulário e cartão.
import { ELOS } from './elos.js';

const TIERS_ICONES = 'https://media.valorant-api.com/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04';
const CORES = { ferro: 0x5b5b5b, bronze: 0xa5855d, prata: 0xb8c0c4, ouro: 0xe8c14a, platina: 0x4fb6c4, diamante: 0xb489f0, ascendente: 0x3fbf7f, imortal: 0xd1344e, radiante: 0xf6e7a1 };
const PADRAO = 0xff4655;
const MIKS = 'https://media.valorant-api.com/agents/7c8a4701-4de6-9355-b254-e09bc2a34b72/displayicon.png';

const linha = (...components) => ({ type: 1, components });

export function painelPerfil(livre) {
  return {
    embeds: [{
      color: PADRAO,
      author: { name: 'LECLERC COMMUNITY · VALORANT' },
      title: '🔎 Perfil de Valorant',
      description: 'Veja o **mini card** de qualquer jogador: rank, pico, nível, região e as estatísticas das últimas ranqueadas.',
      thumbnail: { url: MIKS },
      fields: [
        { name: '① Pesquise', value: 'Clique em **Pesquisar perfil**.', inline: true },
        { name: '② Escolha', value: livre ? 'Um membro do servidor **ou** um Riot ID (`Nome#TAG`).' : 'Um membro do servidor que vinculou o Valorant.', inline: true },
        { name: '③ Veja', value: 'O card aparece só para você.', inline: true },
        { name: 'Quer aparecer aqui?', value: livre
          ? 'Clique em **Fazer meu cadastro** e vincule o seu Riot ID. Quem não vinculou só aparece se alguém digitar o Riot ID.'
          : 'Clique em **Fazer meu cadastro** e vincule o seu Riot ID. Só aparecem jogadores que vincularam a conta.' },
      ],
      footer: { text: 'Leclerc Community' },
    }],
    components: [linha(
      { type: 2, style: 1, custom_id: 'pf:abrir', label: 'Pesquisar perfil', emoji: { name: '🔎' } },
      { type: 2, style: 2, custom_id: 'cad:abrir', label: 'Fazer meu cadastro', emoji: { name: '📝' } },
    )],
  };
}

export function formularioPerfil(livre) {
  const componentes = [
    { type: 18, label: 'Jogador do servidor', description: 'Escolha alguém que vinculou o Valorant.',
      component: { type: 5, custom_id: 'jogador', min_values: 0, max_values: 1, required: false, placeholder: 'Escolha um membro' } },
  ];
  if (livre) componentes.push({ type: 18, label: 'Ou digite o Riot ID', description: 'Formato Nome#TAG, como aparece no jogo.',
    component: { type: 4, custom_id: 'riot', style: 1, required: false, min_length: 5, max_length: 22, placeholder: 'Nome#TAG' } });
  return { type: 9, data: { custom_id: 'pf:form', title: 'Pesquisar perfil', components: componentes } };
}

const nomeTier = (t, nomes) => {
  if (!t || !(t.id >= 3)) return null;
  const e = ELOS.find((x) => x[0] === nomes(t));
  const n = /\d+$/.exec(t.name ?? '')?.[0];
  return e ? { chave: e[0], texto: `${e[1]}${n ? ` ${n}` : ''}` } : null;
};

// d: dados de valorant.perfil; vinculo: id do Discord, se a conta está vinculada.
export function cartao(d, nomes) {
  const atual = nomeTier(d.tier, nomes);
  const pico = nomeTier(d.pico, nomes);
  const rr = d.rr != null && atual && atual.chave !== 'radiante' ? `${d.rr} RR` : null;
  const variacao = d.variacao ? ` (${d.variacao > 0 ? '+' : ''}${d.variacao})` : '';
  const descricao = atual
    ? `## ${atual.texto}${rr ? `\n**${rr}**${variacao}` : ''}${d.posicao ? `\n🏆 Posição #${d.posicao}` : ''}`
    : '## Sem rank\n-# Ainda não terminou as partidas de classificação.';
  const campos = [];
  if (pico) campos.push({ name: 'Pico', value: pico.texto, inline: true });
  if (d.nivel != null) campos.push({ name: 'Nível', value: String(d.nivel), inline: true });
  if (d.regiao) campos.push({ name: 'Região', value: d.regiao.toUpperCase(), inline: true });
  const r = d.recentes;
  if (r) {
    campos.push({ name: `Últimas ${r.jogos} ranqueadas`, value: `**${r.vitorias}V ${r.jogos - r.vitorias}D** · ${Math.round((r.vitorias / r.jogos) * 100)}% vitórias\n\`${r.forma}\``, inline: false });
    campos.push({ name: 'K/D', value: r.kd.toFixed(2), inline: true });
    if (r.acs != null) campos.push({ name: 'ACS', value: String(r.acs), inline: true });
    if (r.adr != null) campos.push({ name: 'ADR', value: String(r.adr), inline: true });
    if (r.hs != null) campos.push({ name: 'Headshot', value: `${r.hs}%`, inline: true });
    if (r.agente) campos.push({ name: 'Agente mais jogado', value: `${r.agente} (${r.agenteJogos}x)`, inline: true });
  }
  campos.push({ name: 'Discord', value: d.discord ? `<@${d.discord}>` : 'Não vinculado', inline: true });
  const embed = {
    color: atual ? CORES[atual.chave] : PADRAO,
    author: { name: `${d.nome}#${d.tag}` },
    description: descricao,
    fields: campos,
    footer: { text: `Atualizado ${new Date(d.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })}` },
  };
  if (d.tier?.id >= 3) embed.thumbnail = { url: `${TIERS_ICONES}/${d.tier.id}/smallicon.png` };
  if (d.cartaoImg) embed.image = { url: d.cartaoImg };
  return {
    embeds: [embed],
    components: [linha({ type: 2, style: 5, label: 'Ver no tracker.gg', url: `https://tracker.gg/valorant/profile/riot/${encodeURIComponent(`${d.nome}#${d.tag}`)}/overview` })],
    allowed_mentions: { parse: [] },
  };
}

// ---- Card novo (Components V2): banner, rank com barra de RR, estatísticas alinhadas e forma recente.
const FLAG_V2 = 1 << 15;
const FLAG_EFEMERO = 1 << 6;
const texto = (content) => ({ type: 10, content });
const divisor = () => ({ type: 14, divider: true, spacing: 1 });

function barraRr(rr) {
  const cheios = Math.max(0, Math.min(10, Math.round(rr / 10)));
  return `${'▰'.repeat(cheios)}${'▱'.repeat(10 - cheios)}`;
}

const alinhar = (rotulo, valor) => `${rotulo.padEnd(5)} ${String(valor).padEnd(7)}`;

export function cartaoV2(d, nomes, { efemero = true } = {}) {
  const atual = nomeTier(d.tier, nomes);
  const pico = nomeTier(d.pico, nomes);
  const comBarra = atual && d.rr != null && !['imortal', 'radiante'].includes(atual.chave);
  const variacao = d.variacao ? ` (${d.variacao > 0 ? '+' : ''}${d.variacao})` : '';
  const linhasRank = atual
    ? [`### ${atual.texto}`, d.rr != null ? `**${d.rr} RR**${variacao}${comBarra ? `  ${barraRr(d.rr)}` : ''}` : '', d.posicao ? `Posição #${d.posicao}` : ''].filter(Boolean)
    : ['### Sem rank', '-# Ainda não terminou as partidas de classificação.'];
  const quemE = [`## ${d.nome}#${d.tag}`, `-# ${[d.nivel != null ? `Nível ${d.nivel}` : '', d.regiao ? d.regiao.toUpperCase() : '', d.discord ? `<@${d.discord}>` : 'Discord não vinculado'].filter(Boolean).join(' · ')}`];
  const cabecalho = { type: 9, components: [texto([...quemE, ...linhasRank].join('\n'))] };
  if (d.tier?.id >= 3) cabecalho.accessory = { type: 11, media: { url: `${TIERS_ICONES}/${d.tier.id}/largeicon.png` } };
  else cabecalho.accessory = { type: 11, media: { url: `${TIERS_ICONES}/0/largeicon.png` } };

  const itens = [];
  if (d.cartaoImg) itens.push({ type: 12, items: [{ media: { url: d.cartaoImg } }] });
  itens.push(cabecalho);

  const destaques = [];
  if (pico) destaques.push(`**Pico**  ${pico.texto}`);
  const r = d.recentes;
  if (r?.agentes?.length) destaques.push(`**Agentes**  ${r.agentes.map(([nome, n]) => `${nome} ×${n}`).join(' · ')}`);
  if (destaques.length) { itens.push(divisor()); itens.push(texto(destaques.join('\n'))); }

  if (r) {
    const taxa = Math.round((r.vitorias / r.jogos) * 100);
    const forma = r.forma.split(' ').map((x) => (x === 'V' ? '🟩' : '🟥')).join(' ');
    const col = [
      `${alinhar('K/D', r.kd.toFixed(2))}${alinhar('ACS', r.acs ?? '—')}`,
      `${alinhar('ADR', r.adr ?? '—')}${alinhar('HS', r.hs != null ? `${r.hs}%` : '—')}`,
      r.mediaK != null ? `${'Média'} ${r.mediaK} / ${r.mediaD} / ${r.mediaA}  (K/D/A)` : '',
    ].filter(Boolean).join('\n');
    itens.push(divisor());
    itens.push(texto([`**Últimas ${r.jogos} ranqueadas**  ·  ${r.vitorias}V ${r.jogos - r.vitorias}D  ·  ${taxa}%`, forma, '```', col, '```'].join('\n')));
  }

  itens.push(divisor());
  const hora = new Date(d.em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
  itens.push(texto(`-# Atualizado ${hora}`));
  itens.push({ type: 1, components: [{ type: 2, style: 5, label: 'Ver no tracker.gg', url: `https://tracker.gg/valorant/profile/riot/${encodeURIComponent(`${d.nome}#${d.tag}`)}/overview` }] });

  return {
    flags: FLAG_V2 | (efemero ? FLAG_EFEMERO : 0),
    components: [{ type: 17, accent_color: atual ? CORES[atual.chave] : PADRAO, components: itens }],
    allowed_mentions: { parse: [] },
  };
}

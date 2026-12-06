// Mini card do jogador de Valorant: painel, formulário e cartão.
import { ELOS } from './elos.js';

const TIERS_ICONES = 'https://media.valorant-api.com/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04';
const CORES = { ferro: 0x5b5b5b, bronze: 0xa5855d, prata: 0xb8c0c4, ouro: 0xe8c14a, platina: 0x4fb6c4, diamante: 0xb489f0, ascendente: 0x3fbf7f, imortal: 0xd1344e, radiante: 0xf6e7a1 };
const PADRAO = 0xff4655;

const linha = (...components) => ({ type: 1, components });

export function painelPerfil(livre) {
  return {
    embeds: [{
      color: PADRAO,
      title: 'Card do Jogador | Valorant',
      description: [
        'Veja o **mini card** de um jogador: rank atual, pico, nível e região.',
        '',
        '**Como usar**',
        '1. Clique em **Pesquisar perfil**.',
        '2. Escolha alguém do servidor que já vinculou o Valorant' + (livre ? ', **ou** digite um Riot ID (`Nome#TAG`).' : '.'),
        '3. O card aparece só para você.',
        '',
        livre
          ? '-# Quem não vinculou a conta aparece só se você digitar o Riot ID. Para vincular a sua, use o painel de cadastro.'
          : '-# Só aparecem jogadores que vincularam a conta no painel de cadastro.',
      ].join('\n'),
    }],
    components: [linha({ type: 2, style: 1, custom_id: 'pf:abrir', label: 'Pesquisar perfil', emoji: { name: '🔎' } })],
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

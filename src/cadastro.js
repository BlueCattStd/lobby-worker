// Cadastro de membros: painel, formulário e cálculo dos cargos.
const GRUPOS = {
  sexo: {
    label: 'Sexo', obrigatorio: true,
    opcoes: [['homem', 'Homem', '1578616102232129638'], ['mulher', 'Mulher', '1578616229386522635']],
  },
  idade: {
    label: 'Tem 18 anos ou mais?', obrigatorio: true,
    opcoes: [['sim', 'Sim', '1578616466557771926'], ['nao', 'Não', null]],
  },
  jogos: {
    label: 'Quais jogos você joga?', separador: '1578805272087105686',
    opcoes: [['valorant', 'Valorant', '1577861665129766912'], ['fortnite', 'Fortnite', '1578616354066534441'], ['roblox', 'Roblox', '1578616398324695062']],
  },
  elos: {
    label: 'Seus elos no Valorant', separador: '1578805973211160614',
    opcoes: [
      ['ferro', 'Ferro', '1578616549277966436', '🌑'], ['bronze', 'Bronze', '1578616814710030377', '🥉'],
      ['prata', 'Prata', '1578617085771120700', '🥈'], ['ouro', 'Ouro', '1578617256882208879', '🥇'],
      ['platina', 'Platina', '1578617341451829298', '💠'], ['diamante', 'Diamante', '1578618079582359562', '💎'],
      ['ascendente', 'Ascendente', '1578618240186449982', '❇️'], ['imortal', 'Imortal', '1578824162347061308', '♦️'],
      ['radiante', 'Radiante', '1578824449833177099', '🌟'],
    ],
  },
};
// Separador do grupo "sobre você" (sexo e idade).
const SEPARADOR_PERFIL = '1578805199269658816';

export const painelCadastro = () => ({ type: 4, data: {
  embeds: [{ color: 0xed8702, title: '📝 Complete seu cadastro e aproveite a comunidade',
    description: [
      'Leva menos de um minuto e já libera as vantagens:',
      '',
      '🎯 **Entre nos lobbies:** o bot confere seu elo para você pegar o código do grupo.',
      '🔔 **Seja chamado para jogar:** você é marcado quando procurarem alguém do seu elo.',
      '🤝 **Encontre sua galera:** os cargos mostram quem joga o mesmo que você.',
      '',
      'O cadastro é **necessário** para essas funções e ajuda a manter a comunidade organizada.',
      '',
      '🔄 Subiu de elo ou começou um jogo novo? Use o mesmo botão para **atualizar**. O formulário abre com o que você já marcou.',
    ].join('\n') }],
  components: [{ type: 1, components: [{ type: 2, style: 1, custom_id: 'cad:abrir', label: 'Preencher ou atualizar cadastro' }] }],
} });

export function formularioCadastro(cargos) {
  const cadastrado = cargos.includes(SEPARADOR_PERFIL);
  const components = Object.entries(GRUPOS).map(([chave, g]) => {
    const multi = !g.obrigatorio;
    const options = g.opcoes.map(([value, label, cargo, emoji]) => ({
      label, value, ...(emoji && { emoji: { name: emoji } }),
      default: cargo ? cargos.includes(cargo) : cadastrado && !cargos.includes(g.opcoes[0][2]),
    }));
    // Escolha única aceita só um padrão (quem tinha os dois cargos escolhe de novo).
    if (!multi && options.filter((o) => o.default).length > 1) options.forEach((o) => { o.default = false; });
    return { type: 18, label: g.label, component: {
      type: 3, custom_id: chave, options, required: !multi,
      min_values: multi ? 0 : 1, max_values: multi ? options.length : 1,
    } };
  });
  return { type: 9, data: { custom_id: 'cad:form', title: 'Meu cadastro', components } };
}

export function calcularCargos(atuais, respostas) {
  const gerenciados = new Set([SEPARADOR_PERFIL]);
  const novos = new Set([SEPARADOR_PERFIL]);
  for (const [chave, g] of Object.entries(GRUPOS)) {
    if (g.separador) gerenciados.add(g.separador);
    for (const [value, , cargo] of g.opcoes) {
      if (!cargo) continue;
      gerenciados.add(cargo);
      if (respostas[chave]?.includes(value)) {
        novos.add(cargo);
        if (g.separador) novos.add(g.separador);
      }
    }
  }
  // Cargos que não fazem parte do cadastro são preservados.
  return [...atuais.filter((c) => !gerenciados.has(c)), ...novos];
}

// Cadastro de membros: painel, formulário e cálculo dos cargos.
import { painelV2, BANNERS } from './visual.js';
import { CARGO_MULHER, SEPARADOR_SOCIAL } from './ticket.js';
// O elo não é mais escolhido aqui: vem do Riot ID (veja valorant.js).
const GRUPOS = {
  idade: {
    label: 'Tem 18 anos ou mais?', obrigatorio: true, separador: SEPARADOR_SOCIAL,
    opcoes: [['sim', 'Sim', '1578616466557771926'], ['nao', 'Não', null]],
  },
  jogos: {
    label: 'Quais jogos você joga?', separador: '1578805272087105686',
    opcoes: [['valorant', 'Valorant', '1577861665129766912'], ['fortnite', 'Fortnite', '1578616354066534441'], ['roblox', 'Roblox', '1578616398324695062']],
  },
};
export const painelCadastro = () => ({ type: 4, data: painelV2({
  banner: BANNERS.cadastro,
  intro: '## 📝 Complete o seu cadastro\nLeva menos de um minuto e libera tudo que a comunidade tem de melhor.',
  secoes: [
    '### O que você libera\n🎯 **Lobbies:** entre nos grupos com o seu elo e pegue o código.\n🔔 **Chamados:** seja marcado quando procurarem alguém do seu elo.\n🤝 **Galera:** os cargos mostram quem joga o mesmo que você.',
    '### 🎮 Valorant\nInforme o seu **Riot ID** (`Nome#TAG`). O bot lê o seu rank, entrega o cargo de elo e atualiza sozinho. Guardamos só o seu Riot ID.',
    '### 🙋‍♀️ Cadastro feminino\nUse o botão próprio: abre um ticket privado para a moderação analisar.',
    '### 🔄 Atualizar ou sair\nUse o mesmo botão de cadastro para atualizar: o formulário abre com o que você já marcou. **Desvincular Valorant** remove o seu elo e apaga o vínculo.',
  ],
  rodape: 'O cadastro é necessário para as funções do bot e ajuda a manter a comunidade organizada.',
  botoes: [
    { type: 2, style: 1, custom_id: 'cad:abrir', label: 'Preencher ou atualizar cadastro', emoji: { name: '📝' } },
    { type: 2, style: 2, custom_id: 'tk:abrir', label: 'Solicitar cadastro feminino', emoji: { name: '🙋‍♀️' } },
    { type: 2, style: 4, custom_id: 'val:desvincular', label: 'Desvincular Valorant', emoji: { name: '🧹' } },
  ],
}) });

// O cargo de avisos de live é escolhido no painel /admin.
const grupos = (cargoLives) => ({
  ...GRUPOS,
  ...(cargoLives && { avisos: { label: 'Quer ser avisado das lives?', opcoes: [['lives', 'Sim, me avise', cargoLives, '🔔']] } }),
});

export function formularioCadastro(cargos, cargoLives, riotAtual = '', participaRanking = true, idadeSalva = null) {
  // Quem já tem algum cargo do formulário já preencheu o cadastro.
  const cadastrado = idadeSalva != null || Object.values(GRUPOS).some((g) => g.opcoes.some(([, , cargo]) => cargos.includes(cargo)));
  const campo = ([chave, g]) => {
    const multi = !g.obrigatorio;
    const options = g.opcoes.map(([value, label, cargo, emoji]) => ({
      label, value, ...(emoji && { emoji: { name: emoji } }),
      default: cargo
        ? cargos.includes(cargo)
        : chave === 'idade' && (idadeSalva === 'nao' || (idadeSalva == null && cadastrado && !cargos.includes(g.opcoes[0][2]))),
    }));
    // Escolha única aceita só um padrão (quem tinha os dois cargos escolhe de novo).
    if (!multi && options.filter((o) => o.default).length > 1) options.forEach((o) => { o.default = false; });
    return { type: 18, label: g.label, component: {
      type: 3, custom_id: chave, options, required: !multi,
      min_values: multi ? 0 : 1, max_values: multi ? options.length : 1,
    } };
  };
  const todos = grupos(cargoLives);
  const riot = { type: 18, label: 'Riot ID do Valorant (opcional)', description: 'Ex.: Nome#BR1. O bot lê seu rank e dá o cargo de elo.',
    component: { type: 4, custom_id: 'riot', style: 1, required: false, max_length: 40, placeholder: 'Nome#TAG', ...(riotAtual && { value: riotAtual }) } };
  const ranking = { type: 18, label: 'Rankings da comunidade', description: 'Aparecer nos rankings de elo e desempenho do Valorant.',
    component: { type: 3, custom_id: 'ranking', required: true, min_values: 1, max_values: 1, options: [
      { label: 'Quero participar', value: 'sim', emoji: { name: '🏆' }, default: participaRanking },
      { label: 'Prefiro não aparecer', value: 'nao', emoji: { name: '🙈' }, default: !participaRanking },
    ] } };
  const components = [campo(['idade', todos.idade]), campo(['jogos', todos.jogos]), riot, ...(todos.avisos ? [campo(['avisos', todos.avisos])] : []), ranking];
  return { type: 9, data: { custom_id: 'cad:form', title: 'Meu cadastro', components } };
}

export function calcularCargos(atuais, respostas, cargoLives) {
  const gerenciados = new Set();
  const novos = new Set();
  for (const [chave, g] of Object.entries(grupos(cargoLives))) {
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
  // Cargos que não fazem parte do cadastro (como o elo) são preservados.
  const final = [...atuais.filter((c) => !gerenciados.has(c)), ...novos];
  // Quem tem o cargo Moças mantém o separador mesmo sem o +18.
  if (final.includes(CARGO_MULHER) && !final.includes(SEPARADOR_SOCIAL)) final.push(SEPARADOR_SOCIAL);
  return final;
}

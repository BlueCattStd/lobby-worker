// Conquistas por cargos: definição, cores e posição dos cargos no servidor.
import { SEPARADOR_JOGOS } from './elos.js';

const OURO = 0xf5c542, PRATA = 0xc9ced6, BRONZE = 0xd98e4a;

// Quantas posições de cada ranking semanal ganham cargo (1 = só o primeiro; 3 = top 3).
export const POSICOES_SEMANAIS = 1;
export const CATEGORIAS_SEMANAIS = ['kd', 'subiu', 'vitorias'];
// Todas as chaves possíveis, para limpar sobras de posições que deixaram de existir.
export const SEMANAIS_TODOS = CATEGORIAS_SEMANAIS.flatMap((c) => [1, 2, 3].map((n) => `${c}${n}`));

// Permanentes: dependem da conta ou da atividade. Semanais: acompanham o ranking.
export const CONQUISTAS = [
  { chave: 'vinculado', nome: '🔗 Vinculado', cor: 0xff4655 },
  { chave: 'promovido', nome: '📈 Promovido', cor: 0xffb300 },
  { chave: 'elite', nome: '🌟 Elite', cor: 0xf4d35e },
  { chave: 'veterano', nome: '🏅 Veterano', cor: 0xc77dff },
  { chave: 'anfitriao', nome: '🎮 Anfitrião', cor: 0x2ec4b6 },
  { chave: 'parceiro', nome: '🤝 Parceiro de Squad', cor: 0x4cc9f0 },
  ...[['kd', '🎯 Mira Cirúrgica'], ['subiu', '🚀 Foguete da Semana'], ['vitorias', '👑 Máquina de Vencer']].flatMap(([cat, nome]) =>
    [[1, OURO], [2, PRATA], [3, BRONZE]].slice(0, POSICOES_SEMANAIS).map(([n, cor]) => ({ chave: `${cat}${n}`, nome: `${nome} · ${n}º`, cor, semanal: true, primeiro: n === 1 }))),
];

// Cargo que a pessoa perde enquanto for 1º colocado em algum ranking semanal, e recebe de volta depois.
export const CARGO_SUBSTITUIDO = '1578145787869794304';

export const PERMANENTES_DA_CONTA = ['vinculado', 'promovido', 'elite', 'veterano'];

// Cria os cargos que faltam e os coloca logo acima do separador JOGOS (abaixo do Radiante).
// api(metodo, caminho, corpo) devolve a resposta do Discord.
export async function criarCargos(api, guild, existentes = {}) {
  const lista = await api('GET', `/guilds/${guild}/roles`);
  if (!lista?.ok) return { ok: false, erro: 'Não consegui ler os cargos do servidor.' };
  const cargos = await lista.json();
  const porId = new Map(cargos.map((c) => [c.id, c]));
  const ancora = porId.get(SEPARADOR_JOGOS);
  if (!ancora) return { ok: false, erro: 'Não achei o cargo separador JOGOS.' };

  const mapa = { ...existentes };
  const novos = [];
  for (const c of CONQUISTAS) {
    if (mapa[c.chave] && porId.has(mapa[c.chave])) continue;
    const r = await api('POST', `/guilds/${guild}/roles`, { name: c.nome, color: c.cor, hoist: !!c.primeiro, mentionable: false, permissions: '0' });
    if (!r?.ok) return { ok: false, erro: 'Não consegui criar os cargos. Dê ao bot a permissão Gerenciar cargos.', mapa, criados: novos.length };
    mapa[c.chave] = (await r.json()).id;
    novos.push(c.chave);
  }
  if (novos.length) {
    // O primeiro da lista fica mais alto; todos logo acima do separador JOGOS.
    const ordem = CONQUISTAS.map((c) => mapa[c.chave]);
    const base = ancora.position;
    const posicoes = ordem.map((id, n) => ({ id, position: base + (ordem.length - n) }));
    const r = await api('PATCH', `/guilds/${guild}/roles`, posicoes);
    if (!r?.ok) return { ok: true, mapa, criados: novos.length, aviso: 'Criei os cargos, mas não consegui posicioná-los. Suba o cargo do bot acima do Radiante e rode o comando de novo.' };
  }
  return { ok: true, mapa, criados: novos.length };
}

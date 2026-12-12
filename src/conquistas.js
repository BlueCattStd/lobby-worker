// Conquistas por cargos: definição, cores e posição dos cargos no servidor.
import { SEPARADOR_JOGOS } from './elos.js';

// Conquistas disputadas: só o 1º colocado atual tem o cargo; perde quando alguém passa à frente.
export const SEMANAIS = [
  { cat: 'hs', nome: '🎯 Headhunter', cor: 0xff4655 },
  { cat: 'kd', nome: '💀 Ceifador', cor: 0x9b59b6 },
  { cat: 'subiu', nome: '🚀 Foguete', cor: 0xff8c42 },
  { cat: 'vitorias', nome: '🏆 Win Machine', cor: 0xf5c542 },
  { cat: 'acs', nome: '🩹 Machuca mas Não Mata', cor: 0x4cc9f0 },
];
export const CATEGORIAS_SEMANAIS = SEMANAIS.map((c) => c.cat);
export const CHAVES_PRIMEIRO = CATEGORIAS_SEMANAIS.map((c) => `${c}1`);
// Chaves antigas de 2º e 3º lugar entram só para limpar cargos que sobraram.
export const SEMANAIS_TODOS = CATEGORIAS_SEMANAIS.flatMap((c) => [1, 2, 3].map((n) => `${c}${n}`));
export const POSICOES_SEMANAIS = 1;

// Permanentes: dependem da conta ou da atividade. Disputadas: acompanham o ranking.
export const CONQUISTAS = [
  { chave: 'vinculado', nome: '🫆 𝙑𝙚𝙧𝙞𝙛𝙞𝙘𝙖𝙙𝙤', cor: 0xff4655 },
  { chave: 'elite', nome: '🌟 Elite', cor: 0xf4d35e },
  { chave: 'veterano', nome: '🏅 Veterano', cor: 0xc77dff },
  { chave: 'anfitriao', nome: '🎮 Anfitrião', cor: 0x2ec4b6 },
  { chave: 'parceiro', nome: '🤝 Parceiro de Squad', cor: 0x4cc9f0 },
  ...SEMANAIS.map((c) => ({ chave: `${c.cat}1`, nome: c.nome, cor: c.cor, semanal: true, primeiro: true })),
];

// Cargo que a pessoa perde enquanto for 1º colocado em algum ranking, e recebe de volta depois.
export const CARGO_SUBSTITUIDO = '1578145787869794304';

export const PERMANENTES_DA_CONTA = ['vinculado', 'elite', 'veterano'];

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
    // Cargos que já existem ficam como estão: nome, cor e ordem podem ter sido personalizados no servidor.
    if (mapa[c.chave] && porId.has(mapa[c.chave])) continue;
    const r = await api('POST', `/guilds/${guild}/roles`, { name: c.nome, color: c.cor, hoist: !!c.primeiro, mentionable: false, permissions: '0' });
    if (!r?.ok) return { ok: false, erro: 'Não consegui criar os cargos. Dê ao bot a permissão Gerenciar cargos.', mapa, criados: novos.length };
    mapa[c.chave] = (await r.json()).id;
    novos.push(c.chave);
  }
  if (novos.length) {
    // Só os cargos novos são posicionados: logo acima do separador JOGOS. A ordem dos que já existem não muda.
    const ordem = novos.map((chave) => mapa[chave]);
    const base = ancora.position;
    const posicoes = ordem.map((id, n) => ({ id, position: base + (ordem.length - n) }));
    const r = await api('PATCH', `/guilds/${guild}/roles`, posicoes);
    if (!r?.ok) return { ok: true, mapa, criados: novos.length, aviso: 'Criei os cargos, mas não consegui posicioná-los. Suba o cargo do bot acima do Radiante e rode o comando de novo.' };
  }
  return { ok: true, mapa, criados: novos.length };
}

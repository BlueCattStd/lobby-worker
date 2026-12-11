// Conquistas por cargos: definição, cores e posição dos cargos no servidor.
import { SEPARADOR_JOGOS } from './elos.js';

// Conquistas semanais: só o 1º colocado atual tem o cargo; perde quando alguém passa à frente.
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

// Permanentes: dependem da conta ou da atividade. Semanais: acompanham o ranking.
export const CONQUISTAS = [
  { chave: 'vinculado', nome: '🔗 Vinculado', cor: 0xff4655 },
  { chave: 'promovido', nome: '📈 Promovido', cor: 0xffb300 },
  { chave: 'elite', nome: '🌟 Elite', cor: 0xf4d35e },
  { chave: 'veterano', nome: '🏅 Veterano', cor: 0xc77dff },
  { chave: 'anfitriao', nome: '🎮 Anfitrião', cor: 0x2ec4b6 },
  { chave: 'parceiro', nome: '🤝 Parceiro de Squad', cor: 0x4cc9f0 },
  ...SEMANAIS.map((c) => ({ chave: `${c.cat}1`, nome: c.nome, cor: c.cor, semanal: true, primeiro: true })),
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
  let atualizados = 0;
  for (const c of CONQUISTAS) {
    const existente = mapa[c.chave] && porId.get(mapa[c.chave]);
    if (existente) {
      const hoist = !!c.primeiro;
      if (existente.name !== c.nome || existente.color !== c.cor || existente.hoist !== hoist) {
        const r = await api('PATCH', `/guilds/${guild}/roles/${existente.id}`, { name: c.nome, color: c.cor, hoist });
        if (r?.ok) atualizados += 1;
      }
      continue;
    }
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
    if (!r?.ok) return { ok: true, mapa, criados: novos.length, atualizados, aviso: 'Criei os cargos, mas não consegui posicioná-los. Suba o cargo do bot acima do Radiante e rode o comando de novo.' };
  }
  return { ok: true, mapa, criados: novos.length, atualizados };
}

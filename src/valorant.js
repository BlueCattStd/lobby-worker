// Vínculo com o Valorant: lê o rank pela API da HenrikDev e mantém os cargos de elo.
import { ELOS, aplicarValorant, removerValorant, sincronizarCargos } from './elos.js';
import { mensagemRanking, mensagemIntro, mensagemCategoria, ORDEM_RANKINGS, classificar, semanaDe } from './ranking.js';
import { CONQUISTAS, PERMANENTES_DA_CONTA, CARGO_SUBSTITUIDO, POSICOES_SEMANAIS, SEMANAIS_TODOS, CATEGORIAS_SEMANAIS, CHAVES_PRIMEIRO, criarCargos } from './conquistas.js';

const HENRIK = 'https://api.henrikdev.xyz/valorant';
const DISCORD = 'https://discord.com/api/v10';
const DIA = 24 * 3600 * 1000;
const INTERVALO = 30 * 60 * 1000; // de quanto em quanto tempo o elo de cada conta é conferido
const LOTE = 8; // contas por minuto (elo + desempenho ficam abaixo de 30 pedidos/min da chave básica)
const ESPERA_VINCULO = 60 * 1000;
const ESPERA_ATUALIZAR = 10 * 60 * 1000;

// Uma tarefa por vez, para os pedidos não passarem do limite da API.
function naFila(obj, tarefa) {
  const proxima = (obj.fila ?? Promise.resolve()).then(tarefa);
  obj.fila = proxima.catch((e) => console.error('valorant', e.message));
  return proxima;
}

async function henrik(obj, caminho) {
  if (!obj.env.HENRIK_API_KEY) throw Object.assign(new Error('falta o secret HENRIK_API_KEY'), { status: 500, config: true });
  const r = await fetch((obj.env.HENRIK_API ?? HENRIK) + caminho, {
    headers: { authorization: obj.env.HENRIK_API_KEY },
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw Object.assign(new Error(`HenrikDev ${r.status}`), { status: r.status });
  return (await r.json()).data;
}

const discord = (obj, metodo, caminho, corpo) => fetch((obj.env.DISCORD_API ?? DISCORD) + caminho, {
  method: metodo,
  headers: { authorization: `Bot ${obj.env.DISCORD_TOKEN}`, 'content-type': 'application/json' },
  body: corpo && JSON.stringify(corpo),
  signal: AbortSignal.timeout(10000),
}).catch(() => null);

const TIERS = { iron: 'ferro', bronze: 'bronze', silver: 'prata', gold: 'ouro', platinum: 'platina', diamond: 'diamante', ascendant: 'ascendente', immortal: 'imortal', radiant: 'radiante' };

// Ids dos tiers: 3 a 5 Ferro, de três em três até Imortal (24 a 26) e 27 Radiante.
export function eloDe(tier) {
  const porNome = TIERS[tier?.name?.toLowerCase().split(' ')[0]];
  if (porNome) return porNome;
  return tier?.id >= 3 ? ELOS[Math.min(Math.floor((tier.id - 3) / 3), 8)][0] : null;
}

// Rank atual; sem rank, o último ato em que a conta teve um.
function descobrirElo(m) {
  const atual = eloDe(m?.current?.tier);
  if (atual) return atual;
  for (const t of [...(m?.seasonal ?? [])].reverse()) {
    const e = eloDe(t.end_tier);
    if (e) return e;
  }
  return null;
}

export function lerRiotId(texto) {
  const m = /^(.{3,16})#([A-Za-z0-9]{3,5})$/u.exec(String(texto ?? '').trim());
  return m && { nome: m[1].trim(), tag: m[2] };
}

function mensagemErro(e) {
  if (e.status === 404) return 'Não encontrei essa conta. Confira o nome e a tag (Nome#TAG).';
  if (e.status === 429) return 'Muitas consultas agora. Tente de novo em um minuto.';
  if (e.config || e.status === 401 || e.status === 403) return 'A consulta ao Valorant não está configurada direito. Avise a moderação.';
  return 'Não consegui consultar o Valorant agora. Tente mais tarde.';
}

// Devolve o elo e guarda no registro o patamar exato e o RR, usados no ranking.
const consultarElo = async (obj, rec) => {
  const m = await henrik(obj, `/v3/by-puuid/mmr/${rec.region}/pc/${rec.puuid}`);
  const atual = m?.current;
  if (atual?.tier?.id >= 3) { rec.tier = atual.tier.id; rec.rr = atual.rr ?? null; }
  else { delete rec.tier; delete rec.rr; }
  return descobrirElo(m);
};

// Para Imortal+ (tier >= 24), o RR já é contínuo entre divisões e Radiante.
const pontosDe = (rec) => (rec.tier >= 3 ? (Math.min(rec.tier, 24) - 3) * 100 + (rec.rr ?? 0) : null);

function registrarPontos(rec, vAntes, agora) {
  const v = pontosDe(rec);
  if (v == null) {
    delete rec.v;
    delete rec.semana;
    return;
  }
  const sem = semanaDe(agora);
  if (rec.semana?.id !== sem) rec.semana = { id: sem, base: vAntes ?? v };
  rec.v = v;
}

async function atualizarRegistro(obj, rec) {
  const antes = rec.elo;
  const vAntes = rec.v;
  const agora = Date.now();
  rec.elo = (await consultarElo(obj, rec)) ?? rec.elo;
  registrarPontos(rec, vAntes, agora);
  if (rec.elo !== antes) console.log('valorant elo mudou', rec.nome, antes, '->', rec.elo);
  rec.verificado = agora;
  rec.proximo = rec.verificado + INTERVALO;
  rec.falhas = 0;
  await avaliarPermanentes(obj, rec).catch((e) => console.error('conquistas', e.message));
  await obj.ctx.storage.put(`v:${rec.discord}`, rec);
}

// Aplica uma mudança de cargos no membro. Devolve 'ok', 'igual', 'saiu' ou 'erro'.
async function ajustarCargos(obj, rec, funcao) {
  const g = await discord(obj, 'GET', `/guilds/${rec.guild}/members/${rec.discord}`);
  if (g?.status === 404) return 'saiu';
  if (!g?.ok) return 'erro';
  const { roles } = await g.json();
  return sincronizarCargos((m, c, b) => discord(obj, m, c, b), rec.guild, rec.discord, roles, funcao(roles));
}

// Cargos de conquista permanentes que a conta já ganhou; usados para garantir que não se percam.
async function cargosDaConta(obj, rec) {
  const cfg = await obj.ctx.storage.get(`conq:${rec.guild}`);
  if (!cfg) return [];
  return (rec.conq ?? []).filter((k) => PERMANENTES_DA_CONTA.includes(k)).map((k) => cfg[k]).filter(Boolean);
}
export const cargosDeConquista = async (obj, id) => {
  const rec = await obj.ctx.storage.get(`v:${id}`);
  return rec ? cargosDaConta(obj, rec) : [];
};

const apagar = (obj, rec) => obj.ctx.storage.delete([`v:${rec.discord}`, `riot:${rec.puuid}`]);

export const consultar = (obj, id) => obj.ctx.storage.get(`v:${id}`);

export const vincular = (obj, { discord: id, guild, usuario, texto }) => naFila(obj, async () => {
  const db = obj.ctx.storage;
  const riot = lerRiotId(texto);
  if (!riot) return { ok: false, erro: 'Riot ID inválido. Use o formato Nome#TAG, como aparece no jogo.' };
  const atual = await db.get(`v:${id}`);
  const agora = Date.now();
  const mesma = atual && atual.nome.toLowerCase() === riot.nome.toLowerCase() && atual.tag.toLowerCase() === riot.tag.toLowerCase();

  if (mesma) {
    let mudouUsuario = false;
    if (usuario && atual.usuario !== usuario) { atual.usuario = usuario; mudouUsuario = true; }
    if (agora - (atual.verificado ?? 0) >= ESPERA_ATUALIZAR) {
      try { await atualizarRegistro(obj, atual); } catch (e) { console.error('valorant', e.message); return { ok: false, erro: mensagemErro(e) }; }
    } else if (mudouUsuario) {
      await db.put(`v:${id}`, atual);
    }
    return { ok: true, elo: atual.elo, nome: atual.nome, tag: atual.tag };
  }

  if (((await db.get(`espera:${id}`)) ?? 0) > agora) return { ok: false, erro: 'Aguarde um minuto antes de vincular de novo.' };
  await db.put(`espera:${id}`, agora + ESPERA_VINCULO);
  try {
    const c = await henrik(obj, `/v2/account/${encodeURIComponent(riot.nome)}/${encodeURIComponent(riot.tag)}`);
    const dono = await db.get(`riot:${c.puuid}`);
    if (dono && dono !== id) return { ok: false, erro: 'Essa conta já está vinculada a outra pessoa. Se for sua, chame a moderação.' };
    const mesmaConta = atual?.puuid === c.puuid;
    const rec = {
      ...(mesmaConta ? atual : {}),
      discord: id, guild, usuario, nome: c.name, tag: c.tag, puuid: c.puuid, region: c.region,
      elo: mesmaConta ? atual.elo : null, falhas: 0,
    };
    if (!mesmaConta && atual) {
      if (atual.desde) rec.desde = atual.desde;
      if (atual.conq) rec.conq = atual.conq.filter((k) => k !== 'elite');
    }
    const vAntes = mesmaConta ? atual.v : undefined;
    rec.elo = (await consultarElo(obj, rec)) ?? rec.elo;
    registrarPontos(rec, vAntes, agora);
    rec.verificado = agora;
    rec.proximo = agora + INTERVALO;
    if (atual && !mesmaConta) await db.delete(`riot:${atual.puuid}`);
    await avaliarPermanentes(obj, rec).catch((e) => console.error('conquistas', e.message));
    if (!mesmaConta && atual?.conq?.includes('elite') && !rec.conq?.includes('elite')) {
      const cfg = await db.get(`conq:${guild}`);
      if (cfg?.elite) await mexerCargo(obj, guild, id, cfg.elite, false);
    }
    await db.put({ [`v:${id}`]: rec, [`riot:${rec.puuid}`]: id });
    return { ok: true, elo: rec.elo, nome: rec.nome, tag: rec.tag };
  } catch (e) {
    if (e.status !== 429) await db.delete(`espera:${id}`);
    console.error('valorant', e.message);
    return { ok: false, erro: mensagemErro(e) };
  }
});

export const desvincular = (obj, id) => naFila(obj, async () => {
  const rec = await obj.ctx.storage.get(`v:${id}`);
  if (!rec) return { vinculado: false };
  const r = await ajustarCargos(obj, rec, removerValorant);
  if (r === 'erro') return { vinculado: true, ok: false }; // mantém o vínculo para tentar de novo
  await tirarConquistasDaConta(obj, rec).catch((e) => console.error('conquistas', e.message));
  await apagar(obj, rec);
  return { vinculado: true, ok: true };
});

// A cada minuto atualiza algumas contas; cada conta é conferida uma vez por dia.
export const cron = (obj) => naFila(obj, async () => {
  const agora = Date.now();
  // Uma vez: reconfere todas as contas já vinculadas, para devolver conquistas que o cadastro apagou.
  if (!(await obj.ctx.storage.get('backfill:conquistas1'))) {
    for (const rec of (await obj.ctx.storage.list({ prefix: 'v:' })).values()) {
      rec.proximo = 0;
      rec.conq = (rec.conq ?? []).filter((k) => k !== 'promovido');
      await obj.ctx.storage.put(`v:${rec.discord}`, rec);
    }
    await obj.ctx.storage.put('backfill:conquistas1', agora);
  }
  // Painéis e cargos disputados usam só a API do Discord e precisam ficar sincronizados no mesmo minuto.
  const paineisAtualizados = await atualizarPaineisRanking(obj).catch((e) => { console.error('ranking', e.message); return new Set(); });
  if (await atualizarSemanais(obj, paineisAtualizados).catch((e) => { console.error('disputadas', e.message); return false; })) return;
  if (paineisAtualizados.size) return;
  const contas = [...(await obj.ctx.storage.list({ prefix: 'v:' })).values()]
    .filter((r) => (r.proximo ?? 0) <= agora).sort((a, b) => (a.proximo ?? 0) - (b.proximo ?? 0)).slice(0, LOTE);
  for (const rec of contas) {
    try {
      await atualizarRegistro(obj, rec);
      const garantidos = await cargosDaConta(obj, rec);
      const r = await ajustarCargos(obj, rec, (cargos) => [...new Set([...aplicarValorant(cargos, rec.elo), ...garantidos])]);
      if (r === 'saiu') await apagar(obj, rec);
      else if (r === 'erro') { rec.proximo = Date.now() + 3600 * 1000; await obj.ctx.storage.put(`v:${rec.discord}`, rec); }
    } catch (e) {
      console.error('valorant cron', rec.nome, e.message);
      if (e.status === 429) break;
      rec.falhas = (rec.falhas ?? 0) + 1;
      rec.proximo = Date.now() + (rec.falhas >= 5 ? DIA : 3600 * 1000);
      await obj.ctx.storage.put(`v:${rec.discord}`, rec);
    }
  }
  await atualizarDesempenho(obj).catch((e) => console.error('desempenho', e.message));
});

// ---- Conquistas por cargos ----
const cargoDe = (obj, guild, chave) => obj.ctx.storage.get(`conq:${guild}`).then((c) => c?.[chave]);

// Dá ou tira um cargo. Devolve true se não precisa tentar de novo (inclusive quando a pessoa saiu do servidor).
async function mexerCargo(obj, guild, user, role, dar) {
  const r = await discord(obj, dar ? 'PUT' : 'DELETE', `/guilds/${guild}/members/${user}/roles/${role}`);
  if (r?.ok) return true;
  if (r?.status === 404) {
    const j = await r.clone().json().catch(() => ({}));
    if (j.code !== 10011) return true; // 404 de membro: a pessoa saiu do servidor
    console.error('conquista cargo: o cargo não existe mais', role);
    return false;
  }
  console.error('conquista cargo', role, r?.status, await r?.text().catch(() => ''));
  return false;
}

// Regras permanentes ligadas à conta. Só chamam o Discord uma vez por conquista.
async function avaliarPermanentes(obj, rec) {
  const cfg = await obj.ctx.storage.get(`conq:${rec.guild}`);
  const agora = Date.now();
  rec.desde ??= agora;
  rec.eloInicial ??= rec.elo;
  if (!cfg) return;
  const idx = (e) => ELOS.findIndex((x) => x[0] === e);
  const regras = {
    vinculado: true,
    elite: idx(rec.elo) >= 7,
    veterano: agora - rec.desde >= 30 * DIA,
  };
  rec.conq ??= [];
  for (const [chave, ok] of Object.entries(regras)) {
    if (ok && cfg[chave] && !rec.conq.includes(chave) && await mexerCargo(obj, rec.guild, rec.discord, cfg[chave], true)) rec.conq.push(chave);
  }
}

async function tirarConquistasDaConta(obj, rec) {
  const cfg = await obj.ctx.storage.get(`conq:${rec.guild}`);
  if (!cfg) return;
  for (const chave of PERMANENTES_DA_CONTA) if (cfg[chave]) await mexerCargo(obj, rec.guild, rec.discord, cfg[chave], false);
  const sem = await obj.ctx.storage.get(`semanais:${rec.guild}`);
  if (!sem) return;
  for (const k of SEMANAIS_TODOS) if (sem.mapa?.[k] === rec.discord && cfg[k]) await mexerCargo(obj, rec.guild, rec.discord, cfg[k], false);
  if (sem.removidos?.includes(rec.discord) && await mexerCargo(obj, rec.guild, rec.discord, CARGO_SUBSTITUIDO, true)) {
    sem.removidos = sem.removidos.filter((x) => x !== rec.discord);
    await obj.ctx.storage.put(`semanais:${rec.guild}`, sem);
  }
}

// Contagem de lobbies (criou/entrou) para Anfitrião e Parceiro de Squad.
const METAS_LOBBY = { criou: ['anfitriao', 5], entrou: ['parceiro', 10] };
export const registrarLobby = (obj, guild, user, tipo) => naFila(obj, async () => {
  const chave = `cont:${user}`;
  const c = (await obj.ctx.storage.get(chave)) ?? { criou: 0, entrou: 0, conq: [] };
  c[tipo] += 1;
  const [conquista, meta] = METAS_LOBBY[tipo];
  const role = await cargoDe(obj, guild, conquista);
  if (role && c[tipo] >= meta && !c.conq.includes(conquista) && await mexerCargo(obj, guild, user, role, true)) c.conq.push(conquista);
  await obj.ctx.storage.put(chave, c);
});

// Conquistas disputadas: só o 1º de cada ranking tem o cargo; quem perde a posição perde o cargo.
async function atualizarSemanais(obj, forcar = new Set()) {
  const agora = Date.now();
  let trabalhou = false;
  for (const [chave, cfg] of await obj.ctx.storage.list({ prefix: 'conq:' })) {
    const guild = chave.slice('conq:'.length);
    const estado = (await obj.ctx.storage.get(`semanais:${guild}`)) ?? { em: 0, mapa: {}, removidos: [] };
    if (!forcar.has(guild) && agora - estado.em < INTERVALO_RANKING) continue;
    trabalhou = true;
    const todos = await vinculos(obj, guild);
    const tops = classificar(todos);
    const novo = {};
    for (const cat of CATEGORIAS_SEMANAIS) for (let n = 0; n < POSICOES_SEMANAIS; n++) novo[`${cat}${n + 1}`] = tops[cat][n]?.discord ?? null;
    // Confere o que cada pessoa realmente tem no Discord e corrige a diferença. Assim uma falha
    // passada (cargo que não saiu) é consertada no ciclo seguinte, sem depender do histórico.
    const envolvidos = new Set([...Object.values(estado.mapa), ...Object.values(novo)].filter(Boolean));
    // Algumas outras contas por ciclo, em rodízio, para achar sobras antigas.
    const outros = todos.map((r) => r.discord).filter((id) => !envolvidos.has(id));
    const cursor = (estado.cursor ?? 0) % Math.max(outros.length, 1);
    const extras = outros.slice(cursor, cursor + 5);
    const porId = new Map(todos.map((r) => [r.discord, r]));
    let saiuAlguem = false;
    for (const quem of [...envolvidos, ...extras]) {
      const desejados = new Set(Object.entries(novo).filter(([, u]) => u === quem).map(([k]) => k));
      const g = await discord(obj, 'GET', `/guilds/${guild}/members/${quem}`);
      if (g?.status === 404) {
        const rec = porId.get(quem);
        if (rec) await apagar(obj, rec);
        if (Object.values(novo).includes(quem)) saiuAlguem = true;
        continue;
      }
      if (!g?.ok) continue;
      const { roles } = await g.json();
      for (const k of SEMANAIS_TODOS) {
        if (!cfg[k]) continue;
        if (roles.includes(cfg[k]) !== desejados.has(k)) await mexerCargo(obj, guild, quem, cfg[k], desejados.has(k));
      }
    }
    // Quem é 1º em algum ranking perde o cargo substituído; ao deixar de ser, recebe de volta.
    const primeiros = new Set(CHAVES_PRIMEIRO.map((k) => novo[k]).filter(Boolean));
    const removidos = new Set(estado.removidos ?? []);
    for (const quem of primeiros) {
      if (removidos.has(quem)) continue;
      const g = await discord(obj, 'GET', `/guilds/${guild}/members/${quem}`);
      if (!g?.ok) continue;
      // Só retira (e depois devolve) quem realmente tem o cargo.
      if (!(await g.json()).roles.includes(CARGO_SUBSTITUIDO)) continue;
      if (await mexerCargo(obj, guild, quem, CARGO_SUBSTITUIDO, false)) removidos.add(quem);
    }
    for (const quem of [...removidos]) {
      if (!primeiros.has(quem) && await mexerCargo(obj, guild, quem, CARGO_SUBSTITUIDO, true)) removidos.delete(quem);
    }
    const proximoEm = saiuAlguem ? agora - INTERVALO_RANKING + 60 * 1000 : agora;
    await obj.ctx.storage.put(`semanais:${guild}`, { em: proximoEm, mapa: novo, removidos: [...removidos], cursor: cursor + 5 });
  }
  return trabalhou;
}

export const criarConquistas = async (obj, guild) => {
  const atual = (await obj.ctx.storage.get(`conq:${guild}`)) ?? {};
  const r = await criarCargos((m, c, b) => discord(obj, m, c, b), guild, atual);
  if (r.mapa) await obj.ctx.storage.put(`conq:${guild}`, r.mapa);
  return r;
};

// Estatísticas das últimas ranqueadas, para os rankings de desempenho. Poucas contas por minuto.
const INTERVALO_DESEMPENHO = INTERVALO; // igual ao elo: todos os rankings usam dados com a mesma idade
const LOTE_DESEMPENHO = 6;
const saldoRr10 = (hist) => {
  const lista = Array.isArray(hist) ? hist : hist?.history;
  if (!Array.isArray(lista) || !lista.length) return null;
  return lista.slice(0, 10).reduce((s, x) => s + (x.last_change ?? x.mmr_change_to_last_game ?? 0) + (x.refunded_rr ?? 0), 0);
};
async function atualizarDesempenho(obj) {
  const agora = Date.now();
  const contas = [...(await obj.ctx.storage.list({ prefix: 'v:' })).values()]
    .filter((r) => (r.proxDesemp ?? 0) <= agora).sort((a, b) => (a.proxDesemp ?? 0) - (b.proxDesemp ?? 0)).slice(0, LOTE_DESEMPENHO);
  for (const lido of contas) {
    const rec = (await obj.ctx.storage.get(`v:${lido.discord}`)) ?? lido;
    try {
      const l = await henrik(obj, `/v4/by-puuid/matches/${rec.region}/pc/${rec.puuid}?mode=competitive&size=10`);
      const hist = await henrik(obj, `/v2/by-puuid/mmr-history/${rec.region}/pc/${rec.puuid}`).catch(() => null);
      const r = resumoPartidas(l, rec.puuid);
      const rr10 = saldoRr10(hist);
      rec.desemp = r
        ? { jogos: r.jogos, vitorias: r.vitorias, maiorSequencia: r.maiorSequencia, kd: r.kd, acs: r.acs, hs: r.hs, ...(rr10 != null && { rr10 }), em: agora }
        : (rr10 != null ? { jogos: 0, vitorias: 0, kd: 0, rr10, em: agora } : null);
      rec.proxDesemp = agora + INTERVALO_DESEMPENHO;
    } catch (e) {
      console.error('desempenho', rec.nome, e.status ?? e.message);
      if (e.status === 429) break;
      rec.proxDesemp = agora + 3600 * 1000;
    }
    await obj.ctx.storage.put(`v:${rec.discord}`, rec);
  }
}

// Resume as últimas partidas ranqueadas do jogador. Campos ausentes na resposta só deixam o dado de fora.
function resumoPartidas(lista, puuid) {
  const t = { jogos: 0, vitorias: 0, abates: 0, mortes: 0, assist: 0, score: 0, rodadas: 0, dano: 0, cab: 0, corpo: 0, perna: 0, forma: [], agentes: {} };
  let sequencia = 0, maiorSequencia = 0;
  const quando = (p) => Date.parse(p.metadata?.started_at ?? '') || 0;
  const ordenada = [...(Array.isArray(lista) ? lista : [])].sort((a, b) => quando(b) - quando(a)); // mais recente primeiro
  for (const p of ordenada) {
    const eu = (p.players?.all_players ?? p.players ?? []).find?.((x) => x.puuid === puuid);
    if (!eu) continue;
    const rodadasPartida = p.metadata?.rounds_played ?? p.rounds?.length ?? (p.teams ?? []).reduce?.((a, x) => a + (x.rounds?.won ?? 0), 0) ?? 0;
    const algumVenceu = Array.isArray(p.teams) ? p.teams.some((x) => x.won) : Object.values(p.teams ?? {}).some((x) => x?.has_won);
    if (!algumVenceu && rodadasPartida <= 3) continue; // ignora remakes
    const st = eu.stats ?? {};
    const time = eu.team_id ?? eu.team;
    const venceu = (p.teams ?? []).find?.((x) => x.team_id === time)?.won ?? p.teams?.[String(time).toLowerCase()]?.has_won;
    t.jogos++;
    if (venceu) t.vitorias++;
    sequencia = venceu ? sequencia + 1 : 0;
    maiorSequencia = Math.max(maiorSequencia, sequencia);
    t.forma.push(venceu ? 'V' : 'D');
    t.abates += st.kills ?? 0; t.mortes += st.deaths ?? 0; t.assist += st.assists ?? 0; t.score += st.score ?? 0;
    t.dano += st.damage?.dealt ?? st.damage_made ?? 0;
    t.cab += st.headshots ?? 0; t.corpo += st.bodyshots ?? 0; t.perna += st.legshots ?? 0;
    t.rodadas += rodadasPartida;
    const ag = eu.agent?.name ?? eu.character;
    if (ag) t.agentes[ag] = (t.agentes[ag] ?? 0) + 1;
  }
  if (!t.jogos) return null;
  const tiros = t.cab + t.corpo + t.perna;
  const ranking = Object.entries(t.agentes).sort((a, b) => b[1] - a[1]);
  const topo = ranking[0];
  const media = (n) => Math.round((n / t.jogos) * 10) / 10;
  return {
    jogos: t.jogos, vitorias: t.vitorias, maiorSequencia, forma: t.forma.join(' '),
    mediaK: media(t.abates), mediaD: media(t.mortes), mediaA: media(t.assist),
    agentes: ranking.slice(0, 3),
    kd: t.mortes ? t.abates / t.mortes : t.abates,
    acs: t.rodadas ? Math.round(t.score / t.rodadas) : null,
    adr: t.rodadas && t.dano ? Math.round(t.dano / t.rodadas) : null,
    hs: tiros ? Math.round((t.cab / tiros) * 100) : null,
    agente: topo?.[0], agenteJogos: topo?.[1],
  };
}

const CACHE_PERFIL = 10 * 60 * 1000;

// Dados do mini card. Contas vinculadas usam o puuid salvo; as outras são buscadas pelo Riot ID.
export const perfil = (obj, { id, texto, livre }) => naFila(obj, async () => {
  const db = obj.ctx.storage;
  let rec;
  if (id) {
    rec = await db.get(`v:${id}`);
    if (!rec) return { ok: false, erro: 'Essa pessoa ainda não vinculou o Valorant.' };
  } else {
    const riot = lerRiotId(texto);
    if (!riot) return { ok: false, erro: 'Riot ID inválido. Use o formato Nome#TAG.' };
    const igual = (a, b) => a.toLowerCase() === b.toLowerCase();
    rec = [...(await db.list({ prefix: 'v:' })).values()].find((r) => igual(r.nome, riot.nome) && igual(r.tag, riot.tag));
    if (!rec) {
      if (!livre) return { ok: false, erro: 'Só dá para pesquisar quem vinculou o Valorant no servidor.' };
      rec = { nome: riot.nome, tag: riot.tag };
    }
  }
  const chave = `pf3:${rec.nome.toLowerCase()}#${rec.tag.toLowerCase()}`;
  const guardado = await db.get(chave);
  const agora = Date.now();
  if (guardado && agora - guardado.em < CACHE_PERFIL) return { ok: true, dados: { ...guardado, discord: rec.discord } };
  try {
    const conta = rec.puuid
      ? await henrik(obj, `/v2/by-puuid/account/${rec.puuid}`)
      : await henrik(obj, `/v2/account/${encodeURIComponent(rec.nome)}/${encodeURIComponent(rec.tag)}`);
    const m = await henrik(obj, `/v3/by-puuid/mmr/${conta.region}/pc/${conta.puuid}`);
    const recentes = await henrik(obj, `/v4/by-puuid/matches/${conta.region}/pc/${conta.puuid}?mode=competitive&size=10`)
      .then((l) => resumoPartidas(l, conta.puuid)).catch((e) => { console.error('valorant partidas', e.status, e.message); return null; });
    const carta = conta.card;
    const cartaoImg = typeof carta === 'string' ? `https://media.valorant-api.com/playercards/${carta}/wideart.png` : carta?.wide;
    // Sem rank atual, usa o último rank conhecido, como no cargo.
    let tier = m?.current?.tier;
    if (!(tier?.id >= 3)) tier = [...(m?.seasonal ?? [])].reverse().map((t) => t.end_tier).find((t) => t?.id >= 3) ?? tier;
    const dados = {
      nome: conta.name, tag: conta.tag, regiao: conta.region, nivel: conta.account_level, cartaoImg,
      tier, rr: m?.current?.rr, variacao: m?.current?.last_change, posicao: m?.current?.leaderboard_placement,
      pico: m?.peak?.tier, recentes, em: agora,
    };
    await db.put(chave, dados);
    if (rec.discord) {
      const salvo = await db.get(`v:${rec.discord}`);
      if (salvo && salvo.puuid === conta.puuid) {
        const eloAntes = salvo.elo;
        const vAntes = salvo.v;
        salvo.nome = conta.name;
        salvo.tag = conta.tag;
        salvo.region = conta.region;
        if (m?.current?.tier?.id >= 3) { salvo.tier = m.current.tier.id; salvo.rr = m.current.rr ?? null; }
        else { delete salvo.tier; delete salvo.rr; }
        salvo.elo = descobrirElo(m) ?? salvo.elo;
        registrarPontos(salvo, vAntes, agora);
        if (recentes || rec.discord) {
          const hist = await henrik(obj, `/v2/by-puuid/mmr-history/${conta.region}/pc/${conta.puuid}`).catch(() => null);
          const rr10 = saldoRr10(hist);
          if (recentes) {
            salvo.desemp = { jogos: recentes.jogos, vitorias: recentes.vitorias, maiorSequencia: recentes.maiorSequencia, kd: recentes.kd, acs: recentes.acs, hs: recentes.hs, ...(rr10 != null && { rr10 }), em: agora };
            salvo.proxDesemp = agora + INTERVALO_DESEMPENHO;
          } else if (rr10 != null) {
            salvo.desemp = { ...(salvo.desemp ?? { jogos: 0, vitorias: 0, kd: 0 }), rr10, em: agora };
            salvo.proxDesemp = agora + INTERVALO_DESEMPENHO;
          }
        }
        salvo.verificado = agora;
        salvo.proximo = agora + INTERVALO;
        salvo.falhas = 0;
        await avaliarPermanentes(obj, salvo).catch((e) => console.error('conquistas', e.message));
        await db.put(`v:${salvo.discord}`, salvo);
        if (salvo.elo !== eloAntes) {
          const garantidos = await cargosDaConta(obj, salvo);
          await ajustarCargos(obj, salvo, (cargos) => [...new Set([...aplicarValorant(cargos, salvo.elo), ...garantidos])]);
        }
      }
    }
    return { ok: true, dados: { ...dados, discord: rec.discord } };
  } catch (e) {
    console.error('valorant perfil', e.message);
    return { ok: false, erro: mensagemErro(e) };
  }
});

// Ranking: lista os vínculos do servidor. O painel fixo é editado de tempos em tempos pelo cron.
const INTERVALO_RANKING = 30 * 60 * 1000; // painéis e cargos disputados: de 30 em 30 minutos
// Quem escolheu não aparecer nos rankings fica de fora (padrão: participa).
const vinculos = async (obj, guild) => {
  const ocultos = await obj.ctx.storage.list({ prefix: 'rankoculto:' });
  return [...(await obj.ctx.storage.list({ prefix: 'v:' })).values()].filter((r) => r.guild === guild && !ocultos.has(`rankoculto:${r.discord}`));
};

export const participaRanking = async (obj, id) => !(await obj.ctx.storage.get(`rankoculto:${id}`));
export const definirRanking = async (obj, id, participa) => (participa ? obj.ctx.storage.delete(`rankoculto:${id}`) : obj.ctx.storage.put(`rankoculto:${id}`, true));

export const ranking = async (obj, guild) => mensagemRanking(await vinculos(obj, guild));

export const rankingStats = async (obj, guild, cat = 'hs') => mensagemCategoria(cat, await vinculos(obj, guild));

// Painel de desempenho: uma mensagem de abertura e uma por ranking. Refazer o comando apaga o painel anterior.
export const painelRanking = async (obj, guild, canal) => {
  const chave = `ranking:${guild}:stats`;
  const antigo = await obj.ctx.storage.get(chave);
  if (antigo) {
    for (const id of Object.values(antigo.msgs ?? { x: antigo.msg })) if (id) await discord(obj, 'DELETE', `/channels/${antigo.canal}/messages/${id}`);
  }
  const lista = await vinculos(obj, guild);
  const msgs = {};
  const publicar = async (nome, corpo) => {
    const r = await discord(obj, 'POST', `/channels/${canal}/messages`, corpo);
    if (!r?.ok) { console.error('ranking painel', r?.status, await r?.text()); return false; }
    msgs[nome] = (await r.json()).id;
    return true;
  };
  let ok = await publicar('intro', mensagemIntro());
  for (const cat of ORDEM_RANKINGS) if (ok) ok = await publicar(cat, mensagemCategoria(cat, lista));
  await obj.ctx.storage.put(chave, { canal, msgs, em: Date.now() });
  if (ok) await atualizarSemanais(obj, new Set([guild])).catch((e) => console.error('disputadas', e.message));
  return { ok };
};

async function editarMensagem(obj, canal, msg, corpo) {
  for (let t = 0; ; t++) {
    const r = await discord(obj, 'PATCH', `/channels/${canal}/messages/${msg}`, corpo);
    if (r?.status !== 429 || t >= 2) return r;
    const { retry_after: espera = 1 } = await r.clone().json().catch(() => ({}));
    await new Promise((ok) => setTimeout(ok, Math.min(espera, 5) * 1000 + 200));
  }
}

async function atualizarPaineisRanking(obj) {
  const agora = Date.now();
  const atualizados = new Set();
  for (const [chave, cfg] of await obj.ctx.storage.list({ prefix: 'ranking:' })) {
    if (agora - cfg.em < INTERVALO_RANKING) continue;
    const [, guild, tipo = 'elo'] = chave.split(':');
    if (tipo === 'stats') {
      if (!cfg.msgs) { await obj.ctx.storage.delete(chave); continue; } // painel de versão antiga: rode o comando de novo
      const lista = await vinculos(obj, guild);
      let falhou = false;
      for (const [idx, cat] of ORDEM_RANKINGS.entries()) {
        if (!cfg.msgs[cat]) continue;
        if (idx > 0) await new Promise((ok) => setTimeout(ok, 350));
        const r = await editarMensagem(obj, cfg.canal, cfg.msgs[cat], mensagemCategoria(cat, lista, agora));
        if (r?.status === 404) delete cfg.msgs[cat];
        else if (!r?.ok) { falhou = true; console.error('ranking atualizar', cat, r?.status, await r?.text().catch(() => '')); }
      }
      if (!ORDEM_RANKINGS.some((c) => cfg.msgs[c])) { await obj.ctx.storage.delete(chave); continue; }
      const falhas = falhou ? (cfg.falhas ?? 0) + 1 : 0;
      const proximoEm = !falhou || falhas > 2 ? agora : agora - INTERVALO_RANKING + falhas * 60 * 1000;
      if (!falhou || falhas <= 1) atualizados.add(guild); // evita travar o resto do cron em falhas persistentes
      await obj.ctx.storage.put(chave, { ...cfg, falhas, em: proximoEm });
      continue;
    }
    atualizados.add(guild);
    const r = await discord(obj, 'PATCH', `/channels/${cfg.canal}/messages/${cfg.msg}`, mensagemRanking(await vinculos(obj, guild), agora));
    if (r?.status === 404) { await obj.ctx.storage.delete(chave); continue; }
    if (!r?.ok) console.error('ranking atualizar', r?.status);
    await obj.ctx.storage.put(chave, { ...cfg, em: agora });
  }
  return atualizados;
}

// Rotas do painel /admin.
export const painel = async (obj, metodo, rota, d) => {
  const lista = async () => [...(await obj.ctx.storage.list({ prefix: 'v:' })).values()]
    .map((r) => ({ discord: r.discord, usuario: r.usuario, riot: `${r.nome}#${r.tag}`, elo: r.elo, verificado: r.verificado }))
    .sort((a, b) => a.riot.localeCompare(b.riot));
  if (metodo === 'GET' && rota === '') return { status: 200, corpo: { vinculos: await lista() } };
  if (metodo === 'POST' && rota === '/remover') {
    if (!/^\d{17,20}$/.test(d?.discord)) return { status: 400, corpo: { erro: 'Pessoa inválida.' } };
    const r = await desvincular(obj, d.discord);
    if (r.vinculado && !r.ok) return { status: 502, corpo: { erro: 'Não consegui remover os cargos. Confira as permissões do bot.' } };
    return { status: 200, corpo: { vinculos: await lista() } };
  }
  return { status: 404, corpo: { erro: 'Não encontrado.' } };
};

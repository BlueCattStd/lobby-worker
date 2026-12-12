// Avisos de live. A Twitch e a Kick chamam o Worker (webhooks);
// o cron confirma a cada 10 minutos e fecha os avisos de lives encerradas.
const PAUSA = 10 * 60 * 1000; // quedas menores que isso não geram novo aviso
const ATRASO_API = 3 * 60 * 1000; // a API pode demorar a refletir o início
const TEXTO = '🔴 **{nome}** está ao vivo!';
const KICK = 'https://api.kick.com/public/v1';
const HELIX = 'https://api.twitch.tv/helix';
// Cargos com estas permissões não podem ser autoatribuídos no cadastro.
const PERIGOSAS = [1, 2, 3, 4, 5, 13, 17, 27, 28, 29, 30, 34, 40].reduce((s, b) => s | (1n << BigInt(b)), 0n);

async function token(db, env, nome) {
  const salvo = await db.get(`token:${nome}`);
  if (salvo && salvo.expira > Date.now()) return salvo.valor;
  const id = env[`${nome}_CLIENT_ID`];
  const segredo = env[`${nome}_CLIENT_SECRET`];
  if (!id || !segredo) throw new Error(`faltam os secrets ${nome}_CLIENT_ID e ${nome}_CLIENT_SECRET`);
  const url = nome === 'TWITCH' ? 'https://id.twitch.tv/oauth2/token' : 'https://id.kick.com/oauth/token';
  const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: segredo, grant_type: 'client_credentials' }) });
  if (!r.ok) throw new Error(`login recusado (${r.status})`);
  const t = await r.json();
  await db.put(`token:${nome}`, { valor: t.access_token, expira: Date.now() + (t.expires_in - 60) * 1000 });
  return t.access_token;
}

async function api(obj, nome, url, init = {}) {
  const db = obj.ctx.storage;
  const t = await token(db, obj.env, nome);
  const r = await fetch(url, { ...init, headers: {
    authorization: `Bearer ${t}`, 'content-type': 'application/json',
    ...(nome === 'TWITCH' && { 'client-id': obj.env.TWITCH_CLIENT_ID }),
  } });
  if (r.status === 401) await db.delete(`token:${nome}`);
  if (!r.ok) throw Object.assign(new Error(`${r.status} ${(await r.text()).slice(0, 200)}`), { status: r.status });
  return r.status === 204 ? {} : r.json();
}

const PLATAFORMAS = {
  twitch: {
    nome: 'Twitch', emoji: '🟣', link: (c) => `https://twitch.tv/${c}`,
    async idDoCanal(obj, canal) {
      const { data } = await api(obj, 'TWITCH', `${HELIX}/users?login=${canal}`);
      if (!data[0]) throw new Error('canal não encontrado');
      return data[0].id;
    },
    // Devolve null quando está offline.
    async buscar(obj, s) {
      const { data: [l] } = await api(obj, 'TWITCH', `${HELIX}/streams?user_id=${s.twitchId}`);
      return l ? { titulo: l.title, jogo: l.game_name, imagem: l.thumbnail_url?.replace('{width}', '1280').replace('{height}', '720') } : null;
    },
    async inscrever(obj, s, origem) {
      const segredo = obj.env.TWITCH_WEBHOOK_SECRET;
      if (!segredo || segredo.length < 10) throw new Error('falta o secret TWITCH_WEBHOOK_SECRET (10 a 100 caracteres)');
      const ids = [];
      let existentes = null;
      for (const type of ['stream.online', 'stream.offline']) {
        try {
          const { data } = await api(obj, 'TWITCH', `${HELIX}/eventsub/subscriptions`, { method: 'POST', body: JSON.stringify({
            type, version: '1', condition: { broadcaster_user_id: s.twitchId },
            transport: { method: 'webhook', callback: `${origem}/webhooks/twitch`, secret: segredo },
          }) });
          ids.push(data[0].id);
        } catch (e) {
          if (e.status !== 409) throw e;
          existentes ??= (await api(obj, 'TWITCH', `${HELIX}/eventsub/subscriptions?user_id=${s.twitchId}`)).data ?? [];
          const achada = existentes.find((sub) => sub.type === type && sub.transport?.callback === `${origem}/webhooks/twitch`);
          if (achada?.id) ids.push(achada.id);
        }
      }
      return ids;
    },
    cancelar: (obj, id) => api(obj, 'TWITCH', `${HELIX}/eventsub/subscriptions?id=${id}`, { method: 'DELETE' }),
  },
  kick: {
    nome: 'Kick', emoji: '🟢', link: (c) => `https://kick.com/${c}`,
    async canal(obj, slug) {
      const { data } = await api(obj, 'KICK', `${KICK}/channels?slug=${slug}`);
      if (!data?.[0]) throw new Error('canal não encontrado');
      return data[0];
    },
    async idDoCanal(obj, slug) { return String((await this.canal(obj, slug)).broadcaster_user_id); },
    async buscar(obj, s) {
      const c = await this.canal(obj, s.kick);
      return c.stream?.is_live ? { titulo: c.stream_title, jogo: c.category?.name, imagem: c.stream.thumbnail } : null;
    },
    async inscrever(obj, s) {
      const { data } = await api(obj, 'KICK', `${KICK}/events/subscriptions`, { method: 'POST', body: JSON.stringify({
        broadcaster_user_id: Number(s.kickId), method: 'webhook', events: [{ name: 'livestream.status.updated', version: 1 }],
      }) });
      const erro = data?.find((d) => d.error)?.error;
      if (erro) throw new Error(erro);
      return data.map((d) => d.subscription_id);
    },
    cancelar: (obj, id) => api(obj, 'KICK', `${KICK}/events/subscriptions?id=${id}`, { method: 'DELETE' }),
  },
};

// Processa uma tarefa por vez para não publicar o mesmo aviso duas vezes.
function naFila(obj, tarefa) {
  const proxima = (obj.fila ?? Promise.resolve()).then(tarefa);
  obj.fila = proxima.catch((e) => console.error('lives', e.message));
  return proxima;
}

const lista = async (db) => [...(await db.list({ prefix: 's:' })).values()];
const salvar = (db, s) => db.put(`s:${s.id}`, s);
const config = async (db) => ({ canal: '', cargo: '', texto: TEXTO, ...(await db.get('config')) });

const marcacao = ({ cargo }) => (cargo === 'everyone' ? '@everyone ' : cargo ? `<@&${cargo}> ` : '');
const permitidas = ({ cargo }) => (cargo === 'everyone' ? { parse: ['everyone'] } : { roles: cargo ? [cargo] : [] });

function mensagem(cfg, s, ativas) {
  const principal = s.live[ativas[0]];
  const nomes = ativas.map((p) => PLATAFORMAS[p].nome).join(' e ');
  const trocas = { nome: s.discord ? `<@${s.discord}>` : s.nome, plataformas: nomes, titulo: principal.titulo ?? '', categoria: principal.jogo ?? '' };
  const texto = cfg.texto.replace(/\{(nome|plataformas|titulo|categoria)\}/g, (_, k) => trocas[k]);
  const imagem = principal.imagem;
  return {
    content: `${marcacao(cfg)}${texto}`.slice(0, 2000),
    embeds: [{
      color: ativas[0] === 'kick' ? 0x53fc18 : 0x9146ff,
      title: (principal.titulo || `${s.nome} está ao vivo`).slice(0, 256),
      url: PLATAFORMAS[ativas[0]].link(s[ativas[0]]),
      fields: [{ name: 'Onde', value: nomes, inline: true }, ...(principal.jogo ? [{ name: 'Categoria', value: principal.jogo, inline: true }] : [])],
      ...(imagem && { image: { url: `${imagem}${imagem.includes('?') ? '&' : '?'}t=${s.desde}` } }),
    }],
    components: [{ type: 1, components: ativas.map((p) => ({ type: 2, style: 5, label: `Assistir na ${PLATAFORMAS[p].nome}`, emoji: { name: PLATAFORMAS[p].emoji }, url: PLATAFORMAS[p].link(s[p]) })) }],
    allowed_mentions: permitidas(cfg),
  };
}

// Deixa a mensagem do Discord de acordo com o estado do streamer.
async function sincronizar(obj, s) {
  const db = obj.ctx.storage;
  const cfg = await config(db);
  const ativas = Object.keys(PLATAFORMAS).filter((p) => s.live[p]);
  if (ativas.length) {
    delete s.fimDesde;
    s.desde ??= Date.now();
    const marca = JSON.stringify(ativas.map((p) => [p, s.live[p].titulo, s.live[p].jogo]));
    if (!s.msg && cfg.canal) {
      const r = await obj.discord('POST', `/channels/${cfg.canal}/messages`, mensagem(cfg, s, ativas));
      if (r?.ok) { s.msg = { canal: cfg.canal, id: (await r.json()).id }; s.marca = marca; }
      else console.error('lives publicar', r?.status); // tenta de novo no próximo minuto
    } else if (s.msg && s.marca !== marca) {
      const { content, allowed_mentions, ...corpo } = mensagem(cfg, s, ativas);
      const r = await obj.discord('PATCH', `/channels/${s.msg.canal}/messages/${s.msg.id}`, corpo);
      if (r?.ok || r?.status === 404) s.marca = marca;
    }
  } else if (s.msg) {
    s.fimDesde ??= Date.now();
    if (Date.now() - s.fimDesde >= PAUSA) await encerrar(obj, s);
  } else {
    delete s.desde;
  }
  await salvar(db, s);
}

async function encerrar(obj, s) {
  if (s.msg) {
    const r = await obj.discord('PATCH', `/channels/${s.msg.canal}/messages/${s.msg.id}`, {
      content: `⚫ A live de **${s.nome}** foi encerrada.`,
      embeds: [{ color: 0x747f8d, title: 'Live encerrada', description: 'Obrigado a quem acompanhou! 💙' }],
      components: [], allowed_mentions: { parse: [] },
    });
    if (!r?.ok && r?.status !== 404) return console.error('lives encerrar', r?.status);
  }
  delete s.msg; delete s.marca; delete s.fimDesde; delete s.desde;
}

async function conferir(obj, s, plataformas) {
  for (const p of plataformas) {
    try {
      const l = await PLATAFORMAS[p].buscar(obj, s);
      if (l) s.live[p] = { ...l, inicio: s.live[p]?.inicio ?? Date.now() };
      else if (s.live[p] && Date.now() - s.live[p].inicio > ATRASO_API) delete s.live[p];
    } catch (e) { console.error('lives conferir', p, e.message); }
  }
}

export const cron = (obj, agora = new Date()) => naFila(obj, async () => {
  const reserva = agora.getUTCMinutes() % 10 === 0;
  for (const s of await lista(obj.ctx.storage)) {
    const alvos = Object.keys(PLATAFORMAS).filter((p) => s[p] && (reserva || (s.live[p] && !s.live[p].titulo)));
    await conferir(obj, s, alvos);
    await sincronizar(obj, s);
  }
});

export const evento = (obj, plataforma, canalId, aoVivo, dados = {}) => naFila(obj, async () => {
  for (const s of await lista(obj.ctx.storage)) {
    if (s[`${plataforma}Id`] !== canalId) continue;
    if (aoVivo) {
      s.live[plataforma] = { ...dados, inicio: Date.now() };
      await conferir(obj, s, [plataforma]); // busca título, categoria e imagem
    } else delete s.live[plataforma];
    await sincronizar(obj, s);
  }
});

export const revogado = (obj, canalId, motivo) => naFila(obj, async () => {
  for (const s of await lista(obj.ctx.storage)) {
    if (s.twitchId !== canalId) continue;
    s.erros = [`Twitch cancelou a inscrição (${motivo}). Use Reinscrever.`];
    await salvar(obj.ctx.storage, s);
  }
});

async function inscrever(obj, s, origem) {
  s.erros = [];
  s.subs ??= {};
  for (const [p, plat] of Object.entries(PLATAFORMAS)) {
    if (!s[p]) continue;
    try {
      for (const id of s.subs[p] ?? []) await plat.cancelar(obj, id).catch(() => {});
      s.subs[p] = await plat.inscrever(obj, s, origem);
    } catch (e) { s.erros.push(`${plat.nome}: ${e.message}`); }
  }
}

const limpar = (v) => (v ?? '').trim().toLowerCase().replace(/^(https?:\/\/)?(www\.)?(twitch\.tv|kick\.com)\//, '').replace(/^@|[/?].*$/g, '');

// O Discord limita consultas seguidas; espera o tempo pedido e tenta de novo.
async function ler(obj, caminho) {
  for (let tentativa = 0; ; tentativa++) {
    const r = await obj.discord('GET', caminho);
    if (r?.ok) return r.json();
    if (r?.status !== 429 || tentativa === 2) throw new Error(`o Discord recusou a consulta (${r?.status ?? 'sem resposta'})`);
    const { retry_after: espera = 1 } = await r.json().catch(() => ({}));
    await new Promise((ok) => setTimeout(ok, Math.min(espera, 5) * 1000 + 100));
  }
}

async function cargosDisponiveis(obj) {
  const cargos = [];
  for (const servidor of await ler(obj, '/users/@me/guilds')) {
    const todos = await ler(obj, `/guilds/${servidor.id}/roles`);
    // Permissões que o @everyone já tem não são um ganho para quem pega o cargo.
    const comuns = BigInt(todos.find((c) => c.id === servidor.id)?.permissions ?? 0);
    cargos.push(...todos.filter((c) => c.id !== servidor.id && !c.managed && !(BigInt(c.permissions) & PERIGOSAS & ~comuns))
      .map((c) => ({ id: c.id, nome: c.name })));
  }
  return cargos;
}

// Rotas do painel /admin (a senha já foi conferida em admin.js).
export const painel = (obj, metodo, rota, d, origem) => naFila(obj, async () => {
  const db = obj.ctx.storage;
  const erro = (mensagem) => ({ status: 400, corpo: { erro: mensagem } });
  let falha;
  const resposta = async () => ({ status: 200, corpo: {
    config: await config(db), cargos: await cargosDisponiveis(obj).catch((e) => { falha = e.message; return []; }), falha,
    streamers: (await lista(db)).map((s) => ({ id: s.id, nome: s.nome, twitch: s.twitch, kick: s.kick, aoVivo: Object.keys(s.live), erros: s.erros ?? [] })),
  } });

  if (metodo === 'GET' && rota === '') return resposta();
  if (metodo === 'POST' && rota === '/config') {
    if (!/^\d{17,20}$/.test(d?.canal)) return erro('Escolha o canal dos avisos.');
    if (d.cargo && d.cargo !== 'everyone') {
      let permitidos;
      try { permitidos = await cargosDisponiveis(obj); } catch (e) { return erro(`Não consegui conferir o cargo: ${e.message}.`); }
      if (!permitidos.some((c) => c.id === d.cargo)) return erro('Esse cargo não pode ser usado para avisos.');
    }
    await db.put('config', { canal: d.canal, cargo: d.cargo || '', texto: String(d.texto || TEXTO).slice(0, 1500) });
    return resposta();
  }
  if (metodo === 'POST' && rota === '/streamer') {
    const s = { id: crypto.randomUUID(), nome: String(d?.nome ?? '').trim().slice(0, 80), twitch: limpar(d?.twitch), kick: limpar(d?.kick), discord: String(d?.discord ?? '').trim(), live: {} };
    if (!s.nome || (!s.twitch && !s.kick)) return erro('Informe o nome e pelo menos um canal.');
    if ([s.twitch, s.kick].some((c) => c && !/^[a-z0-9_-]{2,30}$/.test(c))) return erro('Nome de canal inválido.');
    if (s.discord && !/^\d{17,20}$/.test(s.discord)) return erro('ID do Discord inválido.');
    const existentes = await lista(db);
    for (const [p, plat] of Object.entries(PLATAFORMAS)) {
      if (!s[p]) continue;
      if (existentes.some((x) => x[p] === s[p])) return erro(`Esse canal da ${plat.nome} já está cadastrado.`);
      try { s[`${p}Id`] = await plat.idDoCanal(obj, s[p]); } catch (e) { return erro(`${plat.nome}: ${e.message}`); }
    }
    await inscrever(obj, s, origem);
    await conferir(obj, s, Object.keys(PLATAFORMAS).filter((p) => s[p]));
    await sincronizar(obj, s);
    return resposta();
  }
  const s = await db.get(`s:${d?.id}`);
  if (!s) return erro('Streamer não encontrado.');
  if (metodo === 'POST' && rota === '/reinscrever') {
    await inscrever(obj, s, origem);
    await conferir(obj, s, Object.keys(PLATAFORMAS).filter((p) => s[p]));
    await sincronizar(obj, s);
    return resposta();
  }
  if (metodo === 'POST' && rota === '/remover') {
    for (const [p, ids] of Object.entries(s.subs ?? {})) for (const id of ids) await PLATAFORMAS[p].cancelar(obj, id).catch(() => {});
    await encerrar(obj, s);
    await db.delete(`s:${s.id}`);
    return resposta();
  }
  return { status: 404, corpo: { erro: 'Não encontrado.' } };
});

// @everyone não é um cargo que se escolhe no cadastro.
export const cargoLives = async (obj) => {
  const { cargo } = await config(obj.ctx.storage);
  return cargo === 'everyone' ? '' : cargo;
};

// /live-teste: publica um aviso de exemplo no canal configurado.
export async function testar(obj, i) {
  const privado = (content) => ({ type: 4, data: { content, flags: 64 } });
  if (!(BigInt(i.member.permissions) & (1n << 3n))) return privado('Só administradores podem usar este comando.');
  const cfg = await config(obj.ctx.storage);
  if (!cfg.canal) return privado('Escolha e salve o canal em /admin → Lives.');
  const marcar = i.data.options?.find((o) => o.name === 'marcar')?.value === true;
  const exemplo = { nome: 'Streamer de teste', twitch: 'twitch', desde: Date.now(), live: { twitch: { titulo: 'Live de teste', jogo: 'VALORANT' } } };
  const m = mensagem(marcar ? cfg : { ...cfg, cargo: '' }, exemplo, ['twitch']);
  m.content = `🧪 **TESTE** ${m.content}`.slice(0, 2000);
  const r = await obj.discord('POST', `/channels/${cfg.canal}/messages`, m);
  if (!r?.ok) return privado(`Não consegui publicar (${r?.status ?? 'sem resposta'}). Confira as permissões do bot no canal.`);
  return privado(`Aviso de teste publicado em <#${cfg.canal}>${marcar ? ' com marcação' : ' sem marcação'}.`);
}

// --- Recebimento dos webhooks (roda no Worker) ---
const texto = (t) => new TextEncoder().encode(t);
const recente = (hora) => Math.abs(Date.now() - Date.parse(hora)) < PAUSA;
const base64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function webhook(req, env, objeto) {
  if (req.method !== 'POST') return new Response('não permitido', { status: 405 });
  const { pathname } = new URL(req.url);
  const corpo = await req.text();
  const h = (n) => req.headers.get(n) ?? '';
  const negar = () => new Response('assinatura inválida', { status: 403 });
  try {
    if (pathname === '/webhooks/twitch') {
      const id = h('twitch-eventsub-message-id');
      const hora = h('twitch-eventsub-message-timestamp');
      const assinatura = h('twitch-eventsub-message-signature').replace('sha256=', '');
      if (!env.TWITCH_WEBHOOK_SECRET || !/^[0-9a-f]{64}$/.test(assinatura) || !recente(hora)) return negar();
      const chave = await crypto.subtle.importKey('raw', texto(env.TWITCH_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
      const bytes = Uint8Array.from(assinatura.match(/../g), (b) => parseInt(b, 16));
      if (!(await crypto.subtle.verify('HMAC', chave, bytes, texto(id + hora + corpo)))) return negar();
      const d = JSON.parse(corpo);
      const tipo = h('twitch-eventsub-message-type');
      if (tipo === 'webhook_callback_verification') return new Response(d.challenge, { headers: { 'content-type': 'text/plain' } });
      const canal = d.subscription.condition.broadcaster_user_id;
      if (tipo === 'revocation') await objeto().avisoRevogado(canal, d.subscription.status);
      else await objeto().eventoLive('twitch', canal, d.subscription.type === 'stream.online');
      return new Response(null, { status: 204 });
    }
    if (pathname === '/webhooks/kick') {
      const id = h('kick-event-message-id');
      const hora = h('kick-event-message-timestamp');
      if (!id || !recente(hora)) return negar();
      const pem = await objeto().chaveKick();
      const chave = await crypto.subtle.importKey('spki', base64(pem.replace(/-----[^-]+-----|\s/g, '')), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
      if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', chave, base64(h('kick-event-signature')), texto(`${id}.${hora}.${corpo}`)))) return negar();
      if (h('kick-event-type') === 'livestream.status.updated') {
        const d = JSON.parse(corpo);
        await objeto().eventoLive('kick', String(d.broadcaster.user_id), d.is_live, d.is_live ? { titulo: d.title } : {});
      }
      return new Response(null, { status: 204 });
    }
  } catch (e) {
    console.error('webhook', e.message);
    return new Response('erro', { status: 500 });
  }
  return new Response('não encontrado', { status: 404 });
}

export async function chavePublicaKick(obj) {
  const salva = await obj.ctx.storage.get('chaveKick');
  if (salva && salva.expira > Date.now()) return salva.valor;
  const r = await fetch(`${KICK}/public-key`);
  if (!r.ok) throw new Error(`chave pública da Kick indisponível (${r.status})`);
  const valor = (await r.json()).data.public_key;
  await obj.ctx.storage.put('chaveKick', { valor, expira: Date.now() + 3600 * 1000 });
  return valor;
}

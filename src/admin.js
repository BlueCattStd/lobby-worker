// Mini painel web para enviar e editar embeds. Protegido pelo secret PAINEL_SENHA.
import PAGINA from './admin.html';

const json = (dados, status = 200) => Response.json(dados, { status, headers: { 'cache-control': 'no-store' } });
const hash = (t) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));

async function senhaCorreta(req, env) {
  const enviada = req.headers.get('x-senha') ?? '';
  return crypto.subtle.timingSafeEqual(await hash(enviada), await hash(encodeURIComponent(env.PAINEL_SENHA)));
}

function montar(d) {
  const texto = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
  const link = (v) => (/^https?:\/\/\S+$/.test(v?.trim() ?? '') ? { url: v.trim() } : undefined);
  const rodape = texto(d.rodape, 2048);
  const embed = {
    title: texto(d.titulo, 256), description: texto(d.descricao, 4096),
    image: link(d.imagem), thumbnail: link(d.miniatura), footer: rodape && { text: rodape },
  };
  const temEmbed = Object.values(embed).some(Boolean);
  if (temEmbed && /^#[0-9a-f]{6}$/i.test(d.cor)) embed.color = parseInt(d.cor.slice(1), 16);
  const content = texto(d.conteudo, 2000);
  if (!content && !temEmbed) return null;
  return {
    content: content ?? '', embeds: temEmbed ? [embed] : [],
    allowed_mentions: { parse: d.marcar === true ? ['everyone', 'roles', 'users'] : [] },
  };
}

// Modo JSON: o Discord valida o conteúdo; aqui só filtramos os campos aceitos.
function montarJson(j, marcar) {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const corpo = {};
  for (const chave of ['content', 'embeds', 'components']) if (j[chave] !== undefined) corpo[chave] = j[chave];
  if (!corpo.content && !corpo.embeds?.length && !corpo.components?.length) return null;
  if (j.flags & 32768) corpo.flags = 32768; // Components V2
  corpo.allowed_mentions = { parse: marcar === true ? ['everyone', 'roles', 'users'] : [] };
  return corpo;
}

export async function admin(req, env) {
  const { pathname } = new URL(req.url);
  if (req.method === 'GET' && pathname === '/admin') {
    return new Response(PAGINA, { headers: {
      'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
    } });
  }
  if (!env.PAINEL_SENHA || env.PAINEL_SENHA.length < 12)
    return json({ erro: 'Crie o secret PAINEL_SENHA no Cloudflare com pelo menos 12 caracteres.' }, 500);
  if (!(await senhaCorreta(req, env))) {
    await new Promise((r) => setTimeout(r, 1000));
    return json({ erro: 'Senha incorreta.' }, 401);
  }

  const api = (caminho, init = {}) => fetch((env.DISCORD_API ?? 'https://discord.com/api/v10') + caminho, {
    ...init, headers: { authorization: `Bot ${env.DISCORD_TOKEN}`, 'content-type': 'application/json' },
  });
  const falha = async (r) => {
    const e = await r.json().catch(() => ({}));
    const detalhes = e.errors ? ` ${JSON.stringify(e.errors).slice(0, 600)}` : '';
    return json({ erro: `Discord recusou (${r.status}): ${e.message ?? 'sem detalhes'}${detalhes}` }, 502);
  };

  if (pathname.startsWith('/admin/api/valorant')) {
    const dados = req.method === 'POST' ? await req.json().catch(() => null) : null;
    const { status, corpo } = await env.LOBBIES.get(env.LOBBIES.idFromName('valorant'))
      .painelValorant(req.method, pathname.slice('/admin/api/valorant'.length), dados);
    return json(corpo, status);
  }

  if (pathname.startsWith('/admin/api/lives')) {
    const dados = req.method === 'POST' ? await req.json().catch(() => null) : null;
    const objeto = env.LOBBIES.get(env.LOBBIES.idFromName('lives'));
    const { status, corpo } = await objeto.painelLives(req.method, pathname.slice('/admin/api/lives'.length), dados, new URL(req.url).origin);
    return json(corpo, status);
  }

  if (req.method === 'GET' && pathname === '/admin/api/canais') {
    const servidores = await api('/users/@me/guilds');
    if (!servidores.ok) return falha(servidores);
    const canais = [];
    for (const s of await servidores.json()) {
      const r = await api(`/guilds/${s.id}/channels`);
      if (!r.ok) return falha(r);
      const lista = (await r.json()).filter((c) => c.type === 0 || c.type === 5).sort((a, b) => a.position - b.position);
      canais.push(...lista.map((c) => ({ id: c.id, nome: `${s.name} › #${c.name}` })));
    }
    return json({ canais });
  }

  if (req.method === 'POST' && pathname === '/admin/api/enviar') {
    const d = await req.json().catch(() => null);
    if (!d || !/^\d{17,20}$/.test(d.canal)) return json({ erro: 'Escolha um canal.' }, 400);
    if (d.mensagem && !/^\d{17,20}$/.test(d.mensagem)) return json({ erro: 'ID de mensagem inválido.' }, 400);
    const corpo = d.json === undefined ? montar(d) : montarJson(d.json, d.marcar);
    if (!corpo) return json({ erro: 'Preencha o texto ou algum campo do embed.' }, 400);
    const r = await api(`/channels/${d.canal}/messages${d.mensagem ? `/${d.mensagem}` : ''}`,
      { method: d.mensagem ? 'PATCH' : 'POST', body: JSON.stringify(corpo) });
    if (!r.ok) return falha(r);
    return json({ id: (await r.json()).id });
  }
  return json({ erro: 'Não encontrado.' }, 404);
}

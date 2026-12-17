import { DurableObject } from 'cloudflare:workers';
import { painelCadastro, formularioCadastro, calcularCargos } from './cadastro.js';
import { admin } from './admin.js';
import { ticket, CARGO_MULHER } from './ticket.js';
import * as lives from './lives.js';
import * as valorant from './valorant.js';
import { ELOS_POR_CHAVE as ELOS, aplicarValorant, nomeDoElo, sincronizarCargos, CARGO_VALORANT } from './elos.js';
import { eloDe } from './valorant.js';
import { painelPerfil, formularioPerfil, cartao, cartaoV2 } from './perfil.js';
import { COR, RODAPE, ORDEM_ELOS, iconeDoElo, avatarUrl, barraDeVagas, painelV2, BANNERS } from './visual.js';

const DURACAO = 30 * 60 * 1000;
const ESPERA = 5 * 60 * 1000; // intervalo entre marcações da mesma pessoa
const GERENCIAR_MENSAGENS = 1n << 13n;
const ADMINISTRADOR = 1n << 3n;
const API = 'https://discord.com/api/v10';

const privado = (content) => ({ type: 4, data: { content, flags: 64 } });
const linha = (...components) => ({ type: 1, components });
const botao = (custom_id, label, style) => ({ type: 2, custom_id, label, style });

const painel = () => ({ type: 4, data: painelV2({
  banner: BANNERS.lobby,
  intro: '## 🎮 Falta gente no lobby?\nMonte o seu grupo em segundos e chame quem joga no elo que você escolher.',
  secoes: [
    '### Como funciona\n**1.** Clique no botão e preencha: quantas pessoas faltam, os elos aceitos e o código do grupo.\n**2.** O anúncio sai no canal e os elos escolhidos são chamados.\n**3.** Quem entrar recebe o código do grupo.',
    `### Regras rápidas\n• O anúncio dura **${DURACAO / 60000} minutos**\n• Um lobby aberto por pessoa\n• **${ESPERA / 60000} minutos** entre uma marcação de elos e outra`,
  ],
  rodape: 'Primeira vez por aqui? Faça o cadastro e vincule o seu Valorant para entrar nos lobbies com o elo certo.',
  botoes: [botao('lfg:abrir', 'Preciso de pessoas para completar', 4), { ...botao('cad:abrir', 'Fazer meu cadastro', 2), emoji: { name: '📝' } }],
}) });

function formulario() {
  const campo = (label, component) => ({ type: 18, label, component });
  const select = (custom_id, options, max = 1) => ({ type: 3, custom_id, options, min_values: 1, max_values: max });
  return { type: 9, data: { custom_id: 'lfg:form', title: 'Completar lobby', components: [
    campo('Quantas pessoas faltam?', select('vagas', [1, 2, 3, 4].map((n) => ({ label: String(n), value: String(n) })))),
    campo('Modo de jogo', select('modo', Object.entries(MODOS).map(([value, label]) => ({ label: label.slice(label.indexOf(' ') + 1), value, emoji: { name: label.slice(0, label.indexOf(' ')) } })))),
    campo('Quais elos você aceita?', select('elos',
      Object.entries(ELOS).map(([value, [label, name]]) => ({ label, value, emoji: { name } })), 9)),
    campo('Quem pode entrar?', select('publico', [
      { label: 'Todo mundo', value: 'todos' }, { label: 'Só mulheres', value: 'mulheres' },
    ])),
    campo('Código do grupo', { type: 4, custom_id: 'codigo', style: 1, min_length: 4, max_length: 10, required: true }),
  ] } };
}

// Anúncio do lobby no formato de cartão. marcar: texto com as menções dos elos (só na publicação inicial).
// Cargo geral do Valorant: também é marcado, para chamar quem ainda não tem cargo de elo.
const MODOS = {
  competitivo: '🏆 Competitivo', semclassificacao: '🎯 Sem Classificação', frenetico: '⚡ Frenético',
};

function anuncio(l, encerrado, marcar) {
  const elos = l.elos.map((e) => `${ELOS[e][1]} ${ELOS[e][0]}`).join('  ·  ');
  const publico = l.publico === 'mulheres' ? '💜 Só mulheres' : '🌐 Todo mundo';
  const maisAlto = ORDEM_ELOS.filter((e) => l.elos.includes(e)).pop();
  const estados = {
    completo: ['🎉 Lobby completo', 'Grupo fechado! Bom jogo a todos.', COR.sucesso],
    encerrado: ['🔒 Lobby encerrado', 'O anúncio foi encerrado.', COR.encerrado],
    expirado: ['⌛ Lobby expirado', 'O tempo do anúncio acabou.', COR.encerrado],
  };
  const [titulo, aviso, cor] = encerrado ? (estados[encerrado] ?? estados.encerrado) : ['🎯 Procurando gente para o lobby', null, COR.marca];
  const restantes = l.vagas - l.entraram.length;
  const dono = l.nome ? `**${l.nome}**` : `<@${l.dono}>`;
  const intro = aviso
    ? `## ${titulo}\n${dono} · ${aviso}`
    : `## ${titulo}\n${dono} precisa de **${restantes}** ${restantes === 1 ? 'pessoa' : 'pessoas'} para completar.`;
  const icone = encerrado ? l.avatar : (maisAlto ? iconeDoElo(maisAlto) : l.avatar);
  const cabecalho = icone
    ? { type: 9, components: [{ type: 10, content: intro }], accessory: { type: 11, media: { url: icone } } }
    : { type: 10, content: intro };
  const vagas = `### Vagas\n${barraDeVagas(l.entraram.length, l.vagas)}  **${l.entraram.length}/${l.vagas}**`
    + (l.entraram.length ? `\n**Entraram:** ${l.entraram.map((u) => `<@${u}>`).join(' ')}` : '');
  const itens = [
    cabecalho,
    { type: 14, divider: true, spacing: 2 }, { type: 10, content: vagas },
    ...(l.modo && MODOS[l.modo] ? [{ type: 14, divider: true, spacing: 2 }, { type: 10, content: `### Modo de jogo\n${MODOS[l.modo]}` }] : []),
    { type: 14, divider: true, spacing: 2 }, { type: 10, content: `### Elos aceitos\n${elos}` },
    { type: 14, divider: true, spacing: 2 },
    { type: 10, content: `### Quem pode entrar\n${publico}${encerrado ? '' : `\n### Expira\n<t:${Math.floor(l.expira / 1000)}:R>`}` },
  ];
  if (!encerrado) {
    itens.push({ type: 14, divider: true, spacing: 1 }, { type: 10, content: '-# Clique em Entrar para receber o código do grupo. Sem cargo de elo? O Entrar também mostra como verificar.' });
    itens.push(linha({ ...botao(`lfg:entrar:${l.id}`, 'Entrar no lobby', 3), emoji: { name: '🎮' } }, { ...botao(`lfg:fechar:${l.id}`, 'Encerrar', 2), emoji: { name: '🔒' } }));
  }
  return {
    flags: 1 << 15,
    components: [...(marcar ? [{ type: 10, content: marcar }] : []), { type: 17, accent_color: cor, components: itens }],
    allowed_mentions: { parse: [] },
  };
}

// Um único objeto por servidor: as interações são processadas em ordem.
export class Lobbies extends DurableObject {
  discord(method, caminho, body) {
    return fetch((this.env.DISCORD_API ?? API) + caminho, {
      method,
      headers: { authorization: `Bot ${this.env.DISCORD_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
  }

  // Encerra o anúncio: com canal de log, o resultado vai para lá e o anúncio some do canal principal.
  // viaInteracao: o Discord já está atualizando a mensagem na resposta, então só mexe se houver canal de log.
  async encerrarAnuncio(l, estado, viaInteracao = false) {
    if (!l.msg) return;
    const log = await this.ctx.storage.get('canal-log');
    const original = `/channels/${l.canal}/messages/${l.msg}`;
    if (!log) {
      if (!viaInteracao) await this.discord('PATCH', original, anuncio(l, estado));
      return;
    }
    const r = await this.discord('POST', `/channels/${log}/messages`, { ...anuncio(l, estado), allowed_mentions: { parse: [] } });
    if (!r?.ok) {
      console.error('log lobby', r?.status, await r?.text());
      if (!viaInteracao) await this.discord('PATCH', original, anuncio(l, estado));
      return;
    }
    if (viaInteracao) await new Promise((ok) => setTimeout(ok, 3000));
    await this.discord('DELETE', original);
  }

  // Lobbies que passaram do tempo sem ninguém clicar: encerra sozinho.
  async alarm() {
    const db = this.ctx.storage;
    const agora = Date.now();
    let proximo = null;
    for (const l of (await db.list({ prefix: 'lobby:' })).values()) {
      if (l.expira > agora) { proximo = Math.min(proximo ?? Infinity, l.expira); continue; }
      await db.delete(`lobby:${l.id}`);
      if ((await db.get(`dono:${l.dono}`)) === l.id) await db.delete(`dono:${l.dono}`);
      await this.encerrarAnuncio(l, 'expirado');
    }
    if (proximo) await db.setAlarm(proximo + 1000);
  }

  // Lives: usam um objeto separado, chamado 'lives'.
  cronLives() { return lives.cron(this); }
  painelLives(metodo, rota, dados, origem) { return lives.painel(this, metodo, rota, dados, origem); }
  cargoLives() { return lives.cargoLives(this); }
  testarLive(i) { return lives.testar(this, i); }
  chaveKick() { return lives.chavePublicaKick(this); }
  // Responde na hora e processa em seguida, como as plataformas exigem.
  eventoLive(...args) { this.ctx.waitUntil(lives.evento(this, ...args)); }
  avisoRevogado(...args) { this.ctx.waitUntil(lives.revogado(this, ...args)); }

  // Valorant: também usa um objeto próprio, chamado 'valorant'.
  objeto(nome) { return this.env.LOBBIES.get(this.env.LOBBIES.idFromName(nome)); }
  vincularValorant(d) { return valorant.vincular(this, d); }
  consultarValorant(id) { return valorant.consultar(this, id); }
  cargosDeConquista(id) { return valorant.cargosDeConquista(this, id); }
  desvincularValorant(id) { return valorant.desvincular(this, id); }
  perfilValorant(d) { return valorant.perfil(this, d); }
  registrarLobby(guild, user, tipo) { return valorant.registrarLobby(this, guild, user, tipo); }
  criarConquistas(guild) { return valorant.criarConquistas(this, guild); }
  participaRanking(id) { return valorant.participaRanking(this, id); }
  definirRanking(id, participa) { return valorant.definirRanking(this, id, participa); }
  rankingStats(guild, cat) { return valorant.rankingStats(this, guild, cat); }
  painelRankingValorant(guild, canal, tipo) { return valorant.painelRanking(this, guild, canal, tipo); }
  cronValorant() { return valorant.cron(this); }
  painelValorant(metodo, rota, dados) { return valorant.painel(this, metodo, rota, dados); }

  // Mini card do Valorant: vem do modal do painel (pf:form) ou do comando /perfil. Roda após a resposta imediata.
  async perfil(i) {
    const db = this.ctx.storage;
    const user = i.member?.user?.id ?? i.user?.id;
    const aviso = (content) => ({ content, components: [] });
    let id, texto, efemero = true;
    if (i.type === 5) {
      const v = Object.fromEntries((i.data.components ?? []).map(({ component: c }) => [c.custom_id, c.values ?? c.value]));
      id = v.jogador?.[0];
      texto = String(v.riot ?? '').trim();
    } else if (i.type === 3) {
      id = i.data.custom_id.split(':')[2];
    } else {
      const o = Object.fromEntries((i.data.options ?? []).map((x) => [x.name, x.value]));
      id = o.jogador; texto = String(o.riot ?? '').trim(); efemero = !!o.privado;
    }
    if (!id && !texto) {
      if (i.type === 2) id = user;
      else return aviso('Escolha um jogador do servidor ou digite um Riot ID (Nome#TAG).');
    }
    const agora = Date.now();
    if (agora - ((await db.get(`pcd:${user}`)) ?? 0) < 15000) return aviso('Calma! Espere alguns segundos para pesquisar de novo.');
    await db.put(`pcd:${user}`, agora);
    const livre = (await db.get('perfil:livre')) ?? true;
    const r = await this.objeto('valorant').perfilValorant({ id: id || undefined, texto: id ? undefined : texto, livre });
    if (!r?.ok) return aviso(r?.erro ?? 'Não consegui buscar esse perfil agora.');
    return { ...cartaoV2(r.dados, eloDe, { efemero }), alternativa: cartao(r.dados, eloDe) };
  }

  // Salva o cadastro e, se houver Riot ID, vincula a conta. Pode demorar: roda após a resposta imediata.
  async cadastro(i) {
    const user = i.member.user.id;
    const respostas = Object.fromEntries(i.data.components.map(({ component: c }) => [c.custom_id, c.values ?? c.value]));
    if (respostas.idade?.[0]) await this.ctx.storage.put(`cad:${user}`, { idade: respostas.idade[0] });
    const conta = this.objeto('valorant');
    const antes = await conta.consultarValorant(user);
    const texto = String(respostas.riot ?? '').trim();
    let aviso = '';
    let desvinculou = false;
    if (texto) {
      const usuario = i.member.nick || i.member.user.global_name || i.member.user.username;
      const r = await conta.vincularValorant({ discord: user, guild: i.guild_id, usuario, texto });
      if (!r.ok) aviso = `\n⚠️ Não vinculei o Valorant: ${r.erro}`;
    } else if (antes) {
      const r = await conta.desvincularValorant(user);
      if (r.vinculado && !r.ok) aviso = '\n⚠️ Não consegui desvincular o Valorant agora. Tente pelo botão Desvincular Valorant.';
      else if (r.ok) desvinculou = true;
    }
    if (respostas.ranking) await conta.definirRanking(user, respostas.ranking[0] !== 'nao');
    const g = await this.discord('GET', `/guilds/${i.guild_id}/members/${user}`);
    const atuais = g?.ok ? (await g.json()).roles : i.member.roles;
    let roles = calcularCargos(atuais, respostas, await this.objeto('lives').cargoLives());
    const vinculo = await conta.consultarValorant(user);
    if (vinculo) roles = aplicarValorant(roles, vinculo.elo);
    // O vínculo pode ter dado conquistas agora; sincronizamos só a diferença para não apagar outros cargos.
    if (vinculo) roles = [...new Set([...roles, ...(await conta.cargosDeConquista(user))])];
    const res = await sincronizarCargos((m, c, b) => this.discord(m, c, b), i.guild_id, user, atuais, roles);
    if (res === 'erro') {
      return { embeds: [{ color: COR.aviso, title: '⚠️ Não consegui atualizar seus cargos', description: 'Um administrador precisa conferir a permissão e a posição do cargo do bot.', footer: { text: RODAPE } }] };
    }
    const elo = vinculo && nomeDoElo(vinculo.elo);
    const embed = { color: COR.sucesso, title: '✅ Cadastro salvo', description: 'Seus cargos foram atualizados.', footer: { text: RODAPE } };
    if (vinculo) {
      embed.fields = [{ name: 'Valorant', value: `**${vinculo.nome}#${vinculo.tag}**\n${elo ? `Elo: **${elo}**` : 'Ainda sem rank: o bot atualiza sozinho.'}` }];
      if (respostas.ranking) embed.fields.push({ name: 'Rankings', value: respostas.ranking[0] === 'nao' ? '🙈 Você não aparece nos rankings.' : '🏆 Você aparece nos rankings da comunidade.' });
      const icone = iconeDoElo(vinculo.elo);
      if (icone) embed.thumbnail = { url: icone };
    } else if (desvinculou) {
      embed.fields = [{ name: 'Valorant', value: 'Conta desvinculada e cargo de elo removido.' }];
    }
    if (aviso) embed.fields = [...(embed.fields ?? []), { name: '⚠️ Atenção', value: aviso.replace(/^\n⚠️ /, '') }];
    return { embeds: [embed] };
  }

  async conquistasCriar(i) {
    if (!(BigInt(i.member.permissions) & ADMINISTRADOR)) return { content: 'Só administradores podem criar as conquistas.' };
    const r = await this.objeto('valorant').criarConquistas(i.guild_id);
    if (!r.ok) return { content: `⚠️ ${r.erro}${r.criados ? ` (criei ${r.criados} antes de parar; rode de novo para continuar)` : ''}` };
    const partes = [r.criados ? `✅ Criei **${r.criados}** cargos de conquista, logo abaixo do Radiante e acima de JOGOS.` : '✅ Todos os cargos de conquista já existem.'];
    const base = partes.join('\n');
    return { content: r.aviso ? `${base}\n⚠️ ${r.aviso}` : base };
  }

  async confirmarDesvinculo(i) {
    const r = await this.objeto('valorant').desvincularValorant(i.member.user.id);
    const embed = !r.vinculado ? { color: COR.encerrado, title: 'Nada para desvincular', description: 'Você não tem uma conta vinculada.' }
      : r.ok ? { color: COR.sucesso, title: '✅ Conta desvinculada', description: 'Removi o seu elo e o cargo Valorant. O resto do cadastro continua.' }
        : { color: COR.aviso, title: '⚠️ Não consegui remover seus cargos', description: 'Um administrador precisa conferir a permissão e a posição do cargo do bot.' };
    return { embeds: [{ ...embed, footer: { text: RODAPE } }], components: [] };
  }

  async tratar(i) {
    const db = this.ctx.storage;
    const user = i.member.user.id;
    const cargos = i.member.roles;
    const id = i.data.custom_id;
    const aberto = async () => {
      const l = await db.get(`lobby:${await db.get(`dono:${user}`)}`);
      return l && l.expira > Date.now();
    };
    const apagar = (l) => db.delete([`lobby:${l.id}`, `dono:${l.dono}`]);

    if (i.type === 2 && i.data.name === 'painel') return { resposta: painel() };
    if (i.type === 2 && i.data.name === 'cargos') return { resposta: painelCadastro() };
    const cargoLives = () => this.env.LOBBIES.get(this.env.LOBBIES.idFromName('lives')).cargoLives();
    if (i.type === 2 && i.data.name === 'perfil-valorant-painel') {
      if (!(BigInt(i.member.permissions) & ADMINISTRADOR)) return { resposta: privado('Só administradores podem criar o painel.') };
      const canal = i.data.options.find((o) => o.name === 'canal').value;
      const livre = i.data.options.find((o) => o.name === 'busca_livre')?.value ?? true;
      const r = await this.discord('POST', `/channels/${canal}/messages`, painelPerfil(livre));
      if (!r?.ok) {
        console.error('painel perfil', r?.status, await r?.text());
        return { resposta: privado('Não consegui publicar nesse canal. Confira as permissões do bot (ver canal, enviar mensagens e embeds).') };
      }
      await db.put('perfil:livre', livre);
      return { resposta: privado(`Painel publicado em <#${canal}>.${livre ? '' : ' A busca está limitada a quem vinculou o Valorant.'}`) };
    }
    if (i.type === 2 && i.data.name === 'ranking') {
      const agora = Date.now();
      if (agora - ((await db.get(`rcd:${user}`)) ?? 0) < 20000) return { resposta: privado('Calma! Espere alguns segundos para ver o ranking de novo.') };
      await db.put(`rcd:${user}`, agora);
      const privadoOpt = i.data.options?.find((o) => o.name === 'privado')?.value;
      const cat = i.data.options?.find((o) => o.name === 'ranking')?.value ?? 'hs';
      const msg = await this.objeto('valorant').rankingStats(i.guild_id, cat);
      return { resposta: { type: 4, data: { ...msg, flags: msg.flags | (privadoOpt ? 64 : 0) } } };
    }
    if (i.type === 2 && i.data.name === 'ranking-stats') {
      if (!(BigInt(i.member.permissions) & ADMINISTRADOR)) return { resposta: privado('Só administradores podem criar o painel.') };
      const canal = i.data.options[0].value;
      const r = await this.objeto('valorant').painelRankingValorant(i.guild_id, canal, 'stats');
      return { resposta: privado(r.ok ? `Ranking publicado em <#${canal}>. Ele se atualiza sozinho a cada 30 minutos.` : 'Não consegui publicar nesse canal. Confira as permissões do bot.') };
    }
    if (i.type === 3 && id === 'pf:abrir') return { resposta: formularioPerfil((await db.get('perfil:livre')) ?? true) };
    if (i.type === 3 && id === 'cad:abrir') {
      const [cargoDasLives, vinculo, participa, cad] = await Promise.all([cargoLives(), this.objeto('valorant').consultarValorant(user), this.objeto('valorant').participaRanking(user), db.get(`cad:${user}`)]);
      return { resposta: formularioCadastro(cargos, cargoDasLives, vinculo ? `${vinculo.nome}#${vinculo.tag}` : '', participa, cad?.idade ?? null) };
    }

    if (i.type === 3 && id.startsWith('tk:')) return { resposta: await ticket(this, i) };

    if (i.type === 3 && id === 'val:desvincular') {
      const vinculo = await this.objeto('valorant').consultarValorant(user);
      if (!vinculo) return { resposta: privado('Você não tem uma conta do Valorant vinculada.') };
      const r = { type: 4, data: { flags: 64, embeds: [{
        color: COR.aviso, title: '🧹 Desvincular o Valorant?',
        description: 'Isso remove o seu **elo** e o cargo **Valorant**. O resto do cadastro (idade, outros jogos e avisos) continua.',
        fields: [{ name: 'Conta vinculada', value: `**${vinculo.nome}#${vinculo.tag}**` }],
      }] } };
      r.data.components = [linha(botao('val:confirmar', 'Desvincular', 4), botao('val:cancelar', 'Cancelar', 2))];
      return { resposta: r };
    }
    if (i.type === 3 && id === 'val:cancelar') return { resposta: { type: 7, data: { content: 'Tudo certo, nada foi alterado.', components: [] } } };

    if (i.type === 2 && i.data.name === 'configurar') {
      if (!(BigInt(i.member.permissions) & ADMINISTRADOR)) return { resposta: privado('Só administradores podem configurar.') };
      const canal = i.data.options[0].value;
      await db.put('canal', canal);
      return { resposta: privado(`Os anúncios serão publicados em <#${canal}>.`) };
    }

    if (i.type === 2 && i.data.name === 'configurar-log') {
      if (!(BigInt(i.member.permissions) & ADMINISTRADOR)) return { resposta: privado('Só administradores podem configurar.') };
      const canal = i.data.options[0].value;
      await db.put('canal-log', canal);
      return { resposta: privado(`Os lobbies encerrados, completos e expirados serão enviados para <#${canal}> e removidos do canal de anúncios.`) };
    }

    if (i.type === 3 && id === 'lfg:abrir') {
      if (await aberto()) {
        const r = privado('Você já tem um lobby aberto. Encerre para criar outro.');
        r.data.components = [linha(botao('lfg:cancelar', 'Encerrar meu lobby', 4))];
        return { resposta: r };
      }
      return { resposta: formulario() };
    }

    // Funciona mesmo que a mensagem do anúncio tenha sido apagada.
    if (i.type === 3 && id === 'lfg:cancelar') {
      const l = await db.get(`lobby:${await db.get(`dono:${user}`)}`);
      if (l) {
        await apagar(l);
        await this.encerrarAnuncio(l, 'encerrado');
      }
      return { resposta: { type: 7, data: { content: 'Lobby encerrado. Clique no botão do painel para criar outro.', components: [] } } };
    }

    if (i.type === 5 && id === 'lfg:form') {
      if (await aberto()) return { resposta: privado('Você já tem um lobby aberto.') };
      const campos = Object.fromEntries(i.data.components.map(({ component: c }) => [c.custom_id, c.values ?? c.value]));
      const publico = campos.publico[0];
      if (publico === 'mulheres' && !cargos.includes(CARGO_MULHER))
        return { resposta: privado('A opção "Só mulheres" é exclusiva para quem tem o cargo Mulher.') };
      const codigo = campos.codigo.trim().toUpperCase();
      if (!/^[A-Z0-9]{4,10}$/.test(codigo)) return { resposta: privado('Código inválido. Use só letras e números.') };
      const l = { id: i.id, dono: user, nome: i.member.nick || i.member.user.global_name || i.member.user.username, avatar: avatarUrl(i.member.user, i.member, i.guild_id), publico, codigo, modo: campos.modo?.[0], elos: campos.elos, vagas: Number(campos.vagas[0]), entraram: [], expira: Date.now() + DURACAO };
      const canal = await db.get('canal');
      if (!canal) return { resposta: privado('O canal de anúncios ainda não foi configurado. Avise um administrador.') };
      const liberado = (await db.get(`espera:${user}`)) ?? 0;
      if (liberado > Date.now())
        return { resposta: privado(`Você marcou os elos há pouco. Tente de novo <t:${Math.ceil(liberado / 1000)}:R>.`) };
      // Salva antes de publicar para impedir dois envios ao mesmo tempo.
      await db.put({ [`lobby:${l.id}`]: l, [`dono:${user}`]: l.id });
      const marcar = [...new Set([...l.elos.map((e) => ELOS[e][2]), CARGO_VALORANT])];
      await db.put(`espera:${user}`, Date.now() + ESPERA);
      const r = await this.discord('POST', `/channels/${canal}/messages`, {
        ...anuncio(l, undefined, marcar.map((cargo) => `<@&${cargo}>`).join(' ')),
        allowed_mentions: { roles: marcar },
      });
      if (!r?.ok) {
        console.error('publicar', r?.status, await r?.text());
        await apagar(l);
        await db.delete(`espera:${user}`);
        return { resposta: privado('Não consegui publicar. Um administrador precisa conferir as permissões do bot no canal de anúncios.') };
      }
      const { id: msg } = await r.json().catch(() => ({}));
      const atual = await db.get(`lobby:${l.id}`);
      if (atual) await db.put(`lobby:${l.id}`, { ...atual, canal, msg });
      this.ctx.waitUntil(this.objeto('valorant').registrarLobby(i.guild_id, user, 'criou'));
      const alarme = await db.getAlarm();
      if (!alarme || alarme > l.expira + 1000) await db.setAlarm(l.expira + 1000);
      return { resposta: privado(`Anúncio publicado em <#${canal}>.`) };
    }

    const [, acao, lobbyId] = id?.split(':') ?? [];
    if (i.type === 3 && (acao === 'entrar' || acao === 'fechar')) {
      const l = await db.get(`lobby:${lobbyId}`);
      if (!l) return { resposta: privado('Esse lobby não está mais ativo.') };
      if (l.expira <= Date.now()) {
        if ((await db.get(`dono:${l.dono}`)) === l.id) await apagar(l);
        else await db.delete(`lobby:${l.id}`);
        this.ctx.waitUntil(this.encerrarAnuncio(l, 'expirado', true));
        return { resposta: { type: 7, data: anuncio(l, 'expirado') } };
      }
      if (acao === 'fechar') {
        if (user !== l.dono && !(BigInt(i.member.permissions) & GERENCIAR_MENSAGENS))
          return { resposta: privado('Só quem criou ou a moderação pode encerrar.') };
        await apagar(l);
        this.ctx.waitUntil(this.encerrarAnuncio(l, 'encerrado', true));
        return { resposta: { type: 7, data: anuncio(l, 'encerrado') } };
      }
      if (user === l.dono) return { resposta: privado('Esse lobby é seu.') };
      const codigo = `Código do grupo: \`${l.codigo}\``;
      if (l.entraram.includes(user)) return { resposta: privado(codigo) };
      if (!Object.values(ELOS).some((e) => cargos.includes(e[2]))) {
        return { resposta: { type: 4, data: { flags: 64, components: [linha(botao('cad:abrir', 'Fazer meu cadastro', 1))],
          embeds: [{ color: COR.aviso, title: '🔒 Falta verificar o seu elo',
            description: 'Para entrar nos lobbies você precisa do **cargo de elo**.\n\n**1.** Clique em **Fazer meu cadastro**.\n**2.** Informe o seu **Riot ID** (`Nome#TAG`).\n**3.** O bot lê o seu rank e entrega o cargo na hora.\n\nDepois é só voltar e clicar em **Entrar** de novo.',
            footer: { text: 'Leva menos de um minuto' } }] } } };
      }
      if (l.publico === 'mulheres' && !cargos.includes(CARGO_MULHER)) return { resposta: privado('Esse lobby é só para mulheres.') };
      if (!l.elos.some((e) => cargos.includes(ELOS[e][2])))
        return { resposta: privado('Seu elo não está entre os aceitos. Confira seus cargos.') };
      l.entraram.push(user);
      this.ctx.waitUntil(this.objeto('valorant').registrarLobby(i.guild_id, user, 'entrou'));
      const lotou = l.entraram.length >= l.vagas;
      if (lotou) { await apagar(l); this.ctx.waitUntil(this.encerrarAnuncio(l, 'completo', true)); }
      else await db.put(`lobby:${l.id}`, l);
      return { resposta: { type: 7, data: anuncio(l, lotou ? 'completo' : undefined) }, extra: privado(codigo).data };
    }
    return { resposta: privado('Ação desconhecida.') };
  }
}

const hex = (s) => Uint8Array.from(s.match(/../g) ?? [], (b) => parseInt(b, 16));

async function assinaturaValida(req, corpo, chavePublica) {
  const assinatura = req.headers.get('x-signature-ed25519');
  const hora = req.headers.get('x-signature-timestamp');
  if (!assinatura || !hora) return false;
  const chave = await crypto.subtle.importKey('raw', hex(chavePublica), { name: 'Ed25519' }, false, ['verify']);
  return crypto.subtle.verify('Ed25519', chave, hex(assinatura), new TextEncoder().encode(hora + corpo));
}

const objetoLives = (env) => env.LOBBIES.get(env.LOBBIES.idFromName('lives'));
const objetoValorant = (env) => env.LOBBIES.get(env.LOBBIES.idFromName('valorant'));

// Respostas que podem passar de 3 segundos: o Discord recebe um "aguarde" na hora e a resposta final vem depois.
const DIFERIDAS = [
  [(i) => i.type === 3 && i.data.custom_id?.startsWith('rk:ver:'), { type: 5, data: { flags: 64 } }, 'perfil'],
  [(i) => i.type === 5 && i.data.custom_id === 'pf:form', { type: 5, data: { flags: 64 } }, 'perfil'],
  [(i) => i.type === 2 && i.data.name === 'perfil', (i) => ({ type: 5, data: { flags: i.data.options?.find((o) => o.name === 'privado')?.value ? 64 : 0 } }), 'perfil'],
  [(i) => i.type === 2 && i.data.name === 'conquistas-criar', { type: 5, data: { flags: 64 } }, 'conquistasCriar'],
  [(i) => i.type === 5 && i.data.custom_id === 'cad:form', { type: 5, data: { flags: 64 } }, 'cadastro'],
  [(i) => i.type === 3 && i.data.custom_id === 'val:confirmar', { type: 6 }, 'confirmarDesvinculo'],
];

async function concluir(i, env, metodo) {
  let corpo;
  try {
    corpo = await env.LOBBIES.get(env.LOBBIES.idFromName(i.guild_id))[metodo](i);
  } catch (e) {
    console.error(metodo, e.message);
    corpo = { content: 'Algo deu errado. Tente de novo em instantes.', components: [] };
  }
  const { alternativa, ...enviar } = corpo;
  const url = `${env.DISCORD_API ?? API}/webhooks/${i.application_id}/${i.token}/messages/@original`;
  const editar = (body) => fetch(url, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  let r = await editar(enviar);
  if (!r.ok) {
    console.error(metodo, 'resposta', r.status, await r.text());
    if (alternativa) {
      r = await editar(alternativa);
      if (!r.ok) console.error(metodo, 'reserva', r.status, await r.text());
    }
  }
}

export default {
  async scheduled(_evento, env) {
    await Promise.allSettled([objetoLives(env).cronLives(), objetoValorant(env).cronValorant()]);
  },
  async fetch(req, env, ctx) {
    if (new URL(req.url).pathname.startsWith('/webhooks/')) return lives.webhook(req, env, () => objetoLives(env));
    if (new URL(req.url).pathname.startsWith('/admin')) return admin(req, env);
    // Abrir /registrar no navegador cria os comandos (repetir não duplica).
    if (req.method === 'GET' && new URL(req.url).pathname === '/registrar') {
      if (!env.DISCORD_TOKEN) return new Response('Falta o secret DISCORD_TOKEN no Cloudflare.', { status: 500 });
      const comandos = [
        { name: 'painel', description: 'Cria o painel de procura de lobby', default_member_permissions: '32', contexts: [0] },
        { name: 'cargos', description: 'Cria o painel de cadastro e cargos', default_member_permissions: '8', contexts: [0] },
        { name: 'live-teste', description: 'Publica um aviso de live de teste', default_member_permissions: '8', contexts: [0],
          options: [{ type: 5, name: 'marcar', description: 'Marcar como em um aviso real? (padrão: não)' }] },
        { name: 'perfil-valorant-painel', description: 'Cria o painel de pesquisa de perfil do Valorant', default_member_permissions: '8', contexts: [0],
          options: [{ type: 7, name: 'canal', description: 'Canal onde o painel fica', required: true, channel_types: [0, 5] },
            { type: 5, name: 'busca_livre', description: 'Permitir digitar Riot ID de quem não vinculou? (padrão: sim)' }] },
        { name: 'perfil', description: 'Mostra o mini card de Valorant de um jogador', contexts: [0],
          options: [{ type: 6, name: 'jogador', description: 'Membro que vinculou o Valorant' },
            { type: 3, name: 'riot', description: 'Ou um Riot ID (Nome#TAG)', max_length: 22 },
            { type: 5, name: 'privado', description: 'Mostrar só para você? (padrão: não)' }] },
        { name: 'ranking', description: 'Mostra os rankings de desempenho da comunidade', contexts: [0],
          options: [
            { type: 3, name: 'ranking', description: 'Qual ranking mostrar', choices: [['hs', '🎯 卄𝑒𝒶𝒹卄𝓊𝓃𝓉𝑒𝓇 (HS%)'], ['kd', '💀 𝕮𝖊𝖎𝖋𝖆𝖉𝖔𝖗 (K/D)'], ['subiu', '🏔️ 𝑨𝒍𝒑𝒊𝒏𝒊𝒔𝒕𝒂 (RR nas últimas 10)'], ['vitorias', '🏆 𝙒𝙞𝙣 𝙈𝙖𝙘𝙝𝙞𝙣𝙚 (vitórias consecutivas)'], ['acs', '🎖️ 𝗥𝗼𝘂𝗻𝗱 𝗕𝗿𝗲𝗮𝗸𝗲𝗿 (ACS)']].map(([value, name]) => ({ name, value })) },
            { type: 5, name: 'privado', description: 'Mostrar só para você? (padrão: não)' },
          ] },
        { name: 'conquistas-criar', description: 'Cria os cargos de conquista e os posiciona abaixo dos cargos de elo', default_member_permissions: '8', contexts: [0] },
        { name: 'ranking-stats', description: 'Cria o painel de rankings de desempenho (K/D, quem mais subiu, vitórias consecutivas)', default_member_permissions: '8', contexts: [0],
          options: [{ type: 7, name: 'canal', description: 'Canal dos rankings', required: true, channel_types: [0, 5] }] },
        { name: 'configurar-log', description: 'Define o canal onde os lobbies encerrados são registrados', default_member_permissions: '8', contexts: [0],
          options: [{ type: 7, name: 'canal', description: 'Canal de log dos lobbies', required: true, channel_types: [0, 5] }] },
        { name: 'configurar', description: 'Define o canal onde os lobbies são anunciados', default_member_permissions: '8', contexts: [0],
          options: [{ type: 7, name: 'canal', description: 'Canal dos anúncios', required: true, channel_types: [0, 5] }] },
      ];
      const r = await fetch(`${API}/applications/${env.APP_ID}/commands`, {
        method: 'PUT',
        headers: { authorization: `Bot ${env.DISCORD_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify(comandos),
      });
      return new Response(r.ok ? 'Comandos registrados: /painel, /cargos, /configurar, /configurar-log, /ranking, /ranking-stats, /conquistas-criar, /live-teste, /perfil-valorant-painel e /perfil.' : `Erro ${r.status}: confira o token.`, { status: r.status });
    }
    if (req.method !== 'POST') return new Response('ok');
    const corpo = await req.text();
    if (!(await assinaturaValida(req, corpo, env.DISCORD_PUBLIC_KEY))) return new Response('assinatura inválida', { status: 401 });
    const i = JSON.parse(corpo);
    if (i.type === 1) return Response.json({ type: 1 });
    if (!i.guild_id) return Response.json(privado('Use dentro do servidor.'));
    const diferida = DIFERIDAS.find(([ehEsta]) => ehEsta(i));
    if (diferida) {
      ctx.waitUntil(concluir(i, env, diferida[2]));
      return Response.json(typeof diferida[1] === 'function' ? diferida[1](i) : diferida[1]);
    }
    if (i.type === 2 && i.data.name === 'live-teste') return Response.json(await objetoLives(env).testarLive(i));
    const { resposta, extra } = await env.LOBBIES.get(env.LOBBIES.idFromName(i.guild_id)).tratar(i);
    if (!extra) return Response.json(resposta);
    // Atualiza o anúncio e depois envia o código só para quem clicou.
    const api = env.DISCORD_API ?? API;
    const enviar = async (url, body) => {
      const r = await fetch(api + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) console.error(url.split('/')[1], r.status, await r.text());
    };
    await enviar(`/interactions/${i.id}/${i.token}/callback`, resposta);
    await enviar(`/webhooks/${i.application_id}/${i.token}`, extra);
    return new Response(null, { status: 202 });
  },
};

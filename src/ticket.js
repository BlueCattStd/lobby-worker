// Ticket de cadastro feminino: canal privado entre a pessoa e a moderação.
// Separador da seção SOCIAL: vai junto com os cargos +18 e Moças.
export const SEPARADOR_SOCIAL = '1580707133975040031';
export const CARGO_MULHER = '1578616229386522635';
const CARGO_MODERADOR = '1577776248887976038';
const CATEGORIA = '1578850755669004408';
const ADMINISTRADOR = 1n << 3n;
// Ver canal, enviar mensagens, anexar arquivos e ler o histórico.
const ACESSO = String((1n << 10n) | (1n << 11n) | (1n << 15n) | (1n << 16n));
const VER = String(1n << 10n);

const privado = (content) => ({ type: 4, data: { content, flags: 64 } });
const botao = (custom_id, label, style) => ({ type: 2, custom_id, label, style });

export async function ticket(obj, i) {
  const db = obj.ctx.storage;
  const user = i.member.user.id;
  const [, acao, alvo] = i.data.custom_id.split(':');

  if (acao === 'abrir') {
    if (i.member.roles.includes(CARGO_MULHER)) return privado('Você já tem o cadastro feminino.');
    const atual = await db.get(`ticket:${user}`);
    if (atual === 'criando') return privado('Seu ticket já está sendo criado.');
    if (atual) {
      const r = await obj.discord('GET', `/channels/${atual}`);
      if (r?.ok) return privado(`Você já tem um ticket aberto: <#${atual}>.`);
      if (r?.status !== 404) return privado('Não consegui conferir seu ticket. Tente de novo em instantes.');
    }
    // Reserva antes de criar para impedir dois tickets com cliques seguidos.
    await db.put(`ticket:${user}`, 'criando');
    const r = await obj.discord('POST', `/guilds/${i.guild_id}/channels`, {
      name: `cadastro-${i.member.user.username}`.slice(0, 100),
      type: 0,
      parent_id: CATEGORIA,
      permission_overwrites: [
        { id: i.guild_id, type: 0, deny: VER }, // @everyone
        { id: CARGO_MODERADOR, type: 0, allow: ACESSO },
        { id: user, type: 1, allow: ACESSO },
        { id: obj.env.APP_ID, type: 1, allow: ACESSO }, // o próprio bot
      ],
    });
    if (!r?.ok) {
      console.error('ticket', r?.status, await r?.text());
      await db.delete(`ticket:${user}`);
      return privado('Não consegui criar o ticket. Um administrador precisa conferir as permissões do bot na categoria.');
    }
    const { id: canal } = await r.json();
    await db.put(`ticket:${user}`, canal);
    const m = await obj.discord('POST', `/channels/${canal}/messages`, {
      content: `<@${user}> <@&${CARGO_MODERADOR}>\nPedido de cadastro feminino. Aguarde a moderação neste canal.`,
      components: [{ type: 1, components: [botao(`tk:aprovar:${user}`, 'Aprovar', 3), botao(`tk:encerrar:${user}`, 'Fechar ticket', 4)] }],
      allowed_mentions: { users: [user], roles: [CARGO_MODERADOR] },
    });
    if (!m?.ok) {
      console.error('ticket mensagem', m?.status, await m?.text());
      await obj.discord('DELETE', `/channels/${canal}`);
      await db.delete(`ticket:${user}`);
      return privado('Não consegui abrir o ticket. Avise um administrador.');
    }
    return privado(`Ticket criado: <#${canal}>.`);
  }

  if (!i.member.roles.includes(CARGO_MODERADOR) && !(BigInt(i.member.permissions) & ADMINISTRADOR))
    return privado('Só a moderação pode usar este botão.');

  if (acao === 'aprovar') {
    const r = await obj.discord('PUT', `/guilds/${i.guild_id}/members/${alvo}/roles/${CARGO_MULHER}`);
    if (!r?.ok) {
      console.error('aprovar', r?.status, await r?.text());
      return privado('Não consegui dar o cargo. Confira a permissão e a posição do cargo do bot.');
    }
    await obj.discord('PUT', `/guilds/${i.guild_id}/members/${alvo}/roles/${SEPARADOR_SOCIAL}`);
    return { type: 4, data: { content: `✅ Cadastro de <@${alvo}> aprovado por <@${user}>.`, allowed_mentions: { parse: [] } } };
  }

  if (acao === 'encerrar') {
    const canal = i.channel_id;
    await db.delete(`ticket:${alvo}`);
    // Espera a resposta chegar antes de apagar o canal.
    obj.ctx.waitUntil(new Promise((ok) => setTimeout(ok, 3000)).then(() => obj.discord('DELETE', `/channels/${canal}`)));
    return privado('Fechando o ticket em alguns segundos.');
  }
  return privado('Ação desconhecida.');
}

/**
 * Assinaturas compradas nas lojas (T-166) com Postgres e Redis de verdade (`TESTES_INTEGRACAO=1`) e
 * a loja falsa: a sincronização depois da compra, o webhook da RevenueCat com o segredo, o evento
 * gravado uma vez só e o processamento do worker (RN-128, RN-131, RN-161). Relógio fixo.
 */
import { randomInt, randomUUID } from 'node:crypto';

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { VERSOES_DOCUMENTOS } from '@mony/shared/autenticacao';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import { configurarApp, criarAdaptadorFastify } from '../src/configurar-app';
import { TokensAcesso } from '../src/core/auth/tokens-acesso';
import { Clock, ClockFixo } from '../src/core/clock/clock';
import { criarClientePrisma } from '../src/core/prisma/cliente';
import { LojaFake, SEGREDO_WEBHOOK_LOJA_FAKE } from '../src/integracoes/lojas/loja-fake';
import type { AssinaturaDaLoja } from '../src/integracoes/lojas/loja.provider';
import { LojaProvider } from '../src/integracoes/lojas/loja.provider';
import { AssinaturasLojaService } from '../src/modulos/assinaturas/assinaturas-loja.service';
import { AssinaturasService } from '../src/modulos/assinaturas/assinaturas.service';

const ativo = process.env.TESTES_INTEGRACAO === '1';
const AGORA = '2026-12-22T15:00:00Z';

describe.runIf(ativo)('integração: assinaturas pelas lojas (RevenueCat)', () => {
  let app: NestFastifyApplication;
  let loja: LojaFake;
  const relogio = new ClockFixo(AGORA);
  const prisma = criarClientePrisma(process.env.DATABASE_URL ?? '');

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Clock)
      .useValue(relogio)
      .compile();
    app = modulo.createNestApplication<NestFastifyApplication>(criarAdaptadorFastify());
    configurarApp(app, { documentacao: false });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    const provedor = app.get(LojaProvider);
    if (!(provedor instanceof LojaFake)) throw new Error('os testes usam LOJA_PROVEDOR=fake');
    loja = provedor;
  });

  beforeEach(() => {
    relogio.definir(AGORA);
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  async function usuarioNovo() {
    const resposta = await app.inject({
      method: 'POST',
      url: '/v1/auth/cadastro',
      remoteAddress: `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`,
      payload: {
        nome: 'Ana Souza',
        email: `teste-${randomUUID()}@exemplo.test`,
        telefone: '(11) 98765-4321',
        senha: 'segredo123',
        aceites: { ...VERSOES_DOCUMENTOS },
        dispositivo: { identificador: `aparelho-${randomUUID()}`, plataforma: 'ios' },
      },
    });
    const sessao = resposta.json<{ usuario: { id: string }; tokens: { acesso: string } }>();
    const [, corpo = ''] = sessao.tokens.acesso.split('.');
    const { sid, did } = JSON.parse(Buffer.from(corpo, 'base64url').toString()) as {
      sid: string;
      did?: string;
    };
    return { usuarioId: sessao.usuario.id, sessaoId: sid, dispositivoId: did ?? null };
  }

  type Usuario = Awaited<ReturnType<typeof usuarioNovo>>;

  async function chamar(usuario: Usuario, method: 'GET' | 'POST', url: string) {
    const { token } = await app.get(TokensAcesso).emitir({
      id: usuario.usuarioId,
      papel: 'usuario',
      sessaoId: usuario.sessaoId,
      dispositivoId: usuario.dispositivoId,
    });
    return app.inject({
      method,
      url: `/v1${url}`,
      headers: { authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() },
    });
  }

  function naLoja(dados: Partial<AssinaturaDaLoja> = {}): AssinaturaDaLoja {
    return {
      loja: 'app_store',
      produtoId: 'monitorizze_mensal',
      primeiraCompra: new Date('2026-12-22T14:00:00Z'),
      expiraEm: new Date('2027-01-22T14:00:00Z'),
      cancelamentoEm: null,
      problemaDeCobrancaEm: null,
      carenciaAte: null,
      reembolsadaEm: null,
      ...dados,
    };
  }

  /** Um evento no formato da RevenueCat, com o segredo da loja falsa (ou outro). */
  function webhook(
    tipo: string,
    usuarioId: string,
    opcoes: { id?: string; autorizacao?: string | null; extra?: object } = {},
  ) {
    const autorizacao =
      opcoes.autorizacao === undefined ? SEGREDO_WEBHOOK_LOJA_FAKE : opcoes.autorizacao;
    return app.inject({
      method: 'POST',
      url: '/v1/webhooks/revenuecat',
      headers: autorizacao === null ? {} : { authorization: autorizacao },
      payload: {
        api_version: '1.0',
        event: {
          id: opcoes.id ?? randomUUID(),
          type: tipo,
          app_user_id: usuarioId,
          original_app_user_id: usuarioId,
          aliases: [usuarioId],
          environment: 'SANDBOX',
          ...opcoes.extra,
        },
      },
    });
  }

  async function processar(idExterno: string) {
    const linha = await prisma.webhookEvento.findUniqueOrThrow({
      where: { provedor_idExterno: { provedor: 'revenuecat', idExterno } },
    });
    await app.get(AssinaturasLojaService).processarEvento(linha.id);
    return prisma.webhookEvento.findUniqueOrThrow({ where: { id: linha.id } });
  }

  const notificacoes = (usuario: Usuario) =>
    prisma.notificacao.findMany({
      where: {
        usuarioId: usuario.usuarioId,
        tipo: 'assinatura',
        NOT: { chaveUnica: { startsWith: 'assinatura:teste' } },
      },
      orderBy: { criadoEm: 'asc' },
      select: { titulo: true, corpo: true, chaveUnica: true },
    });

  it('RN-128 a compra na loja vale na hora pelo POST /assinatura/sincronizar', async () => {
    const usuario = await usuarioNovo();
    loja.assinaturasDe.set(usuario.usuarioId, [naLoja()]);
    const resposta = await chamar(usuario, 'POST', '/assinatura/sincronizar');
    expect(resposta.statusCode).toBe(200);
    expect(resposta.json()).toEqual({
      plano: 'mensal',
      status: 'ativa',
      valorCentavos: null,
      proximaCobranca: '2027-01-22T14:00:00.000Z',
      cancelamentoAgendado: false,
      testeFim: null,
      gerenciavel: true,
      pagoAte: null,
      origem: 'app_store',
    });
    expect((await chamar(usuario, 'GET', '/assinatura/uso')).json()).toMatchObject({
      plano: 'mensal',
      limitado: false,
    });
  });

  it('sem compra na loja, sincronizar não muda nada', async () => {
    const usuario = await usuarioNovo();
    const resposta = await chamar(usuario, 'POST', '/assinatura/sincronizar');
    expect(resposta.statusCode).toBe(200);
    expect(resposta.json()).toMatchObject({ plano: 'teste', origem: null, gerenciavel: false });
  });

  it('o webhook recusa sem o segredo e ignora quem não é do Mony', async () => {
    const usuario = await usuarioNovo();
    expect((await webhook('RENEWAL', usuario.usuarioId, { autorizacao: null })).statusCode).toBe(
      400,
    );
    expect(
      (await webhook('RENEWAL', usuario.usuarioId, { autorizacao: 'outro-segredo' })).statusCode,
    ).toBe(400);
    const anonimo = randomUUID();
    const teste = await webhook('TEST', '$RCAnonymousID:abc', { id: anonimo });
    expect(teste.statusCode).toBe(200);
    expect(await prisma.webhookEvento.count({ where: { idExterno: anonimo } })).toBe(0);
  });

  it('o evento repetido é gravado uma vez só, com Bearer ou sem', async () => {
    const usuario = await usuarioNovo();
    const id = randomUUID();
    expect((await webhook('INITIAL_PURCHASE', usuario.usuarioId, { id })).statusCode).toBe(200);
    expect(
      (
        await webhook('INITIAL_PURCHASE', usuario.usuarioId, {
          id,
          autorizacao: `Bearer ${SEGREDO_WEBHOOK_LOJA_FAKE}`,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      await prisma.webhookEvento.count({ where: { provedor: 'revenuecat', idExterno: id } }),
    ).toBe(1);
  });

  it('RN-131 cobrança recusada avisa e deixa inadimplente; o fim volta ao gratuito', async () => {
    const usuario = await usuarioNovo();
    loja.assinaturasDe.set(usuario.usuarioId, [
      naLoja({ loja: 'play_store', produtoId: 'monitorizze_anual:anual' }),
    ]);
    const compra = randomUUID();
    await webhook('INITIAL_PURCHASE', usuario.usuarioId, { id: compra });
    expect((await processar(compra)).processadoEm).not.toBeNull();
    expect((await chamar(usuario, 'GET', '/assinatura')).json()).toMatchObject({
      plano: 'anual',
      status: 'ativa',
      origem: 'play_store',
    });

    loja.assinaturasDe.set(usuario.usuarioId, [
      naLoja({
        loja: 'play_store',
        produtoId: 'monitorizze_anual:anual',
        problemaDeCobrancaEm: new Date('2026-12-22T14:30:00Z'),
      }),
    ]);
    const recusada = randomUUID();
    await webhook('BILLING_ISSUE', usuario.usuarioId, { id: recusada });
    await processar(recusada);
    expect((await chamar(usuario, 'GET', '/assinatura')).json()).toMatchObject({
      plano: 'anual',
      status: 'inadimplente',
    });

    relogio.definir('2027-01-25T15:00:00Z');
    loja.assinaturasDe.set(usuario.usuarioId, [
      naLoja({
        loja: 'play_store',
        produtoId: 'monitorizze_anual:anual',
        problemaDeCobrancaEm: new Date('2026-12-22T14:30:00Z'),
      }),
    ]);
    const fim = randomUUID();
    await webhook('EXPIRATION', usuario.usuarioId, { id: fim });
    await processar(fim);
    expect(
      await prisma.assinatura.findUniqueOrThrow({
        where: { usuarioId: usuario.usuarioId },
        select: { plano: true, status: true, canceladaEm: true },
      }),
    ).toEqual({
      plano: 'gratuito',
      status: 'cancelada',
      canceladaEm: new Date('2027-01-22T14:00:00Z'),
    });
    expect(await notificacoes(usuario)).toEqual([
      {
        titulo: 'Pagamento da assinatura recusado',
        corpo:
          'Não conseguimos renovar a sua assinatura. Para continuar no plano pago, atualize a forma de pagamento no Google Play, em Pagamentos e assinaturas.',
        chaveUnica: `assinatura:revenuecat:${recusada}:${usuario.usuarioId}`,
      },
      {
        titulo: 'Sua assinatura terminou',
        corpo: expect.stringContaining('Você voltou para o plano gratuito') as string,
        chaveUnica: `assinatura:revenuecat:${fim}:${usuario.usuarioId}`,
      },
    ]);
  });

  it('a transferência da compra entre contas atualiza as duas', async () => {
    const antes = await usuarioNovo();
    const depois = await usuarioNovo();
    loja.assinaturasDe.set(antes.usuarioId, [naLoja()]);
    await chamar(antes, 'POST', '/assinatura/sincronizar');

    // A loja passou a compra para a outra conta (mesma conta da Apple no aparelho).
    loja.assinaturasDe.set(antes.usuarioId, []);
    loja.assinaturasDe.set(depois.usuarioId, [naLoja()]);
    const id = randomUUID();
    await webhook('TRANSFER', depois.usuarioId, {
      id,
      extra: { transferred_from: [antes.usuarioId], transferred_to: [depois.usuarioId] },
    });
    await processar(id);
    expect((await chamar(depois, 'GET', '/assinatura')).json()).toMatchObject({
      plano: 'mensal',
      origem: 'app_store',
    });
  });

  it('RN-161 a exclusão da conta não tenta cancelar a assinatura da loja', async () => {
    const usuario = await usuarioNovo();
    loja.assinaturasDe.set(usuario.usuarioId, [naLoja()]);
    await chamar(usuario, 'POST', '/assinatura/sincronizar');
    // Só a pessoa cancela na loja: o pedido de exclusão não agenda nada.
    expect(await app.get(AssinaturasService).agendarCancelamentoDaExclusao(usuario.usuarioId)).toBe(
      false,
    );
    await prisma.usuario.update({
      where: { id: usuario.usuarioId },
      data: { status: 'excluido' },
    });
    loja.assinaturasDe.set(usuario.usuarioId, [
      naLoja({ expiraEm: new Date('2026-12-22T14:30:00Z') }),
    ]);
    const fim = randomUUID();
    await webhook('EXPIRATION', usuario.usuarioId, { id: fim });
    await processar(fim);
    // A linha fica como estava e ninguém recebe aviso.
    expect(
      await prisma.assinatura.findUniqueOrThrow({
        where: { usuarioId: usuario.usuarioId },
        select: { plano: true },
      }),
    ).toEqual({ plano: 'mensal' });
    expect(await notificacoes(usuario)).toEqual([]);
  });
});

/**
 * Foto de perfil (T-162) com Postgres e Redis de verdade (`TESTES_INTEGRACAO=1`) e o S3 em memória:
 * pedir a URL, enviar, confirmar, trocar, recusar o que não é foto e remover.
 */
import { randomInt, randomUUID } from 'node:crypto';

import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { VERSOES_DOCUMENTOS } from '@mony/shared/autenticacao';
import type { EnvioArquivo } from '@mony/shared/arquivos';
import type { Perfil } from '@mony/shared/usuario';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import { configurarApp, criarAdaptadorFastify } from '../src/configurar-app';
import {
  ArmazenamentoArquivos,
  ArmazenamentoMemoria,
  INICIO_DA_EXTENSAO,
} from '../src/core/arquivos/armazenamento-arquivos';
import { Clock, ClockFixo } from '../src/core/clock/clock';
import { criarClientePrisma } from '../src/core/prisma/cliente';

const ativo = process.env.TESTES_INTEGRACAO === '1';

describe.runIf(ativo)('integração: foto de perfil', () => {
  let app: NestFastifyApplication;
  const relogio = new ClockFixo('2026-12-21T15:10:00Z');
  const armazenamento = new ArmazenamentoMemoria();
  const prisma = criarClientePrisma(process.env.DATABASE_URL ?? '');

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Clock)
      .useValue(relogio)
      .overrideProvider(ArmazenamentoArquivos)
      .useValue(armazenamento)
      .compile();
    app = modulo.createNestApplication<NestFastifyApplication>(criarAdaptadorFastify());
    configurarApp(app, { documentacao: false });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  beforeEach(() => {
    relogio.definir(new Date('2026-12-21T15:10:00Z'));
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  const ipQualquer = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;

  async function usuarioNovo(): Promise<{ id: string; acesso: string }> {
    const resposta = await app.inject({
      method: 'POST',
      url: '/v1/auth/cadastro',
      remoteAddress: ipQualquer(),
      payload: {
        nome: 'Ana Souza',
        email: `teste-${randomUUID()}@exemplo.test`,
        telefone: '(11) 98765-4321',
        senha: 'segredo123',
        aceites: { ...VERSOES_DOCUMENTOS },
        dispositivo: { identificador: `aparelho-${randomUUID()}`, plataforma: 'ios' },
      },
    });
    expect(resposta.statusCode).toBe(201);
    const sessao = resposta.json<{ usuario: { id: string }; tokens: { acesso: string } }>();
    return { id: sessao.usuario.id, acesso: sessao.tokens.acesso };
  }

  type Usuario = Awaited<ReturnType<typeof usuarioNovo>>;

  function chamar(
    usuario: Usuario,
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    payload?: object,
  ) {
    return app.inject({
      method,
      url: `/v1${url}`,
      remoteAddress: ipQualquer(),
      headers: { authorization: `Bearer ${usuario.acesso}` },
      ...(payload === undefined ? {} : { payload }),
    });
  }

  const chaveDe = (usuario: Usuario, id: string) => `usuarios/${usuario.id}/perfil/${id}.jpg`;

  /** Pede a URL e "envia" a foto ao S3 em memória, como o app faz. */
  async function enviar(
    usuario: Usuario,
    tamanho = 60_000,
    inicio?: Uint8Array,
  ): Promise<{ id: string; chave: string }> {
    const resposta = await chamar(usuario, 'POST', '/me/foto', { tamanho });
    expect(resposta.statusCode).toBe(201);
    const { id } = resposta.json<EnvioArquivo>();
    armazenamento.simularEnvio(chaveDe(usuario, id), tamanho, 'image/jpeg', inicio);
    return { id, chave: chaveDe(usuario, id) };
  }

  const fotoNoBanco = async (usuario: Usuario) =>
    (await prisma.usuario.findUniqueOrThrow({ where: { id: usuario.id } })).fotoUrl;

  const pasta = (usuario: Usuario) =>
    [...armazenamento.objetos.keys()].filter((chave) =>
      chave.startsWith(`usuarios/${usuario.id}/perfil/`),
    );

  it('T-162 pede a URL de envio de um JPEG na pasta da pessoa, até 2 MB', async () => {
    const ana = await usuarioNovo();
    expect((await chamar(ana, 'GET', '/me')).json<Perfil>().fotoUrl).toBeNull();

    const resposta = await chamar(ana, 'POST', '/me/foto', { tamanho: 80_000 });
    expect(resposta.statusCode).toBe(201);
    const envio = resposta.json<EnvioArquivo>();
    expect(envio).toMatchObject({
      metodo: 'PUT',
      cabecalhos: { 'content-type': 'image/jpeg' },
      expiraEm: '2026-12-21T15:15:00.000Z',
    });
    expect(envio.url).toContain(`/${chaveDe(ana, envio.id)}?envio`);
    expect(envio.url).toContain('tipo=image%2Fjpeg');

    const grande = await chamar(ana, 'POST', '/me/foto', { tamanho: 2 * 1024 * 1024 + 1 });
    expect(grande.statusCode).toBe(400);
  });

  it('T-162 confirmar grava a foto; a URL de leitura se repete na mesma hora e muda na outra', async () => {
    // Perto da virada da hora: o token de acesso vale 15 minutos.
    relogio.definir(new Date('2026-12-21T15:50:00Z'));
    const ana = await usuarioNovo();
    const { id, chave } = await enviar(ana);

    const confirmada = await chamar(ana, 'PUT', '/me/foto', { id });
    expect(confirmada.statusCode).toBe(200);
    const url = confirmada.json<Perfil>().fotoUrl;
    expect(url).toBe(
      `https://arquivos.teste/${chave}?leitura&validade=7200&assinada=2026-12-21T15:00:00.000Z`,
    );
    expect(await fotoNoBanco(ana)).toBe(chave);

    relogio.definir(new Date('2026-12-21T15:59:00Z'));
    expect((await chamar(ana, 'GET', '/me')).json<Perfil>().fotoUrl).toBe(url);
    relogio.definir(new Date('2026-12-21T16:01:00Z'));
    expect((await chamar(ana, 'GET', '/me')).json<Perfil>().fotoUrl).toContain(
      'assinada=2026-12-21T16:00:00.000Z',
    );
  });

  it('T-162 antes de o envio terminar, a confirmação é recusada', async () => {
    const ana = await usuarioNovo();
    const resposta = await chamar(ana, 'POST', '/me/foto', { tamanho: 60_000 });
    const { id } = resposta.json<EnvioArquivo>();
    const cedo = await chamar(ana, 'PUT', '/me/foto', { id });
    expect(cedo.statusCode).toBe(400);
    expect(cedo.json()).toMatchObject({
      erro: { mensagem: 'A foto ainda não terminou de ser enviada.' },
    });
    expect(await fotoNoBanco(ana)).toBeNull();
  });

  it('T-162 trocar a foto apaga a antiga e os envios que nunca foram confirmados', async () => {
    const ana = await usuarioNovo();
    const primeira = await enviar(ana);
    expect((await chamar(ana, 'PUT', '/me/foto', { id: primeira.id })).statusCode).toBe(200);
    const esquecida = await enviar(ana);
    const segunda = await enviar(ana);

    const trocada = await chamar(ana, 'PUT', '/me/foto', { id: segunda.id });
    expect(trocada.statusCode).toBe(200);
    expect(trocada.json<Perfil>().fotoUrl).toContain(segunda.chave);
    expect(await fotoNoBanco(ana)).toBe(segunda.chave);
    expect(pasta(ana)).toEqual([segunda.chave]);
    expect(armazenamento.objetos.has(esquecida.chave)).toBe(false);
  });

  it('T-162 o que não é JPEG ou passa de 2 MB é apagado, e a foto de antes continua', async () => {
    const ana = await usuarioNovo();
    const atual = await enviar(ana);
    expect((await chamar(ana, 'PUT', '/me/foto', { id: atual.id })).statusCode).toBe(200);

    const png = await enviar(ana, 60_000, INICIO_DA_EXTENSAO.png);
    const recusada = await chamar(ana, 'PUT', '/me/foto', { id: png.id });
    expect(recusada.statusCode).toBe(400);
    expect(recusada.json()).toMatchObject({
      erro: { mensagem: 'O arquivo não é uma foto em JPEG.' },
    });
    expect(armazenamento.objetos.has(png.chave)).toBe(false);

    // O app declara o tamanho; o S3 diz o real.
    const grande = await enviar(ana);
    armazenamento.simularEnvio(grande.chave, 3 * 1024 * 1024, 'image/jpeg');
    const pesada = await chamar(ana, 'PUT', '/me/foto', { id: grande.id });
    expect(pesada.statusCode).toBe(400);
    expect(pesada.json()).toMatchObject({ erro: { mensagem: 'A foto passa de 2 MB.' } });
    expect(armazenamento.objetos.has(grande.chave)).toBe(false);

    expect(await fotoNoBanco(ana)).toBe(atual.chave);
    expect(armazenamento.objetos.has(atual.chave)).toBe(true);
  });

  it('T-162 a foto enviada por outra pessoa não serve: a chave é sempre da pasta de quem confirma', async () => {
    const ana = await usuarioNovo();
    const bia = await usuarioNovo();
    const daAna = await enviar(ana);
    const resposta = await chamar(bia, 'PUT', '/me/foto', { id: daAna.id });
    expect(resposta.statusCode).toBe(400);
    expect(await fotoNoBanco(bia)).toBeNull();
    expect(armazenamento.objetos.has(daAna.chave)).toBe(true);
  });

  it('T-162 remover tira a foto do perfil e do S3', async () => {
    const ana = await usuarioNovo();
    const { id } = await enviar(ana);
    expect((await chamar(ana, 'PUT', '/me/foto', { id })).statusCode).toBe(200);

    const removida = await chamar(ana, 'DELETE', '/me/foto');
    expect(removida.statusCode).toBe(200);
    expect(removida.json<Perfil>().fotoUrl).toBeNull();
    expect(await fotoNoBanco(ana)).toBeNull();
    expect(pasta(ana)).toEqual([]);
    // Sem foto, remover de novo não é erro.
    expect((await chamar(ana, 'DELETE', '/me/foto')).statusCode).toBe(200);
  });
});

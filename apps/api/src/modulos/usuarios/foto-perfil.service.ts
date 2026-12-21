import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';
import { type EnvioArquivo, VALIDADE_URL_ENVIO_SEGUNDOS } from '@mony/shared/arquivos';
import {
  type DadosConfirmacaoFotoPerfil,
  type DadosNovaFotoPerfil,
  TAMANHO_MAXIMO_FOTO_PERFIL,
} from '@mony/shared/usuario';

import { ArmazenamentoArquivos } from '../../core/arquivos/armazenamento-arquivos';
import { BYTES_PARA_TIPO, tipoPelosBytes } from '../../core/arquivos/tipo-real';
import { Clock } from '../../core/clock/clock';
import { ErroDominio } from '../../core/erros/erro-dominio';
import { chaveDaFoto, pastaDasFotos } from './dominio/foto-perfil';
import { UsuariosRepository } from './usuarios.repository';

/** A foto vai sempre em JPEG: o app reduz e recorta no aparelho. */
const TIPO_CONTEUDO = 'image/jpeg';

const UMA_HORA_MS = 60 * 60 * 1000;

/**
 * A URL de leitura é assinada no começo da hora e vale 2 horas: a mesma URL a hora toda (o app
 * guarda a foto pelo endereço) e sempre pelo menos 1 hora de validade para quem acabou de receber.
 */
const VALIDADE_URL_FOTO_SEGUNDOS = 2 * 60 * 60;

/**
 * Foto de perfil (T-162). Como os anexos, o arquivo não passa pela API: o app pede a URL de envio
 * (`POST /me/foto`), manda o JPEG direto ao S3 e confirma (`PUT /me/foto`), quando a API confere o
 * tamanho e o tipo real (doc 11, T-144b). Trocar ou remover apaga do S3 as outras fotos da pasta,
 * inclusive envios que nunca foram confirmados.
 */
@Injectable()
export class FotoPerfilService {
  private readonly log = new Logger(FotoPerfilService.name);

  constructor(
    private readonly repositorio: UsuariosRepository,
    private readonly armazenamento: ArmazenamentoArquivos,
    private readonly clock: Clock,
  ) {}

  async preparar(usuarioId: string, dados: DadosNovaFotoPerfil): Promise<EnvioArquivo> {
    if (dados.tamanho > TAMANHO_MAXIMO_FOTO_PERFIL) throw new ErroDominio('REQUISICAO_INVALIDA');
    const id = randomUUID();
    const url = await this.armazenamento.urlDeEnvio(
      chaveDaFoto(usuarioId, id),
      TIPO_CONTEUDO,
      VALIDADE_URL_ENVIO_SEGUNDOS,
    );
    return {
      id,
      metodo: 'PUT',
      url,
      cabecalhos: { 'content-type': TIPO_CONTEUDO },
      expiraEm: new Date(
        this.clock.agora().getTime() + VALIDADE_URL_ENVIO_SEGUNDOS * 1000,
      ).toISOString(),
    };
  }

  /**
   * A foto enviada vira a do perfil, se chegou ao S3, cabe nos 2 MB e é mesmo um JPEG. Fora disso
   * ela é apagada e o perfil continua com a foto de antes.
   */
  async confirmar(usuarioId: string, { id }: DadosConfirmacaoFotoPerfil): Promise<void> {
    const chave = chaveDaFoto(usuarioId, id);
    const objeto = await this.armazenamento.consultar(chave);
    if (objeto === null) {
      throw new ErroDominio('REQUISICAO_INVALIDA', {
        mensagem: 'A foto ainda não terminou de ser enviada.',
      });
    }
    if (objeto.tamanho > TAMANHO_MAXIMO_FOTO_PERFIL) {
      await this.armazenamento.apagar(chave);
      throw new ErroDominio('REQUISICAO_INVALIDA', { mensagem: 'A foto passa de 2 MB.' });
    }
    const inicio = await this.armazenamento.lerInicio(chave, BYTES_PARA_TIPO);
    if (tipoPelosBytes(inicio) !== TIPO_CONTEUDO) {
      await this.armazenamento.apagar(chave);
      throw new ErroDominio('REQUISICAO_INVALIDA', {
        mensagem: 'O arquivo não é uma foto em JPEG.',
      });
    }
    await this.repositorio.trocarFoto(usuarioId, chave);
    await this.apagarOutras(usuarioId, chave);
  }

  /** Tira a foto: o app volta às iniciais. */
  async remover(usuarioId: string): Promise<void> {
    await this.repositorio.trocarFoto(usuarioId, null);
    await this.apagarOutras(usuarioId, null);
  }

  /**
   * A URL de leitura da foto guardada no perfil. Sem o armazenamento (S3 desligado), o perfil sai
   * sem foto em vez de falhar: a foto não impede ninguém de usar o app.
   */
  async url(chave: string | null): Promise<string | null> {
    if (chave === null) return null;
    const inicioDaHora = new Date(
      Math.floor(this.clock.agora().getTime() / UMA_HORA_MS) * UMA_HORA_MS,
    );
    try {
      return await this.armazenamento.urlDeLeitura(
        chave,
        VALIDADE_URL_FOTO_SEGUNDOS,
        undefined,
        inicioDaHora,
      );
    } catch (erro) {
      this.log.warn({ erro }, 'Sem a URL da foto de perfil');
      return null;
    }
  }

  /**
   * Depois de gravar no banco: as fotos da pasta que não são a atual saem do S3. Uma falha aqui não
   * desfaz a troca; o que sobrar sai na próxima troca ou na exclusão da conta.
   */
  private async apagarOutras(usuarioId: string, manter: string | null): Promise<void> {
    try {
      const chaves = await this.armazenamento.listar(pastaDasFotos(usuarioId));
      for (const chave of chaves) if (chave !== manter) await this.armazenamento.apagar(chave);
    } catch (erro) {
      this.log.warn({ erro, usuarioId }, 'Fotos de perfil antigas ficaram no S3');
    }
  }
}

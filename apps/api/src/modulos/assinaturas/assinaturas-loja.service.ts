import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { LINKS_INTERNOS } from '@mony/shared/alertas';
import type { SituacaoAssinaturaPaga } from '@mony/shared/planos';
import type { Queue } from 'bullmq';
import { z } from 'zod';

import { Clock } from '../../core/clock/clock';
import { type Contexto, usuarioDoContexto } from '../../core/contexto/contexto';
import { ErroDominio } from '../../core/erros/erro-dominio';
import { FILAS, idDeJob } from '../../core/filas/filas';
import { LojaProvider } from '../../integracoes/lojas/loja.provider';
import { type AlertaCandidato, MotorAlertas } from '../notificacoes/motor-alertas';
import type { JobWebhook } from './assinaturas.service';
import { AssinaturasService } from './assinaturas.service';
import { type AssinaturaParaLoja, AssinaturasRepository } from './assinaturas.repository';
import { avisoDeEncerramento, type TextoDoAviso } from './dominio/assinatura';
import { avisoDeCobrancaRecusadaNaLoja, mudancaDaLoja } from './dominio/assinatura-loja';

/** Quantas pessoas um evento pode citar (o id, o original, os apelidos e as transferências). */
const MAXIMO_USUARIOS_POR_EVENTO = 20;

/** O que o Mony lê do corpo do webhook da RevenueCat (o resto é ignorado). */
const esquemaWebhookRevenuecat = z.object({
  event: z.object({
    id: z.string().min(1).max(200),
    type: z.string().min(1).max(100),
    app_user_id: z.string().max(200).nullish(),
    original_app_user_id: z.string().max(200).nullish(),
    aliases: z.array(z.string().max(200)).max(50).nullish(),
    transferred_from: z.array(z.string().max(200)).max(50).nullish(),
    transferred_to: z.array(z.string().max(200)).max(50).nullish(),
  }),
});

const ehUuid = (valor: string) => z.uuid().safeParse(valor).success;

/**
 * Assinaturas compradas nas lojas, pela RevenueCat (doc 10, "Lojas", T-166). O app compra na janela
 * da loja; aqui o Mony lê o que a RevenueCat sabe da pessoa e grava o plano, como faz com a Stripe:
 * - `POST /assinatura/sincronizar`: o app pede logo depois da compra, e o plano vale na hora
 *   (RN-128), sem esperar o webhook;
 * - `POST /webhooks/revenuecat`: renovação, cancelamento, cobrança recusada (RN-131), reembolso e
 *   fim chegam por aqui; o evento é gravado uma vez só e o worker lê a situação atual (a ordem dos
 *   eventos não importa).
 */
@Injectable()
export class AssinaturasLojaService {
  private readonly log = new Logger(AssinaturasLojaService.name);

  constructor(
    private readonly repositorio: AssinaturasRepository,
    private readonly loja: LojaProvider,
    private readonly assinaturas: AssinaturasService,
    private readonly clock: Clock,
    private readonly motor: MotorAlertas,
    @InjectQueue(FILAS.webhooks) private readonly fila: Queue<JobWebhook>,
  ) {}

  /** `POST /assinatura/sincronizar`: aplica o que a loja diz agora e devolve a situação. */
  async sincronizar(contexto: Contexto): Promise<SituacaoAssinaturaPaga> {
    await this.aplicar(usuarioDoContexto(contexto), null);
    return this.assinaturas.situacao(contexto);
  }

  /**
   * `POST /webhooks/revenuecat`: confere o segredo do `Authorization`, registra o evento uma vez só
   * e põe na fila. Evento de ninguém do Mony (o teste do painel, um id anônimo) não é gravado.
   */
  async receberWebhook(autorizacao: string | undefined, corpo: unknown): Promise<void> {
    if (!this.loja.webhookAutorizado(autorizacao)) {
      this.log.warn('Webhook da RevenueCat recusado: Authorization diferente do combinado');
      throw new ErroDominio('WEBHOOK_ASSINATURA_INVALIDA');
    }
    const lido = esquemaWebhookRevenuecat.safeParse(corpo);
    if (!lido.success) throw new ErroDominio('REQUISICAO_INVALIDA');
    const { event } = lido.data;
    const citados = [
      event.app_user_id,
      event.original_app_user_id,
      ...(event.aliases ?? []),
      ...(event.transferred_from ?? []),
      ...(event.transferred_to ?? []),
    ].filter((id): id is string => typeof id === 'string' && ehUuid(id));
    const usuarios = await this.repositorio.comAssinatura(
      [...new Set(citados.map((id) => id.toLowerCase()))].slice(0, MAXIMO_USUARIOS_POR_EVENTO),
    );
    if (usuarios.length === 0) {
      this.log.log(`Evento ${event.id} (${event.type}) da RevenueCat sem pessoa do Mony`);
      return;
    }
    const registrado = await this.repositorio.registrarEventoDaLoja({
      id: event.id,
      tipo: event.type,
      usuarios,
    });
    if (registrado.processadoEm !== null) return;
    await this.fila.add(
      `revenuecat:${event.type}`,
      { webhookEventoId: registrado.id, provedor: 'revenuecat' },
      { jobId: idDeJob('revenuecat', event.id) },
    );
  }

  /** O worker processa um evento da RevenueCat da fila `webhooks`. Repetir é seguro. */
  async processarEvento(webhookEventoId: string): Promise<void> {
    const registrado = await this.repositorio.eventoDaLoja(webhookEventoId);
    if (!registrado || registrado.processadoEm !== null) return;
    try {
      for (const usuarioId of registrado.evento.usuarios) {
        await this.aplicar(usuarioId, registrado.evento);
      }
    } catch (erro) {
      await this.repositorio.falhaNoEvento(
        webhookEventoId,
        erro instanceof Error ? erro.message : String(erro),
      );
      throw erro;
    }
    await this.repositorio.concluirEvento(webhookEventoId, this.clock.agora());
  }

  /**
   * Lê as assinaturas da pessoa na RevenueCat e grava o que mudou; com o evento, avisa do fim e da
   * cobrança recusada (tipo `assinatura`, doc 09).
   */
  private async aplicar(
    usuarioId: string,
    evento: { id: string; tipo: string } | null,
  ): Promise<void> {
    const gravada = await this.repositorio.paraLoja(usuarioId);
    if (!gravada) {
      if (evento === null) throw new ErroDominio('NAO_ENCONTRADO');
      return;
    }
    // A conta foi excluída (RN-161): a loja não muda mais nada, e ninguém recebe aviso.
    if (gravada.contaExcluida) return;
    const assinaturas = await this.daLoja(usuarioId);
    const agora = this.clock.agora();
    const mudanca = mudancaDaLoja(gravada, assinaturas, agora);
    if (mudanca.tipo !== 'nenhuma') await this.repositorio.atualizar(usuarioId, mudanca.dados);
    if (evento === null) return;
    if (mudanca.tipo === 'encerrada') {
      await this.avisar(gravada, evento.id, avisoDeEncerramento(), agora);
    } else if (
      evento.tipo === 'BILLING_ISSUE' &&
      mudanca.tipo === 'paga' &&
      mudanca.situacao === 'inadimplente'
    ) {
      await this.avisar(
        gravada,
        evento.id,
        avisoDeCobrancaRecusadaNaLoja(mudanca.dados.loja),
        agora,
      );
    }
  }

  /** A RevenueCat fora do ar vira 503 (no worker, a fila tenta de novo). */
  private async daLoja(usuarioId: string) {
    try {
      return await this.loja.assinaturas(usuarioId);
    } catch (erro) {
      if (erro instanceof ErroDominio) throw erro;
      this.log.error(`Falha na RevenueCat: ${erro instanceof Error ? erro.message : String(erro)}`);
      throw new ErroDominio('SERVICO_INDISPONIVEL', {
        mensagem:
          'Não conseguimos confirmar a compra com a loja agora. Tente de novo em instantes.',
      });
    }
  }

  /** Tipo `assinatura` (doc 09): urgente, não desliga, vai para o chat; a chave é o evento. */
  private async avisar(
    gravada: AssinaturaParaLoja,
    eventoId: string,
    texto: TextoDoAviso,
    agora: Date,
  ): Promise<void> {
    const alerta: AlertaCandidato = {
      usuarioId: gravada.usuarioId,
      tipo: 'assinatura',
      chaveUnica: `assinatura:revenuecat:${eventoId}:${gravada.usuarioId}`,
      urgente: true,
      titulo: texto.titulo,
      corpo: texto.corpo,
      linkInterno: LINKS_INTERNOS.planos(),
      vaiParaChat: true,
    };
    await this.motor.emitir([alerta], agora);
  }
}

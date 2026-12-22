import { Injectable } from '@nestjs/common';
import type { Plano, PlanoPago, StatusAssinatura } from '@mony/shared/enums';
import type { LojaAssinatura } from '@mony/shared/planos';

import { PrismaService } from '../../core/prisma/prisma.service';
import type { EventoGravado } from '../../integracoes/cobranca/cobranca.provider';
import type {
  DadosDaAssinaturaPaga,
  DadosDoEncerramento,
  DadosDoPagamentoPix,
} from './dominio/assinatura';
import type { DadosDaAssinaturaNaLoja } from './dominio/assinatura-loja';

/** A assinatura de uma pessoa, para a tela e para o checkout. */
export interface AssinaturaDoUsuario {
  plano: Plano;
  status: StatusAssinatura;
  testeFim: Date | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  proximaCobranca: Date | null;
  cancelamentoAgendado: boolean;
  pagoAte: Date | null;
  /** T-166: a loja em que foi comprada; `null` na Stripe. */
  loja: LojaAssinatura | null;
  valorCentavos: number | null;
  email: string;
  nome: string;
}

/** A assinatura de uma pessoa, para o que a loja avisa (T-166). */
export interface AssinaturaParaLoja {
  usuarioId: string;
  plano: Plano;
  status: StatusAssinatura;
  loja: LojaAssinatura | null;
  lojaAssinaturaId: string | null;
  fuso: string;
  /** A conta foi excluída (RN-161): a linha fica, mas não recebe mais avisos. */
  contaExcluida: boolean;
}

/** O evento da RevenueCat gravado (T-166): o que mudou é lido na hora, na RevenueCat. */
export interface EventoDaLoja {
  id: string;
  /** O `type` da RevenueCat (`INITIAL_PURCHASE`, `BILLING_ISSUE`…). */
  tipo: string;
  /** As pessoas do Mony a quem o evento se refere (o id e os apelidos na RevenueCat). */
  usuarios: string[];
}

/** A assinatura de um cliente da Stripe, para o webhook. */
export interface AssinaturaDoCliente {
  usuarioId: string;
  plano: Plano;
  status: StatusAssinatura;
  stripeSubscriptionId: string | null;
  inicio: Date | null;
  pagoAte: Date | null;
  pagamentoUnicoId: string | null;
  fuso: string;
  /** A conta foi excluída (RN-161): a linha fica, mas não recebe mais avisos. */
  contaExcluida: boolean;
}

/** Um evento de `webhook_eventos`. */
export interface EventoRegistrado {
  id: string;
  evento: EventoGravado;
  processadoEm: Date | null;
}

/** Assinaturas, preços e eventos da Stripe no banco (T-102). */
@Injectable()
export class AssinaturasRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Os preços vigentes (RN-129), um por plano. */
  async precosVigentes(): Promise<
    { id: string; plano: PlanoPago; valorCentavos: number; stripePriceId: string }[]
  > {
    const linhas = await this.prisma.cliente.planoPreco.findMany({
      where: { vigente: true },
      orderBy: [{ plano: 'asc' }, { vigenteDesde: 'desc' }],
      select: { id: true, plano: true, valor: true, stripePriceId: true },
    });
    const vistos = new Set<PlanoPago>();
    return linhas
      .filter((linha) => !vistos.has(linha.plano) && vistos.add(linha.plano))
      .map((linha) => ({
        id: linha.id,
        plano: linha.plano,
        valorCentavos: Number(linha.valor),
        stripePriceId: linha.stripePriceId,
      }));
  }

  async precoDaStripe(stripePriceId: string): Promise<{ id: string; plano: PlanoPago } | null> {
    return this.prisma.cliente.planoPreco.findUnique({
      where: { stripePriceId },
      select: { id: true, plano: true },
    });
  }

  async doUsuario(usuarioId: string): Promise<AssinaturaDoUsuario | null> {
    const linha = await this.prisma.cliente.assinatura.findUnique({
      where: { usuarioId },
      select: {
        plano: true,
        status: true,
        testeFim: true,
        stripeCustomerId: true,
        stripeSubscriptionId: true,
        proximaCobranca: true,
        cancelamentoAgendado: true,
        pagoAte: true,
        loja: true,
        planoPreco: { select: { valor: true } },
        usuario: { select: { email: true, nome: true } },
      },
    });
    if (!linha) return null;
    const { planoPreco, usuario, ...resto } = linha;
    return {
      ...resto,
      valorCentavos: planoPreco ? Number(planoPreco.valor) : null,
      email: usuario.email,
      nome: usuario.nome,
    };
  }

  /**
   * Grava o cliente da Stripe se a pessoa ainda não tinha um, e devolve o que ficou gravado: com
   * dois checkouts ao mesmo tempo, vale o primeiro.
   */
  async gravarCliente(usuarioId: string, stripeCustomerId: string): Promise<string | null> {
    await this.prisma.cliente.assinatura.updateMany({
      where: { usuarioId, stripeCustomerId: null },
      data: { stripeCustomerId },
    });
    const linha = await this.prisma.cliente.assinatura.findUnique({
      where: { usuarioId },
      select: { stripeCustomerId: true },
    });
    return linha?.stripeCustomerId ?? null;
  }

  async doCliente(stripeCustomerId: string): Promise<AssinaturaDoCliente | null> {
    const linha = await this.prisma.cliente.assinatura.findUnique({
      where: { stripeCustomerId },
      select: {
        usuarioId: true,
        plano: true,
        status: true,
        stripeSubscriptionId: true,
        inicio: true,
        pagoAte: true,
        pagamentoUnicoId: true,
        usuario: { select: { fusoHorario: true, status: true } },
      },
    });
    if (!linha) return null;
    const { usuario, ...resto } = linha;
    return { ...resto, fuso: usuario.fusoHorario, contaExcluida: usuario.status === 'excluido' };
  }

  /** T-166: a assinatura da pessoa, para aplicar o que a loja diz. */
  async paraLoja(usuarioId: string): Promise<AssinaturaParaLoja | null> {
    const linha = await this.prisma.cliente.assinatura.findUnique({
      where: { usuarioId },
      select: {
        usuarioId: true,
        plano: true,
        status: true,
        loja: true,
        lojaAssinaturaId: true,
        usuario: { select: { fusoHorario: true, status: true } },
      },
    });
    if (!linha) return null;
    const { usuario, ...resto } = linha;
    return { ...resto, fuso: usuario.fusoHorario, contaExcluida: usuario.status === 'excluido' };
  }

  /** T-166: dos ids que a RevenueCat mandou, os de quem tem assinatura no Mony. */
  async comAssinatura(usuarioIds: string[]): Promise<string[]> {
    if (usuarioIds.length === 0) return [];
    const linhas = await this.prisma.cliente.assinatura.findMany({
      where: { usuarioId: { in: usuarioIds } },
      select: { usuarioId: true },
    });
    return linhas.map((linha) => linha.usuarioId);
  }

  async marcarCancelamentoAgendado(
    usuarioId: string,
    cancelamentoAgendado: boolean,
  ): Promise<void> {
    await this.prisma.cliente.assinatura.update({
      where: { usuarioId },
      data: { cancelamentoAgendado },
    });
  }

  async atualizar(
    usuarioId: string,
    dados:
      DadosDaAssinaturaPaga | DadosDoEncerramento | DadosDoPagamentoPix | DadosDaAssinaturaNaLoja,
  ): Promise<void> {
    await this.prisma.cliente.assinatura.update({ where: { usuarioId }, data: dados });
  }

  /** T-105: o fim do anual pago com Pix da pessoa (`null`: não é Pix). */
  async pagoAte(usuarioId: string): Promise<Date | null> {
    const linha = await this.prisma.cliente.assinatura.findUnique({
      where: { usuarioId },
      select: { pagoAte: true },
    });
    return linha?.pagoAte ?? null;
  }

  /**
   * T-105: o anual pago com Pix que venceu volta ao gratuito; devolve quantos. `pago_ate` fica, para
   * o aviso do fim; a assinatura no cartão ou um Pix novo o trocam.
   */
  async encerrarPixVencidos(agora: Date): Promise<number> {
    const { count } = await this.prisma.cliente.assinatura.updateMany({
      where: { status: { not: 'cancelada' }, pagoAte: { lte: agora } },
      data: {
        plano: 'gratuito',
        status: 'cancelada',
        cancelamentoAgendado: false,
        canceladaEm: agora,
      },
    });
    return count;
  }

  /**
   * Registra o evento da Stripe uma vez só (`id_externo` único) e devolve a linha dele, nova ou a
   * que já existia: a Stripe manda o mesmo evento de novo quando não recebe o 200 a tempo.
   */
  async registrarEvento(evento: EventoGravado): Promise<EventoRegistrado> {
    await this.prisma.cliente.webhookEvento.createMany({
      data: [{ provedor: 'stripe', idExterno: evento.id, tipo: evento.tipo, payload: evento }],
      skipDuplicates: true,
    });
    const linha = await this.prisma.cliente.webhookEvento.findUniqueOrThrow({
      where: { provedor_idExterno: { provedor: 'stripe', idExterno: evento.id } },
      select: { id: true, payload: true, processadoEm: true },
    });
    return {
      id: linha.id,
      evento: linha.payload as EventoGravado,
      processadoEm: linha.processadoEm,
    };
  }

  /**
   * T-166: registra o evento da RevenueCat uma vez só (ela também manda de novo quando não recebe o
   * 200 a tempo) e devolve a linha, nova ou a que já existia.
   */
  async registrarEventoDaLoja(
    evento: EventoDaLoja,
  ): Promise<{ id: string; processadoEm: Date | null }> {
    await this.prisma.cliente.webhookEvento.createMany({
      data: [
        { provedor: 'revenuecat', idExterno: evento.id, tipo: evento.tipo, payload: { ...evento } },
      ],
      skipDuplicates: true,
    });
    return this.prisma.cliente.webhookEvento.findUniqueOrThrow({
      where: { provedor_idExterno: { provedor: 'revenuecat', idExterno: evento.id } },
      select: { id: true, processadoEm: true },
    });
  }

  async eventoDaLoja(
    id: string,
  ): Promise<{ id: string; evento: EventoDaLoja; processadoEm: Date | null } | null> {
    const linha = await this.prisma.cliente.webhookEvento.findFirst({
      where: { id, provedor: 'revenuecat' },
      select: { id: true, payload: true, processadoEm: true },
    });
    return linha
      ? {
          id: linha.id,
          evento: linha.payload as unknown as EventoDaLoja,
          processadoEm: linha.processadoEm,
        }
      : null;
  }

  async evento(id: string): Promise<EventoRegistrado | null> {
    const linha = await this.prisma.cliente.webhookEvento.findFirst({
      where: { id, provedor: 'stripe' },
      select: { id: true, payload: true, processadoEm: true },
    });
    return linha
      ? { id: linha.id, evento: linha.payload as EventoGravado, processadoEm: linha.processadoEm }
      : null;
  }

  async concluirEvento(id: string, agora: Date): Promise<void> {
    await this.prisma.cliente.webhookEvento.update({
      where: { id },
      data: { processadoEm: agora, erro: null },
    });
  }

  async falhaNoEvento(id: string, erro: string): Promise<void> {
    await this.prisma.cliente.webhookEvento.update({ where: { id }, data: { erro } });
  }
}

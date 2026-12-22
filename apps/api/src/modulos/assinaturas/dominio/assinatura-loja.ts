import type { Plano, PlanoPago, StatusAssinatura } from '@mony/shared/enums';
import { type LojaAssinatura, planoDoProdutoDaLoja } from '@mony/shared/planos';

import type { AssinaturaDaLoja } from '../../../integracoes/lojas/loja.provider';
import type { DadosDoEncerramento, TextoDoAviso } from './assinatura';

/** Situação de uma assinatura da loja agora (RN-128, RN-131). */
export type SituacaoNaLoja = 'ativa' | 'inadimplente' | 'encerrada';

/**
 * - reembolsada: acabou na hora;
 * - dentro do período pago: ativa, ou inadimplente se a renovação já falhou (a loja ainda tenta);
 * - fora do período, mas na carência que a loja dá depois da cobrança recusada: inadimplente;
 * - senão: encerrada.
 */
export function situacaoNaLoja(assinatura: AssinaturaDaLoja, agora: Date): SituacaoNaLoja {
  if (assinatura.reembolsadaEm !== null) return 'encerrada';
  if (assinatura.expiraEm > agora) {
    return assinatura.problemaDeCobrancaEm === null ? 'ativa' : 'inadimplente';
  }
  if (assinatura.carenciaAte !== null && assinatura.carenciaAte > agora) return 'inadimplente';
  return 'encerrada';
}

/** Qual assinatura da loja é: o produto e a data da primeira compra. */
export function idNaLoja(assinatura: AssinaturaDaLoja): string {
  return `${assinatura.produtoId}@${assinatura.primeiraCompra.toISOString()}`;
}

/**
 * A assinatura que decide o plano, entre as da pessoa: a que ainda vale e vai mais longe; sem
 * nenhuma valendo, a última que acabou (para o fim dela chegar ao Mony).
 */
export function assinaturaQueVale(
  assinaturas: AssinaturaDaLoja[],
  agora: Date,
): AssinaturaDaLoja | null {
  const maisLonge = (lista: AssinaturaDaLoja[]) =>
    lista.reduce<AssinaturaDaLoja | null>(
      (melhor, item) => (melhor === null || item.expiraEm > melhor.expiraEm ? item : melhor),
      null,
    );
  const valendo = assinaturas.filter((item) => situacaoNaLoja(item, agora) !== 'encerrada');
  return maisLonge(valendo.length > 0 ? valendo : assinaturas);
}

/** O que a mudança precisa saber da assinatura gravada. */
export interface AssinaturaGravadaParaLoja {
  plano: Plano;
  status: StatusAssinatura;
  loja: LojaAssinatura | null;
  lojaAssinaturaId: string | null;
}

/** As colunas de `assinaturas` que a assinatura da loja muda. */
export interface DadosDaAssinaturaNaLoja {
  plano: PlanoPago;
  status: 'ativa' | 'inadimplente';
  loja: LojaAssinatura;
  lojaProdutoId: string;
  lojaAssinaturaId: string;
  /** O preço é o da loja, que o Mony não guarda. */
  planoPrecoId: null;
  inicio: Date;
  proximaCobranca: Date;
  cancelamentoAgendado: boolean;
  canceladaEm: null;
  /** A assinatura da loja tira o fim do anual pago com Pix (T-105). */
  pagoAte: null;
  /** E solta a da Stripe: o fim dela, chegando depois, não derruba a da loja. */
  stripeSubscriptionId: null;
}

export type MudancaDaLoja =
  | { tipo: 'nenhuma' }
  | { tipo: 'paga'; situacao: 'ativa' | 'inadimplente'; dados: DadosDaAssinaturaNaLoja }
  | { tipo: 'encerrada'; dados: DadosDoEncerramento };

/**
 * O que as assinaturas da loja mudam na gravada (RN-128, RN-131), como a Stripe na T-102:
 * - valendo: o plano do produto vale na hora, e a cobrança recusada continua paga enquanto a loja
 *   tenta;
 * - encerrada: volta ao gratuito, mas só se for a assinatura da loja que está gravada (o fim de uma
 *   antiga não derruba a nova, nem um plano pago fora da loja) e se ainda não tinha acabado.
 */
export function mudancaDaLoja(
  gravada: AssinaturaGravadaParaLoja,
  assinaturas: AssinaturaDaLoja[],
  agora: Date,
): MudancaDaLoja {
  const escolhida = assinaturaQueVale(assinaturas, agora);
  if (escolhida === null) return { tipo: 'nenhuma' };
  const plano = planoDoProdutoDaLoja(escolhida.produtoId);
  if (plano === null) return { tipo: 'nenhuma' };
  const id = idNaLoja(escolhida);
  const situacao = situacaoNaLoja(escolhida, agora);
  if (situacao === 'encerrada') {
    if (
      gravada.loja === null ||
      gravada.lojaAssinaturaId !== id ||
      gravada.status === 'cancelada'
    ) {
      return { tipo: 'nenhuma' };
    }
    return {
      tipo: 'encerrada',
      dados: {
        plano: 'gratuito',
        status: 'cancelada',
        cancelamentoAgendado: false,
        canceladaEm: escolhida.reembolsadaEm ?? escolhida.carenciaAte ?? escolhida.expiraEm,
      },
    };
  }
  return {
    tipo: 'paga',
    situacao,
    dados: {
      plano,
      status: situacao,
      loja: escolhida.loja,
      lojaProdutoId: escolhida.produtoId,
      lojaAssinaturaId: id,
      planoPrecoId: null,
      inicio: escolhida.primeiraCompra,
      proximaCobranca: escolhida.expiraEm,
      cancelamentoAgendado: escolhida.cancelamentoEm !== null,
      canceladaEm: null,
      pagoAte: null,
      stripeSubscriptionId: null,
    },
  };
}

const ONDE_GERENCIAR: Record<LojaAssinatura, string> = {
  app_store: 'nos Ajustes do iPhone, em Assinaturas',
  play_store: 'no Google Play, em Pagamentos e assinaturas',
};

/** RN-131 na loja: a renovação falhou; a forma de pagamento se troca na própria loja. */
export function avisoDeCobrancaRecusadaNaLoja(loja: LojaAssinatura): TextoDoAviso {
  return {
    titulo: 'Pagamento da assinatura recusado',
    corpo: `Não conseguimos renovar a sua assinatura. Para continuar no plano pago, atualize a forma de pagamento ${ONDE_GERENCIAR[loja]}.`,
  };
}

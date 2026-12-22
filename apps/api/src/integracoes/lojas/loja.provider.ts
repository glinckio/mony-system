import type { LojaAssinatura } from '@mony/shared/planos';

/**
 * Uma assinatura do Mony numa loja, como a RevenueCat guarda (doc 10, "Lojas", T-166). Só datas e
 * fatos: o que vale agora é o domínio que decide (`situacaoNaLoja`), com o relógio do Mony.
 */
export interface AssinaturaDaLoja {
  loja: LojaAssinatura;
  /** O produto (`monitorizze_mensal`; no Google, com o plano base: `monitorizze_anual:anual`). */
  produtoId: string;
  /** A primeira compra desta assinatura; junto com o produto, diz qual assinatura é. */
  primeiraCompra: Date;
  /** Até quando o período pago vale (a próxima renovação, ou o fim). */
  expiraEm: Date;
  /** A loja percebeu que a pessoa desligou a renovação. */
  cancelamentoEm: Date | null;
  /** A cobrança da renovação falhou (RN-131). */
  problemaDeCobrancaEm: Date | null;
  /** Com a cobrança falhando, a loja ainda libera até aqui (período de carência). */
  carenciaAte: Date | null;
  /** A loja devolveu o dinheiro: acabou na hora. */
  reembolsadaEm: Date | null;
}

/** A loja recusou a chamada ou não respondeu. */
export class ErroLoja extends Error {}

/**
 * As assinaturas compradas nas lojas, pela RevenueCat (T-166). O app compra pela janela da loja; o
 * servidor só lê o que a RevenueCat sabe e recebe o aviso de que algo mudou (webhook).
 */
export abstract class LojaProvider {
  /**
   * As assinaturas do Mony (só os produtos de `PRODUTOS_LOJA`, só App Store e Google Play) da
   * pessoa, pelo id do usuário, que o app usa como id na RevenueCat. Lista vazia: nunca assinou.
   */
  abstract assinaturas(usuarioId: string): Promise<AssinaturaDaLoja[]>;

  /** O `Authorization` do webhook é o segredo combinado com a RevenueCat. */
  abstract webhookAutorizado(cabecalho: string | undefined): boolean;
}

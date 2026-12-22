/**
 * Planos (RN-120 a RN-127): o uso das cotas do plano gratuito (`GET /assinatura/uso`) e os detalhes
 * do erro `LIMITE_PLANO_ATINGIDO`.
 */
import { z } from 'zod';

import { ESQUEMAS_APP } from './alertas.js';
import { PLANOS, PLANOS_PAGOS, RECURSOS_PLANO, STATUS_ASSINATURA } from './enums.js';

/**
 * Como o limite conta (RN-120): uso por dia ou por mês no fuso do usuário (lançamento, mensagem e
 * leitura da Mony), ou itens que existem (cartão, lista de compras, lembrete ativo).
 */
export const PERIODOS_LIMITE = ['dia', 'mes', 'quantidade'] as const;
export type PeriodoLimite = (typeof PERIODOS_LIMITE)[number];

/** Um limite do gratuito e quanto já foi usado. */
export const esquemaLimiteUso = z.object({
  recurso: z.enum(RECURSOS_PLANO),
  periodo: z.enum(PERIODOS_LIMITE),
  uso: z.number().int().min(0),
  limite: z.number().int().min(0),
  /** Quando o uso volta a zero (meia-noite no fuso do usuário); `null` nos de quantidade. */
  renovaEm: z.string().nullable(),
});

/**
 * `GET /assinatura/uso`. `plano` é o que vale agora: o teste que já acabou conta como gratuito
 * mesmo antes da rotina diária encerrá-lo (RN-126). Só o gratuito tem `limitado` e `limites`; nele,
 * os relatórios mostram só o mês atual.
 */
export const esquemaUsoPlano = z.object({
  plano: z.enum(PLANOS),
  limitado: z.boolean(),
  /** Fim do teste de 3 dias, no plano `teste`. */
  testeFim: z.string().nullable(),
  limites: z.array(esquemaLimiteUso),
});

/** `detalhes` do erro `LIMITE_PLANO_ATINGIDO` (doc 05). */
export const esquemaDetalhesLimite = z.object({
  recurso: z.enum(RECURSOS_PLANO),
  periodo: z.enum(PERIODOS_LIMITE),
  limite: z.number().int(),
  renovaEm: z.string().nullable(),
});

/** Um plano pago à venda (`GET /planos`): o preço vigente (RN-129), em centavos. */
export const esquemaPlanoAVenda = z.object({
  plano: z.enum(PLANOS_PAGOS),
  valorCentavos: z.number().int().positive(),
});

/** `GET /planos`. Sem preço configurado, a lista vem vazia e o app não oferece a compra. */
export const esquemaPlanosAVenda = z.object({ planos: z.array(esquemaPlanoAVenda) });

/**
 * Onde a assinatura paga foi comprada (T-166): na Stripe (antes da T-166, ou pela web) ou na loja do
 * aparelho, pela RevenueCat. Quem compra na loja cancela e troca de plano na loja.
 */
export const ORIGENS_ASSINATURA = ['stripe', 'app_store', 'play_store'] as const;
export type OrigemAssinatura = (typeof ORIGENS_ASSINATURA)[number];

/** As lojas: a origem das assinaturas compradas no app (T-166). */
export const LOJAS_ASSINATURA = ['app_store', 'play_store'] as const;
export type LojaAssinatura = (typeof LOJAS_ASSINATURA)[number];

/**
 * Os ids das assinaturas nas lojas (T-166), iguais no App Store Connect e no Play Console. No Google,
 * a RevenueCat junta o id do plano base (`monitorizze_mensal:mensal`); vale o que vem antes dos `:`.
 */
export const PRODUTOS_LOJA = {
  mensal: 'monitorizze_mensal',
  anual: 'monitorizze_anual',
} as const satisfies Record<(typeof PLANOS_PAGOS)[number], string>;

/** O plano pago de um produto da loja; `null` para um produto que não é do Mony. */
export function planoDoProdutoDaLoja(produtoId: string): (typeof PLANOS_PAGOS)[number] | null {
  const id = produtoId.split(':')[0];
  for (const plano of PLANOS_PAGOS) {
    if (PRODUTOS_LOJA[plano] === id) return plano;
  }
  return null;
}

/**
 * `GET /assinatura` (T-102). `plano` é o que vale agora, como em `/assinatura/uso`. `status` é o da
 * assinatura paga (`inadimplente`: a cobrança falhou e a loja ou a Stripe ainda tenta, RN-131);
 * `null` sem assinatura paga. `gerenciavel`: há onde gerenciar (o portal da Stripe ou a loja).
 */
export const esquemaSituacaoAssinatura = z.object({
  plano: z.enum(PLANOS),
  status: z.enum(STATUS_ASSINATURA).nullable(),
  valorCentavos: z.number().int().nullable(),
  proximaCobranca: z.string().nullable(),
  cancelamentoAgendado: z.boolean(),
  testeFim: z.string().nullable(),
  gerenciavel: z.boolean(),
  /**
   * T-105: o anual pago com Pix (pagamento único) vale até aqui e não renova sozinho; `null` na
   * assinatura no cartão. Com ele, `proximaCobranca` é `null`.
   */
  pagoAte: z.string().nullable(),
  /** T-166: onde a assinatura paga foi comprada; `null` sem assinatura paga. */
  origem: z.enum(ORIGENS_ASSINATURA).nullable(),
});

/**
 * Como pagar o plano (T-105): `cartao` é a assinatura que renova sozinha; `pix` é um pagamento
 * único que libera 12 meses, só no anual (a Stripe não aceita Pix em assinatura recorrente).
 */
export const FORMAS_PAGAMENTO_PLANO = ['cartao', 'pix'] as const;
export type FormaPagamentoPlano = (typeof FORMAS_PAGAMENTO_PLANO)[number];

/** Quantos meses o pagamento único com Pix libera. */
export const MESES_PAGAMENTO_PIX = 12;
/** Quantos dias antes do fim do anual pago com Pix o app avisa. */
export const DIAS_AVISO_FIM_PIX = 7;

/** `POST /assinatura/checkout`. Sem `forma`, o cartão. */
export const esquemaPedidoCheckout = z
  .object({
    plano: z.enum(PLANOS_PAGOS),
    forma: z.enum(FORMAS_PAGAMENTO_PLANO).default('cartao'),
    /** O esquema do app que pede (T-085m): a volta da Stripe abre `<esquema>://planos`. */
    esquema: z.enum(ESQUEMAS_APP).optional(),
  })
  .refine(({ plano, forma }) => forma === 'cartao' || plano === 'anual', {
    error: 'O Pix vale só no plano anual.',
    path: ['forma'],
  });

/** A página da Stripe que o app abre (checkout ou portal). */
export const esquemaLinkCobranca = z.object({ url: z.url() });

/**
 * Onde a Stripe devolve a pessoa (`GET /assinatura/retorno?resultado=…`): a API redireciona para
 * `mony://planos?checkout=<resultado>`, que fecha o navegador do app.
 */
export const RESULTADOS_RETORNO_COBRANCA = ['sucesso', 'cancelado', 'portal'] as const;
export type ResultadoRetornoCobranca = (typeof RESULTADOS_RETORNO_COBRANCA)[number];

export type PlanoAVenda = z.infer<typeof esquemaPlanoAVenda>;
export type PlanosAVenda = z.infer<typeof esquemaPlanosAVenda>;
export type SituacaoAssinaturaPaga = z.infer<typeof esquemaSituacaoAssinatura>;
export type PedidoCheckout = z.infer<typeof esquemaPedidoCheckout>;

/** `POST /assinatura/portal`: o esquema do app, para a volta (T-085m). */
export const esquemaPedidoPortal = z.object({ esquema: z.enum(ESQUEMAS_APP).optional() });
export type PedidoPortal = z.infer<typeof esquemaPedidoPortal>;
export type LinkCobranca = z.infer<typeof esquemaLinkCobranca>;
export type LimiteUso = z.infer<typeof esquemaLimiteUso>;
export type UsoPlano = z.infer<typeof esquemaUsoPlano>;
export type DetalhesLimite = z.infer<typeof esquemaDetalhesLimite>;

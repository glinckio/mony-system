import { createHash, timingSafeEqual } from 'node:crypto';

import { LOJAS_ASSINATURA, type LojaAssinatura, planoDoProdutoDaLoja } from '@mony/shared/planos';
import { z } from 'zod';

import { type AssinaturaDaLoja, ErroLoja, LojaProvider } from './loja.provider';

const URL_API = 'https://api.revenuecat.com/v1';
/** Quanto espera a RevenueCat antes de desistir (o webhook tenta de novo). */
const ESPERA_MS = 10_000;

const data = z.iso.datetime({ offset: true });
const dataOpcional = data.nullish().transform((valor) => valor ?? null);

/** O que o Mony lê de `GET /v1/subscribers/{id}` (o resto é ignorado). */
const esquemaAssinante = z.object({
  subscriber: z.object({
    subscriptions: z
      .record(
        z.string(),
        z.object({
          store: z.string(),
          original_purchase_date: data.nullish(),
          purchase_date: data,
          expires_date: data.nullish(),
          unsubscribe_detected_at: dataOpcional,
          billing_issues_detected_at: dataOpcional,
          grace_period_expires_date: dataOpcional,
          refunded_at: dataOpcional,
        }),
      )
      .default({}),
  }),
});

const ehLoja = (valor: string): valor is LojaAssinatura =>
  (LOJAS_ASSINATURA as readonly string[]).includes(valor);

const dataOuNull = (valor: string | null) => (valor === null ? null : new Date(valor));

/** As assinaturas do Mony na resposta da RevenueCat, já traduzidas. */
export function assinaturasDaResposta(corpo: unknown): AssinaturaDaLoja[] {
  const lido = esquemaAssinante.safeParse(corpo);
  if (!lido.success) throw new ErroLoja('Resposta da RevenueCat fora do formato esperado');
  const resultado: AssinaturaDaLoja[] = [];
  for (const [produtoId, item] of Object.entries(lido.data.subscriber.subscriptions)) {
    // Compra vitalícia não existe no Mony: sem `expires_date`, não é assinatura.
    if (!ehLoja(item.store) || planoDoProdutoDaLoja(produtoId) === null || !item.expires_date) {
      continue;
    }
    resultado.push({
      loja: item.store,
      produtoId,
      primeiraCompra: new Date(item.original_purchase_date ?? item.purchase_date),
      expiraEm: new Date(item.expires_date),
      cancelamentoEm: dataOuNull(item.unsubscribe_detected_at),
      problemaDeCobrancaEm: dataOuNull(item.billing_issues_detected_at),
      carenciaAte: dataOuNull(item.grace_period_expires_date),
      reembolsadaEm: dataOuNull(item.refunded_at),
    });
  }
  return resultado;
}

/** Compara sem vazar pelo tempo quantos caracteres bateram. */
function iguais(a: string, b: string): boolean {
  const resumo = (texto: string) => createHash('sha256').update(texto).digest();
  return timingSafeEqual(resumo(a), resumo(b));
}

/** A RevenueCat de verdade (`LOJA_PROVEDOR=revenuecat`), pela API REST v1. */
export class LojaRevenuecat extends LojaProvider {
  constructor(
    private readonly chaveApi: string,
    private readonly segredoWebhook: string,
  ) {
    super();
  }

  async assinaturas(usuarioId: string): Promise<AssinaturaDaLoja[]> {
    let resposta: Response;
    try {
      resposta = await fetch(`${URL_API}/subscribers/${encodeURIComponent(usuarioId)}`, {
        headers: { Authorization: `Bearer ${this.chaveApi}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(ESPERA_MS),
      });
    } catch (erro) {
      throw new ErroLoja(
        `RevenueCat sem resposta: ${erro instanceof Error ? erro.message : String(erro)}`,
      );
    }
    if (!resposta.ok) throw new ErroLoja(`RevenueCat respondeu ${String(resposta.status)}`);
    return assinaturasDaResposta(await resposta.json());
  }

  webhookAutorizado(cabecalho: string | undefined): boolean {
    if (cabecalho === undefined) return false;
    // O painel da RevenueCat manda o valor como foi escrito; aceita com ou sem o "Bearer ".
    const valor = cabecalho.startsWith('Bearer ') ? cabecalho.slice('Bearer '.length) : cabecalho;
    return iguais(valor, this.segredoWebhook);
  }
}

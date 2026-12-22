/**
 * Assinaturas compradas nas lojas (T-166): a leitura da resposta da RevenueCat, o segredo do webhook
 * e o que cada situação da loja muda na assinatura gravada (RN-128, RN-131).
 */
import { describe, expect, it } from 'vitest';

import { assinaturasDaResposta, LojaRevenuecat } from '../src/integracoes/lojas/loja-revenuecat';
import type { AssinaturaDaLoja } from '../src/integracoes/lojas/loja.provider';
import {
  assinaturaQueVale,
  avisoDeCobrancaRecusadaNaLoja,
  idNaLoja,
  mudancaDaLoja,
  situacaoNaLoja,
} from '../src/modulos/assinaturas/dominio/assinatura-loja';

const AGORA = new Date('2026-12-22T15:00:00Z');

function naLoja(dados: Partial<AssinaturaDaLoja> = {}): AssinaturaDaLoja {
  return {
    loja: 'app_store',
    produtoId: 'monitorizze_mensal',
    primeiraCompra: new Date('2026-12-01T12:00:00Z'),
    expiraEm: new Date('2027-01-01T12:00:00Z'),
    cancelamentoEm: null,
    problemaDeCobrancaEm: null,
    carenciaAte: null,
    reembolsadaEm: null,
    ...dados,
  };
}

const gratuita = {
  plano: 'gratuito',
  status: 'ativa',
  loja: null,
  lojaAssinaturaId: null,
} as const;

describe('resposta da RevenueCat (T-166)', () => {
  it('lê só as assinaturas do Mony na App Store e no Google Play', () => {
    const lidas = assinaturasDaResposta({
      request_date: '2026-12-22T15:00:00Z',
      subscriber: {
        original_app_user_id: 'x',
        subscriptions: {
          monitorizze_mensal: {
            store: 'app_store',
            original_purchase_date: '2026-12-01T12:00:00Z',
            purchase_date: '2026-12-01T12:00:00Z',
            expires_date: '2027-01-01T12:00:00Z',
            unsubscribe_detected_at: '2026-12-10T12:00:00Z',
            billing_issues_detected_at: null,
            grace_period_expires_date: null,
            refunded_at: null,
            is_sandbox: true,
          },
          'monitorizze_anual:anual': {
            store: 'play_store',
            purchase_date: '2026-11-01T12:00:00Z',
            expires_date: '2027-11-01T12:00:00Z',
          },
          monitorizze_mensal_web: {
            store: 'app_store',
            purchase_date: '2026-11-01T12:00:00Z',
            expires_date: '2027-11-01T12:00:00Z',
          },
          monitorizze_anual: {
            store: 'stripe',
            purchase_date: '2026-11-01T12:00:00Z',
            expires_date: '2027-11-01T12:00:00Z',
          },
        },
      },
    });
    expect(lidas).toEqual([
      naLoja({ cancelamentoEm: new Date('2026-12-10T12:00:00Z') }),
      naLoja({
        loja: 'play_store',
        produtoId: 'monitorizze_anual:anual',
        primeiraCompra: new Date('2026-11-01T12:00:00Z'),
        expiraEm: new Date('2027-11-01T12:00:00Z'),
      }),
    ]);
  });

  it('quem nunca assinou volta sem assinaturas; resposta estranha é erro', () => {
    expect(assinaturasDaResposta({ subscriber: { subscriptions: {} } })).toEqual([]);
    expect(assinaturasDaResposta({ subscriber: {} })).toEqual([]);
    expect(() => assinaturasDaResposta({ erro: 'x' })).toThrow();
  });

  it('o webhook só passa com o segredo combinado, com ou sem "Bearer "', () => {
    const loja = new LojaRevenuecat('sk_teste', 'segredo-do-webhook-123');
    expect(loja.webhookAutorizado('segredo-do-webhook-123')).toBe(true);
    expect(loja.webhookAutorizado('Bearer segredo-do-webhook-123')).toBe(true);
    expect(loja.webhookAutorizado('segredo-errado')).toBe(false);
    expect(loja.webhookAutorizado(undefined)).toBe(false);
  });
});

describe('situação na loja (T-166)', () => {
  it('RN-128 dentro do período, a assinatura vale', () => {
    expect(situacaoNaLoja(naLoja(), AGORA)).toBe('ativa');
  });

  it('RN-131 com a renovação recusada, continua paga enquanto a loja tenta (carência)', () => {
    expect(
      situacaoNaLoja(naLoja({ problemaDeCobrancaEm: new Date('2026-12-20T12:00:00Z') }), AGORA),
    ).toBe('inadimplente');
    const venceu = naLoja({
      expiraEm: new Date('2026-12-20T12:00:00Z'),
      problemaDeCobrancaEm: new Date('2026-12-20T12:00:00Z'),
      carenciaAte: new Date('2026-12-26T12:00:00Z'),
    });
    expect(situacaoNaLoja(venceu, AGORA)).toBe('inadimplente');
    expect(situacaoNaLoja(venceu, new Date('2026-12-27T00:00:00Z'))).toBe('encerrada');
  });

  it('vencida ou reembolsada, acabou', () => {
    expect(situacaoNaLoja(naLoja({ expiraEm: new Date('2026-12-20T12:00:00Z') }), AGORA)).toBe(
      'encerrada',
    );
    expect(situacaoNaLoja(naLoja({ reembolsadaEm: new Date('2026-12-21T12:00:00Z') }), AGORA)).toBe(
      'encerrada',
    );
  });

  it('vale a que ainda está valendo; sem nenhuma, a última que acabou', () => {
    const antiga = naLoja({ expiraEm: new Date('2026-12-20T12:00:00Z') });
    const nova = naLoja({
      produtoId: 'monitorizze_anual',
      expiraEm: new Date('2027-12-01T12:00:00Z'),
    });
    expect(assinaturaQueVale([antiga, nova], AGORA)).toBe(nova);
    const maisAntiga = naLoja({ expiraEm: new Date('2026-11-20T12:00:00Z') });
    expect(assinaturaQueVale([maisAntiga, antiga], AGORA)).toBe(antiga);
    expect(assinaturaQueVale([], AGORA)).toBeNull();
  });
});

describe('mudança da assinatura pela loja (T-166)', () => {
  it('RN-128 a compra na loja libera o plano do produto na hora', () => {
    expect(
      mudancaDaLoja(
        gratuita,
        [naLoja({ produtoId: 'monitorizze_anual:anual', loja: 'play_store' })],
        AGORA,
      ),
    ).toEqual({
      tipo: 'paga',
      situacao: 'ativa',
      dados: {
        plano: 'anual',
        status: 'ativa',
        loja: 'play_store',
        lojaProdutoId: 'monitorizze_anual:anual',
        lojaAssinaturaId: 'monitorizze_anual:anual@2026-12-01T12:00:00.000Z',
        planoPrecoId: null,
        inicio: new Date('2026-12-01T12:00:00Z'),
        proximaCobranca: new Date('2027-01-01T12:00:00Z'),
        cancelamentoAgendado: false,
        canceladaEm: null,
        pagoAte: null,
        stripeSubscriptionId: null,
      },
    });
  });

  it('a renovação desligada na loja aparece como cancelamento agendado', () => {
    const mudanca = mudancaDaLoja(
      gratuita,
      [naLoja({ cancelamentoEm: new Date('2026-12-10T12:00:00Z') })],
      AGORA,
    );
    expect(mudanca).toMatchObject({ tipo: 'paga', dados: { cancelamentoAgendado: true } });
  });

  it('RN-131 o fim da assinatura gravada volta ao gratuito', () => {
    const acabou = naLoja({ expiraEm: new Date('2026-12-20T12:00:00Z') });
    const gravada = {
      plano: 'mensal',
      status: 'ativa',
      loja: 'app_store',
      lojaAssinaturaId: idNaLoja(acabou),
    } as const;
    expect(mudancaDaLoja(gravada, [acabou], AGORA)).toEqual({
      tipo: 'encerrada',
      dados: {
        plano: 'gratuito',
        status: 'cancelada',
        cancelamentoAgendado: false,
        canceladaEm: new Date('2026-12-20T12:00:00Z'),
      },
    });
  });

  it('o fim de uma assinatura antiga não derruba a nova, nem um plano pago fora da loja', () => {
    const antiga = naLoja({
      primeiraCompra: new Date('2026-06-01T12:00:00Z'),
      expiraEm: new Date('2026-12-20T12:00:00Z'),
    });
    const naNova = {
      plano: 'anual',
      status: 'ativa',
      loja: 'app_store',
      lojaAssinaturaId: 'monitorizze_anual@2026-12-21T12:00:00.000Z',
    } as const;
    expect(mudancaDaLoja(naNova, [antiga], AGORA)).toEqual({ tipo: 'nenhuma' });
    const naStripe = {
      plano: 'mensal',
      status: 'ativa',
      loja: null,
      lojaAssinaturaId: null,
    } as const;
    expect(mudancaDaLoja(naStripe, [antiga], AGORA)).toEqual({ tipo: 'nenhuma' });
    expect(mudancaDaLoja(gratuita, [], AGORA)).toEqual({ tipo: 'nenhuma' });
  });

  it('RN-131 o aviso de cobrança recusada diz onde trocar a forma de pagamento', () => {
    expect(avisoDeCobrancaRecusadaNaLoja('app_store').corpo).toContain('Ajustes do iPhone');
    expect(avisoDeCobrancaRecusadaNaLoja('play_store').corpo).toContain('Google Play');
  });
});

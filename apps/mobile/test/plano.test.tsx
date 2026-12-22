import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SituacaoAssinaturaPaga, UsoPlano } from '@mony/shared/planos';
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import * as WebBrowser from 'expo-web-browser';

import { rotaDoLink } from '@/lib/links-internos';
import * as loja from '@/lib/loja';
import type { PacoteDaLoja } from '@/lib/loja';
import { relogio } from '@/lib/relogio';
import { useSessao } from '@/stores/sessao';

// A dica da primeira conversa (T-046) busca o onboarding; aqui o assunto é o [Ver planos].
jest.mock('@/features/onboarding/components/dica', () => ({ Dica: () => null }));
// O navegador do app (portal da Stripe e documentos): cada teste diz como ele fecha.
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: jest.fn(),
  openBrowserAsync: jest.fn(() => Promise.resolve({ type: 'cancel' })),
  WebBrowserResultType: { CANCEL: 'cancel' },
}));
// A loja do aparelho (T-166): cada teste diz o que ela vende e como a compra termina.
jest.mock('@/lib/loja', () => ({
  lojaDisponivel: jest.fn(() => true),
  entrarNaLoja: jest.fn(() => Promise.resolve()),
  sairDaLoja: jest.fn(() => Promise.resolve()),
  pacotesDaLoja: jest.fn(),
  comprarNaLoja: jest.fn(),
  restaurarNaLoja: jest.fn(() => Promise.resolve()),
  gerenciarNaLoja: jest.fn(() => Promise.resolve()),
}));

const ROTAS = path.resolve(__dirname, '../app');
const ESPERA = { timeout: 10_000 };
const TEMPO_LIMITE_MS = 60_000;

const GRATUITO: UsoPlano = {
  plano: 'gratuito',
  limitado: true,
  testeFim: null,
  limites: [
    {
      recurso: 'lancamento',
      periodo: 'dia',
      uso: 3,
      limite: 3,
      renovaEm: '2026-10-16T03:00:00.000Z',
    },
    {
      recurso: 'lancamento',
      periodo: 'mes',
      uso: 9,
      limite: 30,
      renovaEm: '2026-11-01T03:00:00.000Z',
    },
    {
      recurso: 'mensagem_mony',
      periodo: 'dia',
      uso: 2,
      limite: 10,
      renovaEm: '2026-10-16T03:00:00.000Z',
    },
    {
      recurso: 'leitura_documento',
      periodo: 'mes',
      uso: 3,
      limite: 3,
      renovaEm: '2026-11-01T03:00:00.000Z',
    },
    { recurso: 'cartao', periodo: 'quantidade', uso: 1, limite: 1, renovaEm: null },
  ],
};

const TESTE: UsoPlano = {
  plano: 'teste',
  limitado: false,
  testeFim: '2026-10-18T15:00:00.000Z',
  limites: [],
};

/** O chat abre com o aviso do limite e o [Ver planos] (RN-123). */
const CONVERSA = {
  itens: [
    {
      id: '0199a000-0000-7000-8000-0000000000c2',
      autor: 'mony',
      tipo: 'texto',
      conteudo:
        'Você chegou ao limite de 3 lançamentos por dia do plano gratuito. Amanhã libera de novo.',
      componentes: [
        {
          tipo: 'botoes',
          opcoes: [
            {
              id: 'ver-planos',
              rotulo: 'Ver planos',
              acao: { tipo: 'abrir', link: 'mony://planos' },
            },
          ],
        },
      ],
      criadoEm: '2026-10-15T15:00:00.000Z',
    },
  ],
  proximoCursor: null,
  sugestoes: [],
};

/** O que a loja vende (T-166), com o preço formatado por ela. */
const PACOTES: PacoteDaLoja[] = [
  { plano: 'anual', preco: 'R$ 199,90', precoPorMes: 'R$ 16,66', pacote: {} as never },
  { plano: 'mensal', preco: 'R$ 19,90', precoPorMes: null, pacote: {} as never },
];

const ANUAL: UsoPlano = { plano: 'anual', limitado: false, testeFim: null, limites: [] };

const SITUACAO_ANUAL: SituacaoAssinaturaPaga = {
  plano: 'anual',
  status: 'ativa',
  valorCentavos: 19900,
  proximaCobranca: '2027-10-15T19:42:05.000Z',
  cancelamentoAgendado: false,
  testeFim: null,
  gerenciavel: true,
  pagoAte: null,
  origem: 'stripe',
};

/** T-166: o anual assinado pela App Store (o preço é o da loja, que o servidor não guarda). */
const SITUACAO_APP_STORE: SituacaoAssinaturaPaga = {
  ...SITUACAO_ANUAL,
  valorCentavos: null,
  origem: 'app_store',
};

const SITUACAO_TESTE: SituacaoAssinaturaPaga = {
  plano: 'teste',
  status: 'ativa',
  valorCentavos: null,
  proximaCobranca: null,
  cancelamentoAgendado: false,
  testeFim: TESTE.testeFim,
  gerenciavel: false,
  pagoAte: null,
  origem: null,
};

/** T-105: o anual pago com Pix, sem renovação automática. */
const SITUACAO_PIX: SituacaoAssinaturaPaga = {
  ...SITUACAO_ANUAL,
  proximaCobranca: null,
  pagoAte: '2027-10-15T15:00:00.000Z',
};

/** O que a API responde agora; o teste troca no meio (ex.: o webhook liberou o plano). */
interface EstadoApi {
  uso: UsoPlano;
  situacao: SituacaoAssinaturaPaga;
}

function api(uso: UsoPlano, estado: EstadoApi = { uso, situacao: SITUACAO_TESTE }) {
  const pedidos: string[] = [];
  globalThis.fetch = jest.fn<typeof fetch>((url, opcoes) => {
    const endereco = new URL(
      typeof url === 'string' ? url : url instanceof URL ? url.href : url.url,
    );
    const chave = `${opcoes?.method ?? 'GET'} ${endereco.pathname}`;
    pedidos.push(chave);
    const json = (corpo: unknown) =>
      Promise.resolve(new Response(JSON.stringify(corpo), { status: 200 }));
    if (chave === 'GET /v1/assinatura/uso') return json(estado.uso);
    if (chave === 'GET /v1/assinatura') return json(estado.situacao);
    if (chave === 'POST /v1/assinatura/sincronizar') return json(estado.situacao);
    if (chave === 'POST /v1/assinatura/portal') {
      return json({ url: 'https://billing.stripe.com/p/session/test_1' });
    }
    if (chave === 'GET /v1/mony/conversa') return json(CONVERSA);
    if (chave === 'GET /v1/me') {
      return json({
        id: 'u1',
        nome: 'Ana',
        email: 'ana@exemplo.com',
        telefone: null,
        fusoHorario: 'America/Sao_Paulo',
        onboardingConcluido: true,
      });
    }
    return Promise.resolve(
      new Response(
        JSON.stringify({
          erro: { codigo: 'NAO_ENCONTRADO', mensagem: 'Não encontrado.', detalhes: null },
        }),
        { status: 404 },
      ),
    );
  });
  return pedidos;
}

describe('seu plano e o [Ver planos] (T-100)', () => {
  const fetchOriginal = globalThis.fetch;

  beforeEach(() => {
    jest.mocked(loja.lojaDisponivel).mockReturnValue(true);
    jest.mocked(loja.pacotesDaLoja).mockResolvedValue(PACOTES);
    jest.mocked(loja.comprarNaLoja).mockResolvedValue('cancelado');
    jest.spyOn(relogio, 'agora').mockReturnValue(new Date('2026-10-15T15:00:00.000Z'));
    useSessao.getState().encerrar();
    useSessao.getState().iniciar({ id: 'u1', nome: 'Ana', onboardingConcluido: true }, 'acesso');
  });

  afterEach(() => {
    globalThis.fetch = fetchOriginal;
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('RN-123 o link dos planos abre a tela de planos (T-103)', () => {
    expect(rotaDoLink('mony://planos')).toBe('/planos');
  });

  it(
    'RN-120 no gratuito: o uso de cada limite, o que acabou e quando volta',
    async () => {
      api(GRATUITO);
      renderRouter(ROTAS, { initialUrl: '/mais/plano' });

      expect(await screen.findByText('Plano gratuito', {}, ESPERA)).toBeOnTheScreen();
      const limites = screen.getAllByTestId('limite-plano');
      expect(limites).toHaveLength(5);
      expect(limites[0]).toHaveTextContent(
        /Lançamentos hoje3 de 3.*Acabou por hoje\. Amanhã libera de novo\./,
      );
      expect(limites[1]).toHaveTextContent('Lançamentos no mês9 de 30');
      expect(limites[2]).toHaveTextContent('Mensagens para a Mony hoje2 de 10');
      expect(limites[3]).toHaveTextContent(
        /de foto, PDF ou cupom no mês3 de 3.*No dia 1º libera de novo/,
      );
      expect(limites[4]).toHaveTextContent(/Cartões1 de 1.*Para ter mais, conheça os planos\./);
      expect(screen.getByText('Os relatórios mostram só o mês atual.')).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Ver planos' })).toBeOnTheScreen();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'no teste, tudo liberado até o fim dele, no fuso do usuário',
    async () => {
      api(TESTE);
      renderRouter(ROTAS, { initialUrl: '/mais/plano' });
      expect(await screen.findByText('Teste grátis', {}, ESPERA)).toBeOnTheScreen();
      expect(screen.getByText('Tudo liberado até 18/out, 12:00.')).toBeOnTheScreen();
      expect(screen.queryByTestId('limite-plano')).toBeNull();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'o Perfil abre o seu plano',
    async () => {
      api(GRATUITO);
      const app = renderRouter(ROTAS, { initialUrl: '/mais/perfil' });
      fireEvent.press(await screen.findByRole('button', { name: 'Seu plano' }, ESPERA));
      await waitFor(() => {
        expect(app.getPathname()).toBe('/mais/plano');
      }, ESPERA);
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-101 no teste, o selo "Teste grátis" na linha do plano do Perfil',
    async () => {
      api(TESTE);
      renderRouter(ROTAS, { initialUrl: '/mais/perfil' });
      expect(await screen.findByText('Teste grátis', {}, ESPERA)).toBeOnTheScreen();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'RN-123 o [Ver planos] da Mony abre a tela de planos, sem ir a /mony/acoes',
    async () => {
      const pedidos = api(GRATUITO);
      const app = renderRouter(ROTAS, { initialUrl: '/mony' });
      fireEvent.press(await screen.findByRole('button', { name: 'Ver planos' }, ESPERA));
      await waitFor(() => {
        expect(app.getPathname()).toBe('/planos');
      }, ESPERA);
      expect(
        await screen.findByText('Continue com a Mony cuidando do seu dinheiro', {}, ESPERA),
      ).toBeOnTheScreen();
      expect(pedidos.some((pedido) => pedido.includes('/mony/acoes'))).toBe(false);
    },
    TEMPO_LIMITE_MS,
  );
  it(
    'T-166 os planos com os preços da loja, o anual escolhido e quanto falta do teste',
    async () => {
      api(TESTE);
      renderRouter(ROTAS, { initialUrl: '/planos' });
      const anual = await screen.findByRole('radio', { name: 'Anual, R$ 199,90/ano' }, ESPERA);
      expect(anual).toBeChecked();
      expect(screen.getByRole('radio', { name: 'Mensal, R$ 19,90/mês' })).not.toBeChecked();
      expect(screen.getByText('equivale a R$ 16,66 por mês')).toBeOnTheScreen();
      expect(screen.getByText('Seu teste termina em 3 dias')).toBeOnTheScreen();
      expect(screen.getByText('Lançamentos ilimitados com a Mony')).toBeOnTheScreen();
      // O Open Finance saiu do lançamento (T-158).
      expect(screen.queryByText('Bancos conectados via Open Finance')).toBeNull();
      expect(screen.getByText('Renovação automática · cancele quando quiser')).toBeOnTheScreen();
      // O que a Apple pede na tela de compra: quem cobra, a renovação e os documentos.
      expect(screen.getByText(/^A cobrança vem na sua conta da Apple\./)).toBeOnTheScreen();
      expect(screen.getByRole('link', { name: 'Termos de uso' })).toBeOnTheScreen();
      expect(screen.getByRole('link', { name: 'Política de privacidade' })).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Restaurar compras' })).toBeOnTheScreen();
      // Sem Stripe no app: nem o Pix.
      expect(screen.queryByRole('button', { name: 'Pagar 12 meses com Pix' })).toBeNull();

      fireEvent.press(screen.getByRole('radio', { name: 'Mensal, R$ 19,90/mês' }));
      expect(screen.getByRole('button', { name: 'Assinar plano mensal' })).toBeOnTheScreen();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'RN-128 assinar: abre a compra da loja, e o servidor confere e libera o plano na hora',
    async () => {
      const estado: EstadoApi = { uso: TESTE, situacao: SITUACAO_TESTE };
      const pedidos = api(TESTE, estado);
      jest.mocked(loja.comprarNaLoja).mockImplementation(() => {
        // A loja cobrou; a RevenueCat já sabe, e o servidor lê de lá.
        estado.uso = ANUAL;
        estado.situacao = SITUACAO_APP_STORE;
        return Promise.resolve('comprado');
      });
      const app = renderRouter(ROTAS, { initialUrl: '/planos' });
      fireEvent.press(await screen.findByRole('button', { name: 'Assinar plano anual' }, ESPERA));

      await waitFor(() => {
        expect(app.getPathname()).toBe('/mais/plano');
      }, ESPERA);
      expect(loja.comprarNaLoja).toHaveBeenCalledWith(
        'u1',
        expect.objectContaining({ plano: 'anual' }),
      );
      expect(pedidos).toContain('POST /v1/assinatura/sincronizar');
      expect(await screen.findByText('Plano anual', {}, ESPERA)).toBeOnTheScreen();
      expect(await screen.findByText('Assinado pela App Store.', {}, ESPERA)).toBeOnTheScreen();

      // T-010b: o Mais fica embaixo do Seu plano; voltar leva à lista do Mais.
      act(() => {
        router.back();
      });
      expect(app.getPathname()).toBe('/mais');
      expect(await screen.findByRole('header', { name: 'Mais' }, ESPERA)).toBeOnTheScreen();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'RN-128 fechar a janela da loja sem comprar deixa a pessoa nos planos, sem conferir',
    async () => {
      const pedidos = api(TESTE);
      const app = renderRouter(ROTAS, { initialUrl: '/planos' });
      fireEvent.press(await screen.findByRole('button', { name: 'Assinar plano anual' }, ESPERA));
      await waitFor(() => {
        expect(loja.comprarNaLoja).toHaveBeenCalled();
      }, ESPERA);
      expect(
        await screen.findByRole('button', { name: 'Assinar plano anual' }, ESPERA),
      ).toBeEnabled();
      expect(pedidos).not.toContain('POST /v1/assinatura/sincronizar');
      expect(screen.queryByText('Confirmando o pagamento…')).toBeNull();
      expect(app.getPathname()).toBe('/planos');
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-166 pagamento que a loja ainda aprova: avisa e não espera',
    async () => {
      api(TESTE);
      jest.mocked(loja.comprarNaLoja).mockResolvedValue('pendente');
      renderRouter(ROTAS, { initialUrl: '/planos' });
      fireEvent.press(await screen.findByRole('button', { name: 'Assinar plano anual' }, ESPERA));
      expect(
        await screen.findByText(
          'A loja ainda está aprovando o pagamento. Assim que ela aprovar, o seu plano é liberado.',
          {},
          ESPERA,
        ),
      ).toBeOnTheScreen();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-166 sem a chave da loja no build: a assinatura não está disponível',
    async () => {
      api(TESTE);
      jest.mocked(loja.lojaDisponivel).mockReturnValue(false);
      renderRouter(ROTAS, { initialUrl: '/planos' });
      expect(
        await screen.findByText(
          'A assinatura pelo app ainda não está disponível. Por enquanto, siga no plano grátis.',
          {},
          ESPERA,
        ),
      ).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Assinar plano anual' })).toBeNull();
      expect(
        screen.getByRole('button', { name: 'Continuar no plano gratuito, com limites' }),
      ).toBeOnTheScreen();
      expect(loja.pacotesDaLoja).not.toHaveBeenCalled();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-166 restaurar compras: sem assinatura na conta da loja avisa; com ela, vai para o seu plano',
    async () => {
      const estado: EstadoApi = { uso: TESTE, situacao: SITUACAO_TESTE };
      api(TESTE, estado);
      const app = renderRouter(ROTAS, { initialUrl: '/planos' });
      fireEvent.press(await screen.findByRole('button', { name: 'Restaurar compras' }, ESPERA));
      expect(
        await screen.findByText(
          'Não achei assinatura do Monitorizze nesta conta da loja.',
          {},
          ESPERA,
        ),
      ).toBeOnTheScreen();
      expect(loja.restaurarNaLoja).toHaveBeenCalledWith('u1');

      estado.uso = ANUAL;
      estado.situacao = SITUACAO_APP_STORE;
      fireEvent.press(screen.getByRole('button', { name: 'Restaurar compras' }));
      await waitFor(() => {
        expect(app.getPathname()).toBe('/mais/plano');
      }, ESPERA);
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-166 assinatura da loja: o [Gerenciar assinatura] abre as assinaturas da loja',
    async () => {
      const pedidos = api(ANUAL, { uso: ANUAL, situacao: SITUACAO_APP_STORE });
      renderRouter(ROTAS, { initialUrl: '/mais/plano' });
      expect(await screen.findByText('Assinado pela App Store.', {}, ESPERA)).toBeOnTheScreen();
      expect(screen.getByText('Próxima cobrança em 15/out.')).toBeOnTheScreen();
      expect(
        screen.getByText('Troque de plano ou cancele nas assinaturas da sua conta da loja.'),
      ).toBeOnTheScreen();
      fireEvent.press(screen.getByRole('button', { name: 'Gerenciar assinatura' }));
      await waitFor(() => {
        expect(loja.gerenciarNaLoja).toHaveBeenCalledWith('u1');
      }, ESPERA);
      expect(pedidos).not.toContain('POST /v1/assinatura/portal');
      expect(WebBrowser.openAuthSessionAsync).not.toHaveBeenCalled();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-166 assinatura feita na outra loja: diz onde gerenciar, sem o botão',
    async () => {
      api(ANUAL, { uso: ANUAL, situacao: { ...SITUACAO_APP_STORE, origem: 'play_store' } });
      renderRouter(ROTAS, { initialUrl: '/mais/plano' });
      expect(await screen.findByText('Assinado pelo Google Play.', {}, ESPERA)).toBeOnTheScreen();
      expect(screen.getByText(/^Esta assinatura foi feita pelo Google Play\./)).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Gerenciar assinatura' })).toBeNull();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-103 com plano pago pela Stripe, os planos levam ao seu plano: valor, próxima cobrança e o portal',
    async () => {
      const pedidos = api(ANUAL, { uso: ANUAL, situacao: SITUACAO_ANUAL });
      jest
        .mocked(WebBrowser.openAuthSessionAsync)
        .mockResolvedValue({ type: WebBrowser.WebBrowserResultType.CANCEL });
      const app = renderRouter(ROTAS, { initialUrl: '/planos' });
      await waitFor(() => {
        expect(app.getPathname()).toBe('/mais/plano');
      }, ESPERA);
      expect(await screen.findByText('R$ 199,00 por ano', {}, ESPERA)).toBeOnTheScreen();
      expect(screen.getByText('Próxima cobrança em 15/out.')).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Ver planos' })).toBeNull();

      fireEvent.press(screen.getByRole('button', { name: 'Gerenciar assinatura' }));
      await waitFor(() => {
        expect(WebBrowser.openAuthSessionAsync).toHaveBeenCalledWith(
          'https://billing.stripe.com/p/session/test_1',
          'mony-dev://planos',
        );
      }, ESPERA);
      expect(pedidos).toContain('POST /v1/assinatura/portal');
      expect(loja.gerenciarNaLoja).not.toHaveBeenCalled();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'RN-131 cobrança recusada: o aviso para atualizar a forma de pagamento',
    async () => {
      api(ANUAL, {
        uso: ANUAL,
        situacao: { ...SITUACAO_ANUAL, status: 'inadimplente', cancelamentoAgendado: false },
      });
      renderRouter(ROTAS, { initialUrl: '/mais/plano' });
      expect(
        await screen.findByText(
          'Não consegui cobrar a última fatura. Atualize a forma de pagamento para não voltar ao plano gratuito.',
          {},
          ESPERA,
        ),
      ).toBeOnTheScreen();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-103 cancelamento agendado: quando termina, sem renovar',
    async () => {
      api(ANUAL, { uso: ANUAL, situacao: { ...SITUACAO_ANUAL, cancelamentoAgendado: true } });
      renderRouter(ROTAS, { initialUrl: '/mais/plano' });
      expect(
        await screen.findByText('Termina em 15/out. Não vai ser renovado.', {}, ESPERA),
      ).toBeOnTheScreen();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-105 o anual pago com Pix mostra até quando vale, sem renovar no app nem portal',
    async () => {
      api(ANUAL, { uso: ANUAL, situacao: SITUACAO_PIX });
      renderRouter(ROTAS, { initialUrl: '/mais/plano' });
      expect(
        await screen.findByText('Pago com Pix. Vale até 15/out e não renova sozinho.', {}, ESPERA),
      ).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Pagar mais 12 meses com Pix' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Gerenciar assinatura' })).toBeNull();
    },
    TEMPO_LIMITE_MS,
  );
});

import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as ImagePicker from 'expo-image-picker';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Linking } from 'react-native';

import { useSessao } from '@/stores/sessao';

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
// O envio sai do arquivo no aparelho (T-058a): o falso manda o `PUT` pelo `fetch` dos testes, para
// ele ficar na mesma lista de pedidos.
jest.mock('expo-file-system', () => ({
  File: class {
    get size(): number {
      return 80_000;
    }
    async upload(
      mockUrl: string,
      mockOpcoes: { httpMethod: string; headers: Record<string, string> },
    ) {
      const resposta = await fetch(mockUrl, {
        method: mockOpcoes.httpMethod,
        headers: mockOpcoes.headers,
      });
      return { status: resposta.status, body: '', headers: {} };
    }
  },
}));
jest.mock('expo-image-manipulator', () => {
  const salvar = jest.fn(() => Promise.resolve({ uri: 'file:///cache/perfil.jpg' }));
  const contexto = {
    crop: jest.fn(() => contexto),
    resize: jest.fn(() => contexto),
    renderAsync: jest.fn(() => Promise.resolve({ saveAsync: salvar })),
  };
  return {
    ImageManipulator: { manipulate: jest.fn(() => contexto) },
    SaveFormat: { JPEG: 'jpeg' },
    __contexto: contexto,
  };
});

const manipulador = jest.requireMock<{
  __contexto: Record<'crop' | 'resize', jest.Mock>;
}>('expo-image-manipulator');

const ROTAS = path.resolve(__dirname, '../app');
const ESPERA = { timeout: 10_000 };
const TEMPO_LIMITE_MS = 60_000;

const PERFIL = {
  id: '0199a000-0000-7000-8000-000000000001',
  nome: 'Ana Souza',
  email: 'ana@exemplo.com',
  telefone: '+5511987654321',
  telefoneVerificado: false,
  fotoUrl: null,
  fusoHorario: 'America/Sao_Paulo',
  onboardingConcluido: true,
  temSenha: true,
  loginsSociais: [],
  criadoEm: '2026-10-01T12:00:00.000Z',
};

interface Pedido {
  metodo: string;
  rota: string;
  corpo: Record<string, unknown>;
}

const EXPORTACAO = {
  id: '0199a000-0000-7000-8000-0000000000e1',
  status: 'processando',
  url: null,
  expiraEm: null,
  criadoEm: '2026-10-16T12:00:00.000Z',
  concluidaEm: null,
};
const URL_DADOS = 'https://arquivos.teste/exportacoes/dados/x.zip';
const ID_FOTO = '0199a000-0000-7000-8000-0000000000f1';
const URL_ENVIO_FOTO = `https://arquivos.teste/usuarios/u1/perfil/${ID_FOTO}.jpg?envio`;
const URL_FOTO = `https://arquivos.teste/usuarios/u1/perfil/${ID_FOTO}.jpg?leitura`;

/** 23/10 às 12:00 em São Paulo. */
const EXCLUSAO_EM = '2026-10-23T15:00:00.000Z';

function api(
  opcoes: {
    temSenha?: boolean;
    agendadaPara?: string | null;
    fotoUrl?: string | null;
    /** T-166: onde a assinatura paga foi comprada. */
    origem?: 'stripe' | 'app_store' | 'play_store' | null;
  } = {},
) {
  const pedidos: Pedido[] = [];
  let perfil = { ...PERFIL, temSenha: opcoes.temSenha ?? true, fotoUrl: opcoes.fotoUrl ?? null };
  let agendadaPara = opcoes.agendadaPara ?? null;
  const origem = opcoes.origem ?? null;
  let consultasExportacao = 0;
  let consentimentos: {
    finalidade: string;
    concedido: boolean;
    concedidoEm: string | null;
    revogadoEm: string | null;
  }[] = [
    { finalidade: 'open_finance', concedido: false, concedidoEm: null, revogadoEm: null },
    {
      finalidade: 'agenda',
      concedido: true,
      concedidoEm: '2026-10-05T15:00:00.000Z',
      revogadoEm: null,
    },
    { finalidade: 'apps_compra', concedido: false, concedidoEm: null, revogadoEm: null },
    {
      finalidade: 'ligacao',
      concedido: false,
      concedidoEm: '2026-10-01T15:00:00.000Z',
      revogadoEm: '2026-10-02T15:00:00.000Z',
    },
  ];
  let exportacao: Record<string, unknown> | null = null;
  globalThis.fetch = jest.fn<typeof fetch>((url, opcoes) => {
    const endereco = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    const pedido = {
      metodo: opcoes?.method ?? 'GET',
      rota: new URL(endereco).pathname,
      corpo: (typeof opcoes?.body === 'string' ? JSON.parse(opcoes.body) : {}) as Record<
        string,
        unknown
      >,
    };
    pedidos.push(pedido);
    if (pedido.rota === '/v1/assinatura' && pedido.metodo === 'GET') {
      const paga = origem !== null;
      const situacao = {
        plano: paga ? 'mensal' : 'teste',
        status: paga ? 'ativa' : null,
        valorCentavos: null,
        proximaCobranca: paga ? '2026-11-16T15:00:00.000Z' : null,
        cancelamentoAgendado: false,
        testeFim: null,
        gerenciavel: paga,
        pagoAte: null,
        origem,
      };
      return Promise.resolve(new Response(JSON.stringify(situacao), { status: 200 }));
    }
    if (pedido.rota === '/v1/me/foto' && pedido.metodo === 'POST') {
      const envio = {
        id: ID_FOTO,
        metodo: 'PUT',
        url: URL_ENVIO_FOTO,
        cabecalhos: { 'content-type': 'image/jpeg' },
        expiraEm: '2026-12-21T15:05:00.000Z',
      };
      return Promise.resolve(new Response(JSON.stringify(envio), { status: 201 }));
    }
    if (endereco === URL_ENVIO_FOTO) {
      return Promise.resolve(new Response(null, { status: 200 }));
    }
    if (pedido.rota === '/v1/me/foto') {
      perfil = { ...perfil, fotoUrl: pedido.metodo === 'PUT' ? URL_FOTO : null };
      return Promise.resolve(new Response(JSON.stringify(perfil), { status: 200 }));
    }
    if (pedido.rota === '/v1/me' && pedido.metodo === 'PATCH') {
      perfil = { ...perfil, ...pedido.corpo };
      return Promise.resolve(new Response(JSON.stringify(perfil), { status: 200 }));
    }
    if (pedido.rota === '/v1/me/exportar' && pedido.metodo === 'POST') {
      exportacao = EXPORTACAO;
      return Promise.resolve(new Response(JSON.stringify(exportacao), { status: 202 }));
    }
    if (pedido.rota === '/v1/me/exportar') {
      // Depois do pedido, a segunda consulta já encontra o arquivo pronto.
      if (exportacao !== null) consultasExportacao += 1;
      if (consultasExportacao >= 1 && exportacao !== null) {
        exportacao = {
          ...EXPORTACAO,
          status: 'pronta',
          url: URL_DADOS,
          expiraEm: '2026-10-17T12:00:00.000Z',
          concluidaEm: '2026-10-16T12:00:05.000Z',
        };
      }
      return Promise.resolve(new Response(JSON.stringify({ exportacao }), { status: 200 }));
    }
    if (pedido.rota === '/v1/consentimentos') {
      return Promise.resolve(
        new Response(JSON.stringify({ itens: consentimentos }), { status: 200 }),
      );
    }
    if (pedido.rota === '/v1/consentimentos/agenda' && pedido.metodo === 'DELETE') {
      consentimentos = consentimentos.map((item) =>
        item.finalidade === 'agenda'
          ? { ...item, concedido: false, revogadoEm: '2026-10-20T18:00:00.000Z' }
          : item,
      );
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (pedido.rota === '/v1/me/exclusao/codigo') {
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (pedido.rota === '/v1/me/exclusao') {
      if (pedido.metodo === 'POST') agendadaPara = EXCLUSAO_EM;
      if (pedido.metodo === 'DELETE') agendadaPara = null;
      return Promise.resolve(new Response(JSON.stringify({ agendadaPara }), { status: 200 }));
    }
    if (pedido.rota === '/v1/me') {
      return Promise.resolve(new Response(JSON.stringify(perfil), { status: 200 }));
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  });
  return pedidos;
}

const patches = (pedidos: Pedido[]) => pedidos.filter(({ metodo }) => metodo === 'PATCH');

describe('aba Mais e Perfil (T-057)', () => {
  const fetchOriginal = globalThis.fetch;

  beforeEach(() => {
    useSessao.getState().encerrar();
    useSessao
      .getState()
      .iniciar({ id: PERFIL.id, nome: 'Ana Souza', onboardingConcluido: true }, 'acesso');
  });

  afterEach(() => {
    globalThis.fetch = fetchOriginal;
    jest.restoreAllMocks();
  });

  it(
    'aba Mais: o perfil, a grade com as telas que existem e as configurações',
    async () => {
      api();
      renderRouter(ROTAS, { initialUrl: '/mais' });

      expect(await screen.findByRole('header', { name: 'Mais' }, ESPERA)).toBeOnTheScreen();
      expect(screen.getByText('AS')).toBeOnTheScreen();
      for (const atalho of ['Orçamentos', 'Metas', 'Relatórios', 'Categorias', 'Contas']) {
        expect(screen.getByRole('button', { name: atalho })).toBeOnTheScreen();
      }
      fireEvent.press(screen.getByRole('button', { name: 'Perfil e configurações de Ana Souza' }));
      expect(await screen.findByRole('header', { name: 'Perfil' }, ESPERA)).toBeOnTheScreen();
      expect(await screen.findByText('ana@exemplo.com', {}, ESPERA)).toBeOnTheScreen();
      fireEvent.press(screen.getByRole('button', { name: 'Permissões e apps de compra' }));
      expect(await screen.findByRole('header', { name: 'Permissões' }, ESPERA)).toBeOnTheScreen();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'RN-001 dados pessoais: valida o celular, manda só o que mudou e o nome vai para o app',
    async () => {
      const pedidos = api();
      renderRouter(ROTAS, { initialUrl: '/mais/perfil' });
      fireEvent.press(await screen.findByRole('button', { name: 'Dados pessoais' }, ESPERA));

      const nome = await screen.findByLabelText('Nome', {}, ESPERA);
      expect(nome).toHaveDisplayValue('Ana Souza');
      expect(screen.getByLabelText('Celular com DDD')).toHaveDisplayValue('(11) 98765-4321');
      expect(screen.getByLabelText('E-mail')).toBeDisabled();

      fireEvent.changeText(screen.getByLabelText('Celular com DDD'), '123');
      fireEvent.press(screen.getByRole('button', { name: 'Salvar' }));
      expect(
        await screen.findByText('Informe um celular com DDD, ex.: (11) 98765-4321.', {}, ESPERA),
      ).toBeOnTheScreen();
      expect(patches(pedidos)).toEqual([]);

      fireEvent.changeText(screen.getByLabelText('Celular com DDD'), '11 98765-4321');
      fireEvent.changeText(nome, 'Ana Lima');
      fireEvent.press(screen.getByRole('button', { name: 'Salvar' }));
      await waitFor(() => {
        expect(patches(pedidos)[0]?.corpo).toEqual({ nome: 'Ana Lima' });
      }, ESPERA);
      expect(await screen.findByRole('header', { name: 'Perfil' }, ESPERA)).toBeOnTheScreen();
      expect(useSessao.getState().usuario?.nome).toBe('Ana Lima');
      expect(screen.getByText('AL')).toBeOnTheScreen();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-161 dados pessoais: não pede mais a verificação do celular, que só servia à ligação',
    async () => {
      api();
      renderRouter(ROTAS, { initialUrl: '/mais/dados-pessoais' });

      expect(await screen.findByLabelText('Celular com DDD', {}, ESPERA)).toHaveDisplayValue(
        '(11) 98765-4321',
      );
      expect(screen.queryByRole('button', { name: 'Verificar celular' })).toBeNull();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'LGPD autorizações nas Permissões: mostra cada uma e revoga a agenda depois de confirmar',
    async () => {
      const pedidos = api();
      renderRouter(ROTAS, { initialUrl: '/mais/permissoes' });

      expect(await screen.findByText('Suas autorizações', {}, ESPERA)).toBeOnTheScreen();
      expect(await screen.findByText('Autorizado em 5/out', {}, ESPERA)).toBeOnTheScreen();
      expect(screen.getByText('Não autorizado')).toBeOnTheScreen();
      // Os lembretes por ligação saíram do app (T-161), mesmo para quem já tinha autorizado.
      expect(screen.queryByText('Lembretes por ligação')).toBeNull();
      expect(screen.queryByText('Revogado em 2/out')).toBeNull();
      expect(screen.queryByText('Conexão com o banco (Open Finance)')).toBeNull();
      expect(screen.getAllByRole('button', { name: /^Revogar / })).toHaveLength(1);

      fireEvent.press(
        screen.getByRole('button', { name: 'Revogar Agenda do Google ou do Outlook' }),
      );
      expect(
        await screen.findByText(/As agendas conectadas são desconectadas/, {}, ESPERA),
      ).toBeOnTheScreen();
      fireEvent.press(screen.getByRole('button', { name: 'Revogar autorização' }));
      expect(await screen.findByText('Revogado em 20/out', {}, ESPERA)).toBeOnTheScreen();
      expect(pedidos.filter(({ metodo }) => metodo === 'DELETE').map(({ rota }) => rota)).toEqual([
        '/v1/consentimentos/agenda',
      ]);
    },
    TEMPO_LIMITE_MS,
  );

  it(
    '"Rever tutorial" mostra as boas-vindas e volta ao Perfil, sem as permissões',
    async () => {
      api();
      renderRouter(ROTAS, { initialUrl: '/mais/perfil' });
      fireEvent.press(await screen.findByRole('button', { name: 'Rever tutorial' }, ESPERA));

      expect(
        await screen.findByRole('header', { name: 'Registre gastos só conversando' }, ESPERA),
      ).toBeOnTheScreen();
      expect(screen.getByRole('progressbar', { name: 'Etapa 1 de 2' })).toBeOnTheScreen();
      fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
      expect(
        await screen.findByRole('header', { name: 'Avisos antes do aperto' }, ESPERA),
      ).toBeOnTheScreen();
      fireEvent.press(screen.getByRole('button', { name: 'Entendi' }));
      expect(await screen.findByRole('header', { name: 'Perfil' }, ESPERA)).toBeOnTheScreen();
      expect(
        screen.queryByRole('header', { name: 'Deixe a Mony te avisar na hora certa' }),
      ).toBeNull();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'RN-160 exportar meus dados: pede, espera o worker e abre o link do arquivo',
    async () => {
      const pedidos = api();
      const abrir = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
      renderRouter(ROTAS, { initialUrl: '/mais/perfil' });
      fireEvent.press(await screen.findByRole('button', { name: 'Exportar meus dados' }, ESPERA));
      fireEvent.press(await screen.findByRole('button', { name: 'Pedir meus dados' }, ESPERA));

      expect(
        await screen.findByText(
          'Juntando seus dados… Pode fechar: avisamos por e-mail quando ficar pronto.',
          {},
          ESPERA,
        ),
      ).toBeOnTheScreen();
      expect(
        pedidos.filter(({ metodo, rota }) => metodo === 'POST' && rota === '/v1/me/exportar'),
      ).toHaveLength(1);
      fireEvent.press(await screen.findByRole('button', { name: 'Baixar meus dados' }, ESPERA));
      expect(abrir).toHaveBeenCalledWith(URL_DADOS);
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'RN-161 excluir a conta com a senha: mostra a data e sai da conta',
    async () => {
      const pedidos = api();
      renderRouter(ROTAS, { initialUrl: '/mais/perfil' });
      fireEvent.press(await screen.findByRole('button', { name: 'Excluir conta' }, ESPERA));
      fireEvent.changeText(await screen.findByLabelText('Sua senha', {}, ESPERA), 'segredo123');
      fireEvent.press(screen.getByRole('button', { name: 'Excluir minha conta' }));

      expect(
        await screen.findByText(/Sua conta será excluída em 23\/out/, {}, ESPERA),
      ).toBeOnTheScreen();
      expect(
        pedidos.filter(({ metodo, rota }) => metodo === 'POST' && rota === '/v1/me/exclusao'),
      ).toEqual([{ metodo: 'POST', rota: '/v1/me/exclusao', corpo: { senha: 'segredo123' } }]);
      fireEvent.press(screen.getByRole('button', { name: 'Entendi' }));
      await waitFor(() => {
        expect(useSessao.getState().usuario).toBeNull();
      }, ESPERA);
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-166 com assinatura feita na loja, a exclusão avisa que só a loja cancela a cobrança',
    async () => {
      api({ origem: 'app_store' });
      renderRouter(ROTAS, { initialUrl: '/mais/perfil' });
      fireEvent.press(await screen.findByRole('button', { name: 'Excluir conta' }, ESPERA));
      expect(
        await screen.findByText(
          'Sua assinatura foi feita pela loja e só para de cobrar quando você cancelar nas assinaturas da sua conta da loja. Cancele lá antes de excluir.',
          {},
          ESPERA,
        ),
      ).toBeOnTheScreen();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-166 sem assinatura da loja, a exclusão não fala da loja',
    async () => {
      api({ origem: 'stripe' });
      renderRouter(ROTAS, { initialUrl: '/mais/perfil' });
      fireEvent.press(await screen.findByRole('button', { name: 'Excluir conta' }, ESPERA));
      expect(await screen.findByLabelText('Sua senha', {}, ESPERA)).toBeOnTheScreen();
      expect(screen.queryByText(/Sua assinatura foi feita pela loja/)).toBeNull();
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'RN-161 sem senha, confirma com o código que vai por e-mail',
    async () => {
      const pedidos = api({ temSenha: false });
      renderRouter(ROTAS, { initialUrl: '/mais/perfil' });
      fireEvent.press(await screen.findByRole('button', { name: 'Excluir conta' }, ESPERA));
      fireEvent.press(
        await screen.findByRole('button', { name: 'Enviar código por e-mail' }, ESPERA),
      );
      fireEvent.changeText(
        await screen.findByLabelText('Código de 6 dígitos', {}, ESPERA),
        '004217',
      );
      fireEvent.press(screen.getByRole('button', { name: 'Excluir minha conta' }));

      expect(
        await screen.findByText(/Sua conta será excluída em 23\/out/, {}, ESPERA),
      ).toBeOnTheScreen();
      expect(pedidos.map(({ metodo, rota }) => `${metodo} ${rota}`)).toContain(
        'POST /v1/me/exclusao/codigo',
      );
      expect(
        pedidos.find(({ metodo, rota }) => metodo === 'POST' && rota === '/v1/me/exclusao')?.corpo,
      ).toEqual({
        codigo: '004217',
      });
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'RN-161 com a exclusão agendada, desiste e tudo fica como estava',
    async () => {
      const pedidos = api({ agendadaPara: EXCLUSAO_EM });
      renderRouter(ROTAS, { initialUrl: '/mais/perfil' });
      fireEvent.press(
        await screen.findByRole('button', { name: 'Exclusão agendada para 23/out' }, ESPERA),
      );
      fireEvent.press(await screen.findByRole('button', { name: 'Desistir da exclusão' }, ESPERA));

      expect(
        await screen.findByRole('button', { name: 'Excluir conta' }, ESPERA),
      ).toBeOnTheScreen();
      expect(
        pedidos.filter(({ metodo, rota }) => metodo === 'DELETE' && rota === '/v1/me/exclusao'),
      ).toHaveLength(1);
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-162 foto da galeria: recortada em quadrado, enviada direto ao S3 e no lugar das iniciais',
    async () => {
      const pedidos = api();
      jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({
        canceled: false,
        assets: [{ uri: 'file:///galeria/foto.jpg', width: 3000, height: 4000 }],
      });
      renderRouter(ROTAS, { initialUrl: '/mais/perfil' });

      fireEvent.press(
        await screen.findByRole('button', { name: 'Mudar a foto do perfil' }, ESPERA),
      );
      expect(
        await screen.findByRole('header', { name: 'Foto do perfil' }, ESPERA),
      ).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Tirar foto' })).toBeOnTheScreen();
      // Sem foto, nada para remover.
      expect(screen.queryByRole('button', { name: 'Remover foto' })).toBeNull();
      fireEvent.press(screen.getByRole('button', { name: 'Escolher da galeria' }));
      // T-164: no iPhone, a galeria só abre depois que a folha sumiu.
      expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();

      expect(await screen.findByTestId('avatar-foto', {}, ESPERA)).toHaveProp('source', {
        uri: URL_FOTO,
      });
      expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(
        expect.objectContaining({ allowsEditing: true, aspect: [1, 1] }),
      );
      // O Android nem sempre devolve quadrada: o centro vira o quadrado, reduzido a 512 px.
      expect(manipulador.__contexto.crop).toHaveBeenCalledWith({
        originX: 0,
        originY: 500,
        width: 3000,
        height: 3000,
      });
      expect(manipulador.__contexto.resize).toHaveBeenCalledWith({ width: 512, height: 512 });
      const rotas = pedidos
        .filter(({ rota }) => rota.includes('/foto') || rota.includes('/perfil/'))
        .map(({ metodo, rota }) => `${metodo} ${rota}`);
      expect(rotas).toEqual([
        'POST /v1/me/foto',
        `PUT /usuarios/u1/perfil/${ID_FOTO}.jpg`,
        'PUT /v1/me/foto',
      ]);
      expect(pedidos.find(({ rota }) => rota === '/v1/me/foto')?.corpo).toEqual({
        tamanho: 80_000,
      });
      expect(
        pedidos.find(({ metodo, rota }) => metodo === 'PUT' && rota === '/v1/me/foto')?.corpo,
      ).toEqual({ id: ID_FOTO });
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-162 remover a foto volta às iniciais',
    async () => {
      const pedidos = api({ fotoUrl: URL_FOTO });
      renderRouter(ROTAS, { initialUrl: '/mais/perfil' });

      expect(await screen.findByTestId('avatar-foto', {}, ESPERA)).toBeOnTheScreen();
      fireEvent.press(screen.getByRole('button', { name: 'Mudar a foto do perfil' }));
      fireEvent.press(await screen.findByRole('button', { name: 'Remover foto' }, ESPERA));

      expect(await screen.findByText('AS', {}, ESPERA)).toBeOnTheScreen();
      expect(screen.queryByTestId('avatar-foto')).toBeNull();
      expect(
        pedidos.some(({ metodo, rota }) => metodo === 'DELETE' && rota === '/v1/me/foto'),
      ).toBe(true);
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-162 câmera sem permissão: avisa e não envia nada',
    async () => {
      const pedidos = api();
      jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValueOnce({
        granted: false,
      } as ImagePicker.CameraPermissionResponse);
      renderRouter(ROTAS, { initialUrl: '/mais/perfil' });

      fireEvent.press(
        await screen.findByRole('button', { name: 'Mudar a foto do perfil' }, ESPERA),
      );
      fireEvent.press(await screen.findByRole('button', { name: 'Tirar foto' }, ESPERA));

      expect(
        await screen.findByText(
          'Libere a câmera nas configurações do celular para tirar a foto.',
          {},
          ESPERA,
        ),
      ).toBeOnTheScreen();
      expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
      expect(pedidos.some(({ rota }) => rota === '/v1/me/foto')).toBe(false);
    },
    TEMPO_LIMITE_MS,
  );

  it(
    'T-162 a foto aparece na aba Mais; se não carregar, ficam as iniciais',
    async () => {
      api({ fotoUrl: URL_FOTO });
      renderRouter(ROTAS, { initialUrl: '/mais' });

      const foto = await screen.findByTestId('avatar-foto', {}, ESPERA);
      expect(foto).toHaveProp('source', { uri: URL_FOTO });
      fireEvent(foto, 'error');
      expect(await screen.findByText('AS', {}, ESPERA)).toBeOnTheScreen();
    },
    TEMPO_LIMITE_MS,
  );
});

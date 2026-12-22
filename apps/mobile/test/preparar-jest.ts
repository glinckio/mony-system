import { jest } from '@jest/globals';

// Nos testes o app roda com a configuração de desenvolvimento, a mesma do `expo start` sem `.env`.
// O teclado (T-017a): o mock da própria biblioteca troca os componentes nativos pelos do RN.
jest.mock('react-native-keyboard-controller', () =>
  jest.requireActual<object>('react-native-keyboard-controller/jest'),
);

jest.mock('expo-constants', () => {
  const real = jest.requireActual<{ default: object }>('expo-constants');
  const { criarConfigApp } = jest.requireActual<typeof import('../app.config')>('../app.config');
  return {
    __esModule: true,
    default: { ...real.default, expoConfig: criarConfigApp({ name: 'teste', slug: 'teste' }, {}) },
  };
});

// O AsyncStorage (modo privacidade) em memória.
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Cofre do aparelho (Keychain/Keystore) em memória; `cofreFalso` limpa entre testes.
jest.mock('expo-secure-store', () => {
  const guardados = new Map<string, string>();
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
    getItemAsync: jest.fn((chave: string) => Promise.resolve(guardados.get(chave) ?? null)),
    setItemAsync: (chave: string, valor: string) => {
      guardados.set(chave, valor);
      return Promise.resolve();
    },
    deleteItemAsync: (chave: string) => {
      guardados.delete(chave);
      return Promise.resolve();
    },
    __guardados: guardados,
  };
});

// Biometria: os testes dizem se o aparelho tem e se a pessoa confirma.
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(() => Promise.resolve(true)),
  isEnrolledAsync: jest.fn(() => Promise.resolve(true)),
  authenticateAsync: jest.fn(() => Promise.resolve({ success: true })),
}));

jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID(),
}));

// Gravador de voz da Mony (T-064): `record` e `stop` mudam o estado que o hook lê; os testes mudam
// a duração com `__gravador.simularDuracao` e a permissão pelo mock de
// `requestRecordingPermissionsAsync`.
jest.mock('expo-audio', () => {
  const { useSyncExternalStore } = jest.requireActual<typeof import('react')>('react');
  const ouvintes = new Set<() => void>();
  let estado = { isRecording: false, durationMillis: 0 };
  const mudar = (novo: Partial<typeof estado>) => {
    estado = { ...estado, ...novo };
    for (const ouvinte of ouvintes) ouvinte();
  };
  const gravador = {
    uri: null as string | null,
    prepareToRecordAsync: jest.fn(() => Promise.resolve()),
    record: jest.fn(() => {
      gravador.uri = 'file:///cache/Audio/gravacao.m4a';
      mudar({ isRecording: true, durationMillis: 0 });
    }),
    stop: jest.fn(() => {
      mudar({ isRecording: false });
      return Promise.resolve();
    }),
    simularDuracao: (segundos: number) => {
      mudar({ durationMillis: segundos * 1000 });
    },
    /** Entre testes, sem avisar a tela (já desmontada ou de saída). */
    reiniciar: () => {
      gravador.uri = null;
      estado = { isRecording: false, durationMillis: 0 };
    },
  };
  return {
    AudioQuality: { MIN: 0, LOW: 32, MEDIUM: 64, HIGH: 96, MAX: 127 },
    IOSOutputFormat: { MPEG4AAC: 'aac ' },
    requestRecordingPermissionsAsync: jest.fn(() =>
      Promise.resolve({ granted: true, status: 'granted' }),
    ),
    setAudioModeAsync: jest.fn(() => Promise.resolve()),
    useAudioRecorder: () => gravador,
    useAudioRecorderState: () =>
      useSyncExternalStore(
        (ouvinte: () => void) => {
          ouvintes.add(ouvinte);
          return () => ouvintes.delete(ouvinte);
        },
        () => estado,
      ),
    __gravador: gravador,
  };
});

// Leitor do QR Code do cupom (T-066b): a `CameraView` falsa guarda o `onBarcodeScanned`, e os
// testes "apontam" para um código com `__camera.ler(conteudo)`; a permissão muda com
// `__camera.permissao`.
jest.mock('expo-camera', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const camera = {
    aoLer: undefined as ((mockLeitura: { type: string; data: string }) => void) | undefined,
    permissao: { granted: true, canAskAgain: true, status: 'granted' },
    pedir: jest.fn(() => Promise.resolve(camera.permissao)),
    ler: (data: string) => {
      camera.aoLer?.({ type: 'qr', data });
    },
    reiniciar: () => {
      camera.aoLer = undefined;
      camera.permissao = { granted: true, canAskAgain: true, status: 'granted' };
      camera.pedir.mockClear();
    },
  };
  return {
    CameraView: (propriedades: { onBarcodeScanned?: typeof camera.aoLer }) => {
      camera.aoLer = propriedades.onBarcodeScanned;
      return createElement(View, { testID: 'camera' });
    },
    useCameraPermissions: () => [camera.permissao, camera.pedir],
    __camera: camera,
  };
});

// Push (T-088): o módulo nativo não existe nos testes. A permissão começa "não pedida" (nada vai
// para a API); os testes mudam com `__push.estado` e disparam toques e pushes com `__push.tocar` e
// `__push.receber`. `reiniciar` volta ao começo.
jest.mock('expo-notifications', () => {
  type MockOuvinte = (mockEvento: unknown) => void;
  const ouvintes = {
    resposta: new Set<MockOuvinte>(),
    recebida: new Set<MockOuvinte>(),
    token: new Set<MockOuvinte>(),
  };
  const estado = {
    status: 'undetermined',
    /** O que o diálogo do sistema responde. */
    resposta: 'granted',
    ultima: null as unknown,
    /** O token do Expo deste aparelho; muda quando o sistema troca o token. */
    tokenExpo: 'ExponentPushToken[aparelho-de-teste]',
    /** Como no iPhone (T-088c): pedir o token avisa os ouvintes de token de novo. */
    ecoIos: false,
  };
  const assinar = (conjunto: Set<MockOuvinte>, ouvinte: MockOuvinte) => {
    conjunto.add(ouvinte);
    return {
      remove: () => {
        conjunto.delete(ouvinte);
      },
    };
  };
  const notificacao = (dados: Record<string, unknown>, id = 'push-1') => ({
    date: 0,
    request: { identifier: id, content: { title: null, body: null, data: dados }, trigger: null },
  });
  return {
    PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
    AndroidImportance: { DEFAULT: 5, HIGH: 6, MAX: 7 },
    DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
    setNotificationHandler: jest.fn(),
    setNotificationChannelAsync: jest.fn(() => Promise.resolve(null)),
    setNotificationCategoryAsync: jest.fn(() => Promise.resolve(null)),
    getPermissionsAsync: jest.fn(() => Promise.resolve({ status: estado.status })),
    requestPermissionsAsync: jest.fn(() => {
      estado.status = estado.resposta;
      return Promise.resolve({ status: estado.status });
    }),
    getExpoPushTokenAsync: jest.fn(() => {
      if (estado.ecoIos) {
        setTimeout(() => {
          for (const ouvinte of ouvintes.token) ouvinte({ type: 'ios', data: 'apns-do-aparelho' });
        }, 0);
      }
      return Promise.resolve({ type: 'expo', data: estado.tokenExpo });
    }),
    addNotificationResponseReceivedListener: jest.fn((ouvinte: MockOuvinte) =>
      assinar(ouvintes.resposta, ouvinte),
    ),
    addNotificationReceivedListener: jest.fn((ouvinte: MockOuvinte) =>
      assinar(ouvintes.recebida, ouvinte),
    ),
    addPushTokenListener: jest.fn((ouvinte: MockOuvinte) => assinar(ouvintes.token, ouvinte)),
    getLastNotificationResponse: jest.fn(() => estado.ultima),
    dismissNotificationAsync: jest.fn(() => Promise.resolve()),
    registerTaskAsync: jest.fn(() => Promise.resolve(null)),
    BackgroundNotificationTaskResult: { NewData: 0, NoData: 1, Failed: 2 },
    clearLastNotificationResponse: jest.fn(() => {
      estado.ultima = null;
    }),
    __push: {
      estado,
      notificacao,
      tocar: (acao: string, dados: Record<string, unknown>, id?: string) => {
        for (const ouvinte of ouvintes.resposta) {
          ouvinte({ actionIdentifier: acao, notification: notificacao(dados, id) });
        }
      },
      receber: (dados: Record<string, unknown>) => {
        for (const ouvinte of ouvintes.recebida) ouvinte(notificacao(dados));
      },
      trocarToken: () => {
        estado.tokenExpo = 'ExponentPushToken[token-novo]';
        for (const ouvinte of ouvintes.token) ouvinte({ type: 'android', data: 'novo' });
      },
      reiniciar: () => {
        estado.tokenExpo = 'ExponentPushToken[aparelho-de-teste]';
        estado.ecoIos = false;
        estado.status = 'undetermined';
        estado.resposta = 'granted';
        estado.ultima = null;
      },
    },
  };
});

// Tarefas de segundo plano (T-088b): o falso guarda a função definida, para o teste chamá-la.
jest.mock('expo-task-manager', () => {
  type MockTarefa = (mockCorpo: unknown) => Promise<unknown>;
  const tarefas = new Map<string, MockTarefa>();
  return {
    defineTask: jest.fn((mockNome: string, mockExecutar: MockTarefa) => {
      tarefas.set(mockNome, mockExecutar);
    }),
    isTaskDefined: jest.fn((mockNome: string) => tarefas.has(mockNome)),
    __tarefas: tarefas,
  };
});

// Agenda do aparelho (T-085f): sem permissão por padrão; o teste libera e põe agendas e eventos em
// `__aparelho`.
jest.mock('expo-calendar', () => {
  const mockAparelho = {
    liberada: false,
    podePedir: true,
    agendas: [] as unknown[],
    eventos: [] as unknown[],
  };
  return {
    EntityTypes: { EVENT: 'event', REMINDER: 'reminder' },
    EventStatus: {
      NONE: 'none',
      CONFIRMED: 'confirmed',
      TENTATIVE: 'tentative',
      CANCELED: 'canceled',
    },
    getCalendarPermissions: jest.fn(() =>
      Promise.resolve({ granted: mockAparelho.liberada, canAskAgain: mockAparelho.podePedir }),
    ),
    requestCalendarPermissions: jest.fn(() => {
      mockAparelho.liberada = true;
      return Promise.resolve({ granted: true, canAskAgain: true });
    }),
    getCalendars: jest.fn(() => Promise.resolve(mockAparelho.agendas)),
    listEvents: jest.fn(() => Promise.resolve(mockAparelho.eventos)),
    __aparelho: mockAparelho,
  };
});

// A compra pela loja (T-166): o SDK da RevenueCat é nativo. Nos testes, nada é vendido; a tela de
// planos testa com `@/lib/loja` falso.
jest.mock('react-native-purchases', () => ({
  __esModule: true,
  default: {
    configure: jest.fn(),
    logIn: jest.fn(() => Promise.resolve({ customerInfo: {}, created: false })),
    logOut: jest.fn(() => Promise.resolve({})),
    getOfferings: jest.fn(() => Promise.resolve({ all: {}, current: null })),
    purchasePackage: jest.fn(() => Promise.resolve({})),
    restorePurchases: jest.fn(() => Promise.resolve({})),
    getCustomerInfo: jest.fn(() => Promise.resolve({ managementURL: null })),
    showManageSubscriptions: jest.fn(() => Promise.resolve()),
  },
  PURCHASES_ERROR_CODE: { PURCHASE_CANCELLED_ERROR: '1', PAYMENT_PENDING_ERROR: '20' },
}));

import type { ConfigContext, ExpoConfig } from 'expo/config';

import pacote from './package.json';

/*
 * Configuração do app por ambiente. O perfil do `eas.json` define `APP_ENV`; localmente o padrão é
 * `development`. Valores públicos podem ser trocados por variável (`.env` local ou variáveis do
 * EAS): `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_APP_STORE_ID`,
 * `EXPO_PUBLIC_GOOGLE_ID_CLIENTE_WEB`, `EXPO_PUBLIC_URL_SITE`, `EXPO_PUBLIC_REVENUECAT_CHAVE_IOS` e
 * `EXPO_PUBLIC_REVENUECAT_CHAVE_ANDROID`.
 *
 * Este arquivo só importa pacotes: o Expo compila o app.config.ts, mas não os arquivos locais que
 * ele importaria.
 */

/** Um ambiente por perfil do `eas.json` (docs/arquitetura/12). */
export const AMBIENTES = ['development', 'preview', 'production'] as const;

export type Ambiente = (typeof AMBIENTES)[number];

/** Configuração pública que vai em `extra` e o app lê em execução (`src/lib/ambiente.ts`). */
export interface ConfigPublica {
  ambiente: Ambiente;
  /** Endereço da API sem `/v1` e sem barra no fim, ex.: `https://api.exemplo.com.br`. */
  urlApi: string;
  /**
   * Onde ficam as páginas públicas do painel, como os termos e a política (`/termos`,
   * `/privacidade`, T-140g), sem barra no fim. `EXPO_PUBLIC_URL_SITE`; sem ela, a origem da API
   * (em staging o painel e a API dividem o endereço).
   */
  urlSite: string;
  /** DSN do Sentry. Sem ele, o Sentry fica desligado. */
  sentryDsn: string | undefined;
  /** Onde o app é atualizado, na atualização obrigatória (T-056). */
  urlLoja: { ios: string; android: string };
  /**
   * Entrar com Google (T-055a): o ID do cliente OAuth "Aplicativo da Web" do Google Cloud, que vira
   * a audiência do `id_token` (o servidor confere em `GOOGLE_CLIENT_IDS`). Sem ele, o botão some.
   */
  googleIdClienteWeb: string | undefined;
  /**
   * Entrar com Google no iPhone (T-055b): o ID do cliente OAuth "iOS" do Google Cloud. Sem ele, o
   * botão do Google some no iPhone (e o plugin fica sem o esquema de URL).
   */
  googleIdClienteIos: string | undefined;
  /**
   * Compra do plano pela loja (T-166): as chaves públicas da RevenueCat (`appl_…` no iPhone e
   * `goog_…` no Android). Sem a da plataforma, a tela de planos diz que a assinatura não está
   * disponível.
   */
  revenuecatChaveIos: string | undefined;
  revenuecatChaveAndroid: string | undefined;
}

/**
 * Identificador nas lojas (bundle ID / package). Provisório: confirmar com o cliente antes do
 * primeiro build de loja (docs/arquitetura/15, pergunta 16). Depois de publicado, não muda mais.
 */
const IDENTIFICADOR = 'com.monitorizze.app';

interface DadosAmbiente {
  nome: string;
  identificador: string;
  /** Esquema de deep link. Um por ambiente, para os três apps conviverem no mesmo aparelho. */
  esquema: string;
  /** API padrão do ambiente; `EXPO_PUBLIC_API_URL` tem prioridade. */
  urlApi?: string;
}

const DADOS_POR_AMBIENTE: Record<Ambiente, DadosAmbiente> = {
  development: {
    nome: 'Monitorizze Dev',
    identificador: `${IDENTIFICADOR}.dev`,
    esquema: 'mony-dev',
    // Simulador iOS e emulador Android com `adb reverse` (README); em aparelho, o IP do computador.
    urlApi: 'http://localhost:3000',
  },
  // A API de staging e a de produção dependem do domínio do cliente: até lá, vêm da variável
  // EXPO_PUBLIC_API_URL do ambiente no EAS.
  preview: {
    nome: 'Monitorizze Preview',
    identificador: `${IDENTIFICADOR}.preview`,
    esquema: 'mony-preview',
  },
  production: {
    nome: 'Monitorizze',
    identificador: IDENTIFICADOR,
    esquema: 'mony',
  },
};

/**
 * Conta e projeto do EAS: a organização `monitorizze_app` do cliente (T-016, `eas init` em
 * 2026-11-11). As variáveis `EXPO_OWNER` e `EAS_PROJECT_ID` ficam para quem quiser outro projeto.
 */
const PROJETO_EAS: { dono?: string; id?: string } = {
  dono: 'monitorizze_app',
  id: '7a7575ca-f76d-4764-ae72-5301312d1e27',
};

type Variaveis = Record<string, string | undefined>;

function ehAmbiente(valor: string): valor is Ambiente {
  return (AMBIENTES as readonly string[]).includes(valor);
}

function texto(valor: string | undefined): string | undefined {
  return valor === undefined || valor.trim() === '' ? undefined : valor.trim();
}

/**
 * A página do app na loja. No Google Play vem do identificador; na App Store, do número que a Apple
 * dá ao app (`EXPO_PUBLIC_APP_STORE_ID`, na publicação, T-146). Sem ele, a busca pelo nome.
 */
function urlsDaLoja(identificador: string, idAppStore: string | undefined) {
  return {
    ios:
      idAppStore === undefined
        ? 'https://apps.apple.com/br/search?term=Monitorizze'
        : `https://apps.apple.com/br/app/id${idAppStore}`,
    android: `https://play.google.com/store/apps/details?id=${identificador}`,
  };
}

/** Fundo do app (o fim do degradê), também na splash e atrás das telas. */
const COR_FUNDO = '#0A2133';

const PEDIDO_FACE_ID = 'Use o Face ID para desbloquear o Mony neste aparelho.';
const PEDIDO_MICROFONE = 'O Mony usa o microfone para você mandar mensagens de voz para a Mony.';
const PEDIDO_CAMERA =
  'O Mony usa a câmera para fotografar comprovantes e ler o QR Code do cupom fiscal.';

export function criarConfigApp(base: ConfigContext['config'], variaveis: Variaveis): ExpoConfig {
  const ambiente = texto(variaveis.APP_ENV) ?? 'development';
  if (!ehAmbiente(ambiente)) {
    throw new Error(`APP_ENV inválido: "${ambiente}". Use development, preview ou production.`);
  }
  const dados = DADOS_POR_AMBIENTE[ambiente];
  const urlApi = texto(variaveis.EXPO_PUBLIC_API_URL) ?? dados.urlApi;
  if (urlApi === undefined) {
    throw new Error(`Defina EXPO_PUBLIC_API_URL para o ambiente ${ambiente}.`);
  }
  const dono = texto(variaveis.EXPO_OWNER) ?? PROJETO_EAS.dono;
  const idProjeto = texto(variaveis.EAS_PROJECT_ID) ?? PROJETO_EAS.id;
  const extra: ConfigPublica & { eas?: { projectId: string } } = {
    ambiente,
    urlApi: urlApi.replace(/\/+$/, ''),
    urlSite: (texto(variaveis.EXPO_PUBLIC_URL_SITE) ?? new URL(urlApi).origin).replace(/\/+$/, ''),
    sentryDsn: texto(variaveis.EXPO_PUBLIC_SENTRY_DSN),
    urlLoja: urlsDaLoja(dados.identificador, texto(variaveis.EXPO_PUBLIC_APP_STORE_ID)),
    googleIdClienteWeb: texto(variaveis.EXPO_PUBLIC_GOOGLE_ID_CLIENTE_WEB),
    googleIdClienteIos: texto(variaveis.EXPO_PUBLIC_GOOGLE_ID_CLIENTE_IOS),
    revenuecatChaveIos: texto(variaveis.EXPO_PUBLIC_REVENUECAT_CHAVE_IOS),
    revenuecatChaveAndroid: texto(variaveis.EXPO_PUBLIC_REVENUECAT_CHAVE_ANDROID),
  };
  if (idProjeto) extra.eas = { projectId: idProjeto };

  return {
    ...base,
    name: dados.nome,
    slug: 'monitorizze',
    ...(dono ? { owner: dono } : {}),
    version: pacote.version,
    scheme: dados.esquema,
    platforms: ['ios', 'android'],
    orientation: 'portrait',
    // O design do cliente é só escuro (T-017).
    userInterfaceStyle: 'dark',
    // Ícone e splash provisórios, tirados do PDF das telas até o cliente mandar o logo original.
    icon: './assets/images/icone.png',
    backgroundColor: COR_FUNDO,
    // O EAS Update só entrega JS compatível com o binário instalado (docs/arquitetura/03).
    runtimeVersion: { policy: 'fingerprint' },
    // No build de desenvolvimento o JS vem do Metro: o EAS Update fica só no preview e na produção.
    updates:
      idProjeto && ambiente !== 'development'
        ? { url: `https://u.expo.dev/${idProjeto}`, enabled: true }
        : { enabled: false },
    ios: {
      bundleIdentifier: dados.identificador,
      supportsTablet: false,
      // Só HTTPS e a criptografia do próprio sistema: sem a pergunta de exportação a cada build no
      // App Store Connect (T-146a).
      config: { usesNonExemptEncryption: false },
      // Entrar com a Apple (T-055b): a App Store exige junto com o Google.
      usesAppleSignIn: true,
    },
    android: {
      package: dados.identificador,
      adaptiveIcon: {
        foregroundImage: './assets/images/icone-android.png',
        monochromeImage: './assets/images/icone-android-mono.png',
        backgroundColor: '#FFFFFF',
      },
      // A agenda do aparelho é só lida (T-085f), mas o WRITE_CALENDAR fica: no Android, o
      // expo-calendar pede leitura e escrita juntas e só libera com as duas (T-085k).
    },
    plugins: [
      'expo-router',
      'expo-apple-authentication',
      // Entrar com Google no iPhone (T-055b): o esquema de URL é o ID do cliente iOS ao contrário.
      ...(extra.googleIdClienteIos
        ? [
            [
              '@react-native-google-signin/google-signin',
              { iosUrlScheme: esquemaUrlGoogle(extra.googleIdClienteIos) },
            ] as [string, object],
          ]
        : []),
      [
        'expo-splash-screen',
        { image: './assets/images/logo-bloco.png', imageWidth: 96, backgroundColor: COR_FUNDO },
      ],
      // Texto do pedido de Face ID no iOS (RN-005: a biometria só libera a sessão guardada).
      ['expo-local-authentication', { faceIDPermission: PEDIDO_FACE_ID }],
      // O cofre fica fora do backup do Android: a chave do Keystore não vai junto, e o valor
      // restaurado em outro aparelho não abriria.
      ['expo-secure-store', { faceIDPermission: PEDIDO_FACE_ID, configureAndroidBackup: true }],
      // Anexos do lançamento (RN-040, T-058): os textos dos pedidos de câmera e fotos no iOS. O
      // microfone vem com o mesmo texto do expo-audio: `false` aqui bloquearia o RECORD_AUDIO no
      // Android e apagaria o texto do iOS, e a mensagem de voz da Mony (T-064) não gravaria.
      [
        'expo-image-picker',
        {
          photosPermission:
            'O Mony usa suas fotos para anexar comprovantes e notas aos lançamentos.',
          cameraPermission: PEDIDO_CAMERA,
          microphonePermission: PEDIDO_MICROFONE,
        },
      ],
      // QR Code do cupom fiscal na Mony (T-066b): só a leitura de código; o microfone com o mesmo
      // texto dos outros, porque o expo-camera também pede o RECORD_AUDIO no Android.
      ['expo-camera', { cameraPermission: PEDIDO_CAMERA, microphonePermission: PEDIDO_MICROFONE }],
      // Mensagem de voz para a Mony (T-064): só com o app aberto, sem áudio em segundo plano.
      [
        'expo-audio',
        {
          microphonePermission: PEDIDO_MICROFONE,
          enableBackgroundPlayback: false,
          enableBackgroundRecording: false,
        },
      ],
      // Agenda do aparelho (T-085f): só a leitura dos compromissos, que ficam no aparelho. Sem os
      // Lembretes do iOS.
      [
        'expo-calendar',
        {
          calendarPermission:
            'O Mony mostra os compromissos da agenda do seu celular junto com os do app.',
          remindersPermission: false,
        },
      ],
      // Push (T-088): a cor do ícone na barra do Android e o push silencioso no iOS
      // (`remote-notification`, para os alarmes, doc 09). Os canais são criados pelo app.
      ['expo-notifications', { color: COR_FUNDO, enableBackgroundRemoteNotifications: true }],
      // Envio de source maps no build do EAS: precisa de SENTRY_AUTH_TOKEN (segredo no EAS) ou
      // SENTRY_DISABLE_AUTO_UPLOAD=true.
      [
        '@sentry/react-native/expo',
        {
          organization: texto(variaveis.SENTRY_ORG),
          project: texto(variaveis.SENTRY_PROJECT) ?? 'mobile',
          url: 'https://sentry.io/',
        },
      ],
    ],
    experiments: {
      reactCompiler: true,
    },
    extra,
  };
}

/** `123-abc.apps.googleusercontent.com` → `com.googleusercontent.apps.123-abc`. */
export function esquemaUrlGoogle(idCliente: string): string {
  return `com.googleusercontent.apps.${idCliente.replace('.apps.googleusercontent.com', '')}`;
}

export default ({ config }: ConfigContext): ExpoConfig => criarConfigApp(config, process.env);

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import Purchases from 'react-native-purchases';

import {
  comprarNaLoja,
  entrarNaLoja,
  gerenciarNaLoja,
  lojaDisponivel,
  pacotesDaLoja,
  sairDaLoja,
} from '@/lib/loja';

// O build com as chaves públicas da RevenueCat (T-166).
jest.mock('@/lib/config', () => {
  const real = jest.requireActual<typeof import('@/lib/config')>('@/lib/config');
  return {
    ...real,
    configApp: {
      ...real.configApp,
      revenuecatChaveIos: 'appl_teste',
      revenuecatChaveAndroid: 'goog_teste',
    },
  };
});

/** O SDK falso (`test/preparar-jest.ts`): cada método é um `jest.fn`. */
const sdk = Purchases as unknown as Record<
  'configure' | 'logIn' | 'logOut' | 'getOfferings' | 'purchasePackage' | 'showManageSubscriptions',
  jest.Mock<(...argumentos: unknown[]) => Promise<unknown>>
>;

const produto = (identificador: string, preco: string, porMes: string | null = null) =>
  ({
    product: { identifier: identificador, priceString: preco, pricePerMonthString: porMes },
  }) as never;

describe('loja do aparelho (T-166)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('entra na RevenueCat com o id do usuário, uma vez só, e troca ao mudar de conta', async () => {
    expect(lojaDisponivel()).toBe(true);
    await entrarNaLoja('u1');
    expect(sdk.configure).toHaveBeenCalledWith({ apiKey: 'appl_teste', appUserID: 'u1' });
    await entrarNaLoja('u1');
    expect(sdk.logIn).not.toHaveBeenCalled();
    await sairDaLoja();
    expect(sdk.logOut).toHaveBeenCalledTimes(1);
    await entrarNaLoja('u2');
    expect(sdk.logIn).toHaveBeenCalledWith('u2');
    expect(sdk.configure).toHaveBeenCalledTimes(1);
  });

  it('os pacotes da oferta atual: um por plano do Mony, com o preço da loja', async () => {
    sdk.getOfferings.mockResolvedValue({
      all: {},
      current: {
        availablePackages: [
          produto('monitorizze_anual', 'R$ 199,90', 'R$ 16,66'),
          produto('monitorizze_mensal:mensal', 'R$ 19,90', 'R$ 19,90'),
          produto('monitorizze_anual', 'R$ 1,00'),
          produto('outro_produto', 'R$ 5,00'),
        ],
      },
    });
    const pacotes = await pacotesDaLoja('u2');
    expect(pacotes.map(({ plano, preco, precoPorMes }) => ({ plano, preco, precoPorMes }))).toEqual(
      [
        { plano: 'anual', preco: 'R$ 199,90', precoPorMes: 'R$ 16,66' },
        { plano: 'mensal', preco: 'R$ 19,90', precoPorMes: null },
      ],
    );
  });

  it('a compra cancelada ou pendente não é erro; outra falha é', async () => {
    const pacote = {
      plano: 'mensal',
      preco: 'R$ 19,90',
      precoPorMes: null,
      pacote: {} as never,
    } as const;
    sdk.purchasePackage.mockResolvedValueOnce({});
    expect(await comprarNaLoja('u2', pacote)).toBe('comprado');
    sdk.purchasePackage.mockRejectedValueOnce({ code: '1' });
    expect(await comprarNaLoja('u2', pacote)).toBe('cancelado');
    sdk.purchasePackage.mockRejectedValueOnce({ code: '20' });
    expect(await comprarNaLoja('u2', pacote)).toBe('pendente');
    sdk.purchasePackage.mockRejectedValueOnce(new Error('sem rede'));
    await expect(comprarNaLoja('u2', pacote)).rejects.toThrow('sem rede');
  });

  it('no iPhone, gerenciar abre as assinaturas da conta da Apple', async () => {
    await gerenciarNaLoja('u2');
    expect(sdk.showManageSubscriptions).toHaveBeenCalledTimes(1);
  });
});

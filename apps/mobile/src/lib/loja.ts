import type { PlanoPago } from '@mony/shared/enums';
import { planoDoProdutoDaLoja } from '@mony/shared/planos';
import { Linking, Platform } from 'react-native';
import Purchases, {
  PURCHASES_ERROR_CODE,
  type PurchasesError,
  type PurchasesPackage,
} from 'react-native-purchases';

import { configApp } from '@/lib/config';

/** Um plano à venda na loja do aparelho, com o preço que a loja mostra (T-166). */
export interface PacoteDaLoja {
  plano: PlanoPago;
  /** O preço com a moeda, como a loja formata ("R$ 199,90"). */
  preco: string;
  /** No anual, quanto dá por mês; `null` quando a loja não diz. */
  precoPorMes: string | null;
  pacote: PurchasesPackage;
}

/** Como terminou a janela de compra da loja. */
export type ResultadoDaCompra = 'comprado' | 'cancelado' | 'pendente';

/** Onde gerenciar as assinaturas da Google Play quando a RevenueCat não manda o endereço. */
const ASSINATURAS_GOOGLE_PLAY = 'https://play.google.com/store/account/subscriptions';

let configurada = false;
let usuarioNaLoja: string | null = null;

/** A chave pública da RevenueCat da plataforma; sem ela, o build não vende (T-166). */
function chaveDaLoja(): string | undefined {
  if (Platform.OS === 'ios') return configApp.revenuecatChaveIos;
  if (Platform.OS === 'android') return configApp.revenuecatChaveAndroid;
  return undefined;
}

/** O build sabe falar com a loja (tem a chave da RevenueCat da plataforma). */
export function lojaDisponivel(): boolean {
  return chaveDaLoja() !== undefined;
}

/**
 * A loja passa a saber quem é a pessoa: o id do usuário do Mony é o id na RevenueCat, e é por ele
 * que o servidor lê a assinatura. Repetir com o mesmo id não faz nada (a sessão renova a cada 15 min).
 */
export async function entrarNaLoja(usuarioId: string): Promise<void> {
  const apiKey = chaveDaLoja();
  if (apiKey === undefined || usuarioNaLoja === usuarioId) return;
  if (!configurada) {
    Purchases.configure({ apiKey, appUserID: usuarioId });
    configurada = true;
  } else {
    await Purchases.logIn(usuarioId);
  }
  usuarioNaLoja = usuarioId;
}

/** Ao sair da conta: a próxima pessoa no aparelho não herda as compras desta. */
export async function sairDaLoja(): Promise<void> {
  if (!configurada || usuarioNaLoja === null) return;
  usuarioNaLoja = null;
  await Purchases.logOut().catch(() => undefined);
}

/** Os planos que a loja vende agora (a oferta atual da RevenueCat), um por plano. */
export async function pacotesDaLoja(usuarioId: string): Promise<PacoteDaLoja[]> {
  await entrarNaLoja(usuarioId);
  const ofertas = await Purchases.getOfferings();
  const pacotes: PacoteDaLoja[] = [];
  for (const pacote of ofertas.current?.availablePackages ?? []) {
    const plano = planoDoProdutoDaLoja(pacote.product.identifier);
    if (plano === null || pacotes.some((item) => item.plano === plano)) continue;
    pacotes.push({
      plano,
      preco: pacote.product.priceString,
      precoPorMes: plano === 'anual' ? pacote.product.pricePerMonthString : null,
      pacote,
    });
  }
  return pacotes;
}

const codigoDoErro = (erro: unknown) =>
  typeof erro === 'object' && erro !== null && 'code' in erro
    ? (erro as PurchasesError).code
    : undefined;

/** Abre a janela de compra da loja. Quem decide se pagou é o servidor (`/assinatura/sincronizar`). */
export async function comprarNaLoja(
  usuarioId: string,
  pacote: PacoteDaLoja,
): Promise<ResultadoDaCompra> {
  await entrarNaLoja(usuarioId);
  try {
    await Purchases.purchasePackage(pacote.pacote);
    return 'comprado';
  } catch (erro) {
    const codigo = codigoDoErro(erro);
    if (codigo === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return 'cancelado';
    // "Pedir para comprar" ou cobrança que a loja ainda aprova: o plano chega pelo webhook.
    if (codigo === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) return 'pendente';
    throw erro;
  }
}

/** Traz de volta, para esta conta, as compras feitas com a conta da loja deste aparelho. */
export async function restaurarNaLoja(usuarioId: string): Promise<void> {
  await entrarNaLoja(usuarioId);
  await Purchases.restorePurchases();
}

/** Abre as assinaturas da conta da loja: lá a pessoa troca de plano ou cancela. */
export async function gerenciarNaLoja(usuarioId: string): Promise<void> {
  await entrarNaLoja(usuarioId);
  if (Platform.OS === 'ios') {
    await Purchases.showManageSubscriptions();
    return;
  }
  const { managementURL } = await Purchases.getCustomerInfo();
  await Linking.openURL(managementURL ?? ASSINATURAS_GOOGLE_PLAY);
}

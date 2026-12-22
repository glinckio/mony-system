import {
  getSituacaoAssinaturasQueryKey,
  getUsoAssinaturaQueryKey,
  portalAssinaturas,
  sincronizarAssinaturas,
} from '@mony/api-client';
import type { OrigemAssinatura, SituacaoAssinaturaPaga } from '@mony/shared/planos';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { esquemaDoApp, linkDoApp } from '@/lib/config';
import {
  comprarNaLoja,
  gerenciarNaLoja,
  lojaDisponivel,
  type PacoteDaLoja,
  pacotesDaLoja,
  restaurarNaLoja,
} from '@/lib/loja';
import { useSessao } from '@/stores/sessao';

/**
 * Para onde a Stripe devolve a pessoa: a API (`/v1/assinatura/retorno`) redireciona para
 * `mony://planos?checkout=…`, e o navegador do app fecha ao ver esse endereço (doc 10). Só o portal
 * de quem assinou pela Stripe antes da T-166 ainda usa.
 */
export const URL_RETORNO_COBRANCA = 'mony://planos';

/** A volta no esquema deste build (T-085m): o de desenvolvimento é `mony-dev://planos`. */
const retornoDoApp = () => linkDoApp(URL_RETORNO_COBRANCA);

/** De quanto em quanto tempo o app pede ao servidor para conferir a compra na loja. */
export const INTERVALO_CONFIRMACAO_MS = 1_500;
/** Quantas vezes confere (30 s) antes de dizer que a confirmação está demorando. */
export const TENTATIVAS_CONFIRMACAO = 20;

/**
 * `abrindo`: a janela da loja está aberta; `confirmando`: a pessoa comprou e o servidor confere na
 * RevenueCat (RN-128); `pago`: liberado; `pendente`: a loja ainda aprova o pagamento ("pedir para
 * comprar"); `demorando`: comprou, mas a liberação não chegou nos 30 s.
 */
export type EtapaAssinatura =
  'parado' | 'abrindo' | 'confirmando' | 'pago' | 'pendente' | 'demorando';

const esperar = (ms: number) =>
  new Promise<void>((resolver) => {
    setTimeout(resolver, ms);
  });

const ehPago = (situacao: SituacaoAssinaturaPaga) =>
  situacao.plano === 'mensal' || situacao.plano === 'anual';

/** A loja que vende neste aparelho: uma assinatura de outra loja se gerencia lá. */
export const LOJA_DO_APARELHO: OrigemAssinatura | null =
  Platform.OS === 'ios' ? 'app_store' : Platform.OS === 'android' ? 'play_store' : null;

function useMontado() {
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);
  // Função, e não `montado.current` direto: o valor muda entre os `await`.
  return () => montado.current;
}

/**
 * Pede ao servidor para ler a compra na loja (`POST /assinatura/sincronizar`) e atualiza as telas
 * que mostram o plano. `true` quando o plano pago já vale.
 */
function useSincronizar() {
  const cliente = useQueryClient();
  return async (): Promise<boolean> => {
    const situacao = await sincronizarAssinaturas();
    cliente.setQueryData(getSituacaoAssinaturasQueryKey(), situacao);
    if (!ehPago(situacao)) return false;
    await cliente.invalidateQueries({ queryKey: getUsoAssinaturaQueryKey() });
    return true;
  };
}

/**
 * Os planos à venda na loja do aparelho (T-166), com o preço da loja. Sem a chave da loja no build,
 * nada (a tela diz que a assinatura não está disponível).
 */
export function usePacotesDaLoja() {
  const usuarioId = useSessao((estado) => estado.usuario?.id ?? null);
  return useQuery({
    queryKey: ['loja', 'pacotes', usuarioId],
    queryFn: () => pacotesDaLoja(usuarioId ?? ''),
    enabled: lojaDisponivel() && usuarioId !== null,
    staleTime: 5 * 60_000,
  });
}

/**
 * Assinar (T-166): abre a janela de compra da loja e, comprado, pede ao servidor para conferir na
 * RevenueCat até o plano pago aparecer (RN-128). Quem decide se pagou é o servidor; a loja só diz
 * quando perguntar. Fechar a janela sem comprar não muda nada.
 */
export function useAssinar() {
  const usuarioId = useSessao((estado) => estado.usuario?.id ?? null);
  const sincronizar = useSincronizar();
  const [etapa, definirEtapa] = useState<EtapaAssinatura>('parado');
  const [erro, definirErro] = useState<Error | null>(null);
  const ativo = useMontado();

  async function assinar(pacote: PacoteDaLoja) {
    if (usuarioId === null) return;
    definirErro(null);
    definirEtapa('abrindo');
    try {
      const resultado = await comprarNaLoja(usuarioId, pacote);
      if (!ativo()) return;
      if (resultado !== 'comprado') {
        definirEtapa(resultado === 'pendente' ? 'pendente' : 'parado');
        return;
      }
      definirEtapa('confirmando');
      for (let tentativa = 0; tentativa < TENTATIVAS_CONFIRMACAO; tentativa += 1) {
        if (await sincronizar()) {
          if (ativo()) definirEtapa('pago');
          return;
        }
        await esperar(INTERVALO_CONFIRMACAO_MS);
        if (!ativo()) return;
      }
      definirEtapa('demorando');
    } catch (falha) {
      if (!ativo()) return;
      definirErro(falha instanceof Error ? falha : new Error(String(falha)));
      definirEtapa('parado');
    }
  }

  return { etapa, erro, assinar: (pacote: PacoteDaLoja) => void assinar(pacote) };
}

/** `restaurado`: a assinatura voltou; `nada`: a conta da loja não tem assinatura do Mony. */
export type ResultadoRestaurar = 'restaurado' | 'nada' | 'erro';

/**
 * Restaurar compras (exigido pela Apple): traz para esta conta a assinatura feita com a conta da
 * loja do aparelho (outro aparelho, app reinstalado) e pede ao servidor para conferir.
 */
export function useRestaurar() {
  const usuarioId = useSessao((estado) => estado.usuario?.id ?? null);
  const sincronizar = useSincronizar();
  const [restaurando, definirRestaurando] = useState(false);
  const [resultado, definirResultado] = useState<ResultadoRestaurar | null>(null);
  const ativo = useMontado();

  async function restaurar() {
    if (usuarioId === null) return;
    definirResultado(null);
    definirRestaurando(true);
    try {
      await restaurarNaLoja(usuarioId);
      const pago = await sincronizar();
      if (ativo()) definirResultado(pago ? 'restaurado' : 'nada');
    } catch {
      if (ativo()) definirResultado('erro');
    } finally {
      if (ativo()) definirRestaurando(false);
    }
  }

  return { restaurar: () => void restaurar(), restaurando, resultado };
}

/**
 * Gerenciar a assinatura: na loja do aparelho, as assinaturas da conta da loja (T-166); na Stripe
 * (quem assinou antes da T-166), o portal. Na volta, busca o plano de novo, porque a mudança chega
 * pelo webhook.
 */
export function useGerenciar(origem: OrigemAssinatura | null) {
  const usuarioId = useSessao((estado) => estado.usuario?.id ?? null);
  const cliente = useQueryClient();
  const [abrindo, definirAbrindo] = useState(false);
  const [erro, definirErro] = useState(false);

  async function abrir() {
    if (usuarioId === null) return;
    definirErro(false);
    definirAbrindo(true);
    try {
      if (origem === 'stripe') {
        const { url } = await portalAssinaturas({ esquema: esquemaDoApp() });
        await WebBrowser.openAuthSessionAsync(url, retornoDoApp());
      } else {
        await gerenciarNaLoja(usuarioId);
      }
      await Promise.all([
        cliente.invalidateQueries({ queryKey: getSituacaoAssinaturasQueryKey() }),
        cliente.invalidateQueries({ queryKey: getUsoAssinaturaQueryKey() }),
      ]);
    } catch {
      definirErro(true);
    } finally {
      definirAbrindo(false);
    }
  }

  return { abrir: () => void abrir(), abrindo, erro };
}

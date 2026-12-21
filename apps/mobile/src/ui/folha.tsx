import { type ReactNode, useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BotaoIcone } from './botao-icone';
import { EvitaTeclado } from './teclado';
import { Texto } from './texto';
import { espacos } from './tokens';

export interface PropsFolha {
  visivel: boolean;
  titulo: string;
  aoFechar: () => void;
  children: ReactNode;
  /** Fica fixo embaixo, fora da rolagem (ex.: "Limpar" e "Aplicar"). */
  rodape?: ReactNode;
  /**
   * Quando a folha terminou de sumir (no iPhone; no Android não há aviso). Junto com o
   * `useDepoisDeFechar`, para abrir a galeria, o PDF ou outro modal só depois dela (T-164).
   */
  aoSumir?: () => void;
  testID?: string;
}

/** Se o aviso de que a folha sumiu não vier, a ação sai assim mesmo depois deste tempo. */
export const ESPERA_MAXIMA_FOLHA_MS = 1000;

/**
 * T-164: no iPhone, a galeria, o seletor de PDF e outro modal abrem por cima da tela do topo; logo
 * depois de fechar a folha, essa tela ainda é ela saindo, e o sistema não abre nada (a galeria do
 * Perfil "não abria"). `depois(acao)` guarda a ação até a folha sumir (o `aoSumir`, passado à
 * `Folha`), com uma espera máxima de reserva; no Android a ação sai na hora.
 */
export function useDepoisDeFechar(): { depois: (acao: () => void) => void; aoSumir: () => void } {
  const pendente = useRef<(() => void) | null>(null);
  const reserva = useRef<ReturnType<typeof setTimeout> | null>(null);

  const aoSumir = useCallback(() => {
    if (reserva.current !== null) clearTimeout(reserva.current);
    reserva.current = null;
    const acao = pendente.current;
    pendente.current = null;
    acao?.();
  }, []);

  useEffect(
    () => () => {
      if (reserva.current !== null) clearTimeout(reserva.current);
    },
    [],
  );

  const depois = useCallback(
    (acao: () => void) => {
      if (Platform.OS !== 'ios') {
        acao();
        return;
      }
      pendente.current = acao;
      if (reserva.current !== null) clearTimeout(reserva.current);
      reserva.current = setTimeout(aoSumir, ESPERA_MAXIMA_FOLHA_MS);
    },
    [aoSumir],
  );

  return { depois, aoSumir };
}

/**
 * Folha que sobe de baixo (bottom sheet, doc 04): filtros, escolhas e confirmações. Fecha pelo X,
 * tocando no véu ou pelo voltar do Android.
 */
export function Folha({
  visivel,
  titulo,
  aoFechar,
  children,
  rodape,
  aoSumir,
  testID,
}: PropsFolha) {
  const { t } = useTranslation();
  const { bottom } = useSafeAreaInsets();
  return (
    <Modal
      visible={visivel}
      transparent
      animationType="slide"
      onRequestClose={aoFechar}
      onDismiss={aoSumir}
      statusBarTranslucent
    >
      {/* T-017a: a folha sobe com o teclado, e o campo e o botão de baixo ficam à vista. */}
      <EvitaTeclado className="flex-1 justify-end">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('ui.fechar')}
          onPress={aoFechar}
          className="bg-veu"
          style={StyleSheet.absoluteFill}
        />
        <View
          accessibilityViewIsModal
          testID={testID}
          className="rounded-t-lg bg-superficie"
          style={{ maxHeight: '88%', paddingBottom: Math.max(bottom, espacos['4']) }}
        >
          <View className="flex-row items-center gap-2 pb-2 pl-5 pr-2 pt-3">
            <Texto variante="titulo" accessibilityRole="header" className="flex-1">
              {titulo}
            </Texto>
            <BotaoIcone icone="x" rotulo={t('ui.fechar')} aoPressionar={aoFechar} />
          </View>
          <ScrollView
            contentContainerClassName="gap-4 px-5 pb-4"
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {rodape ? <View className="gap-2 px-5 pt-2">{rodape}</View> : null}
        </View>
      </EvitaTeclado>
    </Modal>
  );
}

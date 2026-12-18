import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

/**
 * Puxar para atualizar (`RefreshControl`): o indicador liga só quando a pessoa puxa, e desliga
 * quando a busca termina ou ao sair da tela. As buscas que o app faz sozinho (a Mony respondeu, o
 * app voltou ao primeiro plano) não o ligam: no iPhone, ligar o indicador com a aba escondida
 * empurra o conteúdo para baixo, e a tela volta travada assim (T-053a).
 */
export function usePuxarParaAtualizar(buscar: () => Promise<unknown>): {
  refreshing: boolean;
  onRefresh: () => void;
} {
  const [puxando, definirPuxando] = useState(false);

  useFocusEffect(
    useCallback(
      () => () => {
        definirPuxando(false);
      },
      [],
    ),
  );

  return {
    refreshing: puxando,
    onRefresh: () => {
      definirPuxando(true);
      void buscar().finally(() => {
        definirPuxando(false);
      });
    },
  };
}

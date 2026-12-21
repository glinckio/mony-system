import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { mensagemDeErro } from '@/lib/formularios';
import { Avatar, Botao, Folha, Icone, Texto, useDepoisDeFechar } from '@/ui';
import { cores } from '@/ui/tokens';

import { useEnviarFotoPerfil, useFotoPerfil, useRemoverFotoPerfil } from '../hooks/use-perfil';
import { escolherFotoPerfil, FalhaFoto, type OrigemFoto } from '../lib/foto-perfil';

/**
 * A foto no topo do Perfil (T-162): tocar abre a folha com [Tirar foto], [Escolher da galeria] e,
 * com foto, [Remover foto]. O ícone da câmera no canto mostra que dá para mudar.
 */
export function FotoDoPerfil({ nome }: { nome: string }) {
  const { t } = useTranslation();
  const foto = useFotoPerfil();
  const enviar = useEnviarFotoPerfil();
  const remover = useRemoverFotoPerfil();
  const [escolhendo, definirEscolhendo] = useState(false);
  const [erro, definirErro] = useState<string | null>(null);
  const { depois, aoSumir } = useDepoisDeFechar();
  const ocupada = enviar.isPending || remover.isPending;

  const textoDaFalha = (falha: unknown, padrao: 'envio' | 'remover') =>
    falha instanceof FalhaFoto
      ? t(`mais.foto.erros.${falha.motivo}`)
      : mensagemDeErro(falha, t(`mais.foto.erros.${padrao}`));

  async function trocar(origem: OrigemFoto) {
    let uri: string | null;
    try {
      uri = await escolherFotoPerfil(origem);
    } catch (falha) {
      definirErro(textoDaFalha(falha, 'envio'));
      return;
    }
    if (uri === null) return;
    enviar.mutate(uri, {
      onError: (falha) => {
        definirErro(textoDaFalha(falha, 'envio'));
      },
    });
  }

  /** Fecha a folha; a câmera ou a galeria só abre quando ela sumiu (T-164). */
  function escolher(origem: OrigemFoto) {
    definirEscolhendo(false);
    definirErro(null);
    depois(() => void trocar(origem));
  }

  function tirar() {
    definirEscolhendo(false);
    definirErro(null);
    remover.mutate(undefined, {
      onError: (falha) => {
        definirErro(textoDaFalha(falha, 'remover'));
      },
    });
  }

  return (
    <View className="items-center gap-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('mais.foto.mudar')}
        accessibilityState={{ busy: ocupada, disabled: ocupada }}
        disabled={ocupada}
        onPress={() => {
          definirEscolhendo(true);
        }}
        className="active:opacity-70"
      >
        <Avatar nome={nome} tamanho={64} foto={foto} />
        <View className="absolute -bottom-1 -right-1 h-6 w-6 items-center justify-center rounded-total border border-vidro-forte bg-superficie">
          {ocupada ? (
            <ActivityIndicator size="small" color={cores.texto} />
          ) : (
            <Icone nome="camera" tamanho={13} cor={cores.texto} />
          )}
        </View>
      </Pressable>
      {erro === null ? null : (
        <Texto
          variante="corpo-sm"
          cor="perigo"
          className="text-center"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {erro}
        </Texto>
      )}
      <Folha
        visivel={escolhendo}
        titulo={t('mais.foto.titulo')}
        aoFechar={() => {
          definirEscolhendo(false);
        }}
        aoSumir={aoSumir}
      >
        <View className="gap-2">
          <Botao
            variante="secundaria"
            icone="camera"
            larguraTotal
            titulo={t('mais.foto.camera')}
            aoPressionar={() => {
              escolher('camera');
            }}
          />
          <Botao
            variante="secundaria"
            icone="image"
            larguraTotal
            titulo={t('mais.foto.galeria')}
            aoPressionar={() => {
              escolher('galeria');
            }}
          />
          {foto === null ? null : (
            <Botao
              variante="perigo"
              icone="trash"
              larguraTotal
              titulo={t('mais.foto.remover')}
              aoPressionar={tirar}
            />
          )}
        </View>
      </Folha>
    </View>
  );
}

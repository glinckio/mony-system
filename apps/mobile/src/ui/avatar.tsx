import { useState } from 'react';
import { Image, View } from 'react-native';

import { iniciais } from '@/lib/nomes';

import { Texto } from './texto';
import type { VarianteTexto } from './tokens';

export interface PropsAvatar {
  nome: string;
  /** Diâmetro em pt. */
  tamanho?: number;
  /** URL da foto de perfil (T-162). Sem ela, ou se ela não carregar, as iniciais. */
  foto?: string | null;
}

const VARIANTE: { ate: number; variante: VarianteTexto }[] = [
  { ate: 48, variante: 'corpo-sm' },
  { ate: 64, variante: 'titulo' },
  { ate: Infinity, variante: 'titulo-lg' },
];

/**
 * O avatar do design (Início, aba Mais e Perfil): a foto de perfil, ou as iniciais num círculo azul,
 * como "LM".
 */
export function Avatar({ nome, tamanho = 44, foto = null }: PropsAvatar) {
  const variante = VARIANTE.find(({ ate }) => tamanho <= ate)?.variante ?? 'corpo-sm';
  // A URL que não carregou (vencida ou sem rede) volta às iniciais até chegar outra.
  const [falhou, definirFalhou] = useState<string | null>(null);
  return (
    <View
      className="items-center justify-center overflow-hidden rounded-total border border-vidro-forte bg-primaria-forte"
      style={{ width: tamanho, height: tamanho }}
    >
      {foto !== null && foto !== falhou ? (
        <Image
          testID="avatar-foto"
          source={{ uri: foto }}
          style={{ width: tamanho, height: tamanho }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          onError={() => {
            definirFalhou(foto);
          }}
        />
      ) : (
        <Texto variante={variante} className="font-negrito">
          {iniciais(nome)}
        </Texto>
      )}
    </View>
  );
}

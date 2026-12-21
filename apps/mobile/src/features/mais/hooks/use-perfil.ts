import {
  atualizarPerfilUsuarios,
  getPerfilUsuariosQueryKey,
  removerFotoUsuarios,
  usePerfilUsuarios,
} from '@mony/api-client';
import type { DadosAtualizacaoPerfil, Perfil } from '@mony/shared/usuario';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useSessao } from '@/stores/sessao';

import { enviarFotoPerfil } from '../lib/foto-perfil';

/** O perfil de quem está logado (`GET /me`). */
export function usePerfil() {
  return usePerfilUsuarios();
}

/** `PATCH /me`: só o que mudou. O nome novo também vai para a sessão (as iniciais do app). */
export function useAtualizarPerfil() {
  const cliente = useQueryClient();
  const mudarNome = useSessao((estado) => estado.mudarNome);
  return useMutation({
    mutationFn: (dados: DadosAtualizacaoPerfil) => atualizarPerfilUsuarios(dados),
    onSuccess: (perfil) => {
      cliente.setQueryData(getPerfilUsuariosQueryKey(), perfil);
      mudarNome(perfil.nome);
    },
  });
}

/** A foto do perfil (T-162), para o avatar; sem foto, ou antes de o perfil chegar, `null`. */
export function useFotoPerfil(): string | null {
  return usePerfil().data?.fotoUrl ?? null;
}

/** O perfil que a API devolveu vira o do cache: o avatar muda em todas as telas. */
function useGravarPerfil() {
  const cliente = useQueryClient();
  return (perfil: Perfil) => {
    cliente.setQueryData(getPerfilUsuariosQueryKey(), perfil);
  };
}

/** T-162: envia a foto escolhida (já recortada) e a põe no perfil. */
export function useEnviarFotoPerfil() {
  const gravar = useGravarPerfil();
  return useMutation({ mutationFn: enviarFotoPerfil, onSuccess: gravar });
}

/** `DELETE /me/foto`: o avatar volta às iniciais. */
export function useRemoverFotoPerfil() {
  const gravar = useGravarPerfil();
  return useMutation({ mutationFn: () => removerFotoUsuarios(), onSuccess: gravar });
}

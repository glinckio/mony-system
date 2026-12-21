import { confirmarFotoUsuarios, prepararFotoUsuarios } from '@mony/api-client';
import { type Perfil, TAMANHO_MAXIMO_FOTO_PERFIL } from '@mony/shared/usuario';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { enviarDireto } from '@/lib/envio-direto';

/** A foto de perfil vai quadrada e pequena (T-162): 512 px cobrem o avatar em qualquer tela. */
export const LADO_FOTO_PERFIL = 512;

export type OrigemFoto = 'camera' | 'galeria';

export type MotivoFalhaFoto = 'semPermissao' | 'grande' | 'envio';

export class FalhaFoto extends Error {
  constructor(readonly motivo: MotivoFalhaFoto) {
    super(motivo);
    this.name = 'FalhaFoto';
  }
}

/** O centro da foto, recortado em quadrado se ainda não for, reduzido e salvo em JPEG. */
async function quadrada(foto: ImagePicker.ImagePickerAsset): Promise<string> {
  const contexto = ImageManipulator.manipulate(foto.uri);
  const lado = Math.min(foto.width, foto.height);
  if (foto.width !== foto.height) {
    contexto.crop({
      originX: Math.floor((foto.width - lado) / 2),
      originY: Math.floor((foto.height - lado) / 2),
      width: lado,
      height: lado,
    });
  }
  if (lado > LADO_FOTO_PERFIL) {
    contexto.resize({ width: LADO_FOTO_PERFIL, height: LADO_FOTO_PERFIL });
  }
  const imagem = await contexto.renderAsync();
  const salva = await imagem.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
  return salva.uri;
}

/**
 * Câmera ou galeria, com o recorte quadrado do sistema; devolve a foto pronta para enviar, ou
 * `null` se a pessoa desistiu. A galeria não pede permissão (o seletor do sistema não precisa).
 */
export async function escolherFotoPerfil(origem: OrigemFoto): Promise<string | null> {
  if (origem === 'camera') {
    const permissao = await ImagePicker.requestCameraPermissionsAsync();
    if (!permissao.granted) throw new FalhaFoto('semPermissao');
  }
  const opcoes: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 1,
    allowsEditing: true,
    aspect: [1, 1],
  };
  const resultado =
    origem === 'camera'
      ? await ImagePicker.launchCameraAsync(opcoes)
      : await ImagePicker.launchImageLibraryAsync(opcoes);
  const foto = resultado.canceled ? undefined : resultado.assets[0];
  return foto ? quadrada(foto) : null;
}

/**
 * Envia direto ao S3 (`POST /me/foto` e o `PUT` na URL assinada) e confirma (`PUT /me/foto`): a API
 * confere a foto e devolve o perfil com ela.
 */
export async function enviarFotoPerfil(uri: string): Promise<Perfil> {
  const local = new File(uri);
  const tamanho = local.size;
  if (tamanho > TAMANHO_MAXIMO_FOTO_PERFIL) throw new FalhaFoto('grande');
  const envio = await prepararFotoUsuarios({ tamanho });
  if (!(await enviarDireto(local, envio, 'foto de perfil'))) throw new FalhaFoto('envio');
  return confirmarFotoUsuarios({ id: envio.id });
}

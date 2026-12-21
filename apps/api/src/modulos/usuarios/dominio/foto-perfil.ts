/**
 * Onde ficam as fotos de perfil no S3 (T-162): numa pasta da pessoa, como os anexos (doc 11), com
 * um nome novo a cada foto para o app não mostrar a antiga do cache.
 */
export const pastaDasFotos = (usuarioId: string): string => `usuarios/${usuarioId}/perfil/`;

export const chaveDaFoto = (usuarioId: string, id: string): string =>
  `${pastaDasFotos(usuarioId)}${id}.jpg`;

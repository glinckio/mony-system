import { createFileRoute } from '@tanstack/react-router';

import { PaginaDocumento } from '@/legal/pagina-documento';
import { SUPORTE } from '@/legal/suporte';

/** Suporte, pública (T-146e): a URL de suporte da App Store e do Google Play. */
export const Route = createFileRoute('/suporte')({
  component: () => <PaginaDocumento documento={SUPORTE} />,
});

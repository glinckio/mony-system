-- T-166: assinaturas compradas nas lojas pela RevenueCat.
-- CreateEnum
CREATE TYPE "loja_assinatura" AS ENUM ('app_store', 'play_store');

-- AlterEnum
ALTER TYPE "provedor_webhook" ADD VALUE 'revenuecat';

-- AlterTable
ALTER TABLE "assinaturas" ADD COLUMN     "loja" "loja_assinatura",
ADD COLUMN     "loja_produto_id" TEXT,
ADD COLUMN     "loja_assinatura_id" TEXT;

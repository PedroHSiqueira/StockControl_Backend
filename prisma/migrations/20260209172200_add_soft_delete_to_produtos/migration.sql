-- AlterTable
ALTER TABLE "produtos" ADD COLUMN     "arquivado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ativo" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "dataArquivamento" TIMESTAMP(3),
ADD COLUMN     "motivoArquivamento" VARCHAR(255),
ADD COLUMN     "usuarioArquivouId" VARCHAR(36);

-- CreateTable
CREATE TABLE "historico_produtos" (
    "id" VARCHAR(36) NOT NULL,
    "produtoId" INTEGER NOT NULL,
    "nome" VARCHAR(60) NOT NULL,
    "descricao" VARCHAR(255) NOT NULL,
    "preco" DOUBLE PRECISION NOT NULL,
    "quantidadeMin" INTEGER NOT NULL,
    "foto" VARCHAR(255),
    "categoriaId" VARCHAR(36),
    "fornecedorId" VARCHAR(36),
    "empresaId" VARCHAR(36),
    "motivo" VARCHAR(100) NOT NULL,
    "detalhes" VARCHAR(500),
    "usuarioId" VARCHAR(36) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historico_produtos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "historico_produtos_produtoId_createdAt_idx" ON "historico_produtos"("produtoId", "createdAt");

-- CreateIndex
CREATE INDEX "produtos_ativo_arquivado_empresaId_idx" ON "produtos"("ativo", "arquivado", "empresaId");

-- AddForeignKey
ALTER TABLE "produtos" ADD CONSTRAINT "produtos_usuarioArquivouId_fkey" FOREIGN KEY ("usuarioArquivouId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historico_produtos" ADD CONSTRAINT "historico_produtos_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

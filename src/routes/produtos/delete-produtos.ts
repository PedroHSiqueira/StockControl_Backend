import { FastifyInstance } from "fastify";
import { prisma } from "../../lib/prisma";
import { usuarioTemPermissao } from "../../lib/permissaoUtils";
import { ProdutoService } from "../../lib/produto-service";
import { UnauthorizedError } from "../../exceptions/UnauthorizedException";
import { AccessDeniedException } from "../../exceptions/AccessDeniedException";
import { ProductNotFoundException } from "../../exceptions/ProductNotFound";
import { calcularSaldoProduto } from "../../lib/estoqueUtils";

export async function deleteProduto(app: FastifyInstance) {
  app.get("/produtos/:id/vinculacoes", async (request, reply) => {
    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });

      const userId = request.headers["user-id"] as string;
      if (!userId) {
        throw new UnauthorizedError("Usuário não autenticado");
      }

      const temPermissao = await usuarioTemPermissao(userId, "produtos_visualizar");
      if (!temPermissao) {
        throw new AccessDeniedException("Acesso negado. Permissão necessária: produtos_visualizar");
      }

      const { id } = request.params as { id: string };
      const produtoId = parseInt(id);

      if (isNaN(produtoId)) {
        return reply.status(400).send({ mensagem: "ID do produto inválido" });
      }

      const produto = await prisma.produto.findUnique({
        where: { id: produtoId },
        select: { nome: true, empresaId: true }
      });

      if (!produto) {
        throw new ProductNotFoundException("Produto não encontrado");
      }

      const usuario = await prisma.usuario.findUnique({
        where: { id: userId },
        select: { empresaId: true },
      });

      if (!usuario || usuario.empresaId !== produto.empresaId) {
        throw new UnauthorizedError("Usuário não autorizado");
      }

      const vinculacoes = await ProdutoService.verificarVinculacoes(produtoId);

      return reply.send({
        produto: {
          id: produtoId,
          nome: produto.nome
        },
        ...vinculacoes,
        acoesPossiveis: {
          podeExcluir: vinculacoes.podeExcluir,
          podeArquivar: true,
          podeRestaurar: false 
        }
      });
    } catch (error: any) {
      if (error instanceof UnauthorizedError) return reply.status(401).send({ error: error.message });
      if (error instanceof AccessDeniedException) return reply.status(403).send({ error: error.message });
      if (error instanceof ProductNotFoundException) return reply.status(404).send({ error: error.message });

      return reply.status(500).send({ mensagem: "Erro interno no servidor" });
    }
  });


  app.post("/produtos/:id/arquivar", async (request, reply) => {
    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });

      const userId = request.headers["user-id"] as string;
      if (!userId) {
        throw new UnauthorizedError("Usuário não autenticado");
      }

      const temPermissao = await usuarioTemPermissao(userId, "produtos_excluir");
      if (!temPermissao) {
        throw new AccessDeniedException("Acesso negado. Permissão necessária: produtos_excluir");
      }

      const { id } = request.params as { id: string };
      const produtoId = parseInt(id);
      const { motivo } = request.body as { motivo?: string };

      if (isNaN(produtoId)) {
        return reply.status(400).send({ mensagem: "ID do produto inválido" });
      }

      const produto = await prisma.produto.findUnique({
        where: { id: produtoId },
        select: { empresaId: true }
      });

      if (!produto) {
        throw new ProductNotFoundException("Produto não encontrado");
      }

      const usuario = await prisma.usuario.findUnique({
        where: { id: userId },
        select: { empresaId: true },
      });

      if (!usuario || usuario.empresaId !== produto.empresaId) {
        throw new UnauthorizedError("Usuário não autorizado");
      }

      const produtoArquivado = await ProdutoService.arquivarProduto(produtoId, userId, motivo);

      return reply.status(200).send({
        success: true,
        mensagem: "Produto arquivado com sucesso",
        produto: produtoArquivado
      });
    } catch (error: any) {
      if (error instanceof UnauthorizedError) return reply.status(401).send({ error: error.message });
      if (error instanceof AccessDeniedException) return reply.status(403).send({ error: error.message });
      if (error instanceof ProductNotFoundException) return reply.status(404).send({ error: error.message });

      if (error.message.includes('já está arquivado')) {
        return reply.status(400).send({ error: error.message });
      }

      return reply.status(500).send({ mensagem: "Erro interno no servidor" });
    }
  });


  app.delete("/produtos/:id", async (request, reply) => {
    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });

      const userId = request.headers["user-id"] as string;
      if (!userId) {
        throw new UnauthorizedError("Usuário não autenticado");
      }

      const temPermissao = await usuarioTemPermissao(userId, "produtos_excluir");
      if (!temPermissao) {
        throw new AccessDeniedException("Acesso negado. Permissão necessária: produtos_excluir");
      }

      const { id } = request.params as { id: string };
      const produtoId = parseInt(id);

      if (isNaN(produtoId)) {
        return reply.status(400).send({ mensagem: "ID do produto inválido" });
      }

      const produto = await prisma.produto.findUnique({
        where: { id: produtoId },
        select: { nome: true, empresaId: true }
      });

      if (!produto) {
        throw new ProductNotFoundException("Produto não encontrado");
      }

      const usuario = await prisma.usuario.findUnique({
        where: { id: userId },
        select: { empresaId: true },
      });

      if (!usuario || usuario.empresaId !== produto.empresaId) {
        throw new UnauthorizedError("Usuário não autorizado");
      }

      const vinculacoes = await ProdutoService.verificarVinculacoes(produtoId);

      if (!vinculacoes.podeExcluir) {
        return reply.status(409).send({
          success: false,
          mensagem: "Não é possível excluir este produto pois ele possui vinculações ativas",
          detalhes: {
            produto: produto.nome,
            vinculacoes: vinculacoes.vinculacoes.map(v => ({
              tipo: v.tipo,
              quantidade: v.quantidade
            })),
            totalVinculacoes: vinculacoes.totalVinculacoes
          },
          sugestao: "Use a rota POST /produtos/:id/arquivar para arquivar o produto mantendo o histórico"
        });
      }

      const produtoExcluido = await ProdutoService.excluirProduto(produtoId, userId);

      return reply.status(200).send({
        success: true,
        mensagem: "Produto excluído permanentemente com sucesso",
        produto: produtoExcluido,
        motivo: "Produto não possuía nenhuma vinculação ativa"
      });
    } catch (error: any) {
      if (error instanceof UnauthorizedError) return reply.status(401).send({ error: error.message });
      if (error instanceof AccessDeniedException) return reply.status(403).send({ error: error.message });
      if (error instanceof ProductNotFoundException) return reply.status(404).send({ error: error.message });

      if (error.message.includes('Não é possível excluir produto')) {
        return reply.status(409).send({ 
          error: error.message,
          code: "PRODUCT_HAS_LINKAGES"
        });
      }

      return reply.status(500).send({ mensagem: "Erro interno no servidor" });
    }
  });


  app.post("/produtos/:id/restaurar", async (request, reply) => {
    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });

      const userId = request.headers["user-id"] as string;
      if (!userId) {
        throw new UnauthorizedError("Usuário não autenticado");
      }

      const temPermissao = await usuarioTemPermissao(userId, "produtos_editar");
      if (!temPermissao) {
        throw new AccessDeniedException("Acesso negado. Permissão necessária: produtos_editar");
      }

      const { id } = request.params as { id: string };
      const produtoId = parseInt(id);

      if (isNaN(produtoId)) {
        return reply.status(400).send({ mensagem: "ID do produto inválido" });
      }

      const produto = await prisma.produto.findUnique({
        where: { id: produtoId },
        select: { empresaId: true }
      });

      if (!produto) {
        throw new ProductNotFoundException("Produto não encontrado");
      }

      const usuario = await prisma.usuario.findUnique({
        where: { id: userId },
        select: { empresaId: true },
      });

      if (!usuario || usuario.empresaId !== produto.empresaId) {
        throw new UnauthorizedError("Usuário não autorizado");
      }

      const produtoRestaurado = await ProdutoService.restaurarProduto(produtoId, userId);

      return reply.status(200).send({
        success: true,
        mensagem: "Produto restaurado com sucesso",
        produto: produtoRestaurado
      });
    } catch (error: any) {
      if (error instanceof UnauthorizedError) return reply.status(401).send({ error: error.message });
      if (error instanceof AccessDeniedException) return reply.status(403).send({ error: error.message });
      if (error instanceof ProductNotFoundException) return reply.status(404).send({ error: error.message });

      if (error.message.includes('não está arquivado')) {
        return reply.status(400).send({ error: error.message });
      }

      return reply.status(500).send({ mensagem: "Erro interno no servidor" });
    }
  });

 

 

  app.delete("/produtos/multiplos", async (request, reply) => {
    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });

      const userId = request.headers["user-id"] as string;
      if (!userId) {
        throw new UnauthorizedError("Usuário não autenticado");
      }

      const temPermissao = await usuarioTemPermissao(userId, "produtos_excluir");
      if (!temPermissao) {
        throw new AccessDeniedException("Acesso negado. Permissão necessária: produtos_excluir");
      }

      const { ids, acao = 'arquivar' } = request.body as {
        ids: string[];
        acao?: 'excluir' | 'arquivar';
      };

      if (!ids || !Array.isArray(ids) || ids.length === 0) {
        return reply.status(400).send({ mensagem: "Lista de IDs inválida" });
      }

      const produtoIds = ids.map(id => parseInt(id)).filter(id => !isNaN(id));

      if (produtoIds.length === 0) {
        return reply.status(400).send({ mensagem: "Nenhum ID válido fornecido" });
      }

      const usuario = await prisma.usuario.findUnique({
        where: { id: userId },
        select: { empresaId: true },
      });

      if (!usuario) {
        throw new UnauthorizedError("Usuário não encontrado");
      }

      const produtos = await prisma.produto.findMany({
        where: {
          id: { in: produtoIds },
          empresaId: usuario.empresaId
        },
        select: {
          id: true,
          nome: true,
          empresaId: true,
          arquivado: true
        },
      });

      if (produtos.length !== produtoIds.length) {
        return reply.status(404).send({
          mensagem: "Alguns produtos não foram encontrados ou não pertencem à sua empresa"
        });
      }

      const resultados = [];
      const vinculoErros = [];

      for (const produto of produtos) {
        try {
          if (acao === 'excluir') {
            try {
              const vinculacoes = await ProdutoService.verificarVinculacoes(produto.id);

              if (vinculacoes.podeExcluir) {
                await ProdutoService.excluirProduto(produto.id, userId);
                resultados.push({
                  id: produto.id,
                  nome: produto.nome,
                  acao: 'EXCLUIDO',
                  sucesso: true
                });
              } else {
                await ProdutoService.arquivarProduto(produto.id, userId, 'Exclusão automática devido a vinculações');
                resultados.push({
                  id: produto.id,
                  nome: produto.nome,
                  acao: 'ARQUIVADO_AUTO',
                  motivo: 'Possui vinculações ativas',
                  sucesso: true
                });
              }
            } catch (error) {
              vinculoErros.push({
                id: produto.id,
                nome: produto.nome,
                erro: error instanceof Error ? error.message : 'Erro desconhecido'
              });
            }
          } else if (acao === 'arquivar') {
            if (produto.arquivado) {
              resultados.push({
                id: produto.id,
                nome: produto.nome,
                acao: 'JA_ARQUIVADO',
                sucesso: true
              });
            } else {
              await ProdutoService.arquivarProduto(produto.id, userId, 'Arquivamento em massa');
              resultados.push({
                id: produto.id,
                nome: produto.nome,
                acao: 'ARQUIVADO',
                sucesso: true
              });
            }
          }
        } catch (error) {
          console.error(`Erro ao processar produto ${produto.id}:`, error);
          resultados.push({
            id: produto.id,
            nome: produto.nome,
            sucesso: false,
            erro: error instanceof Error ? error.message : String(error)
          });
        }
      }

      const sucessos = resultados.filter(r => r.sucesso).length;
      const falhas = resultados.filter(r => !r.sucesso).length;

      return reply.status(200).send({
        mensagem: `${sucessos} produto(s) processado(s) com sucesso${falhas > 0 ? `, ${falhas} falha(s)` : ''}`,
        acaoExecutada: acao,
        resultados,
        vinculoErros: vinculoErros.length > 0 ? vinculoErros : undefined
      });
    } catch (error: any) {
      if (error instanceof UnauthorizedError) return reply.status(401).send({ error: error.message });
      if (error instanceof AccessDeniedException) return reply.status(403).send({ error: error.message });

      console.error("Erro ao processar múltiplos produtos:", error);
      return reply.status(500).send({ mensagem: "Erro interno no servidor" });
    }
  });
}
import { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { prisma } from "../../lib/prisma";
import { calcularSaldoProduto } from "../../lib/estoqueUtils";
import { UnauthorizedError } from "../../exceptions/UnauthorizedException";
import { ProdutoService } from "../../lib/produto-service";
import { AccessDeniedException } from "../../exceptions/AccessDeniedException";
import { usuarioTemPermissao } from "../../lib/permissaoUtils";

export async function getProduto(app: FastifyInstance) {
  app.get("/produtos", async (request, reply) => {
    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });
      const produtos = await prisma.produto.findMany({
        include: {
          categoria: true,
          fornecedor: true,
          empresa: true,
          Movimentacoes: true,
        },
      });

      const produtosComSaldo = await Promise.all(
        produtos.map(async (produto) => {
          const saldo = await calcularSaldoProduto(produto.id);

          return {
            ...produto,
            quantidade: saldo,
          };
        })
      );

      reply.send(produtosComSaldo);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        return reply.status(401).send({ error: error.message });
      }

      reply.status(500).send({ mensagem: "Erro interno" });
    }
  });

  app.get("/produtos/empresa/:empresaId", async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });

      const { empresaId } = request.params as { empresaId: string };

      const produtos = await prisma.produto.findMany({
        where: {
          empresaId: empresaId,
        },
        include: {
          categoria: true,
          fornecedor: true,
          Movimentacoes: true,
        },
        orderBy: {
          nome: "asc",
        },
      });

      const produtosComSaldo = await Promise.all(
        produtos.map(async (produto) => {
          const saldo = await calcularSaldoProduto(produto.id);
          return {
            ...produto,
            quantidade: saldo,
          };
        })
      );

      reply.send(produtosComSaldo);
    } catch (error) {
      if (error instanceof UnauthorizedError) return reply.status(401).send({ error: error.message });
      reply.status(500).send({ mensagem: "Erro interno ao buscar produtos" });
    }
  });

  app.get("/produtos/contagem/:empresaId", async (request, reply) => {
    const { empresaId } = request.params as { empresaId: string };

    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });
      const produtos = await prisma.produto.findMany({
        where: { empresaId },
        include: {
          categoria: true,
          fornecedor: true,
        },
      });

      const produtosComSaldo = await Promise.all(
        produtos.map(async (produto) => {
          const saldo = await calcularSaldoProduto(produto.id);

          return {
            ...produto,
            quantidade: saldo,
          };
        })
      );

      const count = produtos.length;
      const contagemQuantidade = produtosComSaldo.reduce((sum, produto) => sum + (produto.quantidade || 0), 0);
      const contagemPreco = produtosComSaldo.reduce((sum, produto) => sum + (produto.preco || 0) * (produto.quantidade || 0), 0);

      reply.send({ contagemQuantidade, contagemPreco, count });
    } catch (error) {
      if (error instanceof UnauthorizedError) return reply.status(401).send({ error: error.message });
      reply.status(500).send({ mensagem: "Erro interno" });
    }
  });


  app.get("/produtos/ativos/:empresaId", async (request, reply) => {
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

      const { empresaId } = request.params as { empresaId: string };
      const filters = request.query as {
        categoriaId?: string;
        fornecedorId?: string;
        busca?: string;
        semEstoque?: string;
      };

      const usuario = await prisma.usuario.findUnique({
        where: { id: userId },
        select: { empresaId: true },
      });

      if (!usuario || usuario.empresaId !== empresaId) {
        throw new UnauthorizedError("Usuário não autorizado");
      }

      const produtos = await ProdutoService.listarAtivos(empresaId, {
        categoriaId: filters.categoriaId,
        fornecedorId: filters.fornecedorId,
        busca: filters.busca,
        semEstoque: filters.semEstoque === 'true'
      });

      return reply.send(produtos);
    } catch (error: any) {
      if (error instanceof UnauthorizedError) return reply.status(401).send({ error: error.message });
      if (error instanceof AccessDeniedException) return reply.status(403).send({ error: error.message });

      return reply.status(500).send({ mensagem: "Erro interno no servidor" });
    }
  });
  
  app.get("/produtos/arquivados/:empresaId", async (request, reply) => {
    try {
      try {
        await request.jwtVerify();
      } catch (jwtError: any) {
        console.error("Erro na verificação do token JWT:", jwtError.message);
        return reply.status(401).send({
          error: "Token inválido ou expirado",
          message: "Faça login novamente"
        });
      }

      const userId = request.headers["user-id"] as string;
      if (!userId) {
        throw new UnauthorizedError("Usuário não autenticado");
      }

      const { empresaId } = request.params as { empresaId: string };

      const { page = "1", limit = "20" } = request.query as { page?: string; limit?: string };

      const pageNum = parseInt(page, 10);
      const limitNum = parseInt(limit, 10);

      const validPage = isNaN(pageNum) || pageNum < 1 ? 1 : pageNum;
      const validLimit = isNaN(limitNum) || limitNum < 1 ? 20 :
        limitNum > 100 ? 100 : limitNum; 

      const skip = (validPage - 1) * validLimit;

      const usuario = await prisma.usuario.findUnique({
        where: { id: userId },
        select: {
          id: true,
          empresaId: true,
          tipo: true,
          UsuarioPermissao: {
            where: {
              permissao: {
                chave: "produtos_editar"
              },
              concedida: true
            },
            select: {
              id: true,
              permissao: {
                select: { chave: true }
              }
            }
          }
        }
      });

      if (!usuario) {
        throw new UnauthorizedError("Usuário não encontrado");
      }

      if (usuario.empresaId !== empresaId) {
        throw new UnauthorizedError("Usuário não autorizado para esta empresa");
      }

      if (usuario.tipo !== "PROPRIETARIO" && usuario.UsuarioPermissao.length === 0) {
        throw new UnauthorizedError("Permissão negada: produtos_editar necessária");
      }

      const [produtos, total] = await Promise.all([
        prisma.produto.findMany({
          where: {
            empresaId,
            arquivado: true
          },
          include: {
            categoria: true,
            fornecedor: true,
            usuarioArquivou: {
              select: { nome: true, email: true }
            }
          },
          orderBy: { dataArquivamento: 'desc' },
          skip,
          take: validLimit 
        }),
        prisma.produto.count({
          where: {
            empresaId,
            arquivado: true
          }
        })
      ]);

      const produtosComSaldo = await Promise.all(
        produtos.map(async (produto) => {
          const saldo = await calcularSaldoProduto(produto.id);
          return {
            ...produto,
            quantidade: saldo
          };
        })
      );

      return reply.send({
        produtos: produtosComSaldo,
        paginacao: {
          page: validPage,
          limit: validLimit,
          total,
          totalPages: Math.ceil(total / validLimit)
        }
      });
    } catch (error: any) {
      console.error("Erro ao listar produtos arquivados:", error);

      if (error instanceof UnauthorizedError) {
        return reply.status(401).send({
          error: error.message,
          code: "UNAUTHORIZED"
        });
      }

      return reply.status(500).send({
        mensagem: "Erro interno no servidor",
        error: error.message,
        code: "INTERNAL_SERVER_ERROR"
      });
    }
  });

  app.get("/produtos/estatisticas/:empresaId", async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });

      const { empresaId } = request.params as { empresaId: string };

      const [
        totalAtivos,
        totalArquivados,
        semEstoque,
        abaixoMinimo
      ] = await Promise.all([
        prisma.produto.count({
          where: {
            empresaId,
            arquivado: false,
            ativo: true
          }
        }),
        prisma.produto.count({
          where: {
            empresaId,
            arquivado: true
          }
        }),
        prisma.produto.findMany({
          where: {
            empresaId,
            arquivado: false,
            ativo: true
          },
          select: { id: true }
        }),
        prisma.produto.findMany({
          where: {
            empresaId,
            arquivado: false,
            ativo: true,
            quantidadeMin: { gt: 0 }
          },
          select: { id: true, quantidadeMin: true }
        })
      ]);

      const produtosSemEstoqueIds = await Promise.all(
        semEstoque.map(async (p) => {
          const saldo = await calcularSaldoProduto(p.id);
          return saldo <= 0 ? p.id : null;
        })
      ).then(ids => ids.filter(id => id !== null));

      const produtosAbaixoMinimo = await Promise.all(
        abaixoMinimo.map(async (p) => {
          const saldo = await calcularSaldoProduto(p.id);
          return saldo < p.quantidadeMin ? { id: p.id, saldo, minimo: p.quantidadeMin } : null;
        })
      ).then(items => items.filter(item => item !== null));

      return reply.send({
        ativos: totalAtivos,
        arquivados: totalArquivados,
        total: totalAtivos + totalArquivados,
        semEstoque: produtosSemEstoqueIds.length,
        abaixoMinimo: produtosAbaixoMinimo.length,
        detalhesAbaixoMinimo: produtosAbaixoMinimo.slice(0, 10) 
      });
    } catch (error) {
      if (error instanceof UnauthorizedError) return reply.status(401).send({ error: error.message });
      return reply.status(500).send({ mensagem: "Erro interno" });
    }
  });


  app.get("/produtos/:id/completo", async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });

      const { id } = request.params as { id: string };
      const produtoId = parseInt(id);

      if (isNaN(produtoId)) {
        return reply.status(400).send({ mensagem: "ID inválido" });
      }

      const produto = await prisma.produto.findUnique({
        where: { id: produtoId },
        include: {
          categoria: true,
          fornecedor: true,
          empresa: true,
          usuarioArquivou: {
            select: { nome: true, email: true }
          },
          Venda: {
            take: 5,
            orderBy: { createdAt: 'desc' },
            include: { cliente: true }
          },
          Movimentacoes: {
            take: 10,
            orderBy: { createdAt: 'desc' },
            include: { usuario: { select: { nome: true } } }
          }
        },
      });

      if (!produto) {
        return reply.status(404).send({ mensagem: "Produto não encontrado" });
      }

      const saldo = await calcularSaldoProduto(produtoId);
      const historico = await prisma.historicoProduto.findMany({
        where: { produtoId },
        orderBy: { createdAt: 'desc' },
        take: 20
      });

      return reply.send({
        ...produto,
        saldoAtual: saldo,
        historico
      });
    } catch (error) {
      if (error instanceof UnauthorizedError) return reply.status(401).send({ error: error.message });
      return reply.status(500).send({ mensagem: "Erro interno" });
    }
  });
}

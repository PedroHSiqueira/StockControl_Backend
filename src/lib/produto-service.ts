import { prisma } from "./prisma";
import { calcularSaldoProduto } from "./estoqueUtils";

interface ProdutoVinculado {
    tipo: 'VENDA' | 'MOVIMENTACAO' | 'PEDIDO' | 'INVENTARIO' | 'NOTIFICACAO';
    quantidade: number;
    detalhes?: any;
}

export class ProdutoService {
   
    static async verificarVinculacoes(produtoId: number): Promise<{
        podeExcluir: boolean;
        vinculacoes: ProdutoVinculado[];
        totalVinculacoes: number;
    }> {
        const vinculacoes: ProdutoVinculado[] = [];

        const vendas = await prisma.venda.findMany({
            where: { produtoId }
        });
        if (vendas.length > 0) {
            vinculacoes.push({
                tipo: 'VENDA',
                quantidade: vendas.length,
                detalhes: vendas.slice(0, 3)
            });
        }

        const movimentacoes = await prisma.movimentacaoEstoque.findMany({
            where: { produtoId }
        });
        if (movimentacoes.length > 0) {
            vinculacoes.push({
                tipo: 'MOVIMENTACAO',
                quantidade: movimentacoes.length
            });
        }

        const pedidos = await prisma.itemPedido.findMany({
            where: { produtoId },
            include: { pedido: true }
        });
        if (pedidos.length > 0) {
            vinculacoes.push({
                tipo: 'PEDIDO',
                quantidade: pedidos.length,
                detalhes: pedidos.map(p => p.pedido.numero)
            });
        }

        const inventarios = await prisma.itemInventario.findMany({
            where: { produtoId }
        });
        if (inventarios.length > 0) {
            vinculacoes.push({
                tipo: 'INVENTARIO',
                quantidade: inventarios.length
            });
        }

        const notificacoes = await prisma.notificacaoEstoque.findMany({
            where: { produtoId }
        });
        if (notificacoes.length > 0) {
            vinculacoes.push({
                tipo: 'NOTIFICACAO',
                quantidade: notificacoes.length
            });
        }

        const podeExcluir = vinculacoes.length === 0;

        return {
            podeExcluir,
            vinculacoes,
            totalVinculacoes: vinculacoes.reduce((sum, v) => sum + v.quantidade, 0)
        };
    }


    static async excluirProduto(produtoId: number, usuarioId: string) {
        return await prisma.$transaction(async (tx) => {
            const produto = await tx.produto.findUnique({
                where: { id: produtoId },
                include: {
                    Venda: { take: 1 },
                    Movimentacoes: { take: 1 },
                    ItemPedido: { take: 1 },
                    ItemInventario: { take: 1 },
                    NotificacaoEstoque: { take: 1 }
                }
            });

            if (!produto) {
                throw new Error('Produto não encontrado');
            }

            const podeExcluir = produto.Venda.length === 0 &&
                produto.Movimentacoes.length === 0 &&
                produto.ItemPedido.length === 0 &&
                produto.ItemInventario.length === 0 &&
                produto.NotificacaoEstoque.length === 0;

            if (!podeExcluir) {
                throw new Error('Não é possível excluir produto com histórico de vendas, movimentações, pedidos, inventários ou notificações');
            }

            await tx.historicoProduto.create({
                data: {
                    produtoId,
                    nome: produto.nome,
                    descricao: produto.descricao,
                    preco: produto.preco,
                    quantidadeMin: produto.quantidadeMin,
                    foto: produto.foto,
                    categoriaId: produto.categoriaId,
                    fornecedorId: produto.fornecedorId,
                    empresaId: produto.empresaId,
                    motivo: 'EXCLUSAO',
                    detalhes: 'Produto excluído permanentemente',
                    usuarioId
                }
            });

            await tx.notificacaoEstoque.deleteMany({
                where: { produtoId }
            });

            await tx.itemInventario.deleteMany({
                where: { produtoId }
            });

            const produtoExcluido = await tx.produto.delete({
                where: { id: produtoId }
            });

            await tx.logs.create({
                data: {
                    descricao: `Produto excluído permanentemente: ${produto.nome} (ID: ${produto.id})`,
                    tipo: 'EXCLUSAO',
                    empresaId: produto.empresaId!,
                    usuarioId
                }
            });

            return produtoExcluido;
        });
    }

    static async arquivarProduto(
        produtoId: number,
        usuarioId: string,
        motivo?: string
    ) {
        return await prisma.$transaction(async (tx) => {
            const produto = await tx.produto.findUnique({
                where: { id: produtoId }
            });

            if (!produto) {
                throw new Error('Produto não encontrado');
            }

            if (produto.arquivado) {
                throw new Error('Produto já está arquivado');
            }

            const produtoAtualizado = await tx.produto.update({
                where: { id: produtoId },
                data: {
                    ativo: false,
                    arquivado: true,
                    dataArquivamento: new Date(),
                    motivoArquivamento: motivo || 'Arquivado pelo usuário',
                    usuarioArquivouId: usuarioId,
                    noCatalogo: false 
                }
            });

            await tx.historicoProduto.create({
                data: {
                    produtoId,
                    nome: produto.nome,
                    descricao: produto.descricao,
                    preco: produto.preco,
                    quantidadeMin: produto.quantidadeMin,
                    foto: produto.foto,
                    categoriaId: produto.categoriaId,
                    fornecedorId: produto.fornecedorId,
                    empresaId: produto.empresaId,
                    motivo: 'ARQUIVAMENTO',
                    detalhes: motivo || 'Produto arquivado',
                    usuarioId
                }
            });

            await tx.logs.create({
                data: {
                    descricao: `Produto arquivado: ${produto.nome} (ID: ${produto.id})`,
                    tipo: 'BAIXA',
                    empresaId: produto.empresaId!,
                    usuarioId
                }
            });

            return produtoAtualizado;
        });
    }

    static async restaurarProduto(produtoId: number, usuarioId: string) {
        return await prisma.$transaction(async (tx) => {
            const produto = await tx.produto.findUnique({
                where: { id: produtoId }
            });

            if (!produto) {
                throw new Error('Produto não encontrado');
            }

            if (!produto.arquivado) {
                throw new Error('Produto não está arquivado');
            }

            const produtoRestaurado = await tx.produto.update({
                where: { id: produtoId },
                data: {
                    ativo: true,
                    arquivado: false,
                    dataArquivamento: null,
                    motivoArquivamento: null,
                    usuarioArquivouId: null
                }
            });

            await tx.historicoProduto.create({
                data: {
                    produtoId,
                    nome: produto.nome,
                    descricao: produto.descricao,
                    preco: produto.preco,
                    quantidadeMin: produto.quantidadeMin,
                    foto: produto.foto,
                    categoriaId: produto.categoriaId,
                    fornecedorId: produto.fornecedorId,
                    empresaId: produto.empresaId,
                    motivo: 'RESTAURACAO',
                    detalhes: 'Produto restaurado do arquivo',
                    usuarioId
                }
            });

            await tx.logs.create({
                data: {
                    descricao: `Produto restaurado: ${produto.nome} (ID: ${produto.id})`,
                    tipo: 'ATUALIZACAO',
                    empresaId: produto.empresaId!,
                    usuarioId
                }
            });

            return produtoRestaurado;
        });
    }


    static async listarArquivados(empresaId: string, page: number = 1, limit: number = 20) {
        const skip = (page - 1) * limit;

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
                take: limit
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
                    saldoAtual: saldo
                };
            })
        );

        return {
            produtos: produtosComSaldo,
            paginacao: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit)
            }
        };
    }


    static async listarAtivos(empresaId: string, filters?: {
        categoriaId?: string;
        fornecedorId?: string;
        busca?: string;
        semEstoque?: boolean;
    }) {
        const where: any = {
            empresaId,
            arquivado: false,
            ativo: true
        };

        if (filters?.categoriaId) {
            where.categoriaId = filters.categoriaId;
        }

        if (filters?.fornecedorId) {
            where.fornecedorId = filters.fornecedorId;
        }

        if (filters?.busca) {
            where.OR = [
                { nome: { contains: filters.busca, mode: 'insensitive' } },
                { descricao: { contains: filters.busca, mode: 'insensitive' } }
            ];
        }

        const produtos = await prisma.produto.findMany({
            where,
            include: {
                categoria: true,
                fornecedor: true
            },
            orderBy: { nome: 'asc' }
        });

        const produtosComSaldo = await Promise.all(
            produtos.map(async (produto) => {
                const saldo = await calcularSaldoProduto(produto.id);
                return {
                    ...produto,
                    saldoAtual: saldo
                };
            })
        );

        if (filters?.semEstoque) {
            return produtosComSaldo.filter(p => p.saldoAtual <= 0);
        }

        return produtosComSaldo;
    }


    static async limparArquivadosAntigos(dias: number = 365) {
        const dataLimite = new Date();
        dataLimite.setDate(dataLimite.getDate() - dias);

        const produtosParaExcluir = await prisma.produto.findMany({
            where: {
                arquivado: true,
                dataArquivamento: {
                    lt: dataLimite
                },
                Venda: { none: {} },
                Movimentacoes: { none: {} },
                ItemPedido: { none: {} },
                ItemInventario: { none: {} },
                NotificacaoEstoque: { none: {} }
            }
        });

        const resultados = [];

        for (const produto of produtosParaExcluir) {
            try {
                await this.excluirProduto(produto.id, 'system-cleanup');
                resultados.push({
                    id: produto.id,
                    nome: produto.nome,
                    status: 'EXCLUIDO'
                });
            } catch (error) {
                resultados.push({
                    id: produto.id,
                    nome: produto.nome,
                    status: 'ERRO',
                    erro: error instanceof Error ? error.message : 'Erro desconhecido'
                });
            }
        }

        return resultados;
    }
}
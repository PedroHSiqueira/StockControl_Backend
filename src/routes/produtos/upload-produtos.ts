import { FastifyInstance, FastifyRequest } from "fastify";
import * as XLSX from "xlsx";
import { prisma } from "../../lib/prisma";
import { ProcessadorPlanilha } from "../../lib/planilhaUtils";
import { usuarioTemPermissao } from "../../lib/permissaoUtils";
import { UnauthorizedError } from "../../exceptions/UnauthorizedException";
import { AccessDeniedException } from "../../exceptions/AccessDeniedException";
import { PlanilhaException } from "../../exceptions/PlanilhaException";

export async function uploadProdutos(app: FastifyInstance) {
  app.post("/produtos/upload", async (request: FastifyRequest, reply) => {
    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });

      const userId = request.headers["user-id"] as string;

      if (!userId) {
        throw new UnauthorizedError("Usuário não autenticado");
      }

      const temPermissao = await usuarioTemPermissao(userId, "produtos_criar");
      if (!temPermissao) {
        throw new AccessDeniedException("Acesso negado. Permissão necessária: produtos_criar");
      }

      const data = await request.file();
      if (!data) {
        return reply.status(400).send({
          success: false,
          mensagem: "Nenhum arquivo enviado"
        });
      }

      const chunks: Buffer[] = [];
      for await (const chunk of data.file) {
        chunks.push(chunk);
      }
      const fileBuffer = Buffer.concat(chunks);

      const usuario = await prisma.usuario.findUnique({
        where: { id: userId },
        include: { empresa: true }
      });

      if (!usuario || !usuario.empresaId) {
        return reply.status(400).send({
          success: false,
          mensagem: "Usuário não está vinculado a uma empresa"
        });
      }

      const filename = data.filename.toLowerCase();
      let linhasProcessadas;

      try {
        if (filename.endsWith('.xlsx') || filename.endsWith('.xls')) {
          linhasProcessadas = await ProcessadorPlanilha.processarExcel(fileBuffer);
        } else if (filename.endsWith('.csv')) {
          linhasProcessadas = await ProcessadorPlanilha.processarCSV(fileBuffer);
        } else {
          return reply.status(400).send({
            success: false,
            mensagem: "Formato de arquivo não suportado. Use .xlsx, .xls ou .csv"
          });
        }
      } catch (error) {
        if (error instanceof PlanilhaException) {
          return reply.status(400).send({
            success: false,
            mensagem: error.message,
            tipo: error.name
          });
        }
        throw error;
      }

      const resultado = await ProcessadorPlanilha.processarParaProdutos(
        linhasProcessadas,
        usuario.empresaId,
        userId
      );

      if (resultado.estatisticas.comErros > resultado.estatisticas.total * 0.5) {
        return reply.status(400).send({
          success: false,
          mensagem: "Muitos erros na planilha. Corrija e tente novamente.",
          estatisticas: resultado.estatisticas,
          produtosComErros: resultado.produtos.filter(p => p.erros)
        });
      }

      const produtosCriados = [];
      const errosCriacao = [];

      for (const produtoProcessado of resultado.produtos.filter(p => !p.erros)) {
        try {
          const produto = await prisma.produto.create({
            data: {
              nome: produtoProcessado.nome,
              descricao: produtoProcessado.descricao,
              preco: produtoProcessado.preco,
              quantidadeMin: produtoProcessado.quantidadeMin,
              noCatalogo: false,
              empresaId: usuario.empresaId!,
              usuarioId: userId
            }
          });

          if (produtoProcessado.quantidade && produtoProcessado.quantidade > 0) {
            await prisma.movimentacaoEstoque.create({
              data: {
                produtoId: produto.id,
                tipo: 'ENTRADA',
                quantidade: produtoProcessado.quantidade,
                motivo: 'Importação inicial via planilha',
                usuarioId: userId,
                empresaId: usuario.empresaId!
              }
            });
          }

          produtosCriados.push(produto);

        } catch (error) {
          errosCriacao.push({
            produto: produtoProcessado.nome,
            erro: error instanceof Error ? error.message : 'Erro desconhecido'
          });
        }
      }

      await prisma.logs.create({
        data: {
          empresaId: usuario.empresaId!,
          descricao: `Importação de produtos via planilha: ${produtosCriados.length} produtos criados`,
          tipo: "CRIACAO",
          usuarioId: userId,
        },
      });

      return reply.status(201).send({
        success: true,
        mensagem: "Importação concluída com sucesso",
        estatisticas: {
          ...resultado.estatisticas,
          criadosComSucesso: produtosCriados.length,
          errosCriacao: errosCriacao.length
        },
        produtosCriados: produtosCriados.map(p => ({ id: p.id, nome: p.nome })),
        erros: errosCriacao.length > 0 ? errosCriacao : undefined,
        produtosComErros: resultado.produtos.filter(p => p.erros)
      });

    } catch (error) {
      console.error("Erro no upload de produtos:", error);

      if (error instanceof UnauthorizedError) {
        return reply.status(401).send({
          success: false,
          mensagem: error.message
        });
      }

      if (error instanceof AccessDeniedException) {
        return reply.status(403).send({
          success: false,
          mensagem: error.message
        });
      }

      return reply.status(500).send({
        success: false,
        mensagem: "Erro interno no processamento da planilha",
        detalhes: error instanceof Error ? error.message : String(error)
      });
    }
  });

  app.get("/produtos/upload/template-excel", async (request: FastifyRequest, reply) => {
    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });

      const userId = request.headers["user-id"] as string;

      if (!userId) {
        throw new UnauthorizedError("Usuário não autenticado");
      }

      const temPermissao = await usuarioTemPermissao(userId, "produtos_criar");
      if (!temPermissao) {
        throw new AccessDeniedException("Acesso negado. Permissão necessária: produtos_criar");
      }

      const acceptLanguage = request.headers['accept-language'] || 'pt-BR';
      const isPortuguese = acceptLanguage.includes('pt');

      const workbook = XLSX.utils.book_new();

      let dados;
      let filename;
      
      if (isPortuguese) {
        dados = [
          ["Nome", "Descricao", "Preco", "Quantidade"],
          ["Notebook Dell Inspiron", "Notebook com 8GB RAM, SSD 256GB, Intel i5", 3499.90, 10],
          ["Mouse Gamer", "Mouse com 6 botões, RGB, 16000 DPI", 249.90, 25],
          ["Teclado Mecânico", "Teclado mecânico com switches azuis, retroiluminado", 399.90, 15],
          ["Cadeira Gamer", "Cadeira ergonômica com apoio lombar", 1299.90, 5],
          ['Monitor 24"', "Monitor Full HD, 75Hz, IPS", 899.90, 8]
        ];
        filename = "template_importacao_produtos.xlsx";
      } else {
        dados = [
          ["Name", "Description", "Price", "Quantity"],
          ["Dell Inspiron Notebook", "Notebook with 8GB RAM, 256GB SSD, Intel i5", 3499.90, 10],
          ["Gaming Mouse", "Mouse with 6 buttons, RGB, 16000 DPI", 249.90, 25],
          ["Mechanical Keyboard", "Mechanical keyboard with blue switches, backlit", 399.90, 15],
          ["Gaming Chair", "Ergonomic chair with lumbar support", 1299.90, 5],
          ['24" Monitor', "Full HD Monitor, 75Hz, IPS", 899.90, 8]
        ];
        filename = "product_import_template.xlsx";
      }

      const worksheet = XLSX.utils.aoa_to_sheet(dados);

      const colWidths = [
        { wch: 25 },
        { wch: 40 },
        { wch: 15 }, 
        { wch: 12 } 
      ];
      worksheet['!cols'] = colWidths;

      const headerRange = XLSX.utils.decode_range(worksheet['!ref'] || 'A1:D1');
      for (let col = headerRange.s.c; col <= headerRange.e.c; col++) {
        const cellAddress = XLSX.utils.encode_cell({ r: 0, c: col });
        if (worksheet[cellAddress]) {
          worksheet[cellAddress].s = {
            font: { bold: true, color: { rgb: "FFFFFF" } },
            fill: { fgColor: { rgb: "4F81BD" } },
            alignment: { horizontal: "center", vertical: "center" }
          };
        }
      }

      for (let row = 1; row <= 5; row++) {
        const cellAddress = XLSX.utils.encode_cell({ r: row, c: 2 }); 
        if (worksheet[cellAddress]) {
          if (isPortuguese) {
            worksheet[cellAddress].z = '"R$"#,##0.00;[Red]"R$"-#,##0.00';
          } else {
            worksheet[cellAddress].z = '"$"#,##0.00;[Red]"$"-#,##0.00';
          }
        }
      }

      XLSX.utils.book_append_sheet(workbook, worksheet, isPortuguese ? "Produtos" : "Products");

      const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' });

      reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      reply.header('Content-Disposition', `attachment; filename="${filename}"`);
      return reply.send(excelBuffer);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        return reply.status(401).send({
          success: false,
          mensagem: error.message
        });
      }

      if (error instanceof AccessDeniedException) {
        return reply.status(403).send({
          success: false,
          mensagem: error.message
        });
      }

      return reply.status(500).send({
        success: false,
        mensagem: "Erro ao gerar template Excel"
      });
    }
  });

  app.get("/produtos/upload/template", async (request: FastifyRequest, reply) => {
    try {
      await request.jwtVerify().catch(() => {
        throw new UnauthorizedError("Token inválido ou expirado");
      });

      const userId = request.headers["user-id"] as string;

      if (!userId) {
        throw new UnauthorizedError("Usuário não autenticado");
      }

      const temPermissao = await usuarioTemPermissao(userId, "produtos_criar");
      if (!temPermissao) {
        throw new AccessDeniedException("Acesso negado. Permissão necessária: produtos_criar");
      }

      const acceptLanguage = request.headers['accept-language'] || 'pt-BR';
      const isPortuguese = acceptLanguage.includes('pt');

      let template;
      let filename;
      
      if (isPortuguese) {
        template = `Nome;Descricao;Preco;Quantidade
Notebook Dell Inspiron;"Notebook com 8GB RAM, SSD 256GB, Intel i5";3499,90;10
Mouse Gamer;"Mouse com 6 botões, RGB, 16000 DPI";249,90;25
Teclado Mecânico;"Teclado mecânico com switches azuis, retroiluminado";399,90;15
Cadeira Gamer;"Cadeira ergonômica com apoio lombar";1299,90;5
Monitor 24";"Monitor Full HD, 75Hz, IPS";899,90;8`;
        filename = "template_importacao_produtos.csv";
      } else {
        template = `Name,Description,Price,Quantity
Dell Inspiron Notebook,"Notebook with 8GB RAM, 256GB SSD, Intel i5",3499.90,10
Gaming Mouse,"Mouse with 6 buttons, RGB, 16000 DPI",249.90,25
Mechanical Keyboard,"Mechanical keyboard with blue switches, backlit",399.90,15
Gaming Chair,"Ergonomic chair with lumbar support",1299.90,5
24" Monitor,"Full HD Monitor, 75Hz, IPS",899.90,8`;
        filename = "product_import_template.csv";
      }

      reply.header('Content-Type', 'text/csv; charset=utf-8');
      reply.header('Content-Disposition', `attachment; filename="${filename}"`);
      return reply.send(template);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        return reply.status(401).send({
          success: false,
          mensagem: error.message
        });
      }

      if (error instanceof AccessDeniedException) {
        return reply.status(403).send({
          success: false,
          mensagem: error.message
        });
      }

      return reply.status(500).send({
        success: false,
        mensagem: "Erro ao gerar template"
      });
    }
  });
}
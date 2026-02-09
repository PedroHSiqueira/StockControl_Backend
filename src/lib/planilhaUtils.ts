import * as XLSX from 'xlsx';
import csv from 'csv-parser';
import { Readable } from 'stream';
import { PlanilhaCamposObrigatoriosException, PlanilhaFormatoInvalidoException } from '../exceptions/PlanilhaException';

interface LinhaPlanilha {
  Nome: string;
  Descricao: string;
  Preco?: number;
  Quantidade?: number;
}

interface ProdutoProcessado {
  nome: string;
  descricao: string;
  preco: number;
  quantidade?: number;
  quantidadeMin: number;
  erros?: string[];
}

export class ProcessadorPlanilha {
  private static readonly COLUNAS_OBRIGATORIAS = ['Nome', 'Descricao'];
  private static readonly COLUNAS_ESPERADAS = ['Nome', 'Descricao', 'Preco', 'Quantidade'];
  private static readonly LIMITE_NOME = 60;
  private static readonly LIMITE_DESCRICAO = 255;
  
  static async processarExcel(buffer: Buffer): Promise<LinhaPlanilha[]> {
    try {
      const workbook = XLSX.read(buffer, { type: 'buffer' });
      const primeiraAba = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[primeiraAba];
      const dados = XLSX.utils.sheet_to_json(worksheet) as LinhaPlanilha[];
      
      this.validarEstrutura(dados);
      return dados;
    } catch (error) {
      throw new PlanilhaFormatoInvalidoException();
    }
  }
  
  static async processarCSV(buffer: Buffer): Promise<LinhaPlanilha[]> {
    return new Promise((resolve, reject) => {
      const resultados: LinhaPlanilha[] = [];
      const stream = Readable.from(buffer.toString());
      
      stream
        .pipe(csv())
        .on('data', (row: { [x: string]: any; }) => {
          const linhaNormalizada: any = {};
          Object.keys(row).forEach(key => {
            const chaveNormalizada = key.trim().toLowerCase();
            linhaNormalizada[key] = row[key];
          });
          resultados.push(linhaNormalizada as LinhaPlanilha);
        })
        .on('end', () => {
          try {
            this.validarEstrutura(resultados);
            resolve(resultados);
          } catch (error) {
            reject(error);
          }
        })
        .on('error', reject);
    });
  }
  
  private static validarEstrutura(dados: LinhaPlanilha[]): void {
    if (!dados || dados.length === 0) {
      throw new PlanilhaFormatoInvalidoException();
    }
    
    const primeiraLinha = dados[0];
    const colunasPresentes = Object.keys(primeiraLinha);
    
    const colunasFaltando = this.COLUNAS_OBRIGATORIAS.filter(
      col => !colunasPresentes.some(c => c.toLowerCase() === col.toLowerCase())
    );
    
    if (colunasFaltando.length > 0) {
      throw new PlanilhaCamposObrigatoriosException(colunasFaltando);
    }
  }
  
  static async processarParaProdutos(
    linhas: LinhaPlanilha[],
    empresaId: string,
    usuarioId: string
  ): Promise<{
    produtos: ProdutoProcessado[];
    estatisticas: {
      total: number;
      validos: number;
      comErros: number;
      erros: string[];
    };
  }> {
    const produtos: ProdutoProcessado[] = [];
    const errosGerais: string[] = [];
    
    for (let i = 0; i < linhas.length; i++) {
      const linha = linhas[i];
      const numeroLinha = i + 2;
      const errosLinha: string[] = [];
      
      if (!linha.Nome || linha.Nome.trim() === '') {
        errosLinha.push(`Linha ${numeroLinha}: Nome é obrigatório`);
      }
      
      if (!linha.Descricao || linha.Descricao.trim() === '') {
        errosLinha.push(`Linha ${numeroLinha}: Descrição é obrigatória`);
      }
      
      const nome = linha.Nome?.trim().substring(0, this.LIMITE_NOME) || '';
      const descricao = linha.Descricao?.trim().substring(0, this.LIMITE_DESCRICAO) || '';
      
      let preco = 0;
      if (linha.Preco) {
        const precoStr = String(linha.Preco).replace(',', '.');
        preco = parseFloat(precoStr) || 0;
        if (isNaN(preco)) {
          errosLinha.push(`Linha ${numeroLinha}: Preço inválido`);
        }
      }
      
      let quantidade: number | undefined;
      if (linha.Quantidade !== undefined && linha.Quantidade !== null) {
        quantidade = parseInt(String(linha.Quantidade)) || 0;
      }
      
      let descricaoFinal = descricao;
      if (!descricaoFinal) {
        descricaoFinal = `Produto: ${nome}`;
      }
      
      if (errosLinha.length === 0) {
        produtos.push({
          nome,
          descricao: descricaoFinal,
          preco,
          quantidade,
          quantidadeMin: 10,
          erros: undefined
        });
      } else {
        errosGerais.push(...errosLinha);
        produtos.push({
          nome,
          descricao: descricaoFinal,
          preco,
          quantidade,
          quantidadeMin: 10,
          erros: errosLinha
        });
      }
    }
    
    return {
      produtos,
      estatisticas: {
        total: linhas.length,
        validos: produtos.filter(p => !p.erros).length,
        comErros: produtos.filter(p => p.erros).length,
        erros: errosGerais
      }
    };
  }
}
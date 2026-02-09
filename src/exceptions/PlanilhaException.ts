export class PlanilhaException extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlanilhaException';
  }
}

export class PlanilhaFormatoInvalidoException extends PlanilhaException {
  constructor() {
    super('Formato de planilha inválido. Baixe o template e use as colunas corretas.');
  }
}

export class PlanilhaCamposObrigatoriosException extends PlanilhaException {
  constructor(campos: string[]) {
    super(`Campos obrigatórios faltando: ${campos.join(', ')}`);
  }
}
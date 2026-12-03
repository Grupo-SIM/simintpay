export type CreateTransferenciaInput = {
  /** E-mail, CPF ou CNPJ da conta SimIntPay de destino. */
  destinatario: string;
  valor: number;
  descricao?: string;
};

export type CreateTransferenciaResult = {
  data: {
    id: string;
    valor: number;
    taxa: number;
    destinatario: string | null;
    saldoDisponivel: number;
  };
  message: string;
};

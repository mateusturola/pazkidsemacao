import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { CANAL_LABEL, STATUS_PEDIDO_LABEL } from "@/lib/campanhas";
import { idade } from "@/lib/criancas";
import { formatIsoDate } from "@/lib/dates";
import { getDb, schema } from "@/lib/db";

// A lista que a equipe usa para separar e comprar as sacolinhas. Quem decide quem compra é o jeito
// do apadrinhamento: a sacolinha do balcão vem pronta do padrinho; todo o resto (sem padrinho, Pix
// pago ou ainda aguardando) a equipe compra e monta.

const { participacoes, criancas, pedidos, padrinhos, pontosColeta, pedidoItens } = schema;

export type QuemCompra = "equipe" | "padrinho";

export type LinhaLista = {
  criancaId: number;
  nome: string;
  sexo: "F" | "M" | null;
  idade: number | null;
  camiseta: string | null;
  calca: string | null;
  calcado: string | null;
  sugestaoPresente: string | null;
  situacao: string;
  quemCompra: QuemCompra;
  padrinho: string | null;
  pedidoId: number | null;
  // Do padrinho e do pedido, para a planilha das apadrinhadas.
  apadrinhada: boolean;
  padrinhoEmail: string | null;
  padrinhoTelefone: string | null;
  comoApadrinhou: string | null;
  statusPedido: string | null;
  dataPedido: string | null;
  pontoEntrega: string | null;
  prazoEntrega: string | null;
  mensagem: string | null;
  vaiOrar: boolean;
};

function situacao(
  status: string,
  modalidade: string | null,
  pedidoStatus: string | null,
  canal: keyof typeof CANAL_LABEL | null,
): { situacao: string; quemCompra: QuemCompra } {
  if (status === "disponivel") return { situacao: "Sem padrinho", quemCompra: "equipe" };
  if (modalidade === "entrega_balcao") {
    return { situacao: status === "entregue" ? "Sacolinha entregue pelo padrinho" : "Padrinho vai entregar a sacolinha", quemCompra: "padrinho" };
  }
  if (modalidade === "pagamento_online") {
    return { situacao: pedidoStatus === "pendente" ? "Pix aguardando confirmação" : "Apadrinhada por Pix", quemCompra: "equipe" };
  }
  // Registro feito à mão no painel, sem pedido do site: quase sempre alguém que traz a sacolinha.
  return { situacao: `Apadrinhada fora do site${canal ? ` (${CANAL_LABEL[canal]})` : ""}`, quemCompra: "padrinho" };
}

// Na planilha a data vai em dd/mm/aaaa hh:mm, que o Excel entende e ordena.
const dataHora = (d: Date) =>
  d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "");

export async function listaDaCampanha(campanhaId: number): Promise<LinhaLista[]> {
  const linhas = await getDb()
    .select({
      p: participacoes,
      c: criancas,
      modalidade: pedidos.modalidade,
      pedidoStatus: pedidos.status,
      pedidoCriadoEm: pedidos.criadoEm,
      prazoEntrega: pedidos.prazoEntrega,
      padrinho: { nome: padrinhos.nome, email: padrinhos.email, telefone: padrinhos.telefone },
      ponto: pontosColeta.nome,
      mensagem: pedidoItens.mensagem,
      vaiOrar: pedidoItens.vaiOrar,
    })
    .from(participacoes)
    .innerJoin(criancas, eq(criancas.id, participacoes.criancaId))
    .leftJoin(pedidos, eq(pedidos.id, participacoes.pedidoId))
    .leftJoin(padrinhos, eq(padrinhos.id, pedidos.padrinhoId))
    .leftJoin(pontosColeta, eq(pontosColeta.id, pedidos.pontoColetaId))
    .leftJoin(pedidoItens, and(eq(pedidoItens.pedidoId, participacoes.pedidoId), eq(pedidoItens.criancaId, participacoes.criancaId)))
    .where(and(eq(participacoes.campanhaId, campanhaId)))
    .orderBy(asc(sql`lower(${criancas.nome})`));
  return linhas.map(({ p, c, modalidade, pedidoStatus, pedidoCriadoEm, prazoEntrega, padrinho, ponto, mensagem, vaiOrar }) => ({
    criancaId: c.id,
    nome: c.nome,
    sexo: c.sexo,
    idade: idade(c.dataNascimento),
    camiseta: c.tamanhoCamiseta,
    calca: c.tamanhoCalca,
    calcado: c.tamanhoCalcado,
    sugestaoPresente: c.sugestaoPresente,
    ...situacao(p.status, modalidade, pedidoStatus, p.canal),
    padrinho: padrinho?.nome ?? p.padrinhoNome,
    pedidoId: p.pedidoId,
    apadrinhada: p.status !== "disponivel",
    padrinhoEmail: padrinho?.email ?? null,
    // Apadrinhamento lançado à mão no painel guarda o contato num campo só.
    padrinhoTelefone: padrinho?.telefone ?? (padrinho ? null : p.padrinhoContato),
    comoApadrinhou:
      modalidade === "entrega_balcao" ? "Monta e entrega a sacolinha" : modalidade === "pagamento_online" ? "Pix" : p.status !== "disponivel" ? (p.canal ? CANAL_LABEL[p.canal] : "Fora do site") : null,
    statusPedido: pedidoStatus ? STATUS_PEDIDO_LABEL[pedidoStatus] : null,
    dataPedido: pedidoCriadoEm ? dataHora(pedidoCriadoEm) : p.dataApadrinhamento ? formatIsoDate(p.dataApadrinhamento) : null,
    pontoEntrega: ponto,
    prazoEntrega: prazoEntrega ? formatIsoDate(prazoEntrega) : null,
    mensagem: mensagem ?? null,
    vaiOrar: Boolean(vaiOrar),
  }));
}

/** "P adulto." e "P ADULTO" são o mesmo tamanho: a contagem junta as duas grafias. */
export function normalizarTamanho(t: string | null) {
  const s = (t ?? "")
    .trim()
    .toLocaleUpperCase("pt-BR")
    .replace(/\.+$/, "")
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ");
  return s || "Sem tamanho";
}

const LETRAS = ["PP", "P", "M", "G", "GG", "XG", "XGG"];

/** Numeração em ordem (2, 4, 6… e 27/28, 29/30…), depois letras (PP a XGG), depois o resto. */
function ordemTamanho(t: string): [number, number, string] {
  const n = /^(\d+)/.exec(t);
  if (n) return [0, Number(n[1]), t];
  const letra = LETRAS.indexOf(t.split(/[ /]/)[0]);
  if (letra >= 0) return [1, letra, t];
  return [t === "Sem tamanho" ? 3 : 2, 0, t];
}

const comparaTamanho = (a: string, b: string) => {
  const [x, y] = [ordemTamanho(a), ordemTamanho(b)];
  return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2], "pt-BR");
};

export function faixaEtaria(anos: number | null) {
  if (anos == null) return "Idade não informada";
  if (anos <= 2) return "0 a 2 anos";
  if (anos <= 5) return "3 a 5 anos";
  if (anos <= 8) return "6 a 8 anos";
  if (anos <= 11) return "9 a 11 anos";
  if (anos <= 14) return "12 a 14 anos";
  return "15 anos ou mais";
}
const FAIXAS = ["0 a 2 anos", "3 a 5 anos", "6 a 8 anos", "9 a 11 anos", "12 a 14 anos", "15 anos ou mais", "Idade não informada"];

export type Contagem = { chave: string; menino: number; menina: number; semSexo: number; total: number };
export type ResumoCompras = { camisetas: Contagem[]; calcas: Contagem[]; calcados: Contagem[]; presentes: Contagem[]; criancas: number };

function contar(linhas: LinhaLista[], chave: (l: LinhaLista) => string, ordem: (a: string, b: string) => number): Contagem[] {
  const mapa = new Map<string, Contagem>();
  for (const l of linhas) {
    const k = chave(l);
    const c = mapa.get(k) ?? { chave: k, menino: 0, menina: 0, semSexo: 0, total: 0 };
    if (l.sexo === "M") c.menino++;
    else if (l.sexo === "F") c.menina++;
    else c.semSexo++;
    c.total++;
    mapa.set(k, c);
  }
  return [...mapa.values()].sort((a, b) => ordem(a.chave, b.chave));
}

/** O que a equipe precisa comprar: uma peça de cada por criança que não recebe a sacolinha pronta. */
export function resumoCompras(linhas: LinhaLista[]): ResumoCompras {
  const equipe = linhas.filter((l) => l.quemCompra === "equipe");
  return {
    criancas: equipe.length,
    camisetas: contar(equipe, (l) => normalizarTamanho(l.camiseta), comparaTamanho),
    calcas: contar(equipe, (l) => normalizarTamanho(l.calca), comparaTamanho),
    calcados: contar(equipe, (l) => normalizarTamanho(l.calcado), comparaTamanho),
    presentes: contar(equipe, (l) => faixaEtaria(l.idade), (a, b) => FAIXAS.indexOf(a) - FAIXAS.indexOf(b)),
  };
}

const SEXO = { F: "Menina", M: "Menino" } as const;

/** CSV para o Excel brasileiro: ponto e vírgula, BOM (acentos certos) e aspas só onde precisa. */
function csv(linhas: (string | number | null)[][]) {
  const campo = (v: string | number | null) => {
    const s = v == null ? "" : String(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + linhas.map((l) => l.map(campo).join(";")).join("\r\n") + "\r\n";
}

export function csvCriancas(linhas: LinhaLista[]) {
  return csv([
    ["Nome completo", "Sexo", "Idade", "Camiseta", "Calça", "Calçado", "Situação", "Quem compra", "Padrinho", "Pedido", "Sugestão de presente"],
    ...linhas.map((l) => [
      l.nome,
      l.sexo ? SEXO[l.sexo] : "",
      l.idade,
      l.camiseta,
      l.calca,
      l.calcado,
      l.situacao,
      l.quemCompra === "equipe" ? "Equipe" : "Padrinho",
      l.padrinho,
      l.pedidoId,
      l.sugestaoPresente,
    ]),
  ]);
}

/** Só as apadrinhadas, com quem apadrinhou: para a equipe falar com o padrinho e conferir a entrega. */
export function csvApadrinhadas(linhas: LinhaLista[]) {
  return csv([
    [
      "Nome completo",
      "Sexo",
      "Idade",
      "Camiseta",
      "Calça",
      "Calçado",
      "Situação",
      "Quem compra",
      "Padrinho",
      "E-mail do padrinho",
      "WhatsApp do padrinho",
      "Como apadrinhou",
      "Pedido",
      "Situação do pedido",
      "Data",
      "Ponto de entrega",
      "Entregar até",
      "Recado do padrinho",
      "Vai orar",
    ],
    ...linhas
      .filter((l) => l.apadrinhada)
      .map((l) => [
        l.nome,
        l.sexo ? SEXO[l.sexo] : "",
        l.idade,
        l.camiseta,
        l.calca,
        l.calcado,
        l.situacao,
        l.quemCompra === "equipe" ? "Equipe" : "Padrinho",
        l.padrinho,
        l.padrinhoEmail,
        l.padrinhoTelefone,
        l.comoApadrinhou,
        l.pedidoId,
        l.statusPedido,
        l.dataPedido,
        l.pontoEntrega,
        l.prazoEntrega,
        l.mensagem,
        l.vaiOrar ? "Sim" : "",
      ]),
  ]);
}

export function csvCompras(r: ResumoCompras) {
  const bloco = (titulo: string, rotulo: string, itens: Contagem[]) => [
    [titulo, "", "", "", "", ""],
    [rotulo, "Menino", "Menina", "Sem sexo informado", "Total", ""],
    ...itens.map((c) => [c.chave, c.menino, c.menina, c.semSexo, c.total, ""]),
    ["", "", "", "", "", ""],
  ];
  return csv([
    [`Lista de compras: ${r.criancas} crianças que a equipe monta (sem padrinho, Pix pago e Pix aguardando)`, "", "", "", "", ""],
    ["", "", "", "", "", ""],
    ...bloco("Camisetas", "Tamanho", r.camisetas),
    ...bloco("Calças", "Tamanho", r.calcas),
    ...bloco("Calçados", "Número", r.calcados),
    ...bloco("Presentes", "Idade", r.presentes),
  ]);
}

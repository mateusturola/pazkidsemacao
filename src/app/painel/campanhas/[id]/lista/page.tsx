import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { PrintButton } from "@/components/ui/print-button";
import { requireUsuario } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { type Contagem, type LinhaLista, listaDaCampanha, resumoCompras } from "@/lib/lista-campanha";

export const metadata: Metadata = { title: "Lista e compras" };

const FILTROS = {
  todas: { label: "Todas", filtro: () => true },
  equipe: { label: "A equipe compra", filtro: (l: LinhaLista) => l.quemCompra === "equipe" },
  apadrinhadas: { label: "Apadrinhadas", filtro: (l: LinhaLista) => l.apadrinhada },
  sem: { label: "Sem padrinho", filtro: (l: LinhaLista) => l.situacao === "Sem padrinho" },
  padrinho: { label: "Padrinho entrega", filtro: (l: LinhaLista) => l.quemCompra === "padrinho" },
} as const;

function Tabela({ titulo, rotulo, itens }: { titulo: string; rotulo: string; itens: Contagem[] }) {
  const total = itens.reduce((s, c) => s + c.total, 0);
  const semSexo = itens.some((c) => c.semSexo);
  return (
    <section className="cartao break-inside-avoid p-4">
      <h3 className="font-semibold">{titulo}</h3>
      <table className="mt-2 w-full text-sm tabular-nums">
        <thead>
          <tr className="text-left text-tinta-2">
            <th className="py-1 font-semibold">{rotulo}</th>
            <th className="py-1 text-right font-semibold">Menino</th>
            <th className="py-1 text-right font-semibold">Menina</th>
            {semSexo && <th className="py-1 text-right font-semibold">Sem sexo</th>}
            <th className="py-1 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-linha">
          {itens.map((c) => (
            <tr key={c.chave}>
              <td className="py-1">{c.chave}</td>
              <td className="py-1 text-right">{c.menino || ""}</td>
              <td className="py-1 text-right">{c.menina || ""}</td>
              {semSexo && <td className="py-1 text-right">{c.semSexo || ""}</td>}
              <td className="py-1 text-right font-semibold">{c.total}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="py-1">Total</td>
            <td colSpan={semSexo ? 3 : 2} />
            <td className="py-1 text-right">{total}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

/**
 * Lista da campanha para separar e comprar as sacolinhas: o resumo do que a equipe compra (por
 * tamanho e por menino/menina) e a lista de todas as crianças com nome completo, idade, tamanhos e
 * situação. Pedido da equipe para montar as sacolinhas de quem não tem padrinho ou doou por Pix.
 */
export default async function ListaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ f?: string }> }) {
  await requireUsuario();
  const id = Number((await params).id);
  const f = (await searchParams).f;
  const filtro = f && f in FILTROS ? (f as keyof typeof FILTROS) : "todas";
  const [campanha] = await getDb().select().from(schema.campanhas).where(eq(schema.campanhas.id, id)).limit(1);
  if (!campanha) notFound();

  const linhas = await listaDaCampanha(id);
  const compras = resumoCompras(linhas);
  const contagem = (fn: (l: LinhaLista) => boolean) => linhas.filter(fn).length;
  const visiveis = linhas.filter(FILTROS[filtro].filtro);

  return (
    <div>
      <div className="print:hidden">
        <Link href={`/campanhas/${id}`} className="text-sm text-tinta-2 hover:text-tinta">
          ← {campanha.nome}
        </Link>
      </div>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Lista e compras</h1>
          <p className="mt-1 text-tinta-2">{campanha.nome}</p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <a href={`/campanhas/${id}/planilha?tipo=criancas`} className="btn btn-primario btn-sm">
            Baixar lista das crianças
          </a>
          <a href={`/campanhas/${id}/planilha?tipo=apadrinhadas`} className="btn btn-claro btn-sm">
            Baixar apadrinhadas e padrinhos
          </a>
          <a href={`/campanhas/${id}/planilha?tipo=compras`} className="btn btn-claro btn-sm">
            Baixar lista de compras
          </a>
          <PrintButton className="btn btn-claro btn-sm">Imprimir</PrintButton>
        </div>
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Crianças na campanha", linhas.length],
          ["Padrinho entrega a sacolinha", contagem((l) => l.quemCompra === "padrinho")],
          ["Apadrinhadas por Pix", contagem((l) => l.situacao === "Apadrinhada por Pix" || l.situacao === "Pix aguardando confirmação")],
          ["Sem padrinho", contagem((l) => l.situacao === "Sem padrinho")],
        ].map(([k, v]) => (
          <div key={k as string} className="cartao p-4">
            <dt className="text-sm text-tinta-2">{k}</dt>
            <dd className="font-titulo text-2xl font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">O que a equipe compra</h2>
        <p className="mt-1 max-w-3xl text-sm text-tinta-2">
          Uma peça de cada para as {compras.criancas} crianças que não recebem a sacolinha pronta do padrinho: sem padrinho, apadrinhadas por Pix e Pix
          aguardando confirmação. Tamanhos escritos de jeitos diferentes (como &quot;P adulto.&quot; e &quot;P ADULTO&quot;) entram juntos.
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-2 print:block print:space-y-4">
          <Tabela titulo="Camisetas" rotulo="Tamanho" itens={compras.camisetas} />
          <Tabela titulo="Calças" rotulo="Tamanho" itens={compras.calcas} />
          <Tabela titulo="Calçados" rotulo="Número" itens={compras.calcados} />
          <Tabela titulo="Presentes" rotulo="Idade" itens={compras.presentes} />
        </div>
      </section>

      <section className="mt-12 print:break-before-page">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Crianças ({visiveis.length})</h2>
          <nav className="flex flex-wrap gap-2 print:hidden">
            {Object.entries(FILTROS).map(([k, v]) => (
              <Link
                key={k}
                href={k === "todas" ? `/campanhas/${id}/lista` : `/campanhas/${id}/lista?f=${k}`}
                className={`rounded-full border px-3 py-1 text-sm ${filtro === k ? "border-verde bg-verde text-white" : "border-linha bg-white hover:border-verde/40"}`}
              >
                {v.label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="cartao mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-linha text-left text-tinta-2">
              <tr>
                <th className="px-3 py-2 font-semibold">Nome completo</th>
                <th className="px-3 py-2 font-semibold">Idade</th>
                <th className="px-3 py-2 font-semibold">Camiseta</th>
                <th className="px-3 py-2 font-semibold">Calça</th>
                <th className="px-3 py-2 font-semibold">Calçado</th>
                <th className="px-3 py-2 font-semibold">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-linha">
              {visiveis.map((l) => (
                <tr key={l.criancaId} className="break-inside-avoid">
                  <td className="px-3 py-1.5">
                    <Link href={`/criancas/${l.criancaId}`} className="hover:text-verde print:no-underline">
                      {l.nome}
                    </Link>
                    {l.sexo && <span className="ml-1.5 text-xs text-tinta-2">{l.sexo === "F" ? "menina" : "menino"}</span>}
                  </td>
                  <td className="px-3 py-1.5 tabular-nums">{l.idade ?? "—"}</td>
                  <td className="px-3 py-1.5">{l.camiseta || "—"}</td>
                  <td className="px-3 py-1.5">{l.calca || "—"}</td>
                  <td className="px-3 py-1.5">{l.calcado || "—"}</td>
                  <td className="px-3 py-1.5">
                    <span className={l.quemCompra === "equipe" ? "font-semibold text-vermelho-escuro" : "text-tinta-2"}>{l.situacao}</span>
                    {l.padrinho && <span className="block text-xs text-tinta-2">{l.padrinho}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

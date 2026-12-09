import { useMemo, useState } from "react";
import { Download, ArrowUpRight, ArrowDownRight, CalendarDays } from "lucide-react";
import { useAppData } from "../app/data";
import { accountName, categoryName, personalLedgerTransactions, spendingByCategory, transactionTotals } from "../app/selectors";
import { formatCurrency, formatDate } from "../app/format";
import { serializeCsv } from "../app/csv";
import { Button, Card, MoneyValue, PageHeader, EmptyState } from "../components/ui";
import { CashFlowChart, CategoryDistribution } from "../components/FinanceCharts";

export function ReportsPage() {
  const { transactions, accounts, cards, hidden } = useAppData();
  const months = useMemo(() => [...new Set(transactions.map((item) => item.date.slice(0, 7)))].sort().reverse(), [transactions]);
  const [period, setPeriod] = useState("all");
  const ledger = personalLedgerTransactions(transactions).filter((item) => period === "all" || item.date.startsWith(period));
  const totals = transactionTotals(ledger);
  const categories = spendingByCategory(ledger).sort((a, b) => b.amount - a.amount);
  const buckets = new Map<string, { income: number; expense: number }>();
  for (const item of ledger) {
    const key = period === "all" ? item.date.slice(0, 7) : item.date;
    const point = buckets.get(key) ?? { income: 0, expense: 0 };
    if (item.type === "INCOME") point.income += item.amount;
    if (item.type === "EXPENSE") point.expense += item.amount;
    buckets.set(key, point);
  }
  const chart = [...buckets].sort(([a], [b]) => a.localeCompare(b)).map(([key, point]) => ({ label: new Intl.DateTimeFormat("pt-BR", period === "all" ? { month: "short", year: "2-digit" } : { day: "2-digit", month: "short" }).format(new Date(`${key.length === 7 ? key + "-01" : key}T12:00:00`)), ...point }));
  const net = totals.income - totals.expense;
  const rate = totals.income > 0 ? net / totals.income * 100 : null;
  const recent = [...ledger].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  const download = () => {
    const csv = serializeCsv([["Data", "Descrição", "Tipo", "Categoria", "Conta", "Status", "Valor"], ...ledger.map((item) => [item.date, item.description, item.type, categoryName(item.categoryId), accountName(item.creditCardId ?? item.accountId, accounts, cards), item.status, item.amount])]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "cofrin-lancamentos.csv"; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <div className="reports-page renewed-page">
    <PageHeader title="Relatórios" description="Entenda de onde vem e para onde vai seu dinheiro." action={<Button variant="secondary" onClick={download}><Download size={16} />Exportar CSV</Button>} />
    <div className="reports-period"><label><CalendarDays size={16} /><span>Período</span><select aria-label="Período do relatório" value={period} onChange={(event) => setPeriod(event.target.value)}><option value="all">Todo o histórico</option>{months.map((month) => <option key={month} value={month}>{new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(`${month}-01T12:00:00`))}</option>)}</select></label><span>{ledger.length} lançamento{ledger.length === 1 ? "" : "s"} no período</span></div>
    <section className="report-overview" aria-label="Resumo do período"><div><span>Resultado do período</span><MoneyValue amount={net} hidden={hidden} /><p>Diferença entre receitas e despesas registradas.</p></div><div className="report-indicators"><div><span><ArrowUpRight size={16} />Receitas</span><MoneyValue amount={totals.income} hidden={hidden} /></div><div><span><ArrowDownRight size={16} />Despesas</span><MoneyValue amount={totals.expense} hidden={hidden} /></div><div><span>Taxa de economia</span><strong>{hidden ? "••••" : rate === null ? "—" : `${rate.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`}</strong></div></div></section>
    <div className="renewed-analysis-grid"><Card className="analysis-flow"><div className="analysis-heading"><h2>Fluxo de caixa</h2><p>{period === "all" ? "Seu histórico, mês a mês." : "As movimentações de cada dia do mês."}</p></div><CashFlowChart data={chart} hidden={hidden} /></Card><Card className="analysis-categories"><div className="analysis-heading"><h2>Onde você mais gasta</h2><p>Participação de cada categoria nas despesas.</p></div><CategoryDistribution categories={categories} hidden={hidden} /></Card></div>
    <section className="report-details"><div className="analysis-heading"><h2>Por trás dos números</h2><p>Os lançamentos mais recentes do período selecionado.</p></div>{recent.length ? <div className="report-table-scroll"><table><thead><tr><th>Descrição</th><th>Data</th><th>Categoria</th><th>Valor</th></tr></thead><tbody>{recent.map((item) => <tr key={item.id}><td><span className={`movement-symbol ${item.type.toLowerCase()}`}>{item.type === "INCOME" ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}</span><strong>{item.description}</strong></td><td>{formatDate(item.date)}</td><td>{categoryName(item.categoryId)}</td><td className={item.type === "INCOME" ? "amount-income" : "amount-expense"}>{formatCurrency(item.amount, hidden)}</td></tr>)}</tbody></table></div> : <EmptyState title="Nenhum lançamento neste período" detail="Escolha outro mês para consultar seu histórico." />}</section>
  </div>;
}

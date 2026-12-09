import { useId, useState } from "react";
import { Area, Bar, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCurrency } from "../app/format";
import { EmptyState } from "./ui";

export type FlowPoint = { label: string; income: number; expense: number };
const colors = { income: "#60a5fa", expense: "#fbbf24", net: "#6ee7b7" };
const tooltipStyle = { background: "#242424", border: "1px solid #454545", borderRadius: 12, color: "#fafafa", boxShadow: "0 12px 28px #0005", padding: "12px 16px" };
export function CashFlowChart({ data, hidden, label = "Receitas e despesas do período" }: { data: FlowPoint[]; hidden: boolean; label?: string }) {
  const id = useId().replaceAll(":", "");
  const [mode, setMode] = useState<"flow" | "net">("flow");
  const values = data.map((point) => ({ ...point, net: point.income - point.expense }));
  const hasData = values.some((point) => point.income || point.expense);
  return <div className="finance-chart">
    <div className="chart-toolbar"><div className="chart-legend">{mode === "flow" ? <><span><i style={{ background: colors.income }} />Receitas</span><span><i style={{ background: colors.expense }} />Despesas</span></> : <span><i style={{ background: colors.net }} />Resultado · receitas menos despesas</span>}</div><div className="glass-switch" aria-label="Visualização do gráfico"><button aria-pressed={mode === "flow"} onClick={() => setMode("flow")}>Fluxo</button><button aria-pressed={mode === "net"} onClick={() => setMode("net")}>Resultado</button></div></div>
    {hasData ? <div className="finance-plot" role="img" aria-label={mode === "net" ? "Resultado do período: receitas menos despesas" : label}>
      <ResponsiveContainer width="100%" height="100%"><ComposedChart data={values} margin={{ top: 16, right: 12, left: 0, bottom: 4 }} barGap={4}>
        <defs><linearGradient id={`${id}-income`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={colors.income} stopOpacity={0.28} /><stop offset="100%" stopColor={colors.income} stopOpacity={0.01} /></linearGradient></defs>
        <CartesianGrid vertical={false} stroke="#ffffff0d" strokeDasharray="4 5" />
        <XAxis dataKey="label" axisLine={false} tickLine={false} minTickGap={26} tick={{ fill: "#a3a3a3", fontSize: 11 }} tickMargin={12} />
        <YAxis axisLine={false} tickLine={false} width={52} tick={{ fill: "#a3a3a3", fontSize: 10 }} tickFormatter={(value: number) => hidden ? "••" : new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(value)} />
        <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: "#d4d4d4", marginBottom: 8 }} cursor={{ fill: "#ffffff05", stroke: "#ffffff20" }} formatter={(value: number) => formatCurrency(value, hidden)} />
        {mode === "flow" ? <>{values.length === 1 ? <Bar isAnimationActive={false} dataKey="income" name="Receitas" fill={colors.income} maxBarSize={48} radius={[7, 7, 0, 0]} /> : <Area isAnimationActive={false} type="monotone" dataKey="income" name="Receitas" stroke={colors.income} strokeWidth={2.5} fill={`url(#${id}-income)`} dot={values.length < 3 ? { r: 4 } : false} activeDot={{ r: 5, stroke: "#171717", strokeWidth: 3 }} />}<Bar isAnimationActive={false} dataKey="expense" name="Despesas" fill={colors.expense} maxBarSize={values.length === 1 ? 48 : 18} radius={[5, 5, 0, 0]} /></> : values.length === 1 ? <Bar isAnimationActive={false} dataKey="net" name="Resultado" fill={values[0].net < 0 ? "#fda4af" : colors.net} maxBarSize={48} minPointSize={3} radius={[7, 7, 0, 0]} /> : <Line isAnimationActive={false} type="monotone" dataKey="net" name="Resultado" stroke={colors.net} strokeWidth={3} dot={values.length < 3 ? { r: 5 } : false} activeDot={{ r: 6 }} />}
      </ComposedChart></ResponsiveContainer>
    </div> : <EmptyState title="Sem movimentações neste período" detail="Escolha outro período ou registre um lançamento." />}
  </div>;
}

const categoryColors = ["#60a5fa", "#a78bfa", "#fbbf24", "#6ee7b7", "#fb7185", "#38bdf8", "#d4d4d4"];
export function CategoryDistribution({ categories, hidden }: { categories: { categoryId: string; name: string; amount: number }[]; hidden: boolean }) {
  const total = categories.reduce((sum, item) => sum + item.amount, 0);
  return total > 0 ? <div className="distribution"><div className="distribution-plot"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={categories} dataKey="amount" nameKey="name" innerRadius={66} outerRadius={88} paddingAngle={categories.length > 1 ? 4 : 0} cornerRadius={5} stroke="none" isAnimationActive={false}>{categories.map((item, index) => <Cell key={item.categoryId} fill={categoryColors[index % categoryColors.length]} />)}</Pie><Tooltip contentStyle={tooltipStyle} formatter={(value: number) => formatCurrency(value, hidden)} /></PieChart></ResponsiveContainer><div className="distribution-total"><small>Total de despesas</small><strong>{formatCurrency(total, hidden)}</strong></div></div><div className="distribution-list">{categories.map((item, index) => <div key={item.categoryId}><div className="distribution-label"><i style={{ background: categoryColors[index % categoryColors.length] }} /><span>{item.name}</span><strong>{formatCurrency(item.amount, hidden)}</strong><small>{new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(item.amount / total * 100)}%</small></div><div className="distribution-track"><span style={{ width: `${item.amount / total * 100}%`, background: categoryColors[index % categoryColors.length] }} /></div></div>)}</div></div> : <EmptyState title="Sem despesas registradas" detail="Suas categorias aparecem assim que houver saídas no período." />;
}

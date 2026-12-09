import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Plus,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useNavigate } from "react-router-dom";
import { useState, type ReactNode } from "react";
import {
  Button,
  Card,
  EmptyState,
  MoneyValue,
  PageHeader,
  Progress,
  categoryToneColor,
} from "../components/ui";
import { dashboardEntrance, motionTokens } from "../components/motion";
import { useAppData } from "../app/data";
import {
  formatCurrency,
  formatDate,
  formatShortDate,
  percent,
} from "../app/format";
import {
  accountName,
  budgetSpent,
  categoryName,
  expenseObligations,
  groupFundValue,
  groupLabel,
  personalLedgerTransactions,
  piggyTotal,
  spendingByCategory,
} from "../app/selectors";

const formatMonth = (value: string) =>
  new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(
    new Date(`${value}-01T12:00:00`),
  );

function DashboardSection({
  children,
  index,
  className = "",
}: {
  children: ReactNode;
  index: number;
  className?: string;
}) {
  return (
    <motion.section
      className={`dashboard-section ${className}`}
      initial={dashboardEntrance.initial}
      animate={dashboardEntrance.animate}
      transition={{ ...dashboardEntrance.transition, delay: index * 0.035 }}
    >
      {children}
    </motion.section>
  );
}

function SummaryReveal({
  children,
  delay,
  className = "",
}: {
  children: ReactNode;
  delay: number;
  className?: string;
}) {
  return (
    <motion.div
      className={`summary-reveal ${className}`}
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: motionTokens.normal,
        delay,
        ease: motionTokens.ease,
      }}
    >
      {children}
    </motion.div>
  );
}

export function DashboardPage() {
  const navigate = useNavigate();
  const { transactions, piggies, groups, budgets, accounts, cards, hidden } =
    useAppData();
  const latestMonth =
    [...transactions]
      .sort((a, b) => b.date.localeCompare(a.date))[0]
      ?.date.slice(0, 7) ?? new Date().toISOString().slice(0, 7);
  const [referenceMonth, setReferenceMonth] = useState(latestMonth);
  const monthTransactions = personalLedgerTransactions(transactions).filter(
    (item) => item.date.startsWith(referenceMonth),
  );
  const income = monthTransactions
    .filter((item) => item.type === "INCOME")
    .reduce((total, item) => total + item.amount, 0);
  const expenses = monthTransactions
    .filter((item) => item.type === "EXPENSE")
    .reduce((total, item) => total + item.amount, 0);
  const incomeCount = monthTransactions.filter(
    (item) => item.type === "INCOME",
  ).length;
  const expenseCount = monthTransactions.filter(
    (item) => item.type === "EXPENSE",
  ).length;
  const obligations = expenseObligations(monthTransactions);
  const committed = obligations.reduce((total, item) => total + item.amount, 0);
  const committedNeedsAttention = obligations.some(
    (item) => item.status === "OVERDUE",
  );
  const availableBalance = accounts.reduce(
    (total, account) => total + account.balance,
    0,
  );
  const upcoming = [...obligations]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 4);
  const allCategories = spendingByCategory(monthTransactions).sort(
    (a, b) => b.amount - a.amount,
  );
  const totalCategorySpend = allCategories.reduce(
    (total, item) => total + item.amount,
    0,
  );
  const categories =
    allCategories.length > 4
      ? [
          ...allCategories.slice(0, 3),
          {
            categoryId: "__other__",
            name: "Outros",
            amount: allCategories
              .slice(3)
              .reduce((total, item) => total + item.amount, 0),
          },
        ]
      : allCategories.slice(0, 4);
  const budgetItems = budgets
    .filter((budget) => budget.referenceMonth === referenceMonth)
    .map((budget) => ({
      ...budget,
      currentAmount: budgetSpent(budget, transactions),
    }))
    .sort(
      (a, b) =>
        b.currentAmount / b.limitAmount - a.currentAmount / a.limitAmount,
    )
    .slice(0, 3);
  const flow = Object.entries(
    monthTransactions.reduce<
      Record<string, { income: number; expense: number }>
    >((all, item) => {
      const value = all[item.date] ?? { income: 0, expense: 0 };
      if (item.type === "INCOME") value.income += item.amount;
      if (item.type === "EXPENSE") value.expense += item.amount;
      all[item.date] = value;
      return all;
    }, {}),
  )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, values]) => ({ day: date.slice(8), ...values }));
  const recent = [...transactions]
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
    )
    .slice(0, 6);
  const setMonthOffset = (offset: number) => {
    const date = new Date(`${referenceMonth}-01T12:00:00`);
    date.setMonth(date.getMonth() + offset);
    setReferenceMonth(date.toISOString().slice(0, 7));
  };

  return (
    <div className="dashboard-page">
      <motion.div
        className="dashboard-header-block"
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: motionTokens.normal, ease: motionTokens.ease }}
      >
        <PageHeader
          eyebrow="Visão financeira"
          title="Visão geral"
          description="Acompanhe suas decisões do mês em um só lugar."
          action={
            <Button onClick={() => navigate("/transactions?new=1")}>
              <Plus size={16} />
              Novo lançamento
            </Button>
          }
        />
        <div className="period-control" aria-label="Período de referência">
          <button aria-label="Mês anterior" onClick={() => setMonthOffset(-1)}>
            <ChevronLeft size={15} />
          </button>
          <AnimatePresence initial={false} mode="wait">
            <motion.strong
              key={referenceMonth}
              initial={{ opacity: 0, y: 2 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -2 }}
              transition={{
                duration: motionTokens.fast,
                ease: motionTokens.ease,
              }}
            >
              {formatMonth(referenceMonth)}
            </motion.strong>
          </AnimatePresence>
          <button aria-label="Próximo mês" onClick={() => setMonthOffset(1)}>
            <ChevronRight size={15} />
          </button>
        </div>
      </motion.div>

      <section className="dashboard-financial" aria-label="Resumo financeiro">
        <SummaryReveal delay={0.03} className="balance-summary-reveal">
          <Card className="balance-card dashboard-balance">
            <div className="summary-label balance-kicker">
              <Wallet size={18} strokeWidth={1.5} />
              <span>Saldo disponível</span>
            </div>
            <MoneyValue
              amount={availableBalance}
              hidden={hidden}
              size="large"
            />
            <div className="balance-footer">
              <span>
                {accounts.length} conta{accounts.length === 1 ? "" : "s"}{" "}
                disponível{accounts.length === 1 ? "" : "is"}
              </span>
              <i aria-hidden="true">·</i>
              <span>Saldo transacional atual</span>
            </div>
          </Card>
        </SummaryReveal>
        <div className="financial-stats">
          <SummaryReveal delay={0.06}>
            <Card className="stat-card income-stat">
              <div className="summary-label stat-label">
                <span>Receitas</span>
                <ArrowUpRight size={18} strokeWidth={1.5} />
              </div>
              <MoneyValue amount={income} type="income" hidden={hidden} />
              <small>
                {incomeCount} {incomeCount === 1 ? "entrada" : "entradas"} no
                período
              </small>
            </Card>
          </SummaryReveal>
          <SummaryReveal delay={0.075}>
            <Card className="stat-card expense-stat">
              <div className="summary-label stat-label">
                <span>Despesas</span>
                <ArrowDownRight size={18} strokeWidth={1.5} />
              </div>
              <MoneyValue amount={expenses} type="expense" hidden={hidden} />
              <small>
                {expenseCount} {expenseCount === 1 ? "saída" : "saídas"} no
                período
              </small>
            </Card>
          </SummaryReveal>
          <SummaryReveal delay={0.09} className="committed-summary-reveal">
            <Card
              className={`stat-card committed-card ${committedNeedsAttention ? "attention" : ""}`}
            >
              <div className="summary-label stat-label">
                <span>Comprometido</span>
                <CalendarClock size={18} strokeWidth={1.5} />
              </div>
              <MoneyValue amount={committed} hidden={hidden} />
              <small>Contas pendentes ou atrasadas neste mês.</small>
            </Card>
          </SummaryReveal>
        </div>
      </section>

      <DashboardSection index={3}>
        <div className="section-heading">
          <div>
            <h2>Fluxo financeiro</h2>
            <p>
              Receitas e despesas ao longo de {formatMonth(referenceMonth)}.
            </p>
          </div>
        </div>
        <div className="dashboard-flow">
          <Card className="flow-card">
            {flow.length ? (
              <ResponsiveContainer width="100%" height={276}>
                <BarChart data={flow} barGap={5}>
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "#9CA3AF", fontSize: 11 }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "#9CA3AF", fontSize: 10 }}
                    width={40}
                  />
                  <Tooltip
                    cursor={{ fill: "#23262E" }}
                    contentStyle={{
                      background: "#1A1C21",
                      border: "1px solid #2A2D35",
                      borderRadius: 2,
                      color: "#F3F4F6",
                    }}
                    formatter={(value: number) => formatCurrency(value, hidden)}
                  />
                  <Bar
                    dataKey="income"
                    name="Receitas"
                    fill="#4A7C59"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="expense"
                    name="Despesas"
                    fill="#9E3B46"
                    radius={[0, 0, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState
                title="Sem movimentações neste período"
                detail="O fluxo aparece quando houver lançamentos."
              />
            )}
          </Card>
          <Card className="category-card">
            <div className="section-heading">
              <div>
                <h2>Gastos por categoria</h2>
                <p>Distribuição das despesas do período.</p>
              </div>
            </div>
            {categories.length ? (
              <>
                <div className="category-donut">
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie
                        data={categories}
                        dataKey="amount"
                        innerRadius={47}
                        outerRadius={66}
                        stroke="none"
                      >
                        {categories.map((item) => (
                          <Cell
                            key={item.categoryId}
                            fill={categoryToneColor(item.categoryId)}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          background: "#1A1C21",
                          border: "1px solid #2A2D35",
                          borderRadius: 2,
                          color: "#F3F4F6",
                        }}
                        formatter={(value: number) =>
                          formatCurrency(value, hidden)
                        }
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="category-list">
                  {categories.map((item) => (
                    <div className="category-row" key={item.categoryId}>
                      <i
                        className="dot"
                        style={{ background: categoryToneColor(item.categoryId) }}
                      />
                      <span>{item.name}</span>
                      <small>{percent(item.amount, totalCategorySpend)}%</small>
                      <MoneyValue
                        amount={item.amount}
                        hidden={hidden}
                        size="small"
                      />
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <EmptyState
                title="Sem gastos neste período"
                detail="As despesas aparecerão aqui."
              />
            )}
          </Card>
        </div>
      </DashboardSection>

      <DashboardSection index={4} className="dashboard-duo">
        <Card>
          <div className="section-heading">
            <div>
              <h2>Próximos compromissos</h2>
              <p>Contas previstas para o período selecionado.</p>
            </div>
            <Button variant="ghost" onClick={() => navigate("/calendar")}>
              Calendário
            </Button>
          </div>
          {upcoming.length ? (
            upcoming.map((item) => (
              <button
                className="bill-row dashboard-bill-row"
                key={item.id}
                onClick={() =>
                  navigate(
                    `/transactions?q=${encodeURIComponent(item.description)}`,
                  )
                }
              >
                <span
                  className={`bill-date ${item.status === "OVERDUE" ? "overdue" : ""}`}
                >
                  {formatShortDate(item.date)}
                </span>
                <span className="bill-info">
                  <strong>{item.description}</strong>
                  <small>
                    {accountName(item.creditCardId ?? item.accountId, accounts, cards)} ·{" "}
                    {item.status === "OVERDUE" ? "Atrasado" : "Pendente"}
                  </small>
                </span>
                <MoneyValue amount={item.amount} hidden={hidden} size="small" />
              </button>
            ))
          ) : (
            <EmptyState
              title="Nenhum compromisso neste período"
              detail="Contas pendentes aparecem aqui."
            />
          )}
        </Card>
        <Card>
          <div className="section-heading">
            <div>
              <h2>Orçamentos</h2>
              <p>Limites mais próximos.</p>
            </div>
            <Button variant="ghost" onClick={() => navigate("/budgets")}>
              Ver todos
            </Button>
          </div>
          {budgetItems.length ? (
            budgetItems.map((item) => {
              const usage = percent(item.currentAmount, item.limitAmount);
              const color =
                usage >= 100 ? "#9E3B46" : usage >= 80 ? "#C29B6F" : "#4A7C59";
              const status =
                usage >= 100 ? "Excedido" : usage >= 80 ? "Atenção" : "Seguro";
              return (
                <button
                  className="dashboard-budget-row"
                  key={item.id}
                  onClick={() => navigate(`/budgets/${item.id}`)}
                >
                  <span>
                    <strong>{categoryName(item.categoryId)}</strong>
                    <small>
                      <MoneyValue
                        amount={item.currentAmount}
                        hidden={hidden}
                        size="small"
                      />{" "}
                      de {formatCurrency(item.limitAmount, hidden)}
                    </small>
                  </span>
                  <span>
                    {usage}% · {status}
                  </span>
                  <Progress value={usage} color={color} />
                  <small className="dashboard-remaining">
                    {formatCurrency(
                      Math.max(0, item.limitAmount - item.currentAmount),
                      hidden,
                    )}{" "}
                    restante
                  </small>
                </button>
              );
            })
          ) : (
            <EmptyState
              title="Nenhum orçamento neste mês"
              detail="Crie limites para acompanhar seus gastos."
            />
          )}
        </Card>
      </DashboardSection>

      <DashboardSection index={5}>
        <div className="section-heading">
          <div>
            <h2>Planejamento</h2>
            <p>Metas pessoais e objetivos compartilhados.</p>
          </div>
        </div>
        <div className="dashboard-duo">
          <Card>
            <div className="section-heading">
              <div>
                <h2>Metas pessoais</h2>
                <p>{formatCurrency(piggyTotal(piggies), hidden)} guardados</p>
              </div>
              <Button variant="ghost" onClick={() => navigate("/piggy-banks")}>
                Ver todos
              </Button>
            </div>
            {piggies.length ? (
              piggies.slice(0, 3).map((item) => (
                <button
                  className="dashboard-plan-row"
                  key={item.id}
                  onClick={() => navigate(`/piggy-banks/${item.id}`)}
                >
                  <span className="plan-icon">
                    <CircleDollarSign size={16} />
                  </span>
                  <span>
                    <strong>{item.name}</strong>
                    <small>
                      <MoneyValue
                        amount={item.currentAmount}
                        hidden={hidden}
                        size="small"
                      />{" "}
                      de {formatCurrency(item.targetAmount, hidden)}
                    </small>
                    <Progress
                      value={percent(item.currentAmount, item.targetAmount)}
                      color={
                        item.status === "COMPLETED" ? "#C29B6F" : "#4A7C59"
                      }
                    />
                    {item.currentAmount > item.targetAmount && (
                      <small className="goal-overage">
                        {formatCurrency(
                          item.currentAmount - item.targetAmount,
                          hidden,
                        )}{" "}
                        acima da meta
                      </small>
                    )}
                  </span>
                  <span>
                    {item.status === "COMPLETED"
                      ? "Concluída"
                      : `${percent(item.currentAmount, item.targetAmount)}%`}
                  </span>
                </button>
              ))
            ) : (
              <EmptyState
                title="Nenhuma meta pessoal ativa"
                detail="Crie um porquinho para planejar uma meta."
              />
            )}
          </Card>
          <Card>
            <div className="section-heading">
              <div>
                <h2>Grupos</h2>
                <p>Planejamento compartilhado.</p>
              </div>
              <Button variant="ghost" onClick={() => navigate("/groups")}>
                Ver todos
              </Button>
            </div>
            {groups.length ? (
              groups.slice(0, 3).map((item) => {
                const fund = groupFundValue(item);
                return (
                  <button
                    className="dashboard-plan-row"
                    key={item.id}
                    onClick={() => navigate(`/groups/${item.id}`)}
                  >
                    <span className="plan-icon">
                      <CircleDollarSign size={16} />
                    </span>
                    <span>
                      <strong>{item.name}</strong>
                      <small>
                        {groupLabel(item.type)} · {item.members.length}{" "}
                        participante(s)
                      </small>
                      {item.targetAmount && (
                        <>
                          <small>
                            <MoneyValue
                              amount={fund}
                              hidden={hidden}
                              size="small"
                            />{" "}
                            de {formatCurrency(item.targetAmount, hidden)}
                          </small>
                          <Progress value={percent(fund, item.targetAmount)} />
                        </>
                      )}
                    </span>
                    {item.targetAmount && (
                      <span>{percent(fund, item.targetAmount)}%</span>
                    )}
                  </button>
                );
              })
            ) : (
              <EmptyState
                title="Nenhum planejamento compartilhado"
                detail="Crie ou entre em um grupo para acompanhar objetivos juntos."
              />
            )}
          </Card>
        </div>
      </DashboardSection>

      <DashboardSection index={6}>
        <Card>
          <div className="section-heading">
            <div>
              <h2>Atividade recente</h2>
              <p>Histórico mais recente, independente do mês selecionado.</p>
            </div>
            <Button variant="ghost" onClick={() => navigate("/transactions")}>
              Ver todos os lançamentos <ArrowRight size={14} />
            </Button>
          </div>
          {recent.length ? (
            recent.map((item) => (
              <motion.button
                layout
                className="transaction-row dashboard-transaction-row"
                key={item.id}
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: motionTokens.fast,
                  ease: motionTokens.ease,
                }}
                onClick={() =>
                  navigate(
                    `/transactions?q=${encodeURIComponent(item.description)}`,
                  )
                }
              >
                <span
                  className={`transaction-icon ${item.type === "INCOME" ? "income" : item.type === "EXPENSE" ? "expense" : ""}`}
                >
                  {item.type === "INCOME" ? (
                    <ArrowUpRight size={15} />
                  ) : item.type === "EXPENSE" ? (
                    <ArrowDownRight size={15} />
                  ) : (
                    <ArrowLeftRight size={15} />
                  )}
                </span>
                <span className="transaction-info">
                  <strong>{item.description}</strong>
                  <small>
                    {item.financialScope === "SHARED"
                      ? "Fundo compartilhado"
                      : item.type === "TRANSFER"
                        ? "Transferência"
                        : categoryName(item.categoryId)}{" "}
                    · {formatDate(item.date)}
                  </small>
                </span>
                <MoneyValue
                  amount={item.amount}
                  type={
                    item.type === "INCOME"
                      ? "income"
                      : item.type === "EXPENSE"
                        ? "expense"
                        : undefined
                  }
                  hidden={hidden}
                  size="small"
                />
              </motion.button>
            ))
          ) : (
            <EmptyState
              title="Nenhuma atividade recente"
              detail="Os lançamentos aparecem aqui assim que forem registrados."
            />
          )}
        </Card>
      </DashboardSection>
    </div>
  );
}

import { fromCents, toCents } from "../core/money.js";

export function calculatePercentage(current:number,total:number){return total<=0?0:Math.min(100,Math.round((current/total)*10000)/100)}
export function calculateSavingsRate(income:number,expenses:number){return income<=0?0:Math.round(((income-expenses)/income)*10000)/100}
export function calculateBudgetStatus(spent:number,limit:number){if(spent>limit)return'EXCEEDED';if(spent===limit&&limit>0)return'LIMIT';if(limit>0&&spent/limit>=.8)return'WARNING';return'SAFE'}
export function calculateEstimatedCompletion(target:number,current:number,monthly:number,from=new Date()){
  if(current>=target)return{monthsRemaining:0,estimatedDate:from.toISOString().slice(0,10),completed:true};
  if(monthly<=0)return{monthsRemaining:null,estimatedDate:null,completed:false};
  const monthsRemaining=Math.ceil((target-current)/monthly);
  const date=new Date(from);
  const day=date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth()+monthsRemaining);
  const lastDay=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
  date.setUTCDate(Math.min(day,lastDay));
  return{monthsRemaining,estimatedDate:date.toISOString().slice(0,10),completed:false};
}
function splitCents(amount: number, memberIds: string[]) {
  const cents = toCents(amount);
  if (cents <= 0) throw new Error("Informe um valor de pelo menos um centavo.");
  if (!memberIds.length) throw new Error("Informe pelo menos um participante na divisão.");
  if (memberIds.some((id) => !id) || new Set(memberIds).size !== memberIds.length)
    throw new Error("A divisão contém participantes inválidos ou repetidos.");
  return cents;
}

/** Allocate whole cents by largest remainder, preserving both the total and nonnegative shares. */
function weightedSplit(amount: number, items: { memberId: string; weight: number }[]) {
  const cents = splitCents(amount, items.map((item) => item.memberId));
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  if (!Number.isFinite(total) || total <= 0 || items.some((item) => !Number.isFinite(item.weight) || item.weight < 0))
    throw new Error("Informe pesos válidos para a divisão.");
  const allocations = items.map((item, index) => {
    const exact = cents * (item.weight / total);
    return { index, cents: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  const remaining = cents - allocations.reduce((sum, item) => sum + item.cents, 0);
  const order = [...allocations].sort((left, right) => right.remainder - left.remainder || left.index - right.index);
  for (let index = 0; index < remaining; index++) order[index % order.length].cents += 1;
  return items.map((item, index) => ({ memberId: item.memberId, amount: fromCents(allocations[index].cents) }));
}

export function splitEvenly(amount: number, memberIds: string[]) {
  return weightedSplit(amount, memberIds.map((memberId) => ({ memberId, weight: 1 })));
}
export function splitByPercentage(amount: number, shares: { memberId: string; percentage: number }[]) {
  const total = shares.reduce((sum, item) => sum + item.percentage, 0);
  if (!Number.isFinite(total) || Math.abs(total - 100) > .001) throw new Error("Percentages must total 100");
  return weightedSplit(amount, shares.map((item) => ({ memberId: item.memberId, weight: item.percentage })));
}
export function splitByShares(amount: number, shares: { memberId: string; shares: number }[]) {
  if (shares.some((item) => !Number.isFinite(item.shares) || item.shares <= 0)) throw new Error("Shares must be positive");
  return weightedSplit(amount, shares.map((item) => ({ memberId: item.memberId, weight: item.shares })));
}
export function splitManual(amount: number, shares: { memberId: string; amount: number }[]) {
  const cents = splitCents(amount, shares.map((item) => item.memberId));
  if (shares.some((item) => !Number.isFinite(item.amount) || item.amount < 0)) throw new Error("Informe valores válidos para a divisão.");
  const normalized = shares.map((item) => ({ memberId: item.memberId, amount: fromCents(toCents(item.amount)) }));
  if (normalized.reduce((sum, item) => sum + toCents(item.amount), 0) !== cents) throw new Error("Manual split must match total");
  return normalized;
}

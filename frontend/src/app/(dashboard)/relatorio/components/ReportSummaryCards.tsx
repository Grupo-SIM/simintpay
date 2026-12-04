import {
  ArrowDownToLine,
  Banknote,
  CreditCard,
  DollarSign,
  Hash,
  Percent,
  Receipt,
  TrendingUp,
  Users,
} from 'lucide-react';
import { ReportMovementSections } from './ReportMovementSections';
import { MetricCard } from './MetricCard';
import { ReportMetricSection } from './ReportMetricSection';
import { SaleCostBreakdown } from './SaleCostBreakdown';
import type { ReportSummary } from './report-types';
import { reportMoney } from './report-types';

export function ReportSummaryCards({ data }: { data: ReportSummary }) {
  const s = data.summary;
  // Coproduction receipts count as sales, revenue and gross profit of the overview.
  const coSales = data.coproducao?.creditedCount ?? 0;
  const coCents = data.coproducao?.creditedCents ?? 0;
  // Comissões de afiliado creditadas entram no lucro, nunca como receita integral da venda.
  const affiliateCents = data.afiliacao?.creditedCents ?? 0;
  const grossProfitCents = s.netCents + coCents + affiliateCents;
  const saleCostsCents = s.saleCosts?.costsCents ?? 0;
  const netProfitCents = grossProfitCents - saleCostsCents;
  return (
    <div className="flex flex-col gap-8">
      <ReportMetricSection title="Visão Geral">
        <MetricCard
          label="Total de vendas"
          value={String(s.salesCount + coSales)}
          icon={Hash}
          tooltip="Transações aprovadas no período, incluindo recebimentos de coprodução creditados."
          valueClassName="text-sky-600 dark:text-sky-400"
          iconClassName="text-sky-600 dark:text-sky-400"
        />
        <MetricCard
          label="Receita Total"
          value={reportMoney(s.grossCents + coCents)}
          icon={TrendingUp}
          tooltip="Valor bruto das vendas aprovadas, somado às participações de coprodução creditadas."
          valueClassName="text-emerald-600 dark:text-emerald-400"
          iconClassName="text-emerald-600 dark:text-emerald-400"
        />
        <MetricCard
          label="Lucro bruto"
          value={reportMoney(grossProfitCents)}
          icon={Banknote}
          tooltip="Líquido das vendas, participações de coprodução e comissões de afiliado antes dos custos."
          valueClassName="text-cyan-600 dark:text-cyan-400"
          iconClassName="text-cyan-600 dark:text-cyan-400"
        />
        <MetricCard
          label="Lucro líquido"
          value={reportMoney(netProfitCents)}
          icon={DollarSign}
          tooltip="Lucro bruto menos os custos por venda (definidos na oferta ou informados pela plataforma)."
          valueClassName={
            netProfitCents < 0
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-amber-600 dark:text-amber-400'
          }
          iconClassName="text-amber-600 dark:text-amber-400"
        />
        <MetricCard
          label="Quantidade de clientes"
          value={
            s.customersCount == null
              ? 'Não informado'
              : s.customersCount.toLocaleString('pt-BR')
          }
          icon={Users}
          tooltip="Compradores únicos por CPF nas vendas aprovadas do período. Compras sem CPF não entram na contagem."
          valueClassName="text-blue-600 dark:text-blue-400"
          iconClassName="text-blue-600 dark:text-blue-400"
        />
      </ReportMetricSection>
      <ReportMetricSection title="Custos">
        <MetricCard
          label="Total de taxas SimIntPay"
          value={reportMoney(s.feesCents)}
          icon={Percent}
          tooltip="Total de taxas cobradas nas vendas do período."
          valueClassName="text-rose-600 dark:text-rose-400"
          iconClassName="text-rose-600 dark:text-rose-400"
        />
        <MetricCard
          label="Juros brutos"
          value={reportMoney(s.interestCents ?? 0)}
          icon={CreditCard}
          tooltip="Juros de parcelamento cobrados do comprador nas vendas do período."
          valueClassName="text-rose-600 dark:text-rose-400"
          iconClassName="text-rose-600 dark:text-rose-400"
        />
        <MetricCard
          label="Taxa de saque"
          value={
            s.withdrawalFeesCents == null
              ? 'Não informado'
              : reportMoney(s.withdrawalFeesCents)
          }
          icon={ArrowDownToLine}
          tooltip="Total de taxa cobrada nos saques do período."
          valueClassName="text-rose-600 dark:text-rose-400"
          iconClassName="text-rose-600 dark:text-rose-400"
        />
        <MetricCard
          label="Custos por venda"
          value={reportMoney(saleCostsCents)}
          detail={`${(s.saleCosts?.salesWithCosts ?? 0).toLocaleString('pt-BR')} vendas com custo`}
          icon={Receipt}
          tooltip="Custos reais das vendas aprovadas do período (ex.: domínio, servidor), da oferta ou informados pela plataforma."
          valueClassName="text-rose-600 dark:text-rose-400"
          iconClassName="text-rose-600 dark:text-rose-400"
        />
      </ReportMetricSection>
      <SaleCostBreakdown costs={s.saleCosts} />
      <ReportMovementSections
        summary={s}
        coproducao={data.coproducao}
        afiliacao={data.afiliacao}
        afiliados={data.afiliados}
        hasPlatforms={data.platformsCount > 0}
      />
      {!s.historicalAttributionComplete && (
        <p role="status" className="text-sm text-amber-600">
          Histórico com atribuição incompleta. Lançamentos sem identificação ou
          líquido persistido não foram estimados.
        </p>
      )}
    </div>
  );
}

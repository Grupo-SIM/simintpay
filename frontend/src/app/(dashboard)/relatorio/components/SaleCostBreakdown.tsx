import { Receipt } from 'lucide-react';
import { MetricCard } from './MetricCard';
import { ReportMetricSection } from './ReportMetricSection';
import { reportMoney, type SaleCostsSummary } from './report-types';

/** Custos nomeados das vendas aprovadas (oferta + informados pela plataforma), um card por nome. */
export function SaleCostBreakdown({ costs }: { costs?: SaleCostsSummary }) {
  if (!costs?.byName.length) return null;
  return (
    <ReportMetricSection title="Custos por venda">
      {costs.byName.map((cost) => (
        <MetricCard
          key={cost.name}
          label={cost.name}
          value={reportMoney(cost.amountCents)}
          detail={`${cost.salesCount.toLocaleString('pt-BR')} ${cost.salesCount === 1 ? 'venda' : 'vendas'}`}
          tooltip="Soma deste custo nas vendas aprovadas do período: valor da oferta vigente na venda ou o informado pela plataforma."
          icon={Receipt}
          valueClassName="text-rose-600 dark:text-rose-400"
          iconClassName="text-rose-600 dark:text-rose-400"
        />
      ))}
    </ReportMetricSection>
  );
}

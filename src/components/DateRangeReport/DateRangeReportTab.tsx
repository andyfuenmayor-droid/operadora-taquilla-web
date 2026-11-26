import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { 
  fetchFullCycleMetrics, 
  type CurrencyOperationalMetrics 
} from '../../utils/operationalDashboard';
import { formatMoney, getTodayDateString } from '../../utils/formatters';
import {
  RefreshCw,
  DollarSign,
  Award,
  Receipt,
  Building2,
  TrendingUp,
  Users,
  Share2,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  XCircle,
  Clock,
  CreditCard,
  ShieldCheck,
  UserCheck,
  Calendar,
  Coins,
  FileText,
  Trophy,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface CashierOption {
  id: string;
  nombre: string;
}

export const DateRangeReportTab: React.FC = () => {
  const { user, agency, systemCycle, assignedCurrencies, assignedSystems } = useAuth();
  const [desde, setDesde] = useState(systemCycle?.desde || getTodayDateString());
  const [hasta, setHasta] = useState(systemCycle?.hasta || getTodayDateString());

  const [loading, setLoading] = useState(false);
  const [metricsByCurrency, setMetricsByCurrency] = useState<Record<string, CurrencyOperationalMetrics>>({});
  const [selectedCurrency, setSelectedCurrency] = useState<string>(assignedCurrencies[0] || 'BS');
  
  // Supervisor cashier filter
  const [cashiersList, setCashiersList] = useState<CashierOption[]>([]);
  const [selectedCashier, setSelectedCashier] = useState<string>('all');

  // Accordion open/close states
  const [openGastos, setOpenGastos] = useState(false);
  const [openPagosOrdinarios, setOpenPagosOrdinarios] = useState(false);
  const [openPagosPremios, setOpenPagosPremios] = useState(false);
  const [copied, setCopied] = useState(false);

  const agencyName = agency?.nombre_agencia || '';
  const isSupervisor = user?.rol === 'supervisor' || user?.rol === 'admin';
  const isCajero = user?.rol === 'cajero';
  const isAgencia = user?.rol === 'agencia';

  // Mantener moneda seleccionada dentro de las asignadas
  useEffect(() => {
    if (assignedCurrencies.length > 0 && !assignedCurrencies.includes(selectedCurrency)) {
      setSelectedCurrency(assignedCurrencies[0]);
    }
  }, [assignedCurrencies, selectedCurrency]);

  // Cargar lista de cajeros si es supervisor
  useEffect(() => {
    if (isSupervisor) {
      const fetchCashiers = async () => {
        try {
          let q = supabase
            .table('taquilla_usuarios')
            .select('id, usuario, nombre_cajero, rol')
            .eq('rol', 'cajero');

          if (agency?.id) {
            q = q.eq('agencia_id', agency.id);
          }

          const { data } = await q;

          const cajeros = (data || []).map((u: any) => ({
            id: String(u.id),
            nombre: u.nombre_cajero || u.usuario,
          }));
          setCashiersList(cajeros);
        } catch (err) {
          console.error('Error fetching cashiers:', err);
        }
      };
      fetchCashiers();
    }
  }, [isSupervisor, agency?.id]);

  // Sincronizar fechas iniciales con el ciclo administrativo
  useEffect(() => {
    if (systemCycle?.desde && systemCycle?.hasta) {
      setDesde(systemCycle.desde);
      setHasta(systemCycle.hasta);
    }
  }, [systemCycle?.desde, systemCycle?.hasta]);

  const fetchReportData = useCallback(async (force = false) => {
    if (!agencyName || !desde || !hasta) return;
    setLoading(true);

    try {
      const filterCajero = isSupervisor ? selectedCashier : (isCajero ? String(user?.id) : null);
      const data = await fetchFullCycleMetrics(
        agencyName,
        systemCycle,
        assignedCurrencies,
        assignedSystems,
        user,
        agency,
        {
          customDesde: desde,
          customHasta: hasta,
          filterCajeroId: filterCajero,
          forceRefresh: force
        }
      );
      setMetricsByCurrency(data);
    } catch (err) {
      console.error('Error fetching date range report:', err);
    } finally {
      setLoading(false);
    }
  }, [agencyName, desde, hasta, isSupervisor, isCajero, selectedCashier, user, agency, systemCycle, assignedCurrencies, assignedSystems]);

  useEffect(() => {
    if (agencyName && desde && hasta) {
      fetchReportData();
    }
  }, [fetchReportData, agencyName, desde, hasta]);

  const activeMetrics = metricsByCurrency[selectedCurrency];

  const handleCopyTicket = () => {
    if (!activeMetrics?.rawTicketText) return;
    navigator.clipboard.writeText(activeMetrics.rawTicketText);
    setCopied(true);
    confetti({ particleCount: 25, spread: 50, origin: { y: 0.8 } });
    setTimeout(() => setCopied(false), 2500);
  };

  const handleShareWhatsApp = () => {
    if (!activeMetrics?.rawTicketText) return;
    const url = `https://wa.me/?text=${encodeURIComponent(activeMetrics.rawTicketText)}`;
    window.open(url, '_blank');
  };

  const renderStatusBadge = (confirmado?: boolean, rechazado?: boolean) => {
    if (rechazado) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30">
          <XCircle className="w-3 h-3" strokeWidth={1.75} />
          Rechazado
        </span>
      );
    }
    if (confirmado) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
          <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
          Confirmado
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-white/10">
        <Clock className="w-3 h-3" strokeWidth={1.75} />
        Pendiente
      </span>
    );
  };

  return (
    <div className="space-y-6 animate-fadeIn pb-8">
      {/* 1. Header de Filtros: Fechas y Rol */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-4 transition-colors">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">Desde:</label>
            <input
              type="date"
              value={desde}
              onChange={(e) => setDesde(e.target.value)}
              className="bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-50 font-mono tabular-nums font-medium focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
            />
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">Hasta:</label>
            <input
              type="date"
              value={hasta}
              onChange={(e) => setHasta(e.target.value)}
              className="bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-50 font-mono tabular-nums font-medium focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
            />
          </div>

          {isSupervisor && (
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
              <select
                value={selectedCashier}
                onChange={(e) => setSelectedCashier(e.target.value)}
                className="bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-50 font-medium focus:outline-none focus:border-indigo-600 cursor-pointer"
              >
                <option value="all">Todos los cajeros</option>
                {cashiersList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isAgencia && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-zinc-800 border border-slate-200/80 dark:border-white/10 text-xs text-slate-700 dark:text-zinc-200 font-medium">
              <Building2 className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
              <span>Consolidado General (Agencia)</span>
            </div>
          )}

          {isCajero && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-zinc-800 border border-slate-200/80 dark:border-white/10 text-xs text-slate-700 dark:text-zinc-200 font-medium">
              <UserCheck className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
              <span>Mi Caja ({user?.nombre || user?.usuario})</span>
            </div>
          )}
        </div>

        <button
          onClick={() => fetchReportData(true)}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all shadow-xs cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
          <span>Actualizar</span>
        </button>
      </div>

      {/* 2. Selector de Pestañas Multimoneda */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        {assignedCurrencies.map((curr) => {
          const isActive = selectedCurrency === curr;
          return (
            <button
              key={curr}
              onClick={() => setSelectedCurrency(curr)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                  : 'bg-white dark:bg-zinc-900/70 border-slate-200/80 dark:border-white/10 text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800'
              }`}
            >
              <Coins className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-slate-400'}`} strokeWidth={1.75} />
              <span>Reportes {curr}</span>
            </button>
          );
        })}
      </div>

      {/* 3. Barra Unificada de KPIs + Estado de Cuenta Vertical */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-zinc-50">
          <TrendingUp className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
          <span>Resumen General ({selectedCurrency})</span>
        </div>

        <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-xs overflow-hidden">
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-white/10">
            <div className="p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400 flex items-center justify-between">
                <span>Ventas</span>
                <DollarSign className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50">
                {formatMoney(activeMetrics?.ventas ?? 0, selectedCurrency)}
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400 flex items-center justify-between">
                <span>Comisión</span>
                <Receipt className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50">
                {formatMoney(activeMetrics?.comisiones ?? 0, selectedCurrency)}
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400 flex items-center justify-between">
                <span>Premios</span>
                <Award className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50">
                {formatMoney(activeMetrics?.premios ?? 0, selectedCurrency)}
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400 flex items-center justify-between">
                <span>Saldo Operativo</span>
                <CreditCard className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50">
                {formatMoney(activeMetrics?.resultadoOp ?? 0, selectedCurrency)}
              </div>
              {(activeMetrics?.participacionAgencia ?? 0) > 0 && (
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 font-mono tabular-nums mt-1">
                  Neto − Part. ({formatMoney(activeMetrics?.participacionAgencia ?? 0, selectedCurrency)})
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Conciliación Vertical del Periodo (Recibo Bancario) */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs space-y-2.5 text-xs">
        <div className="flex items-center justify-between pb-2.5 border-b border-slate-200/80 dark:border-white/10">
          <span className="font-semibold uppercase tracking-wider text-slate-700 dark:text-zinc-200 flex items-center gap-2">
            <FileText className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            <span>Conciliación del Periodo ({selectedCurrency})</span>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2 pt-1">
          <div className="flex justify-between items-center">
            <span className="text-slate-500 dark:text-zinc-400">Saldo Anterior ({selectedCurrency})</span>
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-50">
              {formatMoney(activeMetrics?.saldoAnterior ?? 0, selectedCurrency)}
            </span>
          </div>

          <div className="flex justify-between items-center">
            <span className="text-slate-500 dark:text-zinc-400">
              {(activeMetrics?.participacionAgencia ?? 0) > 0 ? '(+) Resultado Neto' : '(+) Resultado Hoy / Periodo'}
            </span>
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-50">
              {formatMoney(activeMetrics?.resultadoBruto ?? (activeMetrics?.resultadoOp ?? 0), selectedCurrency)}
            </span>
          </div>

          {(activeMetrics?.participacionAgencia ?? 0) > 0 && (
            <div className="flex justify-between items-center">
              <span className="text-slate-500 dark:text-zinc-400">(-) Part. Agencia</span>
              <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-50">
                -{formatMoney(activeMetrics?.participacionAgencia ?? 0, selectedCurrency)}
              </span>
            </div>
          )}

          <div className="flex justify-between items-center">
            <span className="text-slate-500 dark:text-zinc-400">(-) Gastos</span>
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-50">
              -{formatMoney(activeMetrics?.gastos ?? 0, selectedCurrency)}
            </span>
          </div>

          <div className="flex justify-between items-center">
            <span className="text-slate-500 dark:text-zinc-400">(-) Pagos Bancos</span>
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-50">
              -{formatMoney(activeMetrics?.pagoBanco ?? 0, selectedCurrency)}
            </span>
          </div>

          <div className="flex justify-between items-center">
            <span className="text-slate-500 dark:text-zinc-400">(-) Pago Efectivo</span>
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-50">
              -{formatMoney(activeMetrics?.pagoEfectivo ?? 0, selectedCurrency)}
            </span>
          </div>

          <div className="flex justify-between items-center">
            <span className="text-slate-500 dark:text-zinc-400">(+) Pago Pérdidas / Premios</span>
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-50">
              +{formatMoney(activeMetrics?.pagoPremios ?? 0, selectedCurrency)}
            </span>
          </div>
        </div>

        <div className="pt-3 border-t border-dashed border-slate-200 dark:border-white/10 flex items-center justify-between">
          <span className="font-semibold text-slate-900 dark:text-zinc-50">Saldo Actual ({selectedCurrency})</span>
          <span
            className={`text-sm font-bold font-mono tabular-nums tracking-tight ${
              (activeMetrics?.saldoActual ?? 0) > 0.005
                ? 'text-rose-600 dark:text-rose-400'
                : (activeMetrics?.saldoActual ?? 0) < -0.005
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-900 dark:text-zinc-50'
            }`}
          >
            {(activeMetrics?.saldoActual ?? 0) < -0.005
              ? `+${formatMoney(Math.abs(activeMetrics?.saldoActual ?? 0), selectedCurrency)} (A favor)`
              : (activeMetrics?.saldoActual ?? 0) > 0.005
              ? `${formatMoney(activeMetrics?.saldoActual ?? 0, selectedCurrency)} (Deuda)`
              : formatMoney(0, selectedCurrency)}
          </span>
        </div>
      </div>

      {/* 5. Tabla: Detalle por Día */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs transition-colors">
        <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wider uppercase text-slate-900 dark:text-zinc-50 flex items-center gap-2">
            <FileText className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            <span>Detalle por Día ({selectedCurrency})</span>
          </span>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
            {activeMetrics?.ventasDetalle?.length || 0} registros
          </span>
        </div>

        {(() => {
          const hasParticipation = Boolean(activeMetrics?.ventasDetalle?.some((r) => (r.participacion_pct || 0) > 0 || (r.participacion_monto || 0) > 0));
          return (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="font-semibold uppercase tracking-wider border-b text-[11px] bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 border-slate-200/80 dark:border-white/10">
                  <tr>
                    <th className="py-3 px-4">Fecha</th>
                    <th className="py-3 px-4">Sistema</th>
                    <th className="py-3 px-4">Moneda</th>
                    <th className="py-3 px-4 text-right">Ventas</th>
                    <th className="py-3 px-4 text-right">Comisión</th>
                    <th className="py-3 px-4 text-right">Premios</th>
                    <th className="py-3 px-4 text-right">{hasParticipation ? 'Neto Base' : 'Neto'}</th>
                    {hasParticipation && (
                      <>
                        <th className="py-3 px-4 text-right">% Part.</th>
                        <th className="py-3 px-4 text-right">Part. Agencia</th>
                        <th className="py-3 px-4 text-right">Neto Operadora</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {!activeMetrics?.ventasDetalle || activeMetrics.ventasDetalle.length === 0 ? (
                    <tr>
                      <td colSpan={hasParticipation ? 10 : 7} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                        Sin ventas registradas en {selectedCurrency} para este rango.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {activeMetrics.ventasDetalle.map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-zinc-300">{row.fecha || desde}</td>
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-zinc-50">{row.sistema}</td>
                          <td className="py-3 px-4 font-mono text-slate-500 dark:text-zinc-400">{row.moneda}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight font-medium text-slate-900 dark:text-zinc-50">
                            {formatMoney(row.venta, selectedCurrency)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight text-slate-600 dark:text-zinc-300">
                            {formatMoney(row.comision, selectedCurrency)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight text-slate-600 dark:text-zinc-300">
                            {formatMoney(row.premios, selectedCurrency)}
                          </td>
                          <td className={`py-3 px-4 text-right font-mono tabular-nums tracking-tight font-semibold ${row.neto < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-zinc-50'}`}>
                            {formatMoney(row.neto, selectedCurrency)}
                          </td>
                          {hasParticipation && (
                            <>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                                {row.participacion_pct ? `${row.participacion_pct}%` : '0%'}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                                {row.participacion_monto > 0 ? `-${formatMoney(row.participacion_monto, selectedCurrency)}` : formatMoney(0, selectedCurrency)}
                              </td>
                              <td className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${row.neto_operadora < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-zinc-50'}`}>
                                {formatMoney(row.neto_operadora, selectedCurrency)}
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                      <tr className="font-semibold border-t border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-zinc-950/80 text-slate-900 dark:text-zinc-50">
                        <td colSpan={3} className="py-3 px-4 uppercase">Total Ciclo ({selectedCurrency})</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight">
                          {formatMoney(activeMetrics.ventas, selectedCurrency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight">
                          {formatMoney(activeMetrics.comisiones, selectedCurrency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight">
                          {formatMoney(activeMetrics.premios, selectedCurrency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight">
                          {formatMoney(activeMetrics.resultadoBruto ?? (activeMetrics.resultadoOp + (activeMetrics.participacionAgencia || 0)), selectedCurrency)}
                        </td>
                        {hasParticipation && (
                          <>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">
                              {activeMetrics.ventasDetalle.length > 0 && activeMetrics.ventasDetalle[0].participacion_pct ? `${activeMetrics.ventasDetalle[0].participacion_pct}%` : '-'}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">
                              {activeMetrics.participacionAgencia > 0 ? `-${formatMoney(activeMetrics.participacionAgencia, selectedCurrency)}` : formatMoney(0, selectedCurrency)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">
                              {formatMoney(activeMetrics.resultadoOp, selectedCurrency)}
                            </td>
                          </>
                        )}
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          );
        })()}
      </div>

      {/* 6. Acordeones Desplegables de Actividad del Periodo */}
      {((activeMetrics?.gastosDetalle?.length || 0) > 0 ||
        (activeMetrics?.pagosOrdinariosDetalle?.length || 0) > 0 ||
        (activeMetrics?.pagosPremiosDetalle?.length || 0) > 0) && (
        <div className="space-y-3">
          {(activeMetrics?.gastosDetalle?.length || 0) > 0 && (
            <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
              <button
                onClick={() => setOpenGastos(!openGastos)}
                className="w-full p-4 flex items-center justify-between text-left hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                  <span className="text-xs font-semibold text-slate-900 dark:text-zinc-50">
                    Gastos ({selectedCurrency})
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full font-mono tabular-nums font-medium bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                    {activeMetrics?.gastosDetalle?.length || 0}
                  </span>
                </div>
                {openGastos ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
              </button>

              {openGastos && (
                <div className="border-t border-slate-200/80 dark:border-white/10 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="font-semibold uppercase tracking-wider border-b text-[11px] bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 border-slate-200/80 dark:border-white/10">
                      <tr>
                        <th className="py-2.5 px-4">Fecha</th>
                        <th className="py-2.5 px-4">Agencia</th>
                        <th className="py-2.5 px-4">Cajero</th>
                        <th className="py-2.5 px-4">Concepto</th>
                        <th className="py-2.5 px-4 text-right">Monto</th>
                        <th className="py-2.5 px-4 text-center">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                      {activeMetrics.gastosDetalle.map((g, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 dark:text-zinc-300">{g.fecha}</td>
                          <td className="py-2.5 px-4 text-slate-500 dark:text-zinc-400">{g.agencia}</td>
                          <td className="py-2.5 px-4 text-slate-600 dark:text-zinc-300">{g.cajero}</td>
                          <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-zinc-50">{g.concepto}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-50">{formatMoney(g.monto, selectedCurrency)}</td>
                          <td className="py-2.5 px-4 text-center">{renderStatusBadge(g.confirmado, g.rechazado)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {(activeMetrics?.pagosOrdinariosDetalle?.length || 0) > 0 && (
            <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
              <button
                onClick={() => setOpenPagosOrdinarios(!openPagosOrdinarios)}
                className="w-full p-4 flex items-center justify-between text-left hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                  <span className="text-xs font-semibold text-slate-900 dark:text-zinc-50">
                    Pagos a la Operadora (Bancos / Efectivo) ({selectedCurrency})
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full font-mono tabular-nums font-medium bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                    {activeMetrics?.pagosOrdinariosDetalle?.length || 0}
                  </span>
                </div>
                {openPagosOrdinarios ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
              </button>

              {openPagosOrdinarios && (
                <div className="border-t border-slate-200/80 dark:border-white/10 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="font-semibold uppercase tracking-wider border-b text-[11px] bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 border-slate-200/80 dark:border-white/10">
                      <tr>
                        <th className="py-2.5 px-4">Fecha</th>
                        <th className="py-2.5 px-4">Agencia</th>
                        <th className="py-2.5 px-4">Cajero</th>
                        <th className="py-2.5 px-4">Pagos Registrados</th>
                        <th className="py-2.5 px-4">Referencia / Banco</th>
                        <th className="py-2.5 px-4 text-right">Monto</th>
                        <th className="py-2.5 px-4 text-center">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                      {activeMetrics.pagosOrdinariosDetalle.map((p, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 dark:text-zinc-300">{p.fecha}</td>
                          <td className="py-2.5 px-4 text-slate-500 dark:text-zinc-400">{p.agencia}</td>
                          <td className="py-2.5 px-4 text-slate-600 dark:text-zinc-300">{p.cajero}</td>
                          <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-zinc-50">{p.tipo_pago}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-zinc-400">{p.referencia}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-50">{formatMoney(p.monto, selectedCurrency)}</td>
                          <td className="py-2.5 px-4 text-center">{renderStatusBadge(p.confirmado, p.rechazado)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {(activeMetrics?.pagosPremiosDetalle?.length || 0) > 0 && (
            <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
              <button
                onClick={() => setOpenPagosPremios(!openPagosPremios)}
                className="w-full p-4 flex items-center justify-between text-left hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                  <span className="text-xs font-semibold text-slate-900 dark:text-zinc-50">
                    Pagos de Premios / Reposición de Pérdidas ({selectedCurrency})
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full font-mono tabular-nums font-medium bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                    {activeMetrics?.pagosPremiosDetalle?.length || 0}
                  </span>
                </div>
                {openPagosPremios ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
              </button>

              {openPagosPremios && (
                <div className="border-t border-slate-200/80 dark:border-white/10 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="font-semibold uppercase tracking-wider border-b text-[11px] bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 border-slate-200/80 dark:border-white/10">
                      <tr>
                        <th className="py-2.5 px-4">Fecha</th>
                        <th className="py-2.5 px-4">Agencia</th>
                        <th className="py-2.5 px-4">Cajero</th>
                        <th className="py-2.5 px-4">Detalle / Concepto</th>
                        <th className="py-2.5 px-4">Referencia / Cuenta</th>
                        <th className="py-2.5 px-4 text-right">Monto</th>
                        <th className="py-2.5 px-4 text-center">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                      {activeMetrics.pagosPremiosDetalle.map((p, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 dark:text-zinc-300">{p.fecha}</td>
                          <td className="py-2.5 px-4 text-slate-500 dark:text-zinc-400">{p.agencia}</td>
                          <td className="py-2.5 px-4 text-slate-600 dark:text-zinc-300">{p.cajero}</td>
                          <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-zinc-50">{p.tipo_pago}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-zinc-400">{p.referencia}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-50">{formatMoney(p.monto, selectedCurrency)}</td>
                          <td className="py-2.5 px-4 text-center">{renderStatusBadge(p.confirmado, p.rechazado)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 7. Vista Previa de Reporte en Ticket Monoespaciado y WhatsApp */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs space-y-3 transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            <span className="text-xs font-semibold text-slate-900 dark:text-zinc-50">
              Vista previa Reporte ({selectedCurrency})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyTicket}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-white/10 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.75} /> : <Copy className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} />}
              <span>{copied ? '¡Copiado!' : 'Copiar'}</span>
            </button>

            <button
              onClick={handleShareWhatsApp}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all shadow-xs cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Compartir por WhatsApp</span>
            </button>
          </div>
        </div>

        <textarea
          readOnly
          value={activeMetrics?.rawTicketText || 'Generando reporte...'}
          rows={14}
          className="w-full rounded-xl p-3.5 text-xs font-mono bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 text-slate-800 dark:text-zinc-200 focus:outline-none resize-y leading-relaxed select-all"
        />
      </div>
    </div>
  );
};

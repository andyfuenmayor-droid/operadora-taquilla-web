import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { formatMoney, formatDate, getTodayDateString } from '../../utils/formatters';
import { supabase } from '../../lib/supabase';
import {
  fetchFullCycleMetrics,
  clearMetricsCache,
  type CurrencyOperationalMetrics,
} from '../../utils/operationalDashboard';
import {
  Calendar,
  Phone,
  DollarSign,
  Calculator,
  Award,
  RefreshCw,
  Percent,
  CheckCircle2,
  Clock,
  XCircle,
  FileText,
  Receipt,
  Landmark,
  Trophy,
  ArrowUpRight,
  Coins,
  Inbox,
  TrendingUp,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { realtimeBroadcast } from '../../utils/realtimeBroadcast';
import { notificationService } from '../../utils/notificationService';
import { formatCurrency } from '../../utils/formatters';
import { SplitAmount } from '../Common/SplitAmount';

interface HomeDashboardProps {
  onNavigate?: (tab: string) => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({ onNavigate }) => {
  const { user, agency, systemCycle, assignedCurrencies, assignedSystems } = useAuth();
  const { isLight: _isLight } = useTheme();
  const [metricsByCurrency, setMetricsByCurrency] = useState<Record<string, CurrencyOperationalMetrics>>({});
  const [selectedCurrency, setSelectedCurrency] = useState<string>(assignedCurrencies[0] || 'BS');
  const [loading, setLoading] = useState(false);
  const [ledgerTab, setLedgerTab] = useState<'ventas' | 'pagos' | 'premios' | 'gastos'>('ventas');

  const agencyName = agency?.nombre_agencia || '';
  const waNumber = agency?.telefono_whatsapp || agency?.telefono || '';

  // Actualizar selectedCurrency si assignedCurrencies cambia
  useEffect(() => {
    if (assignedCurrencies.length > 0 && !assignedCurrencies.includes(selectedCurrency)) {
      setSelectedCurrency(assignedCurrencies[0]);
    }
  }, [assignedCurrencies, selectedCurrency]);

  const loadData = useCallback(async (force = true) => {
    if (!agencyName) return;
    if (!systemCycle || !systemCycle.desde) return;
    setLoading(true);
    try {
      const data = await fetchFullCycleMetrics(
        agencyName,
        systemCycle,
        assignedCurrencies,
        assignedSystems,
        user,
        agency,
        { forceRefresh: force }
      );
      setMetricsByCurrency(data);
    } catch (err) {
      console.error('Error fetching full operational metrics:', err);
    } finally {
      setLoading(false);
    }
  }, [agencyName, systemCycle?.desde, systemCycle?.hasta, assignedCurrencies, assignedSystems, user, agency]);

  useEffect(() => {
    if (agencyName && systemCycle?.desde) {
      loadData(true);
    }
  }, [loadData, agencyName, systemCycle?.desde]);

  // Refrescar al volver a la ventana/pestaña
  useEffect(() => {
    const handleFocus = () => {
      if (agencyName && systemCycle?.desde) {
        clearMetricsCache();
        loadData(true);
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [loadData, agencyName, systemCycle?.desde]);

  // 1. Suscripción a eventos broadcast globales en tiempo real por WebSockets
  useEffect(() => {
    if (!agencyName) return;
    const safeAgency = agencyName.trim().toUpperCase();

    const unsubConfirmed = realtimeBroadcast.subscribe('PAYMENT_CONFIRMED', (data) => {
      const dataAg = String(data.agencia || '').trim().toUpperCase();
      if (dataAg === safeAgency || dataAg.includes(safeAgency) || safeAgency.includes(dataAg)) {
        notificationService.showNotification('¡Pago Bancario Confirmado!', {
          body: `Ref: ${data.referencia || 'N/A'} por ${formatCurrency(Number(data.monto || 0), (data.moneda || 'BS') as any)} ha sido confirmado por ${data.confirmado_por || 'Supervisor'}.`,
          soundType: 'confirmed',
          toastType: 'success',
          tag: `home_conf_${data.id || data.referencia}`,
        });
        try {
          confetti({ particleCount: 40, spread: 65, origin: { y: 0.7 } });
        } catch (_) {}
        clearMetricsCache();
        loadData(true);
      }
    });

    const unsubRejected = realtimeBroadcast.subscribe('PAYMENT_REJECTED', (data) => {
      const dataAg = String(data.agencia || '').trim().toUpperCase();
      if (dataAg === safeAgency || dataAg.includes(safeAgency) || safeAgency.includes(dataAg)) {
        notificationService.showNotification('Pago Rechazado', {
          body: `Ref: ${data.referencia || 'N/A'} por ${formatCurrency(Number(data.monto || 0), (data.moneda || 'BS') as any)}. Motivo: ${data.motivo_rechazo || data.motivo || 'No especificado'}.`,
          soundType: 'rejected',
          toastType: 'warning',
          tag: `home_rech_${data.id || data.referencia}`,
        });
        clearMetricsCache();
        loadData(true);
      }
    });

    const unsubDataChanged = realtimeBroadcast.subscribe('DATA_CHANGED', (data) => {
      const dataAg = String(data.agencia || '').trim().toUpperCase();
      if (!dataAg || dataAg === safeAgency || dataAg.includes(safeAgency) || safeAgency.includes(dataAg)) {
        clearMetricsCache();
        loadData(true);
      }
    });

    const unsubNewExpense = realtimeBroadcast.subscribe('NEW_EXPENSE', (data) => {
      const dataAg = String(data.agencia || '').trim().toUpperCase();
      if (dataAg === safeAgency || dataAg.includes(safeAgency) || safeAgency.includes(dataAg)) {
        clearMetricsCache();
        loadData(true);
      }
    });

    return () => {
      unsubConfirmed();
      unsubRejected();
      unsubDataChanged();
      unsubNewExpense();
    };
  }, [agencyName, loadData]);

  // 2. Heartbeat de refresco automático continuo cada 10 segundos
  useEffect(() => {
    if (!agencyName || !systemCycle?.desde) return;

    const intervalId = setInterval(() => {
      clearMetricsCache();
      loadData(false);
    }, 10000);

    return () => clearInterval(intervalId);
  }, [agencyName, systemCycle?.desde, loadData]);

  // 3. Suscripción Postgres Changes para actualizar métricas operativas
  useEffect(() => {
    if (!agencyName) return;
    const channel = supabase
      .channel(`realtime_homedashboard_${agencyName}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cda_pagos_diarios' }, () => {
        clearMetricsCache();
        loadData(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cda_pagos_bancarios' }, () => {
        clearMetricsCache();
        loadData(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pagos_semana' }, () => {
        clearMetricsCache();
        loadData(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cda_gastos_diarios' }, () => {
        clearMetricsCache();
        loadData(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'gastos' }, () => {
        clearMetricsCache();
        loadData(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'carga_actual' }, () => {
        clearMetricsCache();
        loadData(true);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [agencyName, loadData]);

  const todayStr = getTodayDateString();
  const cycleDesde = systemCycle?.desde || todayStr;
  const cycleHasta = systemCycle?.hasta || todayStr;
  const cycleRangeStr = `${cycleDesde} al ${cycleHasta}`;
  const cycleSemana = systemCycle?.semana ? `Sem. ${systemCycle.semana}` : 'Ciclo Actual';

  const activeMetrics = metricsByCurrency[selectedCurrency];
  const heroBalance = activeMetrics?.saldoActual ?? 0;
  const isHeroDebt = heroBalance > 0.005;
  const isHeroFavor = heroBalance < -0.005;

  const grossDue = Math.max(0, (activeMetrics?.saldoAnterior ?? 0) + (activeMetrics?.resultadoOp ?? 0));
  const settledTotal = (activeMetrics?.gastos ?? 0) + (activeMetrics?.pagoBanco ?? 0) + (activeMetrics?.pagoEfectivo ?? 0);
  const progressPct = grossDue > 0 ? Math.min(100, Math.max(0, Math.round((settledTotal / grossDue) * 100))) : isHeroDebt ? 0 : 100;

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

  const ventasCount = activeMetrics?.ventasDetalle.length ?? 0;
  const pagosCount = activeMetrics?.pagosOrdinariosDetalle.length ?? 0;
  const premiosCount = activeMetrics?.pagosPremiosDetalle.length ?? 0;
  const gastosCount = activeMetrics?.gastosDetalle.length ?? 0;
  const hasParticipation = Boolean(
    activeMetrics?.ventasDetalle.some((r) => (r.participacion_pct || 0) > 0 || (r.participacion_monto || 0) > 0)
  );

  const heroFormatted = isHeroFavor
    ? `+${formatMoney(Math.abs(heroBalance), selectedCurrency)}`
    : formatMoney(Math.abs(heroBalance), selectedCurrency);

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* 1. Compact Header Summary */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
              Hola, {user?.nombre || user?.usuario}
            </h2>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
              CICLO OPERATIVO ACTIVO
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
            <span>Terminal de Cierre y Liquidación en Tiempo Real</span>
            {waNumber && (
              <>
                <span className="text-slate-300 dark:text-zinc-700">&bull;</span>
                <a
                  href={`https://wa.me/${waNumber.replace(/[^0-9]/g, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <Phone className="w-3 h-3" strokeWidth={1.75} />
                  <span>Soporte: {waNumber}</span>
                </a>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-white/10 text-xs text-slate-500 dark:text-zinc-400">
            <Calendar className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            <span className="font-mono tabular-nums text-slate-800 dark:text-zinc-200 font-medium">
              {formatDate(todayStr)}
            </span>
            <span className="text-slate-300 dark:text-zinc-700">|</span>
            <span className="font-mono tabular-nums text-[11px]">
              {cycleSemana}: {cycleRangeStr}
            </span>
          </div>

          <button
            onClick={() => loadData(true)}
            disabled={loading}
            title="Actualizar datos operativos"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 border border-slate-200/80 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-zinc-200 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-400 dark:text-zinc-400 ${loading ? 'animate-spin text-indigo-600' : ''}`} strokeWidth={1.75} />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
        </div>
      </div>

      {/* 2. Selector de Monedas Asignadas (si hay más de una, o resumen compacto) */}
      {assignedCurrencies.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          {assignedCurrencies.map((curr) => {
            const m = metricsByCurrency[curr];
            const bal = m?.saldoActual ?? 0;
            const isSelected = selectedCurrency === curr;
            const isDebt = bal > 0.005;
            const isFavor = bal < -0.005;

            return (
              <button
                key={curr}
                type="button"
                onClick={() => setSelectedCurrency(curr)}
                className={`flex items-center gap-2.5 px-3.5 py-2 rounded-xl border text-xs transition-all cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs font-semibold'
                    : 'bg-white dark:bg-zinc-900/70 border-slate-200/80 dark:border-white/10 text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800/80'
                }`}
              >
                <Coins className={`w-3.5 h-3.5 ${isSelected ? 'text-white' : 'text-slate-400 dark:text-zinc-400'}`} strokeWidth={1.75} />
                <span className="font-semibold">{curr}</span>
                <span
                  className={`font-mono tabular-nums tracking-tight font-semibold ${
                    isSelected
                      ? 'text-indigo-100'
                      : isDebt
                      ? 'text-rose-600 dark:text-rose-400'
                      : isFavor
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  {loading ? '...' : isFavor ? `+${formatMoney(Math.abs(bal), curr)}` : formatMoney(Math.abs(bal), curr)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* 3. Fila Superior Bento Asimétrica (12 cols: 7 cols Hero + 5 cols Conciliación) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Hero Saldo / Deuda Card (7 cols) — Midnight Indigo */}
        <div className="lg:col-span-7 bg-slate-950 text-white border border-slate-800/80 rounded-2xl p-6 relative overflow-hidden flex flex-col justify-between shadow-sm">
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 85% 15%, rgba(79, 70, 229, 0.25), transparent 55%), radial-gradient(circle at 15% 90%, rgba(37, 99, 235, 0.14), transparent 50%)',
            }}
          />

          <div className="relative z-10 flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-slate-400 uppercase tracking-wider">
                <span>Balance Neto &bull; {selectedCurrency}</span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {agencyName || 'Terminal'} &bull; Ciclo {cycleRangeStr}
              </p>
            </div>

            {isHeroDebt ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-400 border border-rose-500/30 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                Deuda pendiente
              </span>
            ) : isHeroFavor ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                {(user?.rol === 'supervisor' || user?.rol === 'admin') ? 'Saldo a favor / en caja' : 'Saldo a favor'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Al día / Solvente
              </span>
            )}
          </div>

          {/* Split Decimals Balance */}
          <div className="relative z-10 my-6">
            {loading ? (
              <div className="text-3xl font-bold font-mono tabular-nums text-slate-300">
                Calculando...
              </div>
            ) : (
              <SplitAmount
                formatted={heroFormatted}
                integerClassName="text-4xl sm:text-5xl font-bold font-mono tabular-nums tracking-tight text-white"
                decimalClassName="text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-white/50"
              />
            )}
            <div className="text-xs text-slate-400 mt-1.5">
              {isHeroDebt
                ? 'Monto pendiente por liquidar a la operadora en el ciclo vigente.'
                : isHeroFavor
                ? 'Saldo positivo a favor de la taquilla tras premios y abonos.'
                : 'Cuenta conciliada sin saldo pendiente en esta moneda.'}
            </div>
          </div>

          {/* Subtle Progress Bar & Quick Action */}
          <div className="relative z-10 space-y-2.5 pt-4 border-t border-white/10">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Progreso de liquidación del ciclo</span>
              <span className="font-mono tabular-nums text-slate-200 font-semibold">{progressPct}%</span>
            </div>
            <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isHeroDebt ? 'bg-indigo-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {onNavigate && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                  Abonos + Gastos: {formatMoney(settledTotal, selectedCurrency)}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('pagos')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-300 hover:text-white transition-colors cursor-pointer"
                >
                  <span>Registrar pago</span>
                  <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Cascada de Conciliación Vertical — Estado de Cuenta / Recibo Bancario (5 cols) */}
        <div className="lg:col-span-5 bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs flex flex-col justify-between transition-colors">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-white/10">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-zinc-200">
                  Conciliación ({selectedCurrency})
                </h3>
              </div>
              <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500">
                Estado de Cuenta
              </span>
            </div>

            {activeMetrics ? (
              <div className="py-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-zinc-400">Saldo Anterior</span>
                  <span className="font-mono tabular-nums tracking-tight font-medium text-slate-900 dark:text-zinc-50">
                    {formatMoney(activeMetrics.saldoAnterior, selectedCurrency)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-zinc-400">
                    {(activeMetrics.participacionAgencia ?? 0) > 0 ? '(+) Resultado Neto' : '(+) Resultado del Periodo'}
                  </span>
                  <span className="font-mono tabular-nums tracking-tight font-medium text-slate-900 dark:text-zinc-50">
                    {formatMoney(activeMetrics.resultadoBruto ?? activeMetrics.resultadoOp, selectedCurrency)}
                  </span>
                </div>

                {(activeMetrics.participacionAgencia ?? 0) > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-zinc-400">(-) Participación Agencia</span>
                    <span className="font-mono tabular-nums tracking-tight font-medium text-slate-900 dark:text-zinc-50">
                      -{formatMoney(activeMetrics.participacionAgencia, selectedCurrency)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-zinc-400">(-) Gastos Operativos</span>
                  <span className="font-mono tabular-nums tracking-tight font-medium text-slate-900 dark:text-zinc-50">
                    -{formatMoney(activeMetrics.gastos, selectedCurrency)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-zinc-400">(-) Pagos Bancos</span>
                  <span className="font-mono tabular-nums tracking-tight font-medium text-slate-900 dark:text-zinc-50">
                    -{formatMoney(activeMetrics.pagoBanco, selectedCurrency)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-zinc-400">(-) Pago Efectivo</span>
                  <span className="font-mono tabular-nums tracking-tight font-medium text-slate-900 dark:text-zinc-50">
                    -{formatMoney(activeMetrics.pagoEfectivo, selectedCurrency)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-zinc-400">(+) Pago Pérdidas / Premios</span>
                  <span className="font-mono tabular-nums tracking-tight font-medium text-slate-900 dark:text-zinc-50">
                    +{formatMoney(activeMetrics.pagoPremios, selectedCurrency)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-slate-400 dark:text-zinc-500">
                {loading ? 'Cargando movimientos...' : 'Sin datos de conciliación disponibles.'}
              </div>
            )}
          </div>

          {activeMetrics && (
            <div className="pt-3 border-t border-dashed border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-zinc-50">
                Saldo Actual ({selectedCurrency})
              </span>
              <span
                className={`text-sm font-bold font-mono tabular-nums tracking-tight ${
                  activeMetrics.saldoActual > 0.005
                    ? 'text-rose-600 dark:text-rose-400'
                    : activeMetrics.saldoActual < -0.005
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-zinc-50'
                }`}
              >
                {activeMetrics.saldoActual < -0.005
                  ? `+${formatMoney(Math.abs(activeMetrics.saldoActual), selectedCurrency)} (A favor)`
                  : activeMetrics.saldoActual > 0.005
                  ? `${formatMoney(activeMetrics.saldoActual, selectedCurrency)} (Deuda)`
                  : formatMoney(0, selectedCurrency)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* 4. Fila Media: Barra Unificada de KPIs (sin cajas separadas ni colores arcoíris) */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-xs overflow-hidden transition-colors">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-white/10">
          {/* Ventas */}
          <div className="p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
              <span>Ventas</span>
              <DollarSign className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50">
              {loading ? '...' : formatMoney(activeMetrics?.ventas ?? 0, selectedCurrency)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
              Total ventas del ciclo
            </div>
          </div>

          {/* Comisión */}
          <div className="p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
              <span>Comisión</span>
              <Percent className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50">
              {loading ? '...' : formatMoney(activeMetrics?.comisiones ?? 0, selectedCurrency)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
              Retención de comisiones
            </div>
          </div>

          {/* Premios */}
          <div className="p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
              <span>Premios</span>
              <Award className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50">
              {loading ? '...' : formatMoney(activeMetrics?.premios ?? 0, selectedCurrency)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
              Premios validados / en lotes
            </div>
          </div>

          {/* Saldo / Neto */}
          <div className="p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
              <span>Saldo / Neto</span>
              <Calculator className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            </div>
            <div className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50">
              {loading ? '...' : formatMoney(activeMetrics?.resultadoOp ?? 0, selectedCurrency)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
              {(activeMetrics?.participacionAgencia ?? 0) > 0
                ? `Neto − Part. (${formatMoney(activeMetrics?.participacionAgencia ?? 0, selectedCurrency)})`
                : 'Ventas − Com. − Premios'}
            </div>
          </div>
        </div>
      </div>

      {/* 5. Fila Inferior: Ledger Unificado con Pestañas */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-xs overflow-hidden transition-colors">
        {/* Tab Headers */}
        <div className="px-4 sm:px-5 border-b border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={() => setLedgerTab('ventas')}
              className={`inline-flex items-center gap-2 px-3 py-3.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                ledgerTab === 'ventas'
                  ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Ventas</span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                {ventasCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setLedgerTab('pagos')}
              className={`inline-flex items-center gap-2 px-3 py-3.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                ledgerTab === 'pagos'
                  ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <Landmark className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Pagos</span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                {pagosCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setLedgerTab('premios')}
              className={`inline-flex items-center gap-2 px-3 py-3.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                ledgerTab === 'premios'
                  ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Premios</span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                {premiosCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setLedgerTab('gastos')}
              className={`inline-flex items-center gap-2 px-3 py-3.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                ledgerTab === 'gastos'
                  ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Gastos</span>
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                {gastosCount}
              </span>
            </button>
          </div>

          <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-slate-400 dark:text-zinc-500 py-2">
            {selectedCurrency} &bull; {cycleRangeStr}
          </span>
        </div>

        {/* TAB 1: VENTAS DEL CICLO */}
        {ledgerTab === 'ventas' && (
          <>
            {!activeMetrics || activeMetrics.ventasDetalle.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-2">
                <Inbox className="w-6 h-6 mx-auto text-slate-400 dark:text-zinc-500" strokeWidth={1.5} />
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Sin registros de ventas cargados en {selectedCurrency} para este ciclo.
                </p>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50/80 dark:bg-zinc-950/60 border-b border-slate-200/80 dark:border-white/10 text-[11px] tracking-wider font-semibold uppercase text-slate-500 dark:text-zinc-400">
                        <th className="py-3 px-4">Sistema</th>
                        <th className="py-3 px-4">Moneda</th>
                        <th className="py-3 px-4 text-right">Venta</th>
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
                      {activeMetrics.ventasDetalle.map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-zinc-50">
                            {row.sistema}
                          </td>
                          <td className="py-3 px-4 text-slate-500 dark:text-zinc-400 font-mono">{row.moneda}</td>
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
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-zinc-950/80 font-semibold text-xs text-slate-900 dark:text-zinc-50">
                        <td className="py-3 px-4">TOTAL</td>
                        <td className="py-3 px-4 font-mono">{selectedCurrency}</td>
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
                    </tfoot>
                  </table>
                </div>

                {/* Mobile Stacked Cards */}
                <div className="md:hidden divide-y divide-slate-100 dark:divide-white/5">
                  {activeMetrics.ventasDetalle.map((row, idx) => (
                    <div key={idx} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900 dark:text-zinc-50">{row.sistema}</span>
                        <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50">
                          {formatMoney(hasParticipation ? row.neto_operadora : row.neto, selectedCurrency)}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
                        <div>
                          <div>Venta</div>
                          <div className="font-mono tabular-nums text-slate-900 dark:text-zinc-100 font-medium">
                            {formatMoney(row.venta, selectedCurrency)}
                          </div>
                        </div>
                        <div>
                          <div>Comisión</div>
                          <div className="font-mono tabular-nums text-slate-900 dark:text-zinc-100 font-medium">
                            {formatMoney(row.comision, selectedCurrency)}
                          </div>
                        </div>
                        <div className="text-right">
                          <div>Premios</div>
                          <div className="font-mono tabular-nums text-slate-900 dark:text-zinc-100 font-medium">
                            {formatMoney(row.premios, selectedCurrency)}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {/* TAB 2: PAGOS A OPERADORA */}
        {ledgerTab === 'pagos' && (
          <>
            {!activeMetrics || activeMetrics.pagosOrdinariosDetalle.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-2">
                <Landmark className="w-6 h-6 mx-auto text-slate-400 dark:text-zinc-500" strokeWidth={1.5} />
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Sin pagos ordinarios a la operadora en {selectedCurrency}.
                </p>
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50/80 dark:bg-zinc-950/60 border-b border-slate-200/80 dark:border-white/10 text-[11px] tracking-wider font-semibold uppercase text-slate-500 dark:text-zinc-400">
                        <th className="py-3 px-4">Fecha</th>
                        <th className="py-3 px-4">Agencia / Cajero</th>
                        <th className="py-3 px-4">Tipo de Pago</th>
                        <th className="py-3 px-4">Referencia / Banco</th>
                        <th className="py-3 px-4 text-right">Monto</th>
                        <th className="py-3 px-4 text-center">Estado</th>
                        <th className="py-3 px-4">Observación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                      {activeMetrics.pagosOrdinariosDetalle.map((p, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-zinc-300">{formatDate(p.fecha)}</td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900 dark:text-zinc-50">{p.agencia}</div>
                            <div className="text-[11px] text-slate-500 dark:text-zinc-400">{p.cajero}</div>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-zinc-100">{p.tipo_pago}</td>
                          <td className="py-3 px-4 font-mono text-[11px] max-w-[200px] truncate text-slate-500 dark:text-zinc-400" title={p.referencia}>
                            {p.referencia}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight font-semibold text-slate-900 dark:text-zinc-50">
                            {formatMoney(p.monto, selectedCurrency)}
                          </td>
                          <td className="py-3 px-4 text-center">{renderStatusBadge(p.confirmado, p.rechazado)}</td>
                          <td className="py-3 px-4 text-[11px] text-rose-600 dark:text-rose-400">
                            {p.motivo_rechazo || '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-zinc-950/80 font-semibold text-xs text-slate-900 dark:text-zinc-50">
                        <td colSpan={4} className="py-3 px-4">TOTAL PAGOS ORDINARIOS</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight">
                          {formatMoney(activeMetrics.pagoBanco + activeMetrics.pagoEfectivo, selectedCurrency)}
                        </td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <div className="md:hidden divide-y divide-slate-100 dark:divide-white/5">
                  {activeMetrics.pagosOrdinariosDetalle.map((p, idx) => (
                    <div key={idx} className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-zinc-50">{p.tipo_pago}</span>
                        <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50">
                          {formatMoney(p.monto, selectedCurrency)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                        <span className="font-mono">{formatDate(p.fecha)} &bull; {p.cajero}</span>
                        {renderStatusBadge(p.confirmado, p.rechazado)}
                      </div>
                      {p.referencia && (
                        <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 truncate">
                          Ref: {p.referencia}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {/* TAB 3: PREMIOS / REPOSICIÓN */}
        {ledgerTab === 'premios' && (
          <>
            {!activeMetrics || activeMetrics.pagosPremiosDetalle.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-2">
                <Trophy className="w-6 h-6 mx-auto text-slate-400 dark:text-zinc-500" strokeWidth={1.5} />
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  No hay reposiciones ni pagos de premios registrados en {selectedCurrency} para este ciclo.
                </p>
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50/80 dark:bg-zinc-950/60 border-b border-slate-200/80 dark:border-white/10 text-[11px] tracking-wider font-semibold uppercase text-slate-500 dark:text-zinc-400">
                        <th className="py-3 px-4">Fecha</th>
                        <th className="py-3 px-4">Agencia / Cajero</th>
                        <th className="py-3 px-4">Detalle / Concepto</th>
                        <th className="py-3 px-4">Referencia / Cuenta</th>
                        <th className="py-3 px-4 text-right">Monto</th>
                        <th className="py-3 px-4 text-center">Estado</th>
                        <th className="py-3 px-4">Observación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                      {activeMetrics.pagosPremiosDetalle.map((p, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-zinc-300">{formatDate(p.fecha)}</td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900 dark:text-zinc-50">{p.agencia}</div>
                            <div className="text-[11px] text-slate-500 dark:text-zinc-400">{p.cajero}</div>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-zinc-100">{p.tipo_pago}</td>
                          <td className="py-3 px-4 font-mono text-[11px] max-w-[200px] truncate text-slate-500 dark:text-zinc-400" title={p.referencia}>
                            {p.referencia}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight font-semibold text-slate-900 dark:text-zinc-50">
                            {formatMoney(p.monto, selectedCurrency)}
                          </td>
                          <td className="py-3 px-4 text-center">{renderStatusBadge(p.confirmado, p.rechazado)}</td>
                          <td className="py-3 px-4 text-[11px] text-rose-600 dark:text-rose-400">
                            {p.motivo_rechazo || '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-zinc-950/80 font-semibold text-xs text-slate-900 dark:text-zinc-50">
                        <td colSpan={4} className="py-3 px-4">TOTAL REPOSICIÓN / PREMIOS</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight">
                          {formatMoney(activeMetrics.pagoPremios, selectedCurrency)}
                        </td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <div className="md:hidden divide-y divide-slate-100 dark:divide-white/5">
                  {activeMetrics.pagosPremiosDetalle.map((p, idx) => (
                    <div key={idx} className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-zinc-50">{p.tipo_pago}</span>
                        <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50">
                          {formatMoney(p.monto, selectedCurrency)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                        <span className="font-mono">{formatDate(p.fecha)} &bull; {p.cajero}</span>
                        {renderStatusBadge(p.confirmado, p.rechazado)}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}

        {/* TAB 4: GASTOS DEL CICLO */}
        {ledgerTab === 'gastos' && (
          <>
            {!activeMetrics || activeMetrics.gastosDetalle.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-2">
                <Receipt className="w-6 h-6 mx-auto text-slate-400 dark:text-zinc-500" strokeWidth={1.5} />
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Sin gastos operativos registrados en {selectedCurrency} para este ciclo.
                </p>
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50/80 dark:bg-zinc-950/60 border-b border-slate-200/80 dark:border-white/10 text-[11px] tracking-wider font-semibold uppercase text-slate-500 dark:text-zinc-400">
                        <th className="py-3 px-4">Fecha</th>
                        <th className="py-3 px-4">Agencia / Cajero</th>
                        <th className="py-3 px-4">Concepto</th>
                        <th className="py-3 px-4 text-right">Monto</th>
                        <th className="py-3 px-4 text-center">Estado</th>
                        <th className="py-3 px-4">Observación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                      {activeMetrics.gastosDetalle.map((g, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-zinc-300">{formatDate(g.fecha)}</td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900 dark:text-zinc-50">{g.agencia}</div>
                            <div className="text-[11px] text-slate-500 dark:text-zinc-400">{g.cajero}</div>
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900 dark:text-zinc-100">{g.concepto}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight font-semibold text-slate-900 dark:text-zinc-50">
                            {formatMoney(g.monto, selectedCurrency)}
                          </td>
                          <td className="py-3 px-4 text-center">{renderStatusBadge(g.confirmado, g.rechazado)}</td>
                          <td className="py-3 px-4 text-[11px] text-rose-600 dark:text-rose-400">
                            {g.motivo_rechazo || '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-zinc-950/80 font-semibold text-xs text-slate-900 dark:text-zinc-50">
                        <td colSpan={3} className="py-3 px-4">TOTAL GASTOS</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight">
                          {formatMoney(activeMetrics.gastos, selectedCurrency)}
                        </td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <div className="md:hidden divide-y divide-slate-100 dark:divide-white/5">
                  {activeMetrics.gastosDetalle.map((g, idx) => (
                    <div key={idx} className="p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-zinc-50">{g.concepto}</span>
                        <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50">
                          {formatMoney(g.monto, selectedCurrency)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                        <span className="font-mono">{formatDate(g.fecha)} &bull; {g.cajero}</span>
                        {renderStatusBadge(g.confirmado, g.rechazado)}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};

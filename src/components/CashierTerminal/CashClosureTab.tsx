import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { formatCurrency, getTodayDateString, normalizarMoneda } from '../../utils/formatters';
import { obtenerSaldoAnterior } from '../../utils/operationalDashboard';
import { printThermalReceipt } from '../../lib/thermalPrinter';
import { 
  Calculator, 
  CheckCircle2, 
  AlertTriangle, 
  RefreshCw, 
  Printer, 
  ShieldCheck, 
  Unlock, 
  Users,
  Coins
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface CashierUser {
  id: string | number;
  usuario: string;
  nombre_cajero?: string;
  rol: string;
}

export const CashClosureTab: React.FC = () => {
  const { user, agency, assignedCurrencies, checkDayClosedStatus } = useAuth();
  const [fecha, setFecha] = useState(getTodayDateString());
  const [selectedCurrency, setSelectedCurrency] = useState<string>(assignedCurrencies[0] || 'USD');
  const [loading, setLoading] = useState(false);

  // Supervisor cashier filter
  const isSupervisorOrAdmin = user?.rol === 'supervisor' || user?.rol === 'admin';
  const [cashiersList, setCashiersList] = useState<CashierUser[]>([]);
  const [selectedCashierId, setSelectedCashierId] = useState<string>('ALL');

  // Computed values from transactions
  const [saldoInicial, setSaldoInicial] = useState<number>(0);
  const [totalVentas, setTotalVentas] = useState<number>(0);
  const [totalComisiones, setTotalComisiones] = useState<number>(0);
  const [totalPremios, setTotalPremios] = useState<number>(0);
  const [totalGastos, setTotalGastos] = useState<number>(0);
  const [totalBanco, setTotalBanco] = useState<number>(0);

  // Cashier Count
  const [efectivoFisico, setEfectivoFisico] = useState<number | ''>('');
  const [observaciones, setObservaciones] = useState<string>('');
  const [yaCerrado, setYaCerrado] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const agencyName = agency?.nombre_agencia || '';

  // Update selectedCurrency if assignedCurrencies changes
  useEffect(() => {
    if (assignedCurrencies.length > 0 && !assignedCurrencies.includes(selectedCurrency)) {
      setSelectedCurrency(assignedCurrencies[0]);
    }
  }, [assignedCurrencies, selectedCurrency]);

  // Load cashiers list for supervisors
  useEffect(() => {
    if (isSupervisorOrAdmin) {
      const loadCashiers = async () => {
        try {
          const { data } = await supabase
            .table('taquilla_usuarios')
            .select('id, usuario, nombre_cajero, rol')
            .eq('rol', 'cajero');
          setCashiersList(data || []);
        } catch (e) {
          console.error('Error loading cashiers for supervisor closure:', e);
        }
      };
      loadCashiers();
    }
  }, [isSupervisorOrAdmin]);

  const calculateClosureData = useCallback(async () => {
    if (!agencyName) return;
    setLoading(true);

    try {
      // Target cashier ID (if supervisor selected ALL, filter is empty)
      const targetCajeroId = !isSupervisorOrAdmin ? user?.id : (selectedCashierId !== 'ALL' ? selectedCashierId : null);

      // 1. Check if already closed today
      let qClosure = supabase
        .table('saldo_taquilla')
        .select('*')
        .eq('fecha', fecha)
        .ilike('nombre_agency', agencyName);

      if (targetCajeroId) {
        qClosure = qClosure.eq('cajero_id', String(targetCajeroId));
      }

      const { data: closureDataList } = await qClosure.limit(1);
      const closureData = closureDataList && closureDataList.length > 0 ? closureDataList[0] : null;

      // 2. Also check cda_reportes_diarios cerrado status
      let qRepCerrado = supabase
        .table('cda_reportes_diarios')
        .select('id')
        .eq('fecha', fecha)
        .ilike('nombre_agency', agencyName)
        .eq('cerrado', true);

      if (targetCajeroId) {
        qRepCerrado = qRepCerrado.eq('cajero_id', String(targetCajeroId));
      }
      const { data: repCerradoList } = await qRepCerrado.limit(1);
      const isDayClosed = Boolean(
        (closureData && closureData.saldo_restante !== undefined && closureData.saldo_restante !== null) ||
        (repCerradoList && repCerradoList.length > 0)
      );

      setYaCerrado(isDayClosed);

      if (closureData && closureData.saldo_restante !== undefined && closureData.saldo_restante !== null) {
        setEfectivoFisico(Number(closureData.saldo_restante));
      }

      // 3. Query initial balance from agency official cycle balance
      const initialVal = await obtenerSaldoAnterior(
        agencyName,
        fecha,
        selectedCurrency,
        targetCajeroId ? String(targetCajeroId) : undefined,
        agency
      );
      setSaldoInicial(initialVal);

      // 4. Query Today Sales from carga_actual (Carga Oficial de la Agencia)
      let sumVentas = 0;
      let sumComisiones = 0;
      let sumPremios = 0;

      const { data: cData } = await supabase
        .from('carga_actual')
        .select('venta, comision, premios, neto, moneda, fecha')
        .ilike('agencia', agencyName);

      const cargaFiltered = (cData || []).filter(
        (r: any) => normalizarMoneda(r.moneda) === selectedCurrency && (!r.fecha || String(r.fecha).slice(0, 10) === fecha)
      );

      if (cargaFiltered.length > 0) {
        sumVentas = cargaFiltered.reduce((acc: number, r: any) => acc + (Number(r.venta) || 0), 0);
        sumComisiones = cargaFiltered.reduce((acc: number, r: any) => acc + (Number(r.comision) || 0), 0);
        sumPremios = cargaFiltered.reduce((acc: number, r: any) => acc + (Number(r.premios) || 0), 0);
      } else {
        // Fallback a cda_reportes_diarios si existieran
        const { data: sData } = await supabase
          .table('cda_reportes_diarios')
          .select('monto_venta, comision, monto_premios, moneda')
          .eq('fecha', fecha)
          .ilike('nombre_agency', agencyName);

        const salesFiltered = (sData || []).filter(
          (r: any) => normalizarMoneda(r.moneda) === selectedCurrency
        );

        sumVentas = salesFiltered.reduce((acc: number, r: any) => acc + (Number(r.monto_venta) || 0), 0);
        sumComisiones = salesFiltered.reduce((acc: number, r: any) => acc + (Number(r.comision) || 0), 0);
        sumPremios = salesFiltered.reduce((acc: number, r: any) => acc + (Number(r.monto_premios) || 0), 0);
      }

      const finalPremios = sumPremios;

      // 6. Query Today Expenses
      let qExpenses = supabase
        .table('cda_gastos_diarios')
        .select('monto, moneda, cajero_id')
        .eq('fecha', fecha)
        .ilike('agencia', agencyName);

      if (targetCajeroId) {
        qExpenses = qExpenses.eq('cajero_id', String(targetCajeroId));
      }

      const { data: gData } = await qExpenses;
      const expensesFiltered = (gData || []).filter(
        (r: any) => normalizarMoneda(r.moneda) === selectedCurrency
      );
      const sumGastos = expensesFiltered.reduce(
        (acc: number, r: any) => acc + (Number(r.monto) || 0),
        0
      );

      // 7. Query Today Bank Deposits / Deliveries
      let qBank = supabase
        .table('cda_pagos_bancarios')
        .select('monto, moneda, cajero_id')
        .eq('fecha', fecha)
        .ilike('agencia', agencyName);

      if (targetCajeroId) {
        qBank = qBank.eq('cajero_id', String(targetCajeroId));
      }

      const { data: bData } = await qBank;
      const bankFiltered = (bData || []).filter(
        (r: any) => normalizarMoneda(r.moneda) === selectedCurrency
      );
      const sumBanco = bankFiltered.reduce(
        (acc: number, r: any) => acc + (Number(r.monto) || 0),
        0
      );

      setTotalVentas(sumVentas);
      setTotalComisiones(sumComisiones);
      setTotalPremios(finalPremios);
      setTotalGastos(sumGastos);
      setTotalBanco(sumBanco);
    } catch (err) {
      console.error('Error calculating closure data:', err);
    } finally {
      setLoading(false);
    }
  }, [agencyName, fecha, selectedCurrency, selectedCashierId, isSupervisorOrAdmin, user?.id]);

  useEffect(() => {
    calculateClosureData();
  }, [calculateClosureData]);

  // Calculations matching taquilla.py:
  // Saldo Esperado = Saldo Inicial + Ventas - Comisiones - Premios - Gastos - Entregas/Banco
  const saldoEsperado = saldoInicial + totalVentas - totalComisiones - totalPremios - totalGastos - totalBanco;
  const fisicoNum = typeof efectivoFisico === 'number' ? efectivoFisico : 0;
  const diferencia = fisicoNum - saldoEsperado;

  const handlePrintClosure = () => {
    printThermalReceipt({
      titulo: 'MULTIBANCA EXPRESS',
      agencia: agencyName,
      terminal: user?.terminal_id ? String(user.terminal_id) : undefined,
      cajero: user?.nombre || user?.usuario || 'Cajero',
      ticketNro: `CIERRE-${fecha}-${selectedCurrency}`,
      fecha,
      hora: new Date().toLocaleTimeString(),
      monto: fisicoNum,
      moneda: selectedCurrency,
      metodoPago: 'ARQUEO EFECTIVO',
      concepto: `Cierre de Caja (${selectedCurrency})\nIni: ${formatCurrency(saldoInicial, selectedCurrency)}\nVts: +${formatCurrency(totalVentas, selectedCurrency)}\nCom: -${formatCurrency(totalComisiones, selectedCurrency)}\nPre: -${formatCurrency(totalPremios, selectedCurrency)}\nGst: -${formatCurrency(totalGastos, selectedCurrency)}\nBco: -${formatCurrency(totalBanco, selectedCurrency)}\nEsp: ${formatCurrency(saldoEsperado, selectedCurrency)}\nFis: ${formatCurrency(fisicoNum, selectedCurrency)}\nDif: ${diferencia >= 0 ? '+' : ''}${formatCurrency(diferencia, selectedCurrency)}`,
      qrPayload: `CIERRE|AG:${agencyName}|FEC:${fecha}|MON:${selectedCurrency}|SALDO:${fisicoNum}|DIF:${diferencia}`,
    });
  };

  const handleCommitClosure = async () => {
    if (typeof efectivoFisico !== 'number') {
      alert('Por favor ingrese el total del conteo de efectivo físico en gaveta.');
      return;
    }

    if (!window.confirm(`¿Confirmar el cierre de caja (${selectedCurrency}) para la fecha ${fecha}?`)) return;

    setSubmitting(true);

    try {
      const targetCajeroId = !isSupervisorOrAdmin ? user?.id : (selectedCashierId !== 'ALL' ? selectedCashierId : user?.id);

      const closureRecord: any = {
        nombre_agency: agencyName,
        fecha,
        cajero_id: targetCajeroId ? String(targetCajeroId) : null,
        saldo_restante: fisicoNum,
      };

      // 1. Upsert into saldo_taquilla
      const { error: errSaldo } = await supabase
        .table('saldo_taquilla')
        .upsert(closureRecord, { onConflict: 'nombre_agency,fecha,cajero_id' });

      if (errSaldo) {
        // Fallback without conflict keys if different constraints
        await supabase.table('saldo_taquilla').upsert(closureRecord);
      }

      // 2. Mark cda_reportes_diarios as cerrado: true
      let qUpdateRep = supabase
        .table('cda_reportes_diarios')
        .update({ cerrado: true })
        .eq('fecha', fecha)
        .ilike('nombre_agency', agencyName);

      if (targetCajeroId) {
        qUpdateRep = qUpdateRep.eq('cajero_id', String(targetCajeroId));
      }
      await qUpdateRep;

      // Update global context status
      await checkDayClosedStatus(fecha);

      setYaCerrado(true);
      confetti({
        particleCount: 70,
        spread: 80,
        origin: { y: 0.6 },
        colors: ['#00C853', '#38BDF8', '#F59E0B'],
      });

      alert(`¡Cierre de caja en ${selectedCurrency} completado exitosamente!`);
      handlePrintClosure();
    } catch (err: unknown) {
      console.error('Error committing closure:', err);
      alert(err instanceof Error ? err.message : 'Error al guardar el cierre.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReopenDay = async () => {
    if (!window.confirm(`¿Está seguro de REABRIR la jornada del ${fecha}? Esto desbloqueará las pantallas para ingresar ventas y gastos.`)) return;

    setSubmitting(true);
    try {
      const targetCajeroId = !isSupervisorOrAdmin ? user?.id : (selectedCashierId !== 'ALL' ? selectedCashierId : null);

      // 1. Update cda_reportes_diarios cerrado = false
      let qRep = supabase
        .table('cda_reportes_diarios')
        .update({ cerrado: false })
        .eq('fecha', fecha)
        .ilike('nombre_agency', agencyName);

      if (targetCajeroId) {
        qRep = qRep.eq('cajero_id', String(targetCajeroId));
      }
      await qRep;

      // 2. Delete or update saldo_taquilla
      let qSaldo = supabase
        .table('saldo_taquilla')
        .delete()
        .eq('fecha', fecha)
        .ilike('nombre_agency', agencyName);

      if (targetCajeroId) {
        qSaldo = qSaldo.eq('cajero_id', String(targetCajeroId));
      }
      await qSaldo;

      // Update global context status
      await checkDayClosedStatus(fecha);

      setYaCerrado(false);
      setEfectivoFisico('');
      alert(`✅ La jornada del ${fecha} ha sido reabierta exitosamente.`);
      calculateClosureData();
    } catch (err: unknown) {
      console.error('Error reopening day:', err);
      alert(err instanceof Error ? err.message : 'Error al reabrir la jornada.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Top Filter Bar: Date, Currency & Supervisor Cashier Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-zinc-900/70 p-4 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs transition-colors">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
              Fecha:
            </label>
            <input
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 font-mono tabular-nums"
            />
          </div>

          <div className="flex items-center gap-2">
            <Coins className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
              Moneda:
            </label>
            <select
              value={selectedCurrency}
              onChange={(e) => setSelectedCurrency(e.target.value)}
              className="bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 cursor-pointer"
            >
              {assignedCurrencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {isSupervisorOrAdmin && cashiersList.length > 0 && (
            <div className="flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
              <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                Cajero:
              </label>
              <select
                value={selectedCashierId}
                onChange={(e) => setSelectedCashierId(e.target.value)}
                className="bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 cursor-pointer"
              >
                <option value="ALL">Todos los cajeros</option>
                {cashiersList.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.nombre_cajero || c.usuario}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {yaCerrado ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
              <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.75} />
              Jornada Cerrada
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
              Jornada Abierta
            </span>
          )}

          <button
            onClick={calculateClosureData}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 transition-colors cursor-pointer border border-slate-200/80 dark:border-white/10 shadow-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-400 ${loading ? 'animate-spin text-indigo-600' : ''}`} strokeWidth={1.75} />
            <span>Recalcular</span>
          </button>
        </div>
      </div>

      {/* Unified Breakdown KPI Bar */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-xs overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-white/10">
          <div className="p-4">
            <div className="text-slate-500 dark:text-zinc-400 text-xs font-medium mb-1">Saldo Inicial</div>
            <div className="text-base font-bold text-slate-900 dark:text-zinc-50 font-mono tabular-nums tracking-tight">
              {formatCurrency(saldoInicial, selectedCurrency)}
            </div>
            <div className="text-[10px] text-slate-400 dark:text-zinc-500 mt-1">Caja anterior</div>
          </div>

          <div className="p-4">
            <div className="text-slate-500 dark:text-zinc-400 text-xs font-medium mb-1">(+) Ventas Brutas</div>
            <div className="text-base font-bold text-slate-900 dark:text-zinc-50 font-mono tabular-nums tracking-tight">
              +{formatCurrency(totalVentas, selectedCurrency)}
            </div>
            <div className="text-[10px] text-slate-400 dark:text-zinc-500 mt-1">Ingreso en taquilla</div>
          </div>

          <div className="p-4">
            <div className="text-slate-500 dark:text-zinc-400 text-xs font-medium mb-1">(-) Comisión Ag.</div>
            <div className="text-base font-bold text-slate-900 dark:text-zinc-50 font-mono tabular-nums tracking-tight">
              -{formatCurrency(totalComisiones, selectedCurrency)}
            </div>
            <div className="text-[10px] text-slate-400 dark:text-zinc-500 mt-1">Comisión retenida</div>
          </div>

          <div className="p-4">
            <div className="text-slate-500 dark:text-zinc-400 text-xs font-medium mb-1">(-) Premios Pag.</div>
            <div className="text-base font-bold text-slate-900 dark:text-zinc-50 font-mono tabular-nums tracking-tight">
              -{formatCurrency(totalPremios, selectedCurrency)}
            </div>
            <div className="text-[10px] text-slate-400 dark:text-zinc-500 mt-1">Salida por premios</div>
          </div>

          <div className="p-4">
            <div className="text-slate-500 dark:text-zinc-400 text-xs font-medium mb-1">(-) Gastos</div>
            <div className="text-base font-bold text-slate-900 dark:text-zinc-50 font-mono tabular-nums tracking-tight">
              -{formatCurrency(totalGastos, selectedCurrency)}
            </div>
            <div className="text-[10px] text-slate-400 dark:text-zinc-500 mt-1">Operación y papelería</div>
          </div>

          <div className="p-4">
            <div className="text-slate-500 dark:text-zinc-400 text-xs font-medium mb-1">(-) Banco / Rutas</div>
            <div className="text-base font-bold text-slate-900 dark:text-zinc-50 font-mono tabular-nums tracking-tight">
              -{formatCurrency(totalBanco, selectedCurrency)}
            </div>
            <div className="text-[10px] text-slate-400 dark:text-zinc-500 mt-1">Depósitos / cobrador</div>
          </div>
        </div>
      </div>

      {/* Arqueo Comparison & Commit Section */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-6 shadow-xs transition-colors">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 mb-6 flex items-center gap-2">
          <Calculator className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
          <span>Arqueo de Efectivo Físico &amp; Cuadre de Caja ({selectedCurrency})</span>
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          {/* Expected Cash */}
          <div className="p-5 rounded-2xl bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-white/10 text-center flex flex-col justify-center">
            <div className="text-xs text-slate-500 dark:text-zinc-400 font-medium uppercase tracking-wider mb-2">
              Saldo Teórico Esperado
            </div>
            <div className="text-3xl font-bold text-slate-900 dark:text-zinc-50 font-mono tabular-nums tracking-tight">
              {formatCurrency(saldoEsperado, selectedCurrency)}
            </div>
            <div className="text-[11px] text-slate-400 dark:text-zinc-500 mt-2">
              Calculado automáticamente según transacciones
            </div>
          </div>

          {/* Actual Cash Input */}
          <div className="p-5 rounded-2xl bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-white/10 flex flex-col justify-center">
            <label className="block text-xs text-indigo-600 dark:text-indigo-400 font-semibold uppercase tracking-wider mb-2 text-center">
              Efectivo Real en Gaveta ({selectedCurrency})
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              disabled={yaCerrado}
              value={efectivoFisico}
              onChange={(e) => setEfectivoFisico(e.target.value === '' ? '' : parseFloat(e.target.value))}
              placeholder="0.00"
              className="w-full bg-white dark:bg-zinc-900 border border-indigo-600/40 dark:border-indigo-500/40 rounded-xl px-4 py-3 text-2xl font-bold text-slate-900 dark:text-zinc-50 font-mono tabular-nums text-center focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 disabled:opacity-75 transition-colors"
            />
            <div className="text-[11px] text-slate-400 dark:text-zinc-500 mt-2 text-center">
              Total de billetes contados en caja
            </div>
          </div>

          {/* Difference & Status */}
          <div
            className={`p-5 rounded-2xl border text-center flex flex-col justify-center ${
              Math.abs(diferencia) < 0.01
                ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                : diferencia > 0
                ? 'bg-slate-50 dark:bg-zinc-950/60 border-slate-200/80 dark:border-white/10 text-slate-900 dark:text-zinc-50'
                : 'bg-rose-50/70 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-400'
            }`}
          >
            <div className="text-xs font-semibold uppercase tracking-wider mb-2">
              {Math.abs(diferencia) < 0.01
                ? 'Caja Cuadrada'
                : diferencia > 0
                ? 'Sobrante en Caja'
                : 'Faltante en Caja'}
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums tracking-tight">
              {diferencia >= 0 ? '+' : ''}
              {formatCurrency(diferencia, selectedCurrency)}
            </div>
            <div className="text-[11px] opacity-80 mt-2 flex items-center justify-center gap-1">
              {Math.abs(diferencia) < 0.01 ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Sin discrepancias registradas</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Discrepancia en arqueo</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Observations input */}
        <div className="mt-6">
          <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
            Observaciones o Comentarios del Cierre
          </label>
          <textarea
            rows={2}
            disabled={yaCerrado}
            value={observaciones}
            onChange={(e) => setObservaciones(e.target.value)}
            placeholder="Ej. Cierre de turno sin novedades, remesa entregada en sobre..."
            className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl p-3 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 disabled:opacity-60 transition-colors"
          />
        </div>

        {/* Actions */}
        <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
          <button
            onClick={handlePrintClosure}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-white/10 text-xs font-medium transition-colors cursor-pointer shadow-xs"
          >
            <Printer className="w-4 h-4 text-slate-400" strokeWidth={1.5} />
            <span>Imprimir Respaldo Térmico (58mm)</span>
          </button>

          {isSupervisorOrAdmin && yaCerrado && (
            <button
              onClick={handleReopenDay}
              disabled={submitting}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-800 dark:text-zinc-100 border border-slate-200/80 dark:border-white/10 text-xs font-semibold transition-all cursor-pointer disabled:opacity-50"
            >
              <Unlock className="w-4 h-4" strokeWidth={1.75} />
              <span>{submitting ? 'Reabriendo...' : 'Reabrir Día (Supervisor)'}</span>
            </button>
          )}

          {!yaCerrado && (
            <button
              onClick={handleCommitClosure}
              disabled={submitting}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs transition-all cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" strokeWidth={1.75} />
              <span>{submitting ? 'Guardando Cierre...' : 'Cerrar Caja Definitivamente'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

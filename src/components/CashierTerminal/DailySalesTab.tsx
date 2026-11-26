import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import type { DailySale } from '../../types';
import { formatCurrency, getTodayDateString } from '../../utils/formatters';
import { Plus, Trash2, RefreshCw, AlertCircle, DollarSign, TrendingUp, Award, MinusCircle, Lock } from 'lucide-react';

export const DailySalesTab: React.FC = () => {
  const { user, agency, assignedSystems, assignedCurrencies, isDayClosed } = useAuth();
  const [sales, setSales] = useState<DailySale[]>([]);
  const [loading, setLoading] = useState(false);
  const [fecha, setFecha] = useState(getTodayDateString());

  // Form State
  const [sistema, setSistema] = useState(assignedSystems[0] || 'BETM3');
  const [moneda, setMoneda] = useState(assignedCurrencies[0] || 'BS');
  const [montoVentas, setMontoVentas] = useState<number | ''>('');
  const [comision, setComision] = useState<number | ''>('');
  const [montoPremios, setMontoPremios] = useState<number | ''>('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const agencyName = agency?.nombre_agencia || '';
  const isSupervisor = user?.rol === 'supervisor' || user?.rol === 'admin';

  useEffect(() => {
    if (assignedSystems.length > 0 && !assignedSystems.includes(sistema)) {
      setSistema(assignedSystems[0]);
    }
    if (assignedCurrencies.length > 0 && !assignedCurrencies.includes(moneda)) {
      setMoneda(assignedCurrencies[0]);
    }
  }, [assignedSystems, assignedCurrencies, sistema, moneda]);

  const fetchSales = useCallback(async () => {
    if (!agencyName) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      let q = supabase
        .table('cda_reportes_diarios')
        .select('*')
        .eq('fecha', fecha)
        .ilike('nombre_agency', agencyName);

      if (user?.rol === 'cajero' && user?.id) {
        q = q.eq('cajero_id', String(user.id));
      }

      const { data, error } = await q.order('id', { ascending: false });

      if (error) throw error;
      setSales(data || []);
    } catch (err: unknown) {
      console.error('Error fetching sales:', err);
      setErrorMsg(err instanceof Error ? err.message : 'Error al cargar ventas');
    } finally {
      setLoading(false);
    }
  }, [agencyName, fecha, user?.rol, user?.id]);

  useEffect(() => {
    fetchSales();
  }, [fetchSales]);

  const handleCreateSale = async (e: React.FormEvent) => {
    e.preventDefault();
    const ventas = typeof montoVentas === 'number' ? montoVentas : 0;
    const comis = typeof comision === 'number' ? comision : 0;
    const premios = typeof montoPremios === 'number' ? montoPremios : 0;

    if (ventas <= 0) {
      setErrorMsg('El monto de ventas debe ser mayor a 0');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const newRecord = {
        fecha,
        nombre_agency: agencyName,
        cajero_id: user?.id ? String(user.id) : null,
        user_id: user?.user_id || user?.id,
        sistema,
        monto_venta: ventas,
        comision: comis,
        monto_premios: premios,
        neto: ventas - comis - premios,
        moneda,
        cerrado: false,
      };

      const { error } = await supabase.table('cda_reportes_diarios').insert(newRecord);
      if (error) throw error;

      setMontoVentas('');
      setComision('');
      setMontoPremios('');
      fetchSales();
    } catch (err: unknown) {
      console.error('Error creating sale record:', err);
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar venta');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSale = async (id?: number) => {
    if (!id || !window.confirm('¿Está seguro de eliminar este registro de venta?')) return;
    try {
      const { error } = await supabase.table('cda_reportes_diarios').delete().eq('id', id);
      if (error) throw error;
      setSales((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      console.error('Error deleting sale:', err);
      alert('No se pudo eliminar el registro.');
    }
  };

  const totalVentas = sales.reduce((acc, s) => acc + (Number(s.monto_ventas || s.monto_venta) || 0), 0);
  const totalComision = sales.reduce((acc, s) => acc + (Number(s.comision || s.monto_anulaciones) || 0), 0);
  const totalPremios = sales.reduce((acc, s) => acc + (Number(s.monto_premios) || 0), 0);
  const totalNeto = totalVentas - totalComision - totalPremios;

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Date filter & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-zinc-900/70 p-4 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
        <div className="flex items-center gap-3">
          <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
            Fecha de Carga:
          </label>
          <input
            type="date"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            className="bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-50 font-mono tabular-nums focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
          />
        </div>
        <button
          onClick={fetchSales}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 border border-slate-200/80 dark:border-white/10 transition-colors cursor-pointer shadow-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-slate-400 ${loading ? 'animate-spin text-indigo-600' : ''}`} strokeWidth={1.75} />
          <span>Actualizar</span>
        </button>
      </div>

      {/* Unified KPI Bar */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-xs overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-white/10">
          <div className="p-5">
            <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-medium mb-1.5">
              <span>Ventas Brutas</span>
              <DollarSign className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            </div>
            <div className="text-xl font-bold text-slate-900 dark:text-zinc-50 font-mono tabular-nums tracking-tight">
              {formatCurrency(totalVentas, moneda)}
            </div>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-medium mb-1.5">
              <span>Comisión</span>
              <MinusCircle className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            </div>
            <div className="text-xl font-bold text-slate-900 dark:text-zinc-50 font-mono tabular-nums tracking-tight">
              {formatCurrency(totalComision, moneda)}
            </div>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-medium mb-1.5">
              <span>Premios Pagados</span>
              <Award className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            </div>
            <div className="text-xl font-bold text-slate-900 dark:text-zinc-50 font-mono tabular-nums tracking-tight">
              {formatCurrency(totalPremios, moneda)}
            </div>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between text-slate-500 dark:text-zinc-400 text-xs font-medium mb-1.5">
              <span>Venta Neta</span>
              <TrendingUp className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            </div>
            <div className={`text-xl font-bold font-mono tabular-nums tracking-tight ${totalNeto < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-zinc-50'}`}>
              {formatCurrency(totalNeto, moneda)}
            </div>
          </div>
        </div>
      </div>

      {/* Form: Add Daily Sales Entry */}
      {(!isDayClosed || isSupervisor) ? (
        <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 mb-4 flex items-center gap-2">
            <Plus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" strokeWidth={1.75} />
            <span>Carga Manual de Ventas (Sistemas Asignados)</span>
          </h3>

          {errorMsg && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleCreateSale} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                Sistema Asignado
              </label>
              <select
                value={sistema}
                onChange={(e) => setSistema(e.target.value)}
                className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 font-medium"
              >
                {assignedSystems.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                Moneda Asignada
              </label>
              <select
                value={moneda}
                onChange={(e) => setMoneda(e.target.value)}
                className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 font-semibold"
              >
                {assignedCurrencies.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                Ventas Brutas
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={montoVentas}
                onChange={(e) => setMontoVentas(e.target.value === '' ? '' : parseFloat(e.target.value))}
                placeholder="0.00"
                className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                Comisión
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={comision}
                onChange={(e) => setComision(e.target.value === '' ? '' : parseFloat(e.target.value))}
                placeholder="0.00"
                className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                Premios
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={montoPremios}
                onChange={(e) => setMontoPremios(e.target.value === '' ? '' : parseFloat(e.target.value))}
                placeholder="0.00"
                className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 font-mono tabular-nums"
              />
            </div>

            <div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2 px-4 rounded-xl text-xs shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {submitting ? 'Guardando...' : 'Guardar Venta'}
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-700/50 text-amber-800 dark:text-amber-300 text-xs flex items-center gap-2 font-medium">
          <Lock className="w-4 h-4 shrink-0" strokeWidth={1.75} />
          <span>Tu jornada del día está cerrada. Contacta al supervisor para reabrirla si requieres registrar ventas.</span>
        </div>
      )}

      {/* Sales Table */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
        <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex justify-between items-center">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50">
            Registros de Carga del Día ({sales.length})
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 uppercase tracking-wider text-[11px] font-semibold">
                <th className="py-3 px-4">Sistema</th>
                <th className="py-3 px-4">Cajero</th>
                <th className="py-3 px-4 text-right">Ventas</th>
                <th className="py-3 px-4 text-right">Comisión</th>
                <th className="py-3 px-4 text-right">Premios</th>
                <th className="py-3 px-4 text-right">Neto</th>
                <th className="py-3 px-4 text-center">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {sales.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                    No hay ventas registradas para esta fecha.
                  </td>
                </tr>
              ) : (
                sales.map((sale) => {
                  const v = Number(sale.monto_ventas || sale.monto_venta) || 0;
                  const c = Number(sale.comision || sale.monto_anulaciones) || 0;
                  const p = Number(sale.monto_premios) || 0;
                  const neto = v - c - p;
                  return (
                    <tr key={sale.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-zinc-50">
                        {sale.sistema}
                      </td>
                      <td className="py-3 px-4 text-slate-500 dark:text-zinc-400">
                        {sale.nombre_cajero || 'Taquilla'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-50">
                        {formatCurrency(v, sale.moneda || moneda)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                        {formatCurrency(c, sale.moneda || moneda)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                        {formatCurrency(p, sale.moneda || moneda)}
                      </td>
                      <td className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${neto < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-zinc-50'}`}>
                        {formatCurrency(neto, sale.moneda || moneda)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          onClick={() => handleDeleteSale(sale.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer"
                          title="Eliminar registro"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

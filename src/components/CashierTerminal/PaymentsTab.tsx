import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { 
  fetchFullCycleMetrics, 
  clearMetricsCache,
  type CurrencyOperationalMetrics 
} from '../../utils/operationalDashboard';
import { formatMoney, getTodayDateString } from '../../utils/formatters';
import {
  Save,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Clock,
  X,
  Users,
  Plus,
  Calendar,
  CreditCard,
  Landmark,
  Truck,
  User as UserIcon,
  Lock,
  Coins,
  KeyRound,
  Info,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { realtimeBroadcast } from '../../utils/realtimeBroadcast';
import { notificationService } from '../../utils/notificationService';
import { ModalDrawer } from '../Common/ModalDrawer';

interface PaymentRow {
  id: number;
  fecha: string;
  agencia: string;
  cajero_id?: string | null;
  nombre_cajero?: string;
  cajero?: string;
  tipo_pago: string;
  moneda: string;
  monto: number;
  confirmado?: boolean;
  rechazado?: boolean;
  motivo_rechazo?: string;
  qr_token?: string;
  pin_6?: string;
  supervisor_nombre?: string;
}

export const PaymentsTab: React.FC = () => {
  const { user, agency, systemCycle, assignedCurrencies, assignedSystems, isDayClosed } = useAuth();
  
  // Fecha seleccionada para ver pagos (por defecto hoy o hasta del ciclo)
  const defaultFecha = systemCycle?.hasta || getTodayDateString();
  const [fechaFiltro, setFechaFiltro] = useState(defaultFecha);

  // Supervisor cashier and collector filter
  const [cashiersList, setCashiersList] = useState<{ id: string; nombre: string }[]>([]);
  const [selectedCashier, setSelectedCashier] = useState<string>('all');
  const [cobradoresList, setCobradoresList] = useState<{ id: number; nombre: string; usuario: string }[]>([]);
  const [selectedCobradorId, setSelectedCobradorId] = useState<string>('');
  const [processingId, setProcessingId] = useState<number | null>(null);

  // Estado de Deuda / Saldo Pendiente por Moneda
  const [metricsByCurrency, setMetricsByCurrency] = useState<Record<string, CurrencyOperationalMetrics>>({});
  const [loadingMetrics, setLoadingMetrics] = useState(false);

  // Estado de Efectivo Físico en Custodia / Gaveta por Moneda
  const [custodiaMetrics, setCustodiaMetrics] = useState<Record<string, { balance: number; entradas: number; entregas: number }>>({});

  // Pagos del día
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);

  // Formulario nuevo pago
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fechaPago, setFechaPago] = useState(defaultFecha);
  const [monedaPago, setMonedaPago] = useState(assignedCurrencies[0] || 'BS');
  const [montoPago, setMontoPago] = useState<number | ''>('');
  const [tipoPago, setTipoPago] = useState<string>('Pago a Comercializador');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Comprobante PIN activo para entregas a cobrador
  const [activeDelivery, setActiveDelivery] = useState<{
    agencia: string;
    fecha: string;
    monto: number;
    moneda: string;
    pin: string;
  } | null>(null);

  const agencyName = agency?.nombre_agencia || '';
  const isSupervisor = user?.rol === 'supervisor' || user?.rol === 'admin' || user?.rol === 'grupo';
  const isAgencia = user?.rol === 'agencia' || user?.rol === 'supervisor_taquilla';

  // Opciones de Concepto según el rol
  const paymentTypeOptions = React.useMemo(() => {
    if (isAgencia) {
      return ['Pago a Comercializador', 'Entregado a Cobrador'];
    }
    if (user?.rol === 'cajero') {
      return ['Entregado a Supervisor'];
    }
    return [
      'Entregado a Cobrador',
      'Efectivo (Entregado a Admin)',
      'Pago de Premios / Abono de Pérdida',
      'Abono / Reposición de Caja',
      'Pago a Comercializador',
    ];
  }, [isAgencia, user?.rol]);

  useEffect(() => {
    if (paymentTypeOptions.length > 0 && !paymentTypeOptions.includes(tipoPago)) {
      setTipoPago(paymentTypeOptions[0]);
    }
    if (assignedCurrencies.length > 0 && !assignedCurrencies.includes(monedaPago)) {
      setMonedaPago(assignedCurrencies[0]);
    }
  }, [paymentTypeOptions, assignedCurrencies, tipoPago, monedaPago]);

  // Cargar lista de cajeros (solo Supervisor)
  useEffect(() => {
    if (!isSupervisor) return;
    const fetchCashiers = async () => {
      try {
        let q = supabase
          .table('taquilla_usuarios')
          .select('id, usuario, nombre_cajero, rol')
          .eq('rol', 'cajero');

        if (agency?.id) {
          q = q.eq('agencia_id', agency.id);
        }

        const { data: cajs } = await q;
        const cajeros = (cajs || []).map((u: any) => ({
          id: String(u.id),
          nombre: u.nombre_cajero || u.usuario,
        }));
        setCashiersList(cajeros);
      } catch (err) {
        console.error('Error fetching cashiers in payments:', err);
      }
    };
    fetchCashiers();
  }, [isSupervisor, agency?.id]);

  // Cargar lista de cobradores activos (Supervisor y Agencia)
  useEffect(() => {
    if (!isSupervisor && !isAgencia) return;
    const fetchCobradores = async () => {
      try {
        const tenantUserId = agency?.user_id || user?.user_id;
        let q = supabase
          .table('cda_cobradores')
          .select('id, nombre, usuario, activo')
          .eq('activo', true)
          .order('nombre');

        if (tenantUserId) {
          q = q.eq('user_id', String(tenantUserId).trim());
        }

        const { data: cobs } = await q;
        if (cobs && cobs.length > 0) {
          setCobradoresList(cobs);
          setSelectedCobradorId((prev) =>
            prev && cobs.some((c: any) => String(c.id) === prev) ? prev : String(cobs[0].id)
          );
        } else {
          setCobradoresList([]);
          setSelectedCobradorId('');
        }
      } catch (err) {
        console.error('Error fetching cobradores in payments:', err);
      }
    };
    fetchCobradores();
  }, [isSupervisor, isAgencia, agency?.user_id, user?.user_id]);

  // Sincronizar fechas por defecto si cambia el ciclo
  useEffect(() => {
    if (systemCycle?.hasta) {
      setFechaFiltro(systemCycle.hasta);
      setFechaPago(systemCycle.hasta);
    }
  }, [systemCycle?.hasta]);

  // 1.1 Cargar Efectivo Físico en Custodia / Gaveta (SOLO Supervisor)
  const fetchCustodiaMetrics = useCallback(async () => {
    if (!agencyName || !isSupervisor) return;
    try {
      const cycleDesde = systemCycle?.desde || '';
      const cycleHasta = systemCycle?.hasta || '';

      const { data, error } = await supabase
        .table('cda_pagos_diarios')
        .select('*')
        .or(`agencia.ilike.${agencyName},nombre_agency.ilike.${agencyName}`)
        .order('id', { ascending: false });

      if (error) throw error;

      const rows = data || [];
      const metrics: Record<string, { balance: number; entradas: number; entregas: number }> = {};
      assignedCurrencies.forEach((m) => {
        metrics[m] = { balance: 0, entradas: 0, entregas: 0 };
      });

      rows.forEach((p: any) => {
        const fStr = String(p.fecha || p.created_at || '').slice(0, 10);
        const inCycle = !cycleDesde || (fStr >= cycleDesde && fStr <= (cycleHasta || fStr));
        if (!inCycle || p.rechazado) return;

        const mon = (p.moneda || 'COP').toUpperCase();
        if (!metrics[mon]) metrics[mon] = { balance: 0, entradas: 0, entregas: 0 };
        const mto = Number(p.monto) || 0;

        const isCobrador = String(p.tipo_pago || '').includes('Cobrador') || p.qr_token != null;

        if (isCobrador) {
          metrics[mon].entregas += mto;
        } else if (p.confirmado_supervisor || p.confirmado) {
          metrics[mon].entradas += mto;
        }
      });

      setCustodiaMetrics(metrics);
    } catch (err) {
      console.error('Error fetching custodia metrics in payments tab:', err);
    }
  }, [agencyName, isSupervisor, systemCycle?.desde, systemCycle?.hasta, assignedCurrencies]);

  // 1. Cargar Estado de Deuda / Saldo Pendiente por Moneda (Unificado por Agencia)
  const loadDebtMetrics = useCallback(async (force = true) => {
    if (!agencyName) return;
    if (!systemCycle || !systemCycle.desde || !systemCycle.hasta) return;
    setLoadingMetrics(true);
    try {
      const [data] = await Promise.all([
        fetchFullCycleMetrics(
          agencyName,
          systemCycle,
          assignedCurrencies,
          assignedSystems,
          user,
          agency,
          {
            filterCajeroId: null,
            forceRefresh: force
          }
        ),
        isSupervisor ? fetchCustodiaMetrics() : Promise.resolve()
      ]);
      setMetricsByCurrency(data);
    } catch (err) {
      console.error('Error fetching debt metrics in payments:', err);
    } finally {
      setLoadingMetrics(false);
    }
  }, [agencyName, systemCycle?.desde, systemCycle?.hasta, assignedCurrencies, assignedSystems, user, agency, isSupervisor, fetchCustodiaMetrics]);

  // 2. Cargar Pagos del Día filtrado
  const fetchPayments = useCallback(async () => {
    if (!agencyName) return;
    setLoadingPayments(true);
    try {
      let q = supabase
        .table('cda_pagos_diarios')
        .select('*')
        .eq('fecha', fechaFiltro)
        .or(`agencia.ilike.${agencyName},nombre_agency.ilike.${agencyName}`);

      if (!isSupervisor && !isAgencia && user?.id) {
        q = q.eq('cajero_id', String(user.id));
      } else if (isSupervisor && selectedCashier !== 'all') {
        q = q.eq('cajero_id', selectedCashier);
      }

      const { data, error } = await q.order('id', { ascending: false });
      if (error) throw error;
      setPayments((data || []) as PaymentRow[]);
    } catch (err) {
      console.error('Error fetching payments of day:', err);
    } finally {
      setLoadingPayments(false);
    }
  }, [agencyName, fechaFiltro, isSupervisor, isAgencia, selectedCashier, user?.id]);

  useEffect(() => {
    if (agencyName && systemCycle?.desde) {
      loadDebtMetrics(true);
    }
  }, [loadDebtMetrics, agencyName, systemCycle?.desde]);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  // Suscripción Realtime para actualizar estado de pagos y deudas al instante
  useEffect(() => {
    if (!agencyName) return;
    const channel = supabase
      .channel(`realtime_paymentstab_${agencyName}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cda_pagos_diarios' }, () => {
        clearMetricsCache();
        loadDebtMetrics(true);
        fetchPayments();
        if (isSupervisor) fetchCustodiaMetrics();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cda_pagos_bancarios' }, () => {
        clearMetricsCache();
        loadDebtMetrics(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pagos_semana' }, () => {
        clearMetricsCache();
        loadDebtMetrics(true);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [agencyName, isSupervisor, loadDebtMetrics, fetchPayments, fetchCustodiaMetrics]);

  const handleRefreshAll = () => {
    clearMetricsCache();
    loadDebtMetrics(true);
    fetchPayments();
    if (isSupervisor) fetchCustodiaMetrics();
  };

  // 3. Registrar Nuevo Pago
  const handleGuardarPago = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMonto = typeof montoPago === 'number' ? montoPago : parseFloat(String(montoPago));
    if (!parsedMonto || parsedMonto <= 0) {
      setErrorMsg('Ingrese un monto válido mayor a cero.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    let pin6: string | undefined = undefined;
    let qrTokenVal: string | null = null;
    let cobradorIdNum: number | null = null;
    let cobradorNomStr: string | null = null;

    const isEntregaCobrador = tipoPago.includes('Cobrador');

    const currentSaldoEnCaja = Math.max(0, (custodiaMetrics[monedaPago]?.entradas || 0) - (custodiaMetrics[monedaPago]?.entregas || 0));
    if (isSupervisor && (isEntregaCobrador || tipoPago.includes('Premios') || tipoPago.includes('Comercializador')) && currentSaldoEnCaja > 0 && parsedMonto > currentSaldoEnCaja) {
      const proceed = window.confirm(
        `Atención: El monto ingresado (${formatMoney(parsedMonto, monedaPago)}) excede el efectivo disponible en caja (${formatMoney(currentSaldoEnCaja, monedaPago)}).\n\n¿Desea continuar con el registro de todas formas?`
      );
      if (!proceed) {
        setSubmitting(false);
        return;
      }
    }

    if (isEntregaCobrador) {
      if (cobradoresList.length > 0 && !selectedCobradorId) {
        setErrorMsg('Seleccione un cobrador de ruta para generar el PIN de entrega.');
        setSubmitting(false);
        return;
      }
      pin6 = `${Math.floor(Math.random() * 900000 + 100000)}`;
      qrTokenVal = `QR-REC-${pin6}`;
      if (selectedCobradorId) {
        cobradorIdNum = Number(selectedCobradorId);
        const foundCob = cobradoresList.find((c) => String(c.id) === String(selectedCobradorId));
        cobradorNomStr = foundCob?.nombre || 'Cobrador Ruta';
      }
    }

    try {
      const actorName = user?.nombre || user?.usuario || (isAgencia ? agencyName || 'Agencia' : 'Supervisor');
      const tenantUserId = agency?.user_id || user?.user_id || user?.id;
      const actorRolLabel = isAgencia ? 'Agencia' : 'Supervisor';
      const newPayment = {
        fecha: fechaPago,
        agencia: agencyName,
        nombre_agency: agencyName,
        cajero_id: isEntregaCobrador ? null : (user?.id ? String(user.id) : null),
        user_id: tenantUserId,
        tipo_pago: tipoPago,
        monto: Math.round(parsedMonto * 100) / 100,
        moneda: monedaPago,
        qr_token: qrTokenVal,
        cobrador_id: cobradorIdNum,
        cobrador_nombre: cobradorNomStr,
        confirmado: isEntregaCobrador,
        confirmado_supervisor: isEntregaCobrador,
        supervisor_nombre: isEntregaCobrador ? actorName : null,
        comentario_supervisor: isEntregaCobrador ? `Entrega ${actorRolLabel} (${actorName}) a Cobrador (${cobradorNomStr || 'Cobrador'}) - (PIN: ${pin6})` : null,
        rechazado: false,
      };

      const { data: insData, error } = await supabase
        .table('cda_pagos_diarios')
        .insert(newPayment)
        .select()
        .single();

      if (error) throw error;

      // Broadcast via socket to CMS
      await realtimeBroadcast.broadcast('NEW_CASH_PAYMENT', {
        id: insData?.id,
        tabla: 'cda_pagos_diarios',
        agencia: agencyName,
        monto: Math.round(parsedMonto * 100) / 100,
        moneda: monedaPago,
        tipo_pago: tipoPago,
        referencia: qrTokenVal || (pin6 ? `PIN: ${pin6}` : 'N/A'),
        cajero_id: user?.id ? String(user.id) : undefined,
        created_at: new Date().toISOString(),
      });

      if (isEntregaCobrador && isSupervisor) {
        // También asentar en cda_caja_efectivo_supervisor como salida de custodia (solo Supervisor)
        const { error: errCaja } = await supabase
          .table('cda_caja_efectivo_supervisor')
          .insert({
            user_id: tenantUserId,
            agencia: agencyName,
            supervisor_nombre: actorName,
            tipo_movimiento: 'ENTREGA_COBRADOR',
            monto: Math.round(parsedMonto * 100) / 100,
            moneda: monedaPago,
            pago_id: insData?.id || null,
            comentario: `Entrega de caja ${agencyName} a Cobrador (Cobrador: ${cobradorNomStr || 'Cobrador'} | PIN: ${pin6})`
          });
        if (errCaja) {
          console.warn('Advertencia al registrar salida en cda_caja_efectivo_supervisor:', errCaja.message);
        }
      }

      confetti({ particleCount: 35, spread: 60, origin: { y: 0.8 } });
      notificationService.playSound('new_payment');
      setSuccessMsg(`Pago registrado con éxito.`);

      if (pin6) {
        setActiveDelivery({
          agencia: agencyName,
          fecha: fechaPago,
          monto: parsedMonto,
          moneda: monedaPago,
          pin: pin6,
        });
      }

      clearMetricsCache();
      setMontoPago('');
      fetchPayments();
      loadDebtMetrics(true);
    } catch (err: unknown) {
      console.error('Error registering payment:', err);
      setErrorMsg(err instanceof Error ? err.message : 'Error al registrar el pago.');
    } finally {
      setSubmitting(false);
    }
  };

  // Confirmar efectivo entregado por cajero (Supervisor)
  const handleConfirmPayment = async (p: PaymentRow) => {
    setProcessingId(p.id);
    try {
      const nowIso = new Date().toISOString();
      const supName = user?.nombre || user?.usuario || 'Supervisor';
      const cName = p.nombre_cajero || p.cajero || 'Cajero';

      const { error: errPag } = await supabase
        .table('cda_pagos_diarios')
        .update({
          confirmado: true,
          confirmado_supervisor: true,
          supervisor_nombre: supName,
          fecha_confirmacion_supervisor: nowIso,
          rechazado: false,
          motivo_rechazo: null
        })
        .eq('id', p.id);

      if (errPag) throw errPag;

      await supabase
        .table('cda_caja_efectivo_supervisor')
        .insert({
          user_id: user?.id,
          agencia: p.agencia || agencyName,
          supervisor_nombre: supName,
          tipo_movimiento: 'ENTRADA_CAJERO',
          monto: Number(p.monto),
          moneda: p.moneda,
          pago_id: p.id,
          comentario: `Recibido de cajero ${cName} (Confirmado por ${supName})`
        });

      clearMetricsCache();
      confetti({ particleCount: 35, spread: 60, origin: { y: 0.7 } });
      await fetchPayments();
      await loadDebtMetrics(true);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Error al confirmar pago');
    } finally {
      setProcessingId(null);
    }
  };

  // Rechazar efectivo de cajero (Supervisor)
  const handleRejectPayment = async (p: PaymentRow) => {
    const motivo = window.prompt(`Ingrese motivo de rechazo del pago #${p.id}:`);
    if (!motivo) return;

    setProcessingId(p.id);
    try {
      const supName = user?.nombre || user?.usuario || 'Supervisor';
      const nowIso = new Date().toISOString();

      const { error } = await supabase
        .table('cda_pagos_diarios')
        .update({
          confirmado: false,
          confirmado_supervisor: false,
          rechazado: true,
          rechazado_por: supName,
          motivo_rechazo: motivo.trim(),
          fecha_rechazo: nowIso
        })
        .eq('id', p.id);

      if (error) throw error;

      await supabase
        .table('cda_caja_efectivo_supervisor')
        .delete()
        .eq('pago_id', p.id);

      clearMetricsCache();
      await fetchPayments();
      await loadDebtMetrics(true);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Error al rechazar pago');
    } finally {
      setProcessingId(null);
    }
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
      {/* 1. Encabezado de Página y Filtros */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-4 transition-colors">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            <label className="text-xs font-medium text-slate-600 dark:text-zinc-300">
              Ver pagos del día:
            </label>
            <input
              type="date"
              value={fechaFiltro}
              onChange={(e) => {
                setFechaFiltro(e.target.value);
                setFechaPago(e.target.value);
              }}
              className="bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-50 font-mono tabular-nums font-medium focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
            />
          </div>

          {isSupervisor && (
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
              <select
                value={selectedCashier}
                onChange={(e) => setSelectedCashier(e.target.value)}
                className="bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-50 font-medium focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 cursor-pointer"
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
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleRefreshAll}
            disabled={loadingPayments || loadingMetrics}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 border border-slate-200/80 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-zinc-200 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-400 ${(loadingPayments || loadingMetrics) ? 'animate-spin text-indigo-600' : ''}`} strokeWidth={1.75} />
            <span>Actualizar</span>
          </button>

          {(!isDayClosed || isSupervisor) && (
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2} />
              <span>Registrar Pago Efectivo</span>
            </button>
          )}
        </div>
      </div>

      {/* Confirmación visible tras registro */}
      {successMsg && !drawerOpen && (
        <div className="p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs font-medium flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg(null)} className="p-1 hover:opacity-70 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Aviso jornada cerrada si aplica */}
      {isDayClosed && !isSupervisor && (
        <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-700/50 text-amber-800 dark:text-amber-300 text-xs font-medium flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" strokeWidth={1.75} />
          <span>El día {fechaFiltro} está cerrado para este usuario. No se pueden registrar nuevos pagos.</span>
        </div>
      )}

      {/* 2. Sección: Estado de Cuenta / Balance por Moneda */}
      <div className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            <span>Estado de Cuenta / Balance por Moneda</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Consulta en tiempo real si tienes deuda pendiente por transferir o saldo a favor en cada moneda asignada para este periodo operativo.
          </p>
        </div>

        {/* Grid de Tarjetas de Balance por Moneda */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {assignedCurrencies.map((mCode) => {
            const metrics = metricsByCurrency[mCode];
            const sym = metrics?.sym || (mCode === 'BS' ? 'Bs.' : mCode === 'USD' ? '$' : 'COP$');

            const saldoAnt = metrics?.saldoAnterior ?? 0;
            const saldoOp = metrics?.resultadoOp ?? 0;
            const gastos = metrics?.gastos ?? 0;
            const pagosAbonados = (metrics?.pagoEfectivo ?? 0) + (metrics?.pagoBanco ?? 0) - (metrics?.pagoPremios ?? 0);
            const saldoAct = metrics?.saldoActual ?? (saldoAnt + saldoOp - gastos - pagosAbonados);

            const isDebt = saldoAct > 0.005;
            const isFavor = saldoAct < -0.005;

            const metCustodia = custodiaMetrics[mCode] || { balance: 0, entradas: 0, entregas: 0 };
            const saldoEnCaja = Math.max(0, metCustodia.entradas - metCustodia.entregas);

            return (
              <div
                key={mCode}
                className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs flex flex-col justify-between transition-colors"
              >
                {/* Cabecera Tarjeta: Moneda + Badge Semántico */}
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-zinc-800 border border-slate-200/80 dark:border-white/10 flex items-center justify-center">
                      <Coins className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" strokeWidth={1.5} />
                    </div>
                    <span className="font-bold text-sm text-slate-900 dark:text-zinc-50 font-mono">{mCode}</span>
                  </div>

                  <div>
                    {isDebt && (
                      <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-600 dark:bg-rose-400" />
                        DEUDA PENDIENTE
                      </span>
                    )}
                    {isFavor && (
                      <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                        SALDO A FAVOR
                      </span>
                    )}
                    {!isDebt && !isFavor && (
                      <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-white/10">
                        AL DÍA / SOLVENTE
                      </span>
                    )}
                  </div>
                </div>

                {/* Monto principal */}
                <div className="my-2">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                    {isDebt
                      ? 'Monto por transferir (Deuda con Operadora)'
                      : isFavor
                      ? 'Saldo a favor de la Taquilla (Operadora te debe)'
                      : 'Sin deuda pendiente'}
                  </div>
                  <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50 mt-1">
                    {isFavor
                      ? `+${sym} ${Math.abs(saldoAct).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : `${sym} ${Math.abs(saldoAct).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </div>
                  {isFavor && (
                    <div className="mt-2 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                      Tienes saldo a favor. No necesitas transferir en esta moneda; la operadora debe abonarte este monto.
                    </div>
                  )}
                  {isDebt && (
                    <div className="mt-2 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border bg-rose-50/70 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300">
                      Registra tu pago para liquidar este saldo con la administración.
                    </div>
                  )}
                </div>

                {/* Desglose vertical tipo recibo */}
                <div className="border-t border-slate-200/80 dark:border-white/10 pt-3 mt-3 space-y-1.5 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500 dark:text-zinc-400">Saldo Anterior</span>
                    <span className="font-mono tabular-nums tracking-tight font-medium text-slate-900 dark:text-zinc-100">
                      {saldoAnt < -0.005
                        ? `+${sym} ${Math.abs(saldoAnt).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (A favor)`
                        : saldoAnt > 0.005
                        ? `${sym} ${saldoAnt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Deuda)`
                        : `${sym} 0.00`}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500 dark:text-zinc-400">Resultado Operativo</span>
                    <span className="font-mono tabular-nums tracking-tight font-medium text-slate-900 dark:text-zinc-100">
                      {saldoOp < -0.005
                        ? `+${sym} ${Math.abs(saldoOp).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Premios a favor)`
                        : saldoOp > 0.005
                        ? `${sym} ${saldoOp.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : `${sym} 0.00`}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500 dark:text-zinc-400">Gastos</span>
                    <span className="font-mono tabular-nums tracking-tight font-medium text-slate-900 dark:text-zinc-100">
                      -{sym} {gastos.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500 dark:text-zinc-400">Pagos Abonados</span>
                    <span className="font-mono tabular-nums tracking-tight font-medium text-slate-900 dark:text-zinc-100">
                      -{sym} {pagosAbonados.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                {/* Efectivo Físico en Caja (Supervisor) */}
                {isSupervisor && (
                  <div className="mt-3 border border-slate-200/80 dark:border-white/10 bg-slate-50 dark:bg-zinc-950/60 rounded-xl p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                        <Landmark className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
                        <span>Efectivo Disponible en Caja</span>
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50 mt-0.5">
                        {sym} {saldoEnCaja.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-zinc-400">
                        {saldoEnCaja > 0 ? 'Para pago de premios, gastos y entregas' : 'Sin efectivo en custodia / Caja al día'}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border font-mono ${
                        saldoEnCaja > 0
                          ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30'
                          : 'text-slate-500 dark:text-zinc-400 bg-white dark:bg-zinc-900 border-slate-200 dark:border-white/10'
                      }`}
                    >
                      {saldoEnCaja > 0 ? 'En Caja' : '$0.00'}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Comprobante PIN de Entrega a Cobrador Activo */}
      {activeDelivery && (
        <div className="bg-slate-950 text-white border border-slate-800 rounded-2xl p-6 relative text-center shadow-sm animate-fadeIn">
          <button
            onClick={() => setActiveDelivery(null)}
            className="absolute top-4 right-4 p-2 rounded-xl text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>

          <div className="flex items-center justify-between mb-2">
            <h4 className="text-sm font-semibold text-white flex items-center gap-2">
              <Truck className="w-4 h-4 text-indigo-400" strokeWidth={1.75} />
              <span>Comprobante de Entrega a Cobrador</span>
            </h4>
            <span className="bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 px-2.5 py-0.5 rounded-full text-[11px] font-semibold">
              PIN ACTIVO
            </span>
          </div>

          <p className="text-xs mt-1 max-w-md mx-auto text-slate-400">
            Díctale este PIN de 6 dígitos al Cobrador de Ruta para validar la recepción del efectivo en 1 segundo:
          </p>

          <div className="bg-white/5 border border-white/15 rounded-2xl py-3.5 px-6 max-w-xs mx-auto my-4">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-indigo-300 flex items-center justify-center gap-1.5 mb-1">
              <KeyRound className="w-3 h-3" strokeWidth={1.75} />
              <span>CÓDIGO PIN (6 DÍGITOS)</span>
            </span>
            <span className="text-4xl font-bold font-mono tabular-nums tracking-[0.25em] text-white">
              {activeDelivery.pin}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs max-w-md mx-auto text-slate-300">
            <div><strong className="text-slate-400 font-medium">Agencia:</strong> {activeDelivery.agencia}</div>
            <div><strong className="text-slate-400 font-medium">Fecha:</strong> <span className="font-mono">{activeDelivery.fecha}</span></div>
            <div className="col-span-2 text-sm mt-1">
              <strong className="text-slate-400 font-medium">Monto:</strong>{' '}
              <span className="text-white font-bold font-mono tabular-nums text-base">
                {activeDelivery.moneda} {activeDelivery.monto.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          <div className="mt-4">
            <button
              onClick={() => setActiveDelivery(null)}
              className="px-4 py-2 rounded-xl text-xs font-medium bg-white/10 hover:bg-white/15 text-white transition-colors cursor-pointer"
            >
              Cerrar Comprobante
            </button>
          </div>
        </div>
      )}

      {/* 4. Tabla de Pagos del Día */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs transition-colors">
        <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex justify-between items-center">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
            <Landmark className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            <span>Pagos del Día ({payments.length})</span>
          </h3>
        </div>

        {payments.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-2">
            <Info className="w-6 h-6 mx-auto text-slate-400 dark:text-zinc-500" strokeWidth={1.5} />
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              No hay pagos registrados en este día.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-4">Fecha</th>
                    <th className="py-3 px-4">Agencia</th>
                    <th className="py-3 px-4">Cajero</th>
                    <th className="py-3 px-4">Pagos Registrados</th>
                    <th className="py-3 px-4">Moneda</th>
                    <th className="py-3 px-4 text-right">Monto</th>
                    <th className="py-3 px-4 text-center">Estado</th>
                    {isSupervisor && <th className="py-3 px-4 text-center">Acción Supervisor</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {payments.map((p) => {
                    const cajeroLabel = p.cajero_id
                      ? cashiersList.find((c) => String(c.id) === String(p.cajero_id))?.nombre ||
                        p.nombre_cajero ||
                        p.cajero ||
                        (isAgencia ? agencyName || 'Agencia' : 'Cajero')
                      : p.tipo_pago?.includes('Cobrador')
                      ? p.supervisor_nombre
                        ? `${p.supervisor_nombre} (${isAgencia ? 'Agencia' : 'Supervisor'})`
                        : isAgencia
                        ? agencyName || 'Agencia'
                        : 'Supervisor'
                      : p.supervisor_nombre || agency?.usuario_taquilla || 'Taquilla';

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-zinc-300">{p.fecha}</td>
                        <td className="py-3 px-4 text-slate-600 dark:text-zinc-400">{p.agencia}</td>
                        <td className="py-3 px-4 text-slate-900 dark:text-zinc-100">
                          <span className="inline-flex items-center gap-1.5">
                            <UserIcon className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500" strokeWidth={1.5} />
                            <span>{cajeroLabel}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-zinc-50">{p.tipo_pago}</td>
                        <td className="py-3 px-4 font-mono text-slate-500 dark:text-zinc-400">{p.moneda}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums tracking-tight font-semibold text-slate-900 dark:text-zinc-50">
                          {formatMoney(p.monto, p.moneda)}
                        </td>
                        <td className="py-3 px-4 text-center">{renderStatusBadge(p.confirmado, p.rechazado)}</td>
                        {isSupervisor && (
                          <td className="py-3 px-4 text-center">
                            {!p.confirmado && !p.rechazado ? (
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  disabled={processingId === p.id}
                                  onClick={() => handleConfirmPayment(p)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                                  <span>Confirmar</span>
                                </button>
                                <button
                                  disabled={processingId === p.id}
                                  onClick={() => handleRejectPayment(p)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-500/30 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  <XCircle className="w-3 h-3" strokeWidth={1.75} />
                                  <span>Rechazar</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                                {p.confirmado ? 'Recibido' : 'Rechazado'}
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Cards */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-white/5">
              {payments.map((p) => {
                const cajeroLabel = p.cajero_id
                  ? cashiersList.find((c) => String(c.id) === String(p.cajero_id))?.nombre ||
                    p.nombre_cajero ||
                    p.cajero ||
                    (isAgencia ? agencyName || 'Agencia' : 'Cajero')
                  : p.tipo_pago?.includes('Cobrador')
                  ? p.supervisor_nombre
                    ? `${p.supervisor_nombre} (${isAgencia ? 'Agencia' : 'Supervisor'})`
                    : isAgencia
                    ? agencyName || 'Agencia'
                    : 'Supervisor'
                  : p.supervisor_nombre || agency?.usuario_taquilla || 'Taquilla';

                return (
                  <div key={p.id} className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-zinc-50">{p.tipo_pago}</span>
                      <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50">
                        {formatMoney(p.monto, p.moneda)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                      <span className="font-mono">{p.fecha} &bull; {cajeroLabel}</span>
                      {renderStatusBadge(p.confirmado, p.rechazado)}
                    </div>
                    {isSupervisor && !p.confirmado && !p.rechazado && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          disabled={processingId === p.id}
                          onClick={() => handleConfirmPayment(p)}
                          className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirmar</span>
                        </button>
                        <button
                          disabled={processingId === p.id}
                          onClick={() => handleRejectPayment(p)}
                          className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Rechazar</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* 5. Slide-over Drawer (Desktop) / Bottom Sheet (Mobile): Registrar Pago en Efectivo */}
      <ModalDrawer
        open={drawerOpen && (!isDayClosed || isSupervisor)}
        onClose={() => setDrawerOpen(false)}
        title="Registrar Pago en Efectivo"
        subtitle={agencyName || 'Taquilla POS'}
        icon={<CreditCard className="w-4 h-4" strokeWidth={1.75} />}
      >
        <div className="space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl border bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl border bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleGuardarPago} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                  Fecha
                </label>
                <input
                  type="date"
                  value={fechaPago}
                  onChange={(e) => setFechaPago(e.target.value)}
                  required
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3.5 py-2 text-xs text-slate-900 dark:text-zinc-50 font-mono tabular-nums focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                  Moneda
                </label>
                <select
                  value={monedaPago}
                  onChange={(e) => setMonedaPago(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3.5 py-2 text-xs text-slate-900 dark:text-zinc-50 font-semibold focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 cursor-pointer"
                >
                  {assignedCurrencies.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  Monto
                </label>
                {(() => {
                  const currentSaldoEnCaja = Math.max(0, (custodiaMetrics[monedaPago]?.entradas || 0) - (custodiaMetrics[monedaPago]?.entregas || 0));
                  if (!isSupervisor || currentSaldoEnCaja <= 0) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => setMontoPago(currentSaldoEnCaja)}
                      className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 cursor-pointer hover:underline font-mono tabular-nums"
                    >
                      Llenar en Caja: {formatMoney(currentSaldoEnCaja, monedaPago)}
                    </button>
                  );
                })()}
              </div>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={montoPago}
                onChange={(e) => setMontoPago(e.target.value === '' ? '' : parseFloat(e.target.value))}
                placeholder="0.00"
                className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-zinc-50 font-mono tabular-nums font-bold focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                Tipo Pago / Concepto
              </label>
              <select
                value={tipoPago}
                onChange={(e) => setTipoPago(e.target.value)}
                className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3.5 py-2 text-xs text-slate-900 dark:text-zinc-50 font-medium focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 cursor-pointer"
              >
                {paymentTypeOptions.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>

            {tipoPago.includes('Cobrador') && (
              <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50 dark:bg-zinc-950/60 space-y-2">
                <div>
                  <span className="text-xs font-semibold text-slate-900 dark:text-zinc-50 flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" strokeWidth={1.75} />
                    <span>Seleccione el Cobrador de Ruta</span>
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-zinc-400 block mt-0.5">
                    Se generará un PIN de 6 dígitos para validar la entrega en ruta.
                  </span>
                </div>
                <select
                  value={selectedCobradorId}
                  onChange={(e) => setSelectedCobradorId(e.target.value)}
                  required
                  className="w-full bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 font-medium focus:outline-none focus:border-indigo-600 cursor-pointer"
                >
                  {cobradoresList.length === 0 ? (
                    <option value="">No hay cobradores activos</option>
                  ) : (
                    cobradoresList.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre} (@{c.usuario})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 px-4 rounded-xl text-xs sm:text-sm transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" strokeWidth={1.75} />
              <span>{submitting ? 'Guardando...' : 'Guardar Pago'}</span>
            </button>
          </form>
        </div>
      </ModalDrawer>
    </div>
  );
};

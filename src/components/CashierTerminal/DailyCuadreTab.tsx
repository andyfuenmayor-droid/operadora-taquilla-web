import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import type { Agency, CuadreDiarioConfig } from '../../types';
import { formatMoney, getTodayDateString, normalizarMoneda } from '../../utils/formatters';
import { getAgencyCommissionAndParticipation } from '../../utils/operationalDashboard';
import {
  Calculator,
  Calendar,
  RefreshCw,
  Plus,
  Trash2,
  Coins,
  Banknote,
  Smartphone,
  CreditCard,
  ArrowUpCircle,
  ArrowDownCircle,
  Trophy,
  Receipt,
  Lock,
  Unlock,
  Printer,
  CheckCircle2,
  AlertCircle,
  Layers,
  Building2,
  Save,
  Minus,
  RotateCcw,
  History,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface JornadaRow {
  id: number;
  user_id: string;
  agencia_id?: number | null;
  agencia: string;
  fecha: string;
  estado: 'ABIERTA' | 'CERRADA';
  fondos_iniciales_json: Record<string, number>;
  desglose_billetes_json: Record<string, Record<string, number>>;
  efectivo_contado_json: Record<string, number>;
  resumen_cierre_json?: Record<string, any>;
  abierta_por?: string | null;
  cerrada_por?: string | null;
  fecha_cierre?: string | null;
  observaciones?: string | null;
}

interface VentaCuadreRow {
  id: number;
  jornada_id?: number | null;
  agencia_id?: number | null;
  agencia: string;
  fecha: string;
  sistema: string;
  moneda: string;
  monto_venta: number;
  monto_comision?: number;
  monto_premios?: number;
  monto_anulaciones: number;
  cantidad_tickets: number;
  turno?: string | null;
  nombre_vendedor?: string | null;
  observacion?: string | null;
  registrado_por?: string | null;
  created_at?: string;
}

interface TxCuadreRow {
  id: number;
  jornada_id?: number | null;
  agencia_id?: number | null;
  agencia: string;
  fecha: string;
  tipo_transaccion: string;
  moneda: string;
  cantidad: number;
  monto: number;
  referencia?: string | null;
  nota?: string | null;
  registrado_por?: string | null;
  created_at?: string;
}

interface MovCajaRow {
  id: number;
  jornada_id?: number | null;
  agencia_id?: number | null;
  agencia: string;
  fecha: string;
  categoria: 'PREMIO' | 'GASTO' | 'CAJA_INGRESO' | 'CAJA_RETIRO';
  canal: string;
  moneda: string;
  monto: number;
  concepto: string;
  sistema?: string | null;
  referencia?: string | null;
  registrado_por?: string | null;
  created_at?: string;
}

const TX_TYPE_META: Record<string, { label: string; short: string; isCash?: boolean }> = {
  EFECTIVO: { label: 'Efectivo', short: 'Efec.', isCash: true },
  PAGO_MOVIL: { label: 'Pago Móvil', short: 'PM' },
  PUNTO_VENTA: { label: 'Punto de Venta (POS)', short: 'POS' },
  TRANSFERENCIA: { label: 'Transferencia', short: 'Transf.' },
  ZELLE: { label: 'Zelle', short: 'Zelle' },
  BIOPAGO: { label: 'BioPago', short: 'BioPago' },
};

const DEFAULT_DENOMS: Record<string, number[]> = {
  BS: [500, 200, 100, 50, 20, 10, 5, 1],
  USD: [100, 50, 20, 10, 5, 2, 1],
  COP: [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500],
};

const QUICK_EXPENSE_CONCEPTS = [
  'ROLLOS TÉRMICOS',
  'ALIMENTACIÓN / REFRIGERIOS',
  'TRANSPORTE',
  'PAPELERÍA',
  'INTERNET / SERVICIOS',
  'MANTENIMIENTO',
  'VARIOS',
];

function parseAgencyConfig(ag?: Agency | null): CuadreDiarioConfig {
  const defaults: CuadreDiarioConfig = {
    tipos_transaccion: ['EFECTIVO', 'PAGO_MOVIL', 'PUNTO_VENTA', 'TRANSFERENCIA', 'ZELLE'],
    permitir_agencia_acceso: true,
    fondos_iniciales: {},
    denominaciones_por_moneda: { ...DEFAULT_DENOMS },
  };
  if (!ag?.cuadre_diario_config) return defaults;
  try {
    const obj =
      typeof ag.cuadre_diario_config === 'string'
        ? JSON.parse(ag.cuadre_diario_config)
        : ag.cuadre_diario_config;
    if (!obj || typeof obj !== 'object') return defaults;
    return {
      tipos_transaccion:
        Array.isArray(obj.tipos_transaccion) && obj.tipos_transaccion.length > 0
          ? obj.tipos_transaccion
          : defaults.tipos_transaccion,
      permitir_agencia_acceso:
        obj.permitir_agencia_acceso !== undefined ? Boolean(obj.permitir_agencia_acceso) : true,
      fondos_iniciales:
        obj.fondos_iniciales && typeof obj.fondos_iniciales === 'object' ? obj.fondos_iniciales : {},
      denominaciones_por_moneda:
        obj.denominaciones_por_moneda && typeof obj.denominaciones_por_moneda === 'object'
          ? { ...DEFAULT_DENOMS, ...obj.denominaciones_por_moneda }
          : { ...DEFAULT_DENOMS },
    };
  } catch {
    return defaults;
  }
}

function getAgencyCurrencies(ag?: Agency | null): string[] {
  if (!ag?.monedas) return ['BS'];
  const list = String(ag.monedas)
    .split(',')
    .map((m) => normalizarMoneda(m))
    .filter((m) => m && !['NONE', 'NAN'].includes(m));
  return list.length > 0 ? Array.from(new Set(list)) : ['BS'];
}

function getAgencySystems(ag?: Agency | null): string[] {
  if (!ag?.sistemas) return ['GENERAL'];
  const list = String(ag.sistemas)
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s) => s && !['NONE', 'NAN'].includes(s));
  return list.length > 0 ? Array.from(new Set(list)) : ['GENERAL'];
}

function calcBillsTotal(breakdown: Record<string, number> | undefined, denoms: number[]): { total: number; billCount: number } {
  if (!breakdown) return { total: 0, billCount: 0 };
  let total = 0;
  let billCount = 0;
  denoms.forEach((d) => {
    const qty = Math.max(0, Math.floor(Number(breakdown[String(d)] || 0)));
    billCount += qty;
    total += qty * d;
  });
  const sencillo = Math.max(0, Number(breakdown.sencillo || 0));
  total += sencillo;
  return { total: Math.round(total * 100) / 100, billCount };
}

export const DailyCuadreTab: React.FC = () => {
  const { user, agency, assignedAgencies, switchActiveAgency } = useAuth();
  const actorName = user?.nombre || user?.usuario || 'Supervisor';
  const tenantUserId = String(agency?.user_id || user?.user_id || '').trim();

  // Lista de taquillas disponibles para este usuario
  const availableAgencies = useMemo<Agency[]>(() => {
    if (assignedAgencies && assignedAgencies.length > 0) return assignedAgencies;
    return agency ? [agency] : [];
  }, [assignedAgencies, agency]);

  // Alcance multi-taquilla: IDs de agencias actualmente seleccionadas (1 = Individual, 2+ = Juntas/Consolidado)
  const [selectedAgencyIds, setSelectedAgencyIds] = useState<string[]>(() =>
    agency ? [String(agency.id)] : []
  );

  useEffect(() => {
    if (availableAgencies.length === 0) return;
    setSelectedAgencyIds((prev) => {
      const valid = prev.filter((id) => availableAgencies.some((a) => String(a.id) === id));
      if (valid.length > 0) return valid;
      return [String(agency?.id || availableAgencies[0].id)];
    });
  }, [availableAgencies, agency?.id]);

  // Cuando cambia la taquilla activa desde el Sidebar en modo individual, sincronizar
  useEffect(() => {
    if (agency && selectedAgencyIds.length <= 1) {
      setSelectedAgencyIds([String(agency.id)]);
    }
  }, [agency?.id]);

  const scopedAgencies = useMemo<Agency[]>(() => {
    const matched = availableAgencies.filter((a) => selectedAgencyIds.includes(String(a.id)));
    return matched.length > 0 ? matched : agency ? [agency] : [];
  }, [availableAgencies, selectedAgencyIds, agency]);

  const isConsolidatedMode = scopedAgencies.length > 1;
  const primaryScopedAgency = scopedAgencies[0] || agency;

  // Target agency para insertar registros (en modo consolidado el usuario elige cuál taquilla)
  const [targetAgencyId, setTargetAgencyId] = useState<string>(String(primaryScopedAgency?.id || ''));
  useEffect(() => {
    if (!scopedAgencies.some((a) => String(a.id) === targetAgencyId)) {
      setTargetAgencyId(String(primaryScopedAgency?.id || ''));
    }
  }, [scopedAgencies, targetAgencyId, primaryScopedAgency?.id]);

  const targetAgency = useMemo(
    () => scopedAgencies.find((a) => String(a.id) === targetAgencyId) || primaryScopedAgency,
    [scopedAgencies, targetAgencyId, primaryScopedAgency]
  );

  // Monedas, tipos de transacción y denominaciones dinámicas según las agencias seleccionadas
  const scopedCurrencies = useMemo(() => {
    const set = new Set<string>();
    scopedAgencies.forEach((ag) => getAgencyCurrencies(ag).forEach((m) => set.add(m)));
    return set.size > 0 ? Array.from(set) : ['BS'];
  }, [scopedAgencies]);

  const [selectedCurrency, setSelectedCurrency] = useState<string>(scopedCurrencies[0] || 'BS');
  useEffect(() => {
    if (!scopedCurrencies.includes(selectedCurrency)) {
      setSelectedCurrency(scopedCurrencies[0] || 'BS');
    }
  }, [scopedCurrencies, selectedCurrency]);

  const activeTxTypes = useMemo(() => {
    const set = new Set<string>();
    scopedAgencies.forEach((ag) => {
      parseAgencyConfig(ag).tipos_transaccion.forEach((t) => set.add(t.toUpperCase()));
    });
    if (set.size === 0) {
      ['EFECTIVO', 'PAGO_MOVIL', 'PUNTO_VENTA', 'TRANSFERENCIA', 'ZELLE'].forEach((t) => set.add(t));
    }
    return Array.from(set);
  }, [scopedAgencies]);

  const denomsForCurrency = useMemo(() => {
    const cfg = parseAgencyConfig(targetAgency || primaryScopedAgency);
    const list = cfg.denominaciones_por_moneda[selectedCurrency] || DEFAULT_DENOMS[selectedCurrency] || [100, 50, 20, 10, 5, 1];
    return Array.from(new Set(list.filter((n) => n > 0))).sort((a, b) => b - a);
  }, [targetAgency, primaryScopedAgency, selectedCurrency]);

  // Fecha operativa y sub-pestaña
  const [fecha, setFecha] = useState<string>(getTodayDateString());
  const [subTab, setSubTab] = useState<'ventas' | 'transacciones' | 'gastos_premios' | 'caja_billetes'>('ventas');

  // Datos cargados desde taq_cuadre_*
  const [jornadas, setJornadas] = useState<JornadaRow[]>([]);
  const [recentJornadas, setRecentJornadas] = useState<JornadaRow[]>([]);
  const [ventas, setVentas] = useState<VentaCuadreRow[]>([]);
  const [transacciones, setTransacciones] = useState<TxCuadreRow[]>([]);
  const [movimientos, setMovimientos] = useState<MovCajaRow[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Estado local del Contador de Billetes y Fondo Inicial para la taquilla objetivo
  const [billCounts, setBillCounts] = useState<Record<string, number>>({});
  const [fondoInput, setFondoInput] = useState<string>('0');
  const [observacionesCierre, setObservacionesCierre] = useState<string>('');

  // Formularios
  const targetSystems = useMemo(() => getAgencySystems(targetAgency), [targetAgency]);
  const [ventaSistema, setVentaSistema] = useState<string>(targetSystems[0] || 'GENERAL');
  const [ventaTurno, setVentaTurno] = useState<'MAÑANA' | 'TARDE'>(() =>
    new Date().getHours() < 13 ? 'MAÑANA' : 'TARDE'
  );
  const [ventaVendedor, setVentaVendedor] = useState<string>('');
  const [ventaTurnoFilter, setVentaTurnoFilter] = useState<'TODOS' | 'MAÑANA' | 'TARDE'>('TODOS');
  const [ventaMonto, setVentaMonto] = useState<string>('');
  const [ventaComision, setVentaComision] = useState<string>('');
  const [ventaComisionManual, setVentaComisionManual] = useState<boolean>(false);
  const [ventaPremios, setVentaPremios] = useState<string>('');
  const [ventaAnulaciones, setVentaAnulaciones] = useState<string>('');
  const [ventaTickets, setVentaTickets] = useState<string>('');
  const [ventaObs, setVentaObs] = useState<string>('');

  const activeComPct = useMemo(() => {
    if (!targetAgency) return 0;
    const { comPct } = getAgencyCommissionAndParticipation(targetAgency, ventaSistema, selectedCurrency);
    return Number.isFinite(comPct) && comPct > 0 ? comPct : 0;
  }, [targetAgency, ventaSistema, selectedCurrency]);

  useEffect(() => {
    if (ventaComisionManual) return;
    const m = parseFloat(ventaMonto);
    if (!m || m <= 0 || activeComPct <= 0) {
      setVentaComision('');
      return;
    }
    setVentaComision((Math.round(m * (activeComPct / 100) * 100) / 100).toFixed(2));
  }, [ventaMonto, activeComPct, ventaComisionManual]);

  useEffect(() => {
    if (!targetSystems.includes(ventaSistema)) {
      setVentaSistema(targetSystems[0] || 'GENERAL');
    }
  }, [targetSystems, ventaSistema]);

  const [txTipo, setTxTipo] = useState<string>(activeTxTypes[0] || 'EFECTIVO');
  const [txCantidad, setTxCantidad] = useState<string>('1');
  const [txMonto, setTxMonto] = useState<string>('');
  const [txReferencia, setTxReferencia] = useState<string>('');
  const [txNota, setTxNota] = useState<string>('');

  useEffect(() => {
    if (!activeTxTypes.includes(txTipo)) {
      setTxTipo(activeTxTypes[0] || 'EFECTIVO');
    }
  }, [activeTxTypes, txTipo]);

  const [gpCategoria, setGpCategoria] = useState<'PREMIO' | 'GASTO'>('PREMIO');
  const [gpCanal, setGpCanal] = useState<string>('EFECTIVO');
  const [gpMonto, setGpMonto] = useState<string>('');
  const [gpConcepto, setGpConcepto] = useState<string>('');
  const [gpSistema, setGpSistema] = useState<string>(targetSystems[0] || '');
  const [gpReferencia, setGpReferencia] = useState<string>('');

  const [cajaMovTipo, setCajaMovTipo] = useState<'CAJA_INGRESO' | 'CAJA_RETIRO'>('CAJA_INGRESO');
  const [cajaMovMonto, setCajaMovMonto] = useState<string>('');
  const [cajaMovConcepto, setCajaMovConcepto] = useState<string>('');

  // ------------------------------------------------------------------
  // 1. CARGAR DATA DEL DÍA PARA LAS TAQUILLAS EN ALCANCE
  // ------------------------------------------------------------------
  const loadDayData = useCallback(async () => {
    if (!tenantUserId || scopedAgencies.length === 0) return;
    setLoading(true);
    try {
      const agencyNames = scopedAgencies.map((a) => a.nombre_agencia);

      const [jRes, vRes, txRes, mRes, histRes] = await Promise.all([
        supabase
          .table('taq_cuadre_jornadas')
          .select('*')
          .eq('user_id', tenantUserId)
          .eq('fecha', fecha)
          .in('agencia', agencyNames),
        supabase
          .table('taq_cuadre_ventas')
          .select('*')
          .eq('user_id', tenantUserId)
          .eq('fecha', fecha)
          .in('agencia', agencyNames)
          .order('id', { ascending: false }),
        supabase
          .table('taq_cuadre_transacciones')
          .select('*')
          .eq('user_id', tenantUserId)
          .eq('fecha', fecha)
          .in('agencia', agencyNames)
          .order('id', { ascending: false }),
        supabase
          .table('taq_cuadre_movimientos_caja')
          .select('*')
          .eq('user_id', tenantUserId)
          .eq('fecha', fecha)
          .in('agencia', agencyNames)
          .order('id', { ascending: false }),
        supabase
          .table('taq_cuadre_jornadas')
          .select('*')
          .eq('user_id', tenantUserId)
          .in('agencia', agencyNames)
          .order('fecha', { ascending: false })
          .limit(15),
      ]);

      if (jRes.error) throw jRes.error;
      setJornadas((jRes.data || []) as JornadaRow[]);
      setVentas((vRes.data || []) as VentaCuadreRow[]);
      setTransacciones((txRes.data || []) as TxCuadreRow[]);
      setMovimientos((mRes.data || []) as MovCajaRow[]);
      setRecentJornadas((histRes.data || []) as JornadaRow[]);
    } catch (err: any) {
      console.error('Error loading DailyCuadreTab data:', err);
      setFeedback({
        type: 'error',
        text: err?.message || 'Error al cargar datos del cuadre diario. Verifica que la migración de BD esté aplicada.',
      });
    } finally {
      setLoading(false);
    }
  }, [tenantUserId, scopedAgencies, fecha]);

  useEffect(() => {
    loadDayData();
  }, [loadDayData]);

  // Sincronizar inputs de contador de billetes y fondo inicial con la jornada de targetAgency + selectedCurrency
  const targetJornada = useMemo(() => {
    if (!targetAgency) return null;
    return (
      jornadas.find(
        (j) => j.agencia.trim().toUpperCase() === targetAgency.nombre_agencia.trim().toUpperCase()
      ) || null
    );
  }, [jornadas, targetAgency]);

  const isTargetClosed = targetJornada?.estado === 'CERRADA';

  useEffect(() => {
    if (!targetAgency) return;
    const cfg = parseAgencyConfig(targetAgency);
    const defaultFondo = Number(cfg.fondos_iniciales?.[selectedCurrency] ?? 0);
    const jFondo = targetJornada?.fondos_iniciales_json?.[selectedCurrency];
    setFondoInput(String(jFondo !== undefined ? jFondo : defaultFondo));

    const savedBills = targetJornada?.desglose_billetes_json?.[selectedCurrency] || {};
    const nextBills: Record<string, number> = {};
    denomsForCurrency.forEach((d) => {
      nextBills[String(d)] = Number(savedBills[String(d)] || 0);
    });
    nextBills.sencillo = Number(savedBills.sencillo || 0);
    setBillCounts(nextBills);
    setObservacionesCierre(targetJornada?.observaciones || '');
  }, [targetJornada, targetAgency, selectedCurrency, denomsForCurrency]);

  // Garantizar que exista fila en taq_cuadre_jornadas para la taquilla objetivo
  const ensureJornada = async (ag: Agency): Promise<JornadaRow> => {
    const existing = jornadas.find(
      (j) => j.agencia.trim().toUpperCase() === ag.nombre_agencia.trim().toUpperCase()
    );
    if (existing) return existing;

    const cfg = parseAgencyConfig(ag);
    const { data, error } = await supabase
      .table('taq_cuadre_jornadas')
      .insert({
        user_id: tenantUserId,
        agencia_id: Number(ag.id) || null,
        agencia: ag.nombre_agencia,
        fecha,
        estado: 'ABIERTA',
        fondos_iniciales_json: cfg.fondos_iniciales || {},
        desglose_billetes_json: {},
        efectivo_contado_json: {},
        resumen_cierre_json: {},
        abierta_por: actorName,
      })
      .select()
      .single();

    if (error) throw error;
    const created = data as JornadaRow;
    setJornadas((prev) => [...prev, created]);
    return created;
  };

  // ------------------------------------------------------------------
  // 2. CÁLCULOS EN TIEMPO REAL POR TAQUILLA Y CONSOLIDADO
  // ------------------------------------------------------------------
  const computeAgencyMetrics = useCallback(
    (ag: Agency, moneda: string) => {
      const agUpper = ag.nombre_agencia.trim().toUpperCase();
      const monUpper = normalizarMoneda(moneda);
      const j = jornadas.find((x) => x.agencia.trim().toUpperCase() === agUpper) || null;
      const cfg = parseAgencyConfig(ag);
      const denoms = cfg.denominaciones_por_moneda[monUpper] || DEFAULT_DENOMS[monUpper] || [100, 50, 20, 10, 5, 1];

      const agVentas = ventas.filter(
        (v) => v.agencia.trim().toUpperCase() === agUpper && normalizarMoneda(v.moneda) === monUpper
      );
      const totalVentaBruta = agVentas.reduce((s, r) => s + (Number(r.monto_venta) || 0), 0);
      const totalComisionVentas = agVentas.reduce((s, r) => s + (Number(r.monto_comision) || 0), 0);
      const totalPremiosVentas = agVentas.reduce((s, r) => s + (Number(r.monto_premios) || 0), 0);
      const totalAnulaciones = agVentas.reduce((s, r) => s + (Number(r.monto_anulaciones) || 0), 0);
      const totalTickets = agVentas.reduce((s, r) => s + (Number(r.cantidad_tickets) || 0), 0);
      const ventasNetas =
        Math.round((totalVentaBruta - totalAnulaciones - totalComisionVentas - totalPremiosVentas) * 100) / 100;

      const agTx = transacciones.filter(
        (t) => t.agencia.trim().toUpperCase() === agUpper && normalizarMoneda(t.moneda) === monUpper
      );
      const txByType: Record<string, { count: number; monto: number }> = {};
      activeTxTypes.forEach((t) => {
        txByType[t] = { count: 0, monto: 0 };
      });
      let totalTxCount = 0;
      let totalRecaudado = 0;
      agTx.forEach((t) => {
        const key = String(t.tipo_transaccion || 'EFECTIVO').toUpperCase();
        if (!txByType[key]) txByType[key] = { count: 0, monto: 0 };
        const cnt = Math.max(1, Number(t.cantidad) || 1);
        const mto = Number(t.monto) || 0;
        txByType[key].count += cnt;
        txByType[key].monto += mto;
        totalTxCount += cnt;
        totalRecaudado += mto;
      });
      const txEfectivoMonto = txByType.EFECTIVO?.monto || 0;

      const agMovs = movimientos.filter(
        (m) => m.agencia.trim().toUpperCase() === agUpper && normalizarMoneda(m.moneda) === monUpper
      );
      let premiosEfectivo = 0;
      let premiosOtros = 0;
      let gastosEfectivo = 0;
      let gastosOtros = 0;
      let cajaIngresos = 0;
      let cajaRetiros = 0;

      agMovs.forEach((m) => {
        const mto = Number(m.monto) || 0;
        const isCash = String(m.canal || 'EFECTIVO').toUpperCase() === 'EFECTIVO';
        if (m.categoria === 'PREMIO') {
          if (isCash) premiosEfectivo += mto;
          else premiosOtros += mto;
        } else if (m.categoria === 'GASTO') {
          if (isCash) gastosEfectivo += mto;
          else gastosOtros += mto;
        } else if (m.categoria === 'CAJA_INGRESO') {
          cajaIngresos += mto;
        } else if (m.categoria === 'CAJA_RETIRO') {
          cajaRetiros += mto;
        }
      });

      const totalPremios = premiosEfectivo + premiosOtros;
      const totalGastos = gastosEfectivo + gastosOtros;

      const isTarget = !isConsolidatedMode && targetAgency && String(ag.id) === String(targetAgency.id) && monUpper === selectedCurrency;
      const fondoInicial = isTarget
        ? Math.max(0, parseFloat(fondoInput) || 0)
        : Number(j?.fondos_iniciales_json?.[monUpper] ?? cfg.fondos_iniciales?.[monUpper] ?? 0);

      const cajaEsperada =
        Math.round(
          (fondoInicial + txEfectivoMonto + cajaIngresos - premiosEfectivo - gastosEfectivo - cajaRetiros) * 100
        ) / 100;

      const billsSource = isTarget ? billCounts : j?.desglose_billetes_json?.[monUpper];
      const { total: efectivoContado, billCount } = calcBillsTotal(billsSource, denoms);

      const diferenciaCaja = Math.round((efectivoContado - cajaEsperada) * 100) / 100;
      const esperadoRecaudar = Math.round((ventasNetas - totalPremios - totalGastos) * 100) / 100;
      const balanceVentas = Math.round((totalRecaudado - esperadoRecaudar) * 100) / 100;

      return {
        agencia: ag.nombre_agencia,
        agenciaId: ag.id,
        estado: j?.estado || 'ABIERTA',
        totalVentaBruta,
        totalComisionVentas,
        totalPremiosVentas,
        totalAnulaciones,
        totalTickets,
        ventasNetas,
        txByType,
        totalTxCount,
        totalRecaudado,
        txEfectivoMonto,
        premiosEfectivo,
        premiosOtros,
        totalPremios,
        gastosEfectivo,
        gastosOtros,
        totalGastos,
        cajaIngresos,
        cajaRetiros,
        fondoInicial,
        cajaEsperada,
        efectivoContado,
        billCount,
        diferenciaCaja,
        balanceVentas,
        billsBreakdown: billsSource || {},
      };
    },
    [
      jornadas,
      ventas,
      transacciones,
      movimientos,
      activeTxTypes,
      isConsolidatedMode,
      targetAgency,
      selectedCurrency,
      fondoInput,
      billCounts,
    ]
  );

  const perAgencyMetrics = useMemo(
    () => scopedAgencies.map((ag) => computeAgencyMetrics(ag, selectedCurrency)),
    [scopedAgencies, computeAgencyMetrics, selectedCurrency]
  );

  const summaryMetrics = useMemo(() => {
    const txByType: Record<string, { count: number; monto: number }> = {};
    activeTxTypes.forEach((t) => {
      txByType[t] = { count: 0, monto: 0 };
    });
    const consolidatedBills: Record<string, number> = { sencillo: 0 };
    denomsForCurrency.forEach((d) => {
      consolidatedBills[String(d)] = 0;
    });

    const acc = {
      totalVentaBruta: 0,
      totalComisionVentas: 0,
      totalPremiosVentas: 0,
      totalAnulaciones: 0,
      totalTickets: 0,
      ventasNetas: 0,
      totalTxCount: 0,
      totalRecaudado: 0,
      txEfectivoMonto: 0,
      premiosEfectivo: 0,
      premiosOtros: 0,
      totalPremios: 0,
      gastosEfectivo: 0,
      gastosOtros: 0,
      totalGastos: 0,
      cajaIngresos: 0,
      cajaRetiros: 0,
      fondoInicial: 0,
      cajaEsperada: 0,
      efectivoContado: 0,
      billCount: 0,
      diferenciaCaja: 0,
      balanceVentas: 0,
      txByType,
      consolidatedBills,
    };

    perAgencyMetrics.forEach((m) => {
      acc.totalVentaBruta += m.totalVentaBruta;
      acc.totalComisionVentas += m.totalComisionVentas;
      acc.totalPremiosVentas += m.totalPremiosVentas;
      acc.totalAnulaciones += m.totalAnulaciones;
      acc.totalTickets += m.totalTickets;
      acc.ventasNetas += m.ventasNetas;
      acc.totalTxCount += m.totalTxCount;
      acc.totalRecaudado += m.totalRecaudado;
      acc.txEfectivoMonto += m.txEfectivoMonto;
      acc.premiosEfectivo += m.premiosEfectivo;
      acc.premiosOtros += m.premiosOtros;
      acc.totalPremios += m.totalPremios;
      acc.gastosEfectivo += m.gastosEfectivo;
      acc.gastosOtros += m.gastosOtros;
      acc.totalGastos += m.totalGastos;
      acc.cajaIngresos += m.cajaIngresos;
      acc.cajaRetiros += m.cajaRetiros;
      acc.fondoInicial += m.fondoInicial;
      acc.cajaEsperada += m.cajaEsperada;
      acc.efectivoContado += m.efectivoContado;
      acc.billCount += m.billCount;

      Object.entries(m.txByType).forEach(([k, v]) => {
        if (!acc.txByType[k]) acc.txByType[k] = { count: 0, monto: 0 };
        acc.txByType[k].count += v.count;
        acc.txByType[k].monto += v.monto;
      });

      denomsForCurrency.forEach((d) => {
        acc.consolidatedBills[String(d)] =
          (acc.consolidatedBills[String(d)] || 0) + Number(m.billsBreakdown[String(d)] || 0);
      });
      acc.consolidatedBills.sencillo =
        (acc.consolidatedBills.sencillo || 0) + Number(m.billsBreakdown.sencillo || 0);
    });

    acc.diferenciaCaja = Math.round((acc.efectivoContado - acc.cajaEsperada) * 100) / 100;
    const esperadoRec = Math.round((acc.ventasNetas - acc.totalPremios - acc.totalGastos) * 100) / 100;
    acc.balanceVentas = Math.round((acc.totalRecaudado - esperadoRec) * 100) / 100;

    return acc;
  }, [perAgencyMetrics, activeTxTypes, denomsForCurrency]);

  // Filtrados por moneda activa para tablas
  const filteredVentas = useMemo(
    () => ventas.filter((v) => normalizarMoneda(v.moneda) === selectedCurrency),
    [ventas, selectedCurrency]
  );
  const displayedVentas = useMemo(() => {
    if (ventaTurnoFilter === 'TODOS') return filteredVentas;
    return filteredVentas.filter(
      (v) => String(v.turno || 'MAÑANA').trim().toUpperCase() === ventaTurnoFilter
    );
  }, [filteredVentas, ventaTurnoFilter]);
  const displayedVentasNeto = useMemo(
    () =>
      displayedVentas.reduce(
        (acc, v) =>
          acc +
          (Number(v.monto_venta) || 0) -
          (Number(v.monto_anulaciones) || 0) -
          (Number(v.monto_comision) || 0) -
          (Number(v.monto_premios) || 0),
        0
      ),
    [displayedVentas]
  );
  const vendedorSuggestions = useMemo(() => {
    const set = new Set<string>();
    ventas.forEach((v) => {
      const name = String(v.nombre_vendedor || '').trim();
      if (name) set.add(name);
    });
    return Array.from(set);
  }, [ventas]);
  const filteredTx = useMemo(
    () => transacciones.filter((t) => normalizarMoneda(t.moneda) === selectedCurrency),
    [transacciones, selectedCurrency]
  );
  const filteredGastosPremios = useMemo(
    () =>
      movimientos.filter(
        (m) =>
          normalizarMoneda(m.moneda) === selectedCurrency &&
          (m.categoria === 'PREMIO' || m.categoria === 'GASTO')
      ),
    [movimientos, selectedCurrency]
  );
  const filteredCajaMovs = useMemo(
    () =>
      movimientos.filter(
        (m) =>
          normalizarMoneda(m.moneda) === selectedCurrency &&
          (m.categoria === 'CAJA_INGRESO' || m.categoria === 'CAJA_RETIRO')
      ),
    [movimientos, selectedCurrency]
  );

  // ------------------------------------------------------------------
  // 3. HANDLERS CRUD
  // ------------------------------------------------------------------
  const handleAddVenta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetAgency || !tenantUserId) return;
    if (isTargetClosed) {
      setFeedback({ type: 'error', text: `La jornada de ${targetAgency.nombre_agencia} está cerrada. Reábrela para editar.` });
      return;
    }
    const mVenta = parseFloat(ventaMonto);
    const mComision = parseFloat(ventaComision) || 0;
    const mPremios = parseFloat(ventaPremios) || 0;
    const mAnul = parseFloat(ventaAnulaciones) || 0;
    const cTkt = parseInt(ventaTickets, 10) || 0;
    if (!mVenta || mVenta <= 0) {
      setFeedback({ type: 'error', text: 'Ingresa un monto de venta válido mayor a cero.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const jornada = await ensureJornada(targetAgency);
      const { error } = await supabase.table('taq_cuadre_ventas').insert({
        jornada_id: jornada.id,
        user_id: tenantUserId,
        agencia_id: Number(targetAgency.id) || null,
        agencia: targetAgency.nombre_agencia,
        fecha,
        sistema: ventaSistema,
        moneda: selectedCurrency,
        monto_venta: Math.round(mVenta * 100) / 100,
        monto_comision: Math.round(Math.max(0, mComision) * 100) / 100,
        monto_premios: Math.round(Math.max(0, mPremios) * 100) / 100,
        monto_anulaciones: Math.round(Math.max(0, mAnul) * 100) / 100,
        cantidad_tickets: Math.max(0, cTkt),
        turno: ventaTurno,
        nombre_vendedor: ventaVendedor.trim() || null,
        observacion: ventaObs.trim() || null,
        registrado_por: actorName,
      });
      if (error) throw error;

      setVentaMonto('');
      setVentaComision('');
      setVentaComisionManual(false);
      setVentaPremios('');
      setVentaAnulaciones('');
      setVentaTickets('');
      setVentaObs('');
      const turnoLabel = ventaTurno === 'TARDE' ? 'Tarde' : 'Mañana';
      const vendTxt = ventaVendedor.trim() ? ` — Vendedor: ${ventaVendedor.trim()}` : '';
      setFeedback({
        type: 'success',
        text: `Venta de ${ventaSistema} (Turno ${turnoLabel}${vendTxt}) registrada en ${targetAgency.nombre_agencia}.`,
      });
      await loadDayData();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error al registrar venta diaria.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteVenta = async (row: VentaCuadreRow) => {
    const j = jornadas.find((x) => x.agencia.trim().toUpperCase() === row.agencia.trim().toUpperCase());
    if (j?.estado === 'CERRADA') return;
    if (!window.confirm('¿Eliminar esta carga de venta?')) return;
    await supabase.table('taq_cuadre_ventas').delete().eq('id', row.id);
    await loadDayData();
  };

  const handleAddTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetAgency || !tenantUserId) return;
    if (isTargetClosed) {
      setFeedback({ type: 'error', text: `La jornada de ${targetAgency.nombre_agencia} está cerrada.` });
      return;
    }
    const mto = parseFloat(txMonto);
    const cant = Math.max(1, parseInt(txCantidad, 10) || 1);
    if (!mto || mto <= 0) {
      setFeedback({ type: 'error', text: 'Ingresa un monto de transacción válido mayor a cero.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const jornada = await ensureJornada(targetAgency);
      const { error } = await supabase.table('taq_cuadre_transacciones').insert({
        jornada_id: jornada.id,
        user_id: tenantUserId,
        agencia_id: Number(targetAgency.id) || null,
        agencia: targetAgency.nombre_agencia,
        fecha,
        tipo_transaccion: txTipo,
        moneda: selectedCurrency,
        cantidad: cant,
        monto: Math.round(mto * 100) / 100,
        referencia: txReferencia.trim().toUpperCase() || null,
        nota: txNota.trim() || null,
        registrado_por: actorName,
      });
      if (error) throw error;

      setTxCantidad('1');
      setTxMonto('');
      setTxReferencia('');
      setTxNota('');
      setFeedback({
        type: 'success',
        text: `Registrada(s) ${cant} tx de ${TX_TYPE_META[txTipo]?.label || txTipo} en ${targetAgency.nombre_agencia}.`,
      });
      await loadDayData();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error al registrar transacción.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTx = async (row: TxCuadreRow) => {
    const j = jornadas.find((x) => x.agencia.trim().toUpperCase() === row.agencia.trim().toUpperCase());
    if (j?.estado === 'CERRADA') return;
    if (!window.confirm('¿Eliminar este registro de transacción?')) return;
    await supabase.table('taq_cuadre_transacciones').delete().eq('id', row.id);
    await loadDayData();
  };

  const handleAddGastoPremio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetAgency || !tenantUserId) return;
    if (isTargetClosed) {
      setFeedback({ type: 'error', text: `La jornada de ${targetAgency.nombre_agencia} está cerrada.` });
      return;
    }
    const mto = parseFloat(gpMonto);
    if (!mto || mto <= 0 || !gpConcepto.trim()) {
      setFeedback({ type: 'error', text: 'Ingresa un concepto y un monto válido mayor a cero.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const jornada = await ensureJornada(targetAgency);
      const { error } = await supabase.table('taq_cuadre_movimientos_caja').insert({
        jornada_id: jornada.id,
        user_id: tenantUserId,
        agencia_id: Number(targetAgency.id) || null,
        agencia: targetAgency.nombre_agencia,
        fecha,
        categoria: gpCategoria,
        canal: gpCanal,
        moneda: selectedCurrency,
        monto: Math.round(mto * 100) / 100,
        concepto: gpConcepto.trim().toUpperCase(),
        sistema: gpCategoria === 'PREMIO' ? gpSistema || null : null,
        referencia: gpReferencia.trim().toUpperCase() || null,
        registrado_por: actorName,
      });
      if (error) throw error;

      setGpMonto('');
      setGpConcepto('');
      setGpReferencia('');
      setFeedback({
        type: 'success',
        text: `${gpCategoria === 'PREMIO' ? 'Pago de premio' : 'Gasto interno'} registrado correctamente.`,
      });
      await loadDayData();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error al registrar movimiento.' });
    } finally {
      setSaving(false);
    }
  };

  const handleAddCajaMov = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetAgency || !tenantUserId) return;
    if (isTargetClosed) {
      setFeedback({ type: 'error', text: `La jornada de ${targetAgency.nombre_agencia} está cerrada.` });
      return;
    }
    const mto = parseFloat(cajaMovMonto);
    if (!mto || mto <= 0) {
      setFeedback({ type: 'error', text: 'Ingresa un monto válido para el movimiento de caja interna.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const jornada = await ensureJornada(targetAgency);
      const defaultConcept = cajaMovTipo === 'CAJA_INGRESO' ? 'REPOSICIÓN / INGRESO DE CAJA' : 'RETIRO DE CAJA A BÓVEDA';
      const { error } = await supabase.table('taq_cuadre_movimientos_caja').insert({
        jornada_id: jornada.id,
        user_id: tenantUserId,
        agencia_id: Number(targetAgency.id) || null,
        agencia: targetAgency.nombre_agencia,
        fecha,
        categoria: cajaMovTipo,
        canal: 'EFECTIVO',
        moneda: selectedCurrency,
        monto: Math.round(mto * 100) / 100,
        concepto: (cajaMovConcepto.trim() || defaultConcept).toUpperCase(),
        registrado_por: actorName,
      });
      if (error) throw error;

      setCajaMovMonto('');
      setCajaMovConcepto('');
      setFeedback({ type: 'success', text: 'Movimiento de caja interna asentado.' });
      await loadDayData();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error al registrar movimiento de caja.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMov = async (row: MovCajaRow) => {
    const j = jornadas.find((x) => x.agencia.trim().toUpperCase() === row.agencia.trim().toUpperCase());
    if (j?.estado === 'CERRADA') return;
    if (!window.confirm('¿Eliminar este movimiento?')) return;
    await supabase.table('taq_cuadre_movimientos_caja').delete().eq('id', row.id);
    await loadDayData();
  };

  // Guardar Fondo Inicial + Desglose de Billetes
  const handleSaveArqueo = async () => {
    if (!targetAgency || !tenantUserId) return;
    if (isTargetClosed) return;
    setSaving(true);
    setFeedback(null);
    try {
      const jornada = await ensureJornada(targetAgency);
      const { total } = calcBillsTotal(billCounts, denomsForCurrency);
      const nextFondos = {
        ...(jornada.fondos_iniciales_json || {}),
        [selectedCurrency]: Math.max(0, Math.round((parseFloat(fondoInput) || 0) * 100) / 100),
      };
      const nextDesglose = {
        ...(jornada.desglose_billetes_json || {}),
        [selectedCurrency]: { ...billCounts, total },
      };
      const nextContado = {
        ...(jornada.efectivo_contado_json || {}),
        [selectedCurrency]: total,
      };

      const { error } = await supabase
        .table('taq_cuadre_jornadas')
        .update({
          fondos_iniciales_json: nextFondos,
          desglose_billetes_json: nextDesglose,
          efectivo_contado_json: nextContado,
          observaciones: observacionesCierre.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', jornada.id);

      if (error) throw error;
      setFeedback({
        type: 'success',
        text: `Arqueo de billetes y fondo guardados (${formatMoney(total, selectedCurrency)}).`,
      });
      await loadDayData();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error al guardar arqueo de billetes.' });
    } finally {
      setSaving(false);
    }
  };

  // Cerrar o Reabrir Jornada de la Taquilla Objetivo
  const handleToggleCloseJornada = async () => {
    if (!targetAgency || !tenantUserId) return;
    setSaving(true);
    setFeedback(null);
    try {
      const jornada = await ensureJornada(targetAgency);
      if (jornada.estado === 'CERRADA') {
        if (!window.confirm(`¿Reabrir la jornada del ${fecha} para ${targetAgency.nombre_agencia}?`)) {
          setSaving(false);
          return;
        }
        const { error } = await supabase
          .table('taq_cuadre_jornadas')
          .update({
            estado: 'ABIERTA',
            updated_at: new Date().toISOString(),
          })
          .eq('id', jornada.id);
        if (error) throw error;
        setFeedback({ type: 'success', text: `Jornada de ${targetAgency.nombre_agencia} reabierta.` });
      } else {
        const { total } = calcBillsTotal(billCounts, denomsForCurrency);
        const nextFondos = {
          ...(jornada.fondos_iniciales_json || {}),
          [selectedCurrency]: Math.max(0, Math.round((parseFloat(fondoInput) || 0) * 100) / 100),
        };
        const nextDesglose = {
          ...(jornada.desglose_billetes_json || {}),
          [selectedCurrency]: { ...billCounts, total },
        };
        const nextContado = {
          ...(jornada.efectivo_contado_json || {}),
          [selectedCurrency]: total,
        };

        const agMetricsAllCurrencies: Record<string, any> = {};
        getAgencyCurrencies(targetAgency).forEach((mon) => {
          agMetricsAllCurrencies[mon] = computeAgencyMetrics(targetAgency, mon);
        });

        const { error } = await supabase
          .table('taq_cuadre_jornadas')
          .update({
            estado: 'CERRADA',
            fondos_iniciales_json: nextFondos,
            desglose_billetes_json: nextDesglose,
            efectivo_contado_json: nextContado,
            resumen_cierre_json: agMetricsAllCurrencies,
            cerrada_por: actorName,
            fecha_cierre: new Date().toISOString(),
            observaciones: observacionesCierre.trim() || null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', jornada.id);

        if (error) throw error;
        confetti({ particleCount: 45, spread: 65, origin: { y: 0.7 } });
        setFeedback({
          type: 'success',
          text: `Jornada del ${fecha} cerrada correctamente para ${targetAgency.nombre_agencia}.`,
        });
      }
      await loadDayData();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error al actualizar estado de jornada.' });
    } finally {
      setSaving(false);
    }
  };

  // Imprimir Cuadre 58mm / PDF
  const handlePrintCuadre = () => {
    const scopeTitle = isConsolidatedMode
      ? `CONSOLIDADO (${scopedAgencies.map((a) => a.nombre_agencia).join(' + ')})`
      : primaryScopedAgency?.nombre_agencia || 'TAQUILLA';

    const billsToPrint = isConsolidatedMode ? summaryMetrics.consolidatedBills : billCounts;
    const billLines = denomsForCurrency
      .filter((d) => Number(billsToPrint[String(d)] || 0) > 0)
      .map((d) => {
        const qty = Number(billsToPrint[String(d)] || 0);
        return `<tr><td>${qty} x ${formatMoney(d, selectedCurrency)}</td><td style="text-align:right">${formatMoney(qty * d, selectedCurrency)}</td></tr>`;
      })
      .join('');
    const sencilloVal = Number(billsToPrint.sencillo || 0);
    const sencilloLine =
      sencilloVal > 0
        ? `<tr><td>Sencillo / Monedas</td><td style="text-align:right">${formatMoney(sencilloVal, selectedCurrency)}</td></tr>`
        : '';

    const txLines = activeTxTypes
      .map((t) => {
        const info = summaryMetrics.txByType[t] || { count: 0, monto: 0 };
        return `<tr><td>${TX_TYPE_META[t]?.label || t} (${info.count} tx)</td><td style="text-align:right">${formatMoney(info.monto, selectedCurrency)}</td></tr>`;
      })
      .join('');

    const ventasDetalleLines = filteredVentas
      .map((v) => {
        const tLbl = String(v.turno || 'MAÑANA').toUpperCase() === 'TARDE' ? 'Tarde' : 'Mañana';
        const vend = v.nombre_vendedor ? ` - ${v.nombre_vendedor}` : '';
        const neto =
          (Number(v.monto_venta) || 0) -
          (Number(v.monto_anulaciones) || 0) -
          (Number(v.monto_comision) || 0) -
          (Number(v.monto_premios) || 0);
        return `<tr><td>${v.sistema} (${tLbl}${vend})</td><td style="text-align:right">${formatMoney(neto, selectedCurrency)}</td></tr>`;
      })
      .join('');

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Cuadre Diario ${scopeTitle} - ${fecha}</title>
      <style>
        body { font-family: 'Courier New', monospace; font-size: 12px; width: 300px; margin: 0 auto; padding: 12px; color: #111; }
        h2, h3 { text-align: center; margin: 4px 0; }
        .sep { border-top: 1px dashed #333; margin: 8px 0; }
        table { width: 100%; border-collapse: collapse; }
        td { padding: 2px 0; }
        .bold { font-weight: bold; }
      </style></head><body>
      <h2>CUADRE DIARIO TAQUILLA</h2>
      <div style="text-align:center;font-weight:bold">${scopeTitle}</div>
      <div style="text-align:center">Fecha: ${fecha} | Moneda: ${selectedCurrency}</div>
      <div style="text-align:center">Supervisor: ${actorName}</div>
      <div class="sep"></div>
      <table>
        <tr><td>Venta Bruta (${summaryMetrics.totalTickets} tkt)</td><td style="text-align:right">${formatMoney(summaryMetrics.totalVentaBruta, selectedCurrency)}</td></tr>
        ${summaryMetrics.totalComisionVentas > 0 ? `<tr><td>(-) Comisión Ventas</td><td style="text-align:right">-${formatMoney(summaryMetrics.totalComisionVentas, selectedCurrency)}</td></tr>` : ''}
        ${summaryMetrics.totalPremiosVentas > 0 ? `<tr><td>(-) Premios Ventas</td><td style="text-align:right">-${formatMoney(summaryMetrics.totalPremiosVentas, selectedCurrency)}</td></tr>` : ''}
        <tr class="bold"><td>Ventas Netas</td><td style="text-align:right">${formatMoney(summaryMetrics.ventasNetas, selectedCurrency)}</td></tr>
        <tr><td>Premios Pagados (Caja)</td><td style="text-align:right">-${formatMoney(summaryMetrics.totalPremios, selectedCurrency)}</td></tr>
        <tr><td>Gastos Internos</td><td style="text-align:right">-${formatMoney(summaryMetrics.totalGastos, selectedCurrency)}</td></tr>
      </table>
      ${ventasDetalleLines ? `<div class="sep"></div><div class="bold">VENTAS POR TURNO / VENDEDOR</div><table>${ventasDetalleLines}</table>` : ''}
      <div class="sep"></div>
      <div class="bold">CONTEO DE TRANSACCIONES (${summaryMetrics.totalTxCount} tx)</div>
      <table>${txLines}<tr class="bold"><td>Total Recaudado</td><td style="text-align:right">${formatMoney(summaryMetrics.totalRecaudado, selectedCurrency)}</td></tr></table>
      <div class="sep"></div>
      <div class="bold">CAJA INTERNA (EFECTIVO FÍSICO)</div>
      <table>
        <tr><td>(+) Fondo Inicial</td><td style="text-align:right">${formatMoney(summaryMetrics.fondoInicial, selectedCurrency)}</td></tr>
        <tr><td>(+) Ingresos Efectivo</td><td style="text-align:right">${formatMoney(summaryMetrics.txEfectivoMonto, selectedCurrency)}</td></tr>
        <tr><td>(+) Reposiciones Caja</td><td style="text-align:right">${formatMoney(summaryMetrics.cajaIngresos, selectedCurrency)}</td></tr>
        <tr><td>(-) Premios Efectivo</td><td style="text-align:right">-${formatMoney(summaryMetrics.premiosEfectivo, selectedCurrency)}</td></tr>
        <tr><td>(-) Gastos Efectivo</td><td style="text-align:right">-${formatMoney(summaryMetrics.gastosEfectivo, selectedCurrency)}</td></tr>
        <tr><td>(-) Retiros Caja</td><td style="text-align:right">-${formatMoney(summaryMetrics.cajaRetiros, selectedCurrency)}</td></tr>
        <tr class="bold"><td>(=) Caja Esperada</td><td style="text-align:right">${formatMoney(summaryMetrics.cajaEsperada, selectedCurrency)}</td></tr>
      </table>
      <div class="sep"></div>
      <div class="bold">CONTADOR DE BILLETES (${summaryMetrics.billCount} billetes)</div>
      <table>${billLines || '<tr><td colspan="2">Sin billetes registrados</td></tr>'}${sencilloLine}
        <tr class="bold"><td>Total Contado</td><td style="text-align:right">${formatMoney(summaryMetrics.efectivoContado, selectedCurrency)}</td></tr>
        <tr class="bold"><td>Diferencia Caja</td><td style="text-align:right">${summaryMetrics.diferenciaCaja >= 0 ? '+' : ''}${formatMoney(summaryMetrics.diferenciaCaja, selectedCurrency)}</td></tr>
      </table>
      <div class="sep"></div>
      <div style="text-align:center;font-size:10px">Uso interno exclusivo de taquilla • Multibanca Express</div>
      <script>window.onload=function(){window.print();}</script>
    </body></html>`;

    const win = window.open('', '_blank', 'width=380,height=650');
    if (win) {
      win.document.write(html);
      win.document.close();
    }
  };

  // Helper para badges de cuadre
  const renderDiffBadge = (diff: number, currency: string) => {
    if (Math.abs(diff) <= 0.01) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
          <CheckCircle2 className="w-3 h-3" />
          CUADRADO
        </span>
      );
    }
    if (diff > 0.01) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30 font-mono">
          SOBRANTE +{formatMoney(diff, currency)}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30 font-mono">
        FALTANTE -{formatMoney(Math.abs(diff), currency)}
      </span>
    );
  };

  const toggleAgencyInScope = (agId: string) => {
    setSelectedAgencyIds((prev) => {
      if (prev.includes(agId)) {
        return prev.length > 1 ? prev.filter((id) => id !== agId) : prev;
      }
      return [...prev, agId];
    });
  };

  const selectAllAgencies = () => {
    setSelectedAgencyIds(availableAgencies.map((a) => String(a.id)));
  };

  const selectSingleAgency = (agId: string) => {
    setSelectedAgencyIds([agId]);
    setTargetAgencyId(agId);
    switchActiveAgency(agId);
  };

  const activeBillCalc = useMemo(
    () => calcBillsTotal(billCounts, denomsForCurrency),
    [billCounts, denomsForCurrency]
  );

  return (
    <div className="space-y-6 animate-fadeIn pb-8">
      {/* 1. CABECERA PRINCIPAL */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-200/80 dark:border-indigo-500/30 flex items-center justify-center shrink-0">
            <Calculator className="w-5 h-5" strokeWidth={1.75} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-zinc-50">
                Cuadre Diario y Caja Interna
              </h2>
              {!isConsolidatedMode && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    isTargetClosed
                      ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-500/30'
                      : 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30'
                  }`}
                >
                  {isTargetClosed ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  {isTargetClosed ? 'JORNADA CERRADA' : 'JORNADA ABIERTA'}
                </span>
              )}
              {isConsolidatedMode && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30">
                  <Layers className="w-3 h-3" />
                  CONSOLIDADO ({scopedAgencies.length} TAQUILLAS)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Uso interno exclusivo de taquilla (no afecta el cierre semanal del CMS) &bull; {actorName}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-1.5">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="bg-transparent text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-50 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={loadDayData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 border border-slate-200/80 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-zinc-200 shadow-xs cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-indigo-600' : 'text-slate-400'}`} />
            <span>Actualizar</span>
          </button>

          <button
            type="button"
            onClick={handlePrintCuadre}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir Cuadre</span>
          </button>
        </div>
      </div>

      {/* 1.5 SELECTOR MULTI-TAQUILLA (Juntas o Por Separado) */}
      {availableAgencies.length > 1 && (
        <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-zinc-200">
            <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>Alcance de Supervisión:</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={selectAllAgencies}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                selectedAgencyIds.length === availableAgencies.length
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                  : 'bg-slate-50 dark:bg-zinc-950 text-slate-600 dark:text-zinc-300 border-slate-200/80 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-zinc-800'
              }`}
            >
              Todas Juntas ({availableAgencies.length})
            </button>
            {availableAgencies.map((ag) => {
              const idStr = String(ag.id);
              const isSelected = selectedAgencyIds.includes(idStr);
              const isOnlyThis = selectedAgencyIds.length === 1 && isSelected;
              return (
                <div key={idStr} className="inline-flex items-center rounded-lg overflow-hidden border border-slate-200/80 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => selectSingleAgency(idStr)}
                    title={`Ver solo ${ag.nombre_agencia}`}
                    className={`px-2.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                      isOnlyThis
                        ? 'bg-indigo-600 text-white'
                        : isSelected
                        ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                        : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-400 hover:bg-slate-50'
                    }`}
                  >
                    {ag.nombre_agencia}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleAgencyInScope(idStr)}
                    title={isSelected ? `Quitar ${ag.nombre_agencia} de la vista combinada` : `Sumar ${ag.nombre_agencia} a la vista combinada`}
                    className={`px-1.5 py-1.5 text-[10px] font-bold border-l border-slate-200/80 dark:border-white/10 cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-100 dark:bg-indigo-500/25 text-indigo-700 dark:text-indigo-200'
                        : 'bg-slate-50 dark:bg-zinc-950 text-slate-400 hover:text-indigo-600'
                    }`}
                  >
                    {isSelected ? '✓' : '+'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* FEEDBACK */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50/80 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
              : 'bg-rose-50/80 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-400'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs font-bold px-2 cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {/* 2. SELECTOR DE MONEDA DINÁMICO */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {scopedCurrencies.map((curr) => {
          const isActive = curr === selectedCurrency;
          return (
            <button
              key={curr}
              type="button"
              onClick={() => setSelectedCurrency(curr)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                  : 'bg-white dark:bg-zinc-900/70 border-slate-200/80 dark:border-white/10 text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800'
              }`}
            >
              <Coins className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-slate-400'}`} />
              <span className="font-mono">{curr}</span>
            </button>
          );
        })}
      </div>

      {/* 3. KPIs DE CUADRE EN TIEMPO REAL */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Ventas */}
        <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            <span>Ventas del Día ({selectedCurrency})</span>
            <Receipt className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50 mt-2">
            {formatMoney(summaryMetrics.ventasNetas, selectedCurrency)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1.5 flex flex-wrap items-center justify-between gap-1">
            <span>{filteredVentas.length} cargas &bull; {summaryMetrics.totalTickets} tkt</span>
            {(summaryMetrics.totalComisionVentas > 0 || summaryMetrics.totalPremiosVentas > 0) ? (
              <span className="font-mono text-[10px]">
                Com: {formatMoney(summaryMetrics.totalComisionVentas, selectedCurrency)} &bull; Prem: {formatMoney(summaryMetrics.totalPremiosVentas, selectedCurrency)}
              </span>
            ) : summaryMetrics.totalAnulaciones > 0 ? (
              <span className="font-mono text-rose-500">Anul: -{formatMoney(summaryMetrics.totalAnulaciones, selectedCurrency)}</span>
            ) : null}
          </div>
        </div>

        {/* KPI 2: Transacciones Contadas */}
        <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            <span>Recaudado ({summaryMetrics.totalTxCount} tx)</span>
            <CreditCard className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50 mt-2">
            {formatMoney(summaryMetrics.totalRecaudado, selectedCurrency)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 font-mono">
            <span>Efec: {summaryMetrics.txByType.EFECTIVO?.count || 0}</span>
            <span>&bull;</span>
            <span>PM: {summaryMetrics.txByType.PAGO_MOVIL?.count || 0}</span>
            <span>&bull;</span>
            <span>Otros: {Math.max(0, summaryMetrics.totalTxCount - (summaryMetrics.txByType.EFECTIVO?.count || 0) - (summaryMetrics.txByType.PAGO_MOVIL?.count || 0))}</span>
          </div>
        </div>

        {/* KPI 3: Premios y Gastos */}
        <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            <span>Premios y Gastos</span>
            <Trophy className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-rose-600 dark:text-rose-400 mt-2">
            -{formatMoney(summaryMetrics.totalPremios + summaryMetrics.totalGastos, selectedCurrency)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1.5 flex items-center justify-between font-mono">
            <span>Prem: {formatMoney(summaryMetrics.totalPremios, selectedCurrency)}</span>
            <span>Gast: {formatMoney(summaryMetrics.totalGastos, selectedCurrency)}</span>
          </div>
        </div>

        {/* KPI 4: Caja Interna + Billetes */}
        <div className="bg-slate-950 text-white border border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Caja Interna (Físico)</span>
            <Banknote className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-white mt-2">
            {formatMoney(summaryMetrics.cajaEsperada, selectedCurrency)}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] text-slate-400 font-mono">
              Billetes: {formatMoney(summaryMetrics.efectivoContado, selectedCurrency)}
            </span>
            {renderDiffBadge(summaryMetrics.diferenciaCaja, selectedCurrency)}
          </div>
        </div>
      </div>

      {/* 3.5 TABLA COMPARATIVA POR TAQUILLA (Solo en modo Consolidado / Juntas) */}
      {isConsolidatedMode && (
        <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
          <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Desglose Comparativo por Taquilla ({selectedCurrency})</span>
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-zinc-400">
              Haz clic en una taquilla para cuadrar o cerrar su caja individual
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-zinc-950/60 border-b border-slate-200/80 dark:border-white/10 text-[11px] uppercase font-semibold tracking-wider text-slate-500 dark:text-zinc-400">
                  <th className="py-3 px-4">Taquilla</th>
                  <th className="py-3 px-3 text-center">Jornada</th>
                  <th className="py-3 px-3 text-right">Ventas Netas</th>
                  <th className="py-3 px-3 text-right">Efectivo (tx)</th>
                  <th className="py-3 px-3 text-right">Pago Móvil (tx)</th>
                  <th className="py-3 px-3 text-right">Premios / Gastos</th>
                  <th className="py-3 px-3 text-right">Caja Esperada</th>
                  <th className="py-3 px-3 text-right">Billetes</th>
                  <th className="py-3 px-3 text-center">Arqueo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {perAgencyMetrics.map((m) => (
                  <tr key={String(m.agenciaId)} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03]">
                    <td className="py-3 px-4 font-semibold text-indigo-600 dark:text-indigo-400">
                      <button
                        type="button"
                        onClick={() => selectSingleAgency(String(m.agenciaId))}
                        className="hover:underline cursor-pointer text-left"
                      >
                        {m.agencia}
                      </button>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          m.estado === 'CERRADA'
                            ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-500/30'
                            : 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30'
                        }`}
                      >
                        {m.estado}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold">
                      {formatMoney(m.ventasNetas, selectedCurrency)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatMoney(m.txByType.EFECTIVO?.monto || 0, selectedCurrency)}{' '}
                      <span className="text-slate-400">({m.txByType.EFECTIVO?.count || 0})</span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatMoney(m.txByType.PAGO_MOVIL?.monto || 0, selectedCurrency)}{' '}
                      <span className="text-slate-400">({m.txByType.PAGO_MOVIL?.count || 0})</span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                      -{formatMoney(m.totalPremios + m.totalGastos, selectedCurrency)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold">
                      {formatMoney(m.cajaEsperada, selectedCurrency)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatMoney(m.efectivoContado, selectedCurrency)}
                    </td>
                    <td className="py-3 px-3 text-center">
                      {renderDiffBadge(m.diferenciaCaja, selectedCurrency)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50/90 dark:bg-zinc-950/80 border-t border-slate-200 dark:border-white/10 font-bold">
                  <td className="py-3 px-4">TOTAL CONSOLIDADO</td>
                  <td className="py-3 px-3 text-center font-mono text-[11px]">
                    {perAgencyMetrics.filter((x) => x.estado === 'CERRADA').length}/{perAgencyMetrics.length}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {formatMoney(summaryMetrics.ventasNetas, selectedCurrency)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {formatMoney(summaryMetrics.txByType.EFECTIVO?.monto || 0, selectedCurrency)}{' '}
                    <span className="text-slate-400">({summaryMetrics.txByType.EFECTIVO?.count || 0})</span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {formatMoney(summaryMetrics.txByType.PAGO_MOVIL?.monto || 0, selectedCurrency)}{' '}
                    <span className="text-slate-400">({summaryMetrics.txByType.PAGO_MOVIL?.count || 0})</span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                    -{formatMoney(summaryMetrics.totalPremios + summaryMetrics.totalGastos, selectedCurrency)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {formatMoney(summaryMetrics.cajaEsperada, selectedCurrency)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {formatMoney(summaryMetrics.efectivoContado, selectedCurrency)}
                  </td>
                  <td className="py-3 px-3 text-center">
                    {renderDiffBadge(summaryMetrics.diferenciaCaja, selectedCurrency)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* 4. NAVEGACIÓN DE SUB-PESTAÑAS */}
      <div className="p-1.5 rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-zinc-900/70 shadow-xs flex flex-wrap items-center gap-1.5">
        {[
          { id: 'ventas', label: `1. Ventas Diarias (${filteredVentas.length})` },
          { id: 'transacciones', label: `2. Conteo Transacciones (${summaryMetrics.totalTxCount})` },
          { id: 'gastos_premios', label: `3. Gastos y Premios (${filteredGastosPremios.length})` },
          { id: 'caja_billetes', label: '4. Caja Interna, Billetes y Cierre' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id as any)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              subTab === tab.id
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50 hover:bg-slate-100/70 dark:hover:bg-white/5'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ===================================================================== */}
      {/* SUBTAB 1: CARGA DE VENTAS DIARIAS                                     */}
      {/* ===================================================================== */}
      {subTab === 'ventas' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddVenta}
            className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs space-y-4"
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                <Plus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Cargar Venta Diaria ({selectedCurrency})</span>
              </h3>
              {isConsolidatedMode && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500 dark:text-zinc-400 font-medium">Taquilla destino:</span>
                  <select
                    value={targetAgencyId}
                    onChange={(e) => setTargetAgencyId(e.target.value)}
                    className="bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-900 dark:text-zinc-50"
                  >
                    {scopedAgencies.map((ag) => (
                      <option key={String(ag.id)} value={String(ag.id)}>
                        {ag.nombre_agencia}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">Sistema *</label>
                <select
                  value={ventaSistema}
                  onChange={(e) => {
                    setVentaSistema(e.target.value);
                    setVentaComisionManual(false);
                  }}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-zinc-50"
                >
                  {targetSystems.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Venta ({selectedCurrency}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="0.00"
                  value={ventaMonto}
                  onChange={(e) => {
                    setVentaMonto(e.target.value);
                    if (!e.target.value) setVentaComisionManual(false);
                  }}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-zinc-50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Comisión {activeComPct > 0 ? `(${activeComPct}%)` : `(${selectedCurrency})`}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={ventaComision}
                  onChange={(e) => {
                    setVentaComisionManual(true);
                    setVentaComision(e.target.value);
                  }}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-zinc-50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Premios ({selectedCurrency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={ventaPremios}
                  onChange={(e) => setVentaPremios(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-zinc-50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">Turno *</label>
                <select
                  value={ventaTurno}
                  onChange={(e) => setVentaTurno(e.target.value as 'MAÑANA' | 'TARDE')}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-zinc-50"
                >
                  <option value="MAÑANA">Mañana</option>
                  <option value="TARDE">Tarde</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Nombre del Vendedor
                </label>
                <input
                  type="text"
                  list="cuadre-vendedores-list"
                  placeholder="Ej: María Gómez"
                  value={ventaVendedor}
                  onChange={(e) => setVentaVendedor(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50"
                />
                {vendedorSuggestions.length > 0 && (
                  <datalist id="cuadre-vendedores-list">
                    {vendedorSuggestions.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Anulaciones (opcional)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={ventaAnulaciones}
                  onChange={(e) => setVentaAnulaciones(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-zinc-50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Cant. Tickets (opcional)
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={ventaTickets}
                  onChange={(e) => setVentaTickets(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-zinc-50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Nota (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ej: Cierre parcial, observación..."
                  value={ventaObs}
                  onChange={(e) => setVentaObs(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving || isTargetClosed}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Registrar Venta Diaria</span>
                </button>
              </div>
            </div>
          </form>

          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50">
                  Ventas Cargadas del {fecha} ({displayedVentas.length})
                </h4>
                <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-zinc-800 p-0.5 border border-slate-200/80 dark:border-white/10">
                  {(['TODOS', 'MAÑANA', 'TARDE'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setVentaTurnoFilter(t)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-all cursor-pointer ${
                        ventaTurnoFilter === t
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
                      }`}
                    >
                      {t === 'TODOS' ? 'Todos' : t === 'MAÑANA' ? 'Mañana' : 'Tarde'}
                    </button>
                  ))}
                </div>
              </div>
              <span className="font-mono text-xs font-bold text-slate-900 dark:text-zinc-50">
                Neto: {formatMoney(displayedVentasNeto, selectedCurrency)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-zinc-950/60 border-b border-slate-200/80 dark:border-white/10 text-[11px] uppercase font-semibold tracking-wider text-slate-500 dark:text-zinc-400">
                    {isConsolidatedMode && <th className="py-3 px-3">Taquilla</th>}
                    <th className="py-3 px-3">Sistema</th>
                    <th className="py-3 px-2.5 text-right">Venta</th>
                    <th className="py-3 px-2.5 text-right">Comisión</th>
                    <th className="py-3 px-2.5 text-right">Premios</th>
                    <th className="py-3 px-2.5 text-right">Anul.</th>
                    <th className="py-3 px-2.5 text-right">Neto</th>
                    <th className="py-3 px-2.5 text-center">Turno</th>
                    <th className="py-3 px-2.5">Vendedor</th>
                    <th className="py-3 px-2 text-center">Tkt</th>
                    <th className="py-3 px-3">Nota</th>
                    <th className="py-3 px-2.5 text-center">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {displayedVentas.length === 0 ? (
                    <tr>
                      <td colSpan={isConsolidatedMode ? 12 : 11} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                        Sin ventas diarias cargadas para {selectedCurrency} en esta fecha{ventaTurnoFilter !== 'TODOS' ? ` (Turno ${ventaTurnoFilter === 'MAÑANA' ? 'Mañana' : 'Tarde'})` : ''}.
                      </td>
                    </tr>
                  ) : (
                    displayedVentas.map((v) => {
                      const isTarde = String(v.turno || 'MAÑANA').trim().toUpperCase() === 'TARDE';
                      const vVenta = Number(v.monto_venta) || 0;
                      const vCom = Number(v.monto_comision) || 0;
                      const vPrem = Number(v.monto_premios) || 0;
                      const vAnul = Number(v.monto_anulaciones) || 0;
                      const vNeto = Math.round((vVenta - vAnul - vCom - vPrem) * 100) / 100;
                      return (
                        <tr key={v.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03]">
                          {isConsolidatedMode && <td className="py-3 px-3 font-semibold">{v.agencia}</td>}
                          <td className="py-3 px-3 font-semibold text-slate-900 dark:text-zinc-50">{v.sistema}</td>
                          <td className="py-3 px-2.5 text-right font-mono tabular-nums">
                            {formatMoney(vVenta, selectedCurrency)}
                          </td>
                          <td className="py-3 px-2.5 text-right font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                            {vCom > 0 ? formatMoney(vCom, selectedCurrency) : '—'}
                          </td>
                          <td className="py-3 px-2.5 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                            {vPrem > 0 ? `-${formatMoney(vPrem, selectedCurrency)}` : '—'}
                          </td>
                          <td className="py-3 px-2.5 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                            {vAnul > 0 ? `-${formatMoney(vAnul, selectedCurrency)}` : '—'}
                          </td>
                          <td className="py-3 px-2.5 text-right font-mono tabular-nums font-bold">
                            {formatMoney(vNeto, selectedCurrency)}
                          </td>
                          <td className="py-3 px-2.5 text-center">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                isTarde
                                  ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30'
                                  : 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                              }`}
                            >
                              {isTarde ? 'Tarde' : 'Mañana'}
                            </span>
                          </td>
                          <td className="py-3 px-2.5 font-medium text-slate-700 dark:text-zinc-200">
                            {v.nombre_vendedor || '—'}
                          </td>
                          <td className="py-3 px-2 text-center font-mono">{v.cantidad_tickets || 0}</td>
                          <td className="py-3 px-3 text-slate-500 dark:text-zinc-400">{v.observacion || '—'}</td>
                          <td className="py-3 px-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteVenta(v)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                              title="Eliminar"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
      )}

      {/* ===================================================================== */}
      {/* SUBTAB 2: CONTEO DE TRANSACCIONES POR TIPO (EFECTIVO, PAGO MÓVIL...)  */}
      {/* ===================================================================== */}
      {subTab === 'transacciones' && (
        <div className="space-y-6">
          {/* Tarjetas de conteo en vivo por tipo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {activeTxTypes.map((typeKey) => {
              const meta = TX_TYPE_META[typeKey] || { label: typeKey, short: typeKey };
              const stats = summaryMetrics.txByType[typeKey] || { count: 0, monto: 0 };
              const isSelectedType = txTipo === typeKey;
              return (
                <div
                  key={typeKey}
                  className={`bg-white dark:bg-zinc-900/70 border rounded-2xl p-4 shadow-xs flex flex-col justify-between transition-all ${
                    isSelectedType
                      ? 'border-indigo-500 ring-2 ring-indigo-600/15'
                      : 'border-slate-200/80 dark:border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                        {meta.isCash ? <Banknote className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-zinc-50">{meta.label}</div>
                        <div className="text-[11px] font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                          {stats.count} {stats.count === 1 ? 'transacción' : 'transacciones'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTxTipo(typeKey)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 cursor-pointer"
                    >
                      + Sumar
                    </button>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-white/5 flex items-baseline justify-between">
                    <span className="text-[11px] text-slate-500 dark:text-zinc-400">Total {selectedCurrency}</span>
                    <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                      {formatMoney(stats.monto, selectedCurrency)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Formulario rápido de transacción */}
          <form
            onSubmit={handleAddTx}
            className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs space-y-4"
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                <Plus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Registrar Transacción / Conteo ({selectedCurrency})</span>
              </h3>
              {isConsolidatedMode && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500 dark:text-zinc-400 font-medium">Taquilla destino:</span>
                  <select
                    value={targetAgencyId}
                    onChange={(e) => setTargetAgencyId(e.target.value)}
                    className="bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-900 dark:text-zinc-50"
                  >
                    {scopedAgencies.map((ag) => (
                      <option key={String(ag.id)} value={String(ag.id)}>
                        {ag.nombre_agencia}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">Tipo *</label>
                <select
                  value={txTipo}
                  onChange={(e) => setTxTipo(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-zinc-50"
                >
                  {activeTxTypes.map((t) => (
                    <option key={t} value={t}>
                      {TX_TYPE_META[t]?.label || t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">Cant. Tx *</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={txCantidad}
                  onChange={(e) => setTxCantidad(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-zinc-50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Monto ({selectedCurrency}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="0.00"
                  value={txMonto}
                  onChange={(e) => setTxMonto(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-zinc-50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Referencia (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ej: 482910"
                  value={txReferencia}
                  onChange={(e) => setTxReferencia(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-zinc-50"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">Nota</label>
                <input
                  type="text"
                  placeholder="Ej: Pago cliente / lote"
                  value={txNota}
                  onChange={(e) => setTxNota(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving || isTargetClosed}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Registrar Transacción</span>
              </button>
            </div>
          </form>

          {/* Tabla de transacciones */}
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50">
                Detalle de Transacciones ({summaryMetrics.totalTxCount} tx en {filteredTx.length} registros)
              </h4>
              <span className="font-mono text-xs font-bold text-slate-900 dark:text-zinc-50">
                Total: {formatMoney(summaryMetrics.totalRecaudado, selectedCurrency)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-zinc-950/60 border-b border-slate-200/80 dark:border-white/10 text-[11px] uppercase font-semibold tracking-wider text-slate-500 dark:text-zinc-400">
                    <th className="py-3 px-3">Hora</th>
                    {isConsolidatedMode && <th className="py-3 px-4">Taquilla</th>}
                    <th className="py-3 px-4">Tipo</th>
                    <th className="py-3 px-3 text-center">Cant. Tx</th>
                    <th className="py-3 px-4 text-right">Monto</th>
                    <th className="py-3 px-4">Referencia / Nota</th>
                    <th className="py-3 px-3 text-center">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {filteredTx.length === 0 ? (
                    <tr>
                      <td colSpan={isConsolidatedMode ? 7 : 6} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                        Sin transacciones contadas para {selectedCurrency} en esta fecha.
                      </td>
                    </tr>
                  ) : (
                    filteredTx.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03]">
                        <td className="py-3 px-3 font-mono text-slate-500">
                          {t.created_at ? new Date(t.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                        </td>
                        {isConsolidatedMode && <td className="py-3 px-4 font-semibold">{t.agencia}</td>}
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-zinc-50">
                          {TX_TYPE_META[t.tipo_transaccion]?.label || t.tipo_transaccion}
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-bold text-indigo-600 dark:text-indigo-400">
                          {t.cantidad}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                          {formatMoney(Number(t.monto), selectedCurrency)}
                        </td>
                        <td className="py-3 px-4 text-slate-500 dark:text-zinc-400">
                          {[t.referencia, t.nota].filter(Boolean).join(' • ') || '—'}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteTx(t)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                            title="Eliminar"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUBTAB 3: GASTOS INTERNOS Y PAGOS DE PREMIOS                          */}
      {/* ===================================================================== */}
      {subTab === 'gastos_premios' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddGastoPremio}
            className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs space-y-4"
          >
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setGpCategoria('PREMIO')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    gpCategoria === 'PREMIO'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  Pago de Premio
                </button>
                <button
                  type="button"
                  onClick={() => setGpCategoria('GASTO')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    gpCategoria === 'GASTO'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  Gasto Interno del Local
                </button>
              </div>
              {isConsolidatedMode && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-500 dark:text-zinc-400 font-medium">Taquilla destino:</span>
                  <select
                    value={targetAgencyId}
                    onChange={(e) => setTargetAgencyId(e.target.value)}
                    className="bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-900 dark:text-zinc-50"
                  >
                    {scopedAgencies.map((ag) => (
                      <option key={String(ag.id)} value={String(ag.id)}>
                        {ag.nombre_agencia}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {gpCategoria === 'GASTO' && (
              <div className="flex flex-wrap gap-1.5">
                {QUICK_EXPENSE_CONCEPTS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setGpConcepto(c)}
                    className="px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 text-slate-600 dark:text-zinc-300 cursor-pointer"
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Canal de Salida *
                </label>
                <select
                  value={gpCanal}
                  onChange={(e) => setGpCanal(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-zinc-50"
                >
                  <option value="EFECTIVO">Efectivo (Descuenta Caja Interna)</option>
                  <option value="PAGO_MOVIL">Pago Móvil</option>
                  <option value="TRANSFERENCIA">Transferencia</option>
                  <option value="ZELLE">Zelle</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Monto ({selectedCurrency}) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="0.00"
                  value={gpMonto}
                  onChange={(e) => setGpMonto(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-zinc-50"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  {gpCategoria === 'PREMIO' ? 'Concepto / N° Ticket Premiado *' : 'Concepto del Gasto *'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={gpCategoria === 'PREMIO' ? 'Ej: Ticket #89210' : 'Ej: Rollos térmicos / Café'}
                  value={gpConcepto}
                  onChange={(e) => setGpConcepto(e.target.value)}
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50"
                />
              </div>
              {gpCategoria === 'PREMIO' ? (
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">Sistema</label>
                  <select
                    value={gpSistema}
                    onChange={(e) => setGpSistema(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-zinc-50"
                  >
                    {targetSystems.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400 mb-1">Referencia</label>
                  <input
                    type="text"
                    placeholder="Opcional"
                    value={gpReferencia}
                    onChange={(e) => setGpReferencia(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-slate-900 dark:text-zinc-50"
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving || isTargetClosed}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{gpCategoria === 'PREMIO' ? 'Registrar Pago de Premio' : 'Registrar Gasto Interno'}</span>
              </button>
            </div>
          </form>

          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50">
                Premios y Gastos Internos del {fecha} ({filteredGastosPremios.length})
              </h4>
              <div className="flex items-center gap-3 text-xs font-mono">
                <span>Premios: <strong>{formatMoney(summaryMetrics.totalPremios, selectedCurrency)}</strong></span>
                <span>Gastos: <strong>{formatMoney(summaryMetrics.totalGastos, selectedCurrency)}</strong></span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-zinc-950/60 border-b border-slate-200/80 dark:border-white/10 text-[11px] uppercase font-semibold tracking-wider text-slate-500 dark:text-zinc-400">
                    <th className="py-3 px-3">Tipo</th>
                    {isConsolidatedMode && <th className="py-3 px-4">Taquilla</th>}
                    <th className="py-3 px-4">Concepto</th>
                    <th className="py-3 px-3">Canal</th>
                    <th className="py-3 px-4 text-right">Monto</th>
                    <th className="py-3 px-3 text-center">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {filteredGastosPremios.length === 0 ? (
                    <tr>
                      <td colSpan={isConsolidatedMode ? 6 : 5} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                        Sin premios ni gastos internos registrados para {selectedCurrency}.
                      </td>
                    </tr>
                  ) : (
                    filteredGastosPremios.map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03]">
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              m.categoria === 'PREMIO'
                                ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                                : 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30'
                            }`}
                          >
                            {m.categoria === 'PREMIO' ? 'PREMIO' : 'GASTO'}
                          </span>
                        </td>
                        {isConsolidatedMode && <td className="py-3 px-4 font-semibold">{m.agencia}</td>}
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-zinc-50">
                          {m.concepto} {m.sistema ? <span className="text-slate-400 font-mono text-[10px]">({m.sistema})</span> : null}
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px]">
                          {TX_TYPE_META[m.canal]?.label || m.canal}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-rose-600 dark:text-rose-400">
                          -{formatMoney(Number(m.monto), selectedCurrency)}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => handleDeleteMov(m)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                            title="Eliminar"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUBTAB 4: CAJA INTERNA, CONTADOR DE BILLETES Y CIERRE DE JORNADA      */}
      {/* ===================================================================== */}
      {subTab === 'caja_billetes' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* IZQUIERDA (7 cols): CONTADOR DE BILLETES POR DENOMINACIÓN */}
            <div className="lg:col-span-7 bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-slate-200/80 dark:border-white/10">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                    <Banknote className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <span>
                      {isConsolidatedMode
                        ? `Contador de Billetes Consolidado (${selectedCurrency})`
                        : `Contador de Billetes — ${targetAgency?.nombre_agencia} (${selectedCurrency})`}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                    {isConsolidatedMode
                      ? 'Suma automática de billetes contados en las taquillas seleccionadas. Selecciona una taquilla individual arriba para editar su conteo.'
                      : 'Cuenta la cantidad de billetes por denominación (ej. 2 × 100 = 200.00) para cuadrar la caja física.'}
                  </p>
                </div>

                {!isConsolidatedMode && !isTargetClosed && (
                  <button
                    type="button"
                    onClick={() => {
                      const cleared: Record<string, number> = { sencillo: 0 };
                      denomsForCurrency.forEach((d) => {
                        cleared[String(d)] = 0;
                      });
                      setBillCounts(cleared);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-200 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Limpiar</span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-100 dark:divide-white/5">
                {denomsForCurrency.map((denom) => {
                  const key = String(denom);
                  const qty = isConsolidatedMode
                    ? Number(summaryMetrics.consolidatedBills[key] || 0)
                    : Number(billCounts[key] || 0);
                  const subtotal = Math.round(qty * denom * 100) / 100;

                  return (
                    <div key={key} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="w-28 sm:w-36 font-mono font-bold text-xs sm:text-sm text-slate-900 dark:text-zinc-50">
                        {formatMoney(denom, selectedCurrency)}
                      </div>

                      {isConsolidatedMode ? (
                        <div className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                          {qty} {qty === 1 ? 'billete' : 'billetes'}
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isTargetClosed || qty <= 0}
                            onClick={() =>
                              setBillCounts((prev) => ({
                                ...prev,
                                [key]: Math.max(0, Number(prev[key] || 0) - 1),
                              }))
                            }
                            className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 flex items-center justify-center text-slate-700 dark:text-zinc-200 cursor-pointer disabled:opacity-40"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            min="0"
                            disabled={isTargetClosed}
                            value={qty === 0 ? '' : qty}
                            placeholder="0"
                            onChange={(e) => {
                              const parsed = Math.max(0, parseInt(e.target.value, 10) || 0);
                              setBillCounts((prev) => ({ ...prev, [key]: parsed }));
                            }}
                            className="w-16 text-center bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-lg py-1.5 text-xs font-mono font-bold text-slate-900 dark:text-zinc-50"
                          />
                          <button
                            type="button"
                            disabled={isTargetClosed}
                            onClick={() =>
                              setBillCounts((prev) => ({
                                ...prev,
                                [key]: Number(prev[key] || 0) + 1,
                              }))
                            }
                            className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 flex items-center justify-center text-indigo-600 dark:text-indigo-300 cursor-pointer disabled:opacity-40"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      <div className="w-28 sm:w-36 text-right font-mono tabular-nums font-bold text-xs sm:text-sm text-slate-900 dark:text-zinc-50">
                        {formatMoney(subtotal, selectedCurrency)}
                      </div>
                    </div>
                  );
                })}

                {/* Sencillo / Monedas */}
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <div className="w-28 sm:w-36 text-xs font-semibold text-slate-600 dark:text-zinc-300">
                    Sencillo / Monedas
                  </div>
                  {isConsolidatedMode ? (
                    <div className="font-mono text-xs text-slate-400">Suma</div>
                  ) : (
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={isTargetClosed}
                      placeholder="0.00"
                      value={billCounts.sencillo ? billCounts.sencillo : ''}
                      onChange={(e) => {
                        const val = Math.max(0, parseFloat(e.target.value) || 0);
                        setBillCounts((prev) => ({ ...prev, sencillo: val }));
                      }}
                      className="w-32 text-center bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-lg py-1.5 text-xs font-mono font-bold text-slate-900 dark:text-zinc-50"
                    />
                  )}
                  <div className="w-28 sm:w-36 text-right font-mono tabular-nums font-bold text-xs sm:text-sm text-slate-900 dark:text-zinc-50">
                    {formatMoney(
                      isConsolidatedMode ? Number(summaryMetrics.consolidatedBills.sencillo || 0) : Number(billCounts.sencillo || 0),
                      selectedCurrency
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                    Total Físico Contado ({isConsolidatedMode ? summaryMetrics.billCount : activeBillCalc.billCount} billetes)
                  </div>
                  <div className="text-xl font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                    {formatMoney(isConsolidatedMode ? summaryMetrics.efectivoContado : activeBillCalc.total, selectedCurrency)}
                  </div>
                </div>

                {!isConsolidatedMode && !isTargetClosed && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveArqueo}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Guardar Conteo</span>
                  </button>
                )}
              </div>
            </div>

            {/* DERECHA (5 cols): CASCADA DE CAJA INTERNA Y CIERRE */}
            <div className="lg:col-span-5 space-y-5">
              <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs space-y-4">
                <div className="pb-3 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50">
                    Arqueo de Caja Interna ({selectedCurrency})
                  </h3>
                  {renderDiffBadge(summaryMetrics.diferenciaCaja, selectedCurrency)}
                </div>

                {/* Fondo inicial editable en modo individual */}
                {!isConsolidatedMode && (
                  <div className="flex items-center justify-between gap-3 bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-white/10 rounded-xl p-3">
                    <label className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                      Fondo Inicial ({selectedCurrency})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={isTargetClosed}
                      value={fondoInput}
                      onChange={(e) => setFondoInput(e.target.value)}
                      className="w-32 text-right bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-white/10 rounded-lg px-2.5 py-1 text-xs font-mono font-bold text-slate-900 dark:text-zinc-50"
                    />
                  </div>
                )}

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-zinc-400">(+) Fondo Inicial de Caja</span>
                    <span className="font-mono tabular-nums font-medium">{formatMoney(summaryMetrics.fondoInicial, selectedCurrency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-zinc-400">
                      (+) Transacciones Efectivo ({summaryMetrics.txByType.EFECTIVO?.count || 0} tx)
                    </span>
                    <span className="font-mono tabular-nums font-medium">{formatMoney(summaryMetrics.txEfectivoMonto, selectedCurrency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-zinc-400">(+) Ingresos / Reposiciones Caja</span>
                    <span className="font-mono tabular-nums font-medium text-emerald-600 dark:text-emerald-400">
                      +{formatMoney(summaryMetrics.cajaIngresos, selectedCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-zinc-400">(-) Premios Pagados en Efectivo</span>
                    <span className="font-mono tabular-nums font-medium text-rose-600 dark:text-rose-400">
                      -{formatMoney(summaryMetrics.premiosEfectivo, selectedCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-zinc-400">(-) Gastos Pagados en Efectivo</span>
                    <span className="font-mono tabular-nums font-medium text-rose-600 dark:text-rose-400">
                      -{formatMoney(summaryMetrics.gastosEfectivo, selectedCurrency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-zinc-400">(-) Retiros de Caja Interna</span>
                    <span className="font-mono tabular-nums font-medium text-rose-600 dark:text-rose-400">
                      -{formatMoney(summaryMetrics.cajaRetiros, selectedCurrency)}
                    </span>
                  </div>
                  <div className="pt-2.5 border-t border-dashed border-slate-200 dark:border-white/10 flex justify-between font-bold text-slate-900 dark:text-zinc-50">
                    <span>(=) Efectivo Esperado en Caja</span>
                    <span className="font-mono tabular-nums">{formatMoney(summaryMetrics.cajaEsperada, selectedCurrency)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-indigo-600 dark:text-indigo-400">
                    <span>Total Contado en Billetes</span>
                    <span className="font-mono tabular-nums">{formatMoney(summaryMetrics.efectivoContado, selectedCurrency)}</span>
                  </div>
                </div>

                {/* Cuadre de Ventas vs Recaudado */}
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-zinc-100">Cuadre Ventas vs Recaudación</div>
                    <div className="text-[10px] text-slate-500 dark:text-zinc-400">
                      Recaudado − (Ventas − Premios − Gastos)
                    </div>
                  </div>
                  {renderDiffBadge(summaryMetrics.balanceVentas, selectedCurrency)}
                </div>

                {!isConsolidatedMode && (
                  <div className="space-y-3 pt-2 border-t border-slate-200/80 dark:border-white/10">
                    <textarea
                      rows={2}
                      disabled={isTargetClosed}
                      placeholder="Observaciones del cierre diario (opcional)..."
                      value={observacionesCierre}
                      onChange={(e) => setObservacionesCierre(e.target.value)}
                      className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50"
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleToggleCloseJornada}
                      className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50 ${
                        isTargetClosed
                          ? 'bg-slate-800 hover:bg-slate-700 text-white'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      }`}
                    >
                      {isTargetClosed ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                      <span>{isTargetClosed ? 'Reabrir Jornada del Día' : `Cerrar Jornada (${targetAgency?.nombre_agencia})`}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Movimientos de Caja Interna (Ingresos / Retiros) */}
              <form
                onSubmit={handleAddCajaMov}
                className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50">
                    Movimientos de Caja Interna
                  </h4>
                  {isConsolidatedMode && (
                    <select
                      value={targetAgencyId}
                      onChange={(e) => setTargetAgencyId(e.target.value)}
                      className="bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-lg px-2 py-1 text-[11px] font-semibold"
                    >
                      {scopedAgencies.map((ag) => (
                        <option key={String(ag.id)} value={String(ag.id)}>
                          {ag.nombre_agencia}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCajaMovTipo('CAJA_INGRESO')}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer ${
                      cajaMovTipo === 'CAJA_INGRESO'
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40'
                        : 'bg-slate-50 dark:bg-zinc-950 text-slate-500 border-slate-200/80 dark:border-white/10'
                    }`}
                  >
                    <ArrowUpCircle className="w-3.5 h-3.5" />
                    <span>Reposición (+)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCajaMovTipo('CAJA_RETIRO')}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border cursor-pointer ${
                      cajaMovTipo === 'CAJA_RETIRO'
                        ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-500/40'
                        : 'bg-slate-50 dark:bg-zinc-950 text-slate-500 border-slate-200/80 dark:border-white/10'
                    }`}
                  >
                    <ArrowDownCircle className="w-3.5 h-3.5" />
                    <span>Retiro (-)</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder={`Monto (${selectedCurrency})`}
                    value={cajaMovMonto}
                    onChange={(e) => setCajaMovMonto(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-zinc-50"
                  />
                  <input
                    type="text"
                    placeholder="Motivo (ej. Sencillo / Bóveda)"
                    value={cajaMovConcepto}
                    onChange={(e) => setCajaMovConcepto(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving || isTargetClosed}
                  className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Asentar Movimiento de Caja
                </button>

                {filteredCajaMovs.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-white/5 space-y-1.5 max-h-40 overflow-y-auto">
                    {filteredCajaMovs.map((m) => (
                      <div key={m.id} className="flex items-center justify-between text-[11px] py-1">
                        <div className="min-w-0 pr-2">
                          <span className="font-semibold text-slate-800 dark:text-zinc-200">{m.concepto}</span>
                          {isConsolidatedMode && <span className="text-slate-400 ml-1">({m.agencia})</span>}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`font-mono font-bold ${
                              m.categoria === 'CAJA_INGRESO'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {m.categoria === 'CAJA_INGRESO' ? '+' : '-'}
                            {formatMoney(Number(m.monto), selectedCurrency)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteMov(m)}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </form>
            </div>
          </div>

          {/* HISTORIAL RECIENTE DE JORNADAS */}
          {recentJornadas.length > 0 && (
            <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
              <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex items-center gap-2">
                <History className="w-4 h-4 text-slate-400" />
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50">
                  Últimas Jornadas Registradas
                </h4>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-zinc-950/60 border-b border-slate-200/80 dark:border-white/10 text-[11px] uppercase font-semibold tracking-wider text-slate-500 dark:text-zinc-400">
                      <th className="py-2.5 px-4">Fecha</th>
                      <th className="py-2.5 px-4">Taquilla</th>
                      <th className="py-2.5 px-3 text-center">Estado</th>
                      <th className="py-2.5 px-4 text-right">Billetes ({selectedCurrency})</th>
                      <th className="py-2.5 px-4">Responsable</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                    {recentJornadas.map((j) => (
                      <tr
                        key={j.id}
                        onClick={() => setFecha(j.fecha)}
                        className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-mono font-semibold text-indigo-600 dark:text-indigo-400">{j.fecha}</td>
                        <td className="py-2.5 px-4 font-semibold">{j.agencia}</td>
                        <td className="py-2.5 px-3 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              j.estado === 'CERRADA'
                                ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-500/30'
                                : 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30'
                            }`}
                          >
                            {j.estado}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                          {formatMoney(Number(j.efectivo_contado_json?.[selectedCurrency] || 0), selectedCurrency)}
                        </td>
                        <td className="py-2.5 px-4 text-slate-500 dark:text-zinc-400">
                          {j.cerrada_por || j.abierta_por || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default DailyCuadreTab;

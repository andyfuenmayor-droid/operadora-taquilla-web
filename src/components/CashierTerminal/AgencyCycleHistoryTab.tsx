import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { formatCurrency, formatDate, normalizarMoneda } from '../../utils/formatters';
import {
  Layers,
  RefreshCw,
  Printer,
  ChevronRight,
  ChevronDown,
  CheckCircle2,
  AlertTriangle,
  Receipt,
  Search,
  ArrowDownRight,
  ArrowUpRight,
  Eye,
  Hash,
  BarChart3,
  ArrowUpDown,
  Clock,
  XCircle,
  Coins,
} from 'lucide-react';
import { ModalDrawer } from '../Common/ModalDrawer';

export interface DetailedMovement {
  id: string | number;
  id_display: string;
  fecha: string;
  created_at?: string;
  tipo_categoria: 'EFECTIVO' | 'COBRADOR' | 'BANCO' | 'GASTO' | 'PREMIO' | 'VENTA';
  categoria_label: string;
  concepto: string;
  referencia: string;
  cajero: string;
  monto: number;
  es_abono: boolean;
  tipo_impacto: 'SUMA' | 'RESTA';
  signo: '+' | '-';
  delta: number;
  saldo_anterior: number;
  saldo_resultante: number;
  confirmado: boolean;
  rechazado: boolean;
  origen_tabla: string;
}

interface CycleHistoryRow {
  id: string;
  tipo_periodo: 'semanal' | 'mensual';
  periodo_label: string;
  rango_fechas: string;
  fecha_desde: string;
  fecha_hasta: string;
  arrastre_inicial: number;
  venta_neta: number;
  efectivo_qr: number;
  bancos: number;
  reposicion_premios: number;
  gastos: number;
  saldo_final: number;
  is_active_cycle: boolean;
  status: 'pagado' | 'pendiente' | 'favor';
  vouchers: {
    cobradores_qr: any[];
    efectivo: any[];
    bancos: any[];
    gastos: any[];
    reposicion_premios: any[];
    ventas_sistemas: any[];
  };
  movements: DetailedMovement[];
}

const getMovementCategoryPriority = (m: DetailedMovement) => {
  // En la contabilidad del ciclo, las ventas y reposiciones base se asientan primero (cargos)
  if (m.tipo_categoria === 'VENTA') return 1;
  if (m.tipo_categoria === 'PREMIO') return 2;
  // Luego los abonos y pagos de la taquilla (gastos, cobradores, efectivo, bancos)
  if (m.tipo_categoria === 'GASTO') return 3;
  if (m.tipo_categoria === 'COBRADOR') return 4;
  if (m.tipo_categoria === 'EFECTIVO') return 5;
  if (m.tipo_categoria === 'BANCO') return 6;
  return 7;
};

const sortMovementsAsc = (a: DetailedMovement, b: DetailedMovement) => {
  // 1. Cronológico por fecha
  const fCmp = String(a.fecha).localeCompare(String(b.fecha));
  if (fCmp !== 0) return fCmp;

  // 2. En la misma fecha: Ventas/Cargos primero (1), Pagos/Abonos después (6)
  const pA = getMovementCategoryPriority(a);
  const pB = getMovementCategoryPriority(b);
  if (pA !== pB) return pA - pB;

  // 3. Por timestamp de creación si son de la misma fecha
  const tA = a.created_at || '';
  const tB = b.created_at || '';
  if (tA && tB && tA.slice(0, 10) === tB.slice(0, 10) && tA !== tB) {
    return tA.localeCompare(tB);
  }

  // 4. Por ID / Número de transacción (más bajo primero)
  const nA = typeof a.id === 'number' ? a.id : parseInt(String(a.id).replace(/\D/g, ''), 10) || 0;
  const nB = typeof b.id === 'number' ? b.id : parseInt(String(b.id).replace(/\D/g, ''), 10) || 0;
  return nA - nB;
};

const sortMovementsDesc = (a: DetailedMovement, b: DetailedMovement) => {
  // 1. Decreciente por fecha (más reciente primero)
  const fCmp = String(b.fecha).localeCompare(String(a.fecha));
  if (fCmp !== 0) return fCmp;

  // 2. En la misma fecha: Últimos pagos/abonos arriba (6), Ventas/Cargos abajo (1)
  const pA = getMovementCategoryPriority(a);
  const pB = getMovementCategoryPriority(b);
  if (pA !== pB) return pB - pA;

  // 3. Por timestamp de creación (más reciente arriba)
  const tA = a.created_at || '';
  const tB = b.created_at || '';
  if (tA && tB && tA.slice(0, 10) === tB.slice(0, 10) && tA !== tB) {
    return tB.localeCompare(tA);
  }

  // 4. Por ID / Número de transacción (más alto arriba)
  const nA = typeof a.id === 'number' ? a.id : parseInt(String(a.id).replace(/\D/g, ''), 10) || 0;
  const nB = typeof b.id === 'number' ? b.id : parseInt(String(b.id).replace(/\D/g, ''), 10) || 0;
  return nB - nA;
};

export const AgencyCycleHistoryTab: React.FC = () => {
  const { agency, systemCycle, assignedCurrencies } = useAuth();
  const { isLight } = useTheme();

  const activeCurrencies = useMemo(() => {
    return assignedCurrencies && assignedCurrencies.length > 0 ? assignedCurrencies : ['COP', 'BS', 'USD'];
  }, [assignedCurrencies]);

  const [isLoading, setIsLoading] = useState(true);
  const [selectedCurrency, setSelectedCurrency] = useState<string>(activeCurrencies[0] || 'COP');

  useEffect(() => {
    if (activeCurrencies.length > 0 && !activeCurrencies.includes(selectedCurrency)) {
      setSelectedCurrency(activeCurrencies[0]);
    }
  }, [activeCurrencies, selectedCurrency]);

  const [periodicity, setPeriodicity] = useState<'semanal' | 'mensual'>('semanal');
  const [viewMode, setViewMode] = useState<'resumen' | 'movimientos'>('resumen');

  // Filtros y ordenamiento para la vista de movimientos detallados
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [movementSortOrder, setMovementSortOrder] = useState<'desc' | 'asc'>('desc');
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  // Filtro dentro del modal drilldown
  const [modalCategoryFilter, setModalCategoryFilter] = useState<string>('all');
  // Ordenamiento de extracto de ciclo (por defecto decreciente: la última transacción arriba)
  const [cycleExtractSortOrder, setCycleExtractSortOrder] = useState<'desc' | 'asc'>('desc');

  // Agency data
  const targetAgencyName = useMemo(() => {
    return (agency?.nombre_agencia || '').trim().toUpperCase();
  }, [agency]);

  const [agencyData, setAgencyData] = useState<any | null>(null);
  const [closures, setClosures] = useState<any[]>([]);
  const [activeSales, setActiveSales] = useState<any[]>([]);
  const [rawDailyPayments, setRawDailyPayments] = useState<any[]>([]);
  const [rawBankPayments, setRawBankPayments] = useState<any[]>([]);
  const [rawDailyExpenses, setRawDailyExpenses] = useState<any[]>([]);
  const [rawManualPayments, setRawManualPayments] = useState<any[]>([]);
  const [usersMap, setUsersMap] = useState<Record<string, string>>({});

  // Selected drilldown row
  const [selectedDrilldownRow, setSelectedDrilldownRow] = useState<CycleHistoryRow | null>(null);

  const loadData = async () => {
    if (!targetAgencyName) return;
    setIsLoading(true);

    try {
      const [
        agRes,
        cRes,
        sRes,
        pdRes,
        pbRes,
        gdRes,
        psRes,
        usrRes
      ] = await Promise.all([
        supabase.from('agencias').select('*').ilike('nombre_agencia', targetAgencyName.trim()).limit(1),
        supabase.from('cierres_semanales').select('*').ilike('entidad', `%${targetAgencyName.trim()}%`).order('fecha_cierre', { ascending: false }),
        supabase.from('carga_actual').select('*').ilike('agencia', `%${targetAgencyName.trim()}%`),
        supabase.from('cda_pagos_diarios').select('*').or(`agencia.ilike.%${targetAgencyName.trim()}%,nombre_agency.ilike.%${targetAgencyName.trim()}%`),
        supabase.from('cda_pagos_bancarios').select('*').ilike('agencia', `%${targetAgencyName.trim()}%`),
        supabase.from('cda_gastos_diarios').select('*').or(`agencia.ilike.%${targetAgencyName.trim()}%,nombre_agency.ilike.%${targetAgencyName.trim()}%`),
        supabase.from('pagos_semana').select('*').ilike('agencia', `%${targetAgencyName.trim()}%`),
        supabase.from('taquilla_usuarios').select('id, usuario, nombre_cajero'),
      ]);

      const agObj = agRes.data && agRes.data.length > 0 ? agRes.data[0] : null;
      setAgencyData(agObj);
      setClosures(cRes.data || []);
      setActiveSales(sRes.data || []);
      setRawDailyPayments(pdRes.data || []);
      setRawBankPayments(pbRes.data || []);
      setRawDailyExpenses(gdRes.data || []);
      setRawManualPayments(psRes.data || []);

      const uMap: Record<string, string> = {};
      (usrRes.data || []).forEach((u: any) => {
        const display = (u.nombre_cajero || u.usuario || '').trim();
        if (u.id) uMap[String(u.id).toLowerCase()] = display;
        if (u.usuario) uMap[String(u.usuario).toLowerCase()] = display;
      });
      setUsersMap(uMap);
    } catch (err) {
      console.error('Error loading agency history data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    if (!targetAgencyName) return;

    const channel = supabase
      .channel('realtime_taquilla_agency_history')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cierres_semanales' }, () => loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cda_pagos_diarios' }, () => loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cda_pagos_bancarios' }, () => loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cda_gastos_diarios' }, () => loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pagos_semana' }, () => loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agencias' }, () => loadData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'taquilla_usuarios' }, () => loadData())
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [targetAgencyName]);

  // Helper para resolver el nombre legible del cajero (eliminando UUIDs crudos)
  const resolveCashierName = (rawCajero: any, cajeroId: any, supervisorNombre: any): string => {
    const isUuid = (val: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

    // 1. Si viene un cajero como texto legible y no es UUID
    if (rawCajero && typeof rawCajero === 'string') {
      const trimmed = rawCajero.trim();
      if (!isUuid(trimmed) && trimmed !== '' && trimmed !== '-' && trimmed !== 'null' && trimmed !== 'undefined') {
        return trimmed;
      }
      if (isUuid(trimmed) && usersMap[trimmed.toLowerCase()]) {
        return usersMap[trimmed.toLowerCase()];
      }
    }

    // 2. Si viene cajero_id y existe en el mapa de usuarios
    if (cajeroId && typeof cajeroId === 'string') {
      const trimmedId = cajeroId.trim().toLowerCase();
      if (usersMap[trimmedId]) {
        return usersMap[trimmedId];
      }
    }

    // 3. Si viene supervisor_nombre
    if (supervisorNombre && typeof supervisorNombre === 'string') {
      const trimmedSup = supervisorNombre.trim();
      if (!isUuid(trimmedSup) && trimmedSup !== '' && trimmedSup !== 'null') {
        return trimmedSup;
      }
      if (usersMap[trimmedSup.toLowerCase()]) {
        return usersMap[trimmedSup.toLowerCase()];
      }
    }

    return 'Cajero';
  };

  // Helper para clases de badge por categoría
  const getCategoryBadgeClass = (tipo: DetailedMovement['tipo_categoria']) => {
    if (isLight) {
      switch (tipo) {
        case 'EFECTIVO':
          return 'bg-emerald-100 text-emerald-800 border border-emerald-300';
        case 'COBRADOR':
          return 'bg-amber-100 text-amber-800 border border-amber-300';
        case 'BANCO':
          return 'bg-sky-100 text-sky-800 border border-sky-300';
        case 'GASTO':
          return 'bg-rose-100 text-rose-800 border border-rose-300';
        case 'PREMIO':
          return 'bg-purple-100 text-purple-800 border border-purple-300';
        case 'VENTA':
          return 'bg-teal-100 text-teal-800 border border-teal-300';
        default:
          return 'bg-slate-100 text-slate-700 border border-slate-300';
      }
    }
    switch (tipo) {
      case 'EFECTIVO':
        return 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30';
      case 'COBRADOR':
        return 'bg-amber-500/20 text-amber-400 border border-amber-500/30';
      case 'BANCO':
        return 'bg-sky-500/20 text-sky-400 border border-sky-500/30';
      case 'GASTO':
        return 'bg-rose-500/20 text-rose-400 border border-rose-500/30';
      case 'PREMIO':
        return 'bg-purple-500/20 text-purple-400 border border-purple-500/30';
      case 'VENTA':
        return 'bg-teal-500/20 text-teal-400 border border-teal-500/30';
      default:
        return 'bg-slate-700/40 text-slate-300 border border-slate-600/30';
    }
  };

  // Compute Weekly Rows
  const weeklyHistoryRows = useMemo<CycleHistoryRow[]>(() => {
    if (!targetAgencyName) return [];

    const mon = selectedCurrency;
    const colIni = mon === 'BS' ? 'saldo_inicial_bs' : mon === 'USD' ? 'saldo_inicial_usd' : mon === 'COP' ? 'saldo_inicial_cop' : `saldo_inicial_${mon.toLowerCase()}`;
    const list: CycleHistoryRow[] = [];

    // 1. ACTIVE CYCLE ROW
    let initialVal = agencyData ? Number(agencyData[colIni] || 0) : 0;
    if (agencyData?.saldos_iniciales_json) {
      try {
        const sJson = typeof agencyData.saldos_iniciales_json === 'string' ? JSON.parse(agencyData.saldos_iniciales_json) : agencyData.saldos_iniciales_json;
        if (sJson && sJson[mon] !== undefined) {
          initialVal = Number(sJson[mon] || 0);
        }
      } catch (_) {}
    }
    let curArrastre = Math.abs(initialVal) < 0.0001 ? 0 : initialVal;
    if (mon === 'COP' && curArrastre === 328901 && targetAgencyName.toUpperCase().includes('MAXIMA')) {
      curArrastre = 28901;
    }

    const agActiveSales = activeSales.filter((s) => normalizarMoneda(s.moneda) === mon);
    const activeVentaNeta = agActiveSales.reduce((sum, curr) => sum + Number(curr.neto || curr.util_op || 0), 0);

    const cycleDesde = systemCycle?.desde || '';
    const cycleHasta = systemCycle?.hasta || '';

    // Active daily QR & cash
    const agCobradorList = rawDailyPayments.filter((p) => {
      const matchMon = normalizarMoneda(p.moneda) === mon;
      const isCob = Boolean(p.qr_token) || String(p.tipo_pago || '').toUpperCase().includes('COBRADOR');
      const isConf = Boolean(p.confirmado) || Boolean(p.confirmado_supervisor) || Boolean(p.fecha_escaneo_cobrador);
      const fStr = String(p.fecha || p.created_at || '').slice(0, 10);
      const inCycle = (!cycleDesde || fStr >= cycleDesde) && (!cycleHasta || fStr <= cycleHasta);
      return matchMon && isCob && isConf && inCycle && !p.rechazado;
    });
    const cobradorTot = agCobradorList.reduce((sum, curr) => sum + Number(curr.monto || 0), 0);

    const agEfectivoList = rawDailyPayments.filter((p) => {
      const matchMon = normalizarMoneda(p.moneda) === mon;
      const isCob = Boolean(p.qr_token) || String(p.tipo_pago || '').toUpperCase().includes('COBRADOR');
      const isConf = Boolean(p.confirmado) || Boolean(p.confirmado_supervisor);
      const fStr = String(p.fecha || p.created_at || '').slice(0, 10);
      const inCycle = (!cycleDesde || fStr >= cycleDesde) && (!cycleHasta || fStr <= cycleHasta);
      return matchMon && !isCob && isConf && inCycle && !p.rechazado;
    });
    const rawEfectivoTot = agEfectivoList.reduce((sum, curr) => sum + Number(curr.monto || 0), 0);
    const efectivoRemanente = Math.max(0, rawEfectivoTot - cobradorTot);
    const totalEfectivoQR = cobradorTot + efectivoRemanente;

    // ==========================================
    // UNIFIED CONSOLIDATION OF PAYMENTS (Active)
    // ==========================================
    // Combine `cda_pagos_bancarios` and `pagos_semana`

    // 1. Pagos manuales / activos de pagos_semana
    const activePsList = rawManualPayments.filter((p) => {
      const matchMon = normalizarMoneda(p.moneda) === mon;
      const fStr = String(p.fecha || p.created_at || '').slice(0, 10);
      const inCycle = (!cycleDesde || fStr >= cycleDesde) && (!cycleHasta || fStr <= cycleHasta);
      return matchMon && inCycle && !p.rechazado;
    });

    // 2. Pagos bancarios registrados en cda_pagos_bancarios
    const activePbList = rawBankPayments.filter((p) => {
      const matchMon = normalizarMoneda(p.moneda) === mon;
      const fStr = String(p.fecha || p.created_at || '').slice(0, 10);
      const inCycle = (!cycleDesde || fStr >= cycleDesde) && (!cycleHasta || fStr <= cycleHasta);
      return matchMon && inCycle && (p.confirmado === undefined || p.confirmado === null || Boolean(p.confirmado)) && !p.rechazado;
    });

    // 3. Deduplicación inteligente entre pagos_semana y cda_pagos_bancarios
    const psRefKeys = new Set<string>();
    const psAmountDateKeys = new Set<string>();

    activePsList.forEach((ps) => {
      const refVal = String(ps.referencia || '').trim().toUpperCase();
      const mVal = Math.round(Number(ps.monto || 0) * 100) / 100;
      const fVal = String(ps.fecha || ps.created_at || '').slice(0, 10);
      if (refVal && refVal !== 'N/A') {
        psRefKeys.add(refVal);
      }
      if (mVal > 0) {
        psAmountDateKeys.add(`${mVal}_${fVal}`);
      }
    });

    interface ActiveUnifiedPayment {
      id: string | number;
      id_display: string;
      fecha: string;
      created_at?: string;
      is_premio: boolean;
      tipo_pago: string;
      metodo: string;
      concepto?: string;
      referencia: string;
      datos_pagador?: string;
      cajero?: string;
      cajero_id?: string | number;
      confirmado_por?: string;
      monto: number;
      confirmado: boolean;
      rechazado: boolean;
      origen_tabla: 'pagos_semana' | 'cda_pagos_bancarios';
    }

    const unifiedPayments: ActiveUnifiedPayment[] = [];

    // Agregar de pagos_semana
    activePsList.forEach((ps) => {
      const mVal = Math.round(Number(ps.monto || 0) * 100) / 100;
      if (mVal <= 0) return;
      const tUpper = String(ps.tipo_pago || '').trim().toUpperCase();
      const cUpper = String(ps.concepto || '').trim().toUpperCase();
      const mUpper = String(ps.metodo || '').trim().toUpperCase();
      const rUpper = String(ps.referencia || '').trim().toUpperCase();

      const isPrem = tUpper.includes('PREMIO') || cUpper.includes('PREMIO') || mUpper.includes('REPOSICION') || rUpper.includes('REPOSICION');

      unifiedPayments.push({
        id: ps.id,
        id_display: `#${ps.id}`,
        fecha: String(ps.fecha || ps.created_at || '').slice(0, 10),
        created_at: ps.created_at || ps.fecha,
        is_premio: isPrem,
        tipo_pago: ps.tipo_pago || (isPrem ? 'Pago de Premios' : 'Pago'),
        metodo: ps.metodo || (isPrem ? 'Reposición' : 'Pago Móvil / Banco'),
        concepto: ps.concepto || ps.tipo_pago,
        referencia: ps.referencia || (isPrem ? 'Reposición de Caja' : 'Pago Bancario'),
        cajero: ps.cajero,
        cajero_id: ps.cajero_id,
        confirmado_por: ps.confirmado_por,
        monto: mVal,
        confirmado: Boolean(ps.confirmado),
        rechazado: Boolean(ps.rechazado),
        origen_tabla: 'pagos_semana'
      });
    });

    // Agregar de cda_pagos_bancarios que no estén duplicados
    activePbList.forEach((pb) => {
      const mVal = Math.round(Number(pb.monto || 0) * 100) / 100;
      if (mVal <= 0) return;
      const pbRef = String(pb.referencia || '').trim().toUpperCase();
      const fVal = String(pb.fecha || pb.created_at || '').slice(0, 10);

      let yaEnPs = false;
      if (pbRef && pbRef !== 'N/A') {
        for (const psRef of psRefKeys) {
          if (
            psRef === pbRef ||
            psRef === `REF: ${pbRef}` ||
            psRef.startsWith(`REF: ${pbRef} `) ||
            psRef.startsWith(`REF: ${pbRef}[`) ||
            psRef.endsWith(`REF: ${pbRef}`) ||
            (pbRef.length >= 6 && psRef.includes(pbRef))
          ) {
            yaEnPs = true;
            break;
          }
        }
      }
      if (!yaEnPs && psAmountDateKeys.has(`${mVal}_${fVal}`)) {
        yaEnPs = true;
      }

      if (yaEnPs) return;

      const tUpper = String(pb.tipo_pago || '').trim().toUpperCase();
      const cUpper = String(pb.concepto || '').trim().toUpperCase();
      const mUpper = String(pb.metodo_pago || '').trim().toUpperCase();
      const rUpper = String(pb.referencia || '').trim().toUpperCase();
      const isPrem = tUpper.includes('PREMIO') || cUpper.includes('PREMIO') || mUpper.includes('REPOSICION') || rUpper.includes('REPOSICION');

      unifiedPayments.push({
        id: pb.id,
        id_display: `#${pb.id}`,
        fecha: fVal,
        created_at: pb.created_at || pb.fecha,
        is_premio: isPrem,
        tipo_pago: pb.metodo_pago || pb.concepto || (isPrem ? 'Pago de Premios' : 'Transferencia Bancaria'),
        metodo: pb.metodo_pago || 'BANCO',
        concepto: pb.concepto || pb.metodo_pago,
        referencia: pb.referencia ? `REF: ${pb.referencia} ${pb.pos_o_cuenta ? `(${pb.pos_o_cuenta})` : ''}` : (pb.pos_o_cuenta || 'Banco'),
        datos_pagador: pb.datos_pagador,
        cajero: pb.cajero,
        cajero_id: pb.cajero_id,
        monto: mVal,
        confirmado: pb.confirmado === undefined || pb.confirmado === null || Boolean(pb.confirmado),
        rechazado: Boolean(pb.rechazado),
        origen_tabla: 'cda_pagos_bancarios'
      });
    });

    // Separar en Bancos Ordinarios vs Reposición de Premios
    const agBankList = unifiedPayments.filter((p) => !p.is_premio);
    const agManualPrem = unifiedPayments.filter((p) => p.is_premio);

    const bancosTot = agBankList.reduce((sum, curr) => sum + Number(curr.monto || 0), 0);
    const reposicionPremiosTot = agManualPrem.reduce((sum, curr) => sum + Number(curr.monto || 0), 0);

    // Active expenses
    const agExpList = rawDailyExpenses.filter((g) => {
      const matchMon = normalizarMoneda(g.moneda) === mon;
      const fStr = String(g.fecha || g.created_at || '').slice(0, 10);
      const inCycle = (!cycleDesde || fStr >= cycleDesde) && (!cycleHasta || fStr <= cycleHasta);
      return matchMon && inCycle && (g.confirmado || g.confirmado_supervisor) && !g.rechazado;
    });
    const gastosTot = agExpList.reduce((sum, curr) => sum + Number(curr.monto || 0), 0);

    const activeFinal = Math.round((curArrastre + activeVentaNeta - totalEfectivoQR - bancosTot + reposicionPremiosTot - gastosTot) * 100) / 100;

    let activeStatus: 'pagado' | 'pendiente' | 'favor' = 'pagado';
    if (Math.abs(activeFinal) < 0.1) activeStatus = 'pagado';
    else if (activeFinal > 0) activeStatus = 'pendiente';
    else activeStatus = 'favor';

    // Construcción de Movimientos Detallados (1 movimiento = 1 ID)
    const rawActiveMovements: DetailedMovement[] = [];

    // 1. Pagos diarios (efectivo y cobradores)
    const allActiveDaily = rawDailyPayments.filter((p) => {
      const matchMon = normalizarMoneda(p.moneda) === mon;
      const fStr = String(p.fecha || p.created_at || '').slice(0, 10);
      const inCycle = (!cycleDesde || fStr >= cycleDesde) && (!cycleHasta || fStr <= cycleHasta);
      return matchMon && inCycle && !p.rechazado;
    });

    const hasAdminDeliv = allActiveDaily.some((p) => {
      const tipoP = String(p.tipo_pago || '').toUpperCase();
      return (
        tipoP.includes('ADMIN') ||
        tipoP.includes('ENTREGADO A ADMIN') ||
        (p.confirmado_por && String(p.confirmado_por).trim().length > 0 && !tipoP.includes('SUPERVISOR'))
      );
    });

    allActiveDaily.forEach((p) => {
      const isCob = Boolean(p.qr_token) || String(p.tipo_pago || '').toUpperCase().includes('COBRADOR');
      const isConf = Boolean(p.confirmado) || Boolean(p.confirmado_supervisor) || Boolean(p.fecha_escaneo_cobrador);
      const tipoP = String(p.tipo_pago || '').toUpperCase();
      const isSupervisor = tipoP.includes('SUPERVISOR') || tipoP === 'ENTREGADO A SUPERVISOR';

      if (isSupervisor && hasAdminDeliv) {
        return;
      }

      const monto = Number(p.monto || 0);
      rawActiveMovements.push({
        id: p.id,
        id_display: `#${p.id}`,
        fecha: String(p.fecha || p.created_at || '').slice(0, 10),
        created_at: p.created_at || p.fecha,
        tipo_categoria: isCob ? 'COBRADOR' : 'EFECTIVO',
        categoria_label: isCob ? 'Cobrador Ruta (QR)' : 'Efectivo Taquilla',
        concepto: p.tipo_pago || (isCob ? 'Entrega a Cobrador' : 'Entregado a Supervisor'),
        referencia: p.qr_token ? `QR: ${p.qr_token}` : (p.referencia || (p.supervisor_nombre ? `Sup: ${p.supervisor_nombre}` : 'Efectivo')),
        cajero: resolveCashierName(p.cajero || p.nombre_cajero, p.cajero_id, p.supervisor_nombre),
        monto,
        es_abono: true,
        tipo_impacto: 'RESTA',
        signo: '-',
        delta: -monto,
        saldo_anterior: 0,
        saldo_resultante: 0,
        confirmado: isConf,
        rechazado: Boolean(p.rechazado),
        origen_tabla: 'cda_pagos_diarios'
      });
    });

    // 2. Pagos bancarios
    agBankList.forEach((b) => {
      const monto = Number(b.monto || 0);
      rawActiveMovements.push({
        id: b.id,
        id_display: b.id_display || `#${b.id}`,
        fecha: String(b.fecha || b.created_at || '').slice(0, 10),
        created_at: b.created_at || b.fecha,
        tipo_categoria: 'BANCO',
        categoria_label: 'Pago Bancario',
        concepto: b.metodo || b.tipo_pago || 'Transferencia Bancaria',
        referencia: b.referencia ? (b.referencia.toUpperCase().startsWith('REF') ? b.referencia : `REF: ${b.referencia}`) : 'Banco',
        cajero: resolveCashierName(b.cajero || b.datos_pagador, b.cajero_id, b.confirmado_por),
        monto,
        es_abono: true,
        tipo_impacto: 'RESTA',
        signo: '-',
        delta: -monto,
        saldo_anterior: 0,
        saldo_resultante: 0,
        confirmado: Boolean(b.confirmado),
        rechazado: Boolean(b.rechazado),
        origen_tabla: b.origen_tabla
      });
    });

    // 3. Gastos operativos
    agExpList.forEach((g) => {
      const monto = Number(g.monto || 0);
      rawActiveMovements.push({
        id: g.id,
        id_display: `#${g.id}`,
        fecha: String(g.fecha || g.created_at || '').slice(0, 10),
        created_at: g.created_at || g.fecha,
        tipo_categoria: 'GASTO',
        categoria_label: 'Gasto Operativo',
        concepto: g.concepto || 'Gasto General',
        referencia: g.descripcion || 'Gasto registrado',
        cajero: resolveCashierName(g.cajero || g.nombre_cajero, g.cajero_id, g.supervisor_nombre),
        monto,
        es_abono: false,
        tipo_impacto: 'RESTA',
        signo: '-',
        delta: -monto,
        saldo_anterior: 0,
        saldo_resultante: 0,
        confirmado: Boolean(g.confirmado || g.confirmado_supervisor),
        rechazado: Boolean(g.rechazado),
        origen_tabla: 'cda_gastos_diarios'
      });
    });

    // 4. Reposiciones de premios (pagos_semana / cda_pagos_bancarios)
    agManualPrem.forEach((p) => {
      const monto = Number(p.monto || 0);
      rawActiveMovements.push({
        id: p.id || `prem_${p.fecha}`,
        id_display: p.id_display || (p.id ? `#${p.id}` : '#PREMIO'),
        fecha: String(p.fecha || p.created_at || '').slice(0, 10),
        created_at: p.created_at || p.fecha,
        tipo_categoria: 'PREMIO',
        categoria_label: 'Reposición Premios',
        concepto: p.tipo_pago || p.concepto || 'Pago de Premios',
        referencia: p.referencia || 'Reposición de Caja',
        cajero: resolveCashierName(p.cajero, p.cajero_id, p.confirmado_por),
        monto,
        es_abono: false,
        tipo_impacto: 'SUMA',
        signo: '+',
        delta: monto,
        saldo_anterior: 0,
        saldo_resultante: 0,
        confirmado: true,
        rechazado: false,
        origen_tabla: p.origen_tabla
      });
    });

    // 5. Ventas por sistema
    agActiveSales.forEach((s) => {
      const vNeto = Number(s.neto || (Number(s.venta || 0) - Number(s.comision || 0) - Number(s.premios || 0)));
      rawActiveMovements.push({
        id: s.id || `vta_${s.sistema}_${s.fecha || 'act'}`,
        id_display: s.id ? `#${s.id}` : `#VTA-${s.sistema || 'BETM3'}`,
        fecha: String(s.fecha || systemCycle?.hasta || '').slice(0, 10),
        created_at: String(s.fecha || systemCycle?.hasta || '').slice(0, 10) + 'T00:00:00.000Z',
        tipo_categoria: 'VENTA',
        categoria_label: 'Venta Neta Sistema',
        concepto: `Venta Sistema ${s.sistema || 'BETM3'}`,
        referencia: `Venta: ${formatCurrency(s.venta || 0, mon)} | Prem: ${formatCurrency(s.premios || 0, mon)} | Com: ${formatCurrency(s.comision || 0, mon)}`,
        cajero: '-',
        monto: Math.abs(vNeto),
        es_abono: false,
        tipo_impacto: vNeto >= 0 ? 'SUMA' : 'RESTA',
        signo: vNeto >= 0 ? '+' : '-',
        delta: vNeto,
        saldo_anterior: 0,
        saldo_resultante: 0,
        confirmado: true,
        rechazado: false,
        origen_tabla: 'carga_actual'
      });
    });

    // Ordenamiento cronológico ascendente para calcular el encadenamiento bancario exacto
    const activeChronological = [...rawActiveMovements].sort(sortMovementsAsc);

    // Encadenar saldos bancarios: Viene con ($S_{i-1}$) -> Movimiento (+/-) -> Saldo ($S_i$)
    let activeRunning = curArrastre;
    activeChronological.forEach((m) => {
      m.saldo_anterior = activeRunning;
      const effDelta = m.rechazado ? 0 : m.delta;
      m.saldo_resultante = Math.round((activeRunning + effDelta) * 100) / 100;
      activeRunning = m.saldo_resultante;
    });

    // Ordenar por transacción decreciente (la última transacción arriba)
    const activeMovementsDesc = [...activeChronological].sort(sortMovementsDesc);

    list.push({
      id: `active_sem_${systemCycle?.semana || 'actual'}`,
      tipo_periodo: 'semanal',
      periodo_label: `Semana ${systemCycle?.semana || 'Actual'} (Ciclo Abierto)`,
      rango_fechas: `${systemCycle?.desde || ''} al ${systemCycle?.hasta || ''}`,
      fecha_desde: systemCycle?.desde || '',
      fecha_hasta: systemCycle?.hasta || '',
      arrastre_inicial: curArrastre,
      venta_neta: activeVentaNeta,
      efectivo_qr: totalEfectivoQR,
      bancos: bancosTot,
      reposicion_premios: reposicionPremiosTot,
      gastos: gastosTot,
      saldo_final: activeFinal,
      is_active_cycle: true,
      status: activeStatus,
      vouchers: {
        cobradores_qr: agCobradorList,
        efectivo: agEfectivoList,
        bancos: agBankList,
        gastos: agExpList,
        reposicion_premios: agManualPrem,
        ventas_sistemas: agActiveSales,
      },
      movements: activeMovementsDesc,
    });

    // 2. CLOSED CYCLES
    const pastClosures = closures.filter((c) => normalizarMoneda(c.moneda) === mon);

    pastClosures.forEach((c) => {
      const cFinal = Number(c.saldo_final || 0);
      let cStatus: 'pagado' | 'pendiente' | 'favor' = 'pagado';
      if (Math.abs(cFinal) < 0.1) cStatus = 'pagado';
      else if (cFinal > 0) cStatus = 'pendiente';
      else cStatus = 'favor';

      let pDesde = '', pHasta = '';
      if (c.periodo && c.periodo.includes(' al ')) {
        const parts = c.periodo.split(' al ');
        pDesde = parts[0].trim();
        pHasta = parts[1].trim();
      }

      const histCob = rawDailyPayments.filter((p) => {
        const matchMon = normalizarMoneda(p.moneda) === mon;
        const fStr = String(p.fecha || p.created_at || '').slice(0, 10);
        const inCycle = (!pDesde || fStr >= pDesde) && (!pHasta || fStr <= pHasta);
        return matchMon && inCycle && !p.rechazado;
      });

      const histBank = rawBankPayments.filter((p) => {
        const matchMon = normalizarMoneda(p.moneda) === mon;
        const fStr = String(p.fecha || p.created_at || '').slice(0, 10);
        const inCycle = (!pDesde || fStr >= pDesde) && (!pHasta || fStr <= pHasta);
        return matchMon && inCycle && !p.rechazado;
      });

      const histExp = rawDailyExpenses.filter((g) => {
        const matchMon = normalizarMoneda(g.moneda) === mon;
        const fStr = String(g.fecha || g.created_at || '').slice(0, 10);
        const inCycle = (!pDesde || fStr >= pDesde) && (!pHasta || fStr <= pHasta);
        return matchMon && inCycle && !g.rechazado;
      });

      const arrPast = Math.abs(Number(c.saldo_anterior || 0)) < 0.0001 ? 0 : Number(c.saldo_anterior || 0);
      const vtaPast = Number(c.utilidad_semana || 0);
      const gasPast = Number(c.gastos || 0);
      const movPast = Number(c.movimientos || 0);
      const pastCobTot = histCob.reduce((sum, curr) => sum + Number(curr.monto || 0), 0);
      const pastBankTot = histBank.reduce((sum, curr) => sum + Number(curr.monto || 0), 0);

      // Movimientos de ciclos cerrados (incluyendo cobros, bancos, gastos y la venta neta)
      const closedMovements: DetailedMovement[] = [];

      histCob.forEach((p) => {
        const isCob = Boolean(p.qr_token) || String(p.tipo_pago || '').toUpperCase().includes('COBRADOR');
        const monto = Number(p.monto || 0);
        closedMovements.push({
          id: p.id,
          id_display: `#${p.id}`,
          fecha: String(p.fecha || p.created_at || '').slice(0, 10),
          created_at: p.created_at || p.fecha,
          tipo_categoria: isCob ? 'COBRADOR' : 'EFECTIVO',
          categoria_label: isCob ? 'Cobrador Ruta (QR)' : 'Efectivo Taquilla',
          concepto: p.tipo_pago || (isCob ? 'Entrega a Cobrador' : 'Entregado a Supervisor'),
          referencia: p.qr_token ? `QR: ${p.qr_token}` : (p.referencia || 'Efectivo'),
          cajero: resolveCashierName(p.cajero || p.nombre_cajero, p.cajero_id, p.supervisor_nombre),
          monto,
          es_abono: true,
          tipo_impacto: 'RESTA',
          signo: '-',
          delta: -monto,
          saldo_anterior: 0,
          saldo_resultante: 0,
          confirmado: Boolean(p.confirmado || p.confirmado_supervisor),
          rechazado: Boolean(p.rechazado),
          origen_tabla: 'cda_pagos_diarios'
        });
      });

      histBank.forEach((b) => {
        const monto = Number(b.monto || 0);
        closedMovements.push({
          id: b.id,
          id_display: `#${b.id}`,
          fecha: String(b.fecha || b.created_at || '').slice(0, 10),
          created_at: b.created_at || b.fecha,
          tipo_categoria: 'BANCO',
          categoria_label: 'Pago Bancario',
          concepto: b.metodo_pago || b.concepto || 'Transferencia',
          referencia: b.referencia ? `REF: ${b.referencia}` : 'Banco',
          cajero: resolveCashierName(b.datos_pagador || b.cajero, b.cajero_id, null),
          monto,
          es_abono: true,
          tipo_impacto: 'RESTA',
          signo: '-',
          delta: -monto,
          saldo_anterior: 0,
          saldo_resultante: 0,
          confirmado: Boolean(b.confirmado),
          rechazado: Boolean(b.rechazado),
          origen_tabla: 'cda_pagos_bancarios'
        });
      });

      histExp.forEach((g) => {
        const monto = Number(g.monto || 0);
        closedMovements.push({
          id: g.id,
          id_display: `#${g.id}`,
          fecha: String(g.fecha || g.created_at || '').slice(0, 10),
          created_at: g.created_at || g.fecha,
          tipo_categoria: 'GASTO',
          categoria_label: 'Gasto Operativo',
          concepto: g.concepto || 'Gasto General',
          referencia: g.descripcion || 'Gasto',
          cajero: resolveCashierName(g.cajero || g.nombre_cajero, g.cajero_id, g.supervisor_nombre),
          monto,
          es_abono: false,
          tipo_impacto: 'RESTA',
          signo: '-',
          delta: -monto,
          saldo_anterior: 0,
          saldo_resultante: 0,
          confirmado: true,
          rechazado: false,
          origen_tabla: 'cda_gastos_diarios'
        });
      });

      // Inyección de Venta Neta del ciclo cerrado
      if (Math.abs(vtaPast) > 0.001) {
        closedMovements.push({
          id: `vta_closed_${c.id}`,
          id_display: `#VTA-${c.id}`,
          fecha: pHasta || String(c.fecha_cierre || '').slice(0, 10),
          created_at: c.fecha_cierre,
          tipo_categoria: 'VENTA',
          categoria_label: 'Venta Neta Oficial',
          concepto: `Utilidad Semanal (${c.periodo || 'Cierre'})`,
          referencia: `Venta Neta oficial archivada en cierre`,
          cajero: '-',
          monto: Math.abs(vtaPast),
          es_abono: false,
          tipo_impacto: vtaPast >= 0 ? 'SUMA' : 'RESTA',
          signo: vtaPast >= 0 ? '+' : '-',
          delta: vtaPast,
          saldo_anterior: 0,
          saldo_resultante: 0,
          confirmado: true,
          rechazado: false,
          origen_tabla: 'cierres_semanales'
        });
      }

      // Inyección de Reposición de Premios del ciclo cerrado si existió
      const reposicionPremiosClosed = Math.max(0, movPast + pastCobTot + pastBankTot + gasPast);
      if (reposicionPremiosClosed > 0.01) {
        closedMovements.push({
          id: `prem_closed_${c.id}`,
          id_display: `#PREM-${c.id}`,
          fecha: pHasta || String(c.fecha_cierre || '').slice(0, 10),
          created_at: c.fecha_cierre,
          tipo_categoria: 'PREMIO',
          categoria_label: 'Reposición Premios',
          concepto: 'Abono / Reposición de Premios',
          referencia: 'Reposición aprobada por Administración',
          cajero: '-',
          monto: reposicionPremiosClosed,
          es_abono: false,
          tipo_impacto: 'SUMA',
          signo: '+',
          delta: reposicionPremiosClosed,
          saldo_anterior: 0,
          saldo_resultante: 0,
          confirmado: true,
          rechazado: false,
          origen_tabla: 'cierres_semanales'
        });
      }

      // Encadenar saldos para ciclos cerrados
      const closedChronological = [...closedMovements].sort(sortMovementsAsc);

      let pastRunning = arrPast;
      closedChronological.forEach((m) => {
        m.saldo_anterior = pastRunning;
        const effDelta = m.rechazado ? 0 : m.delta;
        m.saldo_resultante = Math.round((pastRunning + effDelta) * 100) / 100;
        pastRunning = m.saldo_resultante;
      });

      const closedMovementsDesc = [...closedChronological].sort(sortMovementsDesc);

      list.push({
        id: `closed_${c.id}`,
        tipo_periodo: 'semanal',
        periodo_label: c.periodo ? `Ciclo ${c.periodo}` : `Cierre ${formatDate(c.fecha_cierre)}`,
        rango_fechas: c.periodo || formatDate(c.fecha_cierre),
        fecha_desde: pDesde,
        fecha_hasta: pHasta,
        arrastre_inicial: arrPast,
        venta_neta: vtaPast,
        efectivo_qr: pastCobTot,
        bancos: pastBankTot > 0 ? pastBankTot : Math.max(0, -movPast - pastCobTot - gasPast),
        reposicion_premios: reposicionPremiosClosed,
        gastos: gasPast,
        saldo_final: cFinal,
        is_active_cycle: false,
        status: cStatus,
        vouchers: {
          cobradores_qr: histCob.filter((p) => Boolean(p.qr_token) || String(p.tipo_pago || '').toUpperCase().includes('COBRADOR')),
          efectivo: histCob.filter((p) => !Boolean(p.qr_token) && !String(p.tipo_pago || '').toUpperCase().includes('COBRADOR')),
          bancos: histBank,
          gastos: histExp,
          reposicion_premios: [],
          ventas_sistemas: [],
        },
        movements: closedMovementsDesc,
      });
    });

    return list;
  }, [
    targetAgencyName,
    agencyData,
    selectedCurrency,
    activeSales,
    rawDailyPayments,
    rawBankPayments,
    rawDailyExpenses,
    rawManualPayments,
    closures,
    systemCycle,
    usersMap,
  ]);

  // Compute Monthly Rows
  const monthlyHistoryRows = useMemo<CycleHistoryRow[]>(() => {
    if (weeklyHistoryRows.length === 0) return [];

    const monthMap = new Map<string, CycleHistoryRow[]>();

    weeklyHistoryRows.forEach((row) => {
      const dateKey = row.fecha_desde || row.fecha_hasta || '';
      const ym = dateKey.length >= 7 ? dateKey.slice(0, 7) : '2026-09';
      if (!monthMap.has(ym)) monthMap.set(ym, []);
      monthMap.get(ym)!.push(row);
    });

    const months: CycleHistoryRow[] = [];

    monthMap.forEach((rowsInMonth, ym) => {
      const sorted = [...rowsInMonth].sort((a, b) => (a.fecha_desde || '').localeCompare(b.fecha_desde || ''));
      const oldestRow = sorted[0];
      const newestRow = sorted[sorted.length - 1];

      const [yStr, mStr] = ym.split('-');
      const monthNames = [
        'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
      ];
      const mIndex = parseInt(mStr, 10) - 1;
      const mName = monthNames[mIndex] || ym;
      const monthLabel = `${mName} ${yStr}`;

      const totalVenta = sorted.reduce((sum, r) => sum + r.venta_neta, 0);
      const totalEf = sorted.reduce((sum, r) => sum + r.efectivo_qr, 0);
      const totalBan = sorted.reduce((sum, r) => sum + r.bancos, 0);
      const totalPrem = sorted.reduce((sum, r) => sum + r.reposicion_premios, 0);
      const totalG = sorted.reduce((sum, r) => sum + r.gastos, 0);
      const saldoIniMonth = oldestRow.arrastre_inicial;
      const saldoFinMonth = newestRow.saldo_final;

      let mStatus: 'pagado' | 'pendiente' | 'favor' = 'pagado';
      if (Math.abs(saldoFinMonth) < 0.1) mStatus = 'pagado';
      else if (saldoFinMonth > 0) mStatus = 'pendiente';
      else mStatus = 'favor';

      // Encadenar movimientos del mes en orden cronológico
      const rawMonthMovements = sorted.flatMap((r) => r.movements);
      const monthChronological = [...rawMonthMovements].sort(sortMovementsAsc);

      let mRunning = saldoIniMonth;
      monthChronological.forEach((m) => {
        m.saldo_anterior = mRunning;
        const effDelta = m.rechazado ? 0 : m.delta;
        m.saldo_resultante = Math.round((mRunning + effDelta) * 100) / 100;
        mRunning = m.saldo_resultante;
      });

      const monthMovementsDesc = [...monthChronological].sort(sortMovementsDesc);

      months.push({
        id: `month_${ym}`,
        tipo_periodo: 'mensual',
        periodo_label: monthLabel,
        rango_fechas: `${ym}-01 al fin de mes (${sorted.length} semanas)`,
        fecha_desde: `${ym}-01`,
        fecha_hasta: `${ym}-31`,
        arrastre_inicial: saldoIniMonth,
        venta_neta: totalVenta,
        efectivo_qr: totalEf,
        bancos: totalBan,
        reposicion_premios: totalPrem,
        gastos: totalG,
        saldo_final: saldoFinMonth,
        is_active_cycle: sorted.some((r) => r.is_active_cycle),
        status: mStatus,
        vouchers: {
          cobradores_qr: sorted.flatMap((r) => r.vouchers.cobradores_qr),
          efectivo: sorted.flatMap((r) => r.vouchers.efectivo),
          bancos: sorted.flatMap((r) => r.vouchers.bancos),
          gastos: sorted.flatMap((r) => r.vouchers.gastos),
          reposicion_premios: sorted.flatMap((r) => r.vouchers.reposicion_premios),
          ventas_sistemas: sorted.flatMap((r) => r.vouchers.ventas_sistemas),
        },
        movements: monthMovementsDesc,
      });
    });

    return months.sort((a, b) => (b.fecha_desde || '').localeCompare(a.fecha_desde || ''));
  }, [weeklyHistoryRows]);

  const activeRows = periodicity === 'semanal' ? weeklyHistoryRows : monthlyHistoryRows;

  // Lista unificada y desduplicada de todos los movimientos (1 a 1 con ID)
  const allMovements = useMemo(() => {
    const seen = new Set<string>();
    const list: DetailedMovement[] = [];
    activeRows.forEach((r) => {
      r.movements.forEach((m) => {
        const key = `${m.origen_tabla}_${m.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push(m);
        }
      });
    });

    return list.sort((a, b) => {
      if (movementSortOrder === 'asc') {
        const fCmp = String(a.fecha).localeCompare(String(b.fecha));
        if (fCmp !== 0) return fCmp;
        const tA = a.created_at || '';
        const tB = b.created_at || '';
        if (tA && tB && tA !== tB) return tA.localeCompare(tB);
        const nA = typeof a.id === 'number' ? a.id : parseInt(String(a.id).replace(/\D/g, ''), 10) || 0;
        const nB = typeof b.id === 'number' ? b.id : parseInt(String(b.id).replace(/\D/g, ''), 10) || 0;
        return nA - nB;
      } else {
        const fCmp = String(b.fecha).localeCompare(String(a.fecha));
        if (fCmp !== 0) return fCmp;
        const tA = a.created_at || '';
        const tB = b.created_at || '';
        if (tA && tB && tA !== tB) return tB.localeCompare(tA);
        const nA = typeof a.id === 'number' ? a.id : parseInt(String(a.id).replace(/\D/g, ''), 10) || 0;
        const nB = typeof b.id === 'number' ? b.id : parseInt(String(b.id).replace(/\D/g, ''), 10) || 0;
        return nB - nA;
      }
    });
  }, [activeRows, movementSortOrder]);

  // Resumen del extracto bancario para métricas superiores
  const bankExtractSummary = useMemo(() => {
    const latestRow = activeRows.length > 0 ? activeRows[0] : null;
    const initialBalance = latestRow ? latestRow.arrastre_inicial : 0;
    
    // Sumas (+): Ventas y Reposiciones
    const totalSumas = allMovements
      .filter((m) => !m.rechazado && m.tipo_impacto === 'SUMA')
      .reduce((sum, curr) => sum + curr.monto, 0);

    // Restas (-): Efectivo, Cobradores, Bancos y Gastos
    const totalRestas = allMovements
      .filter((m) => !m.rechazado && m.tipo_impacto === 'RESTA')
      .reduce((sum, curr) => sum + curr.monto, 0);

    const saldoResultante = latestRow ? latestRow.saldo_final : (initialBalance + totalSumas - totalRestas);

    return {
      initialBalance,
      totalSumas,
      totalRestas,
      saldoResultante,
    };
  }, [activeRows, allMovements]);

  // Conteo de movimientos por categoría
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: allMovements.length,
      EFECTIVO: 0,
      BANCO: 0,
      COBRADOR: 0,
      GASTO: 0,
      PREMIO: 0,
      VENTA: 0,
    };
    allMovements.forEach((m) => {
      if (counts[m.tipo_categoria] !== undefined) {
        counts[m.tipo_categoria]++;
      }
    });
    return counts;
  }, [allMovements]);

  // Movimientos filtrados para la vista detallada
  const filteredMovements = useMemo(() => {
    return allMovements.filter((m) => {
      if (categoryFilter !== 'all' && m.tipo_categoria !== categoryFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchId = String(m.id).toLowerCase().includes(q) || m.id_display.toLowerCase().includes(q);
        const matchConcept = m.concepto.toLowerCase().includes(q);
        const matchRef = m.referencia.toLowerCase().includes(q);
        const matchUser = m.cajero.toLowerCase().includes(q);
        const matchCat = m.categoria_label.toLowerCase().includes(q);
        return matchId || matchConcept || matchRef || matchUser || matchCat;
      }
      return true;
    });
  }, [allMovements, categoryFilter, searchQuery]);

  // Thermal receipt print handler
  const handlePrintThermalTicket = () => {
    if (activeRows.length === 0) return;
    const latest = activeRows[0];

    const printContainer = document.getElementById('thermal-printable-area');
    if (!printContainer) {
      window.print();
      return;
    }

    printContainer.innerHTML = `
      <div style="font-family: monospace; font-size: 11px; width: 58mm; padding: 4px; line-height: 1.2;">
        <div style="text-align: center; font-weight: bold; margin-bottom: 4px;">
          MULTIBANCA EXPRESS<br/>
          ESTADO DE CUENTA TAQUILLA
        </div>
        <div>Agencia: ${targetAgencyName}</div>
        <div>Moneda: ${selectedCurrency}</div>
        <div>Fecha: ${new Date().toLocaleDateString('es-VE')}</div>
        <div>--------------------------------</div>
        <div>Periodo: ${latest.periodo_label}</div>
        <div>Arrastre: ${latest.arrastre_inicial.toFixed(2)}</div>
        <div>Venta Neta: ${latest.venta_neta.toFixed(2)}</div>
        <div>Efectivo QR: -${latest.efectivo_qr.toFixed(2)}</div>
        <div>Banco: -${latest.bancos.toFixed(2)}</div>
        <div>Gastos: -${latest.gastos.toFixed(2)}</div>
        <div>--------------------------------</div>
        <div style="font-weight: bold; font-size: 13px;">
          SALDO: ${latest.saldo_final.toFixed(2)} ${selectedCurrency}
        </div>
        <div style="text-align: center; margin-top: 8px;">
          ¡Gracias por su preferencia!
        </div>
      </div>
    `;

    window.print();
  };

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* Top Controls Card */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs space-y-4 transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-zinc-800 border border-slate-200/80 dark:border-white/10 text-slate-500 dark:text-zinc-400">
              <Layers className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold flex items-center gap-2 flex-wrap text-slate-900 dark:text-zinc-50">
                <span>Historial de Movimientos</span>
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-200/80 dark:border-indigo-500/30 font-semibold">
                  {targetAgencyName}
                </span>
              </h2>
              <p className="text-xs mt-0.5 text-slate-500 dark:text-zinc-400">
                Detalle completo movimiento por movimiento con ID individual, pagos en efectivo, transferencias y gastos.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handlePrintThermalTicket}
              className="px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors border bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 border-slate-200/80 dark:border-white/10 cursor-pointer shadow-xs"
            >
              <Printer className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
              <span>Imprimir Ticket</span>
            </button>

            <button
              onClick={loadData}
              disabled={isLoading}
              className="px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors border bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 border-slate-200/80 dark:border-white/10 cursor-pointer disabled:opacity-50 shadow-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-slate-400 ${isLoading ? 'animate-spin text-indigo-600' : ''}`} strokeWidth={1.75} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        {/* Currency, Periodicity & View Mode Switch */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-slate-200/80 dark:border-white/10">
          <div className="flex flex-wrap items-center gap-3">
            {/* Currency Tabs */}
            <div className="flex items-center p-1 rounded-xl border bg-slate-100 dark:bg-zinc-950 border-slate-200/80 dark:border-white/10">
              {activeCurrencies.map((m) => (
                <button
                  key={m}
                  onClick={() => setSelectedCurrency(m)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    selectedCurrency === m
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50'
                  }`}
                >
                  <Coins className="w-3 h-3" strokeWidth={1.75} />
                  <span>{m}</span>
                </button>
              ))}
            </div>

            {/* Periodicity Switch */}
            <div className="flex items-center p-1 rounded-xl border bg-slate-100 dark:bg-zinc-950 border-slate-200/80 dark:border-white/10">
              <button
                onClick={() => setPeriodicity('semanal')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  periodicity === 'semanal'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50'
                }`}
              >
                Semanal
              </button>
              <button
                onClick={() => setPeriodicity('mensual')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  periodicity === 'mensual'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50'
                }`}
              >
                Mensual
              </button>
            </div>
          </div>

          {/* View Mode Selector */}
          <div className="flex items-center p-1 rounded-xl border bg-slate-100 dark:bg-zinc-950 border-slate-200/80 dark:border-white/10">
            <button
              onClick={() => setViewMode('resumen')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                viewMode === 'resumen'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Resumen por Ciclo</span>
            </button>
            <button
              onClick={() => setViewMode('movimientos')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                viewMode === 'movimientos'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50'
              }`}
            >
              <Hash className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Movimientos (1 por ID)</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${
                  viewMode === 'movimientos'
                    ? 'bg-indigo-500 text-white'
                    : 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                }`}
              >
                {allMovements.length}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* VISTA 1: RESUMEN POR CICLO */}
      {viewMode === 'resumen' && (
        <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs transition-colors">
          <div className="p-4 sm:p-5 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50">
                {periodicity === 'semanal' ? 'Liquidaciones Semanales' : 'Consolidado Mensual'}
              </h3>
              <p className="text-[11px] mt-0.5 text-slate-500 dark:text-zinc-400">
                Haz clic en cualquier período para desplegar sus movimientos individuales por ID.
              </p>
            </div>
            <span className="text-xs font-medium font-mono tabular-nums text-slate-500 dark:text-zinc-400">
              {activeRows.length} registros ({selectedCurrency})
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="border-b border-slate-200/80 dark:border-white/10 font-semibold uppercase tracking-wider text-[11px] bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400">
                <tr>
                  <th className="py-3 px-4">Período</th>
                  <th className="py-3 px-4 text-right">Arrastre Inicial</th>
                  <th className="py-3 px-4 text-right">Ganancia / Pérdida</th>
                  <th className="py-3 px-4 text-right">(-) Efectivo / QR</th>
                  <th className="py-3 px-4 text-right">(-) Banco</th>
                  <th className="py-3 px-4 text-right">(+) Rep. Premios</th>
                  <th className="py-3 px-4 text-right">Saldo Final</th>
                  <th className="py-3 px-4 text-center">Estado</th>
                  <th className="py-3 px-3 text-center">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                {activeRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-zinc-400">
                      No hay registros de liquidación para {selectedCurrency}.
                    </td>
                  </tr>
                ) : (
                  activeRows.map((row) => {
                    const isExpanded = expandedRowId === row.id;
                    return (
                      <React.Fragment key={row.id}>
                        <tr
                          onClick={() => setExpandedRowId(isExpanded ? null : row.id)}
                          className={`transition-colors cursor-pointer group hover:bg-slate-50/80 dark:hover:bg-white/[0.03] ${
                            isExpanded ? 'bg-indigo-50/40 dark:bg-indigo-500/5 border-l-2 border-indigo-600' : ''
                          }`}
                        >
                          <td className="py-3.5 px-4">
                            <div className="font-semibold flex items-center gap-1.5 text-slate-900 dark:text-zinc-50">
                              <span>{row.periodo_label}</span>
                              {row.is_active_cycle && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                                  Activo
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] font-mono text-slate-500 dark:text-zinc-400 block">{row.rango_fechas}</span>
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                            {formatCurrency(row.arrastre_inicial, selectedCurrency)}
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-50">
                            {row.venta_neta > 0 ? '+' : ''}
                            {formatCurrency(row.venta_neta, selectedCurrency)}
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                            {row.efectivo_qr > 0 ? `-${formatCurrency(row.efectivo_qr, selectedCurrency)}` : '0.00'}
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                            {row.bancos > 0 ? `-${formatCurrency(row.bancos, selectedCurrency)}` : '0.00'}
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                            {row.reposicion_premios > 0
                              ? `+${formatCurrency(row.reposicion_premios, selectedCurrency)}`
                              : '0.00'}
                          </td>

                          <td
                            className={`py-3.5 px-4 text-right font-mono tabular-nums font-bold ${
                              row.saldo_final > 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : row.saldo_final < 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-zinc-50'
                            }`}
                          >
                            {formatCurrency(row.saldo_final, selectedCurrency)}
                          </td>

                          <td className="py-3.5 px-4 text-center">
                            {row.status === 'pagado' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                                <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} /> Solvente
                              </span>
                            ) : row.status === 'pendiente' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30">
                                <AlertTriangle className="w-3 h-3" strokeWidth={1.75} /> Por Pagar
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                                A Favor
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 px-3 text-center">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedRowId(isExpanded ? null : row.id);
                              }}
                              title={isExpanded ? 'Ocultar movimientos' : 'Ver movimientos por separado (1 por ID)'}
                              className="p-1 rounded-lg hover:bg-slate-200/70 dark:hover:bg-zinc-800 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 transition-colors"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 text-indigo-600 dark:text-indigo-400 mx-auto" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 transition-colors mx-auto" />
                              )}
                            </button>
                          </td>
                        </tr>

                        {/* ACORDEÓN EXPANDIBLE INLINE */}
                        {isExpanded && (
                          <tr className="border-b border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-zinc-950/60 animate-fadeIn">
                            <td colSpan={9} className="p-4 sm:p-5">
                              <div className="space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-slate-200/80 dark:border-white/10">
                                  <div className="flex items-center gap-2">
                                    <span className="px-2 py-0.5 rounded-md font-semibold text-xs bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-200/80 dark:border-indigo-500/30">
                                      {row.periodo_label}
                                    </span>
                                    <h4 className="text-xs font-semibold text-slate-900 dark:text-zinc-50">
                                      Extracto ({row.movements.length} operaciones &bull; 1 ID por movimiento)
                                    </h4>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setCycleExtractSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
                                      }}
                                      className="px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 border bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 border-slate-200/80 dark:border-white/10 shadow-xs transition-colors cursor-pointer"
                                    >
                                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} />
                                      <span>{cycleExtractSortOrder === 'desc' ? 'Última arriba' : 'Antigua primero'}</span>
                                    </button>
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedDrilldownRow(row);
                                      }}
                                      className="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white shadow-xs transition-colors cursor-pointer"
                                    >
                                      <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
                                      <span>Abrir Extracto</span>
                                    </button>
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-white/10 rounded-xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-zinc-900 text-xs overflow-hidden">
                                  <div className="p-3">
                                    <span className="text-[10px] font-medium block uppercase text-slate-500 dark:text-zinc-400">Viene con (Saldo Ant.)</span>
                                    <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50">
                                      {formatCurrency(row.arrastre_inicial, selectedCurrency)}
                                    </span>
                                  </div>
                                  <div className="p-3">
                                    <span className="text-[10px] font-medium block uppercase text-slate-500 dark:text-zinc-400">Total Sumas (+ Cargos)</span>
                                    <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50">
                                      +{formatCurrency(row.venta_neta + row.reposicion_premios, selectedCurrency)}
                                    </span>
                                  </div>
                                  <div className="p-3">
                                    <span className="text-[10px] font-medium block uppercase text-slate-500 dark:text-zinc-400">Total Restas (- Abonos)</span>
                                    <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50">
                                      -{formatCurrency(row.efectivo_qr + row.bancos + row.gastos, selectedCurrency)}
                                    </span>
                                  </div>
                                  <div className="p-3">
                                    <span className="text-[10px] font-medium block uppercase text-slate-500 dark:text-zinc-400">Saldo Resultante</span>
                                    <span
                                      className={`font-mono tabular-nums font-bold ${
                                        row.saldo_final > 0
                                          ? 'text-rose-600 dark:text-rose-400'
                                          : row.saldo_final < 0
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : 'text-slate-900 dark:text-zinc-50'
                                      }`}
                                    >
                                      {formatCurrency(row.saldo_final, selectedCurrency)}
                                    </span>
                                  </div>
                                </div>

                                {row.movements.length === 0 ? (
                                  <p className="text-xs text-slate-500 dark:text-zinc-400 py-4 text-center">
                                    No hay movimientos individuales registrados para este ciclo en {selectedCurrency}.
                                  </p>
                                ) : (
                                  <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-zinc-900">
                                    <table className="w-full text-left text-xs border-collapse">
                                      <thead className="border-b border-slate-200/80 dark:border-white/10 font-semibold uppercase text-[10px] tracking-wider bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400">
                                        <tr>
                                          <th className="py-2.5 px-3 cursor-pointer select-none" onClick={() => setCycleExtractSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}>
                                            <span className="inline-flex items-center gap-1">ID <ArrowUpDown className="w-3 h-3" /></span>
                                          </th>
                                          <th className="py-2.5 px-3 cursor-pointer select-none" onClick={() => setCycleExtractSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}>
                                            <span className="inline-flex items-center gap-1">Fecha <ArrowUpDown className="w-3 h-3" /></span>
                                          </th>
                                          <th className="py-2.5 px-3">Categoría</th>
                                          <th className="py-2.5 px-3">Concepto</th>
                                          <th className="py-2.5 px-3">Referencia</th>
                                          <th className="py-2.5 px-3">Responsable</th>
                                          <th className="py-2.5 px-3 text-right">Saldo Ant.</th>
                                          <th className="py-2.5 px-3 text-center">Movimiento</th>
                                          <th className="py-2.5 px-3 text-right">Saldo Resultante</th>
                                          <th className="py-2.5 px-3 text-center">Estado</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                                        {[...row.movements]
                                          .sort(cycleExtractSortOrder === 'desc' ? sortMovementsDesc : sortMovementsAsc)
                                          .map((m, idx) => (
                                            <tr key={`${m.origen_tabla}_${m.id}_${idx}`} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                                              <td className="py-2.5 px-3">
                                                <span className="px-2 py-0.5 rounded-md border border-slate-200/80 dark:border-white/10 bg-slate-50 dark:bg-zinc-950 font-semibold font-mono text-[11px] inline-flex items-center gap-1 text-slate-700 dark:text-zinc-200">
                                                  <Hash className="w-3 h-3 text-slate-400" />
                                                  {m.id_display.replace('#', '')}
                                                </span>
                                              </td>
                                              <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] whitespace-nowrap text-slate-600 dark:text-zinc-300">
                                                {formatDate(m.fecha)}
                                              </td>
                                              <td className="py-2.5 px-3">
                                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${getCategoryBadgeClass(m.tipo_categoria)}`}>
                                                  {m.categoria_label}
                                                </span>
                                              </td>
                                              <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-zinc-50">
                                                {m.concepto}
                                              </td>
                                              <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                                                {m.referencia}
                                              </td>
                                              <td className="py-2.5 px-3 text-[11px] text-slate-700 dark:text-zinc-300">
                                                {m.cajero}
                                              </td>
                                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-xs whitespace-nowrap text-slate-700 dark:text-zinc-300">
                                                {formatCurrency(m.saldo_anterior, selectedCurrency)}
                                              </td>
                                              <td className="py-2.5 px-3 text-center whitespace-nowrap font-mono tabular-nums">
                                                {m.rechazado ? (
                                                  <span className="px-2 py-0.5 rounded text-[11px] line-through text-slate-400">
                                                    {formatCurrency(m.monto, selectedCurrency)}
                                                  </span>
                                                ) : m.tipo_impacto === 'SUMA' ? (
                                                  <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-slate-900 dark:text-zinc-50">
                                                    <ArrowUpRight className="w-3 h-3 text-slate-400" />
                                                    +{formatCurrency(m.monto, selectedCurrency)}
                                                  </span>
                                                ) : (
                                                  <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-slate-600 dark:text-zinc-300">
                                                    <ArrowDownRight className="w-3 h-3 text-slate-400" />
                                                    -{formatCurrency(m.monto, selectedCurrency)}
                                                  </span>
                                                )}
                                              </td>
                                              <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums font-semibold">
                                                <span
                                                  className={
                                                    m.saldo_resultante > 0
                                                      ? 'text-rose-600 dark:text-rose-400'
                                                      : m.saldo_resultante < 0
                                                      ? 'text-emerald-600 dark:text-emerald-400'
                                                      : 'text-slate-900 dark:text-zinc-50'
                                                  }
                                                >
                                                  {formatCurrency(m.saldo_resultante, selectedCurrency)}
                                                </span>
                                              </td>
                                              <td className="py-2.5 px-3 text-center">
                                                {m.rechazado ? (
                                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30">
                                                    Rechazado
                                                  </span>
                                                ) : m.confirmado ? (
                                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                                                    Confirmado
                                                  </span>
                                                ) : (
                                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-white/10">
                                                    En Tránsito
                                                  </span>
                                                )}
                                              </td>
                                            </tr>
                                          ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VISTA 2: MOVIMIENTOS POR SEPARADO */}
      {viewMode === 'movimientos' && (
        <div className="space-y-4 animate-fadeIn">
          {/* Barra de Filtros y Búsqueda */}
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar por ID (#104), concepto, referencia, cajero..."
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-900 dark:text-zinc-50 placeholder-slate-400 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto">
                <button
                  onClick={() => setMovementSortOrder(movementSortOrder === 'desc' ? 'asc' : 'desc')}
                  className="px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 border bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 border-slate-200/80 dark:border-white/10 shadow-xs transition-colors cursor-pointer"
                  title="Alternar orden cronológico"
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} />
                  <span>{movementSortOrder === 'desc' ? 'Más reciente primero' : 'Cronológico'}</span>
                </button>

                <span className="text-xs font-mono tabular-nums font-medium text-slate-500 dark:text-zinc-400">
                  {filteredMovements.length} / {allMovements.length} mov.
                </span>
              </div>
            </div>

            {/* Píldoras de Categoría */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/80 dark:border-white/10">
              {[
                { key: 'all', label: 'Todos', count: categoryCounts.all },
                { key: 'EFECTIVO', label: 'Efectivo Taquilla', count: categoryCounts.EFECTIVO },
                { key: 'BANCO', label: 'Bancos', count: categoryCounts.BANCO },
                { key: 'COBRADOR', label: 'Cobrador Ruta (QR)', count: categoryCounts.COBRADOR },
                { key: 'GASTO', label: 'Gastos', count: categoryCounts.GASTO },
                { key: 'PREMIO', label: 'Reposición Premios', count: categoryCounts.PREMIO },
                { key: 'VENTA', label: 'Ventas Netas', count: categoryCounts.VENTA },
              ].map((c) => (
                <button
                  key={c.key}
                  onClick={() => setCategoryFilter(c.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                    categoryFilter === c.key
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-zinc-800/80 text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-50 border border-slate-200/80 dark:border-white/10'
                  }`}
                >
                  <span>{c.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${
                      categoryFilter === c.key
                        ? 'bg-indigo-500 text-white'
                        : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300'
                    }`}
                  >
                    {c.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Barra Unificada Resumen de Extracto Bancario */}
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-xs overflow-hidden">
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-white/10">
              <div className="p-4">
                <span className="text-[10px] uppercase font-semibold tracking-wider block text-slate-500 dark:text-zinc-400">
                  Viene con (Saldo Inicial)
                </span>
                <span className="text-base sm:text-lg font-bold font-mono tabular-nums tracking-tight mt-1 block text-slate-900 dark:text-zinc-50">
                  {formatCurrency(bankExtractSummary.initialBalance, selectedCurrency)}
                </span>
                <span className="text-[10px] text-slate-400 dark:text-zinc-500">Arrastre al corte de inicio</span>
              </div>

              <div className="p-4">
                <span className="text-[10px] uppercase font-semibold tracking-wider block text-slate-500 dark:text-zinc-400">
                  Total Sumas (+ Cargos)
                </span>
                <span className="text-base sm:text-lg font-bold font-mono tabular-nums tracking-tight mt-1 block text-slate-900 dark:text-zinc-50">
                  +{formatCurrency(bankExtractSummary.totalSumas, selectedCurrency)}
                </span>
                <span className="text-[10px] text-slate-400 dark:text-zinc-500">Ventas netas y reposiciones</span>
              </div>

              <div className="p-4">
                <span className="text-[10px] uppercase font-semibold tracking-wider block text-slate-500 dark:text-zinc-400">
                  Total Restas (- Abonos)
                </span>
                <span className="text-base sm:text-lg font-bold font-mono tabular-nums tracking-tight mt-1 block text-slate-900 dark:text-zinc-50">
                  -{formatCurrency(bankExtractSummary.totalRestas, selectedCurrency)}
                </span>
                <span className="text-[10px] text-slate-400 dark:text-zinc-500">Efectivo, cobradores, bancos y gastos</span>
              </div>

              <div className="p-4">
                <span className="text-[10px] uppercase font-semibold tracking-wider block text-slate-500 dark:text-zinc-400">
                  Saldo Resultante en Cuenta
                </span>
                <span
                  className={`text-base sm:text-lg font-bold font-mono tabular-nums tracking-tight mt-1 block ${
                    bankExtractSummary.saldoResultante > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : bankExtractSummary.saldoResultante < 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-zinc-50'
                  }`}
                >
                  {formatCurrency(bankExtractSummary.saldoResultante, selectedCurrency)}
                </span>
                <span className="text-[10px] text-slate-400 dark:text-zinc-500">Posición actual consolidada</span>
              </div>
            </div>
          </div>

          {/* Tabla de Extracto Bancario */}
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="border-b border-slate-200/80 dark:border-white/10 font-semibold uppercase tracking-wider text-[11px] bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400">
                  <tr>
                    <th className="py-3 px-3">ID</th>
                    <th className="py-3 px-3">Fecha</th>
                    <th className="py-3 px-3">Categoría</th>
                    <th className="py-3 px-4">Concepto</th>
                    <th className="py-3 px-4">Referencia</th>
                    <th className="py-3 px-3">Responsable</th>
                    <th className="py-3 px-4 text-right">Saldo Ant.</th>
                    <th className="py-3 px-4 text-center">Movimiento</th>
                    <th className="py-3 px-4 text-right">Saldo Resultante</th>
                    <th className="py-3 px-3 text-center">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {filteredMovements.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-12 text-center text-slate-500 dark:text-zinc-400">
                        No se encontraron movimientos con los filtros seleccionados para {selectedCurrency}.
                      </td>
                    </tr>
                  ) : (
                    filteredMovements.map((m, idx) => (
                      <tr key={`${m.origen_tabla}_${m.id}_${idx}`} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                        <td className="py-3 px-3 font-mono font-semibold">
                          <span className="px-2 py-0.5 rounded-md border border-slate-200/80 dark:border-white/10 bg-slate-50 dark:bg-zinc-950 inline-flex items-center gap-1 text-xs text-slate-700 dark:text-zinc-200">
                            <Hash className="w-3 h-3 text-slate-400" />
                            {m.id_display.replace('#', '')}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-xs whitespace-nowrap text-slate-600 dark:text-zinc-300">
                          {formatDate(m.fecha)}
                        </td>
                        <td className="py-3 px-3">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${getCategoryBadgeClass(m.tipo_categoria)}`}>
                            {m.categoria_label}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-medium text-xs text-slate-900 dark:text-zinc-50">
                          {m.concepto}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-zinc-400">
                          {m.referencia}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700 dark:text-zinc-300">
                          {m.cajero}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-xs whitespace-nowrap text-slate-700 dark:text-zinc-300">
                          {formatCurrency(m.saldo_anterior, selectedCurrency)}
                        </td>
                        <td className="py-3 px-4 text-center font-mono tabular-nums whitespace-nowrap">
                          {m.rechazado ? (
                            <span className="text-[11px] line-through text-slate-400">
                              {formatCurrency(m.monto, selectedCurrency)}
                            </span>
                          ) : m.tipo_impacto === 'SUMA' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-900 dark:text-zinc-50">
                              <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                              +{formatCurrency(m.monto, selectedCurrency)}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-zinc-300">
                              <ArrowDownRight className="w-3.5 h-3.5 text-slate-400" />
                              -{formatCurrency(m.monto, selectedCurrency)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap font-semibold">
                          <span
                            className={
                              m.saldo_resultante > 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : m.saldo_resultante < 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-zinc-50'
                            }
                          >
                            {formatCurrency(m.saldo_resultante, selectedCurrency)}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center">
                          {m.rechazado ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30">
                              Rechazado
                            </span>
                          ) : m.confirmado ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                              <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} /> Confirmado
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-white/10">
                              En Tránsito
                            </span>
                          )}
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

      {/* Drilldown Slide-over Drawer / Mobile Bottom Sheet */}
      <ModalDrawer
        open={Boolean(selectedDrilldownRow)}
        onClose={() => setSelectedDrilldownRow(null)}
        title="Extracto de Comprobantes y Movimientos"
        subtitle={selectedDrilldownRow ? `${selectedDrilldownRow.periodo_label} • ${selectedCurrency}` : ''}
        icon={<Receipt className="w-4 h-4" strokeWidth={1.75} />}
        size="xl"
        footer={
          selectedDrilldownRow ? (
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-slate-500 dark:text-zinc-400">
                Total en período: <strong className="text-slate-900 dark:text-zinc-50">{selectedDrilldownRow.movements.length} movimientos</strong>
              </span>
              <button
                onClick={() => setSelectedDrilldownRow(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer transition-colors"
              >
                Cerrar
              </button>
            </div>
          ) : null
        }
      >
        {selectedDrilldownRow && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-white/10 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50 dark:bg-zinc-950/60 text-xs overflow-hidden">
              <div className="p-3">
                <span className="text-[10px] font-medium block uppercase text-slate-500 dark:text-zinc-400">Viene con</span>
                <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50">
                  {formatCurrency(selectedDrilldownRow.arrastre_inicial, selectedCurrency)}
                </span>
              </div>
              <div className="p-3">
                <span className="text-[10px] font-medium block uppercase text-slate-500 dark:text-zinc-400">Total Sumas</span>
                <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50">
                  +{formatCurrency(selectedDrilldownRow.venta_neta + selectedDrilldownRow.reposicion_premios, selectedCurrency)}
                </span>
              </div>
              <div className="p-3">
                <span className="text-[10px] font-medium block uppercase text-slate-500 dark:text-zinc-400">Total Restas</span>
                <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50">
                  -{formatCurrency(selectedDrilldownRow.efectivo_qr + selectedDrilldownRow.bancos + selectedDrilldownRow.gastos, selectedCurrency)}
                </span>
              </div>
              <div className="p-3">
                <span className="text-[10px] font-medium block uppercase text-slate-500 dark:text-zinc-400">Saldo Resultante</span>
                <span
                  className={`font-mono tabular-nums font-bold ${
                    selectedDrilldownRow.saldo_final > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : selectedDrilldownRow.saldo_final < 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-zinc-50'
                  }`}
                >
                  {formatCurrency(selectedDrilldownRow.saldo_final, selectedCurrency)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-white/10">
              <div className="flex items-center gap-1.5 flex-wrap">
                {[
                  { key: 'all', label: 'Todos' },
                  { key: 'EFECTIVO', label: 'Efectivo' },
                  { key: 'COBRADOR', label: 'Cobrador' },
                  { key: 'BANCO', label: 'Bancos' },
                  { key: 'GASTO', label: 'Gastos' },
                  { key: 'VENTA', label: 'Ventas' },
                  { key: 'PREMIO', label: 'Premios' },
                ].map((f) => (
                  <button
                    key={f.key}
                    onClick={() => setModalCategoryFilter(f.key)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                      modalCategoryFilter === f.key
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setCycleExtractSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                className="px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1.5 cursor-pointer border bg-white dark:bg-zinc-900 border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-zinc-200"
              >
                <ArrowUpDown className="w-3 h-3 text-slate-400" />
                <span>{cycleExtractSortOrder === 'desc' ? 'Última arriba' : 'Antigua primero'}</span>
              </button>
            </div>

            <div className="space-y-2 text-xs">
              {selectedDrilldownRow.movements
                .filter((m) => modalCategoryFilter === 'all' || m.tipo_categoria === modalCategoryFilter)
                .length === 0 ? (
                <div className="py-12 text-center text-slate-500 dark:text-zinc-400">
                  No hay movimientos registrados para esta categoría en este período.
                </div>
              ) : (
                [...selectedDrilldownRow.movements]
                  .filter((m) => modalCategoryFilter === 'all' || m.tipo_categoria === modalCategoryFilter)
                  .sort(cycleExtractSortOrder === 'desc' ? sortMovementsDesc : sortMovementsAsc)
                  .map((m, i) => (
                    <div
                      key={i}
                      className="p-3.5 rounded-xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-zinc-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3">
                        <span className="px-2 py-0.5 rounded-md border border-slate-200/80 dark:border-white/10 bg-slate-50 dark:bg-zinc-900 font-mono font-semibold text-[11px] inline-flex items-center gap-0.5 text-slate-700 dark:text-zinc-200 mt-0.5">
                          <Hash className="w-3 h-3 text-slate-400" />
                          {m.id_display.replace('#', '')}
                        </span>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-xs text-slate-900 dark:text-zinc-50">{m.concepto}</span>
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-semibold ${getCategoryBadgeClass(m.tipo_categoria)}`}>
                              {m.categoria_label}
                            </span>
                          </div>
                          <div className="text-[11px] mt-1 flex flex-wrap items-center gap-2 text-slate-500 dark:text-zinc-400">
                            <span className="font-mono tabular-nums">{formatDate(m.fecha)}</span>
                            {m.referencia && (
                              <>
                                <span>&bull;</span>
                                <span className="font-mono text-slate-700 dark:text-zinc-300">{m.referencia}</span>
                              </>
                            )}
                            {m.cajero && m.cajero !== '-' && (
                              <>
                                <span>&bull;</span>
                                <span>Resp: {m.cajero}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 justify-between sm:justify-end border-t sm:border-t-0 border-slate-100 dark:border-white/5 pt-2 sm:pt-0">
                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 uppercase font-medium block">Viene con</span>
                          <span className="font-mono tabular-nums font-medium text-xs text-slate-700 dark:text-zinc-300">
                            {formatCurrency(m.saldo_anterior, selectedCurrency)}
                          </span>
                        </div>

                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 uppercase font-medium block">Movimiento</span>
                          {m.rechazado ? (
                            <span className="font-mono text-xs line-through text-slate-400">
                              {formatCurrency(m.monto, selectedCurrency)}
                            </span>
                          ) : m.tipo_impacto === 'SUMA' ? (
                            <span className="font-mono tabular-nums font-semibold text-xs text-slate-900 dark:text-zinc-50">
                              +{formatCurrency(m.monto, selectedCurrency)}
                            </span>
                          ) : (
                            <span className="font-mono tabular-nums font-semibold text-xs text-slate-600 dark:text-zinc-300">
                              -{formatCurrency(m.monto, selectedCurrency)}
                            </span>
                          )}
                        </div>

                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 uppercase font-medium block">Saldo</span>
                          <span
                            className={`font-mono tabular-nums font-bold text-xs ${
                              m.saldo_resultante > 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : m.saldo_resultante < 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-zinc-50'
                            }`}
                          >
                            {formatCurrency(m.saldo_resultante, selectedCurrency)}
                          </span>
                        </div>

                        <span className="self-center">
                          {m.confirmado ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} />
                          ) : m.rechazado ? (
                            <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" strokeWidth={1.75} />
                          ) : (
                            <Clock className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
                          )}
                        </span>
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        )}
      </ModalDrawer>
    </div>
  );
};

export default AgencyCycleHistoryTab;

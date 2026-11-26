import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import type { BankPayment } from '../../types';
import { formatCurrency, getTodayDateString, formatTime, formatMoney, normalizarMoneda } from '../../utils/formatters';
import {
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Building2,
  Search,
  Truck,
  Wallet,
  Users,
  AlertCircle,
  Copy,
  Check,
  X,
  CreditCard,
  Trash2,
  Ban,
  Landmark,
  KeyRound,
  Calendar,
  User as UserIcon,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface AgencySummary {
  agencia: string;
  totalVentas: number;
  totalPremios: number;
  totalGastos: number;
  totalBanco: number;
  saldoEstimado: number;
  cerrado: boolean;
}

interface Cobrador {
  id: number;
  nombre: string;
  usuario: string;
  user_id?: string;
  activo?: boolean;
}

interface CajeroPaymentRow {
  id: number;
  fecha: string;
  agencia: string;
  nombre_agency?: string;
  cajero_id?: string;
  user_id?: string;
  cajero?: string;
  nombre_cajero?: string;
  tipo_pago: string;
  monto: number;
  moneda: string;
  confirmado: boolean;
  confirmado_supervisor: boolean;
  supervisor_nombre?: string;
  fecha_confirmacion_supervisor?: string;
  rechazado?: boolean;
  motivo_rechazo?: string;
  qr_token?: string;
  cobrador_id?: number;
  cobrador_nombre?: string;
  estado?: string;
  fecha_escaneo_cobrador?: string;
  liquidado_admin?: boolean;
  fecha_liquidacion_admin?: string;
  created_at?: string;
}

interface CustodiaMetrics {
  balance: number;
  entradas: number;
  entregas: number;
  pendientes: number;
}

export const SupervisorBoard: React.FC = () => {
  const { user, agency, systemCycle, assignedCurrencies } = useAuth();
  const agencyName = agency?.nombre_agencia || '';
  const supervisorName = user?.nombre || user?.usuario || 'Supervisor';
  const isGrupo = user?.rol === 'grupo';

  // Subpestañas del panel de supervisión
  const [activeTab, setActiveTab] = useState<'efectivo' | 'confirmaciones' | 'bancos' | 'agencias'>('efectivo');

  // Filtro de fecha (por defecto hoy o ciclo hasta)
  const defaultDate = systemCycle?.hasta || getTodayDateString();
  const [fecha, setFecha] = useState(defaultDate);
  const [loading, setLoading] = useState(false);

  // Árbol de Agencias Hijas para Rol Grupo
  const [groupAgencies, setGroupAgencies] = useState<{ id: string | number; nombre_agencia: string }[]>([]);
  const [selectedGroupAgency, setSelectedGroupAgency] = useState<string>('all');
  const [agenciaEntrega, setAgenciaEntrega] = useState<string>('');

  // 1. Datos de Custodia y Arqueo
  const [cobradoresList, setCobradoresList] = useState<Cobrador[]>([]);
  const [cashiersList, setCashiersList] = useState<{ id: string; nombre: string }[]>([]);
  const [custodiaMetrics, setCustodiaMetrics] = useState<Record<string, CustodiaMetrics>>({});
  const [entregasCobrador, setEntregasCobrador] = useState<CajeroPaymentRow[]>([]);
  
  // 2. Datos de Confirmaciones de Cajeros
  const [cajeroPayments, setCajeroPayments] = useState<CajeroPaymentRow[]>([]);
  const [filtroCajero, setFiltroCajero] = useState<string>('all');
  const [filtroEstadoCajero, setFiltroEstadoCajero] = useState<'todos' | 'pendientes' | 'confirmados'>('pendientes');

  // 3. Formulario de Entrega a Cobrador
  const [selectedCobradorId, setSelectedCobradorId] = useState<string>('');
  const [monedaEntrega, setMonedaEntrega] = useState<string>(assignedCurrencies[0] || 'COP');
  const [montoEntrega, setMontoEntrega] = useState<number | ''>('');
  const [notaEntrega, setNotaEntrega] = useState<string>('');
  const [submittingEntrega, setSubmittingEntrega] = useState(false);
  const [entregaMsg, setEntregaMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Cargar agencias hijas si el rol es 'grupo'
  useEffect(() => {
    if (!isGrupo) return;
    const fetchGroupAgencies = async () => {
      try {
        const grpId = user?.grupo_id || agency?.grupo_id;
        const grpNom = user?.grupo_nombre || agency?.grupo_nombre || user?.nombre || '';
        let q = supabase.table('agencias').select('id, nombre_agencia, grupo_id, grupo_nombre');
        if (grpId) {
          q = q.or(`grupo_id.eq.${grpId},grupo_nombre.ilike.${grpNom}`);
        } else if (grpNom) {
          q = q.ilike('grupo_nombre', grpNom);
        }
        const { data, error } = await q;
        if (!error && data && data.length > 0) {
          setGroupAgencies(data);
          setAgenciaEntrega(data[0].nombre_agencia);
        }
      } catch (e) {
        console.error('Error fetching group agencies:', e);
      }
    };
    fetchGroupAgencies();
  }, [isGrupo, user?.grupo_id, user?.grupo_nombre, user?.nombre, agency?.grupo_id, agency?.grupo_nombre]);

  // 4. Voucher PIN Activo para dictar al cobrador
  const [activePinVoucher, setActivePinVoucher] = useState<{
    pin: string;
    cobradorNombre: string;
    monto: number;
    moneda: string;
    fecha: string;
    agencia: string;
  } | null>(null);
  const [copiedPin, setCopiedPin] = useState(false);
  const [processingEntregaId, setProcessingEntregaId] = useState<number | null>(null);

  // 5. Transferencias Bancarias
  const [pendingTransfers, setPendingTransfers] = useState<BankPayment[]>([]);
  const [filtroRangoBancos, setFiltroRangoBancos] = useState<'fecha' | 'ciclo'>('ciclo');
  const [processingId, setProcessingId] = useState<number | null>(null);

  // 6. Resumen de Agencias
  const [agencySummaries, setAgencySummaries] = useState<AgencySummary[]>([]);
  const [searchTerm, setSearchTerm] = useState('');

  // Sincronizar moneda por defecto cuando se cargan las monedas asignadas
  useEffect(() => {
    if (assignedCurrencies.length > 0 && !assignedCurrencies.includes(monedaEntrega)) {
      setMonedaEntrega(assignedCurrencies[0]);
    }
  }, [assignedCurrencies, monedaEntrega]);

  // Cargar lista de cobradores activos y cajeros de la agencia
  useEffect(() => {
    const fetchAuxData = async () => {
      try {
        // Cobradores activos
        const { data: cobs } = await supabase
          .table('cda_cobradores')
          .select('id, nombre, usuario, activo')
          .eq('activo', true)
          .order('nombre', { ascending: true });
        
        if (cobs && cobs.length > 0) {
          setCobradoresList(cobs);
          setSelectedCobradorId(String(cobs[0].id));
        }

        // Cajeros de la agencia o de las agencias del grupo
        let list: { id: string; nombre: string }[] = [];
        if (isGrupo && groupAgencies.length > 0) {
          const agIds = groupAgencies.map((a) => a.id);
          const { data: cajs } = await supabase
            .table('taquilla_usuarios')
            .select('id, usuario, nombre_cajero, rol, agencia_id')
            .eq('rol', 'cajero')
            .in('agencia_id', agIds);
          list = (cajs || []).map((c: any) => ({
            id: String(c.id),
            nombre: c.nombre_cajero || c.usuario,
          }));
        } else {
          let qCaj = supabase
            .table('taquilla_usuarios')
            .select('id, usuario, nombre_cajero, rol')
            .eq('rol', 'cajero');

          if (agency?.id) {
            qCaj = qCaj.eq('agencia_id', agency.id);
          }

          const { data: cajs } = await qCaj;
          list = (cajs || []).map((c: any) => ({
            id: String(c.id),
            nombre: c.nombre_cajero || c.usuario,
          }));

          if (list.length === 0 && agency?.usuario_taquilla) {
            list.push({
              id: 'taquilla',
              nombre: agency.usuario_taquilla,
            });
          }
        }

        setCashiersList(list);
      } catch (err) {
        console.error('Error fetching auxiliary supervisor data:', err);
      }
    };

    fetchAuxData();
  }, [agency?.id, agency?.usuario_taquilla, isGrupo, groupAgencies]);

  // Helper para resolver el nombre del cajero asignado
  const resolveCajeroName = useCallback(
    (cajeroId?: string | number | null, fallbackName?: string | null) => {
      if (cajeroId !== undefined && cajeroId !== null) {
        const found = cashiersList.find((c) => String(c.id) === String(cajeroId));
        if (found?.nombre) return found.nombre;
      }
      if (
        fallbackName &&
        fallbackName.toLowerCase() !== 'cajero' &&
        fallbackName.toLowerCase() !== 'taquilla'
      ) {
        return fallbackName;
      }
      return agency?.usuario_taquilla || 'Cajero';
    },
    [cashiersList, agency?.usuario_taquilla]
  );

  // Nombres de agencias autorizadas para consulta (Aislamiento por Rol Grupo o Supervisor)
  const targetAgencyNames = useMemo(() => {
    if (isGrupo) {
      if (selectedGroupAgency !== 'all') return [selectedGroupAgency.trim().toUpperCase()];
      return groupAgencies.map((a) => a.nombre_agencia.trim().toUpperCase()).filter(Boolean);
    }
    return agencyName ? [agencyName.trim().toUpperCase()] : [];
  }, [isGrupo, selectedGroupAgency, groupAgencies, agencyName]);

  // Cargar todos los datos del panel de supervisión (estrictamente acotado a la agencia o árbol de grupo)
  const fetchSupervisorData = useCallback(async () => {
    setLoading(true);
    setEntregaMsg(null);
    try {
      // 1. Fetch pagos diarios de taquilla (entregas de cajeros y entregas a cobrador)
      let qPagos = supabase
        .table('cda_pagos_diarios')
        .select('*')
        .order('id', { ascending: false });

      if (!isGrupo && agencyName) {
        qPagos = qPagos.or(`agencia.ilike.${agencyName.trim()},nombre_agency.ilike.${agencyName.trim()}`);
      }
      const { data: pagosData } = await qPagos;

      // 3. Separar entregas a cobrador vs entregas de efectivo de cajeros asignados
      const rawPagos: CajeroPaymentRow[] = ((pagosData || []) as CajeroPaymentRow[]).filter((p) => {
        if (targetAgencyNames.length === 0) return true;
        const agStr = (p.agencia || '').trim().toUpperCase();
        const nomStr = (p.nombre_agency || '').trim().toUpperCase();
        const matchAg = targetAgencyNames.includes(agStr) || targetAgencyNames.includes(nomStr);
        const matchCaj = Boolean(p.cajero_id && cashiersList.some((c) => String(c.id) === String(p.cajero_id)));
        return matchAg || matchCaj;
      });
      
      const cobradorRows = rawPagos.filter((p) => 
        (p.tipo_pago && p.tipo_pago.toUpperCase().includes('COBRADOR')) || Boolean(p.qr_token)
      );
      setEntregasCobrador(cobradorRows);

      // Solo entregas de efectivo de cajeros a supervisor (excluyendo transferencias bancarias y cobrador)
      const cajeroRows = rawPagos.filter((p) => {
        const isCobrador = (p.tipo_pago && p.tipo_pago.toUpperCase().includes('COBRADOR')) || Boolean(p.qr_token);
        if (isCobrador) return false;
        const tipoP = (p.tipo_pago || '').toUpperCase();
        return tipoP.includes('SUPERVISOR') || tipoP.includes('EFECTIVO');
      });
      setCajeroPayments(cajeroRows);

      // 4. Calcular métricas operativas por moneda estrictamente dentro del ciclo activo
      const metrics: Record<string, CustodiaMetrics> = {};
      const allDetectedCurrencies = new Set<string>(assignedCurrencies);
      cajeroRows.forEach((p) => { if (p.moneda) allDetectedCurrencies.add(normalizarMoneda(p.moneda)); });
      cobradorRows.forEach((p) => { if (p.moneda) allDetectedCurrencies.add(normalizarMoneda(p.moneda)); });
      if (allDetectedCurrencies.size === 0) {
        allDetectedCurrencies.add('BS');
        allDetectedCurrencies.add('USD');
        allDetectedCurrencies.add('COP');
      }
      const monedasToCheck = Array.from(allDetectedCurrencies);
      
      monedasToCheck.forEach((m) => {
        metrics[m] = { balance: 0, entradas: 0, entregas: 0, pendientes: 0 };
      });

      const cycleDesde = systemCycle?.desde || '';
      const cycleHasta = systemCycle?.hasta || '';

      // Entradas de cajeros en el ciclo (confirmadas vs pendientes)
      cajeroRows.forEach((p) => {
        const fStr = String(p.fecha || p.created_at || '').slice(0, 10);
        const inCycle = !cycleDesde || (fStr >= cycleDesde && fStr <= (cycleHasta || fStr));
        if (!inCycle || p.rechazado) return;

        const mon = normalizarMoneda(p.moneda || assignedCurrencies[0] || 'BS');
        if (!metrics[mon]) metrics[mon] = { balance: 0, entradas: 0, entregas: 0, pendientes: 0 };
        const mto = Number(p.monto) || 0;

        if (p.confirmado_supervisor || p.confirmado) {
          metrics[mon].entradas += mto;
          metrics[mon].balance += mto;
        } else {
          metrics[mon].pendientes += mto;
        }
      });

      // Entregas físicas a cobradores con PIN en el ciclo (movimientos independientes)
      cobradorRows.forEach((p) => {
        const fStr = String(p.fecha || p.created_at || '').slice(0, 10);
        const inCycle = !cycleDesde || (fStr >= cycleDesde && fStr <= (cycleHasta || fStr));
        if (!inCycle || p.rechazado) return;

        const mon = normalizarMoneda(p.moneda || assignedCurrencies[0] || 'BS');
        if (!metrics[mon]) metrics[mon] = { balance: 0, entradas: 0, entregas: 0, pendientes: 0 };
        const mto = Number(p.monto) || 0;

        metrics[mon].entregas += mto;
      });

      setCustodiaMetrics(metrics);

      // 5. Fetch transferencias bancarias (filtradas estrictamente por la agencia o árbol de grupo)
      let qBancos = supabase
        .table('cda_pagos_bancarios')
        .select('*')
        .order('id', { ascending: false });

      if (!isGrupo && agencyName) {
        qBancos = qBancos.ilike('agencia', agencyName.trim());
      }

      if (filtroRangoBancos === 'fecha' && fecha) {
        qBancos = qBancos.eq('fecha', fecha);
      } else if (filtroRangoBancos === 'ciclo' && systemCycle?.desde && systemCycle?.hasta) {
        qBancos = qBancos.gte('fecha', systemCycle.desde).lte('fecha', systemCycle.hasta);
      }

      const { data: bData } = await qBancos;

      // Doble filtro en memoria para garantizar aislamiento total
      const scopedTransfers = ((bData || []) as BankPayment[]).filter((t) => {
        if (targetAgencyNames.length === 0) return true;
        const matchAg = targetAgencyNames.includes((t.agencia || '').trim().toUpperCase());
        const matchCaj = Boolean(t.cajero_id && cashiersList.some((c) => String(c.id) === String(t.cajero_id)));
        return matchAg || matchCaj;
      });
      setPendingTransfers(scopedTransfers);

      // 6. Fetch datos de agencias y cierres (si es supervisor o grupo, acotado a su jurisdicción)
      let qSales = supabase
        .table('cda_reportes_diarios')
        .select('nombre_agency, monto_venta, comision, monto_premios, cerrado')
        .eq('fecha', fecha);

      let qGastos = supabase
        .table('cda_gastos_diarios')
        .select('agencia, nombre_agency, monto')
        .eq('fecha', fecha);

      let qSaldo = supabase
        .table('saldo_taquilla')
        .select('nombre_agency, saldo_restante')
        .eq('fecha', fecha);

      if (user?.rol === 'supervisor' && agencyName) {
        qSales = qSales.ilike('nombre_agency', agencyName.trim());
        qGastos = qGastos.or(`agencia.ilike.${agencyName.trim()},nombre_agency.ilike.${agencyName.trim()}`);
        qSaldo = qSaldo.ilike('nombre_agency', agencyName.trim());
      }

      const { data: sData } = await qSales;
      const { data: gData } = await qGastos;
      const { data: saldoData } = await qSaldo;

      const mapAgencies: Record<string, AgencySummary> = {};

      (sData || []).forEach((row: any) => {
        const ag = row.nombre_agency || 'Sin Agencia';
        if (!mapAgencies[ag]) {
          mapAgencies[ag] = {
            agencia: ag,
            totalVentas: 0,
            totalPremios: 0,
            totalGastos: 0,
            totalBanco: 0,
            saldoEstimado: 0,
            cerrado: Boolean(row.cerrado),
          };
        }
        const venta = Number(row.monto_venta) || 0;
        const comision = Number(row.comision) || 0;
        mapAgencies[ag].totalVentas += (venta - comision);
        mapAgencies[ag].totalPremios += Number(row.monto_premios) || 0;
        if (row.cerrado) mapAgencies[ag].cerrado = true;
      });

      (gData || []).forEach((row: any) => {
        const ag = row.agencia || row.nombre_agency || 'Sin Agencia';
        if (!mapAgencies[ag]) {
          mapAgencies[ag] = {
            agencia: ag,
            totalVentas: 0,
            totalPremios: 0,
            totalGastos: 0,
            totalBanco: 0,
            saldoEstimado: 0,
            cerrado: false,
          };
        }
        mapAgencies[ag].totalGastos += Number(row.monto) || 0;
      });

      (scopedTransfers || []).forEach((row: any) => {
        const ag = row.agencia || 'Sin Agencia';
        if (!mapAgencies[ag]) {
          mapAgencies[ag] = {
            agencia: ag,
            totalVentas: 0,
            totalPremios: 0,
            totalGastos: 0,
            totalBanco: 0,
            saldoEstimado: 0,
            cerrado: false,
          };
        }
        if (row.confirmado) {
          mapAgencies[ag].totalBanco += Number(row.monto) || 0;
        }
      });

      (saldoData || []).forEach((s: any) => {
        const ag = s.nombre_agency;
        if (mapAgencies[ag]) {
          mapAgencies[ag].cerrado = true;
          if (s.saldo_restante !== undefined && s.saldo_restante !== null) {
            mapAgencies[ag].saldoEstimado = Number(s.saldo_restante);
          }
        }
      });

      Object.values(mapAgencies).forEach((summary) => {
        if (!summary.cerrado) {
          summary.saldoEstimado = summary.totalVentas - summary.totalPremios - summary.totalGastos - summary.totalBanco;
        }
      });

      const scopedAgencies = Object.values(mapAgencies).filter((summary) => {
        if (targetAgencyNames.length > 0) {
          return targetAgencyNames.includes(summary.agencia.trim().toUpperCase());
        }
        return true;
      });

      setAgencySummaries(scopedAgencies);
    } catch (err) {
      console.error('Error fetching supervisor data:', err);
    } finally {
      setLoading(false);
    }
  }, [agencyName, assignedCurrencies, fecha, filtroRangoBancos, systemCycle, user?.rol, cashiersList, isGrupo, targetAgencyNames]);

  useEffect(() => {
    fetchSupervisorData();
  }, [fetchSupervisorData]);

  // Suscripción Realtime para actualizar la pantalla ante movimientos de cajeros
  useEffect(() => {
    const channel = supabase
      .channel('supervisor_board_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cda_pagos_diarios' }, () => {
        fetchSupervisorData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cda_caja_efectivo_supervisor' }, () => {
        fetchSupervisorData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchSupervisorData]);

  // -------------------------------------------------------------
  // ACCIÓN 1: CONFIRMAR PAGO DE EFECTIVO DE CAJERO
  // -------------------------------------------------------------
  const handleConfirmCajeroPayment = async (pago: CajeroPaymentRow) => {
    setProcessingId(pago.id);
    try {
      const nowIso = new Date().toISOString();
      const cajeroName = pago.nombre_cajero || pago.cajero || 'Cajero';

      // 1. Actualizar cda_pagos_diarios
      const { error: errPag } = await supabase
        .table('cda_pagos_diarios')
        .update({
          confirmado: true,
          confirmado_supervisor: true,
          supervisor_nombre: supervisorName,
          fecha_confirmacion_supervisor: nowIso,
          rechazado: false,
          motivo_rechazo: null
        })
        .eq('id', pago.id);

      if (errPag) throw errPag;

      // 2. Registrar en la caja de efectivo en custodia del supervisor
      const { error: errCaja } = await supabase
        .table('cda_caja_efectivo_supervisor')
        .insert({
          user_id: pago.user_id || user?.id,
          agencia: pago.agencia || agencyName,
          supervisor_nombre: supervisorName,
          tipo_movimiento: 'ENTRADA_CAJERO',
          monto: Number(pago.monto),
          moneda: pago.moneda,
          pago_id: pago.id,
          comentario: `Recibido de cajero ${cajeroName} (Confirmado por ${supervisorName})`
        });

      if (errCaja) {
        console.warn('Advertencia al insertar en cda_caja_efectivo_supervisor:', errCaja.message);
      }

      confetti({
        particleCount: 40,
        spread: 60,
        origin: { y: 0.7 },
        colors: ['#00C853', '#38BDF8'],
      });

      await fetchSupervisorData();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Error al confirmar efectivo del cajero');
    } finally {
      setProcessingId(null);
    }
  };

  // -------------------------------------------------------------
  // ACCIÓN 2: RECHAZAR PAGO DE EFECTIVO DE CAJERO
  // -------------------------------------------------------------
  const handleRejectCajeroPayment = async (pago: CajeroPaymentRow) => {
    const motivo = window.prompt(`Ingrese el motivo del rechazo del pago #${pago.id} de ${pago.nombre_cajero || 'Cajero'}:`);
    if (!motivo) return;

    setProcessingId(pago.id);
    try {
      const nowIso = new Date().toISOString();

      const { error } = await supabase
        .table('cda_pagos_diarios')
        .update({
          confirmado: false,
          confirmado_supervisor: false,
          rechazado: true,
          rechazado_por: supervisorName,
          motivo_rechazo: motivo.trim(),
          fecha_rechazo: nowIso
        })
        .eq('id', pago.id);

      if (error) throw error;

      // Eliminar de cda_caja_efectivo_supervisor si existiese
      await supabase
        .table('cda_caja_efectivo_supervisor')
        .delete()
        .eq('pago_id', pago.id);

      await fetchSupervisorData();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Error al rechazar pago');
    } finally {
      setProcessingId(null);
    }
  };

  // -------------------------------------------------------------
  // ACCIÓN 3: ENTREGAR EFECTIVO A COBRADOR Y GENERAR PIN
  // -------------------------------------------------------------
  const handleEntregarCobrador = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMonto = typeof montoEntrega === 'number' ? montoEntrega : parseFloat(String(montoEntrega));
    if (!parsedMonto || parsedMonto <= 0) {
      setEntregaMsg({ type: 'error', text: 'El monto a entregar debe ser mayor a 0.' });
      return;
    }

    if (!selectedCobradorId) {
      setEntregaMsg({ type: 'error', text: 'Seleccione un cobrador activo de la lista.' });
      return;
    }

    const cobradorSeleccionado = cobradoresList.find((c) => String(c.id) === String(selectedCobradorId));
    const cobradorNombre = cobradorSeleccionado?.nombre || 'Cobrador Ruta';

    const met = custodiaMetrics[monedaEntrega] || { balance: 0, entradas: 0, entregas: 0, pendientes: 0 };
    const saldoEnCaja = Math.max(0, met.entradas - met.entregas);
    if (saldoEnCaja > 0 && parsedMonto > saldoEnCaja) {
      const ok = window.confirm(
        `Atención: El monto a entregar (${formatMoney(parsedMonto, monedaEntrega)}) excede el efectivo disponible en caja (${formatMoney(saldoEnCaja, monedaEntrega)}).\n\n¿Desea continuar con el registro de todas formas?`
      );
      if (!ok) return;
    }

    setSubmittingEntrega(true);
    setEntregaMsg(null);

    // Generar PIN aleatorio de 6 dígitos
    const pin6 = `${Math.floor(Math.random() * 900000 + 100000)}`;
    const qrTokenVal = `QR-REC-${pin6}`;
    const fechaActual = fecha || getTodayDateString();
    const targetAgencyForEntrega = isGrupo
      ? (agenciaEntrega || (selectedGroupAgency !== 'all' ? selectedGroupAgency : (groupAgencies[0]?.nombre_agencia || agencyName)))
      : agencyName;
    const comentarioSupervisor = `Entrega ${isGrupo ? 'Grupo' : 'Supervisor'} (${supervisorName}) a Cobrador (${cobradorNombre}) - (PIN: ${pin6})`;

    try {
      const tenantUserId = agency?.user_id || user?.user_id || user?.id;
      const targetUserId = cobradorSeleccionado?.user_id || tenantUserId;

      // 1. Insertar en cda_pagos_diarios
      const { data: insPago, error: errPago } = await supabase
        .table('cda_pagos_diarios')
        .insert({
          fecha: fechaActual,
          agencia: targetAgencyForEntrega,
          nombre_agency: targetAgencyForEntrega,
          tipo_pago: 'Entregado a Cobrador',
          monto: Math.round(parsedMonto * 100) / 100,
          moneda: monedaEntrega,
          user_id: targetUserId,
          cajero_id: null,
          confirmado: true,
          confirmado_supervisor: true,
          supervisor_nombre: supervisorName,
          comentario_supervisor: comentarioSupervisor,
          qr_token: qrTokenVal,
          cobrador_id: Number(selectedCobradorId),
          cobrador_nombre: cobradorNombre,
          liquidado_admin: false,
        })
        .select()
        .single();

      if (errPago) throw errPago;

      // 2. Insertar en cda_caja_efectivo_supervisor como ENTREGA_COBRADOR
      const { error: errCaja } = await supabase
        .table('cda_caja_efectivo_supervisor')
        .insert({
          user_id: targetUserId,
          agencia: targetAgencyForEntrega,
          supervisor_nombre: supervisorName,
          tipo_movimiento: 'ENTREGA_COBRADOR',
          monto: Math.round(parsedMonto * 100) / 100,
          moneda: monedaEntrega,
          pago_id: insPago?.id || null,
          comentario: `Entrega de caja ${targetAgencyForEntrega} a Cobrador (Cobrador: ${cobradorNombre} | PIN: ${pin6})`
        });

      if (errCaja) {
        console.warn('Advertencia al registrar en cda_caja_efectivo_supervisor:', errCaja.message);
      }

      confetti({
        particleCount: 50,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#00C853', '#38BDF8', '#F59E0B'],
      });

      // Mostrar voucher activo del PIN generado
      setActivePinVoucher({
        pin: pin6,
        cobradorNombre,
        monto: parsedMonto,
        moneda: monedaEntrega,
        fecha: fechaActual,
        agencia: agencyName,
      });

      setMontoEntrega('');
      setNotaEntrega('');
      setEntregaMsg({
        type: 'success',
        text: `¡Entrega registrada con éxito! PIN generado: ${pin6} para ${cobradorNombre}.`
      });

      await fetchSupervisorData();
    } catch (err: unknown) {
      console.error('Error registrando entrega a cobrador:', err);
      setEntregaMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Error al registrar entrega a cobrador.'
      });
    } finally {
      setSubmittingEntrega(false);
    }
  };

  // -------------------------------------------------------------
  // ACCIÓN 3.1: VALIDAR MANUALMENTE ENTREGA A COBRADOR
  // -------------------------------------------------------------
  const handleManualValidateEntrega = async (row: CajeroPaymentRow) => {
    const cobradorName = row.cobrador_nombre || 'el cobrador';
    const montoFormatted = formatMoney(row.monto, row.moneda);
    const ok = window.confirm(
      `¿Confirmar que ${cobradorName} recibió la entrega de ${montoFormatted}?\n\nEsta acción marcará el registro como "Validado por Cobrador" en el sistema.`
    );
    if (!ok) return;

    setProcessingEntregaId(row.id);
    try {
      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .table('cda_pagos_diarios')
        .update({
          fecha_escaneo_cobrador: nowIso,
          cobrador_nombre: row.cobrador_nombre || `Validado por ${supervisorName}`,
          confirmado: true,
          confirmado_supervisor: true,
        })
        .eq('id', row.id);

      if (error) throw error;

      confetti({
        particleCount: 40,
        spread: 60,
        origin: { y: 0.7 },
        colors: ['#00C853', '#38BDF8'],
      });

      await fetchSupervisorData();
    } catch (err: unknown) {
      console.error('Error al validar entrega manualmente:', err);
      alert(err instanceof Error ? err.message : 'Error al validar entrega.');
    } finally {
      setProcessingEntregaId(null);
    }
  };

  // -------------------------------------------------------------
  // ACCIÓN 3.2: ANULAR / REVERSAR ENTREGA A COBRADOR
  // -------------------------------------------------------------
  const handleCancelEntrega = async (row: CajeroPaymentRow) => {
    const cobradorName = row.cobrador_nombre || 'el cobrador';
    const montoFormatted = formatMoney(row.monto, row.moneda);
    const motivo = window.prompt(
      `¿Desea anular la entrega de ${montoFormatted} a ${cobradorName}?\n\nEl dinero será reintegrado inmediatamente a la caja de custodia del supervisor.\n\nIndique el motivo de la anulación:`,
      'Entrega no realizada / Error de registro'
    );
    if (motivo === null) return;

    setProcessingEntregaId(row.id);
    try {
      const nowIso = new Date().toISOString();
      const pinOnly = row.qr_token ? row.qr_token.replace('QR-REC-', '') : '';

      // 1. Actualizar en cda_pagos_diarios como anulado/rechazado
      const { error: errPago } = await supabase
        .table('cda_pagos_diarios')
        .update({
          confirmado: false,
          confirmado_supervisor: false,
          rechazado: true,
          rechazado_por: supervisorName,
          motivo_rechazo: (motivo || 'Anulado desde panel de supervisor').trim(),
          fecha_rechazo: nowIso,
        })
        .eq('id', row.id);

      if (errPago) throw errPago;

      // 2. Eliminar el egreso de cda_caja_efectivo_supervisor para reintegrar el saldo a la custodia
      let qDeleteCaja = supabase
        .table('cda_caja_efectivo_supervisor')
        .delete();

      if (pinOnly) {
        qDeleteCaja = qDeleteCaja.or(`pago_id.eq.${row.id},comentario.ilike.%${pinOnly}%`);
      } else {
        qDeleteCaja = qDeleteCaja.eq('pago_id', row.id);
      }

      const { error: errCaja } = await qDeleteCaja;
      if (errCaja) {
        console.warn('Advertencia al eliminar de cda_caja_efectivo_supervisor:', errCaja.message);
      }

      await fetchSupervisorData();
    } catch (err: unknown) {
      console.error('Error al anular entrega a cobrador:', err);
      alert(err instanceof Error ? err.message : 'Error al anular entrega.');
    } finally {
      setProcessingEntregaId(null);
    }
  };



  const handleCopyPin = (pin: string) => {
    navigator.clipboard.writeText(pin);
    setCopiedPin(true);
    setTimeout(() => setCopiedPin(false), 2000);
  };

  // Filtrado de entregas de cajeros
  const filteredCajeroPayments = useMemo(() => {
    return cajeroPayments.filter((p) => {
      // Filtro de cajero
      if (filtroCajero !== 'all' && p.cajero_id !== filtroCajero) {
        return false;
      }
      // Filtro de estado
      if (filtroEstadoCajero === 'pendientes') {
        return !p.confirmado_supervisor && !p.confirmado && !p.rechazado;
      }
      if (filtroEstadoCajero === 'confirmados') {
        return p.confirmado_supervisor || p.confirmado;
      }
      return true;
    });
  }, [cajeroPayments, filtroCajero, filtroEstadoCajero]);

  const pendientesCajerosCount = cajeroPayments.filter(
    (p) => !p.confirmado_supervisor && !p.confirmado && !p.rechazado
  ).length;

  const pendientesBancoCount = pendingTransfers.filter(
    (t) => !t.confirmado && !t.rechazado
  ).length;

  // Filtrado de agencias
  const filteredAgencies = agencySummaries.filter((ag) =>
    ag.agencia.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6 animate-fadeIn">
      {/* 1. Header Controls y Banner de Supervisión */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-zinc-900/70 p-4 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs transition-colors">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
              <span>Pizarra de Supervisión y Arqueo</span>
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
            </h2>
            {isGrupo ? (
              <span className="px-2.5 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-200/80 dark:border-indigo-500/30">
                GRUPO: {user?.nombre || user?.grupo_nombre || agencyName}
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/10">
                {agencyName || 'AGENCIA CENTRAL'}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            {isGrupo
              ? 'Custodia de efectivo, transferencias bancarias y supervisión de agencias de la red'
              : 'Custodia de efectivo, confirmación de cajeros y entregas a cobrador de ruta'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isGrupo && groupAgencies.length > 0 && (
            <div className="flex items-center gap-2 bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 px-3 py-1.5 rounded-xl">
              <Building2 className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
              <select
                value={selectedGroupAgency}
                onChange={(e) => setSelectedGroupAgency(e.target.value)}
                className="bg-transparent text-xs text-slate-900 dark:text-zinc-50 focus:outline-none font-medium cursor-pointer"
              >
                <option value="all" className="bg-white dark:bg-zinc-900">Todas ({groupAgencies.length})</option>
                {groupAgencies.map((a) => (
                  <option key={a.id} value={a.nombre_agencia} className="bg-white dark:bg-zinc-900">
                    {a.nombre_agencia}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-2 bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 px-3 py-1.5 rounded-xl">
            <Calendar className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
            <input
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              className="bg-transparent text-xs text-slate-900 dark:text-zinc-50 focus:outline-none font-mono tabular-nums font-medium"
            />
          </div>
          <button
            onClick={fetchSupervisorData}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 border border-slate-200/80 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-zinc-200 transition-colors cursor-pointer disabled:opacity-50 shadow-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-400 ${loading ? 'animate-spin text-indigo-600' : ''}`} strokeWidth={1.75} />
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      {/* 2. Selector de Pestañas Principales de la Pizarra */}
      <div className="flex border-b border-slate-200/80 dark:border-white/10 overflow-x-auto gap-1.5 pb-2 scrollbar-none">
        <button
          onClick={() => setActiveTab('efectivo')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'efectivo'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50 hover:bg-slate-100 dark:hover:bg-white/5'
          }`}
        >
          <Truck className="w-4 h-4" strokeWidth={1.75} />
          <span>Arqueo y Custodia (Cobrador)</span>
        </button>

        <button
          onClick={() => setActiveTab('confirmaciones')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'confirmaciones'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50 hover:bg-slate-100 dark:hover:bg-white/5'
          }`}
        >
          <Wallet className="w-4 h-4" strokeWidth={1.75} />
          <span>Confirmación de Efectivo (Cajeros)</span>
          {pendientesCajerosCount > 0 && (
            <span className={`ml-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-bold ${activeTab === 'confirmaciones' ? 'bg-indigo-500 text-white' : 'bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400'}`}>
              {pendientesCajerosCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('bancos')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'bancos'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50 hover:bg-slate-100 dark:hover:bg-white/5'
          }`}
        >
          <CreditCard className="w-4 h-4" strokeWidth={1.75} />
          <span>Transferencias Bancarias</span>
          {pendientesBancoCount > 0 && (
            <span className={`ml-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-bold ${activeTab === 'bancos' ? 'bg-indigo-500 text-white' : 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200'}`}>
              {pendientesBancoCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('agencias')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'agencias'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50 hover:bg-slate-100 dark:hover:bg-white/5'
          }`}
        >
          <Building2 className="w-4 h-4" strokeWidth={1.75} />
          <span>Balance de Agencias y Cierres</span>
        </button>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* PESTAÑA 1: ARQUEO, CUSTODIA Y ENTREGAS A COBRADOR              */}
      {/* ------------------------------------------------------------- */}
      {activeTab === 'efectivo' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Comprobante PIN Activo */}
          {activePinVoucher && (
            <div className="bg-slate-950 text-white border border-slate-800 rounded-2xl p-6 shadow-sm relative text-center">
              <button
                onClick={() => setActivePinVoucher(null)}
                className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white rounded-xl bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>

              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-semibold text-white flex items-center gap-2">
                  <Truck className="w-4 h-4 text-indigo-400" strokeWidth={1.75} />
                  <span>Comprobante de Entrega a Cobrador</span>
                </span>
                <span className="bg-emerald-500/15 text-emerald-400 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-emerald-500/30">
                  PIN ACTIVO
                </span>
              </div>

              <p className="text-xs text-slate-400 mt-1 max-w-lg mx-auto">
                Díctale este PIN de 6 dígitos al Cobrador de Ruta para que valide la recepción del dinero en su portal:
              </p>

              <div className="bg-white/5 border border-white/15 rounded-2xl py-4 px-6 max-w-sm mx-auto my-4">
                <span className="text-[10px] text-indigo-300 font-semibold uppercase tracking-widest flex items-center justify-center gap-1.5 mb-1">
                  <KeyRound className="w-3 h-3" strokeWidth={1.75} />
                  <span>CÓDIGO PIN DE VALIDACIÓN</span>
                </span>
                <span className="text-4xl sm:text-5xl font-bold font-mono tabular-nums tracking-[0.25em] text-white">
                  {activePinVoucher.pin}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs text-slate-300 max-w-md mx-auto bg-white/5 p-3 rounded-xl border border-white/10">
                <div className="text-left"><b className="text-slate-400 font-medium">Agencia:</b> {activePinVoucher.agencia}</div>
                <div className="text-right"><b className="text-slate-400 font-medium">Fecha:</b> <span className="font-mono">{activePinVoucher.fecha}</span></div>
                <div className="text-left"><b className="text-slate-400 font-medium">Cobrador:</b> <span className="text-indigo-300 font-semibold">{activePinVoucher.cobradorNombre}</span></div>
                <div className="text-right">
                  <b className="text-slate-400 font-medium">Monto:</b>{' '}
                  <span className="text-white font-bold font-mono tabular-nums">
                    {formatMoney(activePinVoucher.monto, activePinVoucher.moneda)}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-center gap-3">
                <button
                  onClick={() => handleCopyPin(activePinVoucher.pin)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors cursor-pointer"
                >
                  {copiedPin ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedPin ? 'PIN Copiado' : 'Copiar PIN'}</span>
                </button>
                <button
                  onClick={() => setActivePinVoucher(null)}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white transition-colors cursor-pointer"
                >
                  Listo / Cerrar
                </button>
              </div>
            </div>
          )}

          {/* Tarjetas de Resumen Operativo de Efectivo por Moneda */}
          <div className="space-y-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                <Wallet className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                <span>Control de Efectivo en Caja y Entregas a Cobrador</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Movimientos independientes de efectivo recibido de cajeros y despachos a cobrador
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {assignedCurrencies.map((mon) => {
                const met = custodiaMetrics[mon] || { balance: 0, entradas: 0, entregas: 0, pendientes: 0 };
                const saldoEnCaja = Math.max(0, met.entradas - met.entregas);
                const hasCashInBox = saldoEnCaja > 0;

                return (
                  <div
                    key={mon}
                    className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs space-y-3 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs border-b border-slate-200/80 dark:border-white/10 pb-2.5">
                      <span className="font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full ${hasCashInBox ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                        <span>Efectivo {mon}</span>
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200/80 dark:border-white/10 font-mono">
                        {agencyName}
                      </span>
                    </div>

                    <div className="space-y-2">
                      <div className="bg-slate-950 text-white p-3.5 rounded-xl border border-slate-800 flex items-center justify-between">
                        <div>
                          <div className="text-[10px] font-medium text-slate-400 uppercase tracking-wider flex items-center gap-1">
                            <Landmark className="w-3 h-3 text-indigo-400" strokeWidth={1.75} />
                            <span>Efectivo Disponible en Caja</span>
                          </div>
                          <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-white mt-0.5">
                            {formatMoney(saldoEnCaja, mon)}
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {hasCashInBox ? 'Disponible para despacho a cobrador' : 'Caja al día / Sin efectivo en custodia'}
                          </div>
                        </div>
                        <span className="text-[10px] font-semibold text-emerald-400 bg-emerald-500/15 px-2.5 py-1 rounded-full border border-emerald-500/30">
                          En Caja
                        </span>
                      </div>

                      <div className="bg-slate-50 dark:bg-zinc-950/60 p-3 rounded-xl border border-slate-200/80 dark:border-white/10 flex items-center justify-between">
                        <div>
                          <div className="text-[10px] font-medium text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                            Recibido Cajeros (Confirmado)
                          </div>
                          <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50 mt-0.5">
                            {formatMoney(met.entradas, mon)}
                          </div>
                        </div>
                        <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-500/30">
                          Confirmado
                        </span>
                      </div>

                      <div className="bg-slate-50 dark:bg-zinc-950/60 p-3 rounded-xl border border-slate-200/80 dark:border-white/10 flex items-center justify-between">
                        <div>
                          <div className="text-[10px] font-medium text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                            Entregado a Cobrador (con PIN)
                          </div>
                          <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50 mt-0.5">
                            {formatMoney(met.entregas, mon)}
                          </div>
                        </div>
                        <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/15 px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-500/30">
                          En Ruta
                        </span>
                      </div>

                      {met.pendientes > 0 && (
                        <div className="bg-slate-50 dark:bg-zinc-950/60 p-2.5 rounded-xl border border-slate-200/80 dark:border-white/10 flex items-center justify-between">
                          <div>
                            <div className="text-[10px] font-medium text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                              Pendiente por Confirmar (Cajeros)
                            </div>
                            <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50 mt-0.5">
                              {formatMoney(met.pendientes, mon)}
                            </div>
                          </div>
                          <span className="text-[10px] font-semibold text-slate-600 dark:text-zinc-300 bg-white dark:bg-zinc-900 px-2 py-0.5 rounded-full border border-slate-200 dark:border-white/10">
                            Por Validar
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Formulario: Realizar Entrega a Cobrador de Ruta */}
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="border-b border-slate-200/80 dark:border-white/10 pb-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                <Truck className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                <span>Entregar Efectivo a Cobrador de Ruta (Generar PIN)</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                Registra la entrega física del dinero al cobrador y genera el PIN de 6 dígitos para su liquidación.
              </p>
            </div>

            {entregaMsg && (
              <div
                className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
                  entregaMsg.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                    : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-400'
                }`}
              >
                {entregaMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{entregaMsg.text}</span>
              </div>
            )}

            <form onSubmit={handleEntregarCobrador} className="space-y-4">
              <div className={`grid grid-cols-1 sm:grid-cols-2 ${isGrupo ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-3`}>
                {isGrupo && groupAgencies.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                      Agencia de Origen *
                    </label>
                    <select
                      value={agenciaEntrega || groupAgencies[0]?.nombre_agencia || ''}
                      onChange={(e) => setAgenciaEntrega(e.target.value)}
                      className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 font-medium cursor-pointer"
                    >
                      {groupAgencies.map((a) => (
                        <option key={a.id} value={a.nombre_agencia}>
                          {a.nombre_agencia}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                    Cobrador de Ruta *
                  </label>
                  <select
                    value={selectedCobradorId}
                    onChange={(e) => setSelectedCobradorId(e.target.value)}
                    required
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 font-medium cursor-pointer"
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

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                    Moneda *
                  </label>
                  <select
                    value={monedaEntrega}
                    onChange={(e) => setMonedaEntrega(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 font-semibold cursor-pointer"
                  >
                    {assignedCurrencies.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex justify-between items-center mb-1.5">
                    <label className="text-xs font-medium text-slate-600 dark:text-zinc-400">
                      Monto a Entregar *
                    </label>
                    {(() => {
                      const met = custodiaMetrics[monedaEntrega] || { balance: 0, entradas: 0, entregas: 0, pendientes: 0 };
                      const saldoEnCaja = Math.max(0, met.entradas - met.entregas);
                      if (saldoEnCaja <= 0) return null;
                      return (
                        <button
                          type="button"
                          onClick={() => setMontoEntrega(saldoEnCaja)}
                          className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer font-mono"
                        >
                          Disponible: {formatMoney(saldoEnCaja, monedaEntrega)}
                        </button>
                      );
                    })()}
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={montoEntrega}
                    onChange={(e) => setMontoEntrega(e.target.value === '' ? '' : parseFloat(e.target.value))}
                    placeholder="0.00"
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 font-mono tabular-nums font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                    Observación / Referencia
                  </label>
                  <input
                    type="text"
                    value={notaEntrega}
                    onChange={(e) => setNotaEntrega(e.target.value)}
                    placeholder={`Entrega caja ${agencyName}`}
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submittingEntrega}
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 px-4 rounded-xl text-xs sm:text-sm transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Truck className="w-4 h-4" strokeWidth={1.75} />
                <span>{submittingEntrega ? 'Generando PIN...' : 'Entregar a Cobrador y Generar PIN'}</span>
              </button>
            </form>
          </div>

          {/* Historial de Entregas Realizadas a Cobrador */}
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                <span>Historial de Entregas a Cobrador ({entregasCobrador.length})</span>
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                Registros con PIN para validación en ruta
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-4">Fecha</th>
                    <th className="py-3 px-4">Cobrador</th>
                    <th className="py-3 px-4">PIN / Token</th>
                    <th className="py-3 px-4 text-right">Monto</th>
                    <th className="py-3 px-4 text-center">Estado Cobranza</th>
                    <th className="py-3 px-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {entregasCobrador.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                        No hay entregas a cobrador registradas aún.
                      </td>
                    </tr>
                  ) : (
                    entregasCobrador.map((row) => {
                      const pinOnly = row.qr_token ? row.qr_token.replace('QR-REC-', '') : 'N/A';
                      const isAnulado = Boolean(row.rechazado);
                      const isLiquidado = Boolean(row.liquidado_admin);
                      const isCobrado = !isAnulado && (Boolean(row.fecha_escaneo_cobrador) || isLiquidado);
                      const isPending = !isCobrado && !isAnulado;
                      const isProcessing = processingEntregaId === row.id;

                      return (
                        <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-zinc-300">{row.fecha}</td>
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-zinc-50">
                            {row.cobrador_nombre || 'Cobrador Ruta'}
                          </td>
                          <td className="py-3 px-4">
                            <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-zinc-800 border border-slate-200/80 dark:border-white/10 text-indigo-600 dark:text-indigo-400 font-mono font-bold text-xs tracking-widest">
                              {pinOnly}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-50">
                            {formatMoney(row.monto, row.moneda)}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {isAnulado ? (
                              <span
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30"
                                title={row.motivo_rechazo || 'Entrega anulada'}
                              >
                                <Ban className="w-3 h-3" strokeWidth={1.75} />
                                Anulado / Reversado
                              </span>
                            ) : isCobrado ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                                <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                                Validado por Cobrador
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-white/10">
                                <Clock className="w-3 h-3" strokeWidth={1.75} />
                                En Custodia / Pendiente
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                onClick={() => {
                                  setActivePinVoucher({
                                    pin: pinOnly,
                                    cobradorNombre: row.cobrador_nombre || 'Cobrador',
                                    monto: Number(row.monto),
                                    moneda: row.moneda,
                                    fecha: row.fecha,
                                    agencia: row.agencia || agencyName,
                                  });
                                }}
                                title="Ver comprobante y PIN"
                                className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-[11px] font-medium text-slate-700 dark:text-zinc-200 transition-colors cursor-pointer"
                              >
                                Ver PIN
                              </button>

                              {isPending && (
                                <>
                                  <button
                                    onClick={() => handleManualValidateEntrega(row)}
                                    disabled={isProcessing}
                                    title="Validar recepción manualmente"
                                    className="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1"
                                  >
                                    <Check className="w-3 h-3" strokeWidth={1.75} />
                                    <span>Validar</span>
                                  </button>

                                  <button
                                    onClick={() => handleCancelEntrega(row)}
                                    disabled={isProcessing}
                                    title="Anular entrega y reintegrar saldo a custodia"
                                    className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1"
                                  >
                                    <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                                    <span>Anular</span>
                                  </button>
                                </>
                              )}
                            </div>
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

      {/* ------------------------------------------------------------- */}
      {/* PESTAÑA 2: CONFIRMACIÓN Y RELACIÓN DE EFECTIVO (CAJEROS)       */}
      {/* ------------------------------------------------------------- */}
      {activeTab === 'confirmaciones' && (
        <div className="space-y-6 animate-fadeIn">
          <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-zinc-900/70 p-4 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-xs">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                <select
                  value={filtroCajero}
                  onChange={(e) => setFiltroCajero(e.target.value)}
                  className="bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-1.5 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 font-medium cursor-pointer"
                >
                  <option value="all">Todos los cajeros</option>
                  {cashiersList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1 bg-slate-100 dark:bg-zinc-950 p-1 rounded-xl border border-slate-200/80 dark:border-white/10">
                <button
                  onClick={() => setFiltroEstadoCajero('pendientes')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    filtroEstadoCajero === 'pendientes'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50'
                  }`}
                >
                  Pendientes ({pendientesCajerosCount})
                </button>
                <button
                  onClick={() => setFiltroEstadoCajero('confirmados')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    filtroEstadoCajero === 'confirmados'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50'
                  }`}
                >
                  Confirmados
                </button>
                <button
                  onClick={() => setFiltroEstadoCajero('todos')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    filtroEstadoCajero === 'todos'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50'
                  }`}
                >
                  Todos ({cajeroPayments.length})
                </button>
              </div>
            </div>

            <span className="text-xs text-slate-500 dark:text-zinc-400">
              Valida el dinero físico entregado por cada cajero
            </span>
          </div>

          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200/80 dark:border-white/10">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50">
                Relación de Entregas de Efectivo de Cajeros ({filteredCajeroPayments.length})
              </h3>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-4">Fecha</th>
                    <th className="py-3 px-4">Cajero</th>
                    <th className="py-3 px-4">Concepto</th>
                    <th className="py-3 px-4 text-right">Monto</th>
                    <th className="py-3 px-4 text-center">Estado</th>
                    <th className="py-3 px-4 text-center">Acción Supervisor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {filteredCajeroPayments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                        No hay entregas registradas para el filtro seleccionado.
                      </td>
                    </tr>
                  ) : (
                    filteredCajeroPayments.map((p) => {
                      const isConf = p.confirmado_supervisor || p.confirmado;
                      const isRech = p.rechazado;
                      const isPend = !isConf && !isRech;

                      return (
                        <tr key={p.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                          <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-zinc-300">{p.fecha}</td>
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-zinc-50">
                            <span className="inline-flex items-center gap-1.5">
                              <UserIcon className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
                              <span>{resolveCajeroName(p.cajero_id, p.nombre_cajero || p.cajero)}</span>
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-600 dark:text-zinc-300">{p.tipo_pago}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-50">
                            {formatMoney(p.monto, p.moneda)}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {isConf ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                                <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                                Confirmado por {p.supervisor_nombre || 'Supervisor'}
                              </span>
                            ) : isRech ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30">
                                <XCircle className="w-3 h-3" strokeWidth={1.75} />
                                Rechazado
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-white/10">
                                <Clock className="w-3 h-3" strokeWidth={1.75} />
                                Pendiente por Recibir
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {isPend ? (
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  disabled={processingId === p.id}
                                  onClick={() => handleConfirmCajeroPayment(p)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold transition-colors cursor-pointer shadow-xs disabled:opacity-50"
                                >
                                  <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                                  <span>Confirmar</span>
                                </button>
                                <button
                                  disabled={processingId === p.id}
                                  onClick={() => handleRejectCajeroPayment(p)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <XCircle className="w-3 h-3" strokeWidth={1.75} />
                                  <span>Rechazar</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                                {isConf ? 'Recibido en Caja' : 'Rechazado'}
                              </span>
                            )}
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

      {/* ------------------------------------------------------------- */}
      {/* PESTAÑA 3: TRANSFERENCIAS BANCARIAS (SOLO VISTA)               */}
      {/* ------------------------------------------------------------- */}
      {activeTab === 'bancos' && (
        <div className="space-y-6 animate-fadeIn">
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-4 shadow-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-zinc-800 border border-slate-200/80 dark:border-white/10 flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4 text-slate-500 dark:text-zinc-400" strokeWidth={1.5} />
              </div>
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50">
                  Transferencias y Pagos Bancarios (Solo Vista Informativa)
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                  La validación y confirmación oficial de transferencias bancarias y puntos de venta es realizada por el <strong className="text-slate-700 dark:text-zinc-200">Administrador en el CMS</strong>.
                </p>
              </div>
            </div>
            <span className="text-[10px] font-semibold uppercase px-3 py-1 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200/80 dark:border-white/10 hidden sm:inline-block">
              Gestión Admin
            </span>
          </div>

          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                  <span>Historial de Transferencias ({pendingTransfers.length})</span>
                </h3>
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-zinc-950 p-1 rounded-xl border border-slate-200/80 dark:border-white/10 text-xs">
                  <button
                    onClick={() => setFiltroRangoBancos('ciclo')}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                      filtroRangoBancos === 'ciclo'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50'
                    }`}
                  >
                    Todo el Ciclo
                  </button>
                  <button
                    onClick={() => setFiltroRangoBancos('fecha')}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                      filtroRangoBancos === 'fecha'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50'
                    }`}
                  >
                    Solo Fecha ({fecha})
                  </button>
                </div>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                Agencia: <strong className="text-slate-800 dark:text-zinc-200">{agencyName}</strong>
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-4">Fecha / Hora</th>
                    <th className="py-3 px-4">Agencia</th>
                    <th className="py-3 px-4">Cajero Asignado</th>
                    <th className="py-3 px-4">Banco / Método</th>
                    <th className="py-3 px-4">Referencia</th>
                    <th className="py-3 px-4 text-right">Monto</th>
                    <th className="py-3 px-4 text-center">Estado (Validación Admin)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {pendingTransfers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                        {filtroRangoBancos === 'ciclo'
                          ? 'No hay transferencias registradas para esta agencia en el ciclo operativo.'
                          : `No hay transferencias registradas para esta agencia en la fecha ${fecha}.`}
                      </td>
                    </tr>
                  ) : (
                    pendingTransfers.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                          {t.fecha} <span className="text-slate-400 text-[10px]">{formatTime(t.hora)}</span>
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-zinc-50">
                          {t.agencia}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-700 dark:text-zinc-200">
                          <span className="inline-flex items-center gap-1.5">
                            <UserIcon className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
                            <span>{resolveCajeroName(t.cajero_id, t.nombre_cajero)}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-zinc-300">
                          {t.banco_origen ? `${t.banco_origen} → ${t.banco_destino}` : (t.metodo_pago || 'Transferencia Bancaria')}
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                          {t.referencia}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-50">
                          {formatCurrency(t.monto, t.moneda)}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {t.confirmado ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                              <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                              Confirmado Admin
                            </span>
                          ) : t.rechazado ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30">
                              <XCircle className="w-3 h-3" strokeWidth={1.75} />
                              Rechazado
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-white/10">
                              <Clock className="w-3 h-3" strokeWidth={1.75} />
                              Pendiente Admin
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

      {/* ------------------------------------------------------------- */}
      {/* PESTAÑA 4: BALANCE DE AGENCIAS Y CIERRES                       */}
      {/* ------------------------------------------------------------- */}
      {activeTab === 'agencias' && (
        <div className="space-y-6 animate-fadeIn">
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                <span>Estado de Agencias y Cierres ({agencySummaries.length})</span>
              </h3>
              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" strokeWidth={1.5} />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar agencia..."
                  className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredAgencies.length === 0 ? (
                <div className="col-span-3 py-8 text-center text-slate-500 dark:text-zinc-400 text-xs">
                  No hay agencias con movimientos registrados para esta fecha.
                </div>
              ) : (
                filteredAgencies.map((ag) => (
                  <div
                    key={ag.agencia}
                    className="bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-white/10 rounded-2xl p-4 transition-colors"
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div>
                        <h4 className="font-semibold text-slate-900 dark:text-zinc-50 text-sm">{ag.agencia}</h4>
                        <span className="text-[10px] text-slate-400 dark:text-zinc-500 font-mono">Terminal Activo</span>
                      </div>
                      {ag.cerrado ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                          Cerrado
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-500/30">
                          Abierto
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="flex justify-between text-slate-500 dark:text-zinc-400">
                        <span>Ventas Netas</span>
                        <span className="font-mono tabular-nums text-slate-900 dark:text-zinc-50 font-medium">
                          {formatCurrency(ag.totalVentas, 'USD')}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-500 dark:text-zinc-400">
                        <span>Premios Pagados</span>
                        <span className="font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                          -{formatCurrency(ag.totalPremios, 'USD')}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-500 dark:text-zinc-400">
                        <span>Gastos</span>
                        <span className="font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                          -{formatCurrency(ag.totalGastos, 'USD')}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-500 dark:text-zinc-400">
                        <span>Depósitos Banco</span>
                        <span className="font-mono tabular-nums text-slate-700 dark:text-zinc-300">
                          -{formatCurrency(ag.totalBanco, 'USD')}
                        </span>
                      </div>
                      <div className="pt-2 border-t border-slate-200/80 dark:border-white/10 flex justify-between font-semibold text-slate-900 dark:text-zinc-50">
                        <span>Saldo Estimado en Caja</span>
                        <span className="font-mono tabular-nums text-sm">
                          {formatCurrency(ag.saldoEstimado, 'USD')}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

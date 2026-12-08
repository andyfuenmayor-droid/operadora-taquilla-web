import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { fetchFullCycleMetrics, clearMetricsCache, type CurrencyOperationalMetrics } from '../../utils/operationalDashboard';
import { formatCurrency, getTodayDateString, normalizarMoneda } from '../../utils/formatters';
import {
  Building2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Clock,
  Receipt,
  CreditCard,
  Send,
  Bell,
  Landmark,
  Smartphone,
  Info,
  Calendar,
  Coins,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { notificationService } from '../../utils/notificationService';
import { realtimeBroadcast } from '../../utils/realtimeBroadcast';
import { useTheme } from '../../context/ThemeContext';

interface ParsedBankAccount {
  id: number;
  banco: string;
  titular: string;
  numero_cuenta: string;
  moneda: string;
  tipo_cuenta: string;
  agencia_asignada: string;
  saldo_inicial: number;
  estatus: string;
}

interface ParsedPaymentDevice {
  id: number;
  alias_nombre: string;
  tipo_dispositivo: string;
  serial_tid: string;
  cuenta_asociada: string;
  agencia_asignada: string;
  moneda: string;
  estatus: string;
  notas?: string;
}

interface UnifiedDestination {
  label: string;
  moneda: string;
  metodo: string;
  isDevice: boolean;
}

interface BankTransferRow {
  id?: number;
  fecha: string;
  hora?: string;
  created_at?: string;
  agencia?: string;
  metodo_pago?: string;
  monto: number;
  moneda: string;
  referencia: string;
  pos_o_cuenta?: string;
  concepto?: string;
  datos_pagador?: string;
  confirmado: boolean;
  confirmado_por?: string;
  rechazado?: boolean;
  motivo_rechazo?: string;
}

export const BankTransfersTab: React.FC = () => {
  const { isLight: _isLight } = useTheme();
  const { user, agency, systemCycle, assignedCurrencies, assignedSystems, isDayClosed } = useAuth();
  const agencyName = agency?.nombre_agencia || '';
  const userRole = (user?.rol || 'cajero').toLowerCase();
  const isAgencia = userRole === 'agencia' || userRole === 'supervisor_taquilla';
  const isSupervisor = userRole === 'supervisor' || userRole === 'admin' || userRole === 'grupo';

  // Subtabs state
  const [subTab, setSubTab] = useState<'cuentas' | 'dispositivos' | 'registrar' | 'historial'>('cuentas');
  const [accounts, setAccounts] = useState<ParsedBankAccount[]>([]);
  const [devices, setDevices] = useState<ParsedPaymentDevice[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  // Debt & Balances metrics for "Registrar Pago"
  const [metricsByCurrency, setMetricsByCurrency] = useState<Record<string, CurrencyOperationalMetrics>>({});
  const [loadingMetrics, setLoadingMetrics] = useState(false);

  // Form state
  const defaultFecha = systemCycle?.hasta || getTodayDateString();
  const [fechaPago, setFechaPago] = useState(defaultFecha);
  const [selectedDestinoLabel, setSelectedDestinoLabel] = useState<string>('');
  const [montoPago, setMontoPago] = useState<number | ''>('');
  const [conceptoPago, setConceptoPago] = useState<string>('Pago a Comercializador');
  const [referenciaPago, setReferenciaPago] = useState<string>('');
  const [datosPagador, setDatosPagador] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Historial state
  const [fechaHistorial, setFechaHistorial] = useState(defaultFecha);
  const [transfers, setTransfers] = useState<BankTransferRow[]>([]);
  const [loadingHistorial, setLoadingHistorial] = useState(false);

  // Daily transfers state for "Registrar Pago"
  const [dailyTransfers, setDailyTransfers] = useState<BankTransferRow[]>([]);
  const [loadingDaily, setLoadingDaily] = useState(false);

  // -------------------------------------------------------------
  // 1. CARGAR CUENTAS BANCARIAS Y DISPOSITIVOS ASIGNADOS (FUENTE DE VERDAD: agencias.cuentas_asignadas)
  // -------------------------------------------------------------
  const loadAccountsAndDevices = useCallback(async () => {
    if (!agencyName) return;
    setLoadingData(true);
    try {
      const uId = String(agency?.user_id || user?.user_id || user?.id || '').trim();
      const agUpper = agencyName.toUpperCase().trim();

      // 1. Consultar SIEMPRE agencias.cuentas_asignadas fresco desde BD (evita caché obsoleta en localStorage)
      let rawAsig: string | string[] | null | undefined = undefined;
      try {
        let agQuery = supabase.table('agencias').select('id, cuentas_asignadas');
        if (agency?.id && !String(agency.id).startsWith('grp_')) {
          agQuery = agQuery.eq('id', agency.id);
        } else {
          agQuery = agQuery.ilike('nombre_agencia', agencyName.trim());
          if (uId) agQuery = agQuery.eq('user_id', uId);
        }
        const { data: agData } = await agQuery.maybeSingle();
        if (agData && agData.cuentas_asignadas !== undefined) {
          rawAsig = agData.cuentas_asignadas;
        }
      } catch (agFetchErr) {
        console.warn('Could not fetch fresh cuentas_asignadas, falling back to session agency:', agFetchErr);
      }

      if (rawAsig === undefined) {
        rawAsig = agency?.cuentas_asignadas;
      }

      const rawAsigStr = Array.isArray(rawAsig)
        ? rawAsig.join(', ').trim()
        : String(rawAsig ?? '').trim();
      const rawAsigUpper = rawAsigStr.toUpperCase();

      const isExplicitlyNone =
        rawAsigUpper === 'NINGUNA' ||
        rawAsigUpper === 'NONE' ||
        rawAsigUpper === 'SIN CUENTAS' ||
        rawAsigUpper === 'NINGUNO';

      const assignedBankIds = new Set<number>();
      const assignedDeviceIds = new Set<number>();
      const assignedUntaggedIds = new Set<number>();

      if (!isExplicitlyNone && rawAsigStr) {
        const rawList = Array.isArray(rawAsig) ? rawAsig : rawAsigStr.split(',');
        for (const item of rawList) {
          const itemStr = String(item).trim();
          if (!itemStr) continue;
          const match = itemStr.match(/^(\d+)\s*-\s*/);
          const parsedId = match ? parseInt(match[1], 10) : parseInt(itemStr.split(' - ')[0], 10);
          if (isNaN(parsedId)) continue;

          if (itemStr.toUpperCase().includes('[POS]')) {
            assignedDeviceIds.add(parsedId);
          } else if (itemStr.toUpperCase().includes('[CUENTA]')) {
            assignedBankIds.add(parsedId);
          } else {
            assignedUntaggedIds.add(parsedId);
          }
        }
      }

      const hasExplicitAssignment =
        isExplicitlyNone ||
        assignedBankIds.size > 0 ||
        assignedDeviceIds.size > 0 ||
        assignedUntaggedIds.size > 0;

      // Si el administrador dejó explícitamente NINGUNA, no mostrar ninguna cuenta ni dispositivo
      if (isExplicitlyNone) {
        setAccounts([]);
        setDevices([]);
        return;
      }

      // 2. Cargar cuentas bancarias filtradas por tenant user_id
      let cbQuery = supabase.table('cuentas_bancarias').select('*');
      if (uId) {
        cbQuery = cbQuery.eq('user_id', uId);
      }
      const { data: resC } = await cbQuery;
      const allCuentas = resC || [];

      const validLegacyAgencies = [agUpper, 'TODAS', 'TODOS', 'GENERAL', 'DISPONIBLE'];

      // Filtrar cuentas (excluyendo dispositivos e inactivas)
      const parsedCuentas: ParsedBankAccount[] = allCuentas
        .filter((acc: any) => {
          const tipo = String(acc.tipo_cuenta || '').toUpperCase().trim();
          const banco = String(acc.banco || '').toUpperCase().trim();
          if (tipo === 'DISPOSITIVO DE PAGO' || banco.startsWith('DISPOSITIVO')) return false;

          const est = String(acc.estatus || acc.estado || 'ACTIVA').toUpperCase().trim();
          if (est === 'INACTIVA' || est === 'INACTIVO') return false;

          const accId = Number(acc.id);
          if (hasExplicitAssignment) {
            return assignedBankIds.has(accId) || assignedUntaggedIds.has(accId);
          }

          // Solo para agencias legacy sin cuentas_asignadas configurado (null/vacío)
          const accAg = String(acc.agencia_asignada || '').toUpperCase().trim();
          const metAcep = String(acc.metodos_aceptados || '').toUpperCase().trim();
          return validLegacyAgencies.includes(accAg) || (Boolean(metAcep) && metAcep.includes(agUpper));
        })
        .map((acc: any) => ({
          id: Number(acc.id),
          banco: String(acc.banco || 'BANCO').toUpperCase().trim(),
          titular: String(acc.titular || '').toUpperCase().trim(),
          numero_cuenta: String(acc.numero_cuenta || acc.identificador || acc.email || 'N/A').trim(),
          moneda: normalizarMoneda(acc.moneda || 'BS'),
          tipo_cuenta: String(acc.tipo_cuenta || 'CORRIENTE').toUpperCase().trim(),
          agencia_asignada: String(acc.agencia_asignada || agencyName).toUpperCase().trim(),
          saldo_inicial: Number(acc.saldo_inicial) || 0,
          estatus: String(acc.estatus || acc.estado || 'ACTIVA').toUpperCase().trim(),
        }))
        .sort((a: ParsedBankAccount, b: ParsedBankAccount) => a.id - b.id);

      setAccounts(parsedCuentas);

      // 3. Cargar Dispositivos de Pago (POS / BioPago)
      const parsedDevices: ParsedPaymentDevice[] = [];

      // De cuentas_bancarias con tipo DISPOSITIVO DE PAGO
      allCuentas
        .filter((acc: any) => {
          const tipo = String(acc.tipo_cuenta || '').toUpperCase().trim();
          const banco = String(acc.banco || '').toUpperCase().trim();
          const isDisp = tipo === 'DISPOSITIVO DE PAGO' || banco.startsWith('DISPOSITIVO');
          if (!isDisp) return false;

          const est = String(acc.estatus || acc.estado || 'ACTIVO').toUpperCase().trim();
          if (est === 'INACTIVO' || est === 'INACTIVA') return false;

          const accId = Number(acc.id);
          if (hasExplicitAssignment) {
            return assignedDeviceIds.has(accId) || assignedUntaggedIds.has(accId);
          }

          const accAg = String(acc.agencia_asignada || '').toUpperCase().trim();
          return validLegacyAgencies.includes(accAg);
        })
        .forEach((d: any) => {
          parsedDevices.push({
            id: Number(d.id),
            alias_nombre: String(d.titular || d.banco || 'POS TAQUILLA').toUpperCase().trim(),
            tipo_dispositivo: String(d.banco || 'PUNTO DE VENTA (POS)').replace('DISPOSITIVO: ', '').trim(),
            serial_tid: String(d.numero_cuenta || 'S/N').trim(),
            cuenta_asociada: String(d.documento_titular || 'SIN CUENTA').trim(),
            agencia_asignada: String(d.agencia_asignada || agencyName).trim(),
            moneda: normalizarMoneda(d.moneda || 'USD'),
            estatus: String(d.estatus || d.estado || 'ACTIVO').toUpperCase().trim(),
            notas: String(d.notas || ''),
          });
        });

      // De tabla dispositivos_pago (filtrada estrictamente por tenant y asignación)
      try {
        let dispQuery = supabase.table('dispositivos_pago').select('*');
        if (uId) {
          dispQuery = dispQuery.eq('user_id', uId);
        }
        const { data: resDisp } = await dispQuery;
        if (resDisp && resDisp.length > 0) {
          resDisp.forEach((d: any) => {
            const est = String(d.estatus || 'ACTIVO').toUpperCase().trim();
            if (est === 'INACTIVO' || est === 'INACTIVA') return;

            const dId = Number(d.id);
            const dAg = String(d.agencia_asignada || d.agencia || '').toUpperCase().trim();
            const isAssigned = hasExplicitAssignment
              ? assignedDeviceIds.has(dId) || assignedUntaggedIds.has(dId)
              : validLegacyAgencies.includes(dAg);

            if (isAssigned && !parsedDevices.some((existing) => existing.id === dId)) {
              parsedDevices.push({
                id: dId,
                alias_nombre: String(d.nombre_dispositivo || d.alias || d.titular || 'POS').toUpperCase().trim(),
                tipo_dispositivo: String(d.tipo_dispositivo || 'PUNTO DE VENTA (POS)').trim(),
                serial_tid: String(d.serial_pos || d.serial_tid || d.serial || 'S/N').trim(),
                cuenta_asociada: String(d.cuenta_asociada || d.cuenta_banco || 'PRINCIPAL').trim(),
                agencia_asignada: String(d.agencia_asignada || agencyName).trim(),
                moneda: normalizarMoneda(d.moneda || 'USD'),
                estatus: est,
                notas: String(d.notas || ''),
              });
            }
          });
        }
      } catch (err) {
        console.warn('dispositivos_pago table not found or empty:', err);
      }

      setDevices(parsedDevices);
    } catch (err) {
      console.error('Error loading accounts and devices:', err);
    } finally {
      setLoadingData(false);
    }
  }, [agencyName, agency?.id, agency?.cuentas_asignadas, agency?.user_id, user?.user_id, user?.id]);

  useEffect(() => {
    loadAccountsAndDevices();
  }, [loadAccountsAndDevices]);

  // -------------------------------------------------------------
  // 2. CONFIGURACIÓN DINÁMICA DE SUBPESTAÑAS
  // -------------------------------------------------------------
  const tabsConfig = useMemo(() => {
    const list: { id: 'cuentas' | 'dispositivos' | 'registrar' | 'historial'; label: string }[] = [];
    if (accounts.length > 0) {
      list.push({ id: 'cuentas', label: 'Cuentas Bancarias' });
    }
    if (devices.length > 0) {
      list.push({ id: 'dispositivos', label: 'Dispositivos (POS / Biopago)' });
    }
    list.push({ id: 'registrar', label: 'Registrar Pago' });
    list.push({ id: 'historial', label: 'Historial y Resumen' });
    return list;
  }, [accounts.length, devices.length]);

  // Si la pestaña activa actual no existe en las disponibles, ajustar a la primera
  useEffect(() => {
    if (!tabsConfig.some((t) => t.id === subTab)) {
      if (tabsConfig.length > 0) setSubTab(tabsConfig[0].id);
    }
  }, [tabsConfig, subTab]);

  // -------------------------------------------------------------
  // 3. CARGAR ESTADO DE DEUDA POR MONEDA (PARA REGISTRAR PAGO)
  // -------------------------------------------------------------
  const loadDebtMetrics = useCallback(async (force = true) => {
    if (!agencyName) return;
    setLoadingMetrics(true);
    try {
      const data = await fetchFullCycleMetrics(
        agencyName,
        systemCycle,
        assignedCurrencies,
        assignedSystems,
        user,
        agency,
        {
          filterCajeroId: null,
          forceRefresh: force,
        }
      );
      setMetricsByCurrency(data);
    } catch (err) {
      console.error('Error fetching debt metrics for bank tab:', err);
    } finally {
      setLoadingMetrics(false);
    }
  }, [agencyName, systemCycle, assignedCurrencies, assignedSystems, user, agency]);

  useEffect(() => {
    if (subTab === 'registrar') {
      loadAccountsAndDevices();
      loadDebtMetrics(true);
    }
  }, [subTab, loadAccountsAndDevices, loadDebtMetrics]);

  // -------------------------------------------------------------
  // 4. MAPA UNIFICADO DE DESTINOS PARA EL SELECTOR DE REGISTRO
  // -------------------------------------------------------------
  const destinationOptions = useMemo<UnifiedDestination[]>(() => {
    const list: UnifiedDestination[] = [];

    // 1. Dispositivos
    devices.forEach((d) => {
      const isBiopago = d.tipo_dispositivo.toUpperCase().includes('BIOPAGO');
      list.push({
        label: `${d.alias_nombre} [${d.tipo_dispositivo}] (${d.moneda})`,
        moneda: d.moneda || 'USD',
        metodo: isBiopago ? 'BioPago' : 'Punto de Venta',
        isDevice: true,
      });
    });

    // 2. Cuentas
    accounts.forEach((acc) => {
      const tcUpper = acc.tipo_cuenta.toUpperCase();
      const bnUpper = acc.banco.toUpperCase();

      let met = 'Otro (Cuenta Admin)';
      if (tcUpper.includes('PAGO MÓVIL') || tcUpper.includes('PAGO MOVIL') || bnUpper.includes('PAGO MOVIL')) {
        met = 'Pago Móvil';
      } else if (tcUpper.includes('ZELLE') || bnUpper.includes('ZELLE')) {
        met = 'Zelle';
      } else if (tcUpper.includes('BINANCE') || tcUpper.includes('CRIPTO') || bnUpper.includes('BINANCE')) {
        met = 'Binance / Cripto';
      } else if (tcUpper.includes('PAYPAL') || bnUpper.includes('PAYPAL')) {
        met = 'PayPal';
      } else if (tcUpper.includes('DEPÓSITO') || tcUpper.includes('DEPOSITO')) {
        met = 'Depósito Bancario';
      } else if (tcUpper.includes('TRANSFERENCIA') || tcUpper.includes('CORRIENTE') || tcUpper.includes('AHORRO')) {
        met = 'Transferencia Bancaria';
      }

      let label = `${acc.banco} | ${acc.titular}`;
      if (acc.numero_cuenta && acc.numero_cuenta !== 'N/A') {
        label += ` - N°: ${acc.numero_cuenta}`;
      }
      label += ` (${acc.moneda}) [${acc.tipo_cuenta}]`;

      list.push({
        label,
        moneda: acc.moneda,
        metodo: met,
        isDevice: false,
      });
    });

    return list;
  }, [accounts, devices]);

  // Selección inicial y reactiva automática del destino correcto
  useEffect(() => {
    if (destinationOptions.length > 0) {
      const exists = destinationOptions.some((d) => d.label === selectedDestinoLabel);
      if (!selectedDestinoLabel || !exists) {
        setSelectedDestinoLabel(destinationOptions[0].label);
      }
    } else if (selectedDestinoLabel) {
      setSelectedDestinoLabel('');
    }
  }, [destinationOptions, selectedDestinoLabel]);

  const currentDestinoMeta = useMemo(() => {
    return destinationOptions.find((d) => d.label === selectedDestinoLabel) || destinationOptions[0] || {
      label: '',
      moneda: '—',
      metodo: 'Sin cuentas asignadas',
      isDevice: false,
    };
  }, [destinationOptions, selectedDestinoLabel]);

  // Conceptos permitidos según el rol
  const allowedConceptos = useMemo(() => {
    if (isAgencia) return ['Pago a Comercializador'];
    return ['Compra de Tickets', 'Pago de Premios', 'Recibos Punto Venta', 'Pago a Comercializador'];
  }, [isAgencia]);

  // -------------------------------------------------------------
  // 5. REGISTRAR PAGO BANCARIO
  // -------------------------------------------------------------
  const handleRegisterBankPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDayClosed) {
      setFormError(`El día ${fechaPago} está cerrado. No se pueden registrar pagos.`);
      return;
    }

    if (destinationOptions.length === 0) {
      setFormError('No tienes cuentas bancarias ni dispositivos asignados por la administración.');
      return;
    }

    const parsedMonto = typeof montoPago === 'number' ? montoPago : 0;
    if (parsedMonto <= 0) {
      setFormError('Ingrese un monto válido mayor a cero.');
      return;
    }

    if (!referenciaPago.trim()) {
      setFormError('Debe proporcionar un número de referencia o comprobante.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    setFormSuccess(null);

    try {
      const cleanRef = referenciaPago.trim().toUpperCase();

      // Validación preventiva contra pagos duplicados
      const { data: existingDup } = await supabase
        .table('cda_pagos_bancarios')
        .select('id, referencia, monto, fecha, moneda, rechazado')
        .eq('referencia', cleanRef)
        .ilike('agencia', agencyName.trim())
        .limit(1);

      if (existingDup && existingDup.length > 0 && !existingDup[0].rechazado) {
        const dup = existingDup[0];
        setFormError(
          `Ya existe un pago registrado con la referencia "${cleanRef}" por ${formatCurrency(Number(dup.monto || 0), currentDestinoMeta.moneda as any)} (Fecha: ${dup.fecha}). No se permiten pagos duplicados.`
        );
        setSubmitting(false);
        return;
      }

      const nowIso = new Date().toISOString();
      const activeDestino = destinationOptions.find((d) => d.label === selectedDestinoLabel) || destinationOptions[0] || currentDestinoMeta;
      const finalDestinoLabel = activeDestino?.label || selectedDestinoLabel;
      const finalMetodo = activeDestino?.metodo || currentDestinoMeta.metodo;
      const finalMoneda = activeDestino?.moneda || currentDestinoMeta.moneda;

      const newRecord = {
        fecha: fechaPago,
        agencia: agencyName,
        metodo_pago: finalMetodo,
        monto: Math.round(parsedMonto * 100) / 100,
        moneda: finalMoneda,
        referencia: referenciaPago.trim().toUpperCase(),
        concepto: conceptoPago,
        datos_pagador: datosPagador.trim().toUpperCase() || 'N/A',
        pos_o_cuenta: finalDestinoLabel,
        user_id: String(agency?.user_id || user?.user_id || user?.id || ''),
        cajero_id: user?.id ? String(user.id) : null,
        confirmado: false,
        rechazado: false,
        created_at: nowIso,
      };

      const { data: insertedRows, error } = await supabase
        .table('cda_pagos_bancarios')
        .insert(newRecord)
        .select();

      if (error) throw error;

      const insertedItem = (insertedRows && insertedRows[0]) ? insertedRows[0] : newRecord;

      // Broadcast immediately via socket to CMS
      await realtimeBroadcast.broadcast('NEW_BANK_PAYMENT', {
        id: insertedItem.id,
        tabla: 'cda_pagos_bancarios',
        agencia: agencyName,
        monto: Math.round(parsedMonto * 100) / 100,
        moneda: finalMoneda,
        referencia: referenciaPago.trim().toUpperCase(),
        metodo_pago: finalMetodo,
        concepto: conceptoPago,
        datos_pagador: datosPagador.trim().toUpperCase() || 'N/A',
        pos_o_cuenta: finalDestinoLabel,
        cajero_id: user?.id ? String(user.id) : undefined,
        created_at: nowIso,
      });

      confetti({ particleCount: 35, spread: 60, origin: { y: 0.8 } });
      setFormSuccess(`Pago por ${finalMetodo} (Ref: ${referenciaPago.trim().toUpperCase()}) registrado exitosamente. En espera de confirmación.`);

      // Notificación visual in-app flotante instantánea para el cajero
      notificationService.showNotification('📤 Pago Enviado a Confirmación', {
        body: `${finalMetodo} • ${formatCurrency(parsedMonto, finalMoneda as any)} (Ref: ${referenciaPago.trim().toUpperCase()}) en espera de validación administrativa.`,
        soundType: 'alert',
        toastType: 'payment',
        tag: `sent_pago_${referenciaPago.trim().toUpperCase()}`,
      });

      setMontoPago('');
      setReferenciaPago('');
      setDatosPagador('');

      // Recargar deudas, pagos del día e historial
      clearMetricsCache();
      loadDebtMetrics(true);
      fetchDailyTransfers();
      fetchHistorial();
    } catch (err: any) {
      console.error('Error saving bank payment:', err);
      setFormError(err?.message || 'Error al registrar el pago bancario.');
    } finally {
      setSubmitting(false);
    }
  };

  // -------------------------------------------------------------
  // 5.1 CARGAR PAGOS DEL DÍA PARA EL FORMULARIO DE REGISTRO
  // -------------------------------------------------------------
  const fetchDailyTransfers = useCallback(async () => {
    if (!agencyName) return;
    setLoadingDaily(true);
    try {
      let q = supabase
        .table('cda_pagos_bancarios')
        .select('*')
        .eq('fecha', fechaPago)
        .ilike('agencia', agencyName.trim());

      if (!isSupervisor && !isAgencia && user?.id) {
        q = q.eq('cajero_id', String(user.id));
      }

      const { data, error } = await q.order('id', { ascending: false });
      if (error) throw error;
      setDailyTransfers((data || []) as BankTransferRow[]);
    } catch (err) {
      console.error('Error fetching daily bank transfers:', err);
    } finally {
      setLoadingDaily(false);
    }
  }, [agencyName, fechaPago, isSupervisor, isAgencia, user?.id]);

  useEffect(() => {
    if (subTab === 'registrar') {
      fetchDailyTransfers();
    }
  }, [subTab, fetchDailyTransfers]);

  // -------------------------------------------------------------
  // 6. CARGAR HISTORIAL DE TRANSFERENCIAS BANCARIAS
  // -------------------------------------------------------------
  const fetchHistorial = useCallback(async () => {
    if (!agencyName) return;
    setLoadingHistorial(true);
    try {
      let q = supabase
        .table('cda_pagos_bancarios')
        .select('*')
        .eq('fecha', fechaHistorial)
        .ilike('agencia', agencyName.trim());

      if (!isSupervisor && !isAgencia && user?.id) {
        q = q.eq('cajero_id', String(user.id));
      }

      const { data, error } = await q.order('id', { ascending: false });
      if (error) throw error;
      setTransfers((data || []) as BankTransferRow[]);
    } catch (err) {
      console.error('Error fetching bank history:', err);
    } finally {
      setLoadingHistorial(false);
    }
  }, [agencyName, fechaHistorial, isSupervisor, isAgencia, user?.id]);

  useEffect(() => {
    if (subTab === 'historial') {
      fetchHistorial();
    }
  }, [subTab, fetchHistorial]);

  // -------------------------------------------------------------
  // 6.1 SUSCRIPCIÓN EN TIEMPO REAL POR SOCKET A CONFIRMACIONES
  // -------------------------------------------------------------
  useEffect(() => {
    if (!agencyName) return;

    const safeAgency = agencyName.trim().toUpperCase();

    // 1. Socket Broadcast Listener for confirmations / rejections
    const unsubConfirmed = realtimeBroadcast.subscribe('PAYMENT_CONFIRMED', (data) => {
      const dataAg = String(data.agencia || '').trim().toUpperCase();
      if (dataAg === safeAgency || dataAg.includes(safeAgency) || safeAgency.includes(dataAg)) {
        notificationService.showNotification('✅ ¡Pago Bancario Confirmado!', {
          body: `Ref: ${data.referencia || 'N/A'} por ${formatCurrency(Number(data.monto || 0), (data.moneda || 'BS') as any)} ha sido confirmado por ${data.confirmado_por || 'Supervisor'}.`,
          soundType: 'confirmed',
          toastType: 'success',
          tag: `socket_conf_${data.id || data.referencia}`,
        });
        try {
          confetti({ particleCount: 35, spread: 60, origin: { y: 0.7 } });
        } catch (_) {}
        fetchDailyTransfers();
        fetchHistorial();
        clearMetricsCache();
        loadDebtMetrics(true);
      }
    });

    const unsubRejected = realtimeBroadcast.subscribe('PAYMENT_REJECTED', (data) => {
      const dataAg = String(data.agencia || '').trim().toUpperCase();
      if (dataAg === safeAgency || dataAg.includes(safeAgency) || safeAgency.includes(dataAg)) {
        notificationService.showNotification('❌ Pago Bancario Rechazado', {
          body: `Ref: ${data.referencia || 'N/A'} por ${formatCurrency(Number(data.monto || 0), (data.moneda || 'BS') as any)}. Motivo: ${data.motivo_rechazo || data.motivo || 'No especificado'}.`,
          soundType: 'rejected',
          toastType: 'warning',
          tag: `socket_rech_${data.id || data.referencia}`,
        });
        fetchDailyTransfers();
        fetchHistorial();
        clearMetricsCache();
        loadDebtMetrics(true);
      }
    });

    // 2. Parallel Postgres Changes Subscription
    const channelName = `taquilla_bank_transfers_${safeAgency.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase()}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'cda_pagos_bancarios',
        },
        (payload: any) => {
          const newRow = payload.new as BankTransferRow;
          const oldRow = payload.old as BankTransferRow;

          const rowAgency = String(newRow?.agencia || '').trim().toUpperCase();
          const matchesAgency = rowAgency === safeAgency || rowAgency.includes(safeAgency) || safeAgency.includes(rowAgency);

          if (payload.eventType === 'UPDATE' && matchesAgency) {
            // Caso 1: El pago fue confirmado por el supervisor o CMS
            if (newRow?.confirmado && (!oldRow || !oldRow.confirmado)) {
              notificationService.showNotification('✅ ¡Pago Bancario Confirmado!', {
                body: `Ref: ${newRow.referencia || 'N/A'} por ${formatCurrency(Number(newRow.monto || 0), newRow.moneda as any)} ha sido confirmado por ${newRow.confirmado_por || 'Supervisor'}.`,
                soundType: 'confirmed',
                toastType: 'success',
                tag: `pago_conf_${newRow.id}`,
              });
              try {
                confetti({ particleCount: 35, spread: 60, origin: { y: 0.7 } });
              } catch (_) {}
            }
            // Caso 2: El pago fue rechazado
            else if (newRow?.rechazado && (!oldRow || !oldRow.rechazado)) {
              notificationService.showNotification('❌ Pago Bancario Rechazado', {
                body: `Ref: ${newRow.referencia || 'N/A'} por ${formatCurrency(Number(newRow.monto || 0), newRow.moneda as any)}. Motivo: ${newRow.motivo_rechazo || 'No especificado'}.`,
                soundType: 'rejected',
                toastType: 'warning',
                tag: `pago_rech_${newRow.id}`,
              });
            }

            // Recargar datos en pantalla y recalcular la tarjeta de deuda en tiempo real
            fetchDailyTransfers();
            fetchHistorial();
            clearMetricsCache();
            loadDebtMetrics(true);
          } else if (payload.eventType === 'INSERT' && matchesAgency) {
            fetchDailyTransfers();
            fetchHistorial();
            clearMetricsCache();
            loadDebtMetrics(true);
          }
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agencias' }, () => {
        loadAccountsAndDevices();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cuentas_bancarias' }, () => {
        loadAccountsAndDevices();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dispositivos_pago' }, () => {
        loadAccountsAndDevices();
      })
      .subscribe();

    return () => {
      unsubConfirmed();
      unsubRejected();
      supabase.removeChannel(channel);
    };
  }, [agencyName, fetchDailyTransfers, fetchHistorial, clearMetricsCache, loadDebtMetrics, loadAccountsAndDevices]);

  // Resumen métrico para el historial
  const historialMetrics = useMemo(() => {
    const valid = transfers.filter((t) => !t.rechazado);
    let totPos = 0;
    let totBiopago = 0;
    let totPm = 0;
    let totZelle = 0;
    let totTransf = 0;
    let totEfectivo = 0;
    let totGeneral = 0;

    valid.forEach((t) => {
      const m = Number(t.monto) || 0;
      const met = String(t.metodo_pago || '').toUpperCase();
      totGeneral += m;

      if (met === 'PUNTO DE VENTA') totPos += m;
      else if (met === 'BIOPAGO') totBiopago += m;
      else if (met === 'PAGO MÓVIL' || met === 'PAGO MOVIL') totPm += m;
      else if (met === 'ZELLE') totZelle += m;
      else if (met.includes('TRANSFERENCIA') || met.includes('DEPÓSITO') || met.includes('DEPOSITO')) totTransf += m;
      else if (met.includes('EFECTIVO')) totEfectivo += m;
    });

    return { totPos, totBiopago, totPm, totZelle, totTransf, totEfectivo, totGeneral };
  }, [transfers]);

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* HEADER SECTION */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50 flex items-center gap-2">
            <Landmark className="w-5 h-5 text-slate-400 dark:text-zinc-400" strokeWidth={1.75} />
            <span>Gestión Bancaria / POS</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Terminal: <span className="font-semibold text-slate-800 dark:text-zinc-200">{agencyName || 'AGENCIA GENERAL'}</span> &bull; Transferencias, Pago Móvil, Zelle y Dispositivos POS / Biopago
          </p>
        </div>

        <button
          type="button"
          onClick={async () => {
            await notificationService.requestPermission();
            await notificationService.testAlerts();
          }}
          className="px-3 py-1.5 rounded-xl text-xs font-medium border border-slate-200/80 dark:border-white/10 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 transition-colors flex items-center gap-2 cursor-pointer shadow-xs"
          title="Probar sonido y alertas visuales"
        >
          <Bell className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" strokeWidth={1.75} />
          <span>Alertas en Vivo</span>
        </button>
      </div>

      {/* SUB-TABS NAVIGATION BAR */}
      <div className="p-1.5 rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white dark:bg-zinc-900/70 shadow-xs flex flex-wrap items-center gap-1.5">
        {tabsConfig.map((t) => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
              subTab === t.id
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50 hover:bg-slate-100/70 dark:hover:bg-white/5'
            }`}
          >
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* ========================================================= */}
      {/* SUBTAB 1: CUENTAS BANCARIAS ASIGNADAS                     */}
      {/* ========================================================= */}
      {subTab === 'cuentas' && (
        <div className="space-y-6">
          <div className="border-b border-slate-200/80 dark:border-white/10 pb-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
              <Landmark className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
              <span>Cuentas Bancarias Asignadas</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
              Consulta de cuentas bancarias registradas por el administrador y asignadas a esta taquilla.
            </p>
          </div>

          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-xs overflow-hidden">
            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-white/10">
              <div className="p-5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1">
                  Total Cuentas Asignadas
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                  {accounts.length}
                </div>
              </div>

              <div className="p-5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1">
                  Cuentas Activas
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                  {accounts.filter((a) => a.estatus === 'ACTIVA' || a.estatus === 'ACTIVO').length}
                </div>
              </div>

              <div className="p-5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1">
                  Monedas Soportadas
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                  {new Set(accounts.map((a) => a.moneda)).size}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                <span>Cuentas Bancarias Registradas</span>
              </h4>
              <button
                onClick={loadAccountsAndDevices}
                disabled={loadingData}
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300 transition-colors cursor-pointer"
                title="Refrescar cuentas"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} strokeWidth={1.75} />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-3 text-center w-12">N°</th>
                    <th className="py-3 px-4">Banco / Entidad</th>
                    <th className="py-3 px-4">Titular</th>
                    <th className="py-3 px-4">N° Cuenta / Tel / Email</th>
                    <th className="py-3 px-3">Moneda</th>
                    <th className="py-3 px-3">Tipo</th>
                    <th className="py-3 px-4">Agencia Asignada</th>
                    <th className="py-3 px-4 text-right">Saldo Inicial</th>
                    <th className="py-3 px-3 text-center">Estatus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {accounts.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-zinc-400">
                        <Info className="w-5 h-5 mx-auto mb-1.5 text-slate-400" strokeWidth={1.5} />
                        No hay cuentas bancarias asignadas a esta taquilla por la administración.
                      </td>
                    </tr>
                  ) : (
                    accounts.map((acc) => (
                      <tr key={acc.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                        <td className="py-3 px-3 text-center font-mono text-slate-500 dark:text-zinc-400">{acc.id}</td>
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-zinc-50">{acc.banco}</td>
                        <td className="py-3 px-4 text-slate-700 dark:text-zinc-300">{acc.titular}</td>
                        <td className="py-3 px-4 font-mono font-semibold text-indigo-600 dark:text-indigo-400">{acc.numero_cuenta}</td>
                        <td className="py-3 px-3 font-mono font-medium text-slate-700 dark:text-zinc-300">{acc.moneda}</td>
                        <td className="py-3 px-3 text-slate-500 dark:text-zinc-400">{acc.tipo_cuenta}</td>
                        <td className="py-3 px-4 text-slate-700 dark:text-zinc-300">{acc.agencia_asignada}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                          {acc.saldo_inicial.toFixed(2)}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${
                              acc.estatus === 'ACTIVA' || acc.estatus === 'ACTIVO'
                                ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30'
                                : 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-500/30'
                            }`}
                          >
                            {acc.estatus}
                          </span>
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

      {/* ========================================================= */}
      {/* SUBTAB 2: DISPOSITIVOS DE PAGO (SOLO SI EXISTEN)          */}
      {/* ========================================================= */}
      {subTab === 'dispositivos' && devices.length > 0 && (
        <div className="space-y-6">
          <div className="border-b border-slate-200/80 dark:border-white/10 pb-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
              <span>Dispositivos de Pago Asignados (POS / Biopago)</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
              Puntos de Venta (POS) y dispositivos de cobro asignados a esta taquilla por la administración.
            </p>
          </div>

          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-xs overflow-hidden">
            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-white/10">
              <div className="p-5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1">
                  Total Dispositivos
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                  {devices.length}
                </div>
              </div>

              <div className="p-5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1">
                  Dispositivos Activos
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                  {devices.filter((d) => d.estatus === 'ACTIVO' || d.estatus === 'ACTIVA').length}
                </div>
              </div>

              <div className="p-5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1">
                  Tipos Soportados
                </div>
                <div className="text-xs font-semibold mt-2 text-slate-700 dark:text-zinc-200">
                  POS / Biopago / QR / Datáfono
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-3 text-center w-12">N°</th>
                    <th className="py-3 px-4">Alias / Nombre</th>
                    <th className="py-3 px-4">Tipo Dispositivo</th>
                    <th className="py-3 px-4">Serial / TID</th>
                    <th className="py-3 px-4">Cuenta Asociada</th>
                    <th className="py-3 px-4">Agencia Asignada</th>
                    <th className="py-3 px-3">Moneda</th>
                    <th className="py-3 px-3 text-center">Estatus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {devices.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                      <td className="py-3 px-3 text-center font-mono text-slate-500 dark:text-zinc-400">{d.id}</td>
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-zinc-50">{d.alias_nombre}</td>
                      <td className="py-3 px-4 text-slate-700 dark:text-zinc-300">{d.tipo_dispositivo}</td>
                      <td className="py-3 px-4 font-mono font-semibold text-indigo-600 dark:text-indigo-400">{d.serial_tid}</td>
                      <td className="py-3 px-4 text-slate-500 dark:text-zinc-400">{d.cuenta_asociada}</td>
                      <td className="py-3 px-4 text-slate-700 dark:text-zinc-300">{d.agencia_asignada}</td>
                      <td className="py-3 px-3 font-mono font-medium text-slate-700 dark:text-zinc-300">{d.moneda}</td>
                      <td className="py-3 px-3 text-center">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30">
                          {d.estatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* SUBTAB 3: REGISTRAR PAGO RECIBIDO                         */}
      {/* ========================================================= */}
      {subTab === 'registrar' && (
        <div className="space-y-6">
          <div className="border-b border-slate-200/80 dark:border-white/10 pb-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
              <Send className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
              <span>Registrar Pago Recibido</span>
            </h3>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
                  <span>Estado de Cuenta / Balance por Moneda</span>
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                  Consulta en tiempo real si tienes deuda pendiente por transferir o saldo a favor de la taquilla.
                </p>
              </div>
              <button
                onClick={() => loadDebtMetrics(true)}
                disabled={loadingMetrics}
                className="p-2 rounded-xl bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 border border-slate-200/80 dark:border-white/10 text-slate-500 dark:text-zinc-400 transition-colors cursor-pointer"
                title="Actualizar balance de monedas"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingMetrics ? 'animate-spin text-indigo-600' : ''}`} strokeWidth={1.75} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {assignedCurrencies.map((cur) => {
                const normCur = normalizarMoneda(cur);
                const metrics = metricsByCurrency[normCur];

                const saldoOperativo = metrics?.resultadoOp ?? 0;
                const gastos = metrics?.gastos ?? 0;
                const saldoAnterior = metrics?.saldoAnterior ?? 0;
                const pagosAbonados = (metrics?.pagoEfectivo ?? 0) + (metrics?.pagoBanco ?? 0) - (metrics?.pagoPremios ?? 0);
                const saldoDeuda = metrics?.saldoActual ?? (saldoAnterior + saldoOperativo - gastos - pagosAbonados);

                const isDeuda = saldoDeuda > 0.009;
                const isFavor = saldoDeuda < -0.009;

                const badgeBg = isDeuda
                  ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-500/30'
                  : isFavor
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30'
                  : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-white/10';

                const badgeText = isDeuda
                  ? 'DEUDA PENDIENTE'
                  : isFavor
                  ? 'SALDO A FAVOR'
                  : 'AL DÍA / SOLVENTE';

                const displayAmount = Math.abs(saldoDeuda);

                return (
                  <div
                    key={normCur}
                    className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-4 shadow-xs flex flex-col justify-between transition-colors"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-zinc-50 flex items-center gap-1.5 font-mono">
                          <Coins className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
                          {normCur}
                        </span>
                        <span className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full border ${badgeBg}`}>
                          {badgeText}
                        </span>
                      </div>

                      <div className="my-2">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-0.5">
                          {isDeuda
                            ? 'Monto por transferir (Deuda con Operadora)'
                            : isFavor
                            ? 'Saldo a favor de la Taquilla (Operadora te debe)'
                            : 'Balance al Día'}
                        </div>
                        <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50">
                          {isFavor ? `+${formatCurrency(displayAmount, normCur)}` : formatCurrency(displayAmount, normCur)}
                        </div>
                        {isFavor && (
                          <div className="mt-2 px-2.5 py-1.5 rounded-lg border bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] leading-relaxed">
                            <strong>Saldo a favor.</strong> No requieres pagar en esta moneda; la operadora debe reponer este saldo.
                          </div>
                        )}
                        {isDeuda && (
                          <div className="mt-2 px-2.5 py-1.5 rounded-lg border bg-rose-50/70 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 text-[11px] leading-relaxed">
                            <strong>Deuda pendiente.</strong> Registra tu comprobante bancario abajo para saldar este monto.
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl p-3 space-y-1.5 text-[11px] border mt-2 bg-slate-50 dark:bg-zinc-950/60 border-slate-200/80 dark:border-white/10 text-slate-500 dark:text-zinc-400">
                      <div className="flex justify-between items-center">
                        <span>Saldo Anterior</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-100">
                          {saldoAnterior < -0.009
                            ? `+${formatCurrency(Math.abs(saldoAnterior), normCur)} (A favor)`
                            : saldoAnterior > 0.009
                            ? `${formatCurrency(saldoAnterior, normCur)} (Deuda)`
                            : formatCurrency(0, normCur)}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span>Res. Operativo</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-100">
                          {saldoOperativo < -0.009
                            ? `+${formatCurrency(Math.abs(saldoOperativo), normCur)} (Premios a favor)`
                            : saldoOperativo > 0.009
                            ? `${formatCurrency(saldoOperativo, normCur)} (Venta a pagar)`
                            : formatCurrency(0, normCur)}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span>Gastos Aprobados</span>
                        <span className="font-mono tabular-nums text-slate-900 dark:text-zinc-100">-{formatCurrency(gastos, normCur)}</span>
                      </div>
                      <div className="flex justify-between items-center border-t border-slate-200/80 dark:border-white/10 pt-1.5">
                        <span>Pagos Abonados</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-zinc-100">-{formatCurrency(pagosAbonados, normCur)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* FORMULARIO DE REGISTRO BANCARIO */}
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs">
            <h4 className="text-xs font-semibold uppercase tracking-wider mb-4 flex items-center gap-2 text-slate-900 dark:text-zinc-50">
              <Building2 className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
              <span>Formulario de Depósito / Pago Bancario</span>
            </h4>

            {formError && (
              <div className="mb-4 p-3 rounded-xl border bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span>{formError}</span>
              </div>
            )}

            {formSuccess && (
              <div className="mb-4 p-3 rounded-xl border bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span>{formSuccess}</span>
              </div>
            )}

            <form onSubmit={handleRegisterBankPayment} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                    Fecha de Operación
                  </label>
                  <input
                    type="date"
                    value={fechaPago}
                    onChange={(e) => setFechaPago(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 font-mono tabular-nums focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                    Seleccione Dispositivo / Cuenta de Pago Asignado *
                  </label>
                  <select
                    value={selectedDestinoLabel}
                    onChange={(e) => setSelectedDestinoLabel(e.target.value)}
                    disabled={destinationOptions.length === 0}
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 font-medium focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 disabled:opacity-60"
                  >
                    {destinationOptions.length === 0 ? (
                      <option value="">Sin cuentas ni dispositivos asignados</option>
                    ) : (
                      destinationOptions.map((opt, idx) => (
                        <option key={idx} value={opt.label}>
                          {opt.label}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                    Moneda (Definida por la cuenta/dispositivo) *
                  </label>
                  <input
                    type="text"
                    disabled
                    value={currentDestinoMeta.moneda}
                    className="w-full bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 dark:text-zinc-300 cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                    Método de Pago Asignado *
                  </label>
                  <input
                    type="text"
                    disabled
                    value={currentDestinoMeta.metodo}
                    className="w-full bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 dark:text-zinc-300 cursor-not-allowed"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                    Monto Recibido *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="0.00"
                    value={montoPago}
                    onChange={(e) => setMontoPago(e.target.value === '' ? '' : parseFloat(e.target.value))}
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 font-mono tabular-nums font-bold focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
                  />
                </div>

                <div className="md:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                    Concepto de Operación *
                  </label>
                  <select
                    value={conceptoPago}
                    onChange={(e) => setConceptoPago(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 font-medium focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
                  >
                    {allowedConceptos.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                    Número de Referencia / Comprobante *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: 987654 / Últimos 6 dígitos"
                    value={referenciaPago}
                    onChange={(e) => setReferenciaPago(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 font-mono focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                    Datos del Pagador / Titular
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: V-14567890 / Pedro Pérez"
                    value={datosPagador}
                    onChange={(e) => setDatosPagador(e.target.value)}
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
                  />
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={submitting || isDayClosed || destinationOptions.length === 0}
                  className="w-full py-3 px-4 rounded-xl font-semibold text-xs sm:text-sm transition-all flex items-center justify-center gap-2 cursor-pointer bg-indigo-600 hover:bg-indigo-500 text-white shadow-xs disabled:opacity-50"
                >
                  <Send className="w-4 h-4" strokeWidth={1.75} />
                  <span>{submitting ? 'Guardando Pago...' : 'Registrar Pago Bancario'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* TABLA DE PAGOS REGISTRADOS EN ESTA FECHA */}
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                <span>Pagos Bancarios Registrados del Día ({dailyTransfers.length})</span>
              </h4>
              <button
                onClick={fetchDailyTransfers}
                disabled={loadingDaily}
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 text-slate-600 dark:text-zinc-300 transition-colors cursor-pointer"
                title="Actualizar pagos de hoy"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingDaily ? 'animate-spin' : ''}`} strokeWidth={1.75} />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-3">Hora</th>
                    <th className="py-3 px-4">Método</th>
                    <th className="py-3 px-3 text-right">Monto</th>
                    <th className="py-3 px-2 text-center">Moneda</th>
                    <th className="py-3 px-4">Referencia</th>
                    <th className="py-3 px-4">POS / Cuenta Destino</th>
                    <th className="py-3 px-4">Concepto</th>
                    <th className="py-3 px-4">Datos Pagador</th>
                    <th className="py-3 px-3 text-center">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {dailyTransfers.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                        No hay transacciones bancarias registradas para esta fecha.
                      </td>
                    </tr>
                  ) : (
                    dailyTransfers.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                        <td className="py-3 px-3 font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                          {t.created_at ? new Date(t.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : (t.hora || 'N/A')}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-zinc-50">{t.metodo_pago}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-50">
                          {t.monto.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="py-3 px-2 text-center font-mono text-slate-600 dark:text-zinc-300">{t.moneda}</td>
                        <td className="py-3 px-4 font-mono font-semibold text-indigo-600 dark:text-indigo-400">{t.referencia}</td>
                        <td className="py-3 px-4 max-w-[200px] truncate text-slate-600 dark:text-zinc-300" title={t.pos_o_cuenta}>
                          {t.pos_o_cuenta || 'N/A'}
                        </td>
                        <td className="py-3 px-4 text-slate-500 dark:text-zinc-400">{t.concepto}</td>
                        <td className="py-3 px-4 text-slate-600 dark:text-zinc-300">{t.datos_pagador || 'N/A'}</td>
                        <td className="py-3 px-3 text-center">
                          {t.confirmado ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                              <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                              Confirmado
                            </span>
                          ) : t.rechazado ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30">
                              <XCircle className="w-3 h-3" strokeWidth={1.75} />
                              Rechazado
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-white/10">
                              <Clock className="w-3 h-3" strokeWidth={1.75} />
                              Pendiente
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

      {/* ========================================================= */}
      {/* SUBTAB 4: HISTORIAL Y RESUMEN                             */}
      {/* ========================================================= */}
      {subTab === 'historial' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 dark:border-white/10 pb-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                <span>Historial de Transacciones Bancarias</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                Consulta y verifica los depósitos y pagos por canal electrónico registrados para este terminal.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
              <span className="text-xs font-medium text-slate-600 dark:text-zinc-300">Filtrar por Fecha:</span>
              <input
                type="date"
                value={fechaHistorial}
                onChange={(e) => setFechaHistorial(e.target.value)}
                className="bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-slate-900 dark:text-zinc-50 font-mono tabular-nums focus:outline-none focus:border-indigo-600"
              />
              <button
                onClick={fetchHistorial}
                disabled={loadingHistorial}
                className="p-2 rounded-xl bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 border border-slate-200/80 dark:border-white/10 text-slate-500 dark:text-zinc-300 transition-colors cursor-pointer"
                title="Actualizar historial"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingHistorial ? 'animate-spin' : ''}`} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {/* Barra Unificada por Método */}
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-xs overflow-hidden">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-white/10">
              <div className="p-3.5 text-center">
                <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1">POS</div>
                <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                  ${historialMetrics.totPos.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>

              <div className="p-3.5 text-center">
                <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1">Biopago</div>
                <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                  ${historialMetrics.totBiopago.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>

              <div className="p-3.5 text-center">
                <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1">Pago Móvil</div>
                <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                  ${historialMetrics.totPm.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>

              <div className="p-3.5 text-center">
                <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1">Zelle</div>
                <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                  ${historialMetrics.totZelle.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>

              <div className="p-3.5 text-center">
                <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1">Transf/Dep</div>
                <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                  ${historialMetrics.totTransf.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>

              <div className="p-3.5 text-center">
                <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1 truncate">Efectivo</div>
                <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                  ${historialMetrics.totEfectivo.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>

              <div className="col-span-2 sm:col-span-4 lg:col-span-1 p-3.5 text-center bg-slate-50/90 dark:bg-zinc-950/60">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mb-1">Total General</div>
                <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                  ${historialMetrics.totGeneral.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                <span>Transacciones Bancarias ({transfers.length})</span>
              </h4>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-3 px-3">Fecha</th>
                    <th className="py-3 px-4">Método</th>
                    <th className="py-3 px-3 text-right">Monto</th>
                    <th className="py-3 px-2 text-center">Moneda</th>
                    <th className="py-3 px-4">Referencia</th>
                    <th className="py-3 px-4">POS / Cuenta</th>
                    <th className="py-3 px-4">Concepto</th>
                    <th className="py-3 px-4">Pagador</th>
                    <th className="py-3 px-3 text-center">Estado</th>
                    <th className="py-3 px-4">Registro</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {transfers.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-slate-500 dark:text-zinc-400">
                        No hay transacciones bancarias registradas el día {fechaHistorial}.
                      </td>
                    </tr>
                  ) : (
                    transfers.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                        <td className="py-3 px-3 font-mono tabular-nums text-slate-600 dark:text-zinc-300">{t.fecha}</td>
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-zinc-50">{t.metodo_pago}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-50">
                          {t.monto.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="py-3 px-2 text-center font-mono text-slate-600 dark:text-zinc-300">{t.moneda}</td>
                        <td className="py-3 px-4 font-mono font-semibold text-indigo-600 dark:text-indigo-400">{t.referencia}</td>
                        <td className="py-3 px-4 max-w-[200px] truncate text-slate-600 dark:text-zinc-300" title={t.pos_o_cuenta}>
                          {t.pos_o_cuenta || 'N/A'}
                        </td>
                        <td className="py-3 px-4 text-slate-500 dark:text-zinc-400">{t.concepto}</td>
                        <td className="py-3 px-4 text-slate-600 dark:text-zinc-300">{t.datos_pagador || 'N/A'}</td>
                        <td className="py-3 px-3 text-center">
                          {t.confirmado ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                              <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                              Confirmado
                            </span>
                          ) : t.rechazado ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30">
                              <XCircle className="w-3 h-3" strokeWidth={1.75} />
                              Rechazado
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border border-slate-200 dark:border-white/10">
                              <Clock className="w-3 h-3" strokeWidth={1.75} />
                              Pendiente
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                          {t.created_at || 'N/A'}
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
    </div>
  );
};
